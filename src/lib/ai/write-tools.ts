import "server-only";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import {
  CONTACT_TYPE_LABEL,
  INTERACTION_TYPE_LABEL,
  PRIORITY_LABEL,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_LABEL,
  contactName,
  type Contact,
  type KbDocument,
  type Project,
  type Task,
} from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { GmailError, gmailLink } from "@/lib/integrations/gmail";
import { getGmailConnection, gmailFor, gmailUsable } from "@/lib/integrations/gmail-account";
import { processDocument } from "@/lib/kb/process";
import type { ToolContext } from "./tools";

/*
 * The assistant's write tools (PRD 5.2 "Write", 5.3 permissions; Phase 4).
 *
 *   execute  — changes business records. The model can only PROPOSE: `prepare` validates the input against the real
 *              records and builds a before/after preview; the change itself runs in `execute`, which only the
 *              approval path (lib/ai/actions.ts) calls, after the owner approves it.
 *   prepare  — drafts with no effect outside Business OS (an email draft). Stored for the record, no approval needed.
 *
 * Nothing here sends anything outside Business OS. create_gmail_draft (after approval) saves a draft in the owner's
 * own Gmail; sending it is left to the owner.
 */

export type PreviewRow = { label: string; before?: string | null; after: string | null };
export type Prepared = { ok: true; title: string; preview: PreviewRow[]; args: Record<string, unknown> } | { ok: false; error: string };
export type Executed = { entityType: string; entityId: string; href: string; summary: string };
export type DraftResult = { kind: "email"; to: string; toName: string | null; subject: string; body: string };

export type WriteTool = {
  name: string;
  description: string;
  permission: "execute" | "prepare";
  /** Only offered to the model when this integration is connected. */
  requires?: "gmail";
  shape: z.ZodRawShape;
  prepare: (ctx: ToolContext, args: Record<string, unknown>) => Promise<Prepared>;
  execute?: (ctx: ToolContext, args: Record<string, unknown>, meta: { actionId: string; actorId: string }) => Promise<Executed>;
  draft?: (ctx: ToolContext, args: Record<string, unknown>) => Promise<DraftResult>;
};

// Field schemas ----------------------------------------------------------------------

const uuid = z.string().uuid();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const clearableDate = z.union([isoDate, z.null()]).optional().describe("YYYY-MM-DD, or null to clear.");
const priority = z.enum(["low", "medium", "high", "urgent"]);
const taskStatus = z.enum(["todo", "in_progress", "waiting", "completed"]);
const projectStatus = z.enum(["planning", "active", "on_hold", "completed", "cancelled"]);
const contactType = z.enum(["lead", "customer", "partner", "supplier", "other"]);
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).optional();

const followUpTs = (d: string | null | undefined) => (d ? `${d}T12:00:00Z` : null);
const show = (v: unknown): string | null => (v === null || v === undefined || v === "" ? null : String(v));
const showDate = (d: string | null | undefined) => (d ? formatDate(d) : null);

// Lookups (always through the owner's RLS client) --------------------------------------

async function one<T>(ctx: ToolContext, table: string, id: unknown): Promise<T | null> {
  if (!uuid.safeParse(id).success) return null;
  const { data } = await ctx.supabase.from(table).select("*").eq("business_id", ctx.businessId).eq("id", id as string).maybeSingle();
  return (data as T) ?? null;
}

async function stageId(ctx: ToolContext, name: string | null | undefined): Promise<{ id: string | null; name: string | null } | { error: string }> {
  if (name === undefined) return { id: null, name: null };
  if (name === null || name === "") return { id: null, name: null };
  const { data } = await ctx.supabase.from("pipeline_stages").select("id, name").eq("business_id", ctx.businessId);
  const list = (data ?? []) as { id: string; name: string }[];
  const hit = list.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  return hit ? hit : { error: `There's no pipeline stage called "${name}". Stages: ${list.map((s) => s.name).join(", ")}.` };
}

async function linkName(ctx: ToolContext, kind: "project" | "contact", id: string | null | undefined): Promise<string | null | { error: string }> {
  if (!id) return null;
  if (kind === "project") {
    const p = await one<Project>(ctx, "projects", id);
    return p ? p.name : { error: "That project doesn't exist." };
  }
  const c = await one<Contact>(ctx, "contacts", id);
  return c ? contactName(c) : { error: "That contact doesn't exist." };
}

