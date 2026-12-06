"use client";

import { useEffect, useRef } from "react";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { GENERIC, fmtDT, fmtDay, fmtTime, gmailUrl, mineMsg, nextStep, short, st } from "@/lib/ringly/view";
import { useOutreach } from "./store";
import { Initials, SnoozeButtons, StatusPill } from "./ui";

function dayLabel(s: string) {
  const x = new Date(s);
  if (Number.isNaN(x.getTime())) return "";
  const t = new Date();
  const y = new Date();
  y.setDate(t.getDate() - 1);
  if (x.toDateString() === t.toDateString()) return "Today";
  if (x.toDateString() === y.toDateString()) return "Yesterday";
  return x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

/** A conversation as a chat: you on the left, them on the right (as in the Ringly dashboard). Read-only: replies go through Gmail. */
export function ChatDrawer() {
  const { chatId, closeChat, data, view, loadConvo, all } = useOutreach();
  const bodyRef = useRef<HTMLDivElement>(null);
  const o = data?.outreach.find((x) => x.threadId === chatId) ?? (chatId ? { business: "Conversation", threadId: chatId } : null);
  const c = chatId ? view.convo[chatId] : undefined;

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [c]);

  if (!chatId || !o) return null;
  const full = "status" in o ? o : null;
  const s = full ? st(view, full) : "";
  const n = full ? nextStep(view, full) : null;
  const href = gmailUrl(all?.team.senders ?? [], chatId);

  let lastDay = "";
  let lastWho = "";

  return (
    <Sheet open onOpenChange={(v) => !v && closeChat()}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-lg" showCloseButton={false}>
        <div className="flex items-center gap-3 border-b px-4 py-3">
          <Initials name={o.business} />
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-base">{o.business}</SheetTitle>
            <SheetDescription className="truncate text-xs">
              {full ? [full.contact, full.email, full.account ? `from ${short(full.account)}` : ""].filter(Boolean).join(" · ") : ""}
            </SheetDescription>
          </div>
          {s && <StatusPill status={s} />}
          <Button asChild size="icon-sm" variant="ghost" aria-label="Open in Gmail">
            <a href={href} target="_blank" rel="noopener noreferrer">
              <ExternalLink aria-hidden />
            </a>
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label="Refresh messages" onClick={() => void loadConvo(chatId)}>
            <RefreshCw aria-hidden />
          </Button>
        </div>

        {n && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-2 text-xs text-muted-foreground">
            <span>
              {n.move === "them" ? "Their move" : n.move === "you" ? "Your move" : "Next step"}
              {n.due ? (
                n.kind === "over" ? (
                  <>
                    {" · "}
                    <b className="text-destructive">overdue since {fmtDay(n.due)}</b>
                  </>
                ) : (
                  <>
                    {" · next step "}
                    <b className="text-foreground">{n.kind === "today" ? "today" : fmtDay(n.due)}</b>
                  </>
                )
              ) : null}
            </span>
            <span className="flex-1" />
            <SnoozeButtons id={chatId} />
          </div>
        )}

        <div className="flex justify-between border-b px-4 py-1.5 text-[0.7rem] font-medium text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px] bg-primary" aria-hidden />
            You
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-[3px] border bg-card" aria-hidden />
            {o.business}
          </span>
        </div>

        <div ref={bodyRef} className="flex flex-1 flex-col gap-1 overflow-y-auto bg-muted/20 px-4 py-4" aria-live="polite">
          {"subject" in o && o.subject && (
            <p className="self-center rounded-full bg-background px-3 py-1 text-center text-xs text-muted-foreground">{o.subject}</p>
          )}
          {!c || c.loading ? (
            <p className="flex items-center gap-2 self-center py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Loading messages…
            </p>
          ) : c.err ? (
            <p className="self-center py-6 text-sm text-destructive">{c.err}</p>
          ) : (
            c.m!.map((m) => {
              const dl = dayLabel(m.date);
              const sep = dl && dl !== lastDay;
              lastDay = dl || lastDay;
              const mine = mineMsg(view, m);
              const who = mine ? "You" : m.from && !m.from.includes("@") && !GENERIC.test(m.from) ? m.from : o.business;
              const showWho = sep || who !== lastWho;
              lastWho = who;
              return (
                <div key={m.id} className="flex flex-col">
                  {sep && (
                    <p className="my-3 self-center text-[0.7rem] font-medium tracking-wide text-muted-foreground uppercase">{dl}</p>
                  )}
                  {showWho && (
                    <p className={cn("mx-1 mt-2 mb-1 text-[0.7rem] font-medium text-muted-foreground", mine ? "self-start" : "self-end")}>{who}</p>
                  )}
                  <div className={cn("flex max-w-[84%] flex-col", mine ? "items-start self-start" : "items-end self-end")}>
                    <div
                      className={cn(
                        "rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap",
                        mine ? "rounded-tl-sm bg-primary text-primary-foreground" : "rounded-tr-sm border bg-card",
                      )}
                    >
                      {m.body}
                    </div>
                    <span className="mx-1.5 mt-1 text-[0.7rem] text-muted-foreground" title={fmtDT(m.date)}>
                      {m.bot ? "Auto-reply · " : ""}
                      {fmtTime(m.date)}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="grid gap-2 border-t px-4 py-3">
          <Button asChild>
            <a href={href} target="_blank" rel="noopener noreferrer">
              Reply in Gmail
              <ExternalLink aria-hidden />
            </a>
          </Button>
          <p className="text-center text-xs text-muted-foreground">
            Opens in the account that sent this email. Ringly Manager doesn&apos;t send email itself.
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
