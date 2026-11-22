"use client";

import { useState, useTransition } from "react";
import { Archive, ArchiveRestore, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { deleteProject, setProjectArchived } from "@/lib/actions/work";

export function ArchiveProjectButton({ projectId, archived }: { projectId: string; archived: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await setProjectArchived(projectId, !archived);
          if (r.ok) toast.success(r.message ?? "Saved");
          else toast.error(r.message ?? "Couldn't update the project.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
      {archived ? "Restore" : "Archive"}
    </Button>
  );
}

export function DeleteProjectButton({ projectId, name, taskCount }: { projectId: string; name: string; taskCount: number }) {
  const [withTasks, setWithTasks] = useState(true);
  return (
    <ConfirmAction
      trigger={
        <Button variant="destructive" aria-label={`Delete ${name}`}>
          <Trash2 aria-hidden />
          <span className="hidden sm:inline">Delete</span>
        </Button>
      }
      title={`Delete "${name}"?`}
      description={
        <span className="grid gap-3">
          <span>This permanently deletes the project. Attached documents stay in the Knowledge Base.</span>
          {taskCount > 0 && (
            <span className="flex items-center gap-2 text-foreground">
              <Checkbox id="delete-tasks" checked={withTasks} onCheckedChange={(v) => setWithTasks(v === true)} />
              <Label htmlFor="delete-tasks" className="font-normal">
                Also delete its {taskCount} {taskCount === 1 ? "task" : "tasks"}
              </Label>
            </span>
          )}
        </span>
      }
      confirmLabel="Delete project"
      action={() => deleteProject(projectId, taskCount > 0 && withTasks)}
    />
  );
}
