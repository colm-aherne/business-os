"use client";

import { useState } from "react";
import { BellRing, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { SNOOZE, initials, labelOf, nowISO, toneOf, today, type Tone } from "@/lib/ringly/view";
import { useOutreach } from "./store";

const TONE: Record<Tone, string> = {
  info: "border-ai/40 text-ai",
  warn: "border-warning/40 text-warning",
  good: "border-success/40 text-success",
  idle: "border-border text-muted-foreground",
  bad: "border-destructive/40 text-destructive",
  you: "border-chart-4/40 text-chart-4",
};

export function StatusPill({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[0.7rem] font-medium whitespace-nowrap",
        TONE[toneOf(status)],
        className,
      )}
    >
      {labelOf(status)}
    </span>
  );
}

export function MovePill({ move }: { move: "you" | "them" | null | undefined }) {
  if (!move) return null;
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-[0.7rem] font-medium whitespace-nowrap",
        move === "you" ? "bg-warning/15 text-warning" : "bg-muted text-muted-foreground",
      )}
    >
      {move === "you" ? "Your move" : "Their move"}
    </span>
  );
}

/* A stable neutral avatar: initials on a muted tile (colour carries no meaning here). */
export function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function SnoozeButtons({ id, label = "Remind me" }: { id: string; label?: string }) {
  const { saveRow } = useOutreach();
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>{label}</span>
      {SNOOZE.map(([l, when]) => (
        <button
          key={l}
          type="button"
          onClick={() => {
            const d = when();
            void saveRow(id, { followUp: d, snoozed: nowISO() });
          }}
          className="rounded-full border px-2.5 py-0.5 text-xs text-foreground/80 transition-colors hover:border-ai/60 hover:text-ai"
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/** The same reminders as SnoozeButtons, folded into one small menu so a list row stays on one line. */
export function SnoozeMenu({ id, className }: { id: string; className?: string }) {
  const { saveRow } = useOutreach();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("text-muted-foreground", className)}>
          <BellRing aria-hidden />
          <span className="sr-only 2xl:not-sr-only">Remind me</span>
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Remind me</DropdownMenuLabel>
        {SNOOZE.map(([l, when]) => (
          <DropdownMenuItem key={l} onSelect={() => void saveRow(id, { followUp: when(), snoozed: nowISO() })}>
            {l}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Sent (bars) and replies (bars) per day, one count axis. Colours are the validated
 * --viz-1 / --viz-2 pair; a legend names both, each day has a hover/focus tooltip,
 * and the Stats tab's "By day sent" table is the table view.
 */
export function DayBars({ series, height = 140 }: { series: { day: string; sent: number; replies: number }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...series.map((d) => Math.max(d.sent, d.replies)));
  const step = series.length > 14 ? 5 : 3;
  const t = today();
  const label = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  return (
    <figure className="m-0">
      <figcaption className="mb-3 flex items-center gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-viz-1" aria-hidden />
          Sent
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-viz-2" aria-hidden />
          Replies
        </span>
      </figcaption>
      <div className="relative" onMouseLeave={() => setHover(null)}>
        <div className="flex items-end gap-1 border-b border-border" style={{ height }} role="img" aria-label={`Emails sent and replies over the last ${series.length} days`}>
          {series.map((d, i) => (
            <button
              key={d.day}
              type="button"
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              aria-label={`${label(d.day)}: ${d.sent} sent, ${d.replies} ${d.replies === 1 ? "reply" : "replies"}`}
              className={cn("flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", hover === i && "bg-muted/50")}
            >
              <span className="w-full max-w-3 rounded-t-[4px] bg-viz-1" style={{ height: `${(d.sent / max) * 100}%`, minHeight: d.sent ? 2 : 0 }} />
              <span className="w-full max-w-3 rounded-t-[4px] bg-viz-2" style={{ height: `${(d.replies / max) * 100}%`, minHeight: d.replies ? 2 : 0 }} />
            </button>
          ))}
        </div>
        <div className="mt-1.5 flex gap-1">
          {series.map((d, i) => (
            <span key={d.day} className={cn("min-w-0 flex-1 text-center font-mono text-[0.65rem] whitespace-nowrap text-muted-foreground", d.day === t && "text-foreground")}>
              {(series.length - 1 - i) % step === 0 ? (d.day === t ? "Today" : label(d.day)) : ""}
            </span>
          ))}
        </div>
        {hover !== null && (
          <div
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: `${((hover + 0.5) / series.length) * 100}%` }}
          >
            <p className="font-medium">{label(series[hover].day)}</p>
            <p className="text-muted-foreground tabular-nums">
              {series[hover].sent} sent · {series[hover].replies} {series[hover].replies === 1 ? "reply" : "replies"}
            </p>
          </div>
        )}
      </div>
    </figure>
  );
}

export function SyncDot({ state }: { state: "spin" | "ok" | "warn" | "bad" }) {
  if (state === "spin") return <span className="size-2 animate-pulse rounded-full bg-muted-foreground" aria-hidden />;
  return (
    <span
      aria-hidden
      className={cn(
        "size-2 rounded-full",
        state === "ok" ? "bg-success" : state === "warn" ? "bg-warning" : "bg-destructive",
      )}
    />
  );
}
