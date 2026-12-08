import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logActivity } from "@/lib/activity";
import { smallComplete } from "@/lib/ai/orchestrator";
import type { NeedsYou, NeedsYouItem } from "@/lib/data/needs-you";
import { todayIn } from "@/lib/format";
import {
  AI_BATCH,
  SYSTEM,
  buildPrompt,
  decide,
  describe,
  parseAnswer,
  priorityFor,
  type Employee,
  type WorkItem,
  type WorkKind,
} from "@/lib/team-tasks";

/*
 * Find work itself, for both the Find work button (src/lib/actions/team-tasks.ts, as the signed-in owner) and the
 * morning run (src/app/api/cron/team-tasks/route.ts, with the service-role client). Not a Server Action file, so none
 * of this can be called from a browser.
 */

export type FindWorkOutcome =
  | { ok: true; message: string; data: FindWorkResult }
  | { ok: false; message: string; cause?: string };

export type FindWorkResult = { created: number; assigned: number; byAi: number; byRules: number; aiNote: string | null; problems: string[] };

const KIND: Record<NeedsYouItem["source"], WorkKind> = { reply: "reply", email: "email", website: "website", follow_up: "follow_up" };

function fromNeedsYou(i: NeedsYouItem): WorkItem {
  return {
    key: `${i.key}:${(i.since || "").slice(0, 10)}`.slice(0, 300),
    kind: KIND[i.source],
    title: i.title,
    detail: i.detail,
    tag: i.tag,
    since: i.since,
    email: i.email ?? null,
    mailbox: i.mailbox ?? null,
    contactId: i.contactId ?? null,
    taskId: null,
  };
}

/**
 * Find work: turns everything waiting (Needs you) into tasks, and gives each one, plus open tasks nobody has (or that
 * someone switched off has), to a person. One AI call for up to AI_BATCH items; the rules decide the rest, and all of
 * them if the AI isn't available.
 */