const isErr = (x: unknown): x is { error: string } => typeof x === "object" && x !== null && "error" in x;

function diff(rows: [label: string, before: string | null, after: string | null][]): PreviewRow[] {
  return rows.filter(([, b, a]) => b !== a).map(([label, before, after]) => ({ label, before, after }));
}

async function done(ctx: ToolContext, meta: { actionId: string; actorId: string }, action: string, entityType: string, entityId: string, extra: Record<string, unknown> = {}) {
  await logActivity(ctx.supabase, {
    businessId: ctx.businessId,
    actorType: "ai",
    actorId: meta.actorId,
    action,
    entityType,
    entityId,
    metadata: { ...extra, via: "ai", ai_action_id: meta.actionId },
  });
}

function writeError(what: string, error: { code?: string; message?: string } | null): never {
  if (error?.code === "23505") throw new Error(`A ${what} like this already exists.`);
  if (error?.code === "23503") throw new Error(`Something the ${what} links to no longer exists.`);
  throw new Error(`The ${what} couldn't be saved.`);
}

// Tasks -------------------------------------------------------------------------------

const createTask: WriteTool = {
  name: "create_task",
  description: "Propose a new task. The owner approves it before it's created.",
  permission: "execute",
  shape: {
    title: text(300),
    description: optText(5000),
    status: taskStatus.default("todo"),
    priority: priority.default("medium"),
    due_date: isoDate.optional(),
    project_id: uuid.optional(),
    contact_id: uuid.optional(),
  },
  async prepare(ctx, a) {
    const project = await linkName(ctx, "project", a.project_id as string | undefined);
    const contact = await linkName(ctx, "contact", a.contact_id as string | undefined);
    if (isErr(project)) return { ok: false, error: project.error };
    if (isErr(contact)) return { ok: false, error: contact.error };
    return {
      ok: true,
      title: `Create task “${a.title}”`,
      args: a,
      preview: diff([
        ["Title", null, show(a.title)],
        ["Due", null, showDate(a.due_date as string)],
        ["Priority", null, PRIORITY_LABEL[a.priority as keyof typeof PRIORITY_LABEL]],
        ["Status", null, TASK_STATUS_LABEL[a.status as keyof typeof TASK_STATUS_LABEL]],
        ["Project", null, project],
        ["Contact", null, contact],
        ["Description", null, show(a.description)],
      ]),
    };
  },
  async execute(ctx, a, meta) {
    const { data, error } = await ctx.supabase
      .from("tasks")
      .insert({
        business_id: ctx.businessId,
        title: a.title,
        description: a.description ?? null,
        status: a.status,
        priority: a.priority,
        due_date: a.due_date ?? null,
        project_id: a.project_id ?? null,
        contact_id: a.contact_id ?? null,
      })
      .select("id")
      .single();
    if (error || !data) writeError("task", error);
    await done(ctx, meta, "task.created", "task", data.id, { title: a.title });
    return { entityType: "task", entityId: data.id, href: a.project_id ? `/projects/${a.project_id}` : "/projects/tasks", summary: `Task “${a.title}” created` };
  },
};

