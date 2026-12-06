import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleAlert, ExternalLink, Inbox, KeyRound, Mail, PlugZap } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { addInboxLeadToCrm, setInboxLeadDismissed } from "@/lib/actions/inbox-leads";
import { requireAdmin } from "@/lib/auth/dal";
import { loadInboxLeads, type InboxLead, type InboxMailboxView } from "@/lib/data/inbox-leads";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { ZOHO_EXPECTED_MAILBOXES } from "@/lib/integrations/zoho-account";
import { cn } from "@/lib/utils";
import { UrlMessage } from "../applications/_components/client";
import { Status } from "../applications/_components/cards";
import { AddToCrmButton, DismissLeadButton } from "../website-leads/_components/add-to-crm-button";
import { DisconnectMailbox } from "./_components/client";

export const metadata: Metadata = { title: "Inbox leads" };

export default function InboxLeadsPage() {
  return (
    <>
      <PageHeader
        title="Inbox leads"
        description="People who emailed your ringly.ie mailboxes on Zoho. Zoho's own mail, newsletters, alerts and your own addresses are left out. Add someone to the CRM to start working them."
      />
      <Suspense>
        <UrlMessage />
      </Suspense>
      <Suspense fallback={<ListSkeleton />}>
        <Leads />
      </Suspense>
    </>
  );
}

async function Leads() {
  const r = await loadInboxLeads();
  if (r.state === "not_configured") {
    return (
      <EmptyState
        icon={KeyRound}
        title="Set up Zoho"
        description={
          <>
            Add <code>ZOHO_CLIENT_ID</code> and <code>ZOHO_CLIENT_SECRET</code> (the &ldquo;Business OS&rdquo; client in
            api-console.zoho.eu) to <code>.env.local</code> and Vercel&apos;s environment variables, then reload.
          </>
        }
      />
    );
  }
  if (r.state === "error") return <EmptyState icon={CircleAlert} title="Inbox leads unavailable" description={r.message} />;

  const { business } = await requireAdmin();
  const active = r.leads.filter((l) => !l.dismissed);
  const dismissed = r.leads.filter((l) => l.dismissed);
  const notInCrm = active.filter((l) => !l.contactId).length;
  const connected = r.mailboxes.filter((m) => m.status !== "disconnected");

  return (
    <div className="grid gap-6">
      <Mailboxes mailboxes={r.mailboxes} />

      {r.problems.length > 0 && (
        <ul className="grid gap-1.5">
          {r.problems.map((p) => (
            <li key={p} className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {p}
            </li>
          ))}
        </ul>
      )}

      {connected.length === 0 ? null : r.leads.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No inbox leads yet"
          description={`When someone emails ${connected.map((m) => m.email).join(", ")}, they show up here.${
            r.hidden ? ` ${r.hidden} automatic ${r.hidden === 1 ? "email was" : "emails were"} left out.` : ""
          }`}
        />
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            {active.length} {active.length === 1 ? "person" : "people"}
            {notInCrm > 0 && `, ${notInCrm} not in the CRM yet`}
            {r.hidden > 0 && `. ${r.hidden} automatic ${r.hidden === 1 ? "email" : "emails"} left out`}. Mark spam and
            sales pitches &ldquo;Not a lead&rdquo; to clear them from your alerts and the Today page.
          </p>
          {active.length > 0 ? (
            <ul className="divide-y overflow-hidden rounded-xl border">
              {active.map((lead) => (
                <LeadItem key={lead.key} lead={lead} timeZone={business.timezone} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={Inbox} title="No inbox leads" description="Everything here is marked “Not a lead”." />
          )}
          {dismissed.length > 0 && (
            <details className="group mt-3">
              <summary className="cursor-pointer text-sm text-muted-foreground select-none hover:text-foreground">
                Not leads ({dismissed.length})
              </summary>
              <ul className="mt-3 divide-y overflow-hidden rounded-xl border opacity-75">
                {dismissed.map((lead) => (
                  <LeadItem key={lead.key} lead={lead} timeZone={business.timezone} />
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

/** Each ringly.ie mailbox: connected ones with their state, and the rest with a Connect button. */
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

  return (
    <section aria-labelledby="mailboxes" className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 id="mailboxes" className="text-sm font-semibold">
          Zoho mailboxes
        </h2>
        <Button asChild size="sm" variant={missing ? "default" : "outline"}>
          <a href="/api/integrations/zoho/connect">
            <PlugZap aria-hidden />
            Connect a mailbox
          </a>
        </Button>
      </div>
      <ul className="divide-y">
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
          Zoho connects whichever ringly.ie mailbox is signed in to Zoho in this browser. To add another, sign out of Zoho
          first (or use a private window), click Connect a mailbox and sign in as that mailbox. Ringly Manager only gets read
          access: it can&apos;t send, move or delete mail.
        </p>
      )}
    </section>
  );
}

function LeadItem({ lead, timeZone }: { lead: InboxLead; timeZone: string }) {
  const title = lead.fromName ?? lead.fromEmail;
  const replyHref = `mailto:${lead.fromEmail}?subject=${encodeURIComponent(lead.subject ? `Re: ${lead.subject}` : "Re: your email to Ringly")}`;

  return (
    <li className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:gap-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className={cn("font-medium", lead.unread && "font-semibold")}>{title}</p>
          {lead.fromName && <span className="text-sm text-muted-foreground">{lead.fromEmail}</span>}
          {lead.unread && <Badge variant="secondary">Unread</Badge>}
          {lead.count > 1 && <Badge variant="outline">{lead.count} emails</Badge>}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          <time dateTime={lead.receivedAt} title={formatDateTime(lead.receivedAt, timeZone)}>
            {formatRelative(lead.receivedAt)}
          </time>
          {" · to "}
          {lead.mailboxes.join(", ")}
        </p>
        {lead.subject && <p className="mt-2 text-sm font-medium">{lead.subject}</p>}
        {lead.summary && <p className="mt-1 line-clamp-3 max-w-3xl text-sm text-muted-foreground">{lead.summary}</p>}
      </div>

      <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-end">
        {!lead.dismissed && <AddToCrmButton leadId={lead.key} contactId={lead.contactId} add={addInboxLeadToCrm} />}
        {!lead.contactId && <DismissLeadButton leadId={lead.key} dismissed={lead.dismissed} setDismissed={setInboxLeadDismissed} />}
        <span className="flex items-center gap-3">
          <a href={replyHref} className="inline-flex h-8 items-center px-1 text-sm text-muted-foreground hover:text-foreground hover:underline">
            Reply
          </a>
          <a
            href={lead.zohoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1 px-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            Open in Zoho
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        </span>
      </div>
    </li>
  );
}
