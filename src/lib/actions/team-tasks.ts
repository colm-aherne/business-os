"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { smallComplete } from "@/lib/ai/orchestrator";
import { getNeedsYou, type NeedsYouItem } from "@/lib/data/needs-you";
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
import { actionContext, adminOnly, failed, formObject, invalid, uuid, type ActionResult } from "./shared";

/*
 * Team tasks (supabase/migrations/…_phase9_team_tasks.sql, src/lib/team-tasks.ts). Owner and admins add the people,
 * run Find work, and move tasks between people. Everything is written with the signed-in person's own client, so the
 * database rules decide. Nothing here sends email or messages.
 */

const employeeSchema = z.object({
  name: z.string().trim().min(1, "Add their name.").max(80, "That's too long."),
  email: z.email("Enter a valid email address.").trim().toLowerCase().max(200),
  handles: z.string().trim().min(3, "Say what they handle, so the AI knows what to give them.").max(500, "Keep it under 500 characters."),
});

export async function saveEmployee(id: string | null, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (id && !uuid.safeParse(id).success) return failed("That person isn't recognised.");
  const parsed = employeeSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const row = { name: parsed.data.name, email: parsed.data.email, handles: parsed.data.handles };
  const { data, error } = id
    ? await supabase.from("employees").update(row).eq("business_id", business.id).eq("id", id).select("id")
    : await supabase.from("employees").insert({ business_id: business.id, ...row }).select("id");
  if (error?.code === "23505") return { ok: false, message: `${row.email} is already in the team.`, fieldErrors: { email: "Already in the team." } };
  if (error) return failed("Couldn't save them. Nothing was changed.", error);
  if (!data?.length) return failed("They're not in the team any more. Refresh the page.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: id ? "employee.updated" : "employee.added",
    entityType: "employee",
    entityId: data[0].id,
    metadata: { name: row.name, email: row.email },
  });
  refresh();
  return { ok: true, message: id ? `${row.name} updated` : `${row.name} added. Press Find work to give them tasks.` };
}

/** Off: they get nothing new, and Find work moves their open tasks to someone else. */
export async function setEmployeeActive(id: string, active: boolean): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(id).success) return failed("That person isn't recognised.");
  const { data, error } = await supabase.from("employees").update({ active }).eq("business_id", business.id).eq("id", id).select("name");
  if (error) return failed("Couldn't change that.", error);
  if (!data?.length) return failed("They're not in the team any more. Refresh the page.");
  refresh();
  return { ok: true, message: active ? `${data[0].name} gets work again` : `${data[0].name} gets no new work. Find work moves their open tasks on.` };
}

export async function removeEmployee(id: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(id).success) return failed("That person isn't recognised.");
  const { data, error } = await supabase.from("employees").delete().eq("business_id", business.id).eq("id", id).select("name, email");
  if (error) return failed("Couldn't remove them.", error);
  if (!data?.length) return failed("They're not in the team any more. Refresh the page.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "employee.removed",
    entityType: "employee",
    entityId: id,
    metadata: { name: data[0].name, email: data[0].email },
  });
  refresh();
  return { ok: true, message: `${data[0].name} removed. Their open tasks now have nobody.` };
}

/** Someone chose who does it: the AI never changes this choice. Null = nobody. */
export async function assignTask(taskId: string, employeeId: string | null): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(taskId).success || (employeeId && !uuid.safeParse(employeeId).success)) return failed("That task isn't recognised.");
  const { data, error } = await supabase
    .from("tasks")
    .update({ assignee_id: employeeId, assigned_by: employeeId ? "user" : null, assign_reason: employeeId ? "Chosen by hand." : null })
    .eq("business_id", business.id)
    .eq("id", taskId)
    .select("title");
  if (error?.code === "23503") return failed("That person isn't in the team any more. Refresh the page.");
  if (error) return failed("Couldn't move the task.", error);
  if (!data?.length) return failed("That task no longer exists.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.assigned",
    entityType: "task",
    entityId: taskId,
    metadata: { title: data[0].title, employee_id: employeeId },
  });
  refresh();
  return { ok: true, message: employeeId ? "Task moved" : "Task unassigned" };
}

export async function completeTeamTask(taskId: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(taskId).success) return failed("That task isn't recognised.");
  const { data, error } = await supabase
    .from("tasks")
    .update({ status: "completed" })
    .eq("business_id", business.id)
    .eq("id", taskId)
    .select("title");
  if (error) return failed("Couldn't mark it done.", error);
  if (!data?.length) return failed("That task no longer exists.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.completed",
    entityType: "task",
    entityId: taskId,
    metadata: { title: data[0].title },
  });
  refresh();
  return { ok: true, message: "Done" };
}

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
export async function findWork(): Promise<ActionResult<FindWorkResult>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;

  const { data: people, error: peopleError } = await supabase
    .from("employees")
    .select("id, name, email, handles, active")
    .eq("business_id", business.id);
  if (peopleError) return failed("Couldn't load the team.", peopleError);
  const employees = (people ?? []) as Employee[];
  const active = employees.filter((e) => e.active);
  if (active.length === 0) return { ok: false, message: "Add at least one person (and leave them switched on) first." };
  const inactive = new Set(employees.filter((e) => !e.active).map((e) => e.id));

  const needs = await getNeedsYou();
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
  if (existingError || openError) return failed("Couldn't read the task list.", existingError ?? openError);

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
    actorType: "user",
    actorId: user.id,
    action: "team.work_found",
    entityType: "business",
    entityId: business.id,
    metadata: { created, assigned, by_ai: byAi, by_rules: result.byRules },
  });
  refresh();
  const parts = [created && `${created} new ${created === 1 ? "task" : "tasks"}`, assigned && `${assigned} assigned`].filter(Boolean);
  return { ok: true, message: parts.length ? `${parts.join(", ")}.` : "Nothing could be added.", data: result };
}
