"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { LAYOUT_VERSION, WIDGET_IDS, resolveLayout, type DashboardLayout } from "@/lib/dashboard-widgets";
import { actionContext, adminOnly, failed, formObject, invalid, optionalText, type ActionResult } from "./shared";

const timezones = new Set(Intl.supportedValuesOf("timeZone").concat("UTC"));

const businessSchema = z.object({
  name: z.string().min(1, "Give your business a name.").max(120, "Keep it under 120 characters."),
  industry: optionalText(80, "Industry"),
  description: optionalText(1000, "Description"),
  timezone: z.string().refine((tz) => timezones.has(tz), "Choose a valid time zone."),
  display_name: optionalText(80, "Your name"),
});

export async function updateBusiness(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = businessSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { error } = await supabase
    .from("businesses")
    .update({
      name: parsed.data.name,
      industry: parsed.data.industry ?? null,
      description: parsed.data.description ?? null,
      timezone: parsed.data.timezone,
    })
    .eq("id", business.id);
  if (error) return failed("We couldn't save the business details. Nothing was changed.", error);

  const { error: profileError } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.display_name ?? null })
    .eq("id", user.id);
  if (profileError) {
    refresh();
    return { ok: false, message: "Business details saved, but your name wasn't. Try again." };
  }

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "settings.business_updated",
    entityType: "business",
    entityId: business.id,
  });
  refresh();
  return { ok: true, message: "Settings saved" };
}

const layoutSchema = z.object({
  order: z.array(z.enum(WIDGET_IDS as [string, ...string[]])).max(20),
  hidden: z.array(z.enum(WIDGET_IDS as [string, ...string[]])).max(20),
});

export async function saveDashboardLayout(layout: DashboardLayout): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = layoutSchema.safeParse(layout);
  if (!parsed.success) return failed("That layout isn't valid.");

  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) return failed("We couldn't save the layout.", error);

  const settings = { ...((data?.settings as Record<string, unknown>) ?? {}), dashboard: resolveLayout({ dashboard: { ...parsed.data, v: LAYOUT_VERSION } }) };
  const { error: saveError } = await supabase.from("businesses").update({ settings }).eq("id", business.id);
  if (saveError) return failed("We couldn't save the layout.", saveError);
  refresh();
  return { ok: true };
}
