import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleAlert, ExternalLink, Mail, PlugZap } from "lucide-react";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/dal";
import { loadInboxLeads, type InboxMailboxView } from "@/lib/data/inbox-leads";
import { loadWebsiteLeads } from "@/lib/data/website-leads";
import { formatDate } from "@/lib/format";
import { openInboxUrl } from "@/lib/integrations/openinbox";
import { ZOHO_EXPECTED_MAILBOXES } from "@/lib/integrations/zoho-account";
import { coldEmailReplies } from "@/lib/ringly/needs-you";
import { createClient } from "@/lib/supabase/server";
import { UrlMessage } from "../applications/_components/client";
import { Status } from "../applications/_components/cards";
import { DisconnectMailbox } from "./_components/disconnect-mailbox";
import { InboxList, type InboxItem } from "./_components/inbox-list";

export const metadata: Metadata = { title: "Inbox" };

/** The website contact form and cold-email replies show up as these "mailboxes" in the filters. */
const FORM = "Website form";
const REPLIES = "Cold email replies";

/**
 * One inbox for everything sent to Ringly: emails to every ringly.ie address (from OpenInbox since 9 Dec 2026, plus the
 * older mail in the Zoho mailboxes still connected), the ringly.ie contact form (read back from Resend) and replies to Ringly's cold emails (read from each sending
 * account's Outreach sheet). Each keeps its own "Add to Leads"; replies are worked (and marked "no") in Cold email.
 */
export default function InboxPage() {
  return (
    <>
      <PageHeader
        title="Inbox"
        description="Everyone who emailed a ringly.ie address, filled in the contact form on ringly.ie or replied to a cold email, newest first. Your own mail, newsletters, alerts, bounces and auto-replies are left out."
      />
      <Suspense>
        <UrlMessage />
      </Suspense>
      <Suspense fallback={<ListSkeleton />}>
        <Inbox />
      </Suspense>
    </>
  );
}

async function Inbox() {
  const { business } = await requireAdmin();
  const supabase = await createClient();
  const [mail, form, cold] = await Promise.all([
    loadInboxLeads().catch((e) => ({ state: "error" as const, message: (e as Error).message || "Couldn't read the mailboxes." })),
    loadWebsiteLeads().catch((e) => ({ state: "error" as const, message: (e as Error).message || "Couldn't read the website form." })),
    coldEmailReplies(supabase, business.id).catch((e) => {
      console.error("[inbox] cold replies:", (e as Error).message);
      return null;
    }),
  ]);

  const problems: string[] = [];
  const items: InboxItem[] = [];

  if (mail.state === "ok") {
    problems.push(...mail.problems);
    for (const l of mail.leads) {
      items.push({
        key: l.key,
        source: "email",
        receivedAt: l.receivedAt,
        title: l.fromName ?? l.fromEmail,
        person: l.fromName ? l.fromEmail : null,
        email: l.fromEmail,
        phone: null,
        website: null,
        service: null,
        subject: l.subject,
        body: l.summary,
        unread: l.unread,
        count: l.count,
        to: l.mailboxes,
        openUrl: l.url,
        contactId: l.contactId,
        dismissed: l.dismissed,
      });
    }
  } else if (mail.state === "not_configured") {
    problems.push("OpenInbox isn't linked yet (OPENINBOX_API_KEY), so ringly.ie emails can't be read.");
  } else {
    problems.push(`Mailboxes: ${mail.message}`);
  }

  if (form.state === "ok") {
    for (const l of form.leads) {
      items.push({
        key: l.id,
        source: "form",
        receivedAt: l.receivedAt,
        title: l.business ?? l.name ?? l.email ?? "Website enquiry",
        person: l.business && l.name ? l.name : null,
        email: l.email,
        phone: l.phone,
        website: l.website,
        service: l.service,
        subject: null,
        body: l.message,
        unread: false,
        count: 1,
        to: [FORM],
        openUrl: null,
        contactId: l.contactId,
        dismissed: l.dismissed,
      });
    }
  } else if (form.state === "not_configured") {
    problems.push("The website form can't be read: add a Full access Resend key as RESEND_API_KEY.");
  } else {
    problems.push(`Website form: ${form.message}`);
  }

  if (cold) {
    problems.push(...cold.problems.map((p) => `Cold email: ${p}`));
    const emails = cold.replies.map((r) => r.email);
    const { data: contacts, error } = emails.length
      ? await supabase.from("contacts").select("id, email").eq("business_id", business.id).in("email", emails)
      : { data: [] as { id: string; email: string | null }[], error: null };
    if (error) console.error("[inbox] contact match:", error.message);
    const byEmail = new Map((contacts ?? []).filter((c) => c.email).map((c) => [String(c.email).toLowerCase(), String(c.id)]));
    // Someone who also emailed a ringly.ie mailbox or used the form is already listed: keep that row.
    const seen = new Set(items.map((i) => i.email?.toLowerCase()).filter(Boolean));
    for (const r of cold.replies) {
      if (seen.has(r.email)) continue;
      const freeMail = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|eircom|aol|protonmail)$/i.test(r.business.trim());
      items.push({
        key: `${r.account}|${r.threadId}`,
        source: "reply",
        receivedAt: r.at,
        title: (!freeMail && r.business) || r.contact || r.email,
        person: [r.contact && r.contact !== r.business ? r.contact : null, r.email].filter(Boolean).join(" · ") || null,
        email: r.email,
        phone: null,
        website: null,
        service: null,
        subject: null,
        body: r.said || null,
        unread: r.move === "you",
        count: 1,
        to: [REPLIES],
        openUrl: r.gmailUrl,
        contactId: byEmail.get(r.email) ?? null,
        dismissed: false,
        status: r.status,
        chatId: r.chatId,
        account: r.account,
      });
    }
  } else {
    problems.push("Cold email replies couldn't be read.");
  }

  items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));

  const mailboxes = mail.state === "ok" ? mail.mailboxes : [];
  const openInbox = mail.state === "ok" ? mail.openInbox : null;
  const connected = mailboxes.filter((m) => m.status !== "disconnected").map((m) => m.email);
  const addresses = [...new Set([...(openInbox?.addresses ?? []), ...connected])].sort();
  const sources = addresses.concat(FORM, REPLIES);
  const readCount = mail.state === "ok" ? (openInbox?.read ?? 0) + mail.mailboxes.reduce((n, m) => n + (m.read ?? 0), 0) : 0;

  return (
    <div className="grid gap-6">
      {problems.length > 0 && (
        <ul className="grid gap-1.5">
          {problems.map((p) => (
            <li key={p} className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {p}
            </li>
          ))}
        </ul>
      )}
      <InboxList items={items} sources={sources} timeZone={business.timezone} />
      {mail.state === "ok" && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Read the newest {readCount} emails
          {openInbox ? " from OpenInbox" : ""}
          {connected.length > 0 && `${openInbox ? " and" : " from"} ${connected.length} Zoho ${connected.length === 1 ? "mailbox" : "mailboxes"}`}
          {mail.hidden > 0 && `; ${mail.hidden} from yourselves, newsletters or alerts were left out`}.
        </p>
      )}
      {openInbox && <OpenInboxCard addresses={openInbox.addresses} />}
      {mail.state !== "not_configured" && (!openInbox || connected.length > 0) && <Mailboxes mailboxes={mailboxes} old={!!openInbox} />}
    </div>
  );
}

