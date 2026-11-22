import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { isSignupAllowed } from "@/lib/server-env";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <Suspense fallback={<Skeleton className="h-80 w-full rounded-xl" />}>
      <LoginWithConfig />
    </Suspense>
  );
}

async function LoginWithConfig() {
  // Read ALLOW_SIGNUP per request, not once at build time.
  await connection();
  return <LoginForm signupAllowed={isSignupAllowed()} />;
}
