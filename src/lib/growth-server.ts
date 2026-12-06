import "server-only";
import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PLATFORMS, guessContentType } from "@/lib/growth";

/*
 * Growth ingest: how numbers get into site_hits, social_snapshots and social_posts from outside a signed-in session.
 *  - ringly.ie's counter (functions/api/hit.js on Cloudflare) posts each page view to /api/growth/ingest.
 *  - The daily cron (/api/cron/growth) pulls Instagram through Windsor.ai when WINDSOR_API_KEY is set.
 *  - Anything else (a script, a scheduled task) can post snapshots and posts to /api/growth/ingest.
 * These run with the service-role client, so every write names the business explicitly and is validated here.
 */

/** Constant-time check of a shared secret. False when the secret isn't configured. */
export function secretMatches(given: string | null | undefined, expected: string | undefined): boolean {
  if (!expected || expected.length < 16 || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The business the numbers belong to: GROWTH_BUSINESS_ID, or the only business there is. */
export async function growthBusinessId(admin: SupabaseClient): Promise<string> {
  const fixed = process.env.GROWTH_BUSINESS_ID?.trim();
  if (fixed) return fixed;
  const { data, error } = await admin.from("businesses").select("id").order("created_at").limit(2);
  if (error) throw new Error(`Could not find the business: ${error.message}`);
  if (!data?.length) throw new Error("There's no business yet.");
  if (data.length > 1) throw new Error("There's more than one business: set GROWTH_BUSINESS_ID.");
  return data[0].id as string;
}

const str = (max: number) => z.string().trim().max(max).catch("").default("");

export const hitSchema = z.object({
  site: z.string().trim().min(1).max(100).default("ringly.ie"),
  path: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .transform((p) => (p.startsWith("/") ? p : `/${p}`)),
  referrer: str(200).transform((r) => r.toLowerCase().replace(/^www\./, "")),
  utm_source: str(100),
  utm_medium: str(100),
  utm_campaign: str(100),
  utm_content: str(100),
  device: z.enum(["", "mobile", "tablet", "desktop"]).catch(""),
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^([A-Z]{2})?$/)
    .catch("")
    .default(""),
  entry: z.boolean().catch(false).default(false),
  at: z.iso.datetime({ offset: true }).optional(),
});

const count = z.number().int().min(0).max(2_000_000_000).nullable().optional();
const platform = z.enum(PLATFORMS);

export const snapshotSchema = z.object({
  platform,
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  followers: count,
  reach: count,
  views: count,
  engagement: count,
  profile_visits: count,
  website_clicks: count,
});

export const postSchema = z.object({
  platform,
  external_id: z.string().trim().min(1).max(200),
  url: z.url().max(500).nullable().optional(),
  posted_at: z.iso.datetime({ offset: true }).nullable().optional(),
  media_type: z.string().max(50).nullable().optional(),
  caption: z.string().max(5000).nullable().optional(),
  content_type: z.string().trim().min(1).max(50).nullable().optional(),
  views: count,
  reach: count,
  likes: count,
  comments: count,
  shares: count,
  saves: count,
  follows: count,
  avg_watch_ms: count,
});

export const socialBatchSchema = z.object({
  source: z.enum(["windsor", "graph", "import", "manual"]).default("import"),
  snapshots: z.array(snapshotSchema).max(500).default([]),
  posts: z.array(postSchema).max(1000).default([]),
});

export type SocialBatch = z.infer<typeof socialBatchSchema>;

export async function recordHit(admin: SupabaseClient, businessId: string, hit: z.infer<typeof hitSchema>) {
  const { at, ...rest } = hit;
  // A beacon can't set its own time beyond a few minutes' clock skew.
  const now = Date.now();
  const when = at && Math.abs(Date.parse(at) - now) < 10 * 60_000 ? at : new Date(now).toISOString();
  const { error } = await admin.from("site_hits").insert({ business_id: businessId, occurred_at: when, ...rest });
  if (error) throw new Error(`Could not save the visit: ${error.message}`);
}

/**
 * Saves snapshots (one per platform per day, replaced) and posts (numbers replaced; a content type a person chose
 * is kept). Only fields that were sent are written, so a partial snapshot doesn't blank the rest.
 */
export async function saveSocial(admin: SupabaseClient, businessId: string, batch: SocialBatch) {
  const now = new Date().toISOString();
  let snapshots = 0;
  for (const s of batch.snapshots) {
    const row: Record<string, unknown> = { business_id: businessId, platform: s.platform, day: s.day, source: batch.source };
    for (const k of ["followers", "reach", "views", "engagement", "profile_visits", "website_clicks"] as const) {
      if (s[k] !== undefined) row[k] = s[k];
    }
    const { error } = await admin.from("social_snapshots").upsert(row, { onConflict: "business_id,platform,day" });
    if (error) throw new Error(`Could not save the ${s.platform} snapshot: ${error.message}`);
    snapshots++;
  }

  let posts = 0;
  if (batch.posts.length) {
    const { data: existing, error: readError } = await admin
      .from("social_posts")
      .select("platform, external_id, url, posted_at, media_type, caption, content_type, content_type_set, views, reach, likes, comments, shares, saves, follows, avg_watch_ms")
      .eq("business_id", businessId)
      .in("external_id", batch.posts.map((p) => p.external_id));
    if (readError) throw new Error(`Could not read posts: ${readError.message}`);
    const known = new Map((existing ?? []).map((e) => [`${e.platform}:${e.external_id}`, e as Record<string, unknown>]));

    // Every row carries every column (a bulk upsert writes the union of columns), so anything not sent keeps its
    // stored value.
    const rows = batch.posts.map((p) => {
      const had = known.get(`${p.platform}:${p.external_id}`);
      const row: Record<string, unknown> = {
        business_id: businessId,
        platform: p.platform,
        external_id: p.external_id,
        source: batch.source,
        metrics_at: now,
        content_type_set: Boolean(had?.content_type_set),
      };
      for (const k of ["url", "posted_at", "media_type", "caption", "views", "reach", "likes", "comments", "shares", "saves", "follows", "avg_watch_ms"] as const) {
        row[k] = p[k] !== undefined ? p[k] : (had?.[k] ?? null);
      }
      // A label a person chose is kept; otherwise the sender's label, the stored one, or a guess.
      row.content_type = had?.content_type_set
        ? had.content_type
        : (p.content_type ?? (had?.content_type as string | null | undefined) ?? guessContentType(p.media_type, p.caption));
      return row;
    });
    const { error } = await admin.from("social_posts").upsert(rows, { onConflict: "business_id,platform,external_id" });
    if (error) throw new Error(`Could not save posts: ${error.message}`);
    posts = rows.length;
  }
  return { snapshots, posts };
}

/* ---------------- Windsor.ai (Instagram) ---------------- */

const WINDSOR = "https://connectors.windsor.ai";
const IG_POST_FIELDS = [
  "media_id", "timestamp", "media_type", "media_product_type", "media_caption", "media_permalink",
  "media_views", "media_reach", "media_like_count", "media_comments_count", "media_shares", "media_saved",
  "media_follows", "media_reel_avg_watch_time",
];
const IG_DAY_FIELDS = ["date", "reach", "profile_links_taps"];

const num = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Math.max(0, Math.round(Number(v))));

