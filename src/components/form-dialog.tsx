"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { ActionResult } from "@/lib/actions/shared";
import { cn } from "@/lib/utils";

type FormAction = (prev: ActionResult<unknown>, formData: FormData) => Promise<ActionResult<unknown>>;

/**
 * A dialog wrapping a form bound to a Server Action. It closes and toasts only
 * after the action reports a confirmed success.
 */
export function FormDialog({
  trigger,
  title,
  description,
  action,
  submitLabel = "Save",
  successMessage,
  className,
  open: controlledOpen,
  onOpenChange,
  children,
}: {
  trigger?: React.ReactNode;
  title: string;
  description?: string;
  action: FormAction;
  submitLabel?: string;
  successMessage?: string;
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: (state: ActionResult<unknown>) => React.ReactNode;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = onOpenChange ?? setUncontrolledOpen;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className={cn("sm:max-w-lg", className)}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {/* Remount the form each time the dialog opens so state starts clean. */}
        {open && (
          <DialogForm
            action={action}
            submitLabel={submitLabel}
            successMessage={successMessage}
            onDone={() => setOpen(false)}
          >
            {children}
          </DialogForm>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DialogForm({
  action,
  submitLabel,
  successMessage,
  onDone,
  children,
}: {
  action: FormAction;
  submitLabel: string;
  successMessage?: string;
  onDone: () => void;
  children: (state: ActionResult<unknown>) => React.ReactNode;
}) {
  const [state, formAction, pending] = useActionState(action, { ok: false } as ActionResult<unknown>);
  const handled = useRef<ActionResult<unknown> | null>(null);

  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok) {
      toast.success(state.message ?? successMessage ?? "Saved");
      onDone();
    }
  }, [state, successMessage, onDone]);

  return (
    <form action={formAction} noValidate className="grid gap-4">
      {!state.ok && state.message && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {state.message}
        </p>
      )}
      {children(state)}
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Field error lookup that tolerates the success branch of ActionResult. */
export function errorFor(state: ActionResult<unknown>, field: string): string | undefined {
  return state.ok ? undefined : state.fieldErrors?.[field];
}
