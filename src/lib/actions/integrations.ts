"use server";

import { refresh } from "next/cache";
import { logActivity } from "@/lib/activity";
import { removeGmail } from "@/lib/integrations/gmail-account";
import { adminConfigured } from "@/lib/supabase/admin";
import { actionContext, adminOnly } from "./shared";

/** Disconnects Gmail: revokes the key at Google and deletes Business OS's copy (PRD 8). */
export async function disconnectGmail(): Promise<{ ok: boolean; message: string }> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return { ok: false, message: denied.message! };
  if (!adminConfigured()) return { ok: false, message: "Add SUPABASE_SERVICE_ROLE_KEY first." };
  try {
    await removeGmail(supabase, business.id);
  } catch {
    return { ok: false, message: "Couldn't disconnect Gmail. Try again." };
  }
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "gmail.disconnected" });
  refresh();
  return { ok: true, message: "Gmail is disconnected and its key has been revoked." };
}
