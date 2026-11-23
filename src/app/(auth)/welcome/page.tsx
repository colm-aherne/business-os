import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveBusiness, requireUser } from "@/lib/auth/dal";
import { WelcomeForm } from "./welcome-form";

export const metadata: Metadata = { title: "Welcome" };

/** Where a team member's setup link lands (src/app/auth/accept/route.ts). */
export default function WelcomePage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <Welcome />
    </Suspense>
  );
}

async function Welcome() {
  const user = await requireUser();
  const business = await getActiveBusiness();
  return <WelcomeForm email={user.email} name={user.displayName} businessName={business?.name ?? null} />;
}
