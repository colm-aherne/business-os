"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TaskListItem } from "./task-list";
import { EditTaskDialog, type Option } from "./work-forms";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function addMonths(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** Month grid of tasks by due date. Weeks start on Monday. */
export function TaskCalendar({
  month,
  today,
  tasks,
  projects,
  contacts,
  baseHref,
}: {
  month: string; // YYYY-MM
  today: string; // YYYY-MM-DD
  tasks: TaskListItem[];
  projects: Option[];
  contacts: Option[];
  /** Current URL without the month param, e.g. "/projects/tasks?view=calendar". */
  baseHref: string;
}) {
  const hrefFor = (target: string | null) =>
    target ? `${baseHref}${baseHref.includes("?") ? "&" : "?"}month=${target}` : baseHref;
  const [editing, setEditing] = useState<TaskListItem | null>(null);
  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday = 0
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((offset + daysInMonth) / 7) * 7;

  const byDate = new Map<string, TaskListItem[]>();
  for (const t of tasks) {
    if (!t.due_date) continue;
    const list = byDate.get(t.due_date) ?? [];
    list.push(t);
    byDate.set(t.due_date, list);
  }

  const title = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(first);

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-medium">{title}</h2>
        <div className="ml-auto flex items-center gap-1">
          <Button asChild variant="outline" size="sm">
            <Link href={hrefFor(null)}>Today</Link>
          </Button>
          <Button asChild variant="ghost" size="icon-sm" aria-label="Previous month">
            <Link href={hrefFor(addMonths(month, -1))}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="icon-sm" aria-label="Next month">
            <Link href={hrefFor(addMonths(month, 1))}>
              <ChevronRight aria-hidden />
            </Link>
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="grid min-w-[44rem] grid-cols-7 overflow-hidden rounded-xl border" role="grid" aria-label={title}>
          {WEEKDAYS.map((d) => (
            <div key={d} role="columnheader" className="border-b bg-card px-2 py-1.5 text-xs font-medium text-muted-foreground">
              {d}
            </div>
          ))}
          {Array.from({ length: cells }, (_, i) => {
            const day = i - offset + 1;
            const inMonth = day >= 1 && day <= daysInMonth;
            const date = inMonth ? `${month}-${String(day).padStart(2, "0")}` : null;
            const items = date ? (byDate.get(date) ?? []) : [];
            const isToday = date === today;
            return (
              <div
                key={i}
                role="gridcell"
                aria-label={date ?? undefined}
                className={cn(
                  "min-h-28 border-b border-l p-1.5 [&:nth-child(7n+1)]:border-l-0",
                  !inMonth && "bg-muted/20",
                )}
              >
                {inMonth && (
                  <>
                    <span
                      className={cn(
                        "inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums text-muted-foreground",
                        isToday && "bg-primary font-medium text-primary-foreground",
                      )}
                    >
                      {day}
                    </span>
                    <ul className="mt-1 grid gap-1">
                      {items.slice(0, 4).map((t) => (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => setEditing(t)}
                            className={cn(
                              "w-full truncate rounded px-1.5 py-0.5 text-left text-xs transition-colors hover:bg-accent",
                              t.status === "completed"
                                ? "text-muted-foreground line-through"
                                : t.is_overdue
                                  ? "bg-warning/10 text-warning"
                                  : "bg-secondary",
                            )}
                            title={t.title}
                          >
                            {t.title}
                          </button>
                        </li>
                      ))}
                      {items.length > 4 && <li className="px-1.5 text-xs text-muted-foreground">+{items.length - 4} more</li>}
                    </ul>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {editing && (
        <EditTaskDialog task={editing} projects={projects} contacts={contacts} open onOpenChange={(o) => !o && setEditing(null)} />
      )}
    </div>
  );
}
