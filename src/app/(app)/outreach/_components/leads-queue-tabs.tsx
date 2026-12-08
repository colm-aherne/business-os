"use client";

import { useState } from "react";
import { ExternalLink, Inbox, Loader2, MessageCircle, Search, Send, Trash2, Users } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyState } from "@/components/empty-state";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { LEAD_SORTS, LEAD_STAGES, capOf, day, fmtDate, leadStage, short, sortLeads, st, type LeadSort, type LeadStage } from "@/lib/ringly/view";
import { useOutreach } from "./store";
import { StatusPill } from "./ui";

export function LeadsTab() {
  const { data, view, openChat } = useOutreach();
  const [q, setQ] = useState("");
  const [lday, setLday] = useState("all");
  const [sort, setSort] = useState<LeadSort>("best");
  const [stage, setStage] = useState<LeadStage>("all");
  const [niche, setNiche] = useState("all");
  if (!data) return null;

  const sentBy = new Map(data.outreach.map((o) => [String(o.email).toLowerCase(), o]));
  const days = [...new Set(data.leads.map((l) => day(l.added)).filter(Boolean))].sort().reverse();
  const needle = q.toLowerCase();
  const niches = [...new Set(data.leads.map((l) => l.niche).filter(Boolean))].sort();
  const stageOf = (email: string) => leadStage(view, sentBy.get(String(email).toLowerCase()));
  const matched = data.leads.filter(
    (l) =>
      (lday === "all" || day(l.added) === lday) &&
      (niche === "all" || l.niche === niche) &&
      (stage === "all" || stageOf(l.email) === stage) &&
      (!needle || [l.business, l.email, l.location, l.niche].join(" ").toLowerCase().includes(needle)),
  );
  const rows = sortLeads(matched, sort, sentBy);

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">Every business the lead finders added, with its score and the evidence behind it.</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search leads" aria-label="Search leads" className="pl-8" />
        </div>
        <NativeSelect aria-label="Filter by day added" value={lday} onChange={(e) => setLday(e.target.value)} className="min-w-36">
          <option value="all">All days</option>
          {days.map((d) => (
            <option key={d} value={d}>
              {fmtDate(d)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Filter by stage" value={stage} onChange={(e) => setStage(e.target.value as LeadStage)} className="min-w-40">
          {LEAD_STAGES.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Filter by niche" value={niche} onChange={(e) => setNiche(e.target.value)} className="min-w-32">
          <option value="all">All niches</option>
          {niches.map((n) => (
            <option key={n}>{n}</option>
          ))}
        </NativeSelect>
        <NativeSelect aria-label="Sort leads" value={sort} onChange={(e) => setSort(e.target.value as LeadSort)} className="min-w-44">
          {LEAD_SORTS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </NativeSelect>
        <span className="ml-auto font-mono text-xs text-muted-foreground">
          {rows.length} of {data.leads.length}
        </span>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Users} title={data.leads.length ? "No leads match" : "No leads yet"} description={data.leads.length ? "Change the filters above." : "The lead finder adds them each morning."} />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.map((l) => {
            let sig: string[] = [];
            try {
              sig = JSON.parse(l.signals || "[]");
            } catch {}
            const o = sentBy.get(String(l.email).toLowerCase());
            const has = l.score !== "" && l.score != null;
            const n = Number(l.score);
            return (
              <li key={`${l.account}-${l.id}-${l.email}`} className="grid grid-cols-[2.5rem_1fr] gap-3 px-4 py-3.5 sm:grid-cols-[2.5rem_1fr_auto]">
                <span
                  title="Lead score"
                  className={cn(
                    "grid size-10 place-items-center rounded-md text-base font-semibold tabular-nums",
                    !has ? "bg-muted text-muted-foreground" : n >= 7 ? "bg-success/15 text-success" : n >= 5 ? "bg-ai-muted text-ai" : "bg-muted text-muted-foreground",
                  )}
                >
                  {has ? l.score : "–"}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-2.5">
                    <b className="font-medium">{l.business}</b>
                    <span className="text-xs text-muted-foreground">{[l.niche, l.location, fmtDate(day(l.added))].filter(Boolean).join(" · ")}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <span className="font-mono">{l.email}</span>
                    {l.name ? ` · ${l.name}` : ""}
                    {l.phone ? ` · ${l.phone}` : ""}
                    {/^https?:/.test(l.sourceUrl || "") && (
                      <>
                        {" · "}
                        <a href={l.sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 text-ai hover:underline">
                          source
                          <ExternalLink className="size-3" aria-hidden />
                        </a>
                      </>
                    )}
                  </p>
                  {l.hook && <p className="mt-2 border-l-2 pl-3 text-sm text-foreground/80">{l.hook}</p>}
                  {sig.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {sig.map((s) => (
                        <span key={s} className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground/80">
                          {s}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="col-start-2 flex items-center gap-1.5 sm:col-start-auto">
                  {o ? <StatusPill status={st(view, o)} /> : <span className="rounded-full border px-2 py-0.5 text-[0.7rem] text-muted-foreground">Drafted</span>}
                  {o && (
                    <Button size="sm" variant="outline" onClick={() => openChat(o.threadId)}>
                      <MessageCircle aria-hidden />
                      Chat
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function QueueTab() {
  const { queue, all, data, skipDraft, loadQueue } = useOutreach();
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [skipping, setSkipping] = useState<string | null>(null);
  if (!all || !data) return null;
  const v = all.team.settings.values;

  const seen: Record<string, number> = {};
  const nextUp = (account: string) => (seen[account] = (seen[account] ?? 0) + 1) <= capOf(all.team, account);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          Outreach drafts waiting in each account&apos;s Gmail. The send script sends up to {data.dailyCap} emails a day in total, oldest
          drafts first, spread over {all.team.sendWindow}.
          {data.followUpCap > 0 && ` Up to ${data.followUpCap} of them are follow-ups to people who haven't replied after ${v.followUpAfter} days.`}{" "}
          Skipped drafts go to Gmail&apos;s Bin.
        </p>
        <Button variant="outline" size="sm" onClick={() => void loadQueue(false)}>
          Reload drafts
        </Button>
      </div>
      {queue === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Loading drafts…
        </p>
      ) : queue.length === 0 ? (
        <EmptyState icon={Inbox} title="Queue is empty" description="No outreach drafts waiting. Tomorrow's lead finder will add more." />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {queue.map((q) => {
            const up = nextUp(q.account);
            const isOpen = open.has(q.id);
            return (
              <li key={q.id} className="grid gap-3 px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium">{q.subject}</p>
                    <p className="text-xs text-muted-foreground">
                      {q.to} · from {short(q.account)} · drafted {fmtDate(day(q.date))}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[0.7rem] font-medium",
                        up ? "border-ai/40 text-ai" : "text-muted-foreground",
                      )}
                    >
                      {up && <Send className="size-3" aria-hidden />}
                      {up ? "Next send" : "Later"}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpen((s) => {
                          const n = new Set(s);
                          if (n.has(q.id)) n.delete(q.id);
                          else n.add(q.id);
                          return n;
                        })
                      }
                    >
                      {isOpen ? "Hide" : "Preview"}
                    </Button>
                    <ConfirmAction
                      trigger={
                        <Button size="sm" variant="destructive" disabled={skipping === q.id}>
                          <Trash2 aria-hidden />
                          Skip
                        </Button>
                      }
                      title={`Skip the email to ${q.to}?`}
                      description="The draft moves to Gmail's Bin in that account, where it stays for 30 days. It won't be sent."
                      confirmLabel="Skip draft"
                      action={async () => {
                        setSkipping(q.id);
                        const ok = await skipDraft(q.id);
                        setSkipping(null);
                        return ok ? { ok: true, message: `Skipped ${q.to}` } : { ok: false, message: "Couldn't skip that draft." };
                      }}
                    />
                  </div>
                </div>
                {isOpen && (
                  <pre className="m-0 rounded-lg bg-muted/50 px-4 py-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">{q.body}</pre>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
