import "server-only";
import { cache } from "react";
import { requireBusiness } from "@/lib/auth/dal";
import { resolveLayout, type DashboardLayout } from "@/lib/dashboard-widgets";
import { contactName, type ActivityEntry, type Contact, type ProjectOverview, type TaskOverview } from "@/lib/domain";
import { todayIn } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { contactNames, projectNames } from "./work";

// Each loader throws on failure; the widget's error boundary shows "unavailable"
// rather than inventing data (PRD 5.1).

export const getDashboardLayout = cache(async (): Promise<DashboardLayout> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) throw new Error(`Could not load dashboard settings: ${error.message}`);
  return resolveLayout(data?.settings);
});

export type AttentionTask = TaskOverview & { project_name: string | null };

export async function getAttentionTasks(): Promise<{ overdue: AttentionTask[]; highPriority: AttentionTask[] }> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const [overdue, high] = await Promise.all([
    supabase
      .from("task_overview")
      .select("*")
      .eq("business_id", business.id)
      .eq("is_overdue", true)
      .order("due_date")
      .limit(8),
    supabase
      .from("task_overview")
      .select("*")
      .eq("business_id", business.id)
      .neq("status", "completed")
      .eq("is_overdue", false)
      .in("priority", ["urgent", "high"])
      .order("priority", { ascending: false })
      .order("due_date", { nullsFirst: false })
      .limit(8),
  ]);
  if (overdue.error) throw new Error(overdue.error.message);
  if (high.error) throw new Error(high.error.message);
  const all = [...(overdue.data as TaskOverview[]), ...(high.data as TaskOverview[])];
  const names = await projectNames(all.map((t) => t.project_id));
  const withName = (t: TaskOverview) => ({ ...t, project_name: t.project_id ? (names.get(t.project_id) ?? null) : null });
  return { overdue: (overdue.data as TaskOverview[]).map(withName), highPriority: (high.data as TaskOverview[]).map(withName) };
}

export async function getFollowUpsDue(): Promise<(Contact & { name: string; overdueDays: number })[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const today = todayIn(business.timezone);
  const { data, error } = await supabase
    .from("contacts")
    .select("*")
    .eq("business_id", business.id)
    .is("archived_at", null)
    .lte("next_follow_up_at", `${today}T23:59:59Z`)
    .order("next_follow_up_at")
    .limit(8);
  if (error) throw new Error(error.message);
  return (data as Contact[]).map((c) => {
    const date = c.next_follow_up_at!.slice(0, 10);
    const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 864e5);
    return { ...c, name: contactName(c), overdueDays: days };
  });
}

export type PendingApproval = { id: string; tool_name: string; description: string; created_at: string };

export async function getPendingApprovals(): Promise<{ count: number; items: PendingApproval[] }> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, count, error } = await supabase
    .from("ai_actions")
    .select("id, tool_name, description, created_at", { count: "exact" })
    .eq("business_id", business.id)
    .eq("status", "pending_approval")
    .order("created_at", { ascending: false })
    .limit(5);
  if (error) throw new Error(error.message);
  return { count: count ?? 0, items: data as PendingApproval[] };
}

export async function getActiveProjects(): Promise<(ProjectOverview & { contact_name: string | null })[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_overview")
    .select("*")
    .eq("business_id", business.id)
    .eq("status", "active")
    .is("archived_at", null)
    .order("deadline", { nullsFirst: false })
    .limit(6);
  if (error) throw new Error(error.message);
  const projects = data as ProjectOverview[];
  const names = await contactNames(projects.map((p) => p.contact_id));
  return projects.map((p) => ({ ...p, contact_name: p.contact_id ? (names.get(p.contact_id) ?? null) : null }));
}

export async function getRecentActivity(limit = 12): Promise<ActivityEntry[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("activity_logs")
    .select("id, actor_type, action, entity_type, entity_id, metadata, created_at")
    .eq("business_id", business.id)
    // Interim upload steps are noise on the dashboard.
    .not("action", "in", "(document.upload_started,ai.turn)")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return data as ActivityEntry[];
}

export type StoredBriefing = { text: string; generatedAt: string; provider: string };

export async function getBriefing(): Promise<StoredBriefing | null> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.from("businesses").select("settings").eq("id", business.id).single();
  if (error) throw new Error(error.message);
  const b = (data?.settings as { briefing?: StoredBriefing } | null)?.briefing;
  return b && typeof b.text === "string" ? b : null;
}
