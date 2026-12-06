import "server-only";
import { requireAdmin } from "@/lib/auth/dal";
import { listSales } from "@/lib/data/sales";
import {
  compareContentTypes,
  followerSummary,
  lastDays,
  sampleNote,
  summariseHits,
  type GrowthPeriod,
  type Hit,
  type Platform,
  type Snapshot,
  type SocialPostRow,
  type TypeStats,
  type WebsiteSummary,
} from "@/lib/growth";
import { outreachFunnel, type OutreachFunnel } from "@/lib/ringly/funnel";
import { SERVICE_LABEL, channelOf, isActive, salesTotals, type Sale, type SalesTotals } from "@/lib/sales";
import { createClient } from "@/lib/supabase/server";

/*
 * The Growth page's data. Each section loads on its own and reports its own failure, so one broken source never
 * blanks the page or shows a made-up zero.
 */

type Section<T> = { ok: true; data: T } | { ok: false; error: string };

async function section<T>(name: string, fn: () => Promise<T>): Promise<Section<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    console.error(`[growth] ${name}:`, (e as Error).message);
    return { ok: false, error: `${name} couldn't be loaded.` };
  }
}

export type Grouped = { key: string; count: number; value?: number };
export type LastSync = { at: string; results: { source: string; ok: boolean; detail: string }[] };

export type GrowthData = {
  timezone: string;
  today: string;
  days: string[];
  since: string;
  website: Section<{ summary: WebsiteSummary; firstHit: string | null }>;
  leads: Section<{ total: number; byChannel: (Grouped & { won: number })[] }>;
  sales: Section<{ sales: Sale[]; totals: SalesTotals; newInPeriod: number; newMrrInPeriod: number; byService: Grouped[]; byChannel: Grouped[] }>;
  social: Section<{
    followers: { platform: Platform; followers: number; change: number | null; day: string; source: string }[];
    posts: SocialPostRow[];
    types: TypeStats[];
    note: string;
    windsor: boolean;
    lastSync: LastSync | null;
    reachDaily: Record<string, number>;
  }>;
};

