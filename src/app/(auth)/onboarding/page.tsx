import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { getActiveBusiness, requireUser } from "@/lib/auth/dal";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = { title: "Set up your business" };

export default function OnboardingPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
      <OnboardingGate />
    </Suspense>
  );
}

async function OnboardingGate() {
  const user = await requireUser();
  if (await getActiveBusiness()) redirect("/");
  return <OnboardingForm displayName={user.displayName} />;
}
