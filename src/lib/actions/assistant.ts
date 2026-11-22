"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionContext, failed, uuid, type ActionResult } from "./shared";

const title = z.string().trim().min(1, "Give it a name.").max(80, "Keep it under 80 characters.");

export async function renameConversation(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown conversation.");
  const parsed = title.safeParse(formData.get("title"));
  if (!parsed.success) return { ok: false, fieldErrors: { title: parsed.error.issues[0].message } };
  const { data, error } = await supabase
    .from("conversations")
    .update({ title: parsed.data })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't rename the conversation.", error);
  if (!data?.length) return failed("That conversation no longer exists.");
  refresh();
  return { ok: true, message: "Renamed" };
}

/** Deletes the conversation and its messages (they cascade). Kept AI actions keep their audit row. */
export async function deleteConversation(id: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown conversation.");
  const { data, error } = await supabase.from("conversations").delete().eq("business_id", business.id).eq("id", id).select("id");
  if (error) return failed("We couldn't delete the conversation.", error);
  if (!data?.length) return failed("That conversation no longer exists.");
  redirect("/assistant");
}

/** Writes a fresh daily briefing from current records and stores it on the business (settings.briefing). */
export async function refreshBriefing(): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const { generateBriefing } = await import("@/lib/ai/briefing");
  let briefing;
  try {
    briefing = await generateBriefing({ supabase, businessId: business.id, timezone: business.timezone, businessName: business.name });
  } catch (e) {
    return failed(e instanceof Error ? e.message : "The briefing couldn't be written.", e as Error);
  }
  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) return failed("The briefing was written but couldn't be saved.", error);
  const settings = { ...((data?.settings as Record<string, unknown>) ?? {}), briefing };
  const { error: saveError } = await supabase.from("businesses").update({ settings }).eq("id", business.id);
  if (saveError) return failed("The briefing was written but couldn't be saved.", saveError);
  const { logActivity } = await import("@/lib/activity");
  await logActivity(supabase, { businessId: business.id, actorType: "ai", actorId: user.id, action: "ai.briefing", metadata: { provider: briefing.provider } });
  refresh();
  return { ok: true, message: "Briefing updated" };
}
