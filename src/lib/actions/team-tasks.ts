"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { PRIORITIES } from "@/lib/domain";
import { actionContext, adminOnly, failed, formObject, invalid, isoDate, optionalText, uuid, type ActionResult } from "./shared";

/*
 * Team tasks (supabase/migrations/…_phase9_team_tasks.sql, src/lib/team-tasks.ts). Owner and admins add the people,
 * write the work and give it to them, and move tasks between people. Everything is written with the signed-in person's own client, so the
 * database rules decide. Nothing here sends email or messages.
 */

const employeeSchema = z.object({
  name: z.string().trim().min(1, "Add their name.").max(80, "That's too long."),
  email: z.email("Enter a valid email address.").trim().toLowerCase().max(200),
  handles: z.string().trim().max(500, "Keep it under 500 characters.").optional().default(""),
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
  return { ok: true, message: id ? `${row.name} updated` : `${row.name} added. Use Add work to give them something.` };
}

/** Off: they can't be picked for new work. Their open tasks stay with them until moved. */
export async function setEmployeeActive(id: string, active: boolean): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(id).success) return failed("That person isn't recognised.");
  const { data, error } = await supabase.from("employees").update({ active }).eq("business_id", business.id).eq("id", id).select("name");
  if (error) return failed("Couldn't change that.", error);
  if (!data?.length) return failed("They're not in the team any more. Refresh the page.");
  refresh();
  return { ok: true, message: active ? `${data[0].name} gets work again` : `${data[0].name} can't be picked for new work now.` };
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

/** The owner moves a task to someone else. Null = nobody (it then shows only on the Tasks page). */
export async function assignTask(taskId: string, employeeId: string | null): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  if (!uuid.safeParse(taskId).success || (employeeId && !uuid.safeParse(employeeId).success)) return failed("That task isn't recognised.");
  const { data, error } = await supabase
    .from("tasks")
    .update({ assignee_id: employeeId, assigned_by: employeeId ? "user" : null, assign_reason: null })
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

const workSchema = z.object({
  title: z.string().trim().min(1, "Say what needs doing.").max(300, "Keep it under 300 characters."),
  description: optionalText(5000, "Details"),
  assignee_id: uuid,
  priority: z.enum(PRIORITIES).default("medium"),
  due_date: isoDate.optional(),
});

/** Add work: the owner writes a task and gives it to someone. It also shows on the Tasks page. */
export async function addTeamTask(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const denied = adminOnly(business);
  if (denied) return denied;
  const parsed = workSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;

  // Top of the To do column on the Tasks page, like any new task.
  const { data: first } = await supabase
    .from("tasks")
    .select("position")
    .eq("business_id", business.id)
    .eq("status", "todo")
    .order("position")
    .limit(1)
    .maybeSingle();
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      business_id: business.id,
      title: d.title,
      description: d.description ?? null,
      priority: d.priority,
      due_date: d.due_date ?? null,
      status: "todo",
      position: (first?.position ?? 0) - 1,
      assignee_id: d.assignee_id,
      assigned_by: "user",
    })
    .select("id")
    .single();
  if (error?.code === "23503") return { ok: false, fieldErrors: { assignee_id: "They're not in the team any more. Refresh the page." } };
  if (error || !data) return failed("Couldn't add the work. Nothing was changed.", error);
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.created",
    entityType: "task",
    entityId: data.id,
    metadata: { title: d.title, employee_id: d.assignee_id },
  });
  refresh();
  return { ok: true, message: "Work added", data: { id: data.id } };
}
