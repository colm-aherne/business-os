import "server-only";
import type { ActiveBusiness, BusinessRole } from "@/lib/auth/dal";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type TeamPerson = {
  userId: string;
  name: string | null;
  email: string;
  role: BusinessRole;
  joinedAt: string | null;
  /** Has signed in since being invited (admins only see this; null when unknown). */
  active: boolean | null;
};

/** The owner first, then admins and members by when they joined. */
export async function listTeam(business: ActiveBusiness): Promise<TeamPerson[]> {
  const supabase = await createClient();
  const [{ data: biz }, { data: members, error }] = await Promise.all([
    supabase.from("businesses").select("owner_id, created_at").eq("id", business.id).single(),
    supabase.from("business_members").select("user_id, role, created_at").eq("business_id", business.id).order("created_at"),
  ]);
  if (error) throw new Error(`Could not load the team: ${error.message}`);
  const ids = [biz?.owner_id, ...(members ?? []).map((m) => m.user_id)].filter(Boolean) as string[];
  const { data: profiles } = await supabase.from("profiles").select("id, display_name, email").in("id", ids);
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  // Whether each person has accepted their invite: only the owner and admins see it (it needs the service role).
  const seen = new Map<string, boolean>();
  if ((business.role === "owner" || business.role === "admin") && adminConfigured()) {
    const admin = createAdminClient();
    await Promise.all(
      (members ?? []).map(async (m) => {
        const { data } = await admin.auth.admin.getUserById(m.user_id as string);
        seen.set(m.user_id as string, Boolean(data.user?.last_sign_in_at));
      }),
    );
  }

  const person = (userId: string, role: BusinessRole, joinedAt: string | null): TeamPerson => ({
    userId,
    name: (byId.get(userId)?.display_name as string | null) ?? null,
    email: (byId.get(userId)?.email as string | null) ?? "",
    role,
    joinedAt,
    active: role === "owner" ? true : (seen.get(userId) ?? null),
  });
  return [
    ...(biz?.owner_id ? [person(biz.owner_id as string, "owner", biz.created_at as string)] : []),
    ...(members ?? []).map((m) => person(m.user_id as string, m.role as BusinessRole, m.created_at as string)),
  ];
}
