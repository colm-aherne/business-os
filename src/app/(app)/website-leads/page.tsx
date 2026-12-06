import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleAlert, Globe, KeyRound, Mail, Phone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth/dal";
import { loadWebsiteLeads, type WebsiteLeadRow } from "@/lib/data/website-leads";
import { formatDateTime, formatRelative } from "@/lib/format";
import { AddToCrmButton, DismissLeadButton } from "./_components/add-to-crm-button";

export const metadata: Metadata = { title: "Website leads" };

export default function WebsiteLeadsPage() {
  return (
    <>
      <PageHeader
        title="Website leads"
        description="People who filled in the contact form on ringly.ie, read from the enquiry emails Resend sent you. Add one to the CRM to start working it."
      />
      <Suspense fallback={<ListSkeleton />}>
        <Leads />
      </Suspense>
    </>
  );
}

async function Leads() {
  const r = await loadWebsiteLeads();
  if (r.state === "not_configured") {
    return (
      <EmptyState
        icon={KeyRound}
        title="Connect Resend"
        description={
          <>
            Add a Resend API key with <strong>Full access</strong> as <code>RESEND_API_KEY</code> (in <code>.env.local</code> and in
            Vercel&apos;s environment variables), then reload. The website&apos;s own key only has sending access, which can&apos;t read
            sent emails.
          </>
        }
      />
    );
  }
  if (r.state === "error") return <EmptyState icon={CircleAlert} title="Website leads unavailable" description={r.message} />;
  if (r.leads.length === 0) {
    return (
      <EmptyState
        icon={Globe}
        title="No website leads yet"
        description="When someone sends the contact form on ringly.ie, their enquiry shows up here."
      />
    );
  }

  const { business } = await requireAdmin();
  const active = r.leads.filter((l) => !l.dismissed);
  const dismissed = r.leads.filter((l) => l.dismissed);
  const notInCrm = active.filter((l) => !l.contactId).length;

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {active.length} {active.length === 1 ? "enquiry" : "enquiries"}
        {notInCrm > 0 && `, ${notInCrm} not in the CRM yet`}. Mark spam and sales pitches “Not a lead” to clear them from
        your alerts and the Today page.
      </p>
      {active.length > 0 ? (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {active.map((lead) => (
            <LeadItem key={lead.id} lead={lead} timeZone={business.timezone} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={Globe} title="No website leads" description="Everything here is marked “Not a lead”." />
      )}
      {dismissed.length > 0 && (
        <details className="group mt-3">
          <summary className="cursor-pointer text-sm text-muted-foreground select-none hover:text-foreground">
            Not leads ({dismissed.length})
          </summary>
          <ul className="mt-3 divide-y overflow-hidden rounded-xl border opacity-75">
            {dismissed.map((lead) => (
              <LeadItem key={lead.id} lead={lead} timeZone={business.timezone} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function LeadItem({ lead, timeZone }: { lead: WebsiteLeadRow; timeZone: string }) {
  const title = lead.business ?? lead.name ?? lead.email ?? "Website enquiry";
  const person = lead.business && lead.name ? lead.name : null;
  const replyHref = lead.email
    ? `mailto:${lead.email}?subject=${encodeURIComponent(`Re: your enquiry to Ringly`)}`
    : null;

  return (
    <li className="grid gap-3 p-4 sm:grid-cols-[1fr_auto] sm:gap-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="font-medium">{title}</p>
          {person && <span className="text-sm text-muted-foreground">{person}</span>}
          {lead.service && <Badge variant="secondary">{lead.service}</Badge>}
          {lead.delivery && lead.delivery !== "delivered" && (
            <Badge variant="outline" title="Resend's last delivery event for the enquiry email to you">
              {lead.delivery}
            </Badge>
          )}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          <time dateTime={lead.receivedAt} title={formatDateTime(lead.receivedAt, timeZone)}>
            {formatRelative(lead.receivedAt)}
          </time>
        </p>

        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {lead.email && (
            <a href={`mailto:${lead.email}`} className="inline-flex min-w-0 items-center gap-1.5 hover:underline">
              <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{lead.email}</span>
            </a>
          )}
          {lead.phone && (
            <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline">
              <Phone className="size-3.5 text-muted-foreground" aria-hidden />
              {lead.phone}
            </a>
          )}
          {lead.website && (
            <a
              href={/^https?:\/\//i.test(lead.website) ? lead.website : `https://${lead.website}`}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex min-w-0 items-center gap-1.5 hover:underline"
            >
              <Globe className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{lead.website.replace(/^https?:\/\//i, "")}</span>
            </a>
          )}
        </div>

        {lead.message && (
          <p className="mt-2 line-clamp-4 max-w-3xl text-sm whitespace-pre-line text-muted-foreground">{lead.message}</p>
        )}
      </div>

      <div className="flex flex-wrap items-start gap-2 sm:flex-col sm:items-end">
        {!lead.dismissed && <AddToCrmButton leadId={lead.id} contactId={lead.contactId} />}
        {!lead.contactId && <DismissLeadButton leadId={lead.id} dismissed={lead.dismissed} />}
        {replyHref && (
          <a href={replyHref} className="inline-flex h-8 items-center px-1 text-sm text-muted-foreground hover:text-foreground hover:underline">
            Reply
          </a>
        )}
      </div>
    </li>
  );
}
