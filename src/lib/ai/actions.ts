import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import type { ActionStatus, ActionView } from "./events";
import type { ToolContext } from "./tools";
import { writeToolByName, type PreviewRow } from "./write-tools";

/*
 * The AI action engine (PRD 5.3, 7 "AI Request Lifecycle"; Phase 4).
 *
 *   propose   the model's write-tool call → validated, checked against real records, stored as pending_approval
 *   approve   the owner's decision → approved → claimed (executing, by exactly one runner) → succeeded | failed
 *   reject    pending_approval → rejected
 *   expire    pending_approval older than its expiry → expired
 *
 * The database trigger (migration 20261123) enforces the same transitions and makes the approved content immutable,
 * so nothing here can be bypassed by calling the API directly. Success is reported only after the write returned.
 */

const EXPIRY_DAYS = 7;

type Row = {
  id: string;
  tool_name: string;
  permission_level: "read" | "prepare" | "execute";
  description: string;
  input_data: { args?: Record<string, unknown>; preview?: PreviewRow[]; title?: string };
  status: ActionStatus;
  created_at: string;
  expires_at: string | null;
  executed_at: string | null;
  conversation_id: string | null;
  message_id: string | null;
  result: ActionView["result"] | null;
  error: string | null;
};

const COLS = "id, tool_name, permission_level, description, input_data, status, created_at, expires_at, executed_at, conversation_id, message_id, result, error";

export function toView(r: Row): ActionView {
  return {
    id: r.id,
    tool: r.tool_name,
    permission: r.permission_level,
    title: r.input_data?.title ?? r.description,
    preview: r.input_data?.preview ?? [],
    status: r.status,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    executedAt: r.executed_at,
    conversationId: r.conversation_id,
    messageId: r.message_id,
    result: r.result ?? undefined,
    error: r.error,
  };
}

const stableJson = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

export type ProposeResult = { view?: ActionView; forModel: Record<string, unknown> };

/** Called when the model uses a write tool. Never changes business records. */
export async function propose(
  ctx: ToolContext,
  opts: { tool: string; rawArgs: unknown; conversationId: string | null; turnKey: string },
): Promise<ProposeResult> {
  const tool = writeToolByName.get(opts.tool);
  if (!tool) return { forModel: { error: `Unknown tool ${opts.tool}.` } };
  const parsed = z.object(tool.shape).safeParse(opts.rawArgs ?? {});
  if (!parsed.success) {
    return { forModel: { error: "Invalid arguments", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) } };
  }
  let prepared;
  try {
    prepared = await tool.prepare(ctx, parsed.data as Record<string, unknown>);
  } catch {
    return { forModel: { error: "Couldn't check that against the records. Nothing was proposed." } };
  }
  if (!prepared.ok) return { forModel: { error: prepared.error, note: "Nothing was proposed." } };

  const key = `${opts.turnKey}:${tool.name}:${createHash("sha256").update(stableJson(prepared.args)).digest("hex").slice(0, 32)}`;
  const base = {
    business_id: ctx.businessId,
    conversation_id: opts.conversationId,
    tool_name: tool.name,
    permission_level: tool.permission,
    description: prepared.title,
    input_data: { args: prepared.args, preview: prepared.preview, title: prepared.title },
    idempotency_key: key,
  };

  let row: Row | null = null;
  if (tool.permission === "prepare") {
    const draft = await tool.draft!(ctx, prepared.args);
    const { data, error } = await ctx.supabase
      .from("ai_actions")
      .insert({ ...base, status: "succeeded", approval_required: false, executed_at: new Date().toISOString(), result: { draft, summary: "Draft ready" } })
      .select(COLS)
      .single();
    if (error && error.code !== "23505") return { forModel: { error: "The draft couldn't be saved." } };
    row = (data as Row) ?? null;
  } else {
    const { data, error } = await ctx.supabase
      .from("ai_actions")
      .insert({ ...base, status: "pending_approval", approval_required: true, expires_at: new Date(Date.now() + EXPIRY_DAYS * 864e5).toISOString() })
      .select(COLS)
      .single();
    if (error && error.code !== "23505") return { forModel: { error: "The proposal couldn't be saved." } };
    row = (data as Row) ?? null;
  }
  if (!row) {
    // The same call twice in one turn: reuse the first proposal.
    const { data } = await ctx.supabase.from("ai_actions").select(COLS).eq("business_id", ctx.businessId).eq("idempotency_key", key).maybeSingle();
    row = (data as Row) ?? null;
    if (!row) return { forModel: { error: "The proposal couldn't be saved." } };
  }

  const view = toView(row);
  return {
    view,
    forModel:
      tool.permission === "prepare"
        ? { action_id: view.id, status: "draft_ready", note: "The draft is shown to the owner with Copy and Open-in-email buttons. It has NOT been sent. Don't say it was sent." }
        : {
            action_id: view.id,
            status: "pending_approval",
            note: "Proposed only. The owner sees an approval card and decides. It has NOT been done yet: say what you proposed and that it's waiting for their approval.",
          },
  };
}

export type DecisionResult = { ok: boolean; message: string; view?: ActionView };

async function load(supabase: SupabaseClient, businessId: string, id: string): Promise<Row | null> {
  if (!z.string().uuid().safeParse(id).success) return null;
  const { data } = await supabase.from("ai_actions").select(COLS).eq("business_id", businessId).eq("id", id).maybeSingle();
  return (data as Row) ?? null;
}

