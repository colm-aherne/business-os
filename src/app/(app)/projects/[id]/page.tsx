import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, FileText, Paperclip } from "lucide-react";
import { PriorityBadge, ProjectStatusBadge } from "@/components/badges";
import { DetailSkeleton } from "@/components/list-skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { TaskList } from "@/components/work/task-list";
import { EditProjectButton, NewTaskButton } from "@/components/work/work-forms";
import { requireBusiness } from "@/lib/auth/dal";
import { contactOptions } from "@/lib/data/crm";
import { getProjectDetail, projectOptions } from "@/lib/data/work";
import { formatBytes, formatDate, todayIn } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArchiveProjectButton, DeleteProjectButton } from "../_components/project-controls";

export const metadata: Metadata = { title: "Project" };

export default function ProjectPage({ params }: PageProps<"/projects/[id]">) {
  return (
    <>
      <Link href="/projects" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Projects
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <ProjectDetail params={params} />
      </Suspense>
    </>
  );
}

async function ProjectDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ business }, detail, contacts, projectOpts] = await Promise.all([
    requireBusiness(),
    getProjectDetail(id),
    contactOptions(),
    projectOptions(),
  ]);
  if (!detail) notFound();
  const { project, tasks, contact, documents } = detail;
  const today = todayIn(business.timezone);
  const late = !!project.deadline && project.deadline < today && !["completed", "cancelled"].includes(project.status);
  // Include this project in the task form's options even if it's completed.
  const projects = projectOpts.some((p) => p.id === project.id) ? projectOpts : [{ id: project.id, label: project.name }, ...projectOpts];
  const open = tasks.filter((t) => t.status !== "completed");
  const done = tasks.filter((t) => t.status === "completed");
  const overdue = open.filter((t) => t.is_overdue).length;

  return (
    <div className="grid gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
            {project.archived_at && <Badge variant="secondary">Archived</Badge>}
          </div>
          <p className="mt-1 text-muted-foreground">
            {contact ? (
              <Link href={`/crm/${contact.id}`} className="hover:text-foreground hover:underline">
                {contact.name}
              </Link>
            ) : (
              "No customer"
            )}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ProjectStatusBadge status={project.status} />
            <PriorityBadge priority={project.priority} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EditProjectButton project={project} contacts={contacts} />
          <ArchiveProjectButton projectId={project.id} archived={!!project.archived_at} />
          <DeleteProjectButton projectId={project.id} name={project.name} taskCount={tasks.length} />
        </div>
      </header>

      <div className="grid gap-3 sm:grid-cols-4">
        <Stat label="Progress">
          <div className="mt-2 flex items-center gap-2">
            <Progress value={project.progress} className="h-1.5" aria-label="Project progress" />
            <span className="text-sm tabular-nums">{project.progress}%</span>
          </div>
        </Stat>
        <Stat label="Tasks">
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {project.completed_task_count}
            <span className="text-sm font-normal text-muted-foreground"> / {project.task_count} done</span>
          </p>
        </Stat>
        <Stat label="Overdue tasks">
          <p className={cn("mt-1 text-xl font-semibold tabular-nums", overdue > 0 && "text-warning")}>{overdue}</p>
        </Stat>
        <Stat label="Timeline">
          <p className="mt-1 text-sm">
            {formatDate(project.start_date)} → <span className={cn(late && "font-medium text-warning")}>{formatDate(project.deadline)}</span>
          </p>
          {late && <p className="text-xs text-warning">Past deadline</p>}
        </Stat>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Tasks</CardTitle>
            <NewTaskButton
              projects={projects}
              contacts={contacts}
              defaults={{ project_id: project.id, contact_id: project.contact_id }}
              variant="outline"
              size="sm"
              label="Add task"
            />
          </CardHeader>
          <CardContent className="grid gap-3">
            <TaskList tasks={open} projects={projects} contacts={contacts} showProject={false} emptyText="No open tasks. Add the next step." />
            {done.length > 0 && (
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">{done.length} completed</summary>
                <div className="mt-3">
                  <TaskList tasks={done} projects={projects} contacts={contacts} showProject={false} />
                </div>
              </details>
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          {(project.description || project.notes) && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">About</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm">
                {project.description && <p className="whitespace-pre-wrap">{project.description}</p>}
                {project.notes && <p className="whitespace-pre-wrap text-muted-foreground">{project.notes}</p>}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Paperclip className="size-4 text-muted-foreground" aria-hidden />
                Attachments
              </CardTitle>
            </CardHeader>
            <CardContent>
              {documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No attachments. Upload a document in the{" "}
                  <Link href="/knowledge" className="underline hover:text-foreground">
                    Knowledge Base
                  </Link>{" "}
                  and link it to this project.
                </p>
              ) : (
                <ul className="grid gap-2">
                  {documents.map((d) => (
                    <li key={d.id} className="flex items-center gap-2 text-sm">
                      <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <Link href={`/knowledge/${d.id}`} className="truncate hover:underline">
                        {d.title}
                      </Link>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatBytes(d.size_bytes)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}
