import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleAlert, Mail, PlugZap } from "lucide-react";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { requireAdmin } from "@/lib/auth/dal";
import { loadInboxLeads, type InboxMailboxView } from "@/lib/data/inbox-leads";
import { loadWebsiteLeads } from "@/lib/data/website-leads";
import { formatDate } from "@/lib/format";
import { ZOHO_EXPECTED_MAILBOXES } from "@/lib/integrations/zoho-account";
import { UrlMessage } from "../applications/_components/client";
import { Status } from "../applications/_components/cards";
import { DisconnectMailbox } from "./_components/disconnect-mailbox";
import { InboxList, type InboxItem } from "./_components/inbox-list";

export const metadata: Metadata = { title: "Inbox" };

/** The website contact form shows up as this "mailbox" in the filters. */
const FORM = "Website form";

/**
 * One inbox for everything sent to Ringly: emails to the ringly.ie Zoho mailboxes (colm.aherne@, joey.sharkey@,
 * info@) and the ringly.ie contact form (read back from Resend). Each keeps its own "Add to Leads" and "Not a lead".
 */
export default function InboxPage() {
  return (
    <>
      <PageHeader
        title="Inbox"
        description="Everyone who emailed a ringly.ie address or filled in the contact form on ringly.ie, newest first. Your own mail, newsletters and alerts are left out."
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
  const [mail, form] = await Promise.all([
    loadInboxLeads().catch((e) => ({ state: "error" as const, message: (e as Error).message || "Couldn't read the mailboxes." })),
    loadWebsiteLeads().catch((e) => ({ state: "error" as const, message: (e as Error).message || "Couldn't read the website form." })),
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
        openUrl: l.zohoUrl,
        contactId: l.contactId,
        dismissed: l.dismissed,
      });
    }
  } else if (mail.state === "not_configured") {
    problems.push("Zoho isn't set up yet (ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET), so ringly.ie emails can't be read.");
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

  items.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));

  const mailboxes = mail.state === "ok" ? mail.mailboxes : [];
  const connected = mailboxes.filter((m) => m.status !== "disconnected").map((m) => m.email);
  const sources = [...new Set([...ZOHO_EXPECTED_MAILBOXES, ...connected])].filter((e) => connected.includes(e)).concat(FORM);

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
          Read the newest {mail.mailboxes.reduce((n, m) => n + (m.read ?? 0), 0)} emails from {connected.length}{" "}
          {connected.length === 1 ? "mailbox" : "mailboxes"}
          {mail.hidden > 0 && `; ${mail.hidden} from yourselves, Zoho, newsletters or alerts were left out`}.
        </p>
      )}
      {mail.state !== "not_configured" && <Mailboxes mailboxes={mailboxes} />}
    </div>
  );
}

/** Each ringly.ie mailbox: connected ones with their state, and the rest with a Connect button. Open while any is missing. */
function Mailboxes({ mailboxes }: { mailboxes: InboxMailboxView[] }) {
  const known = new Map(mailboxes.map((m) => [m.email, m]));
  const rows: (InboxMailboxView | { email: string; status: "disconnected"; lastError: null; connectedAt: null; read: null })[] = [
    ...mailboxes,
    ...ZOHO_EXPECTED_MAILBOXES.filter((e) => !known.has(e)).map((email) => ({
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
          ringly.ie mailboxes{" "}
          <span className={missing ? "font-normal text-warning" : "font-normal text-muted-foreground"}>
            · {live} of {rows.length} connected
          </span>
        </span>
        <Button asChild size="sm" variant={missing ? "default" : "outline"}>
          <a href="/api/integrations/zoho/connect">
            <PlugZap aria-hidden />
            Connect a mailbox
          </a>
        </Button>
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
