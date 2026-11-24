"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { isWaiting, loadWebsiteLeads } from "@/lib/data/website-leads";
import { ResendError, getWebsiteLead, resendConfigured, type WebsiteLead } from "@/lib/integrations/resend";
import { withDismissed } from "@/lib/website-leads";
import { createContact } from "./crm";
import { actionContext, adminOnly, failed, type ActionResult } from "./shared";

/** Resend email ids are UUIDs. */
const resendId = z.uuid();

/** "https://" is added the same way the contact form does; anything that still isn't an address goes in the notes. */
function usableWebsite(v: string | null): string | null {
  if (!v) return null;
  const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  return z.url().safeParse(url).success && /\.[a-z]{2,}/i.test(url) ? v : null;
}

function notesFor(lead: WebsiteLead): string {
  const when = new Date(lead.receivedAt).toLocaleString("en-IE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Dublin" });
  return [
    `Enquiry from the ringly.ie ${lead.form ?? "contact"} form, ${when}.`,
    `Service: ${lead.service ?? "Not sure yet"}`,
    lead.website && !usableWebsite(lead.website) ? `Website (as typed): ${lead.website}` : null,
    "",
    lead.message ?? "(no message)",
  ]
    .filter((l) => l !== null)
    .join("\n")
    .slice(0, 10000);
}

/**
 * Adds a website lead to the CRM as a new lead contact. The lead is re-read from Resend on the server (nothing the
 * browser sends is trusted but the id), then saved through createContact, so the usual validation, duplicate-email
 * check and activity log all apply.
 */
export async function addWebsiteLeadToCrm(id: string): Promise<ActionResult<{ id: string }>> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!resendId.safeParse(id).success) return failed("Unknown website lead.");
  if (!resendConfigured()) return failed("Resend isn't connected (RESEND_API_KEY).");

  let lead: WebsiteLead | null;
  try {
    lead = await getWebsiteLead(id);
  } catch (e) {
    return failed(e instanceof ResendError ? e.message : "Couldn't read that lead from Resend.", e as Error);
  }
  if (!lead) return failed("That email isn't a website enquiry.");

  // New leads go into the first open pipeline stage, like a lead added by hand would.
  const { data: stage } = await supabase
    .from("pipeline_stages")
    .select("id")
    .eq("business_id", business.id)
    .eq("is_won", false)
    .eq("is_lost", false)
    .order("position")
    .limit(1)
    .maybeSingle();

  const [first, ...rest] = (lead.name ?? "").split(/\s+/).filter(Boolean);
  const fd = new FormData();
  const put = (k: string, v: string | null | undefined) => v && fd.set(k, v);
  put("first_name", first?.slice(0, 80));
  put("last_name", rest.join(" ").slice(0, 80));
  put("company", lead.business?.slice(0, 120));
  // A mistyped address would fail the contact's validation, so the lead is still saved without it.
  put("email", lead.email && z.email().safeParse(lead.email).success ? lead.email.slice(0, 200) : null);
  put("phone", lead.phone?.slice(0, 40));
  put("website", usableWebsite(lead.website)?.slice(0, 200));
  put("contact_type", "lead");
  put("lead_source", "ringly.ie website");
  put("priority", "high");
  put("tags", "website");
  put("stage_id", stage?.id ? String(stage.id) : null);
  put("notes", notesFor(lead));

  const r = await createContact({ ok: false }, fd);
  if (!r.ok && r.fieldErrors?.email?.includes("already exists")) return failed("This person is already in the CRM.");
  if (!r.ok) {
    const detail = r.fieldErrors ? Object.values(r.fieldErrors)[0] : undefined;
    return failed(detail ?? r.message ?? "Couldn't add this lead to the CRM.");
  }
  return { ok: true, message: "Added to the CRM", data: r.data };
}

/** Marks a website lead "Not a lead" (spam, a sales pitch, a test), or undoes that. Nothing is deleted. */
export async function setWebsiteLeadDismissed(id: string, dismissed: boolean): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!resendId.safeParse(id).success) return failed("Unknown website lead.");

  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) return failed("We couldn't update this lead.", error);
  const { error: saveError } = await supabase
    .from("businesses")
    .update({ settings: withDismissed(data?.settings, id, dismissed) })
    .eq("id", business.id);
  if (saveError) return failed("We couldn't update this lead.", saveError);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: dismissed ? "website_lead.dismissed" : "website_lead.restored",
    entityType: "website_lead",
    entityId: id,
  });
  refresh();
  return { ok: true, message: dismissed ? "Marked as not a lead" : "Back in your leads" };
}

export type WebsiteLeadAlert = { id: string; title: string; detail: string | null; receivedAt: string };

/** Website leads waiting on you, for the notification bell. Empty for members or when Resend isn't connected. */
export async function websiteLeadAlerts(): Promise<WebsiteLeadAlert[]> {
  const { business } = await actionContext();
  if (adminOnly(business) || !resendConfigured()) return [];
  const r = await loadWebsiteLeads();
  if (r.state !== "ok") return [];
  return r.leads.filter((l) => isWaiting(l)).map((l) => ({
    id: l.id,
    title: l.business ?? l.name ?? l.email ?? "Website enquiry",
    detail: [l.business && l.name ? l.name : null, l.service].filter(Boolean).join(" · ") || null,
    receivedAt: l.receivedAt,
  }));
}
