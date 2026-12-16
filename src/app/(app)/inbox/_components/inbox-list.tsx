"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, Globe, Inbox, Mail, MessagesSquare, Phone, Reply, Send } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { addColdReplyToCrm } from "@/lib/actions/cold-replies";
import { addInboxLeadToCrm, setInboxLeadDismissed } from "@/lib/actions/inbox-leads";
import { labelOf, toneOf } from "@/lib/ringly/view";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AddToCrmButton, DismissLeadButton } from "./lead-buttons";

/** One person in the inbox: an email to a ringly.ie mailbox (OpenInbox, or Zoho before 9 Dec 2026), a ringly.ie contact-form enquiry (Resend) or a
 *  reply to a cold email (the sending account's Outreach sheet). */
export type InboxItem = {
  key: string;
  source: "email" | "form" | "reply";
  receivedAt: string;
  title: string;
  /** Second line next to the title: their address (email) or their name (form). */
  person: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  service: string | null;
  subject: string | null;
  body: string | null;
  unread: boolean;
  count: number;
  /** The ringly.ie mailboxes they wrote to, or ["Website form"]. */
  to: string[];
  openUrl: string | null;
  contactId: string | null;
  dismissed: boolean;
  /** Cold-email replies only: their status ("Replied", "Interested", …), Cold email chat id and sending account. */
  status?: string;
  chatId?: string;
  account?: string;
};

const TONE: Record<string, string> = {
  good: "border-success/40 text-success",
  warn: "border-warning/40 text-warning",
  you: "border-chart-4/40 text-chart-4",
  info: "border-ai/40 text-ai",
};

const NEW = "__new";
const ALL = "__all";

/** "info@ringly.ie" → "info@" */
const shortBox = (s: string) => s.replace(/ringly\.ie$/i, "");

