import "server-only";
import { MAIN_SENDER } from "./config";
import { UserError, type Deps } from "./core";
import type { SocialData, SocialPlatformState, SocialPost } from "./social-types";

/*
 * Ringly's social posts, as the autopilot (ringly-outreach/src/Autopost.gs) queues them: one row per post in the
 * "Queue" tab of the Ringly Social Queue sheet, owned by the main outreach account. Business OS reads the queue and
 * can skip a post that hasn't gone out (or bring it back), exactly as the old dashboard's Socials tab did
 * (socialSkip in Autopost.gs): it sets the row's status to "skipped", which the poster passes over.
 * Posting itself stays with the Apps Script autopilot and Make; nothing here posts.
 */

export const SOCIAL_SHEET_ID = "1S7MwTs3DOqbJFcjjo8rFkhV_DsqxXqHwVIju0C98Lp4";
const TAB = "Queue";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const SHOW_PAST_DAYS = 3;
/** How far back the Social tab's tracker looks. */
export const HISTORY_DAYS = 90;
const q = encodeURIComponent;

export const SOCIAL_LINKS = {
  facebook: { name: "Facebook", handle: "Ringly", url: "https://www.facebook.com/profile.php?id=61596055076588", manage: "https://business.facebook.com/latest/posts/scheduled_posts?asset_id=1403482389512127" },
  instagram: { name: "Instagram", handle: "@ringly_ireland", url: "https://www.instagram.com/ringly_ireland/", manage: "https://business.facebook.com/latest/posts/scheduled_posts?asset_id=1403482389512127" },
  tiktok: { name: "TikTok", handle: "@ringly_ireland", url: "https://www.tiktok.com/@ringly_ireland", manage: "https://www.tiktok.com/tiktokstudio/content" },
  google: { name: "Google Business", handle: "Ringly", url: "https://business.google.com/", manage: "https://business.google.com/" },
} as const;

type SheetError = Error & { status?: number };

async function sheets<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      // The connection dropped or timed out before Google answered: reads are safe to try again.
      if (attempt < 2 && (init.method ?? "GET") === "GET") {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        continue;
      }
      throw e;
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.ok) return data as T;
    const msg = String(data.error?.message ?? res.status);
    const e: SheetError = new Error(
      res.status === 403 || res.status === 404
        ? `${MAIN_SENDER} can't open the Ringly Social Queue sheet (${msg}). It has to be the account that owns it.`
        : `Google Sheets answered: ${msg}`,
    );
    e.status = res.status;
    throw e;
  }
}

/* ---------------- times ---------------- */

/** Milliseconds between UTC and the wall clock in timeZone at that instant. */
function zoneOffset(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - Math.floor(ms / 1000) * 1000;
}

/** A Sheets date (serial days, in the sheet's own time zone) or a date string, as epoch ms. NaN if it isn't one. */
export function cellTime(v: unknown, timeZone: string): number {
  if (typeof v === "number") {
    const wall = Math.round((v - 25569) * 864e5);
    const first = wall - zoneOffset(wall, timeZone);
    return wall - zoneOffset(first, timeZone);
  }
  const s = String(v ?? "").trim();
  if (!s) return NaN;
  const t = Date.parse(s);
  if (!Number.isNaN(t) && /Z$|[+-]\d\d:?\d\d$/.test(s)) return t;
  const m = s.match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?$/) ?? null;
  if (m) {
    const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
    return wall - zoneOffset(wall - zoneOffset(wall, timeZone), timeZone);
  }
  return t;
}

/* ---------------- reading ---------------- */

type Raw = { head: Record<string, number>; rows: unknown[][]; timeZone: string };

