"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Film, ImageIcon } from "lucide-react";
import { NativeSelect } from "@/components/native-select";
import { formatRelative } from "@/lib/format";
import { interactionsOf, type SocialPostRow } from "@/lib/growth";
import type { SocialData, SocialPlatform, SocialPlatformState, SocialPost } from "@/lib/ringly/social-types";
import { cn } from "@/lib/utils";

/*
 * The Social tab's tracker: every Instagram, Facebook and TikTok post the autopilot has put out in the last 90 days,
 * counted per platform, per week and per content type, with the full post log underneath. Read from the same
 * Ringly Social Queue sheet as the autopilot view; nothing here posts.
 */

const NAME: Record<SocialPlatform, string> = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", google: "Google" };
const BAR: Record<SocialPlatform, string> = { instagram: "bg-chart-1", facebook: "bg-chart-2", tiktok: "bg-chart-3", google: "bg-chart-4" };
const OUT: SocialPlatformState[] = ["posted", "drafted"];
const BAD: SocialPlatformState[] = ["failed", "missed"];
const PERIODS = [
  [7, "Last 7 days"],
  [30, "Last 30 days"],
  [90, "Last 90 days"],
] as const;

type Period = (typeof PERIODS)[number][0];

type Performance = { posts: SocialPostRow[]; error: string | null };

export function SocialTracker({ data, performance }: { data: SocialData; performance: Performance }) {
  const platforms = useMemo<SocialPlatform[]>(
    () => (["instagram", "facebook", "tiktok", "google"] as const).filter((k) => k !== "google" || data.history.some((p) => p.google !== "none")),
    [data.history],
  );
  const [period, setPeriod] = useState<Period>(30);
  const [only, setOnly] = useState<SocialPlatform | "all">("all");

  // "Now" is when the data was read, so the page renders the same every time.
  const now = Date.parse(data.checkedAt) || 0;
  const since = now - period * 864e5;
  const inPeriod = data.history.filter((p) => Date.parse(p.at) >= since);
  const shown = only === "all" ? platforms : [only];
  const log = inPeriod.filter((p) => shown.some((k) => p[k] !== "none"));

  return (
    <section className="grid gap-4" aria-labelledby="tracker-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tracker-h" className="text-base font-semibold">
          Post tracker
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Platform">
            {(["all", ...platforms] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={only === k}
                onClick={() => setOnly(k)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:border-foreground/30",
                  only === k && "border-foreground bg-foreground text-background",
                )}
              >
                {k === "all" ? "All platforms" : NAME[k]}
              </button>
            ))}
          </div>
          <NativeSelect aria-label="Period" value={period} onChange={(e) => setPeriod(Number(e.target.value) as Period)} className="min-w-32">
            {PERIODS.map(([d, l]) => (
              <option key={d} value={d}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((k) => (
          <PlatformCard key={k} platform={k} posts={inPeriod} data={data} />
        ))}
        {only === "all" && <MixCard posts={log} />}
      </div>

      <Engagement performance={performance} platforms={shown.filter((k) => k !== "google")} since={since} />
      <WeeklyChart posts={inPeriod} platforms={shown} period={period} now={now} />
      <PostLog posts={log} platforms={shown} />
    </section>
  );
}