export async function runFindWork(
  supabase: SupabaseClient,
  business: { id: string; timezone: string },
  actor: { type: "user"; id: string } | { type: "system" },
  needsFrom: () => Promise<NeedsYou>,
): Promise<FindWorkOutcome> {

  const { data: people, error: peopleError } = await supabase
    .from("employees")
    .select("id, name, email, handles, active")
    .eq("business_id", business.id);
  if (peopleError) return { ok: false, message: "Couldn't load the team.", cause: peopleError.message };
  const employees = (people ?? []) as Employee[];
  const active = employees.filter((e) => e.active);
  if (active.length === 0) return { ok: false, message: "Add at least one person (and leave them switched on) first." };
  const inactive = new Set(employees.filter((e) => !e.active).map((e) => e.id));

  const needs = await needsFrom();
  const waiting = needs.items.map(fromNeedsYou);

  const [{ data: existing, error: existingError }, { data: openTasks, error: openError }] = await Promise.all([
    waiting.length
      ? supabase.from("tasks").select("source_key").eq("business_id", business.id).in("source_key", waiting.map((w) => w.key))
      : Promise.resolve({ data: [] as { source_key: string }[], error: null }),
    supabase
      .from("tasks")
      .select("id, title, description, due_date, priority, assignee_id, assigned_by, contact_id, created_at")
      .eq("business_id", business.id)
      .neq("status", "completed")
      .order("created_at")
      .limit(500),
  ]);
  if (existingError || openError) return { ok: false, message: "Couldn't read the task list.", cause: (existingError ?? openError)!.message };

  const already = new Set((existing ?? []).map((r) => r.source_key as string));
  const fresh = waiting.filter((w) => !already.has(w.key));

  type OpenRow = { id: string; title: string; description: string | null; due_date: string | null; assignee_id: string | null; assigned_by: string | null; contact_id: string | null; created_at: string };
  const load = new Map<string, number>();
  const toAssign: WorkItem[] = [];
  for (const t of (openTasks ?? []) as OpenRow[]) {
    if (t.assignee_id && !inactive.has(t.assignee_id)) {
      load.set(t.assignee_id, (load.get(t.assignee_id) ?? 0) + 1);
      continue;
    }
    toAssign.push({
      key: `task:${t.id}`,
      kind: "task",
      title: t.title,
      detail: t.description?.slice(0, 300) ?? null,
      tag: t.due_date ? `Due ${t.due_date}` : "No due date",
      since: t.created_at,
      email: null,
      mailbox: null,
      contactId: t.contact_id,
      taskId: t.id,
    });
  }

  const work = [...fresh, ...toAssign];
  if (work.length === 0) {
    return { ok: true, message: "Nothing new is waiting, and every open task has someone.", data: { created: 0, assigned: 0, byAi: 0, byRules: 0, aiNote: null, problems: needs.problems } };
  }

  // One AI call for the first batch; the rules take the rest (and everything if the AI can't run).
  const batch = work.slice(0, AI_BATCH);
  let aiNote: string | null = null;
  let aiPicks = new Map<string, { employeeId: string; title: string | null; reason: string | null }>();
  try {
    const { text } = await smallComplete(SYSTEM, buildPrompt(batch, active, load), { maxTokens: 3000 });
    aiPicks = parseAnswer(text, batch, active);
    if (aiPicks.size === 0) aiNote = "The AI's answer couldn't be used, so the rules chose.";
  } catch (e) {
    aiNote = `The AI couldn't run (${(e as Error).message}), so the rules chose.`;
  }
  if (work.length > AI_BATCH) aiNote = [aiNote, `The AI chose for the first ${AI_BATCH}; the rules chose for the other ${work.length - AI_BATCH}.`].filter(Boolean).join(" ");

  const decisions = decide(work, active, load, aiPicks);
  const byKey = new Map(work.map((w) => [w.key, w]));
  const today = todayIn(business.timezone);
  const problems = [...needs.problems];
  let created = 0;
  let assigned = 0;

  for (const d of decisions) {
    const w = byKey.get(d.key)!;
    const reason = `${d.by === "ai" ? "AI" : "Rules"}: ${d.reason}`.slice(0, 300);
    if (w.taskId) {
      // Only tasks still without someone (or with someone switched off) are moved.
      const { data, error } = await supabase
        .from("tasks")
        .update({ assignee_id: d.employeeId, assigned_by: "ai", assign_reason: reason })
        .eq("business_id", business.id)
        .eq("id", w.taskId)
        .neq("status", "completed")
        .select("id");
      if (error) problems.push(`Couldn't assign "${w.title}".`);
      else if (data?.length) assigned++;
      continue;
    }
    const { error } = await supabase.from("tasks").insert({
      business_id: business.id,
      title: d.title.slice(0, 300),
      description: describe(w),
      priority: priorityFor(w),
      due_date: today,
      contact_id: w.contactId,
      assignee_id: d.employeeId,
      assigned_by: "ai",
      assign_reason: reason,
      source_key: w.key,
    });
    if (!error) created++;
    else if (error.code === "23503" && w.contactId) {
      // The CRM contact went away in the meantime: keep the task without it.
      const retry = await supabase.from("tasks").insert({
        business_id: business.id, title: d.title.slice(0, 300), description: describe(w), priority: priorityFor(w), due_date: today,
        assignee_id: d.employeeId, assigned_by: "ai", assign_reason: reason, source_key: w.key,
      });
      if (!retry.error) created++;
    } else if (error.code !== "23505") problems.push(`Couldn't add "${d.title}".`);
  }

  const byAi = decisions.filter((d) => d.by === "ai").length;
  const result: FindWorkResult = { created, assigned, byAi, byRules: decisions.length - byAi, aiNote, problems };
  await logActivity(supabase, {
    businessId: business.id,
    actorType: actor.type,
    actorId: actor.type === "user" ? actor.id : null,
    action: "team.work_found",
    entityType: "business",
    entityId: business.id,
    metadata: { created, assigned, by_ai: byAi, by_rules: result.byRules, automatic: actor.type === "system" },
  });
  const parts = [created && `${created} new ${created === 1 ? "task" : "tasks"}`, assigned && `${assigned} assigned`].filter(Boolean);
  return { ok: true, message: parts.length ? `${parts.join(", ")}.` : "Nothing could be added.", data: result };
}
