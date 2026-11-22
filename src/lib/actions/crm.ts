"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { CONTACT_TYPES, INTERACTION_TYPES, PRIORITIES, contactName } from "@/lib/domain";
import {
  actionContext,
  failed,
  formObject,
  invalid,
  isoDate,
  optionalText,
  tagList,
  uuid,
  type ActionResult,
} from "./shared";

/**
 * Follow-ups are chosen as dates. They are stored at 12:00 UTC so the calendar
 * day is the same in every time zone from UTC-11 to UTC+11.
 */
function followUpTimestamp(date: string | undefined | null): string | null {
  return date ? `${date}T12:00:00Z` : null;
}

const contactSchema = z
  .object({
    first_name: optionalText(80, "First name"),
    last_name: optionalText(80, "Last name"),
    company: optionalText(120, "Company"),
    email: z.email("Enter a valid email address.").max(200).optional(),
    phone: optionalText(40, "Phone"),
    website: z
      .string()
      .max(200)
      .optional()
      .transform((v) => (v && !/^https?:\/\//i.test(v) ? `https://${v}` : v))
      .pipe(z.url("Enter a valid website address.").optional()),
    address: optionalText(300, "Address"),
    contact_type: z.enum(CONTACT_TYPES).default("lead"),
    lead_source: optionalText(80, "Lead source"),
    stage_id: uuid.optional(),
    priority: z.enum(PRIORITIES).default("medium"),
    tags: tagList,
    notes: optionalText(10000, "Notes"),
    next_follow_up: isoDate.optional(),
  })
  .refine((c) => c.first_name || c.last_name || c.company || c.email, {
    message: "Give at least a name, company or email.",
    path: ["first_name"],
  });

function toRow(data: z.infer<typeof contactSchema>) {
  return {
    first_name: data.first_name ?? null,
    last_name: data.last_name ?? null,
    company: data.company ?? null,
    email: data.email?.toLowerCase() ?? null,
    phone: data.phone ?? null,
    website: data.website ?? null,
    address: data.address ?? null,
    contact_type: data.contact_type,
    lead_source: data.lead_source ?? null,
    stage_id: data.stage_id ?? null,
    priority: data.priority,
    tags: data.tags,
    notes: data.notes ?? null,
    next_follow_up_at: followUpTimestamp(data.next_follow_up),
  };
}

function duplicateEmail(error: { code?: string; message?: string } | null) {
  return error?.code === "23505" && error.message?.includes("contacts_business_email_key");
}

export async function createContact(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const parsed = contactSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("contacts")
    .insert({ business_id: business.id, ...toRow(parsed.data) })
    .select("id")
    .single();
  if (duplicateEmail(error)) return { ok: false, fieldErrors: { email: "A contact with this email already exists." } };
  if (error || !data) return failed("We couldn't save this contact. Nothing was changed.", error);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "contact.created",
    entityType: "contact",
    entityId: data.id,
    metadata: { name: contactName(toRow(parsed.data)) },
  });
  refresh();
  return { ok: true, message: "Contact added", data: { id: data.id } };
}

export async function updateContact(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown contact.");
  const parsed = contactSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("contacts")
    .update(toRow(parsed.data))
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (duplicateEmail(error)) return { ok: false, fieldErrors: { email: "A contact with this email already exists." } };
  if (error) return failed("We couldn't save your changes. Nothing was changed.", error);
  if (!data?.length) return failed("That contact no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "contact.updated",
    entityType: "contact",
    entityId: id,
  });
  refresh();
  return { ok: true, message: "Contact updated" };
}

export async function setContactStage(id: string, stageId: string | null): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success || (stageId !== null && !uuid.safeParse(stageId).success)) {
    return failed("Unknown contact or stage.");
  }
  const { data, error } = await supabase
    .from("contacts")
    .update({ stage_id: stageId })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't move this contact.", error);
  if (!data?.length) return failed("That contact no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "contact.stage_changed",
    entityType: "contact",
    entityId: id,
    metadata: { stage_id: stageId },
  });
  refresh();
  return { ok: true };
}

export async function setContactArchived(id: string, archived: boolean): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown contact.");
  const { data, error } = await supabase
    .from("contacts")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't update this contact.", error);
  if (!data?.length) return failed("That contact no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: archived ? "contact.archived" : "contact.restored",
    entityType: "contact",
    entityId: id,
  });
  refresh();
  return { ok: true, message: archived ? "Contact archived" : "Contact restored" };
}

export async function deleteContact(id: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown contact.");
  const { data, error } = await supabase
    .from("contacts")
    .delete()
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id, first_name, last_name, company, email");
  if (error) return failed("We couldn't delete this contact.", error);
  if (!data?.length) return failed("That contact no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "contact.deleted",
    entityType: "contact",
    entityId: id,
    metadata: { name: contactName(data[0]) },
  });
  redirect("/crm");
}

