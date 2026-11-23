"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { addWebsiteLeadToCrm } from "@/lib/actions/website-leads";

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
