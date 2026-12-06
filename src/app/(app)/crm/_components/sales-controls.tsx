"use client";

import { useState, useTransition } from "react";
import { BadgeEuro, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createSale, deleteSale, setSaleEnded } from "@/lib/actions/sales";
import { SERVICES, SERVICE_LABEL, SERVICE_PRICES, type Service } from "@/lib/sales";

/** "Record a sale" for a contact. Prefills Ringly's list prices for the service picked. */
export function RecordSaleButton({
  contactId,
  today,
  defaultOpen = false,
  variant = "outline",
  label = "Record a sale",
}: {
  contactId?: string;
  today: string;
  defaultOpen?: boolean;
  variant?: "outline" | "default";
  label?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [service, setService] = useState<Service>("ai_receptionist");
  const price = SERVICE_PRICES[service];
  return (
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant={variant} size="sm">
          <BadgeEuro aria-hidden />
          {label}
        </Button>
      }
      title="Record a sale"
      description="What they bought and what they pay. Amounts are in euro; the monthly fee counts towards MRR until you mark it cancelled."
      action={createSale}
      submitLabel="Record sale"
    >
      {(state) => {
        const e = (f: string) => errorFor(state, f);
        return (
          <div className="grid gap-4">
            {contactId && <input type="hidden" name="contact_id" value={contactId} />}
            <FormField id="service" label="Service" error={e("service")}>
              {(p) => (
                <NativeSelect {...p} name="service" value={service} onChange={(ev) => setService(ev.target.value as Service)}>
                  {SERVICES.map((s) => (
                    <option key={s} value={s}>
                      {SERVICE_LABEL[s]}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            {/* key: switching service refills the list prices */}
            <div key={service} className="grid gap-4 sm:grid-cols-2">
              <FormField id="setup_amount" label="Setup fee (€)" error={e("setup_amount")}>
                {(p) => <Input {...p} name="setup_amount" inputMode="decimal" defaultValue={price.setup || ""} />}
              </FormField>
              <FormField id="monthly_amount" label="Monthly fee (€)" error={e("monthly_amount")} hint="0 for a one-off">
                {(p) => <Input {...p} name="monthly_amount" inputMode="decimal" defaultValue={price.monthly || ""} />}
              </FormField>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="started_at" label="Started" error={e("started_at")}>
                {(p) => <Input {...p} name="started_at" type="date" defaultValue={today} />}
              </FormField>
              <FormField id="description" label="Description" error={e("description")} hint="Optional, e.g. “dental receptionist”">
                {(p) => <Input {...p} name="description" autoComplete="off" />}
              </FormField>
            </div>
            <FormField id="notes" label="Notes" error={e("notes")}>
              {(p) => <Textarea {...p} name="notes" rows={2} />}
            </FormField>
          </div>
        );
      }}
    </FormDialog>
  );
}

export function SaleActions({ id, ended, today }: { id: string; ended: boolean; today: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-1">
      <Button
        size="xs"
        variant="ghost"
        disabled={pending}
        className="text-muted-foreground"
        onClick={() =>
          start(async () => {
            const r = await setSaleEnded(id, ended ? null : today);
            if (r.ok) toast.success(r.message ?? "Saved");
            else toast.error(r.message ?? "Couldn't change the sale.");
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {ended ? "Reopen" : "Cancelled"}
      </Button>
      <ConfirmAction
        trigger={
          <Button size="icon-xs" variant="ghost" aria-label="Delete sale" className="text-muted-foreground">
            <Trash2 aria-hidden />
          </Button>
        }
        title="Delete this sale?"
        description="Use this for a sale entered by mistake. If the customer cancelled, mark it cancelled instead so your revenue history stays right."
        action={() => deleteSale(id)}
      />
    </div>
  );
}
