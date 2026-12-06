import "server-only";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { contactName } from "@/lib/domain";
import type { Sale } from "@/lib/sales";
import { createClient } from "@/lib/supabase/server";

type Row = Omit<Sale, "contact_name" | "setup_amount" | "monthly_amount"> & {
  setup_amount: number | string;
  monthly_amount: number | string;
  contacts: { first_name: string | null; last_name: string | null; company: string | null; email: string | null } | null;
};

/** Every sale (or one contact's), newest first. Members get an empty list: sales are for the owner and admins. */
export async function listSales(contactId?: string): Promise<Sale[]> {
  const { business } = await requireBusiness();
  if (!isAdminRole(business.role)) return [];
  const supabase = await createClient();
  let q = supabase
    .from("sales")
    .select("id, contact_id, service, description, setup_amount, monthly_amount, currency, started_at, ended_at, lead_source, notes, created_at, contacts(first_name, last_name, company, email)")
    .eq("business_id", business.id)
    .order("started_at", { ascending: false })
    .limit(1000);
  if (contactId) q = q.eq("contact_id", contactId);
  const { data, error } = await q;
  if (error) throw new Error(`Could not load sales: ${error.message}`);
  return ((data ?? []) as unknown as Row[]).map(({ contacts, ...s }) => ({
    ...s,
    setup_amount: Number(s.setup_amount),
    monthly_amount: Number(s.monthly_amount),
    contact_name: contacts ? contactName(contacts) : null,
  }));
}