export async function getGrowth(period: GrowthPeriod): Promise<GrowthData> {
  const { business } = await requireAdmin();
  const supabase = await createClient();
  const tz = business.timezone || "Europe/Dublin";
  const days = lastDays(period, tz);
  const since = days[0];
  const today = days.at(-1)!;
  // A little before the first local day, so every hit on it is fetched whatever the offset; summariseHits buckets.
  const sinceInstant = new Date(Date.parse(`${since}T00:00:00Z`) - 14 * 3600e3).toISOString();

  const salesP = listSales();

  const website = section("Website visits", async () => {
    const [hits, first] = await Promise.all([
      supabase
        .from("site_hits")
        .select("occurred_at, path, referrer, utm_source, utm_medium, utm_campaign, utm_content, device, country, entry")
        .eq("business_id", business.id)
        .gte("occurred_at", sinceInstant)
        .order("occurred_at")
        .limit(50000),
      supabase.from("site_hits").select("occurred_at").eq("business_id", business.id).order("occurred_at").limit(1).maybeSingle(),
    ]);
    if (hits.error) throw hits.error;
    return { summary: summariseHits((hits.data ?? []) as Hit[], days, tz), firstHit: (first.data?.occurred_at as string | undefined) ?? null };
  });

  const sales = section("Sales", async () => {
    const all = await salesP;
    const inPeriod = all.filter((s) => s.started_at >= since && s.started_at <= today);
    const live = all.filter((s) => s.started_at <= today);
    const group = (keyOf: (s: Sale) => string, rows: Sale[]): Grouped[] => {
      const m = new Map<string, Grouped>();
      for (const s of rows) {
        const k = keyOf(s);
        const g = m.get(k) ?? { key: k, count: 0, value: 0 };
        g.count++;
        if (isActive(s, today)) g.value! += s.monthly_amount;
        m.set(k, g);
      }
      return [...m.values()].sort((a, b) => b.count - a.count);
    };
    return {
      sales: all,
      totals: salesTotals(all, today),
      newInPeriod: inPeriod.length,
      newMrrInPeriod: inPeriod.reduce((t, s) => t + s.monthly_amount, 0),
      byService: group((s) => SERVICE_LABEL[s.service], live),
      byChannel: group((s) => channelOf(s.lead_source), live),
    };
  });

  const leads = section("Leads", async () => {
    const [{ data, error }, all] = await Promise.all([
      supabase.from("contacts").select("id, lead_source, created_at").eq("business_id", business.id).gte("created_at", sinceInstant).limit(5000),
      salesP,
    ]);
    if (error) throw error;
    const soldTo = new Set(all.map((s) => s.contact_id).filter(Boolean));
    const rows = (data ?? []).filter((c) => (c.created_at as string).slice(0, 10) >= since);
    const m = new Map<string, Grouped & { won: number }>();
    for (const c of rows) {
      const k = channelOf(c.lead_source as string | null);
      const g = m.get(k) ?? { key: k, count: 0, won: 0 };
      g.count++;
      if (soldTo.has(c.id as string)) g.won++;
      m.set(k, g);
    }
    return { total: rows.length, byChannel: [...m.values()].sort((a, b) => b.count - a.count) };
  });

  const social = section("Social", async () => {
    const [snaps, posts, biz] = await Promise.all([
      supabase
        .from("social_snapshots")
        .select("platform, day, followers, reach, views, engagement, profile_visits, website_clicks, source")
        .eq("business_id", business.id)
        .gte("day", lastDays(period + 60, tz)[0])
        .order("day"),
      supabase.from("social_posts").select("*").eq("business_id", business.id).gte("posted_at", sinceInstant).order("posted_at", { ascending: false }).limit(1000),
      supabase.from("businesses").select("settings").eq("id", business.id).single(),
    ]);
    if (snaps.error) throw snaps.error;
    if (posts.error) throw posts.error;
    const snapshots = (snaps.data ?? []) as Snapshot[];
    const summary = followerSummary(snapshots, since);
    const postRows = (posts.data ?? []) as SocialPostRow[];
    const types = compareContentTypes(postRows);
    const reachDaily: Record<string, number> = {};
    for (const s of snapshots) if (s.day >= since && s.reach != null) reachDaily[s.day] = (reachDaily[s.day] ?? 0) + s.reach;
    const settings = (biz.data?.settings ?? {}) as { growth?: { lastSync?: LastSync } };
    return {
      followers: [...summary.entries()].map(([platform, v]) => ({ platform, followers: v.latest.followers!, change: v.change, day: v.latest.day, source: v.latest.source })),
      posts: postRows,
      types,
      note: sampleNote(types),
      windsor: Boolean(process.env.WINDSOR_API_KEY),
      lastSync: settings.growth?.lastSync ?? null,
      reachDaily,
    };
  });

  const [w, s, l, so] = await Promise.all([website, sales, leads, social]);
  return { timezone: tz, today, days, since, website: w, sales: s, leads: l, social: so };
}

export type OutreachSection = Section<OutreachFunnel & { inCrm: number; won: number }>;

/** Cold email in the period, and how many of the people who replied are now in the CRM and bought. Slower (Sheets). */
export async function getOutreachGrowth(since: string): Promise<OutreachSection> {
  const { business } = await requireAdmin();
  const supabase = await createClient();
  return section("Cold email", async () => {
    const funnel = await outreachFunnel(supabase, business.id, since);
    const emails = new Set(funnel.repliedEmails);
    let inCrm = 0;
    let won = 0;
    if (emails.size) {
      // Contacts keep emails as typed (unique on lower(email)), so match case-insensitively here, not with .in().
      const { data: all, error } = await supabase.from("contacts").select("id, email").eq("business_id", business.id).not("email", "is", null).limit(20000);
      if (error) throw error;
      const data = (all ?? []).filter((c) => emails.has(String(c.email).trim().toLowerCase()));
      inCrm = data.length;
      const ids = data.map((c) => c.id as string).slice(0, 500);
      if (ids.length) {
        const { data: sold } = await supabase.from("sales").select("contact_id").eq("business_id", business.id).in("contact_id", ids);
        won = new Set((sold ?? []).map((x) => x.contact_id)).size;
      }
    }
    return { ...funnel, inCrm, won };
  });
}
