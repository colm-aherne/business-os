/* Growth: pure helpers for the Growth page (website visits, social numbers, content experiments). No secrets. */

export const PLATFORMS = ["instagram", "facebook", "tiktok", "google", "linkedin", "youtube"] as const;
export type Platform = (typeof PLATFORMS)[number];
export const PLATFORM_LABEL: Record<Platform, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  google: "Google Business",
  linkedin: "LinkedIn",
  youtube: "YouTube",
};
/** The platforms Ringly posts to, always shown on the page (connected or not). */
export const MAIN_PLATFORMS: Platform[] = ["instagram", "facebook", "tiktok"];

/**
 * Content types to file posts under. The video renderer's formats (ringly-social/video: chat, kinetic, cards, pov),
 * the image posts and the rest. Anything else typed in is kept as it is.
 */
export const CONTENT_TYPES = [
  "chat video",
  "kinetic video",
  "cards video",
  "pov video",
  "ai footage video",
  "talking head",
  "tip image",
  "photo post",
  "carousel",
  "partnership",
  "behind the scenes",
  "announcement",
  "other",
] as const;

export const GROWTH_PERIODS = [7, 30, 90] as const;
export type GrowthPeriod = (typeof GROWTH_PERIODS)[number];

/* ---------------- website ---------------- */

export type Hit = {
  occurred_at: string;
  path: string;
  referrer: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  device: string;
  country: string;
  entry: boolean;
};

const SOURCE_BY_HOST: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, "Instagram"],
  [/(^|\.)facebook\.com$|(^|\.)fb\.(com|me)$/, "Facebook"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, "LinkedIn"],
  [/(^|\.)google\.[a-z.]+$/, "Google"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)(t\.co|twitter\.com|x\.com)$/, "X"],
  [/(^|\.)youtube\.com$|^youtu\.be$/, "YouTube"],
  [/mail\.|outlook\.|gmail/, "Email"],
  [/chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai/, "AI assistants"],
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where a visit came from: the utm_source if the link had one, else the referring site, else "Direct". */
export function sourceOf(h: Pick<Hit, "utm_source" | "referrer">): string {
  const utm = h.utm_source.trim().toLowerCase();
  if (utm) {
    const known: Record<string, string> = { ig: "Instagram", instagram: "Instagram", fb: "Facebook", facebook: "Facebook", tiktok: "TikTok", tt: "TikTok", email: "Email", linkedin: "LinkedIn", google: "Google", gbp: "Google Business" };
    return known[utm] ?? cap(utm);
  }
  const host = h.referrer.trim().toLowerCase();
  if (!host) return "Direct";
  return SOURCE_BY_HOST.find(([re]) => re.test(host))?.[1] ?? host.replace(/^www\./, "");
}

export type Count = { key: string; views: number; visits: number };

function countBy(hits: Hit[], keyOf: (h: Hit) => string, limit = 10): Count[] {
  const m = new Map<string, Count>();
  for (const h of hits) {
    const key = keyOf(h);
    if (!key) continue;
    const c = m.get(key) ?? { key, views: 0, visits: 0 };
    c.views++;
    if (h.entry) c.visits++;
    m.set(key, c);
  }
  return [...m.values()].sort((a, b) => b.visits - a.visits || b.views - a.views).slice(0, limit);
}

/** Calendar day of an instant in a time zone, YYYY-MM-DD. */
export function dayIn(iso: string | number | Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

/** The last n calendar days ending today in timeZone, oldest first. */
export function lastDays(n: number, timeZone: string, now = new Date()): string[] {
  const today = dayIn(now, timeZone);
  const [y, m, d] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(y, m - 1, d - (n - 1 - i))).toISOString().slice(0, 10));
}

export type WebsiteSummary = {
  views: number;
  /** Visits: views that started a visit (arrived from another site or typed in). */
  visits: number;
  daily: { day: string; views: number; visits: number }[];
  pages: Count[];
  sources: Count[];
  campaigns: Count[];
  devices: Count[];
  countries: Count[];
};

export function summariseHits(hits: Hit[], days: string[], timeZone: string): WebsiteSummary {
  const byDay = new Map(days.map((d) => [d, { day: d, views: 0, visits: 0 }]));
  for (const h of hits) {
    const row = byDay.get(dayIn(h.occurred_at, timeZone));
    if (!row) continue;
    row.views++;
    if (h.entry) row.visits++;
  }
  const entries = hits.filter((h) => h.entry);
  return {
    views: hits.length,
    visits: entries.length,
    daily: [...byDay.values()],
    pages: countBy(hits, (h) => h.path),
    sources: countBy(entries, sourceOf),
    campaigns: countBy(entries, (h) => [h.utm_campaign, h.utm_content].filter(Boolean).join(" · ")),
    devices: countBy(entries, (h) => (h.device ? cap(h.device) : "")),
    countries: countBy(entries, (h) => h.country),
  };
}

