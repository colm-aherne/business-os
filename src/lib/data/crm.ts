import "server-only";
import { cache } from "react";
import { sanitizeSearch } from "@/lib/actions/shared";
import { requireBusiness } from "@/lib/auth/dal";
import {
  CONTACT_TYPES,
  PRIORITIES,
  type Contact,
  type Interaction,
  type PipelineStage,
  type ProjectOverview,
  type TaskOverview,
} from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";

export const listPipelineStages = cache(async (): Promise<PipelineStage[]> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pipeline_stages")
    .select("id, name, position, is_won, is_lost")
    .eq("business_id", business.id)
    .order("position");
  if (error) throw new Error(`Could not load pipeline stages: ${error.message}`);
  return data as PipelineStage[];
});

export type ContactFilters = {
  q?: string;
  type?: string;
  stage?: string;
  priority?: string;
  sort?: string;
  archived?: string;
};

export const CONTACT_SORTS = {
  recent: { label: "Recently added", column: "created_at", ascending: false },
  name: { label: "Name", column: "first_name", ascending: true },
  follow_up: { label: "Next follow-up", column: "next_follow_up_at", ascending: true },
  last_interaction: { label: "Last interaction", column: "last_interaction_at", ascending: false },
  priority: { label: "Priority", column: "priority", ascending: false },
} as const;

export async function listContacts(filters: ContactFilters, limit = 200): Promise<Contact[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();

  let query = supabase.from("contacts").select("*").eq("business_id", business.id);

  query = filters.archived === "1" ? query.not("archived_at", "is", null) : query.is("archived_at", null);

  const q = sanitizeSearch(filters.q);
  if (q) {
    const p = `%${q}%`;
    query = query.or(
      `first_name.ilike.${p},last_name.ilike.${p},company.ilike.${p},email.ilike.${p},phone.ilike.${p}`,
    );
  }
  if (filters.type && (CONTACT_TYPES as readonly string[]).includes(filters.type)) {
    query = query.eq("contact_type", filters.type);
  }
  if (filters.priority && (PRIORITIES as readonly string[]).includes(filters.priority)) {
    query = query.eq("priority", filters.priority);
  }
  if (filters.stage === "none") query = query.is("stage_id", null);
  else if (filters.stage && /^[0-9a-f-]{36}$/i.test(filters.stage)) query = query.eq("stage_id", filters.stage);

  const sort = CONTACT_SORTS[(filters.sort ?? "recent") as keyof typeof CONTACT_SORTS] ?? CONTACT_SORTS.recent;
  query = query.order(sort.column, { ascending: sort.ascending, nullsFirst: false });
  if (sort.column === "first_name") query = query.order("last_name", { ascending: true, nullsFirst: false });

  const { data, error } = await query.limit(limit);
  if (error) throw new Error(`Could not load contacts: ${error.message}`);
  return data as Contact[];
}

/** Lightweight list for pickers in project/task forms. */
export const contactOptions = cache(async (): Promise<{ id: string; label: string }[]> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, company, email")
    .eq("business_id", business.id)
    .is("archived_at", null)
    .order("first_name", { nullsFirst: false })
    .limit(500);
  if (error) throw new Error(`Could not load contacts: ${error.message}`);
  return (data as Pick<Contact, "id" | "first_name" | "last_name" | "company" | "email">[]).map((c) => {
    const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
    return { id: c.id, label: name ? (c.company ? `${name} (${c.company})` : name) : c.company || c.email || "Unnamed" };
  });
});

export type ContactDetail = {
  contact: Contact;
  interactions: Interaction[];
  projects: ProjectOverview[];
  tasks: TaskOverview[];
};

export async function getContactDetail(id: string): Promise<ContactDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { business } = await requireBusiness();
  const supabase = await createClient();

  const { data: contact, error } = await supabase
    .from("contacts")
    .select("*")
    .eq("business_id", business.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load contact: ${error.message}`);
  if (!contact) return null;

  const [interactions, projects, tasks] = await Promise.all([
    supabase
      .from("interactions")
      .select("id, contact_id, type, description, occurred_at, actor_type")
      .eq("contact_id", id)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase.from("project_overview").select("*").eq("contact_id", id).order("updated_at", { ascending: false }),
    supabase
      .from("task_overview")
      .select("*")
      .eq("contact_id", id)
      .order("status")
      .order("due_date", { nullsFirst: false }),
  ]);
  for (const r of [interactions, projects, tasks]) {
    if (r.error) throw new Error(`Could not load contact details: ${r.error.message}`);
  }

  return {
    contact: contact as Contact,
    interactions: interactions.data as Interaction[],
    projects: projects.data as ProjectOverview[],
    tasks: tasks.data as TaskOverview[],
  };
}