const updateTask: WriteTool = {
  name: "update_task",
  description: "Propose changes to an existing task (status, due date, priority, title, links). Only the fields you pass change. Use status 'completed' to mark it done.",
  permission: "execute",
  shape: {
    task_id: uuid,
    title: text(300).optional(),
    description: z.union([z.string().max(5000), z.null()]).optional(),
    status: taskStatus.optional(),
    priority: priority.optional(),
    due_date: clearableDate,
    project_id: z.union([uuid, z.null()]).optional(),
    contact_id: z.union([uuid, z.null()]).optional(),
  },
  async prepare(ctx, a) {
    const t = await one<Task>(ctx, "tasks", a.task_id);
    if (!t) return { ok: false, error: "That task doesn't exist." };
    const nextProject = a.project_id === undefined ? t.project_id : (a.project_id as string | null);
    const nextContact = a.contact_id === undefined ? t.contact_id : (a.contact_id as string | null);
    const [pb, pa, cb, ca] = await Promise.all([
      linkName(ctx, "project", t.project_id),
      linkName(ctx, "project", nextProject),
      linkName(ctx, "contact", t.contact_id),
      linkName(ctx, "contact", nextContact),
    ]);
    if (isErr(pa)) return { ok: false, error: pa.error };
    if (isErr(ca)) return { ok: false, error: ca.error };
    const v = <K extends keyof Task>(k: K) => (a[k as string] === undefined ? t[k] : a[k as string]);
    const preview = diff([
      ["Title", t.title, show(v("title"))],
      ["Status", TASK_STATUS_LABEL[t.status], TASK_STATUS_LABEL[v("status") as Task["status"]]],
      ["Priority", PRIORITY_LABEL[t.priority], PRIORITY_LABEL[v("priority") as Task["priority"]]],
      ["Due", showDate(t.due_date), showDate(v("due_date") as string | null)],
      ["Project", isErr(pb) ? null : pb, pa],
      ["Contact", isErr(cb) ? null : cb, ca],
      ["Description", show(t.description), show(v("description"))],
    ]);
    if (!preview.length) return { ok: false, error: "Those values are already set; nothing would change." };
    const verb = a.status === "completed" ? "Complete" : "Update";
    return { ok: true, title: `${verb} task “${t.title}”`, args: a, preview };
  },
  async execute(ctx, a, meta) {
    const patch: Record<string, unknown> = {};
    for (const k of ["title", "description", "status", "priority", "due_date", "project_id", "contact_id"]) if (a[k] !== undefined) patch[k] = a[k];
    const { data, error } = await ctx.supabase.from("tasks").update(patch).eq("business_id", ctx.businessId).eq("id", a.task_id as string).select("id, title, project_id");
    if (error) writeError("task", error);
    if (!data?.length) throw new Error("That task no longer exists.");
    const row = data[0] as { id: string; title: string; project_id: string | null };
    await done(ctx, meta, a.status === "completed" ? "task.completed" : "task.updated", "task", row.id, { title: row.title, status: a.status });
    return { entityType: "task", entityId: row.id, href: row.project_id ? `/projects/${row.project_id}` : "/projects/tasks", summary: `Task “${row.title}” updated` };
  },
};

// Contacts ----------------------------------------------------------------------------

const contactFields = {
  first_name: optText(80),
  last_name: optText(80),
  company: optText(120),
  email: z.string().trim().toLowerCase().email().max(200).optional(),
  phone: optText(40),
  website: optText(200),
  lead_source: optText(80),
  notes: optText(10000),
};

