"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Check, Copy, Link2, Loader2, Mail, UserMinus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { changeRole, inviteMember, newSetupLink, removeMember, type SetupLink, type TeamRole } from "@/lib/actions/team";
import type { ActionResult } from "@/lib/actions/shared";
import type { BusinessRole } from "@/lib/auth/dal";
import type { TeamPerson } from "@/lib/data/team";

const ROLE_LABEL: Record<BusinessRole, string> = { owner: "Owner", admin: "Admin", member: "Member" };
const ROLE_HELP: Record<TeamRole, string> = {
  admin: "Everything except deleting the business: Outreach, Socials, Applications, Analytics, settings and the team.",
  member: "CRM, projects, tasks, the knowledge base and their own AI conversations. Not Outreach, Socials, Applications, Analytics or settings.",
};

export function TeamPanel({ people, me, canManage, businessName }: { people: TeamPerson[]; me: string; canManage: boolean; businessName: string }) {
  const [link, setLink] = useState<SetupLink | null>(null);
  return (
    <div className="grid gap-6">
      <ul className="divide-y rounded-lg border" aria-label="Team">
        {people.map((p) => (
          <PersonRow key={p.userId} person={p} me={me} canManage={canManage} onLink={setLink} />
        ))}
      </ul>
      {link && <SetupLinkBox link={link} businessName={businessName} onClose={() => setLink(null)} />}
      {canManage ? (
        <InviteForm onInvited={setLink} />
      ) : (
        <p className="text-sm text-muted-foreground">The owner and admins add people to the team.</p>
      )}
    </div>
  );
}

function PersonRow({ person: p, me, canManage, onLink }: { person: TeamPerson; me: string; canManage: boolean; onLink: (l: SetupLink) => void }) {
  const [pending, start] = useTransition();
  const editable = canManage && p.role !== "owner" && p.userId !== me;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {p.name || p.email}
          {p.userId === me && <span className="font-normal text-muted-foreground"> (you)</span>}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {p.name ? p.email : null}
          {p.active === false && <span className="text-warning">{p.name ? " · " : ""}hasn&apos;t set up their account yet</span>}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {editable ? (
          <select
            aria-label={`Role for ${p.name || p.email}`}
            className="h-8 rounded-md border bg-background px-2 text-sm"
            value={p.role}
            disabled={pending}
            onChange={(e) =>
              start(async () => {
                const r = await changeRole(p.userId, e.target.value as TeamRole);
                if (r.ok) toast.success(r.message ?? "Saved");
                else toast.error(r.message ?? "That didn't work.");
              })
            }
          >
            <option value="admin">Admin</option>
            <option value="member">Member</option>
          </select>
        ) : (
          <Badge variant="outline" className="text-muted-foreground">
            {ROLE_LABEL[p.role]}
          </Badge>
        )}
        {editable && (
          <>
            <Button
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await newSetupLink(p.userId);
                  if (r.ok && r.data) onLink(r.data);
                  else toast.error(r.message ?? "Couldn't make a link.");
                })
              }
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Link2 className="size-3.5" aria-hidden />}
              New link
            </Button>
            <ConfirmAction
              trigger={
                <Button variant="ghost" size="sm" disabled={pending} aria-label={`Remove ${p.name || p.email}`}>
                  <UserMinus className="size-3.5" aria-hidden />
                  Remove
                </Button>
              }
              title={`Remove ${p.name || p.email}?`}
              description="They lose access straight away and can't sign in any more. What they added (contacts, tasks, notes) stays."
              confirmLabel="Remove"
              action={() => removeMember(p.userId)}
            />
          </>
        )}
      </div>
    </li>
  );
}

function InviteForm({ onInvited }: { onInvited: (l: SetupLink) => void }) {
  const [state, action, pending] = useActionState(inviteMember, { ok: false } as ActionResult<SetupLink>);
  const [role, setRole] = useState<TeamRole>("member");
  const handled = useRef(state);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.ok && state.data) {
      toast.success(state.message ?? "Invited");
      onInvited(state.data);
      form.current?.reset();
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRole("member");
    } else if (!state.ok && state.message && !state.fieldErrors) toast.error(state.message);
  }, [state, onInvited]);
  const e = (f: string) => errorFor(state as ActionResult<unknown>, f);

  return (
    <form ref={form} action={action} noValidate className="grid gap-4 rounded-lg border border-dashed p-4">
      <p className="flex items-center gap-2 text-sm font-medium">
        <UserPlus className="size-4" aria-hidden />
        Add someone
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="invite-email" label="Their email" hint="They sign in with this." error={e("email")}>
          {(p) => <Input {...p} name="email" type="email" autoComplete="off" required />}
        </FormField>
        <FormField id="invite-name" label="Their name" hint="Optional; they can change it." error={e("name")}>
          {(p) => <Input {...p} name="name" autoComplete="off" />}
        </FormField>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Role</legend>
        {(["member", "admin"] as TeamRole[]).map((r) => (
          <label key={r} className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm has-[:checked]:border-primary">
            <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-0.5" />
            <span>
              <span className="font-medium">{ROLE_LABEL[r]}</span>
              <span className="block text-xs text-muted-foreground">{ROLE_HELP[r]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          Add and make their setup link
        </Button>
      </div>
    </form>
  );
}

function SetupLinkBox({ link, businessName, onClose }: { link: SetupLink; businessName: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const subject = `You're invited to ${businessName} on Ringly Manager`;
  const body = `Hi,\n\nI've added you to ${businessName} on Ringly Manager. Open this link to set up your account and choose a password:\n\n${link.link}\n\nThe link works once and expires after about an hour; if it has, ask me for a new one.\n`;
  return (
    <div role="status" className="grid gap-3 rounded-lg border border-ai/40 bg-ai-muted p-4">
      <div>
        <p className="text-sm font-medium">Setup link for {link.email}</p>
        <p className="text-xs text-muted-foreground">
          Send it to them yourself. It signs them in once so they can choose a password, and it expires after about an hour. Anyone with the
          link can use it, so send it only to them.
        </p>
      </div>
      <Input readOnly value={link.link} onFocus={(e) => e.currentTarget.select()} aria-label="Setup link" className="font-mono text-xs" />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(link.link);
            setCopied(true);
            toast.success("Copied");
          }}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          Copy link
        </Button>
        <Button size="sm" variant="outline" asChild>
          <a href={`mailto:${encodeURIComponent(link.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
            <Mail className="size-3.5" aria-hidden />
            Email it
          </a>
        </Button>
        <Button size="sm" variant="ghost" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  );
}
