"use client";

import { useState, useTransition } from "react";
import { Check, ChevronDown, Copy, Mail, Pencil, Plus, Power, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { DueDate, PriorityBadge } from "@/components/badges";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions/shared";
import { addTeamTask, assignTask, completeTeamTask, removeEmployee, saveEmployee, setEmployeeActive } from "@/lib/actions/team-tasks";
import type { TeamTask } from "@/lib/data/team-tasks";
import { PRIORITIES, PRIORITY_LABEL } from "@/lib/domain";
import type { Employee } from "@/lib/team-tasks";
import { cn } from "@/lib/utils";

export type PersonView = { employee: Employee; tasks: TeamTask[]; doneThisWeek: number; share: string };

function report(r: ActionResult<unknown>) {
  if (r.ok) toast.success(r.message ?? "Done");
  else toast.error(r.message ?? "That didn't work.");
}

export function AddWorkButton({ people, personId, label }: { people: { id: string; name: string }[]; personId?: string; label?: string }) {
  return (
    <FormDialog
      trigger={
        personId ? (
          <Button variant="ghost" size="icon-sm" aria-label={label ?? "Add work"} title={label ?? "Add work"}>
            <Plus aria-hidden />
          </Button>
        ) : (
          <Button disabled={people.length === 0}>
            <Plus aria-hidden />
            {label ?? "Add work"}
          </Button>
        )
      }
      title="Add work"
      description="Write what needs doing and pick who does it. It also shows on the Tasks page."
      action={addTeamTask}
      submitLabel="Add"
    >
      {(state) => (
        <>
          <FormField id="work-title" label="What needs doing" error={errorFor(state, "title")}>
            {(p) => <Input {...p} name="title" placeholder="Ring Meares Dental about the demo" autoComplete="off" required />}
          </FormField>
          <FormField id="work-who" label="Who does it" error={errorFor(state, "assignee_id")}>
            {(p) => (
              <NativeSelect {...p} name="assignee_id" defaultValue={personId ?? ""} required>
                <option value="" disabled>
                  Pick someone
                </option>
                {people.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            )}
          </FormField>
          <FormField id="work-details" label="Details" error={errorFor(state, "description")} hint="Optional. Phone numbers, emails, what to say.">
            {(p) => <Textarea {...p} name="description" rows={3} />}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="work-priority" label="Priority" error={errorFor(state, "priority")}>
              {(p) => (
                <NativeSelect {...p} name="priority" defaultValue="medium">
                  {PRIORITIES.map((v) => (
                    <option key={v} value={v}>
                      {PRIORITY_LABEL[v]}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField id="work-due" label="Due date" error={errorFor(state, "due_date")}>
              {(p) => <Input {...p} name="due_date" type="date" />}
            </FormField>
          </div>
        </>
      )}
    </FormDialog>
  );
}

export function EmployeeButton({ employee, label }: { employee?: Employee; label?: string }) {
  const editing = Boolean(employee);
  return (
    <FormDialog
      trigger={
        editing ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Edit ${employee!.name}`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button variant="outline">
            <UserPlus aria-hidden />
            {label ?? "Add person"}
          </Button>
        )
      }
      title={editing ? `Edit ${employee!.name}` : "Add a person"}
      description="This doesn't create a login and sends them nothing."
      action={saveEmployee.bind(null, employee?.id ?? null)}
      submitLabel={editing ? "Save" : "Add"}
    >
      {(state) => (
        <>
          <FormField id="emp-name" label="Name" error={errorFor(state, "name")}>
            {(p) => <Input {...p} name="name" defaultValue={employee?.name} placeholder="Joey Sharkey" autoComplete="off" required />}
          </FormField>
          <FormField id="emp-email" label="Email" error={errorFor(state, "email")} hint="Their ringly.ie address.">
            {(p) => <Input {...p} name="email" type="email" defaultValue={employee?.email} placeholder="joey.sharkey@ringly.ie" autoComplete="off" required />}
          </FormField>
          <FormField
            id="emp-handles"
            label="What they handle"
            error={errorFor(state, "handles")}
            hint="Optional, a note for you. For example: sales, phone calls to dental practices, the website."
          >
            {(p) => <Textarea {...p} name="handles" defaultValue={employee?.handles} rows={3} />}
          </FormField>
        </>
      )}
    </FormDialog>
  );
}

export function PersonCard({ person, choices }: { person: PersonView; choices: { id: string; name: string }[] }) {
  const e = person.employee;
  const [pending, start] = useTransition();
  const [showAll, setShowAll] = useState(false);
  const overdue = person.tasks.filter((t) => t.is_overdue).length;
  const shown = showAll ? person.tasks : person.tasks.slice(0, 8);

  return (
    <section
      aria-label={e.name}
      className={cn("flex flex-col rounded-xl border bg-card", !e.active && "opacity-70")}
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">
            {e.name}
            {!e.active && <span className="font-normal text-muted-foreground"> · off</span>}
          </h2>
          <p className="truncate text-xs text-muted-foreground">{e.email}</p>
          {e.handles && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{e.handles}</p>}
        </div>
        <div className="flex shrink-0 items-center">
          {e.active && <AddWorkButton people={choices} personId={e.id} label={`Add work for ${e.name}`} />}
          <EmployeeButton employee={e} />
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={pending}
            aria-label={e.active ? `Switch ${e.name} off` : `Switch ${e.name} on`}
            title={e.active ? "Switch off: can't be picked for new work" : "Switch on"}
            onClick={() => start(async () => report(await setEmployeeActive(e.id, !e.active)))}
          >
            <Power aria-hidden className={e.active ? "text-success" : undefined} />
          </Button>
          <ConfirmAction
            trigger={
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${e.name}`}>
                <Trash2 aria-hidden />
              </Button>
            }
            title={`Remove ${e.name}?`}
            description="Move their open tasks to someone else first. Any left stay on the Tasks page with nobody on them."
            confirmLabel="Remove"
            action={() => removeEmployee(e.id)}
          />
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 text-xs text-muted-foreground">
        <Badge variant="secondary">{person.tasks.length} open</Badge>
        {overdue > 0 && <Badge variant="destructive">{overdue} overdue</Badge>}
        <span>{person.doneThisWeek} done this week</span>
      </div>

      {person.tasks.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">Nothing on.</p>
      ) : (
        <ul className="grid gap-2 p-3">
          {shown.map((t) => (
            <TaskRow key={t.id} task={t} current={e.id} choices={choices} />
          ))}
          {person.tasks.length > 8 && (
            <li>
              <Button variant="ghost" size="sm" className="w-full" onClick={() => setShowAll((v) => !v)}>
                <ChevronDown aria-hidden className={cn(showAll && "rotate-180")} />
                {showAll ? "Show fewer" : `Show all ${person.tasks.length}`}
              </Button>
            </li>
          )}
        </ul>
      )}

      {person.tasks.length > 0 && (
        <footer className="mt-auto flex flex-wrap gap-2 border-t px-4 py-3">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              navigator.clipboard.writeText(person.share).then(
                () => toast.success(`Copied. Paste it to ${e.name.split(/\s+/)[0]} on WhatsApp.`),
                () => toast.error("Couldn't copy."),
              )
            }
          >
            <Copy aria-hidden />
            Copy for WhatsApp
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={`mailto:${e.email}?subject=${encodeURIComponent("Your Ringly tasks")}&body=${encodeURIComponent(person.share)}`}>
              <Mail aria-hidden />
              Email
            </a>
          </Button>
        </footer>
      )}
    </section>
  );
}

function TaskRow({ task: t, current, choices }: { task: TeamTask; current: string; choices: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  return (
    <li className={cn("rounded-lg border px-3 py-2", pending && "opacity-60")}>
      <div className="flex items-start gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          className="mt-0.5 shrink-0 rounded-full"
          disabled={pending}
          aria-label={`Mark "${t.title}" done`}
          title="Done"
          onClick={() => start(async () => report(await completeTeamTask(t.id)))}
        >
          <Check aria-hidden />
        </Button>
        <div className="min-w-0 flex-1">
          <button type="button" className="text-left text-sm font-medium hover:underline" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {t.title}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <PriorityBadge priority={t.priority} />
            <DueDate date={t.due_date} overdue={t.is_overdue} />
          </div>
          {open && t.description && <p className="mt-2 whitespace-pre-line text-xs text-muted-foreground">{t.description}</p>}
        </div>
      </div>
      <NativeSelect
        className="mt-2"
        aria-label={`Who does "${t.title}"`}
        value={current}
        disabled={pending}
        onChange={(ev) => start(async () => report(await assignTask(t.id, ev.target.value)))}
      >
        {!choices.some((c) => c.id === current) && <option value={current}>Someone switched off</option>}
        {choices.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </NativeSelect>
    </li>
  );
}