async function windsor(connector: string, apiKey: string, params: Record<string, string>): Promise<Record<string, unknown>[]> {
  const url = new URL(`${WINDSOR}/${connector}`);
  url.searchParams.set("api_key", apiKey);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { signal: AbortSignal.timeout(45_000), cache: "no-store" });
  const body = (await res.json().catch(() => null)) as { data?: Record<string, unknown>[]; error?: string; message?: string } | null;
  if (!res.ok) throw new Error(`Windsor.ai answered ${res.status}${body?.error || body?.message ? `: ${body.error ?? body.message}` : ""}`);
  return body?.data ?? [];
}

/** Instagram followers (today), daily reach, and every post from the last `days` days with its numbers. */
export async function pullInstagramFromWindsor(apiKey: string, days = 90, today = new Date().toISOString().slice(0, 10)): Promise<SocialBatch> {
  const [posts, account, daily] = await Promise.all([
    windsor("instagram", apiKey, { date_preset: `last_${days}dT`, fields: IG_POST_FIELDS.join(",") }),
    windsor("instagram", apiKey, { fields: "followers_count,media_count" }),
    windsor("instagram", apiKey, { date_preset: "last_30d", fields: IG_DAY_FIELDS.join(",") }).catch(() => []),
  ]);
  const snapshots: SocialBatch["snapshots"] = [];
  for (const d of daily) {
    const day = String(d.date ?? "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day === today) continue;
    snapshots.push({ platform: "instagram", day, reach: num(d.reach), website_clicks: num(d.profile_links_taps) });
  }
  const followers = num(account[0]?.followers_count);
  if (followers !== null) snapshots.push({ platform: "instagram", day: today, followers });

  return {
    source: "windsor",
    snapshots,
    posts: posts
      .filter((p) => p.media_id)
      .map((p) => ({
        platform: "instagram" as const,
        external_id: String(p.media_id),
        url: typeof p.media_permalink === "string" && /^https:\/\//.test(p.media_permalink) ? p.media_permalink : null,
        posted_at: typeof p.timestamp === "string" && !Number.isNaN(Date.parse(p.timestamp)) ? new Date(p.timestamp).toISOString() : null,
        media_type: String(p.media_type ?? p.media_product_type ?? "").slice(0, 50) || null,
        caption: typeof p.media_caption === "string" ? p.media_caption.slice(0, 5000) : null,
        views: num(p.media_views),
        reach: num(p.media_reach),
        likes: num(p.media_like_count),
        comments: num(p.media_comments_count),
        shares: num(p.media_shares),
        saves: num(p.media_saved),
        follows: num(p.media_follows),
        avg_watch_ms: num(p.media_reel_avg_watch_time),
      })),
  };
}

/** Runs every configured collector. Returns what each did; one failing doesn't stop the others. */
export async function runCollectors(admin: SupabaseClient, businessId: string) {
  const results: { source: string; ok: boolean; detail: string }[] = [];
  const key = process.env.WINDSOR_API_KEY?.trim();
  if (key) {
    try {
      const batch = await pullInstagramFromWindsor(key);
      const saved = await saveSocial(admin, businessId, batch);
      results.push({ source: "Instagram (Windsor.ai)", ok: true, detail: `${saved.posts} posts, ${saved.snapshots} days` });
    } catch (e) {
      results.push({ source: "Instagram (Windsor.ai)", ok: false, detail: (e as Error).message.slice(0, 300) });
    }
  }
  await admin
    .from("businesses")
    .select("settings")
    .eq("id", businessId)
    .single()
    .then(async ({ data }) => {
      const settings = (data?.settings ?? {}) as Record<string, unknown>;
      const growth = (settings.growth ?? {}) as Record<string, unknown>;
      await admin
        .from("businesses")
        .update({ settings: { ...settings, growth: { ...growth, lastSync: { at: new Date().toISOString(), results } } } })
        .eq("id", businessId);
    });
  return results;
}
