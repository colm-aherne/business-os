"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Unplug } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { disconnectGmail } from "@/lib/actions/integrations";

/** Shows the connect flow's ?msg= once, then removes it from the address. */
export function UrlMessage() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const msg = params.get("msg");
  useEffect(() => {
    if (!msg) return;
    if (/is connected/.test(msg)) toast.success(msg);
    else toast.error(msg);
    router.replace(pathname as "/applications", { scroll: false });
  }, [msg, pathname, router]);
  return null;
}

export function DisconnectGmail({ email }: { email: string | null }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm">
          <Unplug aria-hidden />
          Disconnect
        </Button>
      }
      title="Disconnect Gmail?"
      description={`Ringly Manager will revoke its access to ${email ?? "this account"} at Google and delete its stored key. Your email and drafts in Gmail aren't touched. You can connect again at any time.`}
      confirmLabel="Disconnect"
      action={disconnectGmail}
    />
  );
}
