import type { Metadata } from "next";
import { Suspense } from "react";
import { CalendarDays, Columns3, ListChecks, List, SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { SearchInput, SelectFilter, ViewTabs } from "@/components/url-filters";
import { Skeleton } from "@/components/ui/skeleton";
import { TaskBoard } from "@/components/work/task-board";
import { TaskCalendar } from "@/components/work/task-calendar";
import { TaskList } from "@/components/work/task-list";
import { NewTaskButton } from "@/components/work/work-forms";
import { requireBusiness } from "@/lib/auth/dal";
import { contactOptions } from "@/lib/data/crm";
import { listTasks, listTasksBetween, projectOptions, type TaskFilters } from "@/lib/data/work";
import { PRIORITIES, PRIORITY_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from "@/lib/domain";
import { todayIn } from "@/lib/format";
import { SectionTabs } from "../_components/section-tabs";

export const metadata: Metadata = { title: "Tasks" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function TasksPage({ searchParams }: PageProps<"/projects/tasks">) {
  return (
    <>
      <PageHeader
        title="Projects"
        description="Projects, tasks, deadlines and progress."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-28 rounded-lg" />}>
            <NewTask />
          </Suspense>
        }
      />
      <SectionTabs />
      <Suspense fallback={<ListSkeleton />}>
        <Tasks searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewTask() {
  const [projects, contacts] = await Promise.all([projectOptions(), contactOptions()]);
  return <NewTaskButton projects={projects} contacts={contacts} />;
}

async function Tasks({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const view = (["board", "calendar"] as const).find((v) => v === one(sp.view)) ?? "list";
  const filters: TaskFilters = {
    q: one(sp.q),
    status: one(sp.status),
    priority: one(sp.priority),
    project: one(sp.project),
    due: one(sp.due),
  };
  const [{ business }, projects, contacts] = await Promise.all([requireBusiness(), projectOptions(), contactOptions()]);
  const today = todayIn(business.timezone);

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2">
      <SearchInput placeholder="Search tasks…" className="w-full sm:w-60" />
      {view === "list" && (
        <SelectFilter
          param="status"
          label="Status"
          allLabel="Open tasks"
          options={[...TASK_STATUSES.map((s) => ({ value: s, label: TASK_STATUS_LABEL[s] }))]}
        />
      )}
      <SelectFilter param="priority" label="Priority" allLabel="Any priority" options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
      <SelectFilter
        param="project"
        label="Project"
        allLabel="All projects"
        options={[...projects.map((p) => ({ value: p.id, label: p.label })), { value: "none", label: "No project" }]}
      />
      {view === "list" && (
        <SelectFilter
          param="due"
          label="Due"
          allLabel="Any due date"
          options={[
            { value: "overdue", label: "Overdue" },
            { value: "today", label: "Due today" },
            { value: "week", label: "Next 7 days" },
            { value: "none", label: "No due date" },
          ]}
        />
      )}
      <div className="ml-auto">
        <ViewTabs
          defaultValue="list"
          options={[
            { value: "list", label: "List", icon: <List /> },
            { value: "board", label: "Board", icon: <Columns3 /> },
            { value: "calendar", label: "Calendar", icon: <CalendarDays /> },
          ]}
        />
      </div>
    </div>
  );

  if (view === "calendar") {
    const month = /^\d{4}-\d{2}$/.test(one(sp.month) ?? "") ? one(sp.month)! : today.slice(0, 7);
    const [y, m] = month.split("-").map(Number);
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    let tasks = await listTasksBetween(`${month}-01`, end);
    const q = filters.q?.toLowerCase();
    tasks = tasks.filter(
      (t) =>
        (!q || t.title.toLowerCase().includes(q)) &&
        (!filters.priority || t.priority === filters.priority) &&
        (!filters.project || (filters.project === "none" ? !t.project_id : t.project_id === filters.project)),
    );
    const base = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (k !== "month" && typeof v === "string") base.set(k, v);
    return (
      <div className="grid gap-4">
        {toolbar}
        <TaskCalendar
          month={month}
          today={today}
          tasks={tasks}
          projects={projects}
          contacts={contacts}
          baseHref={`/projects/tasks?${base.toString()}`}
        />
      </div>
    );
  }

  const tasks = await listTasks(filters, { includeCompleted: view === "board" });
  const filtered = Boolean(filters.q || filters.status || filters.priority || filters.project || filters.due);

  return (
    <div className="grid gap-4">
      {toolbar}
      {tasks.length === 0 && view === "list" ? (
        filtered ? (
          <EmptyState icon={SearchX} title="No matching tasks" description="Try a different search or clear the filters." />
        ) : (
          <EmptyState
            icon={ListChecks}
            title="No open tasks"
            description="Create a task, or open a project and break it into steps."
            action={<NewTaskButton projects={projects} contacts={contacts} label="Create a task" />}
          />
        )
      ) : view === "board" ? (
        <TaskBoard tasks={tasks} projects={projects} contacts={contacts} />
      ) : (
        <TaskList tasks={tasks} projects={projects} contacts={contacts} />
      )}
    </div>
  );
}
