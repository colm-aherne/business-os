import "server-only";
import { requireBusiness } from "@/lib/auth/dal";
import type { TaskOverview } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import type { Employee } from "@/lib/team-tasks";

/** Team tasks: the people (src/lib/team-tasks.ts) and the open tasks, by who they're for. */

export type TeamTask = Pick<
  TaskOverview,
  "id" | "title" | "description" | "status" | "priority" | "due_date" | "is_overdue" | "assignee_id" | "assigned_by" | "assign_reason" | "source_key" | "created_at"
>;

export type TeamBoard = {
  employees: Employee[];
  /** Open tasks per employee id; "" holds the ones nobody has. */
  open: Map<string, TeamTask[]>;
  /** Tasks each person finished in the last 7 days. */
  doneThisWeek: Map<string, number>;
};

const COLUMNS = "id, title, description, status, priority, due_date, is_overdue, assignee_id, assigned_by, assign_reason, source_key, created_at";
const PRIORITY_ORDER = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

export async function listEmployees(): Promise<Employee[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employees")
    .select("id, name, email, handles, active")
    .eq("business_id", business.id)
    .order("active", { ascending: false })
    .order("name");
  if (error) throw new Error(`Could not load the team: ${error.message}`);
  return data as Employee[];
}

export async function loadTeamBoard(): Promise<TeamBoard> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const [employees, open, done] = await Promise.all([
    listEmployees(),
    supabase.from("task_overview").select(COLUMNS).eq("business_id", business.id).neq("status", "completed").limit(500),
    supabase.from("tasks").select("assignee_id").eq("business_id", business.id).eq("status", "completed").gte("completed_at", weekAgo).not("assignee_id", "is", null).limit(1000),
  ]);
  if (open.error) throw new Error(`Could not load tasks: ${open.error.message}`);

  const byPerson = new Map<string, TeamTask[]>([["", []], ...employees.map((e) => [e.id, []] as [string, TeamTask[]])]);
  for (const t of (open.data ?? []) as TeamTask[]) {
    const k = t.assignee_id && byPerson.has(t.assignee_id) ? t.assignee_id : "";
    byPerson.get(k)!.push(t);
  }
  for (const list of byPerson.values()) {
    list.sort(
      (a, b) =>
        Number(b.is_overdue) - Number(a.is_overdue) ||
        PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
        (a.due_date ?? "9").localeCompare(b.due_date ?? "9") ||
        a.created_at.localeCompare(b.created_at),
    );
  }
  const doneThisWeek = new Map<string, number>();
  for (const r of (done.data ?? []) as { assignee_id: string }[]) doneThisWeek.set(r.assignee_id, (doneThisWeek.get(r.assignee_id) ?? 0) + 1);
  return { employees, open: byPerson, doneThisWeek };
}