/** Where ringly.ie mail lives now, with a way into it. */
function OpenInboxCard({ addresses }: { addresses: string[] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
      <span className="text-sm">
        <span className="font-semibold">OpenInbox</span>{" "}
        <span className="text-muted-foreground">
          · every ringly.ie mailbox{addresses.length > 0 && ` (${addresses.join(", ")})`}
        </span>
      </span>
      <Button asChild size="sm" variant="outline">
        <a href={openInboxUrl()} target="_blank" rel="noreferrer">
          <ExternalLink aria-hidden />
          Open inbox
        </a>
      </Button>
    </div>
  );
}

/**
 * Each Zoho mailbox: connected ones with their state, and the rest with a Connect button. Open while any is missing.
 * With OpenInbox linked (`old`), Zoho only holds the mail from before 9 Dec 2026, so no Connect buttons.
 */
function Mailboxes({ mailboxes, old }: { mailboxes: InboxMailboxView[]; old?: boolean }) {
  const known = new Map(mailboxes.map((m) => [m.email, m]));
  const rows: (InboxMailboxView | { email: string; status: "disconnected"; lastError: null; connectedAt: null; read: null })[] = [
    ...mailboxes,
    ...(old ? [] : ZOHO_EXPECTED_MAILBOXES).filter((e) => !known.has(e)).map((email) => ({
      email,
      status: "disconnected" as const,
      lastError: null,
      connectedAt: null,
      read: null,
    })),
  ];
  const missing = rows.filter((m) => m.status === "disconnected").length;
  const live = rows.length - missing;

  return (
    <details open={missing > 0} className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 select-none [&::-webkit-details-marker]:hidden">
        <span className="text-sm font-semibold">
          {old ? "Zoho (mail from before 9 Dec)" : "ringly.ie mailboxes"}{" "}
          <span className={missing ? "font-normal text-warning" : "font-normal text-muted-foreground"}>
            · {live} of {rows.length} connected
          </span>
        </span>
        {!old && (
          <Button asChild size="sm" variant={missing ? "default" : "outline"}>
            <a href="/api/integrations/zoho/connect">
              <PlugZap aria-hidden />
              Connect a mailbox
            </a>
          </Button>
        )}
      </summary>
      <ul className="divide-y border-t">
        {rows.map((m) => (
          <li key={m.email} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-4 py-2.5 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{m.email}</span>
              <Status status={m.status} />
            </span>
            <span className="flex items-center gap-3 text-xs text-muted-foreground">
              {m.status !== "disconnected" && m.connectedAt && <span>since {formatDate(m.connectedAt)}</span>}
              {m.status !== "disconnected" && m.lastError && m.status !== "connected" && <span className="text-warning">{m.lastError}</span>}
              {m.status !== "disconnected" && <DisconnectMailbox email={m.email} />}
            </span>
          </li>
        ))}
      </ul>
      {missing > 0 && (
        <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
          Zoho connects whichever ringly.ie mailbox is signed in to Zoho in this browser. To add another, open a private
          window, sign in here, click Connect a mailbox and sign in to Zoho as that mailbox. Ringly Manager only gets read
          access: it can&apos;t send, move or delete mail.
        </p>
      )}
    </details>
  );
}
