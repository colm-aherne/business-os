import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth/dal";
import { INBOX_WAITING_DAYS, inboxLeadKey, isLeadSender, zohoMessageUrl } from "@/lib/inbox-leads";
import { ZohoError, zohoConfigured, zohoMailHost, type ZohoMessage } from "@/lib/integrations/zoho";
import { listZohoMailboxes, zohoFor, zohoUsable, type ZohoMailbox } from "@/lib/integrations/zoho-account";
import { SENDERS } from "@/lib/ringly/config";
import { createClient } from "@/lib/supabase/server";
import { readDismissed } from "@/lib/website-leads";

/**
 * "Inbox leads": people who emailed one of the ringly.ie Zoho mailboxes. Each sender is one row (their newest email,
 * with how many they sent), matched to a CRM contact by address. Zoho's own mail, newsletters, alerts and your own
 * addresses are left out (lib/inbox-leads.ts).
 */

export type InboxLead = {
  /** "<Zoho account id>.<message id>" of their newest email. */
  key: string;
  mailbox: string;
  receivedAt: string;
  fromEmail: string;
  fromName: string | null;
  subject: string | null;
  summary: string | null;
  unread: boolean;
  /** How many of their emails are in the inboxes read. */
  count: number;
  /** Every mailbox they wrote to. */
  mailboxes: string[];
  zohoUrl: string;
  contactId: string | null;
  dismissed: boolean;
};

export type InboxMailboxView = Pick<ZohoMailbox, "email" | "status" | "lastError" | "connectedAt"> & {
  /** Emails read from it this time, or null if it wasn't read. */
  read: number | null;
};

export type InboxLeadsResult =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | { state: "ok"; mailboxes: InboxMailboxView[]; leads: InboxLead[]; hidden: number; problems: string[] };

/** Your own addresses: their mail is never a lead. */
const OWN = new Set([...SENDERS, "colmaherne2@gmail.com"].map((e) => e.toLowerCase()));

/** How many of each inbox's newest emails are read. */
const PER_MAILBOX = 100;

/** A lead still waiting on you: recent, not in the CRM and not marked "Not a lead". */
export function isInboxLeadWaiting(l: InboxLead, now = Date.now()): boolean {
  if (l.contactId || l.dismissed) return false;
  return Date.parse(l.receivedAt) >= now - INBOX_WAITING_DAYS * 864e5;
}

/* Each inbox listing is reused for a minute, so the bell can check on every page without hammering Zoho. */
const LIST_FRESH_MS = 60e3;
const recent = new Map<string, { at: number; list: Promise<ZohoMessage[]> }>();

function inboxOf(supabase: SupabaseClient, businessId: string, m: ZohoMailbox): Promise<ZohoMessage[]> {
  const hit = recent.get(m.integrationId);
  if (hit && Date.now() - hit.at < LIST_FRESH_MS) return hit.list;
  const list = zohoFor(supabase, businessId, m).inbox(m.accountId, m.inboxFolderId, PER_MAILBOX);
  recent.set(m.integrationId, { at: Date.now(), list });
  list.catch(() => {
    if (recent.get(m.integrationId)?.list === list) recent.delete(m.integrationId);
  });
  return list;
}

/** Forget the reused listings (after connecting or disconnecting a mailbox). */
export function forgetInboxLists() {
  recent.clear();
}

/** Inbox leads from every connected Zoho mailbox. Owner and admins only, or a server job with `ctx`. */
export async function loadInboxLeads(ctx?: { supabase: SupabaseClient; businessId: string }): Promise<InboxLeadsResult> {
  const business = ctx ? { id: ctx.businessId } : (await requireAdmin()).business;
  if (!zohoConfigured()) return { state: "not_configured" };
  const supabase = ctx?.supabase ?? (await createClient());

  let mailboxes: ZohoMailbox[];
  try {
    mailboxes = await listZohoMailboxes(supabase, business.id);
  } catch (e) {
    console.error("[inbox-leads]", (e as Error).message);
    return { state: "error", message: "Couldn't read which Zoho mailboxes are connected." };
  }

  const problems: string[] = [];
  const views: InboxMailboxView[] = [];
  const all: { m: ZohoMailbox; msg: ZohoMessage }[] = [];
  await Promise.all(
    mailboxes.map(async (m) => {
      const view: InboxMailboxView = { email: m.email, status: m.status, lastError: m.lastError, connectedAt: m.connectedAt, read: null };
      views.push(view);
      if (!zohoUsable(m)) return;
      try {
        const list = await inboxOf(supabase, business.id, m);
        view.read = list.length;
        for (const msg of list) all.push({ m, msg });
      } catch (e) {
        if (!(e instanceof ZohoError)) console.error("[inbox-leads]", m.email, e);
        problems.push(`${m.email}: ${e instanceof ZohoError ? e.message : "couldn't be read."}`);
      }
      // A status change while reading (an expired key) shows straight away.
      view.status = m.status;
      view.lastError = m.lastError;
    }),
  );
  views.sort((a, b) => a.email.localeCompare(b.email));

  // One row per sender: their newest email.
  const bySender = new Map<string, InboxLead>();
  let hidden = 0;
  for (const { m, msg } of all.sort((a, b) => b.msg.receivedAt.localeCompare(a.msg.receivedAt))) {
    if (!isLeadSender(msg.fromEmail, OWN)) {
      hidden++;
      continue;
    }
    const from = msg.fromEmail!;
    const seen = bySender.get(from);
    if (seen) {
      seen.count++;
      if (!seen.mailboxes.includes(m.email)) seen.mailboxes.push(m.email);
      seen.unread ||= msg.unread;
      seen.fromName ??= msg.fromName;
      continue;
    }
    bySender.set(from, {
      key: inboxLeadKey(m.accountId, msg.messageId),
      mailbox: m.email,
      receivedAt: msg.receivedAt,
      fromEmail: from,
      fromName: msg.fromName,
      subject: msg.subject,
      summary: msg.summary,
      unread: msg.unread,
      count: 1,
      mailboxes: [m.email],
      zohoUrl: zohoMessageUrl(zohoMailHost(m.accountsServer), msg.messageId),
      contactId: null,
      dismissed: false,
    });
  }
  const leads = [...bySender.values()];

  const emails = leads.map((l) => l.fromEmail);
  const [contacts, settings] = await Promise.all([
    emails.length
      ? supabase.from("contacts").select("id, email").eq("business_id", business.id).in("email", emails)
      : Promise.resolve({ data: [] as { id: string; email: string | null }[], error: null }),
    supabase.from("businesses").select("settings").eq("id", business.id).single(),
  ]);
  if (contacts.error) console.error("[inbox-leads] contact match:", contacts.error.message);
  if (settings.error) console.error("[inbox-leads] settings:", settings.error.message);
  const byEmail = new Map<string, string>();
  for (const c of contacts.data ?? []) if (c.email) byEmail.set(String(c.email).toLowerCase(), String(c.id));
  const dismissed = new Set(readDismissed(settings.data?.settings, "inboxLeads"));
  for (const l of leads) {
    l.contactId = byEmail.get(l.fromEmail) ?? null;
    l.dismissed = dismissed.has(l.key);
  }

  return { state: "ok", mailboxes: views, leads, hidden, problems };
}