/** The owner approves: claim, run, record. Safe to call twice; only one call runs the change. */
export async function approveAndExecute(ctx: ToolContext, actorId: string, id: string): Promise<DecisionResult> {
  const { supabase, businessId } = ctx;
  const row = await load(supabase, businessId, id);
  if (!row) return { ok: false, message: "That action no longer exists." };
  if (row.permission_level !== "execute") return { ok: false, message: "This doesn't need approval.", view: toView(row) };

  if (row.status === "pending_approval") {
    if (row.expires_at && Date.parse(row.expires_at) < Date.now()) {
      await supabase.from("ai_actions").update({ status: "expired" }).eq("id", id).eq("status", "pending_approval");
      return { ok: false, message: "This proposal expired. Ask the assistant again if it's still needed.", view: toView({ ...row, status: "expired" }) };
    }
    const { data: approved } = await supabase
      .from("ai_actions")
      .update({ status: "approved", approved_at: new Date().toISOString(), approved_by: actorId })
      .eq("business_id", businessId)
      .eq("id", id)
      .eq("status", "pending_approval")
      .select("id");
    if (!approved?.length) {
      const now = await load(supabase, businessId, id);
      return { ok: false, message: "This was already decided.", view: now ? toView(now) : undefined };
    }
  } else if (row.status !== "approved") {
    return { ok: false, message: row.status === "succeeded" ? "This was already done." : "This was already decided.", view: toView(row) };
  }

  // Exactly one runner wins this claim.
  const { data: claimed } = await supabase
    .from("ai_actions")
    .update({ status: "executing" })
    .eq("business_id", businessId)
    .eq("id", id)
    .eq("status", "approved")
    .select("id");
  if (!claimed?.length) {
    const now = await load(supabase, businessId, id);
    return { ok: false, message: "This is already being carried out.", view: now ? toView(now) : undefined };
  }

  const tool = writeToolByName.get(row.tool_name);
  let outcome: { status: "succeeded" | "failed"; result?: ActionView["result"]; error?: string };
  try {
    if (!tool?.execute) throw new Error("This kind of action can't be carried out.");
    // Re-validate the stored arguments: they were checked when proposed, and are checked again now.
    const parsed = z.object(tool.shape).passthrough().safeParse(row.input_data?.args ?? {});
    if (!parsed.success) throw new Error("The stored proposal is no longer valid.");
    const done = await tool.execute(ctx, parsed.data as Record<string, unknown>, { actionId: id, actorId });
    outcome = { status: "succeeded", result: { href: done.href, summary: done.summary } };
  } catch (e) {
    outcome = { status: "failed", error: e instanceof Error ? e.message : "It couldn't be carried out." };
  }

  const { data: finished, error } = await supabase
    .from("ai_actions")
    .update({ status: outcome.status, executed_at: new Date().toISOString(), result: outcome.result ?? null, error: outcome.error ?? null })
    .eq("id", id)
    .eq("status", "executing")
    .select(COLS)
    .single();
  if (error || !finished) {
    console.error("[ai] action finished but its status wasn't saved", id, error?.message);
    return {
      ok: outcome.status === "succeeded",
      message: outcome.status === "succeeded" ? `${outcome.result?.summary ?? "Done"} (its record couldn't be updated; check the action history).` : outcome.error!,
    };
  }
  if (outcome.status === "failed") {
    await logActivity(supabase, { businessId, actorType: "ai", actorId, action: "ai.action_failed", entityType: "ai_action", entityId: id, metadata: { tool: row.tool_name } });
  }
  return { ok: outcome.status === "succeeded", message: outcome.status === "succeeded" ? outcome.result!.summary! : outcome.error!, view: toView(finished as Row) };
}

export async function reject(ctx: ToolContext, actorId: string, id: string): Promise<DecisionResult> {
  const { supabase, businessId } = ctx;
  const { data } = await supabase
    .from("ai_actions")
    .update({ status: "rejected", rejected_at: new Date().toISOString() })
    .eq("business_id", businessId)
    .eq("id", id)
    .eq("status", "pending_approval")
    .select(COLS);
  if (!data?.length) {
    const now = await load(supabase, businessId, id);
    return { ok: false, message: now ? "This was already decided." : "That action no longer exists.", view: now ? toView(now) : undefined };
  }
  await logActivity(supabase, { businessId, actorType: "user", actorId, action: "ai.action_rejected", entityType: "ai_action", entityId: id, metadata: { tool: (data[0] as Row).tool_name } });
  return { ok: true, message: "Rejected. Nothing was changed.", view: toView(data[0] as Row) };
}

/** Marks overdue proposals as expired so they can't be approved later. */
export async function expireStale(supabase: SupabaseClient, businessId: string) {
  await supabase
    .from("ai_actions")
    .update({ status: "expired" })
    .eq("business_id", businessId)
    .eq("status", "pending_approval")
    .lt("expires_at", new Date().toISOString());
}

export async function listActions(supabase: SupabaseClient, businessId: string, f: { status?: string; conversationId?: string; limit?: number } = {}) {
  await expireStale(supabase, businessId);
  let q = supabase.from("ai_actions").select(COLS).eq("business_id", businessId);
  if (f.conversationId) q = q.eq("conversation_id", f.conversationId);
  if (f.status === "pending") q = q.eq("status", "pending_approval");
  else if (f.status === "done") q = q.eq("status", "succeeded");
  else if (f.status === "closed") q = q.in("status", ["rejected", "cancelled", "expired", "failed"]);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(f.limit ?? 200);
  if (error) throw new Error(`Couldn't load AI actions: ${error.message}`);
  return (data as Row[]).map(toView);
}
