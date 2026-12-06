"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { SERVICES, SERVICE_LABEL } from "@/lib/sales";
import { actionContext, adminOnly, failed, formObject, invalid, isoDate, optionalText, uuid, type ActionResult } from "./shared";

const money = (label: string) =>
  z
    .string()
    .optional()
    .transform((v) => Number((v ?? "0").replace(/[€,\s]/g, "")))
    .pipe(z.number({ message: `${label} must be a number.` }).finite(`${label} must be a number.`).min(0, `${label} can't be negative.`).max(1_000_000, `${label} looks too big.`))
    .transform((n) => Math.round(n * 100) / 100);

const saleSchema = z
  .object({
    contact_id: uuid.optional(),
    service: z.enum(SERVICES).default("ai_receptionist"),
    description: optionalText(200, "Description"),
    setup_amount: money("Setup fee"),
    monthly_amount: money("Monthly fee"),
    started_at: isoDate,
    ended_at: isoDate.optional(),
    notes: optionalText(5000, "Notes"),
  })
  .refine((s) => !s.ended_at || s.ended_at >= s.started_at, { message: "The end date is before the start.", path: ["ended_at"] })
  .refine((s) => s.setup_amount > 0 || s.monthly_amount > 0, { message: "Enter a setup fee, a monthly fee, or both.", path: ["setup_amount"] });

/** Records a sale. When it's for a contact, the contact becomes a customer and moves to the first "won" stage. */
export async function createSale(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = saleSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const s = parsed.data;

  let leadSource: string | null = null;
  let contactUpdated = false;
  if (s.contact_id) {
    const { data: contact } = await supabase
      .from("contacts")
      .select("id, lead_source, contact_type, stage_id")
      .eq("business_id", business.id)
      .eq("id", s.contact_id)
      .maybeSingle();
    if (!contact) return failed("That contact no longer exists.");
    leadSource = contact.lead_source ?? null;

    const { data: won } = await supabase
      .from("pipeline_stages")
      .select("id")
      .eq("business_id", business.id)
      .eq("is_won", true)
      .order("position")
      .limit(1)
      .maybeSingle();
    const patch: Record<string, unknown> = {};
    if (contact.contact_type === "lead") patch.contact_type = "customer";
    if (won && contact.stage_id !== won.id) patch.stage_id = won.id;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from("contacts").update(patch).eq("business_id", business.id).eq("id", contact.id);
      contactUpdated = !error;
    }
  }

  const { data, error } = await supabase
    .from("sales")
    .insert({
      business_id: business.id,
      contact_id: s.contact_id ?? null,
      service: s.service,
      description: s.description ?? null,
      setup_amount: s.setup_amount,
      monthly_amount: s.monthly_amount,
      started_at: s.started_at,
      ended_at: s.ended_at ?? null,
      lead_source: leadSource,
      notes: s.notes ?? null,
    })
    .select("id")
    .single();
  if (error || !data) return failed("We couldn't save this sale.", error);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "sale.recorded",
    entityType: s.contact_id ? "contact" : "sale",
    entityId: s.contact_id ?? data.id,
    metadata: { name: SERVICE_LABEL[s.service], setup: s.setup_amount, monthly: s.monthly_amount },
  });
  refresh();
  return { ok: true, message: contactUpdated ? "Sale recorded; the contact is now a customer" : "Sale recorded", data: { id: data.id } };
}

/** Ends a subscription (they cancelled) or reopens it. */
export async function setSaleEnded(id: string, endedAt: string | null): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(id).success || (endedAt !== null && !isoDate.safeParse(endedAt).success)) return failed("Unknown sale or date.");
  const { data, error } = await supabase.from("sales").update({ ended_at: endedAt }).eq("business_id", business.id).eq("id", id).select("id, contact_id");
  if (error) return failed(error.code === "23514" ? "The end date is before the sale started." : "We couldn't change this sale.", error);
  if (!data?.length) return failed("That sale no longer exists.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: endedAt ? "sale.ended" : "sale.reopened",
    entityType: data[0].contact_id ? "contact" : "sale",
    entityId: data[0].contact_id ?? id,
  });
  refresh();
  return { ok: true, message: endedAt ? "Marked as cancelled" : "Reopened" };
}

export async function deleteSale(id: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(id).success) return failed("Unknown sale.");
  const { data, error } = await supabase.from("sales").delete().eq("business_id", business.id).eq("id", id).select("id, contact_id");
  if (error) return failed("We couldn't delete this sale.", error);
  if (!data?.length) return failed("That sale no longer exists.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "sale.deleted",
    entityType: data[0].contact_id ? "contact" : "sale",
    entityId: data[0].contact_id ?? id,
  });
  refresh();
  return { ok: true, message: "Sale deleted" };
}