/* ---------------- social ---------------- */

export type SocialPostRow = {
  id: string;
  platform: Platform;
  external_id: string;
  url: string | null;
  posted_at: string | null;
  media_type: string | null;
  caption: string | null;
  content_type: string | null;
  content_type_set: boolean;
  views: number | null;
  reach: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
  avg_watch_ms: number | null;
  source: string;
  metrics_at: string | null;
};

export type Snapshot = {
  platform: Platform;
  day: string;
  followers: number | null;
  reach: number | null;
  views: number | null;
  engagement: number | null;
  profile_visits: number | null;
  website_clicks: number | null;
  source: string;
};

/** Likes + comments + shares + saves. */
export const interactionsOf = (p: Pick<SocialPostRow, "likes" | "comments" | "shares" | "saves">) => (p.likes ?? 0) + (p.comments ?? 0) + (p.shares ?? 0) + (p.saves ?? 0);

/**
 * A first guess at a post's content type from what the platform says it is, or null when only a person can tell
 * (videos: chat, kinetic, cards, POV and AI footage all look the same to the platform). People can change it.
 */
export function guessContentType(mediaType: string | null | undefined, caption: string | null | undefined): string | null {
  const t = String(mediaType ?? "").toUpperCase();
  const c = String(caption ?? "").toLowerCase();
  if (/partner|collab|thanks @/.test(c)) return "partnership";
  if (t === "CAROUSEL_ALBUM") return "carousel";
  if (t === "IMAGE") return "photo post";
  return null;
}

export type TypeStats = {
  type: string;
  posts: number;
  /** Averages over the posts that have the number. */
  views: number | null;
  reach: number | null;
  interactions: number | null;
  /** Interactions per reach (or per view when there's no reach), over the posts with both. */
  rate: number | null;
  best: SocialPostRow | null;
};

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Per content type: how many posts and how they did on average. Sorted by average views. */
export function compareContentTypes(posts: SocialPostRow[]): TypeStats[] {
  const groups = new Map<string, SocialPostRow[]>();
  for (const p of posts) {
    const k = p.content_type?.trim() || "unlabelled";
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  return [...groups.entries()]
    .map(([type, ps]) => {
      const withViews = ps.filter((p) => p.views != null);
      const withReach = ps.filter((p) => p.reach != null);
      const rated = ps.filter((p) => (p.reach ?? p.views ?? 0) > 0);
      const interactions = rated.reduce((t, p) => t + interactionsOf(p), 0);
      const denom = rated.reduce((t, p) => t + (p.reach ?? p.views ?? 0), 0);
      return {
        type,
        posts: ps.length,
        views: avg(withViews.map((p) => p.views!)),
        reach: avg(withReach.map((p) => p.reach!)),
        interactions: avg(ps.map(interactionsOf)),
        rate: denom ? interactions / denom : null,
        best: [...ps].sort((a, b) => (b.views ?? b.reach ?? 0) - (a.views ?? a.reach ?? 0))[0] ?? null,
      };
    })
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
}

/** How sure a comparison is, from the smallest group's size. Small samples shouldn't crown a winner. */
export function sampleNote(stats: TypeStats[]): string {
  const labelled = stats.filter((s) => s.type !== "unlabelled");
  if (labelled.length < 2) return "Label posts with at least two content types to compare them.";
  const small = Math.min(...labelled.map((s) => s.posts));
  if (small < 5) return "Too few posts to call a winner yet: aim for at least 5 of each type before deciding.";
  if (small < 10) return "Early signal only: differences under about 30% can be luck at this size.";
  return "Enough posts for a fair comparison.";
}

/** Latest snapshot per platform, and the follower change since `since` (the closest earlier snapshot). */
export function followerSummary(snaps: Snapshot[], since: string) {
  const out = new Map<Platform, { latest: Snapshot; change: number | null }>();
  for (const platform of PLATFORMS) {
    const mine = snaps.filter((s) => s.platform === platform && s.followers != null).sort((a, b) => a.day.localeCompare(b.day));
    const latest = mine.at(-1);
    if (!latest) continue;
    const base = [...mine].reverse().find((s) => s.day <= since) ?? mine[0];
    out.set(platform, { latest, change: base && base !== latest ? latest.followers! - base.followers! : null });
  }
  return out;
}