export function InboxList({ items, sources, timeZone }: { items: InboxItem[]; sources: string[]; timeZone: string }) {
  const [filter, setFilter] = useState<string>(ALL);

  const active = useMemo(() => items.filter((i) => !i.dismissed), [items]);
  const dismissed = useMemo(() => items.filter((i) => i.dismissed), [items]);
  const match = (i: InboxItem) => filter === ALL || (filter === NEW ? !i.contactId : i.to.includes(filter));
  const shown = active.filter(match);
  const shownDismissed = dismissed.filter(match);
  const notInLeads = active.filter((i) => !i.contactId).length;

  const chips: [string, string, number][] = [
    [ALL, "All", active.length],
    [NEW, "Not in Leads yet", notInLeads],
    ...sources.map((s): [string, string, number] => [s, shortBox(s), active.filter((i) => i.to.includes(s)).length]),
  ];

  return (
    <section aria-label="Inbox" className="grid gap-4">
      <div role="toolbar" aria-label="Filter the inbox" className="flex flex-wrap gap-2">
        {chips.map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              filter === id && "border-primary/50 bg-primary/10 text-foreground",
            )}
          >
            {label}
            <span className={cn("font-mono text-xs", id === NEW && n > 0 ? "text-warning" : "text-muted-foreground")}>{n}</span>
          </button>
        ))}
      </div>

      {shown.length > 0 ? (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {shown.map((item) => (
            <Row key={`${item.source}:${item.key}`} item={item} timeZone={timeZone} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={Inbox}
          title={items.length === 0 ? "Nothing in the inbox yet" : "Nothing here"}
          description={
            items.length === 0
              ? "When someone emails a connected ringly.ie mailbox, fills in the website form or replies to a cold email, they show up here."
              : filter === NEW
                ? "Everyone here is already in Leads."
                : "Nothing matches this filter."
          }
        />
      )}

      {shownDismissed.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground select-none hover:text-foreground">
            Not leads ({shownDismissed.length})
          </summary>
          <ul className="mt-3 divide-y overflow-hidden rounded-xl border opacity-75">
            {shownDismissed.map((item) => (
              <Row key={`${item.source}:${item.key}`} item={item} timeZone={timeZone} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Row({ item, timeZone }: { item: InboxItem; timeZone: string }) {
  const isForm = item.source === "form";
  const isReply = item.source === "reply";
  const replySubject = item.subject ? `Re: ${item.subject}` : isForm ? "Re: your enquiry to Ringly" : "Re: your email to Ringly";
  const replyHref = item.email ? `mailto:${item.email}?subject=${encodeURIComponent(replySubject)}` : null;

  return (
    <li className={cn("grid gap-3 p-4 sm:grid-cols-[auto_1fr_auto] sm:gap-4", item.unread && "bg-primary/[0.03]")}>
      <span
        aria-hidden
        className={cn(
          "hidden size-9 shrink-0 place-items-center rounded-full sm:grid",
          isForm ? "bg-[#226679]/40 text-primary" : isReply ? "bg-chart-4/15 text-chart-4" : "bg-muted text-muted-foreground",
        )}
      >
        {isForm ? <Globe className="size-4" /> : isReply ? <Send className="size-4" /> : <Mail className="size-4" />}
      </span>

      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {item.unread && <span className="size-2 rounded-full bg-primary" aria-label="Unread" />}
          <p className={cn("font-medium", item.unread && "font-semibold")}>{item.title}</p>
          {item.person && <span className="text-sm text-muted-foreground">{item.person}</span>}
          {item.service && <Badge variant="secondary">{item.service}</Badge>}
          {item.count > 1 && <Badge variant="outline">{item.count} emails</Badge>}
          {isReply && item.status && (
            <span className={cn("inline-flex h-5 items-center rounded-full border px-2 text-[0.7rem] font-medium", TONE[toneOf(item.status)] ?? "border-border text-muted-foreground")}>
              {labelOf(item.status)}
            </span>
          )}
          {isReply && item.unread && <span className="inline-flex h-5 items-center rounded-full bg-warning/15 px-2 text-[0.7rem] font-medium text-warning">Your move</span>}
        </div>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <time dateTime={item.receivedAt} title={formatDateTime(item.receivedAt, timeZone)}>
            {formatRelative(item.receivedAt)}
          </time>
          <span aria-hidden>·</span>
          {isForm ? "via the website form" : isReply ? `replied to your cold email from ${item.account}` : `to ${item.to.map(shortBox).join(", ")}`}
        </p>

        {item.subject && <p className="mt-2 text-sm font-medium">{item.subject}</p>}
        {item.body && <p className="mt-1 line-clamp-3 max-w-3xl text-sm whitespace-pre-line text-muted-foreground">{item.body}</p>}

        {isForm && (item.email || item.phone || item.website) && (
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {item.email && (
              <a href={`mailto:${item.email}`} className="inline-flex min-w-0 items-center gap-1.5 hover:underline">
                <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{item.email}</span>
              </a>
            )}
            {item.phone && (
              <a href={`tel:${item.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline">
                <Phone className="size-3.5 text-muted-foreground" aria-hidden />
                {item.phone}
              </a>
            )}
            {item.website && (
              <a
                href={/^https?:\/\//i.test(item.website) ? item.website : `https://${item.website}`}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-w-0 items-center gap-1.5 hover:underline"
              >
                <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate">{item.website.replace(/^https?:\/\//i, "")}</span>
              </a>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-end">
        {!item.dismissed &&
          (isForm ? (
            <AddToCrmButton leadId={item.key} contactId={item.contactId} />
          ) : isReply ? (
            <AddToCrmButton leadId={item.key} contactId={item.contactId} add={addColdReplyToCrm} />
          ) : (
            <AddToCrmButton leadId={item.key} contactId={item.contactId} add={addInboxLeadToCrm} />
          ))}
        <span className="flex items-center gap-1">
          {isReply && item.chatId && (
            <Link
              href={`/outreach?tab=replies&chat=${encodeURIComponent(item.chatId)}`}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <MessagesSquare className="size-3.5" aria-hidden />
              Open chat
            </Link>
          )}
          {!isReply && replyHref && (
            <a href={replyHref} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
              <Reply className="size-3.5" aria-hidden />
              Reply
            </a>
          )}
          {item.openUrl && (
            <a
              href={item.openUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {isReply ? "Gmail" : item.key.startsWith("oi.") ? "OpenInbox" : "Zoho"}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          )}
        </span>
        {!item.contactId &&
          !isReply &&
          (isForm ? (
            <DismissLeadButton leadId={item.key} dismissed={item.dismissed} />
          ) : (
            <DismissLeadButton leadId={item.key} dismissed={item.dismissed} setDismissed={setInboxLeadDismissed} />
          ))}
      </div>
    </li>
  );
}
