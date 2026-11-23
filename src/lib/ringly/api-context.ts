import "server-only";
import { NextResponse } from "next/server";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { businessDeps } from "./accounts";

export const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "cache-control": "no-store" } });

/**
 * Signed-in owner, their business, an RLS-bound client and the Google deps for it,
 * or a ready 401 response. API routes answer JSON rather than redirecting.
 */
export async function outreachContext() {
  const user = await getCurrentUser();
  if (!user) return { error: json({ error: "Sign in first." }, 401) } as const;
  const business = await getActiveBusiness();
  if (!business) return { error: json({ error: "Set up your business first." }, 403) } as const;
  // Outreach and Socials act through the business's Google accounts: owner and admins only.
  if (!isAdminRole(business.role)) return { error: json({ error: "Only the owner and admins can use Outreach and Socials." }, 403) } as const;
  const supabase = await createClient();
  return { user, business, supabase, deps: businessDeps(supabase, business.id) } as const;
}
