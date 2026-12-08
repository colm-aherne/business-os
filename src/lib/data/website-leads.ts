import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/auth/dal";
import { ResendError, listWebsiteLeads, resendConfigured, type WebsiteLead } from "@/lib/integrations/resend";
import { SENDERS } from "@/lib/ringly/config";
import { createClient } from "@/lib/supabase/server";
import { readDismissed } from "@/lib/website-leads";

export type WebsiteLeadRow = WebsiteLead & {
  /** The CRM contact with the same email, if there is one. */
  contactId: string | null;
  /** Marked "Not a lead" (spam, a sales pitch, a test). */
  dismissed: boolean;
};

export type WebsiteLeadsResult =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | { state: "ok"; leads: WebsiteLeadRow[] };

/** Only enquiries this recent count as waiting on you. */
const WAITING_DAYS = 30;
/** Your own addresses: test enquiries sent from them aren't leads. */
const OWN = new Set([...SENDERS, "colmaherne2@gmail.com", "colm.aherne@ringly.ie", "colm@ringly.ie"].map((e) => e.toLowerCase()));

/** A lead still waiting on you: recent, not in the CRM, not marked "Not a lead", and not your own test. */
export function isWaiting(l: WebsiteLeadRow, now = Date.now()): boolean {
  if (l.contactId || l.dismissed) return false;
  if (Date.parse(l.receivedAt) < now - WAITING_DAYS * 864e5) return false;
  return !(l.email && OWN.has(l.email.toLowerCase()));
}

/** Website leads from Resend, each matched to a CRM contact by email. Owner and admins only, or a server job with `ctx`. */
export async function loadWebsiteLeads(ctx?: { supabase: SupabaseClient; businessId: string }): Promise<WebsiteLeadsResult> {
  const business = ctx ? { id: ctx.businessId } : (await requireAdmin()).business;
  if (!resendConfigured()) return { state: "not_configured" };

  let leads: WebsiteLead[];
  try {
    leads = await listWebsiteLeads();
  } catch (e) {
    if (!(e instanceof ResendError)) console.error("[website-leads]", e);
    return { state: "error", message: e instanceof ResendError ? e.message : "Couldn't load the website leads from Resend." };
  }

  const supabase = ctx?.supabase ?? (await createClient());
  const emails = [...new Set(leads.map((l) => l.email?.toLowerCase()).filter((e): e is string => Boolean(e)))];
  const [contacts, settings] = await Promise.all([
    emails.length
      ? supabase.from("contacts").select("id, email").eq("business_id", business.id).in("email", emails)
      : Promise.resolve({ data: [] as { id: string; email: string | null }[], error: null }),
    supabase.from("businesses").select("settings").eq("id", business.id).single(),
  ]);
  if (contacts.error) console.error("[website-leads] contact match:", contacts.error.message);
  if (settings.error) console.error("[website-leads] settings:", settings.error.message);

  const byEmail = new Map<string, string>();
  for (const c of contacts.data ?? []) if (c.email) byEmail.set(String(c.email).toLowerCase(), String(c.id));
  const dismissed = new Set(readDismissed(settings.data?.settings));

  return {
    state: "ok",
    leads: leads.map((l) => ({
      ...l,
      contactId: (l.email && byEmail.get(l.email.toLowerCase())) || null,
      dismissed: dismissed.has(l.id),
    })),
  };
}
