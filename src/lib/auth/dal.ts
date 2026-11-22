import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Data Access Layer: the only place pages and actions obtain the current user
 * and business. Each call verifies the session server-side; nothing here trusts
 * values sent from the browser.
 */

export type CurrentUser = {
  id: string;
  email: string;
  displayName: string | null;
};

export type ActiveBusiness = {
  id: string;
  name: string;
  industry: string | null;
  timezone: string;
};

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // The session is per request; say so before Supabase checks the token's expiry (which reads the clock), or
  // Cache Components treats the clock read as part of a prerender.
  await connection();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  if (error || !sub) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, email")
    .eq("id", sub)
    .maybeSingle();

  return {
    id: sub,
    email: profile?.email ?? (data.claims.email as string | undefined) ?? "",
    displayName: profile?.display_name ?? null,
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** The signed-in owner's business, or null if onboarding has not happened yet. */
export const getActiveBusiness = cache(async (): Promise<ActiveBusiness | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("businesses")
    .select("id, name, industry, timezone")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`Could not load business: ${error.message}`);
  return data;
});

/** For pages inside the app: signed in and onboarded, or redirected. */
export async function requireBusiness(): Promise<{ user: CurrentUser; business: ActiveBusiness }> {
  const user = await requireUser();
  const business = await getActiveBusiness();
  if (!business) redirect("/onboarding");
  return { user, business };
}
