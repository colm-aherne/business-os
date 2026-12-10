"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { claudeCodeAllowed, smallKeyConfigured } from "@/lib/ai/config";
import { smallComplete } from "@/lib/ai/orchestrator";
import { GmailError, gmailLink } from "@/lib/integrations/gmail";
import { getGmailConnection, gmailFor, gmailUsable } from "@/lib/integrations/gmail-account";
import { startUrl, type BusinessProfile } from "@/lib/research/extract";
import { writeEmail, type DraftEmail } from "@/lib/research/email";
import { ResearchError, researchWebsite } from "@/lib/research/fetch";
import { createContact } from "./crm";
import { actionContext, adminOnly, failed, type ActionResult } from "./shared";

/*
 * Research a business and write its personalised cold email (the Research page and the "Personalised email" card on
 * a contact). Reading the website and drafting change nothing; saving does only what its button says: a note on the
 * contact, a new lead, or a Gmail draft. Nothing is ever sent from here.
 */

export type ResearchResult = {
  url: string;
  contactId: string | null;
  to: string | null;
  profile: BusinessProfile;
  email: DraftEmail;
  failedPages: string[];
  ms: number;
};

const uuid = z.uuid();
const input = z.object({
  url: z.string().trim().max(300).optional(),
  contactId: uuid.optional(),
  name: z.string().trim().max(60).optional(),
  business: z.string().trim().max(120).optional(),
  niche: z.string().trim().max(40).optional(),
  offer: z.enum(["receptionist", "dental", "ads"]).optional(),
});

export async function researchBusiness(raw: z.input<typeof input>): Promise<ActionResult<ResearchResult>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = input.safeParse(raw);
  if (!parsed.success) return failed("Check the website address.");
  const a = parsed.data;

  let contact: { id: string; first_name: string | null; company: string | null; email: string | null; website: string | null } | null = null;
  if (a.contactId) {
    const { data } = await supabase
      .from("contacts")
      .select("id, first_name, company, email, website")
      .eq("business_id", business.id)
      .eq("id", a.contactId)
      .maybeSingle();
    if (!data) return failed("That contact doesn't exist.");
    contact = data;
  }

  const url = startUrl(a.url || contact?.website, contact?.email);
  if (!url) {
    return failed(contact ? "This contact has no website, and their email is on a free mail service. Add their website first." : "Enter the business's website (or an email at their own domain).");
  }

  let research;
  try {
    research = await researchWebsite(url, { business: a.business || contact?.company || undefined, niche: a.niche });
  } catch (e) {
    if (e instanceof ResearchError) return failed(e.message);
    return failed("Couldn't read that website.", e as Error);
  }

  const aiReady = smallKeyConfigured() || claudeCodeAllowed();
  const sender = user.displayName?.trim() || "Colm Aherne";
  const email = await writeEmail(research.profile, {
    sender,
    name: a.name || contact?.first_name || undefined,
    offer: a.offer,
    complete: aiReady ? (system, prompt) => smallComplete(system, prompt, { maxTokens: 900 }) : null,
  });

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "research.run",
    entityType: contact ? "contact" : undefined,
    entityId: contact?.id,
    metadata: { url: research.profile.url, business: research.profile.business, source: email.source },
  });

  return {
    ok: true,
    data: {
      url: research.profile.url,
      contactId: contact?.id ?? null,
      to: contact?.email ?? research.profile.emails[0] ?? null,
      profile: research.profile,
      email,
      failedPages: research.failedPages,
      ms: research.ms,
    },
  };
}

const draftInput = z.object({
  to: z.email("Enter a valid email address.").max(200),
  subject: z.string().trim().min(1, "Add a subject.").max(200).refine((v) => !/[\r\n]/.test(v), "The subject must be on one line."),
  body: z.string().trim().min(1).max(10000),
  contactId: uuid.optional(),
});

