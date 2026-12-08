import { Suspense } from "react";
import { AccountMenu } from "@/components/shell/account-menu";
import { AppShell } from "@/components/shell/app-shell";
import { RoleReporter } from "@/components/shell/role-store";
import { Skeleton } from "@/components/ui/skeleton";
import { AssistantBubble } from "@/components/ai/assistant-bubble";
import { aiStatus } from "@/lib/ai/config";
import { requireBusiness } from "@/lib/auth/dal";
import { ownerModeOn } from "@/lib/auth/owner-mode";

/**
 * Signed-in application. The shell is static and renders immediately; anything
 * that reads the session sits behind <Suspense> (required by Cache Components).
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <AppShell
      // In owner mode there's no signing in or out (lib/auth/owner-mode.ts).
      canSignOut={!ownerModeOn()}
      assistant={
        <Suspense fallback={null}>
          <Assistant />
        </Suspense>
      }
      account={
        <Suspense fallback={<Skeleton className="h-11 w-full rounded-md" />}>
          <Account />
        </Suspense>
      }
    >
      {children}
    </AppShell>
  );
}

async function Account() {
  // Also the onboarding gate: no business yet → /onboarding.
  const { user, business } = await requireBusiness();
  return (
    <>
      <RoleReporter role={business.role} />
      <AccountMenu name={user.displayName} email={user.email} businessName={business.name} canSignOut={!ownerModeOn()} />
    </>
  );
}

async function Assistant() {
  await requireBusiness();
  const status = aiStatus();
  return <AssistantBubble available={status.chat !== null} providerLabel={status.chatLabel} />;
}
