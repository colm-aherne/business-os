import "server-only";
import { requireBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

/** A count that either came from the database or failed; never a guessed number (PRD 5.1). */
export type Metric = { value: number; error?: undefined } | { value: null; error: string };

export type OverviewMetrics = {
  totalLeads: Metric;
  activeCustomers: Metric;
  activeProjects: Metric;
  outstandingTasks: Metric;
  overdueTasks: Metric;
  completedTasks: Metric;
};

export async function getOverviewMetrics(): Promise<OverviewMetrics> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const id = business.id;

  const count = async (query: PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<Metric> => {
    const { count, error } = await query;
    if (error || count === null) return { value: null, error: error?.message ?? "No count returned" };
    return { value: count };
  };

  const head = { count: "exact" as const, head: true };

  const [totalLeads, activeCustomers, activeProjects, outstandingTasks, overdueTasks, completedTasks] = await Promise.all([
    count(supabase.from("contacts").select("id", head).eq("business_id", id).eq("contact_type", "lead").is("archived_at", null)),
    count(supabase.from("contacts").select("id", head).eq("business_id", id).eq("contact_type", "customer").is("archived_at", null)),
    count(supabase.from("projects").select("id", head).eq("business_id", id).eq("status", "active").is("archived_at", null)),
    count(supabase.from("tasks").select("id", head).eq("business_id", id).neq("status", "completed")),
    count(supabase.from("task_overview").select("id", head).eq("business_id", id).eq("is_overdue", true)),
    count(supabase.from("tasks").select("id", head).eq("business_id", id).eq("status", "completed")),
  ]);

  return { totalLeads, activeCustomers, activeProjects, outstandingTasks, overdueTasks, completedTasks };
}
