"use client";

import { Unplug } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { disconnectZohoMailbox } from "@/lib/actions/inbox-leads";

export function DisconnectMailbox({ email }: { email: string }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <Unplug aria-hidden />
          Disconnect
        </Button>
      }
      title={`Disconnect ${email}?`}
      description="Ringly Manager will revoke its access to this mailbox at Zoho and delete its stored key. The mail in Zoho isn't touched. You can connect it again at any time."
      confirmLabel="Disconnect"
      action={() => disconnectZohoMailbox(email)}
    />
  );
}