const createContact: WriteTool = {
  name: "create_contact",
  description: "Propose adding a new contact (lead, customer…). Give at least a name, company or email. The owner approves it first.",
  permission: "execute",
  shape: {
    ...contactFields,
    contact_type: contactType.default("lead"),
    stage: z.string().max(60).optional().describe("Pipeline stage name; defaults to the first stage."),
    priority: priority.default("medium"),
    tags: z.array(z.string().trim().toLowerCase().max(40)).max(20).optional(),
    next_follow_up: isoDate.optional(),
  },
  async prepare(ctx, a) {
    if (!a.first_name && !a.last_name && !a.company && !a.email) return { ok: false, error: "Give at least a name, company or email." };
    if (a.email) {
      const { data } = await ctx.supabase.from("contacts").select("id").eq("business_id", ctx.businessId).ilike("email", a.email as string).limit(1);
      if (data?.length) return { ok: false, error: `A contact with ${a.email} already exists (id ${data[0].id}). Propose an update instead.` };
    }
    let stage: { id: string | null; name: string | null } | { error: string };
    if (a.stage) stage = await stageId(ctx, a.stage as string);
    else {
      const { data } = await ctx.supabase.from("pipeline_stages").select("id, name").eq("business_id", ctx.businessId).order("position").limit(1);
      stage = data?.[0] ? (data[0] as { id: string; name: string }) : { id: null, name: null };
    }
    if (isErr(stage)) return { ok: false, error: stage.error };
    const name = contactName(a as unknown as Contact);
    return {
      ok: true,
      title: `Add ${CONTACT_TYPE_LABEL[a.contact_type as keyof typeof CONTACT_TYPE_LABEL].toLowerCase()} ${name}`,
      args: { ...a, stage_id: stage.id },
      preview: diff([
        ["Name", null, show([a.first_name, a.last_name].filter(Boolean).join(" "))],
        ["Company", null, show(a.company)],
        ["Email", null, show(a.email)],
        ["Phone", null, show(a.phone)],
        ["Type", null, CONTACT_TYPE_LABEL[a.contact_type as keyof typeof CONTACT_TYPE_LABEL]],
        ["Stage", null, stage.name],
        ["Priority", null, PRIORITY_LABEL[a.priority as keyof typeof PRIORITY_LABEL]],
        ["Follow-up", null, showDate(a.next_follow_up as string)],
        ["Tags", null, (a.tags as string[] | undefined)?.join(", ") || null],
        ["Notes", null, show(a.notes)],
      ]),
    };
  },
  async execute(ctx, a, meta) {
    const { data, error } = await ctx.supabase
      .from("contacts")
      .insert({
        business_id: ctx.businessId,
        first_name: a.first_name ?? null,
        last_name: a.last_name ?? null,
        company: a.company ?? null,
        email: a.email ?? null,
        phone: a.phone ?? null,
        website: a.website ?? null,
        lead_source: a.lead_source ?? null,
        notes: a.notes ?? null,
        contact_type: a.contact_type,
        stage_id: a.stage_id ?? null,
        priority: a.priority,
        tags: a.tags ?? [],
        next_follow_up_at: followUpTs(a.next_follow_up as string | undefined),
      })
      .select("id, first_name, last_name, company, email")
      .single();
    if (error || !data) writeError("contact", error);
    const name = contactName(data as Contact);
    await done(ctx, meta, "contact.created", "contact", data.id, { name });
    return { entityType: "contact", entityId: data.id, href: `/crm/${data.id}`, summary: `${name} added` };
  },
};

const updateContact: WriteTool = {
  name: "update_contact",
  description: "Propose changes to a contact: details, type, pipeline stage, priority, follow-up date, notes or archiving. Only the fields you pass change.",
  permission: "execute",
  shape: {
    contact_id: uuid,
    ...contactFields,
    contact_type: contactType.optional(),
    stage: z.union([z.string().max(60), z.null()]).optional().describe("Stage name, or null for no stage."),
    priority: priority.optional(),
    next_follow_up: clearableDate,
    archived: z.boolean().optional(),
  },
  async prepare(ctx, a) {
    const c = await one<Contact>(ctx, "contacts", a.contact_id);
    if (!c) return { ok: false, error: "That contact doesn't exist." };
    let stageAfter: { id: string | null; name: string | null } | { error: string } = { id: c.stage_id, name: null };
    if (a.stage !== undefined) stageAfter = await stageId(ctx, a.stage as string | null);
    if (isErr(stageAfter)) return { ok: false, error: stageAfter.error };
    const stages = new Map<string, string>();
    {
      const { data } = await ctx.supabase.from("pipeline_stages").select("id, name").eq("business_id", ctx.businessId);
      for (const s of (data ?? []) as { id: string; name: string }[]) stages.set(s.id, s.name);
    }
    const v = (k: keyof Contact, arg: string) => (a[arg] === undefined ? (c[k] as unknown) : a[arg]);
    const fuBefore = c.next_follow_up_at?.slice(0, 10) ?? null;
    const fuAfter = a.next_follow_up === undefined ? fuBefore : (a.next_follow_up as string | null);
    const preview = diff([
      ["First name", show(c.first_name), show(v("first_name", "first_name"))],
      ["Last name", show(c.last_name), show(v("last_name", "last_name"))],
      ["Company", show(c.company), show(v("company", "company"))],
      ["Email", show(c.email), show(v("email", "email"))],
      ["Phone", show(c.phone), show(v("phone", "phone"))],
      ["Type", CONTACT_TYPE_LABEL[c.contact_type], CONTACT_TYPE_LABEL[v("contact_type", "contact_type") as Contact["contact_type"]]],
      ["Stage", c.stage_id ? (stages.get(c.stage_id) ?? null) : null, stageAfter.id ? (stages.get(stageAfter.id) ?? stageAfter.name) : null],
      ["Priority", PRIORITY_LABEL[c.priority], PRIORITY_LABEL[v("priority", "priority") as Contact["priority"]]],
      ["Follow-up", showDate(fuBefore), showDate(fuAfter)],
      ["Archived", c.archived_at ? "Yes" : "No", a.archived === undefined ? (c.archived_at ? "Yes" : "No") : a.archived ? "Yes" : "No"],
      ["Notes", show(c.notes), show(v("notes", "notes"))],
    ]);
    if (!preview.length) return { ok: false, error: "Those values are already set; nothing would change." };
    return { ok: true, title: `Update ${contactName(c)}`, args: { ...a, stage_id: a.stage === undefined ? undefined : stageAfter.id }, preview };
  },
  async execute(ctx, a, meta) {
    const patch: Record<string, unknown> = {};
    for (const k of ["first_name", "last_name", "company", "email", "phone", "website", "lead_source", "notes", "contact_type", "priority"]) {
      if (a[k] !== undefined) patch[k] = a[k];
    }
    if (a.stage !== undefined) patch.stage_id = a.stage_id ?? null;
    if (a.next_follow_up !== undefined) patch.next_follow_up_at = followUpTs(a.next_follow_up as string | null);
    if (a.archived !== undefined) patch.archived_at = a.archived ? new Date().toISOString() : null;
    const { data, error } = await ctx.supabase
      .from("contacts")
      .update(patch)
      .eq("business_id", ctx.businessId)
      .eq("id", a.contact_id as string)
      .select("id, first_name, last_name, company, email");
    if (error) writeError("contact", error);
    if (!data?.length) throw new Error("That contact no longer exists.");
    const name = contactName(data[0] as Contact);
    await done(ctx, meta, a.stage !== undefined ? "contact.stage_changed" : "contact.updated", "contact", data[0].id, { name });
    return { entityType: "contact", entityId: data[0].id, href: `/crm/${data[0].id}`, summary: `${name} updated` };
  },
};