export async function setFollowUp(id: string, date: string | null): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown contact.");
  if (date !== null && !isoDate.safeParse(date).success) return failed("Use a valid date.");
  const { data, error } = await supabase
    .from("contacts")
    .update({ next_follow_up_at: followUpTimestamp(date) })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't set the follow-up.", error);
  if (!data?.length) return failed("That contact no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: date ? "contact.follow_up_set" : "contact.follow_up_cleared",
    entityType: "contact",
    entityId: id,
    metadata: date ? { date } : {},
  });
  refresh();
  return { ok: true, message: date ? "Follow-up scheduled" : "Follow-up cleared" };
}

// Interactions -----------------------------------------------------------------

const interactionSchema = z.object({
  type: z.enum(INTERACTION_TYPES),
  description: z.string().min(1, "Describe what happened.").max(5000),
  occurred_on: isoDate,
  next_follow_up: isoDate.optional(),
});

export async function logInteraction(
  contactId: string,
  _prev: ActionResult<unknown>,
  formData: FormData,
): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(contactId).success) return failed("Unknown contact.");
  const parsed = interactionSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  // Today's interactions get the current time so they sort correctly; past dates get midday.
  const today = new Date().toISOString().slice(0, 10);
  const occurredAt = parsed.data.occurred_on === today ? new Date().toISOString() : `${parsed.data.occurred_on}T12:00:00Z`;

  const { data, error } = await supabase
    .from("interactions")
    .insert({
      business_id: business.id,
      contact_id: contactId,
      type: parsed.data.type,
      description: parsed.data.description,
      occurred_at: occurredAt,
      actor_type: "user",
    })
    .select("id")
    .single();
  if (error || !data) return failed("We couldn't log this interaction.", error);

  if (parsed.data.next_follow_up) {
    const { error: fuError } = await supabase
      .from("contacts")
      .update({ next_follow_up_at: followUpTimestamp(parsed.data.next_follow_up) })
      .eq("business_id", business.id)
      .eq("id", contactId);
    if (fuError) {
      refresh();
      return { ok: false, message: "The interaction was saved, but the follow-up date wasn't. Try setting it again." };
    }
  }

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "interaction.logged",
    entityType: "contact",
    entityId: contactId,
    metadata: { type: parsed.data.type },
  });
  refresh();
  return { ok: true, message: "Interaction logged" };
}

export async function deleteInteraction(id: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown interaction.");
  const { data, error } = await supabase
    .from("interactions")
    .delete()
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't delete this interaction.", error);
  if (!data?.length) return failed("That interaction no longer exists.");
  refresh();
  return { ok: true, message: "Interaction deleted" };
}

// Pipeline stages ------------------------------------------------------------

const stageName = z.string().trim().min(1, "Name the stage.").max(60, "Keep it under 60 characters.");

export async function createStage(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const parsed = stageName.safeParse(formData.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };

  const { data: last } = await supabase
    .from("pipeline_stages")
    .select("position")
    .eq("business_id", business.id)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase
    .from("pipeline_stages")
    .insert({ business_id: business.id, name: parsed.data, position: (last?.position ?? 0) + 10 });
  if (error?.code === "23505") return { ok: false, fieldErrors: { name: "A stage with this name already exists." } };
  if (error) return failed("We couldn't add the stage.", error);
  refresh();
  return { ok: true, message: "Stage added" };
}

export async function renameStage(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const parsed = stageName.safeParse(formData.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };
  const { data, error } = await supabase
    .from("pipeline_stages")
    .update({ name: parsed.data })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error?.code === "23505") return { ok: false, fieldErrors: { name: "A stage with this name already exists." } };
  if (error) return failed("We couldn't rename the stage.", error);
  if (!data?.length) return failed("That stage no longer exists.");
  refresh();
  return { ok: true, message: "Stage renamed" };
}

/** Swap a stage with its neighbour. Positions are unique, so swap via a temporary value. */
export async function moveStage(id: string, direction: "up" | "down"): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const { data: stages, error } = await supabase
    .from("pipeline_stages")
    .select("id, position")
    .eq("business_id", business.id)
    .order("position");
  if (error || !stages) return failed("We couldn't reorder the stages.", error);

  const i = stages.findIndex((s) => s.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= stages.length) return { ok: true };

  const a = stages[i];
  const b = stages[j];
  // Three single-row updates; the temporary negative position avoids a clash.
  const steps = [
    supabase.from("pipeline_stages").update({ position: -1 }).eq("id", a.id).eq("business_id", business.id),
    supabase.from("pipeline_stages").update({ position: a.position }).eq("id", b.id).eq("business_id", business.id),
    supabase.from("pipeline_stages").update({ position: b.position }).eq("id", a.id).eq("business_id", business.id),
  ];
  for (const step of steps) {
    const { error: stepError } = await step;
    if (stepError) {
      refresh();
      return failed("We couldn't finish reordering. Reload to see the current order.", stepError);
    }
  }
  refresh();
  return { ok: true };
}

export async function deleteStage(id: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const { data, error } = await supabase
    .from("pipeline_stages")
    .delete()
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't delete the stage.", error);
  if (!data?.length) return failed("That stage no longer exists.");
  refresh();
  return { ok: true, message: "Stage deleted. Its contacts now have no stage." };
}
