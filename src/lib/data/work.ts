import "server-only";
import { cache } from "react";
import { sanitizeSearch } from "@/lib/actions/shared";
import { requireBusiness } from "@/lib/auth/dal";
import {
  PRIORITIES,
  PROJECT_STATUSES,
  TASK_STATUSES,
  contactName,
  type Contact,
  type KbDocument,
  type ProjectOverview,
  type TaskOverview,
} from "@/lib/domain";
import { todayIn } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

const isUuid = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

/** id → display name for the contacts referenced by a set of rows. */
export async function contactNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, company, email")
    .in("id", unique);
  if (error) throw new Error(`Could not load contact names: ${error.message}`);
  return new Map((data as Contact[]).map((c) => [c.id, contactName(c)]));
}

export async function projectNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((x): x is string => !!x)));
  if (unique.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.from("projects").select("id, name").in("id", unique);
  if (error) throw new Error(`Could not load project names: ${error.message}`);
  return new Map((data as { id: string; name: string }[]).map((p) => [p.id, p.name]));
}

// Projects ---------------------------------------------------------------------

export type ProjectFilters = { q?: string; status?: string; contact?: string; sort?: string; archived?: string };

export const PROJECT_SORTS = {
  updated: { label: "Recently updated", column: "updated_at", ascending: false },
  deadline: { label: "Deadline", column: "deadline", ascending: true },
  name: { label: "Name", column: "name", ascending: true },
  progress: { label: "Progress", column: "progress", ascending: false },
} as const;

export async function listProjects(filters: ProjectFilters = {}): Promise<ProjectOverview[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  let query = supabase.from("project_overview").select("*").eq("business_id", business.id);
  query = filters.archived === "1" ? query.not("archived_at", "is", null) : query.is("archived_at", null);

  const q = sanitizeSearch(filters.q);
  if (q) query = query.or(`name.ilike.%${q}%,description.ilike.%${q}%`);
  if (filters.status && (PROJECT_STATUSES as readonly string[]).includes(filters.status)) {
    query = query.eq("status", filters.status);
  } else if (!filters.status) {
    // Default view hides finished work.
    query = query.in("status", ["planning", "active", "on_hold"]);
  }
  if (isUuid(filters.contact)) query = query.eq("contact_id", filters.contact);

  const sort = PROJECT_SORTS[(filters.sort ?? "updated") as keyof typeof PROJECT_SORTS] ?? PROJECT_SORTS.updated;
  const { data, error } = await query.order(sort.column, { ascending: sort.ascending, nullsFirst: false }).limit(200);
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  return data as ProjectOverview[];
}

export const projectOptions = cache(async (): Promise<{ id: string; label: string }[]> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, name")
    .eq("business_id", business.id)
    .is("archived_at", null)
    .not("status", "in", "(completed,cancelled)")
    .order("name")
    .limit(500);
  if (error) throw new Error(`Could not load projects: ${error.message}`);
  return (data as { id: string; name: string }[]).map((p) => ({ id: p.id, label: p.name }));
});

export type ProjectDetail = {
  project: ProjectOverview;
  tasks: TaskOverview[];
  contact: { id: string; name: string } | null;
  documents: Pick<KbDocument, "id" | "title" | "file_name" | "size_bytes" | "created_at" | "processing_status">[];
};

export async function getProjectDetail(id: string): Promise<ProjectDetail | null> {
  if (!isUuid(id)) return null;
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data: project, error } = await supabase
    .from("project_overview")
    .select("*")
    .eq("business_id", business.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load project: ${error.message}`);
  if (!project) return null;

  const [tasks, documents, names] = await Promise.all([
    supabase
      .from("task_overview")
      .select("*")
      .eq("project_id", id)
      .order("status")
      .order("position")
      .order("due_date", { nullsFirst: false }),
    supabase
      .from("documents")
      .select("id, title, file_name, size_bytes, created_at, processing_status")
      .eq("project_id", id)
      .order("created_at", { ascending: false }),
    contactNames([(project as ProjectOverview).contact_id]),
  ]);
  if (tasks.error) throw new Error(`Could not load tasks: ${tasks.error.message}`);
  if (documents.error) throw new Error(`Could not load attachments: ${documents.error.message}`);

  const p = project as ProjectOverview;
  return {
    project: p,
    tasks: tasks.data as TaskOverview[],
    contact: p.contact_id ? { id: p.contact_id, name: names.get(p.contact_id) ?? "Contact" } : null,
    documents: documents.data as ProjectDetail["documents"],
  };
}

// Tasks ------------------------------------------------------------------------

export type TaskFilters = {
  q?: string;
  status?: string;
  priority?: string;
  project?: string;
  contact?: string;
  due?: string;
};

export type TaskRow = TaskOverview & { project_name: string | null; contact_name: string | null };

export async function listTasks(filters: TaskFilters = {}, opts: { includeCompleted?: boolean; limit?: number } = {}): Promise<TaskRow[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const today = todayIn(business.timezone);

  let query = supabase.from("task_overview").select("*").eq("business_id", business.id);
  const q = sanitizeSearch(filters.q);
  if (q) query = query.or(`title.ilike.%${q}%,description.ilike.%${q}%`);
  if (filters.status && (TASK_STATUSES as readonly string[]).includes(filters.status)) query = query.eq("status", filters.status);
  else if (filters.status === "open" || (!filters.status && !opts.includeCompleted)) query = query.neq("status", "completed");
  if (filters.priority && (PRIORITIES as readonly string[]).includes(filters.priority)) query = query.eq("priority", filters.priority);
  if (filters.project === "none") query = query.is("project_id", null);
  else if (isUuid(filters.project)) query = query.eq("project_id", filters.project);
  if (isUuid(filters.contact)) query = query.eq("contact_id", filters.contact);

  if (filters.due === "overdue") query = query.eq("is_overdue", true);
  else if (filters.due === "today") query = query.eq("due_date", today);
  else if (filters.due === "week") {
    const end = new Date(`${today}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 7);
    query = query.gte("due_date", today).lte("due_date", end.toISOString().slice(0, 10));
  } else if (filters.due === "none") query = query.is("due_date", null);

  const { data, error } = await query
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("position")
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 300);
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return withNames(data as TaskOverview[]);
}

export async function listTasksBetween(start: string, end: string): Promise<TaskRow[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_overview")
    .select("*")
    .eq("business_id", business.id)
    .gte("due_date", start)
    .lte("due_date", end)
    .order("due_date")
    .order("priority", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`Could not load tasks: ${error.message}`);
  return withNames(data as TaskOverview[]);
}

async function withNames(tasks: TaskOverview[]): Promise<TaskRow[]> {
  const [projects, contacts] = await Promise.all([
    projectNames(tasks.map((t) => t.project_id)),
    contactNames(tasks.map((t) => t.contact_id)),
  ]);
  return tasks.map((t) => ({
    ...t,
    project_name: t.project_id ? (projects.get(t.project_id) ?? null) : null,
    contact_name: t.contact_id ? (contacts.get(t.contact_id) ?? null) : null,
  }));
}