const logInteraction: WriteTool = {
  name: "log_interaction",
  description: "Propose recording an interaction with a contact (call, email, meeting, note…) and optionally the next follow-up date.",
  permission: "execute",
  shape: {
    contact_id: uuid,
    type: z.enum(["email", "call", "meeting", "message", "note", "other"]),
    description: text(5000),
    occurred_on: isoDate.optional().describe("Defaults to today."),
    next_follow_up: isoDate.optional(),
  },
  async prepare(ctx, a) {
    const c = await one<Contact>(ctx, "contacts", a.contact_id);
    if (!c) return { ok: false, error: "That contact doesn't exist." };
    return {
      ok: true,
      title: `Log a ${INTERACTION_TYPE_LABEL[a.type as keyof typeof INTERACTION_TYPE_LABEL].toLowerCase()} with ${contactName(c)}`,
      args: a,
      preview: diff([
        ["Type", null, INTERACTION_TYPE_LABEL[a.type as keyof typeof INTERACTION_TYPE_LABEL]],
        ["When", null, a.occurred_on ? showDate(a.occurred_on as string) : "Today"],
        ["What happened", null, show(a.description)],
        ["Next follow-up", showDate(c.next_follow_up_at?.slice(0, 10)), a.next_follow_up ? showDate(a.next_follow_up as string) : showDate(c.next_follow_up_at?.slice(0, 10))],
      ]),
    };
  },
  async execute(ctx, a, meta) {
    const occurred = a.occurred_on ? `${a.occurred_on}T12:00:00Z` : new Date().toISOString();
    const { error } = await ctx.supabase.from("interactions").insert({
      business_id: ctx.businessId,
      contact_id: a.contact_id,
      type: a.type,
      description: a.description,
      occurred_at: occurred,
      actor_type: "ai",
    });
    if (error) writeError("interaction", error);
    if (a.next_follow_up) {
      const { error: fu } = await ctx.supabase
        .from("contacts")
        .update({ next_follow_up_at: followUpTs(a.next_follow_up as string) })
        .eq("business_id", ctx.businessId)
        .eq("id", a.contact_id as string);
      if (fu) throw new Error("The interaction was saved, but the follow-up date wasn't.");
    }
    await done(ctx, meta, "interaction.logged", "contact", a.contact_id as string, { type: a.type });
    return { entityType: "contact", entityId: a.contact_id as string, href: `/crm/${a.contact_id}`, summary: "Interaction logged" };
  },
};

