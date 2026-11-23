import { Suspense } from "react";
import { ListSkeleton } from "@/components/list-skeleton";
import { requireAdmin } from "@/lib/auth/dal";

/**
 * Owner and admins only: anyone else is sent to the Overview. The database enforces the same rules (integrations and
 * analytics are admin-only there too); this just keeps members off pages that would be empty or refuse them.
 */
export function AdminGate({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}

async function Gate({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return <>{children}</>;
}
