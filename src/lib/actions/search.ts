"use server";

import { contactName, type Contact } from "@/lib/domain";
import { actionContext, sanitizeSearch } from "./shared";

export type SearchResult = { id: string; kind: "contact" | "project" | "task" | "document"; title: string; subtitle: string | null; href: string };

/** Global search for the command palette. Read-only, RLS-scoped, 5 results per kind. */
export async function searchRecords(raw: string): Promise<SearchResult[]> {
  const q = sanitizeSearch(raw);
  if (q.length < 2) return [];
  const { business, supabase } = await actionContext();
  const p = `%${q}%`;

  const [contacts, projects, tasks, docs] = await Promise.all([
    supabase
      .from("contacts")
      .select("id, first_name, last_name, company, email")
      .eq("business_id", business.id)
      .is("archived_at", null)
      .or(`first_name.ilike.${p},last_name.ilike.${p},company.ilike.${p},email.ilike.${p}`)
      .limit(5),
    supabase.from("projects").select("id, name, status").eq("business_id", business.id).ilike("name", p).limit(5),
    supabase.from("tasks").select("id, title, project_id, status").eq("business_id", business.id).ilike("title", p).limit(5),
    supabase.from("documents").select("id, title, category").eq("business_id", business.id).ilike("title", p).limit(5),
  ]);

  const out: SearchResult[] = [];
  for (const c of (contacts.data ?? []) as Contact[]) {
    out.push({ id: c.id, kind: "contact", title: contactName(c), subtitle: c.company ?? c.email, href: `/crm/${c.id}` });
  }
  for (const pr of (projects.data ?? []) as { id: string; name: string; status: string }[]) {
    out.push({ id: pr.id, kind: "project", title: pr.name, subtitle: pr.status.replace("_", " "), href: `/projects/${pr.id}` });
  }
  for (const t of (tasks.data ?? []) as { id: string; title: string; project_id: string | null; status: string }[]) {
    out.push({
      id: t.id,
      kind: "task",
      title: t.title,
      subtitle: t.status === "completed" ? "Completed" : null,
      href: t.project_id ? `/projects/${t.project_id}` : `/projects/tasks?q=${encodeURIComponent(t.title.slice(0, 60))}`,
    });
  }
  for (const d of (docs.data ?? []) as { id: string; title: string; category: string | null }[]) {
    out.push({ id: d.id, kind: "document", title: d.title, subtitle: d.category, href: `/knowledge/${d.id}` });
  }
  return out;
}