async function readQueue(token: string): Promise<Raw> {
  const [meta, vals] = await Promise.all([
    sheets<{ properties?: { timeZone?: string } }>(token, `${SHEETS}/${SOCIAL_SHEET_ID}?fields=properties.timeZone`),
    sheets<{ values?: unknown[][] }>(token, `${SHEETS}/${SOCIAL_SHEET_ID}/values/${q(TAB)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`),
  ]);
  const [first = [], ...rows] = vals.values ?? [];
  const head: Record<string, number> = {};
  first.forEach((h, i) => {
    const k = String(h ?? "").trim();
    if (k && !(k in head)) head[k] = i;
  });
  for (const need of ["id", "publish_at", "status"]) {
    if (!(need in head)) throw new Error(`The Queue tab has no "${need}" column.`);
  }
  return { head, rows, timeZone: meta.properties?.timeZone || "Europe/Dublin" };
}

const text = (r: unknown[], head: Record<string, number>, k: string) => (k in head ? String(r[head[k]] ?? "").trim() : "");

/** How one post stands on one platform. Mirrors socialPosts_ in Social.gs, reading Instagram and TikTok's switch from recent rows. */
function platformState(value: string, rowStatus: string, due: boolean, auto: boolean, platformOn: boolean): SocialPlatformState {
  if (rowStatus === "skipped") return "skipped";
  if (value === "-") return "none";
  if (/^failed/i.test(value)) return "failed";
  if (/^skipped/i.test(value)) return "skipped";
  if (/^inbox\b/i.test(value)) return "drafted";
  if (value) return due ? "posted" : "scheduled";
  if (!auto) return due ? "missed" : "none";
  if (!platformOn) return "none";
  if (rowStatus === "missed") return "missed";
  if (rowStatus === "failed") return "failed";
  if (!due) return "scheduled";
  return rowStatus === "done" ? "waiting" : "due";
}

function googleState(value: string, rowStatus: string, due: boolean, auto: boolean, on: boolean): SocialPlatformState {
  if (!value && !on) return "none";
  if (rowStatus === "skipped") return "skipped";
  if (value) return platformState(value, rowStatus, due, auto, on);
  // Not decided yet: once the post has gone out, the poster picks it up (or marks it "-") within 15 minutes.
  return on && auto && due && rowStatus === "done" ? "waiting" : "none";
}

export function parseQueue(raw: Raw, now = Date.now()): { posts: SocialPost[]; history: SocialPost[]; instagramOn: boolean; tiktokOn: boolean; googleOn: boolean } {
  const { head, rows, timeZone } = raw;
  const withTime = rows
    .filter((r) => text(r, head, "id"))
    .map((r) => ({ r, at: cellTime(r[head.publish_at], timeZone) }))
    .filter((x) => !Number.isNaN(x.at));
  // The autopilot's Instagram and TikTok steps are switched on in Apps Script; whether they're on shows in what the
  // last few days' posts got.
  const recent = withTime.filter((x) => x.at <= now && now - x.at < 4 * 864e5);
  const instagramOn = recent.some((x) => /^make/i.test(text(x.r, head, "ig_media_id")) || /^\d+$/.test(text(x.r, head, "ig_media_id")));
  const tiktokOn = recent.some((x) => /^(inbox|tt)\b/i.test(text(x.r, head, "tiktok")));
  // apps-script/google-business writes "gbp <post>" (or "failed: …") into the gbp column; "-" means not for Google.
  const googleOn = recent.some((x) => /^(gbp |failed)/i.test(text(x.r, head, "gbp")));

  const toPost = ({ r, at }: { r: unknown[]; at: number }): SocialPost => {
      const status = text(r, head, "status").toLowerCase();
      const auto = text(r, head, "source") === "auto";
      const due = at <= now;
      const fb = text(r, head, "fb_post_id");
      const img = text(r, head, "image_file_id");
      const facebook = platformState(fb, status, due, auto, true);
      const sent = Boolean(fb) || ["done", "failed", "missed"].includes(status);
      return {
        id: text(r, head, "id"),
        at: new Date(at).toISOString(),
        auto,
        headline: text(r, head, "headline"),
        eyebrow: text(r, head, "eyebrow"),
        facebookCaption: text(r, head, "facebook"),
        instagramCaption: text(r, head, "instagram"),
        image: img ? `https://lh3.googleusercontent.com/d/${encodeURIComponent(img)}=w480` : "",
        imageLink: img ? `https://drive.google.com/file/d/${encodeURIComponent(img)}/view` : "",
        status,
        error: text(r, head, "error"),
        facebook,
        instagram: platformState(text(r, head, "ig_media_id"), status, due, auto, instagramOn),
        tiktok: platformState(text(r, head, "tiktok"), status, due, auto, tiktokOn),
        // Only a couple of posts a day go to Google, chosen once they've gone out, so a planned post isn't "scheduled" there.
        google: googleState(text(r, head, "gbp"), status, due, auto, googleOn),
        canSkip: auto && !sent && !due && status !== "skipped",
        canRestore: auto && status === "skipped" && !fb && !due,
        kind: /video/i.test(text(r, head, "source")) || /\.(mp4|mov)$/i.test(text(r, head, "image_file_id")) ? "video" : "image",
        facebookUrl: /^\d+(_\d+)?$/.test(fb) ? `https://www.facebook.com/${fb}` : "",
      };
  };
  const posts = withTime
    .filter((x) => now - x.at < SHOW_PAST_DAYS * 864e5)
    .map(toPost)
    .sort((a, b) => a.at.localeCompare(b.at));
  // Everything whose time has come in the tracker's window, newest first.
  const history = withTime
    .filter((x) => x.at <= now && now - x.at < HISTORY_DAYS * 864e5)
    .map(toPost)
    .sort((a, b) => b.at.localeCompare(a.at));
  return { posts, history, instagramOn, tiktokOn, googleOn };
}

