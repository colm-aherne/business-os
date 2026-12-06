"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getSiteUrl } from "@/lib/env";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { isSignupAllowed } from "@/lib/server-env";
import { createClient } from "@/lib/supabase/server";

export type AuthFormState = {
  status: "idle" | "error" | "check-email";
  message?: string;
  fieldErrors?: Partial<Record<"email" | "password" | "displayName", string>>;
  /** Echoed back so the form keeps what was typed (passwords are never echoed). */
  values?: { email?: string; displayName?: string };
};

function echo(formData: FormData): AuthFormState["values"] {
  return {
    email: String(formData.get("email") ?? ""),
    displayName: String(formData.get("displayName") ?? ""),
  };
}

const credentialsSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  password: z.string().min(1, "Enter your password."),
});

const signUpSchema = z.object({
  displayName: z.string().trim().max(80, "Keep it under 80 characters.").optional(),
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  password: z.string().min(10, "Use at least 10 characters."),
});

function fieldErrors(error: z.ZodError): AuthFormState["fieldErrors"] {
  const out: AuthFormState["fieldErrors"] = {};
  for (const issue of error.issues) {
    const key = issue.path[0] as keyof NonNullable<AuthFormState["fieldErrors"]>;
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function signIn(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const parsed = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values: echo(formData) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for unknown email and wrong password.
    return { status: "error", message: "That email and password don't match an account.", values: echo(formData) };
  }

  redirect(safeRedirectPath(formData.get("next")));
}

export async function signUp(_prev: AuthFormState, formData: FormData): Promise<AuthFormState> {
  if (!isSignupAllowed()) {
    return { status: "error", message: "Sign-up is turned off for this Ringly Manager." };
  }

  const parsed = signUpSchema.safeParse({
    displayName: formData.get("displayName") || undefined,
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { status: "error", fieldErrors: fieldErrors(parsed.error), values: echo(formData) };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { display_name: parsed.data.displayName ?? "" },
      emailRedirectTo: `${getSiteUrl()}/auth/callback?next=/onboarding`,
    },
  });
  if (error) return { status: "error", message: error.message, values: echo(formData) };

  // With email confirmation on (Supabase default) there is no session yet.
  if (!data.session) {
    return {
      status: "check-email",
      message: `We sent a confirmation link to ${parsed.data.email}. Open it to finish setting up.`,
    };
  }

  redirect("/onboarding");
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
