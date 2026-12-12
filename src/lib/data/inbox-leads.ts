import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth/dal";
import { INBOX_WAITING_DAYS, inboxLeadKey, isLeadSender, openInboxLeadKey, zohoMessageUrl } from "@/lib/inbox-leads";
import { OpenInboxError, openInboxConfigured, openInboxMessages, type OpenInboxMessage } from "@/lib/integrations/openinbox";
import { ZohoError, zohoConfigured, zohoMailHost, type ZohoMessage } from "@/lib/integrations/zoho";
import { listZohoMailboxes, zohoFor, zohoUsable, type ZohoMailbox } from "@/lib/integrations/zoho-account";
import { SENDERS } from "@/lib/ringly/config";
import { createClient } from "@/lib/supabase/server";
import { readDismissed } from "@/lib/website-leads";

/**
 * "Inbox leads": people who emailed a ringly.ie address. Since 9 Dec 2026 that mail arrives in OpenInbox (every
 * ringly.ie mailbox in one place); the Zoho mailboxes still connected add the mail from before. Each sender is one row
 * (their newest email, with how many they sent), matched to a CRM contact by address. Newsletters, alerts and your own
 * addresses are left out (lib/inbox-leads.ts).
 */

export type InboxLead = {
  /** "<Zoho account id>.<message id>" or "oi.<OpenInbox message id>" of their newest email. */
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
  /** Opens their newest email (in OpenInbox or Zoho). */
  url: string;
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
  | {
      state: "ok";
      mailboxes: InboxMailboxView[];
      /** OpenInbox: how many emails were read and which ringly.ie addresses they were sent to; null when it isn't linked. */
      openInbox: { read: number; addresses: string[] } | null;
      leads: InboxLead[];
      hidden: number;
      problems: string[];
    };

/** Your own addresses: their mail is never a lead. */
const OWN = new Set([...SENDERS, "colmaherne2@gmail.com"].map((e) => e.toLowerCase()));

/** How many of each inbox's newest emails are read. */
const PER_MAILBOX = 100;
/** How many of OpenInbox's newest emails are read (all the ringly.ie mailboxes together). */
const OPENINBOX_READ = 300;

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

let openRecent: { at: number; list: Promise<OpenInboxMessage[]> } | null = null;

function openInboxList(): Promise<OpenInboxMessage[]> {
  if (openRecent && Date.now() - openRecent.at < LIST_FRESH_MS) return openRecent.list;
  const list = openInboxMessages({ limit: OPENINBOX_READ });
  const entry = { at: Date.now(), list };
  openRecent = entry;
  list.catch(() => {
    if (openRecent === entry) openRecent = null;
  });
  return list;
}

/** Forget the reused listings (after connecting or disconnecting a mailbox). */
export function forgetInboxLists() {
  recent.clear();
  openRecent = null;
}

/** One email, from either source, before it's grouped by sender. */
type Mail = {
  key: string;
  mailbox: string;
  receivedAt: string;
  fromEmail: string | null;
  fromName: string | null;
  subject: string | null;
  summary: string | null;
  unread: boolean;
  url: string;
};

/** Inbox leads from OpenInbox and every connected Zoho mailbox. Owner and admins only. */
export async function loadInboxLeads(): Promise<InboxLeadsResult> {
  const { business } = await requireAdmin();
  const zoho = zohoConfigured();
  const open = openInboxConfigured();
  if (!zoho && !open) return { state: "not_configured" };
  const supabase = await createClient();

  let mailboxes: ZohoMailbox[] = [];
  if (zoho) {
    try {
      mailboxes = await listZohoMailboxes(supabase, business.id);
    } catch (e) {
      console.error("[inbox-leads]", (e as Error).message);
      if (!open) return { state: "error", message: "Couldn't read which Zoho mailboxes are connected." };
    }
  }

  const problems: string[] = [];
  const views: InboxMailboxView[] = [];
  const all: Mail[] = [];
  let openInbox: { read: number; addresses: string[] } | null = null;
  const fromOpenInbox = async () => {
    if (!open) return;
    try {
      const list = await openInboxList();
      openInbox = { read: list.length, addresses: [...new Set(list.map((m) => m.sentTo))].sort() };
      for (const msg of list) {
        all.push({
          key: openInboxLeadKey(msg.id),
          mailbox: msg.sentTo,
          receivedAt: msg.receivedAt,
          fromEmail: msg.fromEmail,
          fromName: msg.fromName,
          subject: msg.subject,
          summary: msg.snippet,
          unread: msg.unread,
          url: msg.url,
        });
      }
    } catch (e) {
      if (!(e instanceof OpenInboxError)) console.error("[inbox-leads] openinbox", e);
      openInbox = { read: 0, addresses: [] };
      problems.push(`OpenInbox: ${e instanceof OpenInboxError ? e.message : "couldn't be read."}`);
    }
  };
  await Promise.all([
    fromOpenInbox(),
    ...mailboxes.map(async (m) => {
      const view: InboxMailboxView = { email: m.email, status: m.status, lastError: m.lastError, connectedAt: m.connectedAt, read: null };
      views.push(view);
      if (!zohoUsable(m)) return;
      try {
        const list = await inboxOf(supabase, business.id, m);
        view.read = list.length;
        for (const msg of list) {
          all.push({
            key: inboxLeadKey(m.accountId, msg.messageId),
            mailbox: m.email,
            receivedAt: msg.receivedAt,
            fromEmail: msg.fromEmail,
            fromName: msg.fromName,
            subject: msg.subject,
            summary: msg.summary,
            unread: msg.unread,
            url: zohoMessageUrl(zohoMailHost(m.accountsServer), msg.messageId),
          });
        }
      } catch (e) {
        if (!(e instanceof ZohoError)) console.error("[inbox-leads]", m.email, e);
        problems.push(`${m.email}: ${e instanceof ZohoError ? e.message : "couldn't be read."}`);
      }
      // A status change while reading (an expired key) shows straight away.
      view.status = m.status;
      view.lastError = m.lastError;
    }),
  ]);
  views.sort((a, b) => a.email.localeCompare(b.email));

  // One row per sender: their newest email.
  const bySender = new Map<string, InboxLead>();
  let hidden = 0;
  for (const msg of all.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))) {
    if (!isLeadSender(msg.fromEmail, OWN)) {
      hidden++;
      continue;
    }
    const from = msg.fromEmail!;
    const seen = bySender.get(from);
    if (seen) {
      seen.count++;
      if (!seen.mailboxes.includes(msg.mailbox)) seen.mailboxes.push(msg.mailbox);
      seen.unread ||= msg.unread;
      seen.fromName ??= msg.fromName;
      continue;
    }
    bySender.set(from, {
      key: msg.key,
      mailbox: msg.mailbox,
      receivedAt: msg.receivedAt,
      fromEmail: from,
      fromName: msg.fromName,
      subject: msg.subject,
      summary: msg.summary,
      unread: msg.unread,
      count: 1,
      mailboxes: [msg.mailbox],
      url: msg.url,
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

  return { state: "ok", mailboxes: views, openInbox, leads, hidden, problems };
}
