import "server-only";
import { z } from "zod";
import { isAdminRole, requireBusiness, type ActiveBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

/**
 * Every Server Action returns one of these. `ok: true` is only returned after
 * the database confirmed the write (PRD 5.3: never claim success early).
 */
export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; message?: string; fieldErrors?: Record<string, string> };

export const idle: ActionResult = { ok: false };

/** Resolve the signed-in owner, their business and an RLS-bound client. */
export async function actionContext() {
  const { user, business } = await requireBusiness();
  const supabase = await createClient();
  return { user, business, supabase };
}

/** A refusal for things only the owner and admins can do, or null when allowed. */
export function adminOnly(business: ActiveBusiness): ActionResult<never> | null {
  return isAdminRole(business.role) ? null : { ok: false, message: "Only the owner and admins can do that." };
}

export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

export function invalid(error: z.ZodError): ActionResult<never> {
  return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(error) };
}

export function failed(message: string, cause?: { message?: string } | null): ActionResult<never> {
  if (cause?.message) console.error(`[action] ${message}:`, cause.message);
  return { ok: false, message };
}

/** Read FormData into a plain object; empty strings become undefined. */
export function formObject(formData: FormData): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value !== "string") continue;
    const v = value.trim();
    out[key] = v === "" ? undefined : v;
  }
  return out;
}

// Reusable field schemas -----------------------------------------------------

export const optionalText = (max: number, label = "This field") =>
  z.string().max(max, `${label} must be ${max} characters or fewer.`).optional();

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date.")
  .refine((s) => !Number.isNaN(Date.parse(s)), "Use a valid date.");

export const uuid = z.uuid("Invalid reference.");

export const tagList = z
  .string()
  .optional()
  .transform((s) =>
    Array.from(
      new Set(
        (s ?? "")
          .split(",")
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean),
      ),
    ).slice(0, 20),
  )
  .refine((tags) => tags.every((t) => t.length <= 40), "Tags must be 40 characters or fewer.");

/** Strip characters that have meaning inside a PostgREST `or=(...)` filter. */
export function sanitizeSearch(q: string | undefined | null): string {
  return (q ?? "").replace(/[,()*%\\:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
