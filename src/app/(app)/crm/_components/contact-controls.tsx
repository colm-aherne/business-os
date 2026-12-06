"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, CalendarClock, Loader2, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteContact,
  deleteInteraction,
  logInteraction,
  setContactArchived,
  setContactStage,
  setFollowUp,
} from "@/lib/actions/crm";
import type { ActionResult } from "@/lib/actions/shared";
import { INTERACTION_TYPES, INTERACTION_TYPE_LABEL, type PipelineStage } from "@/lib/domain";

export function StageSelect({ contactId, stageId, stages, canSell = false }: { contactId: string; stageId: string | null; stages: PipelineStage[]; canSell?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(stageId ?? "");
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <NativeSelect
        aria-label="Pipeline stage"
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          const previous = value;
          setValue(next);
          start(async () => {
            const r = await setContactStage(contactId, next || null);
            if (!r.ok) {
              setValue(previous);
              toast.error(r.message ?? "Couldn't change the stage.");
            } else if (canSell && stages.find((s) => s.id === next)?.is_won) {
              toast.success("Won! Record what they bought so it counts in Growth.", {
                action: { label: "Record sale", onClick: () => router.push(`/crm/${contactId}?sale=1`) },
                duration: 10000,
              });
            } else toast.success("Stage updated");
          });
        }}
        className="min-w-44"
      >
        <option value="">No stage</option>
        {stages.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </NativeSelect>
      {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
    </div>
  );
}

export function ArchiveContactButton({ contactId, archived }: { contactId: string; archived: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await setContactArchived(contactId, !archived);
          if (r.ok) toast.success(r.message ?? "Saved");
          else toast.error(r.message ?? "Couldn't update the contact.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
      {archived ? "Restore" : "Archive"}
    </Button>
  );
}

export function DeleteContactButton({ contactId, name }: { contactId: string; name: string }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="destructive" aria-label={`Delete ${name}`}>
          <Trash2 aria-hidden />
          <span className="hidden sm:inline">Delete</span>
        </Button>
      }
      title={`Delete ${name}?`}
      description="This permanently deletes the contact and their interaction history. Linked projects and tasks are kept but unlinked. To hide the contact without losing history, archive it instead."
      confirmLabel="Delete contact"
      action={() => deleteContact(contactId)}
    />
  );
}

export function FollowUpControl({ contactId, date, due }: { contactId: string; date: string | null; due: boolean }) {
  const [value, setValue] = useState(date ?? "");
  const [pending, start] = useTransition();

  function save(next: string | null) {
    start(async () => {
      const r = await setFollowUp(contactId, next);
      if (r.ok) toast.success(r.message ?? "Saved");
      else toast.error(r.message ?? "Couldn't save the follow-up.");
      if (next === null) setValue("");
    });
  }

  return (
    <div className="grid gap-2">
      {date && due && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-warning">
          <CalendarClock className="size-4" aria-hidden />
          Follow-up due
        </p>
      )}
      <div className="flex items-center gap-2">
        <Input
          type="date"
          aria-label="Next follow-up date"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-auto"
        />
        <Button size="sm" variant="outline" disabled={pending || !value || value === date} onClick={() => save(value)}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save
        </Button>
        {date && (
          <Button size="icon-sm" variant="ghost" aria-label="Clear follow-up" disabled={pending} onClick={() => save(null)}>
            <X aria-hidden />
          </Button>
        )}
      </div>
    </div>
  );
}

export function InteractionForm({ contactId, today }: { contactId: string; today: string }) {
  const [state, action, pending] = useActionState(logInteraction.bind(null, contactId), { ok: false } as ActionResult<unknown>);
  const formRef = useRef<HTMLFormElement>(null);
  const handled = useRef(state);

  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok) {
      toast.success(state.message ?? "Logged");
      formRef.current?.reset();
    } else if (state.message && !state.fieldErrors) {
      toast.error(state.message);
    }
  }, [state]);

  const e = (f: string) => errorFor(state, f);

  return (
    <form ref={formRef} action={action} noValidate className="grid gap-3 rounded-lg border bg-background/50 p-3">
      <FormField id="interaction-description" label="What happened?" error={e("description")}>
        {(p) => (
          <Textarea {...p} name="description" rows={2} placeholder="e.g. Intro call. Interested in the spring package." />
        )}
      </FormField>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end">
        <FormField id="interaction-type" label="Type" error={e("type")}>
          {(p) => (
            <NativeSelect {...p} name="type" defaultValue="call">
              {INTERACTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {INTERACTION_TYPE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="interaction-date" label="Date" error={e("occurred_on")}>
          {(p) => <Input {...p} name="occurred_on" type="date" defaultValue={today} max={today} />}
        </FormField>
        <FormField id="interaction-follow-up" label="Follow up on" error={e("next_follow_up")}>
          {(p) => <Input {...p} name="next_follow_up" type="date" min={today} />}
        </FormField>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Log
        </Button>
      </div>
    </form>
  );
}

export function DeleteInteractionButton({ id }: { id: string }) {
  return (
    <ConfirmAction
      trigger={
        <Button size="icon-xs" variant="ghost" aria-label="Delete interaction" className="text-muted-foreground">
          <Trash2 aria-hidden />
        </Button>
      }
      title="Delete this interaction?"
      description="It will be removed from the contact's history. This can't be undone."
      action={() => deleteInteraction(id)}
    />
  );
}
