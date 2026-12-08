"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ExternalLink, MessageCircle, Search, SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  GROUPS,
  REPLY_SORTS,
  STATUSES,
  day,
  fmtDate,
  gmailUrl,
  groupIndex,
  isDue,
  nextStep,
  nowISO,
  replySortGroups,
  short,
  sortReplies,
  st,
  theirText,
  thread,
  type OutreachRow,
  type ReplySort,
} from "@/lib/ringly/view";
import { useOutreach } from "./store";
import { Initials, MovePill } from "./ui";

const TONE_SELECT: Record<string, string> = {
  Sent: "text-ai",
  Replied: "text-warning",
  Answered: "text-chart-4",
  Interested: "text-success",
  "Call booked": "text-success",
  Won: "text-success",
  "Not interested": "text-muted-foreground",
  Bounced: "text-destructive",
};

export function RepliesTab({ group, setGroup }: { group: string; setGroup: (g: string) => void }) {
  const { data, view, account } = useOutreach();
  const [q, setQ] = useState("");
  const [niche, setNiche] = useState("all");
  const [sort, setSort] = useState<ReplySort>("smart");
  const [shown, setShown] = useState(60);
  const [open, setOpen] = useState<Set<string>>(new Set());

  const O = useMemo(() => data?.outreach ?? [], [data]);
  const fuOn = (data?.followUpCap ?? 0) > 0;
  const rows = useMemo(() => {
    const needle = q.toLowerCase();
    const g = GROUPS.find((x) => x[0] === group);
    const list = O.filter((o) => {
      if (group === "due" && !isDue(view, o)) return false;
      if (g && !g[2].includes(st(view, o))) return false;
      if (niche !== "all" && o.niche !== niche) return false;
      if (needle && ![o.business, o.contact, o.email, o.location].join(" ").toLowerCase().includes(needle)) return false;
      return true;
    });
    return sortReplies(view, list, sort);
  }, [O, view, group, niche, q, sort]);
  const grouped = replySortGroups(sort);

  if (!data) return null;

  const count = (statuses: string[]) => O.filter((o) => statuses.includes(st(view, o))).length;
  const due = fuOn ? O.filter((o) => isDue(view, o)).length : 0;
  const chips: [string, string, number][] = [
    ["all", "All", O.length],
    ...GROUPS.map((g) => [g[0], g[1], count(g[2])] as [string, string, number]).filter((x, i) => i < 2 || x[2] || group === x[0]),
    ...(due ? [["due", "Follow-up due", due] as [string, string, number]] : []),
  ];
  const niches = [...new Set(O.map((o) => o.niche).filter(Boolean))].sort();
  const perGroup: Record<number, number> = {};
  for (const o of rows) perGroup[groupIndex(view, o)] = (perGroup[groupIndex(view, o)] ?? 0) + 1;
  const visible = rows.slice(0, shown);

  return (
    <div className="grid gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Everyone you&apos;ve emailed, grouped by what they said. Replies are sorted automatically each time the app syncs. If one
        lands in the wrong group, change its status.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setShown(60);
            }}
            placeholder="Search business, contact or email"
            aria-label="Search replies"
            className="pl-8"
          />
        </div>
        <NativeSelect aria-label="Filter by niche" value={niche} onChange={(e) => setNiche(e.target.value)} className="min-w-36">
          <option value="all">All niches</option>
          {niches.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Sort replies" value={sort} onChange={(e) => setSort(e.target.value as ReplySort)} className="min-w-44">
          {REPLY_SORTS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </NativeSelect>
        <span className="ml-auto font-mono text-xs text-muted-foreground">{rows.length} shown</span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by status">
        {chips.map(([k, l, c]) => (
          <button
            key={k}
            type="button"
            aria-pressed={group === k}
            onClick={() => {
              setGroup(k);
              setShown(60);
            }}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:border-foreground/30",
              group === k && "border-foreground bg-foreground text-background",
            )}
          >
            {l}
            <span className="font-mono opacity-70">{c}</span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={SearchX} title="Nothing here" description="No businesses match these filters." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          {visible.map((o, i) => {
            const k = groupIndex(view, o);
            const head = grouped && (i === 0 || groupIndex(view, visible[i - 1]) !== k);
            const G = GROUPS[k] ?? ["other", "Other", [], ""];
            return (
              <Fragment key={o.threadId}>
                {head && (
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-t bg-muted/40 px-4 py-2 first:border-t-0">
                    <h3 className="text-sm font-medium">{G[1]}</h3>
                    <span className="font-mono text-xs text-muted-foreground">{perGroup[k]}</span>
                    <span className="text-xs text-muted-foreground">{G[3]}</span>
                  </div>
                )}
                <ReplyRow
                  o={o}
                  showAccount={account === "all"}
                  open={open.has(o.threadId)}
                  toggle={() =>
                    setOpen((s) => {
                      const n = new Set(s);
                      if (n.has(o.threadId)) n.delete(o.threadId);
                      else n.add(o.threadId);
                      return n;
                    })
                  }
                />
              </Fragment>
            );
          })}
          {rows.length > shown && (
            <div className="flex justify-center border-t p-3">
              <Button variant="outline" onClick={() => setShown((n) => n + 60)}>
                Show {Math.min(60, rows.length - shown)} more
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ReplyRow({ o, showAccount, open, toggle }: { o: OutreachRow; showAccount: boolean; open: boolean; toggle: () => void }) {
  const { view, openChat, saveRow, all } = useOutreach();
  const s = st(view, o);
  const fu = day(o.followUp);
  const ns = nextStep(view, o);
  const t = o.status === "Replied" ? thread(view, o.threadId) : null;
  const when = fmtDate(day(t?.lastTheirs ? t.lastTheirs.date : o.lastReplyDate));
  const [notes, setNotes] = useState(o.notes ?? "");

  const snip =
    s === "Answered" && t ? (
      <>
        <span className="font-medium text-chart-4">You replied {fmtDate(day(t.last.date))}</span> to “{theirText(view, o).slice(0, 200)}”
      </>
    ) : o.status === "Replied" && s === "Sent" ? (
      <>
        <span className="font-medium">You followed up {fmtDate(day(t ? t.last.date : o.lastReplyDate))}.</span> No reply yet.
      </>
    ) : s === "Bounced" && o.lastReplySnippet ? (
      <>
        <span className="font-medium text-destructive">Bounced {when}.</span> This address couldn&apos;t be reached.
      </>
    ) : o.lastReplySnippet ? (
      <>
        <span className="font-medium">{o.replyType === "auto" ? "Auto-reply" : "Replied"} {when}:</span> “{theirText(view, o).slice(0, 200)}”
      </>
    ) : (
      <>
        <span className="font-medium">Emailed {fmtDate(o.sent)}:</span> {o.subject}
      </>
    );

  const fuState = ns?.kind === "over" ? "over" : isDue(view, o) || ns?.kind === "today" ? "due" : "";

  return (
    <div className="grid grid-cols-[2.25rem_1fr] items-start gap-x-3 gap-y-2 border-t px-4 py-3 xl:grid-cols-[2.25rem_minmax(0,1fr)_9rem_9rem_auto] xl:items-center">
      <Initials name={o.business} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          <button type="button" onClick={() => openChat(o.threadId)} className="text-left font-medium hover:text-ai hover:underline">
            {o.business}
          </button>
          <MovePill move={ns?.move} />
          <span className="text-xs text-muted-foreground">
            {[o.contact, o.niche, o.location, showAccount ? `from ${short(o.account)}` : ""].filter(Boolean).join(" · ")}
          </span>
        </div>
        <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{snip}</p>
      </div>
      <div className="col-start-2 xl:col-start-auto">
        <NativeSelect
          aria-label={`Status of ${o.business}`}
          value={s === "Answered" ? "Replied" : s}
          onChange={(e) => void saveRow(o.threadId, { status: e.target.value })}
          className={cn("[&_select]:h-7 [&_select]:rounded-full [&_select]:text-xs [&_select]:font-medium", TONE_SELECT[s])}
        >
          {s === "Answered" && <option value="Replied">You replied</option>}
          {STATUSES.map(([v, , l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="col-start-2 xl:col-start-auto">
        <Input
          type="date"
          aria-label={`${ns ? "Next step" : "Follow-up"} date for ${o.business}`}
          value={fu}
          onChange={(e) => void saveRow(o.threadId, { followUp: e.target.value, snoozed: nowISO() })}
          className={cn(
            "h-7 font-mono text-xs",
            fuState === "due" && "border-warning/60 text-warning",
            fuState === "over" && "border-destructive/60 text-destructive",
          )}
        />
      </div>
      <div className="col-start-2 flex items-center gap-1.5 md:col-start-auto xl:justify-end">
        <Button size="sm" variant="outline" onClick={() => openChat(o.threadId)}>
          <MessageCircle aria-hidden />
          Chat
        </Button>
        <Button size="icon-sm" variant="ghost" aria-expanded={open} aria-label={open ? "Hide details" : "Show details"} onClick={toggle}>
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
      </div>
      {open && (
        <div className="col-span-full grid gap-3 rounded-lg bg-muted/40 p-4 xl:col-start-2">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">Email</dt>
              <dd className="font-mono text-xs break-all">{o.email}</dd>
            </div>
            <div>
              <dt className="text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">Subject</dt>
              <dd>{o.subject}</dd>
            </div>
            <div>
              <dt className="text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">First email</dt>
              <dd>
                {fmtDate(o.sent)}
                {o.script ? ` · ${o.script}` : ""}
              </dd>
            </div>
          </dl>
          <Textarea
            aria-label={`Notes on ${o.business}`}
            placeholder="Notes: what they said, next step…"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== (o.notes ?? "")) void saveRow(o.threadId, { notes });
            }}
            rows={3}
          />
          <a
            href={gmailUrl(all?.team.senders ?? [], o.threadId)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm text-ai hover:underline"
          >
            Open in Gmail
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </div>
      )}
    </div>
  );
}
