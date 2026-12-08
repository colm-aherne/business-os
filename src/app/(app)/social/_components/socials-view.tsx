"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, ExternalLink, FlaskConical, Loader2, RefreshCw, Sparkles, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatRelative } from "@/lib/format";
import { CONTROL_EVERY_MIN, OFFLINE_AFTER_MIN, type AutomationAction, type AutomationRequest } from "@/lib/ringly/automations-registry";
import type { SocialPostRow } from "@/lib/growth";
import type { SocialData, SocialPlatform, SocialPlatformState, SocialPost } from "@/lib/ringly/social-types";
import { cn } from "@/lib/utils";
import { SocialTracker } from "./social-tracker";

const API = "/api/outreach";
const ALL_PLATFORMS: SocialPlatform[] = ["facebook", "instagram", "tiktok", "google"];
const NAME: Record<SocialPlatform, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", google: "Google" };
/** Google Business only shows once its poster is running (apps-script/google-business). */
const platformsOf = (d: SocialData) => ALL_PLATFORMS.filter((k) => k !== "google" || d.googleOn || d.posts.some((p) => p.google !== "none"));

const STATE: Record<SocialPlatformState, { label: string; tone: string }> = {
  scheduled: { label: "Scheduled", tone: "border-border text-muted-foreground" },
  posted: { label: "Posted", tone: "border-success/40 text-success" },
  drafted: { label: "In TikTok inbox", tone: "border-ai/40 text-ai" },
  waiting: { label: "Waiting", tone: "border-warning/40 text-warning" },
  due: { label: "Sending", tone: "border-ai/40 text-ai" },
  failed: { label: "Failed", tone: "border-destructive/50 text-destructive" },
  missed: { label: "Missed", tone: "border-destructive/50 text-destructive" },
  skipped: { label: "Skipped", tone: "border-border text-muted-foreground line-through" },
  none: { label: "Not posting", tone: "border-dashed border-border text-muted-foreground/70" },
};

const isOpen = (r: AutomationRequest) => r.status === "pending" || r.status === "running";

