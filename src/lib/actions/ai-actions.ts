"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { approveAndExecute, listActions, reject, type DecisionResult } from "@/lib/ai/actions";
import type { ActionView } from "@/lib/ai/events";
import { actionContext } from "./shared";

/* The owner's decisions on AI proposals. Every call re-checks the session; the engine and the database trigger
 * enforce the lifecycle, so these can't approve something that isn't pending. */

const id = z.string().uuid();

async function ctx() {
  const { user, business, supabase } = await actionContext();
  return { user, tc: { supabase, businessId: business.id, timezone: business.timezone, businessName: business.name } };
}

export async function approveAiAction(actionId: string): Promise<DecisionResult> {
  if (!id.safeParse(actionId).success) return { ok: false, message: "Unknown action." };
  const { user, tc } = await ctx();
  const r = await approveAndExecute(tc, user.id, actionId);
  refresh();
  return r;
}

export async function rejectAiAction(actionId: string): Promise<DecisionResult> {
  if (!id.safeParse(actionId).success) return { ok: false, message: "Unknown action." };
  const { user, tc } = await ctx();
  const r = await reject(tc, user.id, actionId);
  refresh();
  return r;
}

/** Approves several proposals in order (the UI asks for confirmation first). Each one succeeds or fails on its own. */
export async function approveAiActions(actionIds: string[]): Promise<{ results: (DecisionResult & { id: string })[] }> {
  const ids = z.array(id).max(50).safeParse(actionIds);
  if (!ids.success) return { results: [] };
  const { user, tc } = await ctx();
  const results: (DecisionResult & { id: string })[] = [];
  for (const a of ids.data) results.push({ id: a, ...(await approveAndExecute(tc, user.id, a)) });
  refresh();
  return { results };
}

/** For the notification centre. */
export async function pendingApprovals(): Promise<ActionView[]> {
  const { tc } = await ctx();
  return listActions(tc.supabase, tc.businessId, { status: "pending", limit: 20 });
}
