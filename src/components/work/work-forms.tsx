"use client";

import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/actions/shared";
import { createProject, createTask, updateProject, updateTask } from "@/lib/actions/work";
import {
  PRIORITIES,
  PRIORITY_LABEL,
  PROJECT_STATUSES,
  PROJECT_STATUS_LABEL,
  TASK_STATUSES,
  TASK_STATUS_LABEL,
  type Project,
  type Task,
} from "@/lib/domain";

export type Option = { id: string; label: string };

function OptionSelect({
  name,
  options,
  defaultValue,
  emptyLabel,
  ...p
}: {
  name: string;
  options: Option[];
  defaultValue?: string | null;
  emptyLabel: string;
  id: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  return (
    <NativeSelect {...p} name={name} defaultValue={defaultValue ?? ""}>
      <option value="">{emptyLabel}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </NativeSelect>
  );
}

// Tasks ------------------------------------------------------------------------

function TaskFields({
  state,
  task,
  projects,
  contacts,
  defaults,
}: {
  state: ActionResult<unknown>;
  task?: Task;
  projects: Option[];
  contacts: Option[];
  defaults?: Partial<Pick<Task, "project_id" | "contact_id" | "status" | "due_date">>;
}) {
  const e = (f: string) => errorFor(state, f);
  return (
    <div className="grid gap-4">
      <FormField id="task-title" label="Title" error={e("title")}>
        {(p) => <Input {...p} name="title" defaultValue={task?.title ?? ""} autoFocus autoComplete="off" />}
      </FormField>
      <FormField id="task-description" label="Description" error={e("description")}>
        {(p) => <Textarea {...p} name="description" rows={3} defaultValue={task?.description ?? ""} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="task-status" label="Status" error={e("status")}>
          {(p) => (
            <NativeSelect {...p} name="status" defaultValue={task?.status ?? defaults?.status ?? "todo"}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="task-priority" label="Priority" error={e("priority")}>
          {(p) => (
            <NativeSelect {...p} name="priority" defaultValue={task?.priority ?? "medium"}>
              {PRIORITIES.map((s) => (
                <option key={s} value={s}>
                  {PRIORITY_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="task-due" label="Due date" error={e("due_date")}>
          {(p) => <Input {...p} name="due_date" type="date" defaultValue={task?.due_date ?? defaults?.due_date ?? ""} />}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="task-project" label="Project" error={e("project_id")}>
          {(p) => (
            <OptionSelect
              {...p}
              name="project_id"
              options={projects}
              defaultValue={task?.project_id ?? defaults?.project_id}
              emptyLabel="No project"
            />
          )}
        </FormField>
        <FormField id="task-contact" label="Contact" error={e("contact_id")}>
          {(p) => (
            <OptionSelect
              {...p}
              name="contact_id"
              options={contacts}
              defaultValue={task?.contact_id ?? defaults?.contact_id}
              emptyLabel="No contact"
            />
          )}
        </FormField>
      </div>
    </div>
  );
}

export function NewTaskButton({
  projects,
  contacts,
  defaults,
  label = "New task",
  variant = "default",
  size = "default",
}: {
  projects: Option[];
  contacts: Option[];
  defaults?: Partial<Pick<Task, "project_id" | "contact_id" | "status" | "due_date">>;
  label?: string;
  variant?: "default" | "outline" | "ghost";
  size?: "default" | "sm";
}) {
  return (
    <FormDialog
      trigger={
        <Button variant={variant} size={size}>
          <Plus aria-hidden />
          {label}
        </Button>
      }
      title="New task"
      action={createTask}
      submitLabel="Create task"
    >
      {(state) => <TaskFields state={state} projects={projects} contacts={contacts} defaults={defaults} />}
    </FormDialog>
  );
}

export function EditTaskDialog({
  task,
  projects,
  contacts,
  open,
  onOpenChange,
}: {
  task: Task;
  projects: Option[];
  contacts: Option[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <FormDialog title="Edit task" action={updateTask.bind(null, task.id)} open={open} onOpenChange={onOpenChange}>
      {(state) => <TaskFields state={state} task={task} projects={projects} contacts={contacts} />}
    </FormDialog>
  );
}

// Projects ---------------------------------------------------------------------

function ProjectFields({ state, project, contacts, defaultContactId }: { state: ActionResult<unknown>; project?: Project; contacts: Option[]; defaultContactId?: string }) {
  const e = (f: string) => errorFor(state, f);
  return (
    <div className="grid max-h-[60vh] gap-4 overflow-y-auto px-0.5 pb-1">
      <FormField id="project-name" label="Name" error={e("name")}>
        {(p) => <Input {...p} name="name" defaultValue={project?.name ?? ""} autoFocus autoComplete="off" />}
      </FormField>
      <FormField id="project-description" label="Description" error={e("description")}>
        {(p) => <Textarea {...p} name="description" rows={2} defaultValue={project?.description ?? ""} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="project-status" label="Status" error={e("status")}>
          {(p) => (
            <NativeSelect {...p} name="status" defaultValue={project?.status ?? "planning"}>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {PROJECT_STATUS_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="project-priority" label="Priority" error={e("priority")}>
          {(p) => (
            <NativeSelect {...p} name="priority" defaultValue={project?.priority ?? "medium"}>
              {PRIORITIES.map((s) => (
                <option key={s} value={s}>
                  {PRIORITY_LABEL[s]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="project-start" label="Start date" error={e("start_date")}>
          {(p) => <Input {...p} name="start_date" type="date" defaultValue={project?.start_date ?? ""} />}
        </FormField>
        <FormField id="project-deadline" label="Deadline" error={e("deadline")}>
          {(p) => <Input {...p} name="deadline" type="date" defaultValue={project?.deadline ?? ""} />}
        </FormField>
      </div>
      <FormField id="project-contact" label="Customer" error={e("contact_id")}>
        {(p) => (
          <OptionSelect
            {...p}
            name="contact_id"
            options={contacts}
            defaultValue={project?.contact_id ?? defaultContactId}
            emptyLabel="No customer"
          />
        )}
      </FormField>
      <FormField id="project-notes" label="Notes" error={e("notes")}>
        {(p) => <Textarea {...p} name="notes" rows={3} defaultValue={project?.notes ?? ""} />}
      </FormField>
    </div>
  );
}

export function NewProjectButton({
  contacts,
  defaultContactId,
  label = "New project",
  variant = "default",
  size = "default",
}: {
  contacts: Option[];
  defaultContactId?: string;
  label?: string;
  variant?: "default" | "outline";
  size?: "default" | "sm";
}) {
  const router = useRouter();
  return (
    <FormDialog
      trigger={
        <Button variant={variant} size={size}>
          <Plus aria-hidden />
          {label}
        </Button>
      }
      title="New project"
      action={async (prev, fd) => {
        const result = await createProject(prev, fd);
        if (result.ok && result.data) router.push(`/projects/${result.data.id}`);
        return result;
      }}
      submitLabel="Create project"
    >
      {(state) => <ProjectFields state={state} contacts={contacts} defaultContactId={defaultContactId} />}
    </FormDialog>
  );
}

export function EditProjectButton({ project, contacts }: { project: Project; contacts: Option[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Pencil aria-hidden />
          Edit
        </Button>
      }
      title="Edit project"
      action={updateProject.bind(null, project.id)}
    >
      {(state) => <ProjectFields state={state} project={project} contacts={contacts} />}
    </FormDialog>
  );
}