function useApi() {
  const router = useRouter();
  return useCallback(
    async <T,>(path: string, body?: unknown): Promise<T> => {
      const r = await fetch(`${API}/${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: "no-store",
      });
      if (r.status === 401) {
        router.push("/login?next=/social");
        throw new Error("Sign in first.");
      }
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Something went wrong.");
      return d as T;
    },
    [router],
  );
}

export function SocialsView({ performance }: { performance: { posts: SocialPostRow[]; error: string | null } }) {
  const api = useApi();
  const [data, setData] = useState<SocialData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        setData(await api<SocialData>("social"));
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load the social posts.");
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [api],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // While a request is waiting for the script, look again every 20 seconds.
  const waiting = data?.autopilot.requests.some(isOpen) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void load(true), 20_000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const setPost = useCallback((id: string, status: string) => {
    setData((d) =>
      d
        ? {
            ...d,
            posts: d.posts.map((p) => {
              if (p.id !== id) return p;
              const skipped = status === "skipped";
              const back = (k: SocialPlatform) => (skipped ? "skipped" : k === "facebook" || (k === "instagram" ? d.instagramOn : d.tiktokOn) ? "scheduled" : "none");
              return { ...p, status, canSkip: !skipped, canRestore: skipped, facebook: back("facebook"), instagram: back("instagram"), tiktok: back("tiktok"), google: skipped ? "skipped" : "none" };
            }),
          }
        : d,
    );
  }, []);

  if (!data) {
    return error ? (
      <Alert>{error}</Alert>
    ) : (
      <div className="grid gap-3" aria-busy="true">
        <div className="h-36 animate-pulse rounded-xl bg-muted/60" />
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      {error && <Alert>{error}</Alert>}
      <SocialTracker data={data} performance={performance} />
      <h2 className="-mb-2 text-base font-semibold">Autopilot queue</h2>
      <AutopilotCard data={data} api={api} onRequest={(r) => setData((d) => (d ? { ...d, autopilot: { ...d.autopilot, requests: [r, ...d.autopilot.requests.filter((x) => x.id !== r.id)] } } : d))} />
      <Summary data={data} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {platformsOf(data).map((k) => (
            <a
              key={k}
              href={data.links[k].url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {data.links[k].name} <span className="text-foreground">{data.links[k].handle}</span>
              <ExternalLink className="size-3" aria-hidden />
            </a>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={data.sheetUrl} target="_blank" rel="noreferrer">
              Queue sheet <ExternalLink className="size-3.5" aria-hidden />
            </a>
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <RefreshCw className="size-3.5" aria-hidden />}
            Refresh
          </Button>
        </div>
      </div>
      <Days data={data} api={api} onChange={setPost} />
    </div>
  );
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

/* ---------------- the autopilot's switch ---------------- */

const ASKED: Record<AutomationAction, string> = {
  enable: "Turning on",
  disable: "Turning off",
  dry_run: "Checking the setup",
  run_now: "Writing any missing posts",
};

function AutopilotCard({
  data,
  api,
  onRequest,
}: {
  data: SocialData;
  api: <T>(path: string, body?: unknown) => Promise<T>;
  onRequest: (r: AutomationRequest) => void;
}) {
  const { state, requests, account, error } = data.autopilot;
  const [confirm, setConfirm] = useState<"enable" | "run_now" | null>(null);
  const [busy, setBusy] = useState(false);
  const open = requests.find(isOpen);
  const latest = requests.find((r) => !isOpen(r));
  // Times are measured from when this data was loaded (render stays pure).
  const heartbeatAge = state?.heartbeat ? (Date.parse(data.checkedAt) - Date.parse(state.heartbeat)) / 60_000 : Infinity;
  const offline = state && heartbeatAge > OFFLINE_AFTER_MIN;
  const usable = Boolean(state?.available) && !error;

  const ask = async (action: AutomationAction) => {
    setBusy(true);
    try {
      const r = await api<AutomationRequest>("automations/request", { account, automation: "socialAutopilot", action });
      onRequest(r);
      return { ok: true as const, message: `Sent. The script carries it out within ${CONTROL_EVERY_MIN} minutes.` };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : "That couldn't be sent." };
    } finally {
      setBusy(false);
    }
  };
  const askNow = async (action: AutomationAction) => {
    const r = await ask(action);
    if (r.ok) toast.success(r.message);
    else toast.error(r.message);
  };

  let status: React.ReactNode;
  if (error) status = <span className="text-warning">Couldn&apos;t read the switch: {error}</span>;
  else if (!state)
    status = (
      <span className="text-muted-foreground">
        The main account&apos;s script hasn&apos;t reported yet. Add the latest Automations.gs (Outreach → Automations → Download) to its Apps Script project and run
        automationsInstall.
      </span>
    );
  else if (!state.available) status = <span className="text-muted-foreground">The main account&apos;s copy of the script doesn&apos;t have the social autopilot (Autopost.gs).</span>;
  else
    status = (
      <span className={state.on ? "text-success" : "text-muted-foreground"}>
        {state.on ? "On" : "Off"}
        {state.on && !state.scheduled && <span className="text-warning"> · its triggers aren&apos;t installed</span>}
        {offline && <span className="text-warning"> · last heard from {formatRelative(state.heartbeat)}</span>}
      </span>
    );

  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="size-4 text-ai" aria-hidden />
            Autopilot
          </h2>
          <p className="text-xs text-muted-foreground">
            Plans tomorrow at about 18:05 · posts every 15 minutes as each one is due · Facebook and Instagram through Make
            {data.tiktokOn ? " · TikTok as inbox drafts" : ""}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          {status}
          <Switch
            checked={Boolean(state?.on)}
            disabled={!usable || busy || Boolean(open && (open.action === "enable" || open.action === "disable"))}
            onCheckedChange={(v) => (v ? setConfirm("enable") : void askNow("disable"))}
            aria-label="Social autopilot on or off"
          />
        </label>
      </div>
      <div className="grid gap-3 px-4 py-3 text-sm">
        {state?.lastRun && (
          <p className="text-muted-foreground">
            Last planning run {formatRelative(state.lastRun)}:{" "}
            <span className={state.lastOk === false ? "text-destructive" : "text-foreground"}>{state.lastOk === false ? state.lastError || state.lastSummary : state.lastSummary || "done"}</span>
          </p>
        )}
        {open && (
          <p className="flex items-center gap-2 text-ai">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            {ASKED[open.action as AutomationAction] ?? "Working"}… the script picks this up within {CONTROL_EVERY_MIN} minutes.
          </p>
        )}
        {latest && latest.output && (
          <details className="rounded-lg border bg-muted/30 px-3 py-2">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              {ASKED[latest.action as AutomationAction] ?? latest.action}: {latest.status === "done" ? "done" : latest.status} {formatRelative(latest.finishedAt ?? latest.requestedAt)}
            </summary>
            <pre className="mt-2 text-xs whitespace-pre-wrap text-foreground">{latest.output}</pre>
          </details>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={!usable || busy} onClick={() => void askNow("dry_run")}>
            <FlaskConical className="size-3.5" aria-hidden />
            Check setup
          </Button>
          <Button variant="outline" size="sm" disabled={!usable || busy || !state?.on} onClick={() => setConfirm("run_now")}>
            <Sparkles className="size-3.5" aria-hidden />
            Write missing posts now
          </Button>
        </div>
      </div>
      <ConfirmAction
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === "enable" ? "Turn the social autopilot on?" : "Write any missing posts now?"}
        description={
          confirm === "enable" ? (
            <span className="grid gap-2">
              <span>It writes up to 10 posts a day and posts each one at its time.</span>
              <span className="text-foreground">Posts go out publicly on Ringly&apos;s Facebook Page and Instagram.</span>
            </span>
          ) : (
            "Fills any of today's and tomorrow's slots that are still empty, as the evening run does. Nothing goes out until each post's time, and you can skip them here first."
          )
        }
        confirmLabel={confirm === "enable" ? "Turn on" : "Write posts"}
        destructive={false}
        action={() => ask(confirm ?? "dry_run")}
      />
    </section>
  );
}

/* ---------------- numbers ---------------- */

function dayKey(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
}

function Summary({ data }: { data: SocialData }) {
  const now = Date.parse(data.checkedAt);
  const today = dayKey(new Date(now).toISOString(), data.timeZone);
  const tomorrow = dayKey(new Date(now + 864e5).toISOString(), data.timeZone);
  const onDay = (d: string) => data.posts.filter((p) => dayKey(p.at, data.timeZone) === d);
  const t = onDay(today);
  const tm = onDay(tomorrow);
  const problems = data.posts.filter((p) => platformsOf(data).some((k) => p[k] === "failed" || p[k] === "missed"));
  const cards = [
    { label: "Posted today", value: t.filter((p) => p.facebook === "posted").length, of: t.filter((p) => p.status !== "skipped").length },
    { label: "Still to go today", value: t.filter((p) => p.facebook === "scheduled").length },
    { label: "Planned for tomorrow", value: tm.filter((p) => p.status !== "skipped").length, note: tm.some((p) => p.status === "skipped") ? `${tm.filter((p) => p.status === "skipped").length} skipped` : "" },
    { label: "Problems, last 3 days", value: problems.length, bad: problems.length > 0 },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {cards.map((c) => (
        <div key={c.label} className="rounded-xl border bg-card px-4 py-3">
          <p className="text-xs text-muted-foreground">{c.label}</p>
          <p className={cn("mt-1 text-2xl font-semibold tabular-nums", c.bad && "text-destructive")}>
            {c.value}
            {c.of !== undefined && <span className="text-sm font-normal text-muted-foreground"> / {c.of}</span>}
          </p>
          {c.note && <p className="text-xs text-muted-foreground">{c.note}</p>}
        </div>
      ))}
    </div>
  );
}

/* ---------------- the posts ---------------- */

function Days({ data, api, onChange }: { data: SocialData; api: <T>(path: string, body?: unknown) => Promise<T>; onChange: (id: string, status: string) => void }) {
  const groups = useMemo(() => {
    const today = dayKey(data.checkedAt, data.timeZone);
    const byDay = new Map<string, SocialPost[]>();
    for (const p of data.posts) {
      const d = dayKey(p.at, data.timeZone);
      byDay.set(d, [...(byDay.get(d) ?? []), p]);
    }
    const days = [...byDay.keys()];
    // Today first, then the days ahead, then the past (most recent first).
    const ahead = days.filter((d) => d >= today).sort();
    const past = days.filter((d) => d < today).sort().reverse();
    return [...ahead, ...past].map((d) => ({ day: d, posts: byDay.get(d)! }));
  }, [data]);

  if (!groups.length) {
    return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">Nothing in the queue for the last 3 days or ahead.</p>;
  }

  const label = (d: string) => {
    const now = Date.parse(data.checkedAt);
    const today = dayKey(data.checkedAt, data.timeZone);
    const tomorrow = dayKey(new Date(now + 864e5).toISOString(), data.timeZone);
    const yesterday = dayKey(new Date(now - 864e5).toISOString(), data.timeZone);
    const name = new Intl.DateTimeFormat("en-IE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
    return d === today ? `Today · ${name}` : d === tomorrow ? `Tomorrow · ${name}` : d === yesterday ? `Yesterday · ${name}` : name;
  };

  return (
    <div className="grid gap-6">
      {groups.map((g) => (
        <section key={g.day} aria-label={label(g.day)}>
          <h2 className="mb-2 text-sm font-semibold">
            {label(g.day)} <span className="font-normal text-muted-foreground">· {g.posts.length} {g.posts.length === 1 ? "post" : "posts"}</span>
          </h2>
          <ul className="grid gap-2">
            {g.posts.map((p) => (
              <PostRow key={p.id} post={p} platforms={platformsOf(data)} timeZone={data.timeZone} api={api} onChange={onChange} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function PostRow({
  post: p,
  platforms,
  timeZone,
  api,
  onChange,
}: {
  post: SocialPost;
  platforms: SocialPlatform[];
  timeZone: string;
  api: <T>(path: string, body?: unknown) => Promise<T>;
  onChange: (id: string, status: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const time = new Intl.DateTimeFormat("en-IE", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(p.at));
  const skipped = p.status === "skipped";

  const toggle = async (skip: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ id: string; status: string }>("social/skip", { id: p.id, skip });
      onChange(r.id, r.status);
      toast.success(skip ? "Skipped. It won't be posted." : "Back in. It'll go out at its time.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't work.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className={cn("rounded-xl border bg-card", skipped && "opacity-60")}>
      <div className="flex gap-3 p-3">
        {p.image ? (
          <a href={p.imageLink} target="_blank" rel="noreferrer" className="shrink-0" aria-label={`Open the image for “${p.headline}”`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- Drive images, sized by Google */}
            <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-20 w-16 rounded-md border bg-muted object-cover" />
          </a>
        ) : (
          <div className="h-20 w-16 shrink-0 rounded-md border border-dashed bg-muted/40" aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground tabular-nums">
                {time}
                {p.eyebrow && <span> · {p.eyebrow}</span>}
                {!p.auto && <span> · scheduled by hand</span>}
              </p>
              <p className={cn("font-medium text-balance", skipped && "line-through")}>{p.headline || p.facebookCaption.split("\n")[0] || "(no headline)"}</p>
            </div>
            {(p.canSkip || p.canRestore) && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void toggle(p.canSkip)}>
                {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : p.canSkip ? <X className="size-3.5" aria-hidden /> : <Undo2 className="size-3.5" aria-hidden />}
                {p.canSkip ? "Skip" : "Bring back"}
              </Button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {platforms.map((k) => (
              <span key={k} className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[0.7rem] font-medium", STATE[p[k]].tone)}>
                <span className="text-foreground/80">{NAME[k]}</span>
                {STATE[p[k]].label}
              </span>
            ))}
          </div>
          {p.error && <p className="mt-2 text-xs text-destructive">{p.error}</p>}
          {(p.facebookCaption || p.instagramCaption) && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-muted-foreground">Captions</summary>
              <div className="mt-2 grid gap-3 text-sm md:grid-cols-2">
                {p.facebookCaption && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Facebook</p>
                    <p className="whitespace-pre-wrap">{p.facebookCaption}</p>
                  </div>
                )}
                {p.instagramCaption && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Instagram</p>
                    <p className="whitespace-pre-wrap">{p.instagramCaption}</p>
                  </div>
                )}
              </div>
            </details>
          )}
        </div>
      </div>
    </li>
  );
}
