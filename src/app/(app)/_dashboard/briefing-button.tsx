"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { refreshBriefing } from "@/lib/actions/assistant";

export function BriefingButton({ hasBriefing }: { hasBriefing: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant={hasBriefing ? "ghost" : "default"}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await refreshBriefing();
          if (!r.ok) toast.error(r.message ?? "The briefing couldn't be written.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : hasBriefing ? <RefreshCw aria-hidden /> : <Sparkles aria-hidden />}
      {pending ? "Writing…" : hasBriefing ? "Refresh" : "Write today's briefing"}
    </Button>
  );
}
