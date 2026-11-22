import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CalendarDays, FolderKanban, SearchX } from "lucide-react";
import { PriorityBadge, ProjectStatusBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { SearchInput, SelectFilter } from "@/components/url-filters";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { NewProjectButton, NewTaskButton } from "@/components/work/work-forms";
import { requireBusiness } from "@/lib/auth/dal";
import { contactOptions } from "@/lib/data/crm";
import { PROJECT_SORTS, contactNames, listProjects, projectOptions } from "@/lib/data/work";
import { PROJECT_STATUSES, PROJECT_STATUS_LABEL } from "@/lib/domain";
import { formatDate, todayIn } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SectionTabs } from "./_components/section-tabs";

export const metadata: Metadata = { title: "Projects" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  return (
    <>
      <PageHeader
        title="Projects"
        description="Projects, tasks, deadlines and progress."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-56 rounded-lg" />}>
            <HeaderActions />
          </Suspense>
        }
      />
      <SectionTabs />
      <Suspense fallback={<ListSkeleton />}>
        <ProjectGrid searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function HeaderActions() {
  const [contacts, projects] = await Promise.all([contactOptions(), projectOptions()]);
  return (
    <>
      <NewTaskButton projects={projects} contacts={contacts} variant="outline" />
      <NewProjectButton contacts={contacts} />
    </>
  );
}

async function ProjectGrid({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const filters = { q: one(sp.q), status: one(sp.status), sort: one(sp.sort), archived: one(sp.archived) };
  const [{ business }, projects, contacts] = await Promise.all([requireBusiness(), listProjects(filters), contactOptions()]);
  const names = await contactNames(projects.map((p) => p.contact_id));
  const today = todayIn(business.timezone);
  const filtered = Boolean(filters.q || filters.status || filters.archived);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search projects…" className="w-full sm:w-64" />
        <SelectFilter
          param="status"
          label="Status"
          allLabel="Open projects"
          options={PROJECT_STATUSES.map((s) => ({ value: s, label: PROJECT_STATUS_LABEL[s] }))}
        />
        <SelectFilter
          param="sort"
          label="Sort by"
          allLabel={`Sort: ${PROJECT_SORTS.updated.label}`}
          options={Object.entries(PROJECT_SORTS)
            .filter(([k]) => k !== "updated")
            .map(([k, v]) => ({ value: k, label: `Sort: ${v.label}` }))}
        />
        <SelectFilter param="archived" label="Archived projects" allLabel="Active" options={[{ value: "1", label: "Archived" }]} className="min-w-28" />
      </div>

      {projects.length === 0 ? (
        filtered ? (
          <EmptyState icon={SearchX} title="No matching projects" description="Try a different search or status." />
        ) : (
          <EmptyState
            icon={FolderKanban}
            title="No projects yet"
            description="Create a project, link it to a customer and break it into tasks."
            action={<NewProjectButton contacts={contacts} label="Create a project" />}
          />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((p) => {
            const late = !!p.deadline && p.deadline < today && !["completed", "cancelled"].includes(p.status);
            return (
              <li key={p.id} className="relative flex flex-col rounded-xl border bg-card p-4 transition-colors hover:border-foreground/15">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/projects/${p.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                    {p.name}
                  </Link>
                  <ProjectStatusBadge status={p.status} />
                </div>
                <p className="mt-1 truncate text-sm text-muted-foreground">
                  {p.contact_id ? names.get(p.contact_id) : "No customer"}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <Progress value={p.progress} className="h-1.5" aria-label={`${p.name} progress`} />
                  <span className="text-xs text-muted-foreground tabular-nums">{p.progress}%</span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {p.completed_task_count}/{p.task_count} tasks
                  </span>
                  <span className={cn("inline-flex items-center gap-1", late && "font-medium text-warning")}>
                    <CalendarDays className="size-3.5" aria-hidden />
                    {late && <span className="sr-only">Past deadline: </span>}
                    {p.deadline ? formatDate(p.deadline) : "No deadline"}
                  </span>
                </div>
                <div className="mt-3">
                  <PriorityBadge priority={p.priority} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
