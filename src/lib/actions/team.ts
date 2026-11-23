"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { inviteBaseUrl } from "@/lib/env";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { actionContext, adminOnly, failed, formObject, invalid, type ActionResult } from "./shared";

/*
 * Team members (supabase/migrations/…_phase6_team.sql). Owner and admins invite people, change their role and remove
 * them. An invite creates the person's account (already confirmed, no password yet) and a personal setup link the
 * owner sends however they like: Supabase's built-in email only reaches the Supabase organisation's own members, so
 * nothing is emailed from here. The link signs the person in once and takes them to /welcome to choose a password.
 *
 * The service-role client is used only for the account itself (creating it, the setup link, deleting an unused one).
 * Who belongs to the business is written with the signed-in admin's own client, so the database rules decide.
 */

export type TeamRole = "admin" | "member";
export type SetupLink = { email: string; link: string };

const inviteSchema = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  name: z.string().trim().max(80, "That's too long.").optional(),
  role: z.enum(["admin", "member"], "Choose a role."),
});

async function setupLink(email: string): Promise<string> {
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "magiclink", email });
  if (error || !data.properties?.hashed_token) throw error ?? new Error("No setup link was returned.");
  return `${inviteBaseUrl()}/auth/accept?token_hash=${encodeURIComponent(data.properties.hashed_token)}`;
}

/** Finds an account by email (one page of users is plenty for a small team). */
async function findAccount(email: string) {
  const { data, error } = await createAdminClient().auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (error) throw error;
  return data.users.find((u) => u.email?.toLowerCase() === email) ?? null;
}

export async function inviteMember(_prev: ActionResult<SetupLink>, formData: FormData): Promise<ActionResult<SetupLink>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!adminConfigured()) return { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY first." };
  const parsed = inviteSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const { email, role } = parsed.data;
  const name = parsed.data.name || null;

  try {
    let account = await findAccount(email);
    if (account?.id === user.id) return { ok: false, message: "That's you.", fieldErrors: { email: "That's you." } };
    let created = false;
    if (!account) {
      const { data, error } = await createAdminClient().auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: name ? { display_name: name } : {},
      });
      if (error || !data.user) return failed("Supabase didn't create the account. Nothing was changed.", error);
      account = data.user;
      created = true;
    }

    const { error: memberError } = await supabase
      .from("business_members")
      .insert({ business_id: business.id, user_id: account.id, role, invited_by: user.id });
    if (memberError) {
      if (created) await createAdminClient().auth.admin.deleteUser(account.id).catch(() => {});
      if (memberError.code === "23505") return { ok: false, message: `${email} is already in the team.`, fieldErrors: { email: "Already in the team." } };
      if (/owner/i.test(memberError.message)) return { ok: false, message: "That's the owner of the business.", fieldErrors: { email: "That's the owner." } };
      return failed("Couldn't add them to the team. Nothing was changed.", memberError);
    }
    if (name) await createAdminClient().from("profiles").update({ display_name: name }).eq("id", account.id);

    const link = await setupLink(email);
    await logActivity(supabase, {
      businessId: business.id,
      actorType: "user",
      actorId: user.id,
      action: "team.member_invited",
      entityType: "profile",
      entityId: account.id,
      metadata: { email, role },
    });
    refresh();
    return { ok: true, message: `${email} is in the team. Send them their setup link.`, data: { email, link } };
  } catch (e) {
    return failed("Couldn't invite them. Nothing was changed.", e as Error);
  }
}

/** A fresh setup link, for someone whose last one expired or who forgot their password. */
export async function newSetupLink(userId: string): Promise<ActionResult<SetupLink>> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!adminConfigured()) return { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY first." };
  const id = z.uuid().safeParse(userId);
  if (!id.success) return { ok: false, message: "That person isn't recognised." };
  // Only for people in this team: the admin's own client can only see their team's rows.
  const { data: member } = await supabase.from("business_members").select("user_id").eq("business_id", business.id).eq("user_id", id.data).maybeSingle();
  if (!member) return { ok: false, message: "They're not in the team any more. Refresh the page." };
  try {
    const { data } = await createAdminClient().auth.admin.getUserById(id.data);
    const email = data.user?.email;
    if (!email) return { ok: false, message: "Their account has no email address." };
    return { ok: true, message: "New setup link ready.", data: { email, link: await setupLink(email) } };
  } catch (e) {
    return failed("Couldn't make a new link.", e as Error);
  }
}

export async function changeRole(userId: string, role: TeamRole): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = z.object({ id: z.uuid(), role: z.enum(["admin", "member"]) }).safeParse({ id: userId, role });
  if (!parsed.success) return { ok: false, message: "That isn't a role." };
  const { data, error } = await supabase
    .from("business_members")
    .update({ role: parsed.data.role })
    .eq("business_id", business.id)
    .eq("user_id", parsed.data.id)
    .select("user_id");
  if (error) return failed("Couldn't change their role.", error);
  if (!data?.length) return { ok: false, message: "They're not in the team any more. Refresh the page." };
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "team.role_changed", entityType: "profile", entityId: parsed.data.id, metadata: { role: parsed.data.role } });
  refresh();
  return { ok: true, message: parsed.data.role === "admin" ? "They're an admin now." : "They're a member now." };
}

export async function removeMember(userId: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const id = z.uuid().safeParse(userId);
  if (!id.success) return { ok: false, message: "That person isn't recognised." };
  if (id.data === user.id) return { ok: false, message: "You can't remove yourself. Ask the owner or another admin." };
  const { data, error } = await supabase.from("business_members").delete().eq("business_id", business.id).eq("user_id", id.data).select("user_id");
  if (error) return failed("Couldn't remove them.", error);
  if (!data?.length) return { ok: false, message: "They're not in the team any more. Refresh the page." };

  // Their account only existed for this team: delete it too, so they can't sign in at all. (An account that owns a
  // business or belongs to another team is kept.)
  if (adminConfigured()) {
    const admin = createAdminClient();
    const [{ count: owns }, { count: other }] = await Promise.all([
      admin.from("businesses").select("id", { count: "exact", head: true }).eq("owner_id", id.data),
      admin.from("business_members").select("user_id", { count: "exact", head: true }).eq("user_id", id.data),
    ]);
    if (!owns && !other) await admin.auth.admin.deleteUser(id.data).catch((e) => console.error("[team] delete account:", e.message));
  }
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "team.member_removed", entityType: "profile", entityId: id.data });
  refresh();
  return { ok: true, message: "Removed. They can't sign in any more." };
}
