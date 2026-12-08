import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { contactName, type Contact } from "@/lib/domain";
import { todayIn } from "@/lib/format";
import { repliesNeedingYou } from "@/lib/ringly/needs-you";
import { createClient } from "@/lib/supabase/server";
import { isInboxLeadWaiting, loadInboxLeads } from "./inbox-leads";
import { isWaiting, loadWebsiteLeads } from "./website-leads";

/**
 * "Needs you today" on the Overview: everyone waiting on you, from three places, longest wait first.
 *   - website: ringly.ie enquiries not yet in the CRM or marked "Not a lead" (last 30 days)
 *   - email:   people who emailed a ringly.ie Zoho mailbox, not yet in the CRM or marked "Not a lead" (last 30 days)
 *   - reply:   outreach replies where the next move is yours (Interested, Needs reply, overdue nudges)
 *   - follow_up: CRM contacts whose follow-up date has arrived
 * Members only see CRM follow-ups: website and inbox leads and outreach are owner-and-admin areas.
 * A source that fails is named in `problems`; the others still show (PRD 5.1: never guess).
 */

export type NeedsYouSource = "website" | "email" | "reply" | "follow_up";

export type NeedsYouItem = {
  key: string;
  source: NeedsYouSource;
  title: string;
  /** Who, or what they said. */
  detail: string | null;
  /** A short tag: "Website enquiry", "Interested", "Needs reply", "Follow-up". */
  tag: string;
  /** When the wait started (ISO date or timestamp). */
  since: string;
  href: string;
  external: boolean;
  /** Their email address, when known (Team tasks puts it in the task). */
  email?: string | null;
  /** The ringly.ie mailbox or sending account it came to. */
  mailbox?: string | null;
  contactId?: string | null;
};

export type NeedsYou = {
  items: NeedsYouItem[];
  counts: Record<NeedsYouSource, number>;
  problems: string[];
  /** Whether website leads and outreach were included (owner and admins). */
  full: boolean;
};

/**
 * `ctx` is for a server job with no signed-in person (the morning Find work): it reads everything, as the owner would,
 * with the service-role client.
 */
export async function getNeedsYou(ctx?: { supabase: SupabaseClient; business: { id: string; timezone: string } }): Promise<NeedsYou> {
  const signedIn = ctx ? null : (await requireBusiness()).business;
  const business = ctx?.business ?? signedIn!;
  const supabase = ctx?.supabase ?? (await createClient());
  const full = signedIn ? isAdminRole(signedIn.role) : true;
  const job = ctx ? { supabase: ctx.supabase, businessId: ctx.business.id } : undefined;
  const problems: string[] = [];
  const items: NeedsYouItem[] = [];
  const today = todayIn(business.timezone);

  const [followUps, website, inbox, replies] = await Promise.all([
    supabase
      .from("contacts")
      .select("*")
      .eq("business_id", business.id)
      .is("archived_at", null)
      .lte("next_follow_up_at", `${today}T23:59:59Z`)
      .order("next_follow_up_at")
      .limit(50),
    full ? loadWebsiteLeads(job) : null,
    full ? loadInboxLeads(job) : null,
    full
      ? repliesNeedingYou(supabase, business.id).catch((e) => {
          console.error("[needs-you] outreach:", (e as Error).message);
          return null;
        })
      : null,
  ]);

  // CRM follow-ups.
  if (followUps.error) problems.push("CRM follow-ups couldn't load.");
  const crmEmails = new Set<string>();
  for (const c of (followUps.data ?? []) as Contact[]) {
    if (c.email) crmEmails.add(c.email.toLowerCase());
    const date = c.next_follow_up_at!.slice(0, 10);
    const late = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 864e5);
    items.push({
      key: `crm-${c.id}`,
      source: "follow_up",
      title: contactName(c),
      detail: late > 0 ? `Follow-up ${late} ${late === 1 ? "day" : "days"} late` : "Follow-up due today",
      tag: "Follow-up",
      since: date,
      href: `/crm/${c.id}`,
      external: false,
      email: c.email,
      contactId: c.id,
    });
  }

  // Website leads not in the CRM yet.
  if (website) {
    if (website.state === "error") problems.push(`Website leads: ${website.message}`);
    if (website.state === "ok") {
      for (const l of website.leads) {
        if (!isWaiting(l)) continue;
        items.push({
          key: `web-${l.id}`,
          source: "website",
          title: l.business ?? l.name ?? l.email ?? "Website enquiry",
          detail: [l.business && l.name ? l.name : null, l.service].filter(Boolean).join(" · ") || null,
          tag: "Website enquiry",
          since: l.receivedAt,
          href: "/inbox",
          external: false,
          email: l.email ?? null,
          mailbox: "ringly.ie contact form",
        });
      }
    }
  }

  // People who emailed a ringly.ie mailbox, not in the CRM yet.
  if (inbox) {
    if (inbox.state === "error") problems.push(`Inbox leads: ${inbox.message}`);
    if (inbox.state === "ok") {
      problems.push(...inbox.problems.map((p) => `Inbox leads: ${p}`));
      for (const l of inbox.leads) {
        if (!isInboxLeadWaiting(l)) continue;
        items.push({
          key: `inbox-${l.key}`,
          source: "email",
          title: l.fromName ?? l.fromEmail,
          detail: l.subject,
          tag: "Emailed you",
          since: l.receivedAt,
          href: "/inbox",
          external: false,
          email: l.fromEmail,
          mailbox: l.mailbox,
        });
      }
    }
  }

  // Outreach replies where it's your move (skipping anyone already listed as a CRM follow-up).
  if (full && replies === null) problems.push("Outreach replies couldn't load.");
  if (replies) {
    problems.push(...replies.problems);
    for (const r of replies.replies) {
      if (crmEmails.has(r.email)) continue;
      // A lead found through a free-mail address gets its "business" from the domain ("gmail"); show the person instead.
      const mailboxName = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|eircom|aol|protonmail)$/i.test(r.business.trim());
      items.push({
        key: `reply-${r.account}-${r.threadId}`,
        source: "reply",
        title: (!mailboxName && r.business) || r.contact || r.email,
        detail: r.overdueDays ? `Nudge ${r.overdueDays} ${r.overdueDays === 1 ? "day" : "days"} late` : r.said ? `“${r.said}”` : null,
        tag: r.label,
        since: r.since,
        href: r.gmailUrl,
        external: true,
        email: r.email,
        mailbox: r.account,
      });
    }
  }

  items.sort((a, b) => (a.since || "9").localeCompare(b.since || "9"));
  const counts = { website: 0, email: 0, reply: 0, follow_up: 0 } as Record<NeedsYouSource, number>;
  for (const i of items) counts[i.source]++;
  return { items, counts, problems, full };
}