// Projects ----------------------------------------------------------------------------

const projectFields = {
  description: optText(5000),
  start_date: isoDate.optional(),
  deadline: isoDate.optional(),
  contact_id: uuid.optional(),
};

const createProject: WriteTool = {
  name: "create_project",
  description: "Propose a new project, optionally for a customer. To break it into tasks, propose create_task calls after it's approved (projects need an id first).",
  permission: "execute",
  shape: { name: text(200), ...projectFields, status: projectStatus.default("planning"), priority: priority.default("medium") },
  async prepare(ctx, a) {
    const contact = await linkName(ctx, "contact", a.contact_id as string | undefined);
    if (isErr(contact)) return { ok: false, error: contact.error };
    if (a.start_date && a.deadline && (a.deadline as string) < (a.start_date as string)) return { ok: false, error: "The deadline is before the start date." };
    return {
      ok: true,
      title: `Create project “${a.name}”`,
      args: a,
      preview: diff([
        ["Name", null, show(a.name)],
        ["Customer", null, contact],
        ["Status", null, PROJECT_STATUS_LABEL[a.status as keyof typeof PROJECT_STATUS_LABEL]],
        ["Priority", null, PRIORITY_LABEL[a.priority as keyof typeof PRIORITY_LABEL]],
        ["Start", null, showDate(a.start_date as string)],
        ["Deadline", null, showDate(a.deadline as string)],
        ["Description", null, show(a.description)],
      ]),
    };
  },
  async execute(ctx, a, meta) {
    const { data, error } = await ctx.supabase
      .from("projects")
      .insert({
        business_id: ctx.businessId,
        name: a.name,
        description: a.description ?? null,
        status: a.status,
        priority: a.priority,
        start_date: a.start_date ?? null,
        deadline: a.deadline ?? null,
        contact_id: a.contact_id ?? null,
      })
      .select("id")
      .single();
    if (error || !data) writeError("project", error);
    await done(ctx, meta, "project.created", "project", data.id, { name: a.name });
    return { entityType: "project", entityId: data.id, href: `/projects/${data.id}`, summary: `Project “${a.name}” created` };
  },
};

const updateProject: WriteTool = {
  name: "update_project",
  description: "Propose changes to a project: status, priority, dates, customer, name or description. Only the fields you pass change.",
  permission: "execute",
  shape: {
    project_id: uuid,
    name: text(200).optional(),
    description: z.union([z.string().max(5000), z.null()]).optional(),
    status: projectStatus.optional(),
    priority: priority.optional(),
    start_date: clearableDate,
    deadline: clearableDate,
    contact_id: z.union([uuid, z.null()]).optional(),
  },
  async prepare(ctx, a) {
    const p = await one<Project>(ctx, "projects", a.project_id);
    if (!p) return { ok: false, error: "That project doesn't exist." };
    const nextContact = a.contact_id === undefined ? p.contact_id : (a.contact_id as string | null);
    const [cb, ca] = await Promise.all([linkName(ctx, "contact", p.contact_id), linkName(ctx, "contact", nextContact)]);
    if (isErr(ca)) return { ok: false, error: ca.error };
    const v = <K extends keyof Project>(k: K) => (a[k as string] === undefined ? p[k] : a[k as string]);
    const start = v("start_date") as string | null;
    const end = v("deadline") as string | null;
    if (start && end && end < start) return { ok: false, error: "The deadline would be before the start date." };
    const preview = diff([
      ["Name", p.name, show(v("name"))],
      ["Status", PROJECT_STATUS_LABEL[p.status], PROJECT_STATUS_LABEL[v("status") as Project["status"]]],
      ["Priority", PRIORITY_LABEL[p.priority], PRIORITY_LABEL[v("priority") as Project["priority"]]],
      ["Start", showDate(p.start_date), showDate(start)],
      ["Deadline", showDate(p.deadline), showDate(end)],
      ["Customer", isErr(cb) ? null : cb, ca],
      ["Description", show(p.description), show(v("description"))],
    ]);
    if (!preview.length) return { ok: false, error: "Those values are already set; nothing would change." };
    return { ok: true, title: `Update project “${p.name}”`, args: a, preview };
  },
  async execute(ctx, a, meta) {
    const patch: Record<string, unknown> = {};
    for (const k of ["name", "description", "status", "priority", "start_date", "deadline", "contact_id"]) if (a[k] !== undefined) patch[k] = a[k];
    const { data, error } = await ctx.supabase.from("projects").update(patch).eq("business_id", ctx.businessId).eq("id", a.project_id as string).select("id, name");
    if (error) writeError("project", error);
    if (!data?.length) throw new Error("That project no longer exists.");
    await done(ctx, meta, "project.updated", "project", data[0].id, { name: data[0].name, status: a.status });
    return { entityType: "project", entityId: data[0].id, href: `/projects/${data[0].id}`, summary: `Project “${data[0].name}” updated` };
  },
};

