"use client";

import { Pencil, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createContact, updateContact } from "@/lib/actions/crm";
import type { ActionResult } from "@/lib/actions/shared";
import {
  CONTACT_TYPES,
  CONTACT_TYPE_LABEL,
  PRIORITIES,
  PRIORITY_LABEL,
  type Contact,
  type PipelineStage,
} from "@/lib/domain";

function ContactFields({
  state,
  stages,
  contact,
}: {
  state: ActionResult<unknown>;
  stages: PipelineStage[];
  contact?: Contact;
}) {
  const e = (f: string) => errorFor(state, f);
  const defaultStage = contact ? (contact.stage_id ?? "") : (stages[0]?.id ?? "");
  return (
    <div className="grid max-h-[60vh] gap-4 overflow-y-auto px-0.5 pb-1">
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="first_name" label="First name" error={e("first_name")}>
          {(p) => <Input {...p} name="first_name" defaultValue={contact?.first_name ?? ""} autoFocus autoComplete="off" />}
        </FormField>
        <FormField id="last_name" label="Last name" error={e("last_name")}>
          {(p) => <Input {...p} name="last_name" defaultValue={contact?.last_name ?? ""} autoComplete="off" />}
        </FormField>
      </div>
      <FormField id="company" label="Company" error={e("company")}>
        {(p) => <Input {...p} name="company" defaultValue={contact?.company ?? ""} autoComplete="off" />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="email" label="Email" error={e("email")}>
          {(p) => <Input {...p} name="email" type="email" defaultValue={contact?.email ?? ""} autoComplete="off" />}
        </FormField>
        <FormField id="phone" label="Phone" error={e("phone")}>
          {(p) => <Input {...p} name="phone" type="tel" defaultValue={contact?.phone ?? ""} autoComplete="off" />}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <FormField id="contact_type" label="Type" error={e("contact_type")}>
          {(p) => (
            <NativeSelect {...p} name="contact_type" defaultValue={contact?.contact_type ?? "lead"}>
              {CONTACT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {CONTACT_TYPE_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="stage_id" label="Pipeline stage" error={e("stage_id")}>
          {(p) => (
            <NativeSelect {...p} name="stage_id" defaultValue={defaultStage}>
              <option value="">No stage</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
        <FormField id="priority" label="Priority" error={e("priority")}>
          {(p) => (
            <NativeSelect {...p} name="priority" defaultValue={contact?.priority ?? "medium"}>
              {PRIORITIES.map((t) => (
                <option key={t} value={t}>
                  {PRIORITY_LABEL[t]}
                </option>
              ))}
            </NativeSelect>
          )}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="lead_source" label="Lead source" hint="e.g. Referral, Website" error={e("lead_source")}>
          {(p) => <Input {...p} name="lead_source" defaultValue={contact?.lead_source ?? ""} />}
        </FormField>
        <FormField id="next_follow_up" label="Next follow-up" error={e("next_follow_up")}>
          {(p) => (
            <Input {...p} name="next_follow_up" type="date" defaultValue={contact?.next_follow_up_at?.slice(0, 10) ?? ""} />
          )}
        </FormField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="website" label="Website" error={e("website")}>
          {(p) => <Input {...p} name="website" defaultValue={contact?.website ?? ""} placeholder="example.com" />}
        </FormField>
        <FormField id="tags" label="Tags" hint="Separate with commas" error={e("tags")}>
          {(p) => <Input {...p} name="tags" defaultValue={contact?.tags.join(", ") ?? ""} />}
        </FormField>
      </div>
      <FormField id="address" label="Address" error={e("address")}>
        {(p) => <Input {...p} name="address" defaultValue={contact?.address ?? ""} />}
      </FormField>
      <FormField id="notes" label="Notes" error={e("notes")}>
        {(p) => <Textarea {...p} name="notes" rows={3} defaultValue={contact?.notes ?? ""} />}
      </FormField>
    </div>
  );
}

export function NewContactButton({ stages, label = "New contact" }: { stages: PipelineStage[]; label?: string }) {
  const router = useRouter();
  return (
    <FormDialog
      trigger={
        <Button>
          <Plus aria-hidden />
          {label}
        </Button>
      }
      title="New contact"
      description="Add a lead, customer or other business contact."
      action={async (prev, fd) => {
        const result = await createContact(prev, fd);
        if (result.ok && result.data) router.push(`/crm/${result.data.id}`);
        return result;
      }}
      submitLabel="Add contact"
    >
      {(state) => <ContactFields state={state} stages={stages} />}
    </FormDialog>
  );
}

export function EditContactButton({ contact, stages }: { contact: Contact; stages: PipelineStage[] }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <Pencil aria-hidden />
          Edit
        </Button>
      }
      title="Edit contact"
      action={updateContact.bind(null, contact.id)}
    >
      {(state) => <ContactFields state={state} stages={stages} contact={contact} />}
    </FormDialog>
  );
}
