"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { forgetInboxLists, isInboxLeadWaiting, loadInboxLeads } from "@/lib/data/inbox-leads";
import { INBOX_LEAD_KEY, OPENINBOX_LEAD_KEY, isInboxLeadKey } from "@/lib/inbox-leads";
import { OpenInboxError, openInboxMessage, openInboxText } from "@/lib/integrations/openinbox";
import { ZohoError, zohoConfigured, type ZohoMessage } from "@/lib/integrations/zoho";
import { listZohoMailboxes, removeZohoMailbox, zohoFor, zohoUsable } from "@/lib/integrations/zoho-account";
import { withDismissed } from "@/lib/website-leads";
import { createContact } from "./crm";
import { actionContext, adminOnly, failed, type ActionResult } from "./shared";

/** The email behind an inbox lead key, re-read from where it lives. */
type LeadMail = { mailbox: string; msg: Pick<ZohoMessage, "fromEmail" | "fromName" | "subject" | "receivedAt">; body: string };

async function readOpenInbox(id: number): Promise<LeadMail | ActionResult<never>> {
  try {
    const m = await openInboxMessage(id);
    if (!m) return failed("That email isn't in OpenInbox any more.");
    const body = await openInboxText(id).catch(() => m.snippet ?? "");
    return { mailbox: m.sentTo, msg: m, body };
  } catch (e) {
    return failed(e instanceof OpenInboxError ? e.message : "Couldn't read that email from OpenInbox.", e as Error);
  }
}

/**
 * Adds the sender of an inbox email (OpenInbox or Zoho) to the CRM as a new lead. The email is re-read on the server
 * (nothing the browser sends is trusted but the key), then saved through createContact, so the usual validation,
 * duplicate-email check and activity log all apply.
 */
export async function addInboxLeadToCrm(key: string): Promise<ActionResult<{ id: string }>> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const oi = OPENINBOX_LEAD_KEY.exec(key);
  if (oi) {
    const r = await readOpenInbox(Number(oi[1]));
    if ("ok" in r) return r;
    return saveLead(supabase, business.id, r);
  }
  const k = INBOX_LEAD_KEY.exec(key);
  if (!k) return failed("Unknown email.");
  if (!zohoConfigured()) return failed("Zoho isn't set up (ZOHO_CLIENT_ID).");
  const [, accountId, messageId] = k;

  const mailbox = (await listZohoMailboxes(supabase, business.id)).find((m) => m.accountId === accountId && zohoUsable(m));
  if (!mailbox) return failed("That mailbox isn't connected any more.");

  let msg: ZohoMessage | null, body: string;
  try {
    const zoho = zohoFor(supabase, business.id, mailbox);
    msg = await zoho.message(accountId, mailbox.inboxFolderId, messageId);
    if (!msg) return failed("That email isn't in the Inbox any more.");
    const summary = msg.summary ?? "";
    body = await zoho.content(accountId, mailbox.inboxFolderId, messageId).catch(() => summary);
  } catch (e) {
    return failed(e instanceof ZohoError ? e.message : "Couldn't read that email from Zoho.", e as Error);
  }
  return saveLead(supabase, business.id, { mailbox: mailbox.email, msg, body });
}

async function saveLead(
  supabase: Awaited<ReturnType<typeof actionContext>>["supabase"],
  businessId: string,
  { mailbox: to, msg, body }: LeadMail,
): Promise<ActionResult<{ id: string }>> {
  if (!msg.fromEmail) return failed("That email has no sender address.");

  const { data: stage } = await supabase
    .from("pipeline_stages")
    .select("id")
    .eq("business_id", businessId)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position")
    .limit(1)
    .maybeSingle();

  const when = new Date(msg.receivedAt).toLocaleString("en-IE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Dublin" });
  const notes = [`Emailed ${to}, ${when}.`, `Subject: ${msg.subject ?? "(none)"}`, "", body || "(no message)"].join("\n").slice(0, 10000);
  const [first, ...rest] = (msg.fromName ?? "").split(/\s+/).filter(Boolean);
  const domain = msg.fromEmail.split("@")[1] ?? "";
  const freeMail = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|eircom|aol|protonmail)\./i.test(domain);

  const fd = new FormData();
  const put = (k: string, v: string | null | undefined) => v && fd.set(k, v);
  put("first_name", (first ?? msg.fromEmail.split("@")[0]).slice(0, 80));
  put("last_name", rest.join(" ").slice(0, 80));
  put("email", z.email().safeParse(msg.fromEmail).success ? msg.fromEmail.slice(0, 200) : null);
  put("website", freeMail || !domain ? null : `https://${domain}`.slice(0, 200));
  put("contact_type", "lead");
  put("lead_source", `Email to ${to}`.slice(0, 120));
  put("priority", "high");
  put("tags", "email");
  put("stage_id", stage?.id ? String(stage.id) : null);
  put("notes", notes);

  const r = await createContact({ ok: false }, fd);
  if (!r.ok && r.fieldErrors?.email?.includes("already exists")) return failed("This person is already in the CRM.");
  if (!r.ok) {
    const detail = r.fieldErrors ? Object.values(r.fieldErrors)[0] : undefined;
    return failed(detail ?? r.message ?? "Couldn't add this lead to the CRM.");
  }
  return { ok: true, message: "Added to the CRM", data: r.data };
}

/** Marks an inbox email "Not a lead", or undoes that. Nothing is deleted, in Zoho or here. */
export async function setInboxLeadDismissed(key: string, dismissed: boolean): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!isInboxLeadKey(key)) return failed("Unknown email.");

  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) return failed("We couldn't update this lead.", error);
  const { error: saveError } = await supabase
    .from("businesses")
    .update({ settings: withDismissed(data?.settings, key, dismissed, "inboxLeads") })
    .eq("id", business.id);
  if (saveError) return failed("We couldn't update this lead.", saveError);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: dismissed ? "inbox_lead.dismissed" : "inbox_lead.restored",
    entityType: "inbox_lead",
    entityId: key,
  });
  refresh();
  return { ok: true, message: dismissed ? "Marked as not a lead" : "Back in your leads" };
}

export type InboxLeadAlert = { key: string; title: string; detail: string | null; receivedAt: string };

/** Inbox leads waiting on you, for the notification bell. Empty for members or when Zoho isn't set up. */
export async function inboxLeadAlerts(): Promise<InboxLeadAlert[]> {
  const { business } = await actionContext();
  if (adminOnly(business) || !zohoConfigured()) return [];
  const r = await loadInboxLeads();
  if (r.state !== "ok") return [];
  return r.leads.filter((l) => isInboxLeadWaiting(l)).map((l) => ({
    key: l.key,
    title: l.fromName ?? l.fromEmail,
    detail: l.subject,
    receivedAt: l.receivedAt,
  }));
}

/** Revokes Business OS's access to one Zoho mailbox and forgets its key. Its mail in Zoho isn't touched. */
export async function disconnectZohoMailbox(email: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!z.email().safeParse(email).success) return failed("Unknown mailbox.");
  try {
    if (!(await removeZohoMailbox(supabase, business.id, email))) return failed("That mailbox isn't connected.");
  } catch (e) {
    return failed("Couldn't disconnect the mailbox.", e as Error);
  }
  forgetInboxLists();
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "zoho.disconnected", metadata: { account: email } });
  refresh();
  return { ok: true, message: `${email} is disconnected` };
}