// Knowledge Base ----------------------------------------------------------------------

const createDocument: WriteTool = {
  name: "create_document",
  description: "Propose saving a note to the Knowledge Base (a procedure, summary, meeting notes…). It's indexed for search once approved.",
  permission: "execute",
  shape: {
    title: text(300),
    body: text(50000),
    category: optText(60),
    tags: z.array(z.string().trim().toLowerCase().max(40)).max(20).optional(),
  },
  async prepare(_ctx, a) {
    const body = String(a.body);
    return {
      ok: true,
      title: `Save note “${a.title}”`,
      args: a,
      preview: diff([
        ["Title", null, show(a.title)],
        ["Category", null, show(a.category)],
        ["Tags", null, (a.tags as string[] | undefined)?.join(", ") || null],
        ["Note", null, body.length > 600 ? `${body.slice(0, 600)}…` : body],
      ]),
    };
  },
  async execute(ctx, a, meta) {
    const { data, error } = await ctx.supabase
      .from("documents")
      .insert({ business_id: ctx.businessId, source: "note", title: a.title, body: a.body, category: a.category ?? null, tags: a.tags ?? [] })
      .select("*")
      .single();
    if (error || !data) writeError("note", error);
    const indexed = await processDocument(ctx.supabase, data as KbDocument);
    await done(ctx, meta, "document.note_created", "document", data.id, { title: a.title });
    return {
      entityType: "document",
      entityId: data.id,
      href: `/knowledge/${data.id}`,
      summary: indexed.ok ? `Note “${a.title}” saved` : `Note “${a.title}” saved, but indexing failed: ${indexed.error}`,
    };
  },
};

// Email drafts (PREPARE: nothing is sent) ------------------------------------------------

const prepareEmail: WriteTool = {
  name: "prepare_email",
  description:
    "Draft an email for the owner to review and send themselves. It is NOT sent: the owner copies it or opens it in their email app. Address it to a contact (contact_id) or an address.",
  permission: "prepare",
  shape: {
    contact_id: uuid.optional(),
    to: z.string().trim().toLowerCase().email().optional(),
    subject: text(200),
    body: text(10000),
  },
  async prepare(ctx, a) {
    let to = a.to as string | undefined;
    let toName: string | null = null;
    if (a.contact_id) {
      const c = await one<Contact>(ctx, "contacts", a.contact_id);
      if (!c) return { ok: false, error: "That contact doesn't exist." };
      toName = contactName(c);
      to = to ?? c.email ?? undefined;
    }
    if (!to) return { ok: false, error: "There's no email address to draft to. Give `to`, or a contact with an email." };
    return {
      ok: true,
      title: `Email draft to ${toName ?? to}`,
      args: { ...a, to, to_name: toName },
      preview: [
        { label: "To", after: toName ? `${toName} <${to}>` : to },
        { label: "Subject", after: String(a.subject) },
      ],
    };
  },
  async draft(_ctx, a) {
    return { kind: "email", to: String(a.to), toName: (a.to_name as string | null) ?? null, subject: String(a.subject), body: String(a.body) };
  },
};

// Gmail --------------------------------------------------------------------------------

const mailbox = (ctx: ToolContext) => ctx.gmail ?? gmailFor(ctx.supabase, ctx.businessId);
const oneLine = (max: number) => z.string().trim().min(1).max(max).refine((v) => !/[\r\n]/.test(v), "Must be on one line.");

