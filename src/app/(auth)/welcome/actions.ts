"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getActiveBusiness, requireUser } from "@/lib/auth/dal";
import { logActivity } from "@/lib/activity";
import { createClient } from "@/lib/supabase/server";

/* A new team member's first visit (after their setup link): their name and a password for next time. */

export type WelcomeState = { status: "idle" | "error"; message?: string; fieldErrors?: Record<string, string> };

const schema = z
  .object({
    name: z.string().trim().min(1, "Enter your name.").max(80, "That's too long."),
    password: z.string().min(12, "Use at least 12 characters.").max(200, "That's too long."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The two passwords don't match." });

export async function finishSetup(_prev: WelcomeState, formData: FormData): Promise<WelcomeState> {
  const user = await requireUser();
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { status: "error", fieldErrors };
  }
  const supabase = await createClient();
  // The person's own session sets their own password; nobody else ever sees it.
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password, data: { display_name: parsed.data.name } });
  if (error) return { status: "error", message: "Supabase didn't accept that password. Try another." };
  await supabase.from("profiles").update({ display_name: parsed.data.name }).eq("id", user.id);
  const business = await getActiveBusiness();
  if (business) await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "team.member_joined" });
  redirect("/");
}
