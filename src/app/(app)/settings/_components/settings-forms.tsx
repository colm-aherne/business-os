"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createStage, deleteStage, moveStage, renameStage } from "@/lib/actions/crm";
import { setSignIn } from "@/lib/actions/account";
import { saveDashboardLayout, updateBusiness } from "@/lib/actions/settings";
import type { ActionResult } from "@/lib/actions/shared";
import { WIDGETS, type DashboardLayout, type WidgetId } from "@/lib/dashboard-widgets";
import type { PipelineStage } from "@/lib/domain";

// Business profile -------------------------------------------------------------

export function BusinessForm({
  business,
  displayName,
}: {
  business: { name: string; industry: string | null; description: string | null; timezone: string };
  displayName: string | null;
}) {
  const [state, action, pending] = useActionState(updateBusiness, { ok: false } as ActionResult<unknown>);
  const handled = useRef(state);
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok) toast.success(state.message ?? "Saved");
    else if (state.message && !state.fieldErrors) toast.error(state.message);
  }, [state]);
  const e = (f: string) => errorFor(state, f);

  return (
    <form action={action} noValidate className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="biz-name" label="Business name" error={e("name")}>
          {(p) => <Input {...p} name="name" defaultValue={business.name} required />}
        </FormField>
        <FormField id="biz-industry" label="Industry" error={e("industry")}>
          {(p) => <Input {...p} name="industry" defaultValue={business.industry ?? ""} />}
        </FormField>
      </div>
      <FormField id="biz-description" label="What the business does" hint="Gives the AI assistant context in Phase 3." error={e("description")}>
        {(p) => <Textarea {...p} name="description" rows={2} defaultValue={business.description ?? ""} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="biz-timezone" label="Time zone" hint="Decides what's due today and what's overdue." error={e("timezone")}>
          {(p) => <Input {...p} name="timezone" defaultValue={business.timezone} list="tz-list" autoComplete="off" />}
        </FormField>
        <FormField id="biz-owner" label="Your name" error={e("display_name")}>
          {(p) => <Input {...p} name="display_name" defaultValue={displayName ?? ""} autoComplete="name" />}
        </FormField>
      </div>
      <TimezoneList />
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save changes
        </Button>
      </div>
    </form>
  );
}

function TimezoneList() {
  const [zones, setZones] = useState<string[]>([]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setZones(Intl.supportedValuesOf("timeZone"));
  }, []);
  return (
    <datalist id="tz-list">
      {zones.map((z) => (
        <option key={z} value={z} />
      ))}
    </datalist>
  );
}

// Dashboard layout -------------------------------------------------------------

