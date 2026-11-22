"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { getActiveBusiness, requireUser } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export type OnboardingState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<"name" | "industry" | "timezone", string>>;
  values?: { name?: string; industry?: string };
};

const timezones = new Set(Intl.supportedValuesOf("timeZone").concat("UTC"));

const schema = z.object({
  name: z.string().trim().min(1, "Give your business a name.").max(120, "Keep it under 120 characters."),
  industry: z.string().trim().max(80, "Keep it under 80 characters.").optional(),
  timezone: z.string().refine((tz) => timezones.has(tz), "Choose a valid time zone."),
});

function echo(formData: FormData): OnboardingState["values"] {
  return { name: String(formData.get("name") ?? ""), industry: String(formData.get("industry") ?? "") };
}

export async function createBusiness(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const user = await requireUser();
  if (await getActiveBusiness()) redirect("/");

  const parsed = schema.safeParse({
    name: formData.get("name"),
    industry: formData.get("industry") || undefined,
    timezone: formData.get("timezone") || "UTC",
  });
  if (!parsed.success) {
    const fieldErrors: OnboardingState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof NonNullable<OnboardingState["fieldErrors"]>;
      fieldErrors[key] ??= issue.message;
    }
    return { status: "error", fieldErrors, values: echo(formData) };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("businesses")
    .insert({
      owner_id: user.id,
      name: parsed.data.name,
      industry: parsed.data.industry ?? null,
      timezone: parsed.data.timezone,
    })
    .select("id")
    .single();

  if (error || !data) {
    return { status: "error", message: "We couldn't create your workspace. Please try again.", values: echo(formData) };
  }

  await logActivity(supabase, {
    businessId: data.id,
    actorType: "user",
    actorId: user.id,
    action: "business.created",
    entityType: "business",
    entityId: data.id,
  });

  redirect("/");
}
