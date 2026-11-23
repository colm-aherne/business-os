import "server-only";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { contactName, type Contact } from "@/lib/domain";
import { todayIn } from "@/lib/format";
import { SENDERS } from "@/lib/ringly/config";
import { repliesNeedingYou } from "@/lib/ringly/needs-you";
import { createClient } from "@/lib/supabase/server";
import { loadWebsiteLeads } from "./website-leads";

/**
 * "Needs you today" on the Overview: everyone waiting on you, from three places, longest wait first.
 *   - website: ringly.ie enquiries not yet in the CRM (last 30 days)
 *   - reply:   outreach replies where the next move is yours (Interested, Needs reply, overdue nudges)
 *   - follow_up: CRM contacts whose follow-up date has arrived
 * Members only see CRM follow-ups: website leads and outreach are owner-and-admin areas.
 * A source that fails is named in `problems`; the others still show (PRD 5.1: never guess).
 */

export type NeedsYouSource = "website" | "reply" | "follow_up";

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
};

export type NeedsYou = {
  items: NeedsYouItem[];
  counts: Record<NeedsYouSource, number>;
  problems: string[];
  /** Whether website leads and outreach were included (owner and admins). */
  full: boolean;
};

const WEBSITE_DAYS = 30;
/** Your own addresses: test enquiries sent from them aren't leads. */
const OWN = new Set([...SENDERS, "colmaherne2@gmail.com", "colm.aherne@ringly.ie", "colm@ringly.ie"].map((e) => e.toLowerCase()));

export async function getNeedsYou(): Promise<NeedsYou> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const full = isAdminRole(business.role);
  const problems: string[] = [];
  const items: NeedsYouItem[] = [];
  const today = todayIn(business.timezone);

  const [followUps, website, replies] = await Promise.all([
    supabase
      .from("contacts")
      .select("*")
      .eq("business_id", business.id)
      .is("archived_at", null)
      .lte("next_follow_up_at", `${today}T23:59:59Z`)
      .order("next_follow_up_at")
      .limit(50),
    full ? loadWebsiteLeads() : null,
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
    });
  }

  // Website leads not in the CRM yet.
  if (website) {
    if (website.state === "error") problems.push(`Website leads: ${website.message}`);
    if (website.state === "ok") {
      const from = Date.now() - WEBSITE_DAYS * 864e5;
      for (const l of website.leads) {
        if (l.contactId || Date.parse(l.receivedAt) < from) continue;
        if (l.email && OWN.has(l.email.toLowerCase())) continue;
        items.push({
          key: `web-${l.id}`,
          source: "website",
          title: l.business ?? l.name ?? l.email ?? "Website enquiry",
          detail: [l.business && l.name ? l.name : null, l.service].filter(Boolean).join(" · ") || null,
          tag: "Website enquiry",
          since: l.receivedAt,
          href: "/website-leads",
          external: false,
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
      });
    }
  }

  items.sort((a, b) => (a.since || "9").localeCompare(b.since || "9"));
  const counts = { website: 0, reply: 0, follow_up: 0 } as Record<NeedsYouSource, number>;
  for (const i of items) counts[i.source]++;
  return { items, counts, problems, full };
}
