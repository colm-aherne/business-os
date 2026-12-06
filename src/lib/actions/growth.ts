"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { PLATFORMS } from "@/lib/growth";
import { runCollectors } from "@/lib/growth-server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { actionContext, adminOnly, failed, formObject, invalid, isoDate, uuid, type ActionResult } from "./shared";

const optCount = (label: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined ? undefined : Number(v.replace(/[,\s]/g, ""))))
    .pipe(z.number({ message: `${label} must be a whole number.` }).int(`${label} must be a whole number.`).min(0, `${label} can't be negative.`).max(2_000_000_000).optional());

/** Files a post under a content type (or clears it). A label set here is never overwritten by a sync. */
export async function setPostContentType(id: string, contentType: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const type = contentType.trim().toLowerCase().slice(0, 50);
  if (!uuid.safeParse(id).success) return failed("Unknown post.");
  const { data, error } = await supabase
    .from("social_posts")
    .update({ content_type: type || null, content_type_set: Boolean(type) })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't label this post.", error);
  if (!data?.length) return failed("That post no longer exists.");
  refresh();
  return { ok: true, message: type ? `Filed under “${type}”` : "Label cleared" };
}

const snapshotForm = z.object({
  platform: z.enum(PLATFORMS),
  day: isoDate,
  followers: optCount("Followers"),
  reach: optCount("Reach"),
  views: optCount("Views"),
  profile_visits: optCount("Profile visits"),
  website_clicks: optCount("Website clicks"),
});

/** For platforms with no automatic feed (Facebook and TikTok for now): type in the numbers from the app. */
export async function saveSnapshot(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = snapshotForm.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const s = parsed.data;
  if ([s.followers, s.reach, s.views, s.profile_visits, s.website_clicks].every((v) => v === undefined)) {
    return { ok: false, fieldErrors: { followers: "Enter at least one number." } };
  }
  const row: Record<string, unknown> = { business_id: business.id, platform: s.platform, day: s.day, source: "manual" };
  for (const k of ["followers", "reach", "views", "profile_visits", "website_clicks"] as const) if (s[k] !== undefined) row[k] = s[k];
  const { error } = await supabase.from("social_snapshots").upsert(row, { onConflict: "business_id,platform,day" });
  if (error) return failed("We couldn't save those numbers.", error);
  refresh();
  return { ok: true, message: "Numbers saved" };
}

const postForm = z.object({
  platform: z.enum(PLATFORMS),
  url: z.url("Paste the post's link.").max(500),
  posted_on: isoDate,
  content_type: z.string().trim().min(1, "Pick a content type.").max(50),
  caption: z.string().max(5000).optional(),
  views: optCount("Views"),
  reach: optCount("Reach"),
  likes: optCount("Likes"),
  comments: optCount("Comments"),
  shares: optCount("Shares"),
  saves: optCount("Saves"),
});

/** Adds (or updates, by link) a post typed in by hand, e.g. a TikTok with its numbers from TikTok Studio. */
export async function savePost(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = postForm.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const p = parsed.data;
  const row = {
    business_id: business.id,
    platform: p.platform,
    external_id: p.url.replace(/[?#].*$/, "").replace(/\/$/, "").slice(0, 200),
    url: p.url,
    posted_at: `${p.posted_on}T12:00:00Z`,
    caption: p.caption ?? null,
    content_type: p.content_type.toLowerCase(),
    content_type_set: true,
    views: p.views ?? null,
    reach: p.reach ?? null,
    likes: p.likes ?? null,
    comments: p.comments ?? null,
    shares: p.shares ?? null,
    saves: p.saves ?? null,
    source: "manual",
    metrics_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("social_posts").upsert(row, { onConflict: "business_id,platform,external_id" });
  if (error) return failed("We couldn't save that post.", error);
  refresh();
  return { ok: true, message: "Post saved" };
}

/** Runs the daily social sync now. */
export async function syncSocialNow(): Promise<ActionResult> {
  const { business } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!process.env.WINDSOR_API_KEY) return failed("No automatic feed is set up yet: add WINDSOR_API_KEY (see the note on this page).");
  if (!adminConfigured()) return failed("SUPABASE_SERVICE_ROLE_KEY isn't set.");
  const results = await runCollectors(createAdminClient(), business.id);
  refresh();
  const bad = results.filter((r) => !r.ok);
  return bad.length ? failed(`${bad[0].source}: ${bad[0].detail}`) : { ok: true, message: results.map((r) => `${r.source}: ${r.detail}`).join("; ") || "Nothing to sync" };
}