function PlatformCard({ platform, posts, data }: { platform: SocialPlatform; posts: SocialPost[]; data: SocialData }) {
  const mine = posts.filter((p) => p[platform] !== "none" && p[platform] !== "skipped");
  const out = mine.filter((p) => OUT.includes(p[platform]));
  const bad = mine.filter((p) => BAD.includes(p[platform]));
  const rate = mine.length ? Math.round((out.length / mine.length) * 100) : null;
  const last = out[0]?.at;
  const link = data.links[platform];
  return (
    <div className="grid gap-1 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium">
          <i className={cn("size-2.5 rounded-sm", BAR[platform])} aria-hidden />
          {NAME[platform]}
        </span>
        <a href={link.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          {link.handle}
          <ExternalLink className="size-3" aria-hidden />
        </a>
      </div>
      <b className="font-mono text-3xl font-semibold tabular-nums">{out.length}</b>
      <span className="text-xs text-muted-foreground">
        {platform === "tiktok" ? "posted or sent to the TikTok inbox" : "posts went out"}
        {rate !== null && ` · ${rate}% of planned`}
      </span>
      <span className={cn("text-xs", bad.length ? "text-destructive" : "text-muted-foreground")}>
        {bad.length ? `${bad.length} failed or missed` : "None failed"}
        {last ? ` · last ${formatRelative(last)}` : " · nothing yet"}
      </span>
    </div>
  );
}

function MixCard({ posts }: { posts: SocialPost[] }) {
  const video = posts.filter((p) => p.kind === "video").length;
  const image = posts.length - video;
  const pct = posts.length ? Math.round((video / posts.length) * 100) : 0;
  return (
    <div className="grid gap-1 rounded-xl border bg-card p-4">
      <span className="text-sm font-medium">Content mix</span>
      <div className="flex items-baseline gap-4 font-mono tabular-nums">
        <span className="inline-flex items-center gap-1.5 text-2xl font-semibold">
          <ImageIcon className="size-4 text-muted-foreground" aria-label="Images" />
          {image}
        </span>
        <span className="inline-flex items-center gap-1.5 text-2xl font-semibold">
          <Film className="size-4 text-muted-foreground" aria-label="Videos" />
          {video}
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <i className="block h-full bg-ai" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs text-muted-foreground">{pct}% video (Reels and TikToks)</span>
    </div>
  );
}

/** Posts that went out, per week (Monday start) and platform. */
function WeeklyChart({ posts, platforms, period, now }: { posts: SocialPost[]; platforms: SocialPlatform[]; period: number; now: number }) {
  const weeks = useMemo(() => {
    const monday = (t: number) => {
      const d = new Date(t);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      return d.getTime();
    };
    const n = Math.max(2, Math.ceil(period / 7));
    const start = monday(now) - (n - 1) * 7 * 864e5;
    const rows = Array.from({ length: n }, (_, i) => ({ start: start + i * 7 * 864e5, counts: {} as Partial<Record<SocialPlatform, number>> }));
    for (const p of posts) {
      const i = Math.floor((monday(Date.parse(p.at)) - start) / (7 * 864e5));
      if (i < 0 || i >= n) continue;
      for (const k of platforms) if (OUT.includes(p[k])) rows[i].counts[k] = (rows[i].counts[k] ?? 0) + 1;
    }
    return rows;
  }, [posts, platforms, period, now]);
  const max = Math.max(1, ...weeks.map((w) => platforms.reduce((s, k) => s + (w.counts[k] ?? 0), 0)));

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">Posts per week</h3>
        <span className="flex flex-wrap gap-3 text-xs text-muted-foreground">
          {platforms.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <i className={cn("size-2 rounded-sm", BAR[k])} aria-hidden />
              {NAME[k]}
            </span>
          ))}
        </span>
      </div>
      <div className="flex h-36 items-stretch gap-1.5" role="img" aria-label="Posts that went out each week, by platform">
        {weeks.map((w) => {
          const total = platforms.reduce((s, k) => s + (w.counts[k] ?? 0), 0);
          const label = new Date(w.start).toLocaleDateString("en-IE", { day: "numeric", month: "short" });
          return (
            <div key={w.start} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`Week of ${label}: ${total}`}>
              <span className="h-4 font-mono text-[0.65rem] text-muted-foreground">{total || ""}</span>
              <div className="flex w-full max-w-8 flex-1 flex-col-reverse overflow-hidden rounded-md bg-muted/60">
                {platforms.map((k) => (
                  <i key={k} className={cn("block w-full", BAR[k])} style={{ height: `${((w.counts[k] ?? 0) / max) * 100}%` }} />
                ))}
              </div>
              <span className="truncate font-mono text-[0.65rem] text-muted-foreground">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const PILL: Record<SocialPlatformState, string> = {
  posted: "border-success/40 text-success",
  drafted: "border-ai/40 text-ai",
  failed: "border-destructive/50 text-destructive",
  missed: "border-destructive/50 text-destructive",
  waiting: "border-warning/40 text-warning",
  due: "border-ai/40 text-ai",
  scheduled: "border-border text-muted-foreground",
  skipped: "border-border text-muted-foreground line-through",
  none: "border-dashed border-border text-muted-foreground/60",
};
const PILL_LABEL: Partial<Record<SocialPlatformState, string>> = { drafted: "inbox", due: "sending" };

function PostLog({ posts, platforms }: { posts: SocialPost[]; platforms: SocialPlatform[] }) {
  const [shown, setShown] = useState(25);
  if (!posts.length) {
    return <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">No posts in this period.</p>;
  }
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <h3 className="border-b px-4 py-2.5 text-sm font-medium">
        Post log <span className="font-mono text-xs text-muted-foreground">{posts.length}</span>
      </h3>
      <ul className="divide-y">
        {posts.slice(0, shown).map((p) => (
          <li key={p.id} className="grid grid-cols-[3rem_1fr] gap-3 px-4 py-2.5 sm:grid-cols-[3rem_1fr_auto]">
            <a href={p.imageLink || undefined} target="_blank" rel="noreferrer" className="grid size-12 place-items-center overflow-hidden rounded-md bg-muted" aria-label="Open the image">
              {p.image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.image} alt="" className="size-full object-cover" loading="lazy" />
              ) : p.kind === "video" ? (
                <Film className="size-4 text-muted-foreground" aria-hidden />
              ) : (
                <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
              )}
            </a>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{p.headline || p.eyebrow || p.facebookCaption.slice(0, 80) || "Untitled post"}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(p.at).toLocaleString("en-IE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                {p.kind === "video" ? " · video" : ""}
                {p.error ? <span className="text-destructive"> · {p.error}</span> : null}
              </p>
            </div>
            <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-auto sm:justify-end">
              {platforms.map((k) => (
                <span key={k} className={cn("rounded-full border px-2 py-0.5 text-[0.7rem]", PILL[p[k]])}>
                  {NAME[k]}: {PILL_LABEL[p[k]] ?? p[k]}
                </span>
              ))}
              {p.facebookUrl && (
                <a href={p.facebookUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs text-ai hover:underline">
                  view
                  <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      {posts.length > shown && (
        <div className="flex justify-center border-t p-2">
          <button type="button" className="text-sm text-ai hover:underline" onClick={() => setShown((n) => n + 25)}>
            Show more
          </button>
        </div>
      )}
    </div>
  );
}

const n = (v: number) => (v >= 10_000 ? `${(v / 1000).toFixed(0)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
const sum = (ps: SocialPostRow[], f: (p: SocialPostRow) => number | null) => ps.reduce((a, p) => a + (f(p) ?? 0), 0);

/** Views and interactions per platform, and the best posts, from the stats the Growth sync stores. */
function Engagement({ performance, platforms, since }: { performance: Performance; platforms: SocialPlatform[]; since: number }) {
  const [by, setBy] = useState<"views" | "interactions">("views");
  const posts = performance.posts.filter((p) => platforms.includes(p.platform as SocialPlatform) && p.posted_at && Date.parse(p.posted_at) >= since);
  if (performance.error) return <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">{performance.error}</p>;
  if (!posts.length) {
    return (
      <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
        No views or likes recorded for this period yet. They come in with the Growth sync (Windsor.ai for Instagram and TikTok, the Page for Facebook).
      </p>
    );
  }
  const score = (p: SocialPostRow) => (by === "views" ? (p.views ?? p.reach ?? 0) : interactionsOf(p));
  const top = [...posts].sort((a, b) => score(b) - score(a)).slice(0, 8);
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <div className="overflow-hidden rounded-xl border bg-card">
        <h3 className="border-b px-4 py-2.5 text-sm font-medium">Engagement</h3>
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 text-left font-medium">Platform</th>
              <th className="px-2 py-2 text-right font-medium">Posts</th>
              <th className="px-2 py-2 text-right font-medium">Views</th>
              <th className="px-2 py-2 text-right font-medium">Likes</th>
              <th className="px-4 py-2 text-right font-medium">Comments</th>
            </tr>
          </thead>
          <tbody className="font-mono tabular-nums">
            {platforms.map((k) => {
              const ps = posts.filter((p) => p.platform === k);
              return (
                <tr key={k} className="border-t">
                  <td className="px-4 py-2 font-sans">
                    <span className="inline-flex items-center gap-2">
                      <i className={cn("size-2 rounded-sm", BAR[k])} aria-hidden />
                      {NAME[k]}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right">{ps.length}</td>
                  <td className="px-2 py-2 text-right">{n(sum(ps, (p) => p.views ?? p.reach))}</td>
                  <td className="px-2 py-2 text-right">{n(sum(ps, (p) => p.likes))}</td>
                  <td className="px-4 py-2 text-right">{n(sum(ps, (p) => p.comments))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-2">
          <h3 className="text-sm font-medium">Top posts</h3>
          <NativeSelect aria-label="Rank top posts by" value={by} onChange={(e) => setBy(e.target.value as typeof by)} className="h-7 min-w-32 text-xs">
            <option value="views">By views</option>
            <option value="interactions">By likes + comments</option>
          </NativeSelect>
        </div>
        <ol className="divide-y">
          {top.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2 text-sm">
              <i className={cn("size-2 shrink-0 rounded-sm", BAR[p.platform as SocialPlatform])} aria-label={NAME[p.platform as SocialPlatform]} />
              <span className="min-w-0 flex-1 truncate">{p.caption?.split("\n")[0] || p.content_type || "Post"}</span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {n(p.views ?? p.reach ?? 0)} views · {n(interactionsOf(p))} int.
              </span>
              {p.url && (
                <a href={p.url} target="_blank" rel="noreferrer" aria-label="Open the post" className="text-ai">
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