/** Saves the email to the owner's Gmail Drafts (never sends it), and notes it on the contact if there is one. */
export async function saveResearchDraftToGmail(raw: z.input<typeof draftInput>): Promise<ActionResult<{ href: string }>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = draftInput.safeParse(raw);
  if (!parsed.success) return failed(parsed.error.issues[0]?.message ?? "Check the email.");
  const d = parsed.data;

  const conn = await getGmailConnection(supabase, business.id).catch(() => null);
  if (!conn || !gmailUsable(conn)) return failed("Gmail isn't connected. Connect it under Connections, or copy the email instead.");
  let draft;
  try {
    draft = await gmailFor(supabase, business.id).createDraft({ to: d.to, subject: d.subject, body: d.body });
  } catch (e) {
    return failed(e instanceof GmailError ? e.message : "Couldn't save the draft to Gmail.", e as Error);
  }
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "gmail.draft_created",
    entityType: "gmail_draft",
    entityId: draft.draftId,
    metadata: { to: d.to, subject: d.subject, from: "research" },
  });
  if (d.contactId) await noteOnContact(d.contactId, `Personalised email saved to Gmail Drafts.\nSubject: ${d.subject}\n\n${d.body}`, "email");
  return { ok: true, message: `Saved to ${conn.email} Drafts. Not sent.`, data: { href: gmailLink(conn.email, null) } };
}

const noteInput = z.object({ contactId: uuid, text: z.string().trim().min(1).max(5000) });

/** Logs the research and the draft on the contact's timeline. */
export async function saveResearchToContact(raw: z.input<typeof noteInput>): Promise<ActionResult> {
  const { business } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = noteInput.safeParse(raw);
  if (!parsed.success) return failed("Nothing to save.");
  const r = await noteOnContact(parsed.data.contactId, parsed.data.text, "note");
  return r ? { ok: true, message: "Saved to the contact's timeline" } : failed("Couldn't save it to the contact.");
}

async function noteOnContact(contactId: string, text: string, type: "note" | "email"): Promise<boolean> {
  const { user, business, supabase } = await actionContext();
  const { data, error } = await supabase
    .from("interactions")
    .insert({ business_id: business.id, contact_id: contactId, type, description: text.slice(0, 5000), occurred_at: new Date().toISOString(), actor_type: "user" })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[research] note:", error?.message);
    return false;
  }
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "interaction.logged", entityType: "contact", entityId: contactId, metadata: { type, from: "research" } });
  refresh();
  return true;
}

const leadInput = z.object({
  business: z.string().trim().min(1).max(120),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  email: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  website: z.string().trim().max(200).optional(),
  address: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(10000).optional(),
});

/** Adds the researched business to the CRM as a lead (first pipeline stage), with the research and draft in its notes. */
export async function addResearchedLead(raw: z.input<typeof leadInput>): Promise<ActionResult<{ id: string }>> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = leadInput.safeParse(raw);
  if (!parsed.success) return failed("Check the lead's details.");
  const l = parsed.data;

  const { data: stage } = await supabase
    .from("pipeline_stages")
    .select("id")
    .eq("business_id", business.id)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position")
    .limit(1)
    .maybeSingle();

  const fd = new FormData();
  const put = (k: string, v: string | null | undefined) => v && fd.set(k, v);
  put("company", l.business);
  put("first_name", l.firstName);
  put("last_name", l.lastName);
  put("email", l.email && z.email().safeParse(l.email).success ? l.email : null);
  put("phone", l.phone);
  put("website", l.website);
  put("address", l.address);
  put("contact_type", "lead");
  put("lead_source", "Research");
  put("priority", "medium");
  put("tags", "research");
  put("stage_id", stage?.id ? String(stage.id) : null);
  put("notes", l.notes);

  const r = await createContact({ ok: false }, fd);
  if (!r.ok && r.fieldErrors?.email?.includes("already exists")) return failed("A contact with this email is already in Leads.");
  if (!r.ok) return failed((r.fieldErrors && Object.values(r.fieldErrors)[0]) || r.message || "Couldn't add this lead.");
  return { ok: true, message: "Added to Leads", data: r.data };
}
