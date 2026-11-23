"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/** After <AdminGate> sends a member back here (?denied=1): say why, once, and tidy the address. */
export function DeniedNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const denied = params.get("denied") === "1";
  useEffect(() => {
    if (!denied) return;
    toast.info("Only the owner and admins can open that page.");
    router.replace(pathname);
  }, [denied, pathname, router]);
  return null;
}
