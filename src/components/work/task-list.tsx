"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DueDate, PriorityBadge, TaskStatusBadge } from "@/components/badges";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteTask, moveTask } from "@/lib/actions/work";
import { TASK_STATUSES, TASK_STATUS_LABEL, type TaskOverview, type TaskStatus } from "@/lib/domain";
import { cn } from "@/lib/utils";
import { EditTaskDialog, type Option } from "./work-forms";

export type TaskListItem = TaskOverview & { project_name?: string | null; contact_name?: string | null };

/** Task rows with a completion checkbox, status menu, edit and delete. */
export function TaskList({
  tasks,
  projects,
  contacts,
  showProject = true,
  showContact = true,
  emptyText = "No tasks.",
}: {
  tasks: TaskListItem[];
  projects: Option[];
  contacts: Option[];
  showProject?: boolean;
  showContact?: boolean;
  emptyText?: string;
}) {
  const [optimistic, setOptimistic] = useOptimistic(tasks, (state, u: { id: string; status: TaskStatus }) =>
    state.map((t) => (t.id === u.id ? { ...t, status: u.status, is_overdue: u.status === "completed" ? false : t.is_overdue } : t)),
  );
  const [, start] = useTransition();

  function setStatus(id: string, status: TaskStatus) {
    start(async () => {
      setOptimistic({ id, status });
      const r = await moveTask(id, status);
      if (!r.ok) toast.error(r.message ?? "Couldn't update the task.");
      else if (status === "completed") toast.success("Task completed");
    });
  }

  if (optimistic.length === 0) {
    return <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{emptyText}</p>;
  }

  return (
    <ul className="divide-y rounded-xl border">
      {optimistic.map((t) => (
        <TaskRowItem
          key={t.id}
          task={t}
          projects={projects}
          contacts={contacts}
          showProject={showProject}
          showContact={showContact}
          onStatus={(s) => setStatus(t.id, s)}
        />
      ))}
    </ul>
  );
}

function TaskRowItem({
  task,
  projects,
  contacts,
  showProject,
  showContact,
  onStatus,
}: {
  task: TaskListItem;
  projects: Option[];
  contacts: Option[];
  showProject: boolean;
  showContact: boolean;
  onStatus: (s: TaskStatus) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const done = task.status === "completed";
  const checkboxId = `task-${task.id}`;

  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <Checkbox
        id={checkboxId}
        checked={done}
        onCheckedChange={(v) => onStatus(v ? "completed" : "todo")}
        className="mt-0.5"
        aria-label={done ? `Mark "${task.title}" as not done` : `Mark "${task.title}" as done`}
      />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={cn("text-left text-sm font-medium hover:underline", done && "text-muted-foreground line-through")}
        >
          {task.title}
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <DueDate date={task.due_date} overdue={task.is_overdue} />
          {showProject && task.project_id && task.project_name && (
            <Link href={`/projects/${task.project_id}`} className="hover:text-foreground hover:underline">
              {task.project_name}
            </Link>
          )}
          {showContact && task.contact_id && task.contact_name && (
            <Link href={`/crm/${task.contact_id}`} className="hover:text-foreground hover:underline">
              {task.contact_name}
            </Link>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden sm:inline-flex">
          <PriorityBadge priority={task.priority} />
        </span>
        <span className="hidden md:inline-flex">
          <TaskStatusBadge status={task.status} />
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={`Actions for "${task.title}"`}>
              <MoreHorizontal aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => setEditing(true)}>
              <Pencil aria-hidden />
              Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Status</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={task.status} onValueChange={(v) => onStatus(v as TaskStatus)}>
              {TASK_STATUSES.map((s) => (
                <DropdownMenuRadioItem key={s} value={s}>
                  {TASK_STATUS_LABEL[s]}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
              <Trash2 aria-hidden />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ConfirmAction
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete "${task.title}"?`}
        description="This permanently deletes the task. This can't be undone."
        action={() => deleteTask(task.id)}
      />
      {editing && (
        <EditTaskDialog task={task} projects={projects} contacts={contacts} open={editing} onOpenChange={setEditing} />
      )}
    </li>
  );
}
