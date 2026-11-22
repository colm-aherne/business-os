"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { DueDate, PriorityBadge } from "@/components/badges";
import { NativeSelect } from "@/components/native-select";
import { moveTask } from "@/lib/actions/work";
import { TASK_STATUSES, TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domain";
import { cn } from "@/lib/utils";
import type { TaskListItem } from "./task-list";
import { EditTaskDialog, type Option } from "./work-forms";

type Move = { id: string; status: TaskStatus; position: number };

/**
 * Kanban board for tasks. Drag a card onto a column (goes to the bottom) or
 * onto another card (goes above it). Each card also has a status menu for
 * keyboard and touch users.
 */
export function TaskBoard({ tasks, projects, contacts }: { tasks: TaskListItem[]; projects: Option[]; contacts: Option[] }) {
  const [optimistic, apply] = useOptimistic(tasks, (state, m: Move) =>
    state.map((t) => (t.id === m.id ? { ...t, status: m.status, position: m.position, is_overdue: m.status === "completed" ? false : t.is_overdue } : t)),
  );
  const [, start] = useTransition();
  const [over, setOver] = useState<string | null>(null);
  const [editing, setEditing] = useState<TaskListItem | null>(null);

  const columns = TASK_STATUSES.map((status) => ({
    status,
    items: optimistic.filter((t) => t.status === status).sort((a, b) => a.position - b.position),
  }));

  function commit(id: string, status: TaskStatus, position: number) {
    start(async () => {
      apply({ id, status, position });
      const r = await moveTask(id, status, position);
      if (!r.ok) toast.error(r.message ?? "Couldn't move the task.");
    });
  }

  function dropAt(id: string, status: TaskStatus, beforeId: string | null) {
    const col = columns.find((c) => c.status === status)!.items.filter((t) => t.id !== id);
    let position: number;
    if (beforeId) {
      const idx = col.findIndex((t) => t.id === beforeId);
      const next = col[idx]?.position ?? 0;
      const prev = idx > 0 ? col[idx - 1].position : next - 2;
      position = (prev + next) / 2;
    } else {
      position = col.length ? col[col.length - 1].position + 1 : 0;
    }
    commit(id, status, position);
  }

  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
        <div className="grid min-w-[56rem] grid-cols-4 gap-3">
          {columns.map(({ status, items }) => (
            <section
              key={status}
              aria-label={`${TASK_STATUS_LABEL[status]}, ${items.length} tasks`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(status);
              }}
              onDragLeave={() => setOver((s) => (s === status ? null : s))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/task-id");
                if (id) dropAt(id, status, null);
              }}
              className={cn("flex flex-col rounded-xl border bg-card/60 transition-colors", over === status && "border-ai/50 bg-ai-muted")}
            >
              <header className="flex items-center justify-between px-3 py-2.5">
                <h3 className={cn("text-sm font-medium", status === "completed" && "text-success")}>{TASK_STATUS_LABEL[status]}</h3>
                <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
              </header>
              <ul className="grid min-h-32 content-start gap-2 px-2 pb-2">
                {items.map((t) => (
                  <li
                    key={t.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/task-id", t.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setOver(null);
                      const id = e.dataTransfer.getData("text/task-id");
                      if (id && id !== t.id) dropAt(id, status, t.id);
                    }}
                    className="cursor-grab rounded-lg border bg-background p-3 active:cursor-grabbing"
                  >
                    <button
                      type="button"
                      onClick={() => setEditing(t)}
                      className={cn("text-left text-sm font-medium hover:underline", status === "completed" && "text-muted-foreground line-through")}
                    >
                      {t.title}
                    </button>
                    {(t.project_name || t.contact_name) && (
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {t.project_id && t.project_name ? (
                          <Link href={`/projects/${t.project_id}`} className="hover:text-foreground hover:underline">
                            {t.project_name}
                          </Link>
                        ) : null}
                        {t.project_name && t.contact_name ? " · " : null}
                        {t.contact_name}
                      </p>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-2 text-xs">
                      <PriorityBadge priority={t.priority} />
                      <DueDate date={t.due_date} overdue={t.is_overdue} />
                    </div>
                    <NativeSelect
                      aria-label={`Status of "${t.title}"`}
                      value={t.status}
                      onChange={(e) => dropAt(t.id, e.target.value as TaskStatus, null)}
                      className="mt-2 [&_select]:h-7 [&_select]:text-xs"
                    >
                      {TASK_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {TASK_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </NativeSelect>
                  </li>
                ))}
                {items.length === 0 && (
                  <li className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">Drop tasks here</li>
                )}
              </ul>
            </section>
          ))}
        </div>
      </div>
      {editing && (
        <EditTaskDialog
          task={editing}
          projects={projects}
          contacts={contacts}
          open={!!editing}
          onOpenChange={(o) => !o && setEditing(null)}
        />
      )}
    </>
  );
}