async function mainToken(deps: Deps) {
  try {
    return await deps.token(MAIN_SENDER);
  } catch {
    throw new UserError(`Connect ${MAIN_SENDER} under Outreach → Accounts first: it owns the Ringly Social Queue sheet.`);
  }
}

export async function loadSocial(deps: Deps): Promise<Omit<SocialData, "autopilot">> {
  const raw = await readQueue(await mainToken(deps));
  const { posts, history, instagramOn, tiktokOn, googleOn } = parseQueue(raw);
  return {
    posts,
    history,
    instagramOn,
    tiktokOn,
    googleOn,
    timeZone: raw.timeZone,
    sheetUrl: `https://docs.google.com/spreadsheets/d/${SOCIAL_SHEET_ID}/edit`,
    links: SOCIAL_LINKS,
    checkedAt: new Date().toISOString(),
  };
}

const colLetter = (n: number) => {
  let s = "";
  for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

/** Skips a planned post (skip = true) or brings it back. Only autopilot posts that haven't gone out, as in socialSkip. */
export async function skipSocialPost(deps: Deps, input: { id: unknown; skip: unknown }): Promise<{ id: string; status: string }> {
  const id = String(input.id ?? "").trim();
  if (!id || id.length > 100) throw new UserError("That post isn't recognised. Refresh the page.");
  const skip = input.skip !== false;
  const token = await mainToken(deps);
  const raw = await readQueue(token);
  const i = raw.rows.findIndex((r) => text(r, raw.head, "id") === id);
  if (i === -1) throw new UserError("That post isn't in the queue any more. Refresh the page.");
  const r = raw.rows[i];
  const status = text(r, raw.head, "status").toLowerCase();
  const at = cellTime(r[raw.head.publish_at], raw.timeZone);
  if (text(r, raw.head, "source") !== "auto") throw new UserError("Only autopilot posts can be skipped here; that one was scheduled somewhere else.");
  if (text(r, raw.head, "fb_post_id") || ["done", "failed", "missed"].includes(status)) throw new UserError("That post has already gone out.");
  if (!(at > Date.now())) throw new UserError("That post's time has come, so it can't be changed now.");
  const next = skip ? "skipped" : "";
  if (status !== next) {
    const cell = `${TAB}!${colLetter(raw.head.status)}${i + 2}`;
    await sheets(token, `${SHEETS}/${SOCIAL_SHEET_ID}/values/${q(cell)}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [[next]] }),
    });
  }
  return { id, status: next };
}