export function DashboardLayoutEditor({ initial }: { initial: DashboardLayout }) {
  const [layout, setLayout] = useState(initial);
  const [pending, start] = useTransition();

  function save(next: DashboardLayout) {
    const previous = layout;
    setLayout(next);
    start(async () => {
      const r = await saveDashboardLayout(next);
      if (!r.ok) {
        setLayout(previous);
        toast.error(r.message ?? "Couldn't save the layout.");
      }
    });
  }

  function move(id: WidgetId, delta: number) {
    const order = [...layout.order];
    const i = order.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    save({ ...layout, order });
  }

  function toggle(id: WidgetId, visible: boolean) {
    const hidden = visible ? layout.hidden.filter((h) => h !== id) : [...layout.hidden, id];
    save({ ...layout, hidden });
  }

  return (
    <ul className="divide-y rounded-lg border" aria-busy={pending}>
      {layout.order.map((id, i) => {
        const visible = !layout.hidden.includes(id);
        return (
          <li key={id} className="flex items-center gap-3 px-4 py-3">
            <Switch id={`widget-${id}`} checked={visible} onCheckedChange={(v) => toggle(id, v)} aria-describedby={`widget-${id}-desc`} />
            <label htmlFor={`widget-${id}`} className="min-w-0 flex-1 cursor-pointer">
              <span className="block text-sm font-medium">{WIDGETS[id].label}</span>
              <span id={`widget-${id}-desc`} className="block text-xs text-muted-foreground">
                {WIDGETS[id].description}
              </span>
            </label>
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${WIDGETS[id].label} up`} disabled={i === 0} onClick={() => move(id, -1)}>
              <ArrowUp aria-hidden />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Move ${WIDGETS[id].label} down`}
              disabled={i === layout.order.length - 1}
              onClick={() => move(id, 1)}
            >
              <ArrowDown aria-hidden />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

// Pipeline stages --------------------------------------------------------------

export function PipelineStagesEditor({ stages }: { stages: PipelineStage[] }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) toast.error(r.message ?? "That didn't work.");
    });

  return (
    <div className="grid gap-3">
      <ol className="divide-y rounded-lg border" aria-busy={pending}>
        {stages.map((s, i) => (
          <li key={s.id} className="flex items-center gap-2 px-4 py-2.5">
            <span className="w-5 text-xs text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-sm">
              {s.name}
              {s.is_won && <span className="ml-2 text-xs text-success">Won</span>}
              {s.is_lost && <span className="ml-2 text-xs text-muted-foreground">Lost</span>}
            </span>
            <Button size="icon-sm" variant="ghost" aria-label={`Move ${s.name} up`} disabled={i === 0 || pending} onClick={() => run(() => moveStage(s.id, "up"))}>
              <ArrowUp aria-hidden />
            </Button>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={`Move ${s.name} down`}
              disabled={i === stages.length - 1 || pending}
              onClick={() => run(() => moveStage(s.id, "down"))}
            >
              <ArrowDown aria-hidden />
            </Button>
            <FormDialog
              trigger={
                <Button size="icon-sm" variant="ghost" aria-label={`Rename ${s.name}`}>
                  <Pencil aria-hidden />
                </Button>
              }
              title="Rename stage"
              action={renameStage.bind(null, s.id)}
            >
              {(state) => (
                <FormField id={`stage-${s.id}`} label="Name" error={errorFor(state, "name")}>
                  {(p) => <Input {...p} name="name" defaultValue={s.name} autoFocus autoComplete="off" />}
                </FormField>
              )}
            </FormDialog>
            <ConfirmAction
              trigger={
                <Button size="icon-sm" variant="ghost" aria-label={`Delete ${s.name}`} className="text-muted-foreground hover:text-destructive">
                  <Trash2 aria-hidden />
                </Button>
              }
              title={`Delete the "${s.name}" stage?`}
              description="Contacts in this stage are kept and will have no stage."
              confirmLabel="Delete stage"
              action={() => deleteStage(s.id)}
            />
          </li>
        ))}
      </ol>
      <div>
        <FormDialog
          trigger={
            <Button variant="outline" size="sm">
              <Plus aria-hidden />
              Add stage
            </Button>
          }
          title="Add pipeline stage"
          description="New stages are added at the end. Move them into place afterwards."
          action={createStage}
          submitLabel="Add stage"
        >
          {(state) => (
            <FormField id="new-stage" label="Name" error={errorFor(state, "name")}>
              {(p) => <Input {...p} name="name" autoFocus autoComplete="off" />}
            </FormField>
          )}
        </FormDialog>
      </div>
    </div>
  );
}

// Sign-in on other devices -------------------------------------------------------

export function SignInForm({ email }: { email: string }) {
  const [state, action, pending] = useActionState(setSignIn, { ok: false } as ActionResult<unknown>);
  const handled = useRef(state);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok) {
      toast.success(state.message ?? "Saved");
      // Don't leave the password sitting in the form.
      form.current?.querySelectorAll<HTMLInputElement>("input[type=password]").forEach((i) => (i.value = ""));
    } else if (state.message && !state.fieldErrors) toast.error(state.message);
  }, [state]);
  const e = (f: string) => errorFor(state, f);

  return (
    <form ref={form} action={action} noValidate className="grid gap-4">
      <FormField id="signin-email" label="Email to sign in with" hint="Any address you like. No email is sent to it." error={e("email")}>
        {(p) => <Input {...p} name="email" type="email" defaultValue={email} autoComplete="username" />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="signin-password" label="New password" hint="At least 12 characters." error={e("password")}>
          {(p) => <Input {...p} name="password" type="password" autoComplete="new-password" />}
        </FormField>
        <FormField id="signin-confirm" label="Same password again" error={e("confirm")}>
          {(p) => <Input {...p} name="confirm" type="password" autoComplete="new-password" />}
        </FormField>
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Save sign-in
        </Button>
      </div>
    </form>
  );
}
