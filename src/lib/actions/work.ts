"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import { PRIORITIES, PROJECT_STATUSES, TASK_STATUSES, type TaskStatus } from "@/lib/domain";
import { actionContext, failed, formObject, invalid, isoDate, optionalText, uuid, type ActionResult } from "./shared";

// Projects ---------------------------------------------------------------------

const projectSchema = z
  .object({
    name: z.string().min(1, "Name the project.").max(200, "Keep it under 200 characters."),
    description: optionalText(5000, "Description"),
    notes: optionalText(20000, "Notes"),
    status: z.enum(PROJECT_STATUSES).default("planning"),
    priority: z.enum(PRIORITIES).default("medium"),
    start_date: isoDate.optional(),
    deadline: isoDate.optional(),
    contact_id: uuid.optional(),
  })
  .refine((p) => !p.start_date || !p.deadline || p.deadline >= p.start_date, {
    message: "The deadline can't be before the start date.",
    path: ["deadline"],
  });

function projectRow(d: z.infer<typeof projectSchema>) {
  return {
    name: d.name,
    description: d.description ?? null,
    notes: d.notes ?? null,
    status: d.status,
    priority: d.priority,
    start_date: d.start_date ?? null,
    deadline: d.deadline ?? null,
    contact_id: d.contact_id ?? null,
  };
}

export async function createProject(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const parsed = projectSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("projects")
    .insert({ business_id: business.id, ...projectRow(parsed.data) })
    .select("id")
    .single();
  if (error?.code === "23503") return { ok: false, fieldErrors: { contact_id: "That contact no longer exists." } };
  if (error || !data) return failed("We couldn't create the project. Nothing was changed.", error);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "project.created",
    entityType: "project",
    entityId: data.id,
    metadata: { name: parsed.data.name },
  });
  refresh();
  return { ok: true, message: "Project created", data: { id: data.id } };
}

export async function updateProject(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown project.");
  const parsed = projectSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("projects")
    .update(projectRow(parsed.data))
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error?.code === "23503") return { ok: false, fieldErrors: { contact_id: "That contact no longer exists." } };
  if (error) return failed("We couldn't save your changes. Nothing was changed.", error);
  if (!data?.length) return failed("That project no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "project.updated",
    entityType: "project",
    entityId: id,
    metadata: { name: parsed.data.name, status: parsed.data.status },
  });
  refresh();
  return { ok: true, message: "Project updated" };
}

export async function setProjectArchived(id: string, archived: boolean): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown project.");
  const { data, error } = await supabase
    .from("projects")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error) return failed("We couldn't update the project.", error);
  if (!data?.length) return failed("That project no longer exists.");
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: archived ? "project.archived" : "project.restored",
    entityType: "project",
    entityId: id,
  });
  refresh();
  return { ok: true, message: archived ? "Project archived" : "Project restored" };
}

export async function deleteProject(id: string, deleteTasks: boolean): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown project.");
  const { data, error } = await supabase.rpc("delete_project", { target_project_id: id, delete_tasks: deleteTasks });
  if (error) return failed("We couldn't delete the project. Nothing was changed.", error);
  if (data !== true) return failed("That project no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "project.deleted",
    entityType: "project",
    entityId: id,
    metadata: { tasks_deleted: deleteTasks },
  });
  redirect("/projects");
}

// Tasks ------------------------------------------------------------------------

const taskSchema = z.object({
  title: z.string().min(1, "Give the task a title.").max(300, "Keep it under 300 characters."),
  description: optionalText(10000, "Description"),
  status: z.enum(TASK_STATUSES).default("todo"),
  priority: z.enum(PRIORITIES).default("medium"),
  due_date: isoDate.optional(),
  project_id: uuid.optional(),
  contact_id: uuid.optional(),
});

function taskRow(d: z.infer<typeof taskSchema>) {
  return {
    title: d.title,
    description: d.description ?? null,
    status: d.status,
    priority: d.priority,
    due_date: d.due_date ?? null,
    project_id: d.project_id ?? null,
    contact_id: d.contact_id ?? null,
  };
}

function fkError(error: { code?: string; message?: string } | null): ActionResult | null {
  if (error?.code !== "23503") return null;
  if (error.message?.includes("project")) return { ok: false, fieldErrors: { project_id: "That project no longer exists." } };
  return { ok: false, fieldErrors: { contact_id: "That contact no longer exists." } };
}

export async function createTask(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const parsed = taskSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  // New tasks go to the top of their Kanban column.
  const { data: first } = await supabase
    .from("tasks")
    .select("position")
    .eq("business_id", business.id)
    .eq("status", parsed.data.status)
    .order("position")
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("tasks")
    .insert({ business_id: business.id, ...taskRow(parsed.data), position: (first?.position ?? 0) - 1 })
    .select("id")
    .single();
  const fk = fkError(error);
  if (fk) return fk;
  if (error || !data) return failed("We couldn't create the task. Nothing was changed.", error);

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.created",
    entityType: "task",
    entityId: data.id,
    metadata: { title: parsed.data.title },
  });
  refresh();
  return { ok: true, message: "Task created", data: { id: data.id } };
}

export async function updateTask(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown task.");
  const parsed = taskSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("tasks")
    .update(taskRow(parsed.data))
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  const fk = fkError(error);
  if (fk) return fk;
  if (error) return failed("We couldn't save your changes. Nothing was changed.", error);
  if (!data?.length) return failed("That task no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.updated",
    entityType: "task",
    entityId: id,
    metadata: { title: parsed.data.title, status: parsed.data.status },
  });
  refresh();
  return { ok: true, message: "Task updated" };
}

/** Change status, and optionally the Kanban position, of a task. */
export async function moveTask(id: string, status: TaskStatus, position?: number): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success || !(TASK_STATUSES as readonly string[]).includes(status)) return failed("Unknown task.");
  if (position !== undefined && !Number.isFinite(position)) return failed("Invalid position.");

  const { data, error } = await supabase
    .from("tasks")
    .update(position === undefined ? { status } : { status, position })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id, title");
  if (error) return failed("We couldn't update the task.", error);
  if (!data?.length) return failed("That task no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: status === "completed" ? "task.completed" : "task.status_changed",
    entityType: "task",
    entityId: id,
    metadata: { title: data[0].title, status },
  });
  refresh();
  return { ok: true };
}

export async function deleteTask(id: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown task.");
  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id, title");
  if (error) return failed("We couldn't delete the task.", error);
  if (!data?.length) return failed("That task no longer exists.");

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "task.deleted",
    entityType: "task",
    entityId: id,
    metadata: { title: data[0].title },
  });
  refresh();
  return { ok: true, message: "Task deleted" };
}
