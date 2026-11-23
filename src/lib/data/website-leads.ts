import "server-only";
import { requireAdmin } from "@/lib/auth/dal";
import { ResendError, listWebsiteLeads, resendConfigured, type WebsiteLead } from "@/lib/integrations/resend";
import { createClient } from "@/lib/supabase/server";

export type WebsiteLeadRow = WebsiteLead & {
  /** The CRM contact with the same email, if there is one. */
  contactId: string | null;
};

export type WebsiteLeadsResult =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | { state: "ok"; leads: WebsiteLeadRow[] };

/** Website leads from Resend, each matched to a CRM contact by email. Owner and admins only. */
export async function loadWebsiteLeads(): Promise<WebsiteLeadsResult> {
  const { business } = await requireAdmin();
  if (!resendConfigured()) return { state: "not_configured" };

  let leads: WebsiteLead[];
  try {
    leads = await listWebsiteLeads();
  } catch (e) {
    if (!(e instanceof ResendError)) console.error("[website-leads]", e);
    return { state: "error", message: e instanceof ResendError ? e.message : "Couldn't load the website leads from Resend." };
  }

  const emails = [...new Set(leads.map((l) => l.email?.toLowerCase()).filter((e): e is string => Boolean(e)))];
  const byEmail = new Map<string, string>();
  if (emails.length) {
    const supabase = await createClient();
    const { data, error } = await supabase.from("contacts").select("id, email").eq("business_id", business.id).in("email", emails);
    if (error) console.error("[website-leads] contact match:", error.message);
    for (const c of data ?? []) if (c.email) byEmail.set(String(c.email).toLowerCase(), String(c.id));
  }

  return {
    state: "ok",
    leads: leads.map((l) => ({ ...l, contactId: (l.email && byEmail.get(l.email.toLowerCase())) || null })),
  };
}
