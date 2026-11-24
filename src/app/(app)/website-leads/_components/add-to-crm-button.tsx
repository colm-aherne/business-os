"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Ban, Loader2, Undo2, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { NOTIFICATIONS_CHANGED } from "@/components/shell/notifications-menu";
import { Button } from "@/components/ui/button";
import { addWebsiteLeadToCrm, setWebsiteLeadDismissed } from "@/lib/actions/website-leads";

export function AddToCrmButton({ leadId, contactId }: { leadId: string; contactId: string | null }) {
  const [added, setAdded] = useState<string | null>(contactId);
  const [pending, start] = useTransition();

  if (added) {
    return (
      <Button asChild variant="outline" size="sm">
        <Link href={`/crm/${added}`}>
          <UserCheck aria-hidden />
          In CRM
        </Link>
      </Button>
    );
  }

  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await addWebsiteLeadToCrm(leadId);
          if (r.ok && r.data) {
            setAdded(r.data.id);
            window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
            toast.success(r.message ?? "Added to the CRM");
          } else toast.error(r.message ?? "Couldn't add this lead.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
      Add to CRM
    </Button>
  );
}

/** "Not a lead" (spam, a sales pitch, a test) and its undo. The page refreshes and moves the lead between lists. */
export function DismissLeadButton({ leadId, dismissed }: { leadId: string; dismissed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      className="text-muted-foreground"
      onClick={() =>
        start(async () => {
          const r = await setWebsiteLeadDismissed(leadId, !dismissed);
          if (r.ok) {
            window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
            toast.success(r.message ?? "Saved");
          } else toast.error(r.message ?? "Couldn't update this lead.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : dismissed ? <Undo2 aria-hidden /> : <Ban aria-hidden />}
      {dismissed ? "It's a lead" : "Not a lead"}
    </Button>
  );
}
