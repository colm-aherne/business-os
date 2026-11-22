"use client";

import { CheckCircle2, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  IN,
  RE,
  ago,
  dailySeries,
  day,
  fmtDate,
  fmtDT,
  fmtDay,
  fmtTime,
  isDue,
  nextStep,
  pct,
  st,
  stepText,
  theirAt,
  theirDay,
  thread,
  today,
  type NextStep,
  type OutreachRow,
} from "@/lib/ringly/view";
import { useOutreach } from "./store";
import { DayBars, Initials, MovePill, SnoozeButtons, StatusPill } from "./ui";

export function TodayTab({ go }: { go: (tab: string, group?: string) => void }) {
  const { data, view, openChat, queue, all } = useOutreach();
  if (!data || !all) return null;
  const O = data.outreach;
  const fuOn = data.followUpCap > 0;
  const sent = O.length;
  const rep = O.filter((o) => RE.includes(st(view, o))).length;
  const int = O.filter((o) => IN.includes(st(view, o))).length;
  const due = fuOn ? O.filter((o) => isDue(view, o)).length : 0;

  // Warm leads by next step: overdue first (oldest first), then due today, then your move (newest first).
  const steps = O.map((o) => [o, nextStep(view, o)] as const).filter((x): x is readonly [OutreachRow, NextStep] => !!x[1]);
  const rank: Record<string, number> = { over: 0, today: 1, you: 2 };
  const act = steps
    .filter(([, n]) => n.kind in rank)
    .sort(
      (a, b) =>
        rank[a[1].kind] - rank[b[1].kind] ||
        (a[1].kind === "over" ? (b[1].days ?? 0) - (a[1].days ?? 0) : theirDay(view, b[0]).localeCompare(theirDay(view, a[0]))),
    );
  const later = steps.filter(([, n]) => n.kind === "later").sort((a, b) => a[1].due.localeCompare(b[1].due));
  const wait = steps.filter(([, n]) => n.kind === "wait");
  const over = act.filter(([, n]) => n.kind === "over").length;

  const urg = (o: OutreachRow, n: NextStep) =>
    n.kind === "over" ? `${n.days} ${n.days === 1 ? "day" : "days"} overdue` : n.kind === "today" ? "Due today" : ago(theirAt(view, o));

  const won = O.filter((o) => st(view, o) === "Won").length;
  const nr = O.filter((o) => st(view, o) === "Replied").length;
  const ans = O.filter((o) => st(view, o) === "Answered").length;
  const no = O.filter((o) => st(view, o) === "Not interested").length;
  const funnel: [string, number][] = [["Sent", sent], ["Replied", rep], ["Interested", int], ["Won", won]];

  const lr = data.lastLeadRun;
  const leadToday = !!lr && day(lr.at) === today();

  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        {act.length ? `${act.length} ${act.length === 1 ? "lead needs" : "leads need"} you${over ? ` (${over} overdue)` : ""}` : "Nothing needs you right now"}
        {` · ${data.sentToday} of ${data.dailyCap} emails sent today${data.team ? " across all accounts" : ""}.`}
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border bg-card px-4 py-3.5">
          <p className="text-xs text-muted-foreground">{data.team ? "Sent today, all accounts" : "Sent today"}</p>
          <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
            {data.sentToday}
            <span className="ml-1 text-sm font-normal text-muted-foreground">/ {data.dailyCap}</span>
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-viz-1" style={{ width: `${Math.min(100, (data.sentToday / (data.dailyCap || 1)) * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{sent} sent in total</p>
        </div>
        <Kpi label="Reply rate" value={pct(rep, sent)} hint={`${rep} ${rep === 1 ? "reply" : "replies"} from ${sent} sent`} onClick={() => go("stats")} />
        <Kpi label="Interested" value={String(int)} hint="incl. calls booked" onClick={() => go("replies", "interested")} />
        <Kpi
          label="Follow-ups due"
          value={fuOn ? String(due) : "Off"}
          hint={fuOn ? `${data.followUpCap} a day, sent automatically` : "Follow-ups are switched off"}
          onClick={() => go("replies", "due")}
        />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row items-baseline justify-between">
            <CardTitle className="text-base">Needs you</CardTitle>
            {act.length > 0 && <span className="font-mono text-xs text-muted-foreground">{act.length}</span>}
          </CardHeader>
          <CardContent className="grid gap-1">
            {act.length === 0 ? (
              <div className="flex items-center gap-3 py-2">
                <CheckCircle2 className="size-8 text-success" aria-hidden />
                <div>
                  <p className="text-sm font-medium">You&apos;re all caught up</p>
                  <p className="text-xs text-muted-foreground">Nothing overdue and no replies waiting on you.</p>
                </div>
              </div>
            ) : (
              <ul className="-mx-2 grid divide-y">
                {act.slice(0, 10).map(([o, n]) => (
                  <li key={o.threadId} className="py-1">
                    <button
                      type="button"
                      onClick={() => openChat(o.threadId)}
                      className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-muted/50"
                    >
                      <Initials name={o.business} />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <b className="font-medium">{o.business}</b>
                          <StatusPill status={st(view, o)} />
                          <MovePill move={n.move} />
                          <span
                            className={cn(
                              "ml-auto text-xs whitespace-nowrap text-muted-foreground",
                              n.kind === "over" && "font-medium text-destructive",
                              n.kind === "today" && "font-medium text-warning",
                            )}
                          >
                            {urg(o, n)}
                          </span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{stepText(view, o, n)}</span>
                      </span>
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                    </button>
                    <div className="pb-2 pl-14">
                      <SnoozeButtons id={o.threadId} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {act.length > 10 && (
              <button type="button" className="mt-1 text-left text-sm text-ai hover:underline" onClick={() => go("replies", "all")}>
                See all in Replies →
              </button>
            )}
            {later.length > 0 && (
              <MiniList
                title="Coming up"
                items={later.map(([o, n]) => ({ o, meta: `${n.move === "them" ? "check in" : "reminder"} ${fmtDay(n.due)}` }))}
              />
            )}
            {wait.length > 0 && (
              <MiniList
                title="Waiting on them"
                items={wait.map(([o]) => {
                  const t = thread(view, o.threadId);
                  return { o, meta: t ? `you wrote ${fmtDate(day(t.last.date))}` : "" };
                })}
              />
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4">
          <Card>
            <CardHeader className="flex flex-row items-baseline justify-between">
              <CardTitle className="text-base">Pipeline</CardTitle>
              <span className="text-xs text-muted-foreground">all time</span>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-4 gap-2">
                {funnel.map(([l, n], i) => (
                  <div key={l} className={cn("min-w-0", i > 0 && "border-l pl-3")}>
                    <p className="text-xl font-semibold tabular-nums">{n}</p>
                    <p className="text-xs text-muted-foreground">{l}</p>
                    <p className="font-mono text-[0.7rem] text-muted-foreground">{i ? `↳ ${pct(n, funnel[i - 1][1])}` : " "}</p>
                  </div>
                ))}
              </div>
              {rep > 0 && (
                <>
                  <div className="mt-4 flex h-2.5 gap-[2px] overflow-hidden rounded-full bg-muted" role="img" aria-label={`Replies: ${int} interested, ${nr} need a reply, ${ans} you've replied to, ${no} said no`}>
                    {[["bg-success", int], ["bg-warning", nr], ["bg-chart-4", ans], ["bg-muted-foreground/50", no]].map(([c, n]) =>
                      Number(n) ? <span key={String(c)} className={String(c)} style={{ flex: Number(n) }} /> : null,
                    )}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <Legend c="bg-success" l={`Interested ${int}`} />
                    <Legend c="bg-warning" l={`Needs reply ${nr}`} />
                    <Legend c="bg-chart-4" l={`You replied ${ans}`} />
                    <Legend c="bg-muted-foreground/50" l={`Said no ${no}`} />
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Last 14 days</CardTitle>
            </CardHeader>
            <CardContent>
              <DayBars series={dailySeries(view, O, 14)} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Autopilot</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", leadToday ? "bg-success" : "bg-warning")} aria-hidden />
                <div>
                  <p className="font-medium">Lead finder</p>
                  <p className="text-muted-foreground">
                    {lr ? `${leadToday ? `Ran today at ${fmtTime(lr.at)}` : `Last ran ${fmtDT(lr.at)}`} · ${lr.count} leads` : "Waiting for its first run"}
                  </p>
                  {lr?.note && <p className="mt-0.5 line-clamp-3 text-xs text-muted-foreground">{lr.note}</p>}
                </div>
              </div>
              <div className="flex gap-3">
                <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", data.sentToday ? "bg-success" : "bg-warning")} aria-hidden />
                <div>
                  <p className="font-medium">
                    Send script <span className="font-normal text-muted-foreground">{all.team.sendWindow}</span>
                  </p>
                  <p className="text-muted-foreground">
                    {data.sentToday} sent today{queue ? ` · ${queue.length} drafts waiting` : ""}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Sends up to {data.dailyCap} emails a day in total. Sending still runs in Apps Script.</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, hint, onClick }: { label: string; value: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-xl border bg-card px-4 py-3.5 text-left outline-none transition-colors hover:border-foreground/15 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
    </button>
  );
}

function Legend({ c, l }: { c: string; l: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-2 rounded-[2px]", c)} aria-hidden />
      {l}
    </span>
  );
}

function MiniList({ title, items }: { title: string; items: { o: OutreachRow; meta: string }[] }) {
  const { openChat } = useOutreach();
  return (
    <div className="mt-2 border-t pt-3">
      <h3 className="mb-1 text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <ul>
        {items.map(({ o, meta }) => (
          <li key={o.threadId}>
            <button
              type="button"
              onClick={() => openChat(o.threadId)}
              className="flex w-full items-baseline gap-3 py-1 text-left text-sm hover:text-ai"
            >
              <span className="truncate font-medium">{o.business}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{meta}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
