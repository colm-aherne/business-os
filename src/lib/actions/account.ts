"use server";

import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { actionContext, failed, formObject, invalid, type ActionResult } from "./shared";

/*
 * Sign-in for other devices. On this computer Business OS signs the owner in automatically (owner mode); anywhere
 * else (the hosted copy) needs an email and password. The owner sets them here while signed in. The password is typed
 * by the owner and sent straight to Supabase; Business OS never stores or shows it.
 */

const schema = z
  .object({
    email: z.email("Enter a valid email address.").trim().toLowerCase(),
    password: z.string().min(12, "Use at least 12 characters.").max(200, "That's too long."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The two passwords don't match." });

export async function setSignIn(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!adminConfigured()) return { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY first." };
  const parsed = schema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  // Through the admin API so no confirmation email is needed (the owner is already signed in here).
  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, {
    email: parsed.data.email,
    password: parsed.data.password,
    email_confirm: true,
  });
  if (error) {
    return failed(/already/i.test(error.message) ? "Another account already uses that email." : "Supabase didn't accept that. Nothing was changed.", error);
  }
  await supabase.from("profiles").update({ email: parsed.data.email }).eq("id", user.id);
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "account.signin_updated" });
  return { ok: true, message: `Saved. Sign in on other devices with ${parsed.data.email} and your new password.` };
}