const createGmailDraft: WriteTool = {
  name: "create_gmail_draft",
  description:
    "Propose saving an email as a draft in the owner's Gmail (optionally as a reply in an existing thread from search_email). After the owner approves, it appears in Gmail Drafts for them to review and send. It is NEVER sent from here.",
  permission: "execute",
  requires: "gmail",
  shape: {
    to: z.string().trim().toLowerCase().email().optional().describe("Recipient address. Or give contact_id."),
    contact_id: uuid.optional(),
    cc: oneLine(500).optional(),
    subject: oneLine(300).optional().describe("Required for a new email; replies reuse the thread's subject if omitted."),
    body: text(20000),
    reply_to_thread_id: z.string().regex(/^[A-Za-z0-9_-]{6,64}$/).optional(),
  },
  async prepare(ctx, a) {
    const conn = await getGmailConnection(ctx.supabase, ctx.businessId);
    if (!gmailUsable(conn)) return { ok: false, error: "Gmail isn't connected. The owner can connect it under Applications; meanwhile use prepare_email." };
    let to = a.to as string | undefined;
    let toName: string | null = null;
    if (a.contact_id) {
      const c = await one<Contact>(ctx, "contacts", a.contact_id);
      if (!c) return { ok: false, error: "That contact doesn't exist." };
      toName = contactName(c);
      to = to ?? c.email?.toLowerCase() ?? undefined;
    }
    let subject = a.subject as string | undefined;
    let reply: { subject: string; inReplyTo: string | null; references: string | null } | null = null;
    if (a.reply_to_thread_id) {
      try {
        const t = await mailbox(ctx).thread(a.reply_to_thread_id as string);
        const last = t.messages.at(-1);
        if (!last) return { ok: false, error: "That conversation is empty." };
        reply = { subject: t.subject, inReplyTo: last.messageId, references: last.references };
        to = to ?? (last.from.email !== conn.email ? last.from.email : undefined);
        subject = subject ?? (/^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`);
      } catch (e) {
        return { ok: false, error: e instanceof GmailError ? e.message : "Couldn't open that conversation in Gmail." };
      }
    }
    if (!to) return { ok: false, error: "There's no address to draft to. Give `to`, or a contact with an email." };
    if (!subject) return { ok: false, error: "Give a subject for a new email." };
    return {
      ok: true,
      title: `Save Gmail draft to ${toName ?? to}: “${subject}”`,
      args: { ...a, to, subject, to_name: toName, account: conn.email, in_reply_to: reply?.inReplyTo ?? null, references: reply?.references ?? null },
      preview: [
        { label: "From", after: conn.email },
        { label: "To", after: toName ? `${toName} <${to}>` : to },
        ...(a.cc ? [{ label: "Cc", after: String(a.cc) }] : []),
        { label: "Subject", after: subject },
        ...(reply ? [{ label: "In reply to", after: reply.subject }] : []),
        { label: "Message", after: String(a.body) },
        { label: "Where", after: "Saved to Gmail Drafts. Not sent." },
      ],
    };
  },
  async execute(ctx, a, meta) {
    const d = await mailbox(ctx).createDraft({
      to: String(a.to),
      cc: (a.cc as string | undefined) ?? undefined,
      subject: String(a.subject),
      body: String(a.body),
      threadId: (a.reply_to_thread_id as string | undefined) ?? undefined,
      inReplyTo: (a.in_reply_to as string | null) ?? null,
      references: (a.references as string | null) ?? null,
    });
    await done(ctx, meta, "gmail.draft_created", "gmail_draft", d.draftId, { to: a.to, subject: a.subject });
    return { entityType: "gmail_draft", entityId: d.draftId, href: gmailLink((a.account as string | null) ?? null, d.threadId && a.reply_to_thread_id ? d.threadId : null), summary: "Draft saved in Gmail (not sent)" };
  },
};

export const WRITE_TOOLS: WriteTool[] = [createTask, updateTask, createContact, updateContact, logInteraction, createProject, updateProject, createDocument, prepareEmail, createGmailDraft];
export const writeToolByName = new Map(WRITE_TOOLS.map((t) => [t.name, t]));
