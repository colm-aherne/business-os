import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { History, MessageSquare, ShieldCheck } from "lucide-react";
import { ActionGroup } from "@/components/ai/action-card";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { ViewTabs } from "@/components/url-filters";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listActions } from "@/lib/ai/actions";
import { requireBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "AI actions" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const FILTERS = [
  { value: "pending", label: "Needs approval" },
  { value: "done", label: "Done" },
  { value: "closed", label: "Rejected, expired or failed" },
  { value: "all", label: "All" },
];

const EMPTY: Record<string, { title: string; description: string }> = {
  pending: { title: "Nothing waiting for you", description: "When the assistant proposes a change, it appears here and in the chat until you approve or reject it." },
  done: { title: "No completed actions yet", description: "Changes you approve are listed here once they've been carried out." },
  closed: { title: "Nothing here", description: "Rejected, expired and failed proposals are kept here for reference." },
  all: { title: "No AI actions yet", description: "Ask the assistant to add a task, log a call or draft an email to get started." },
};

/** The audit trail of everything the assistant has proposed, and what became of it (PRD 5.3, 5.6). */
export default function ActionsPage({ searchParams }: PageProps<"/assistant/actions">) {
  return (
    <>
      <PageHeader
        title="AI actions"
        description="Everything the assistant has proposed. Nothing changes until you approve it, and each result is confirmed by the server."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/assistant">
              <MessageSquare aria-hidden />
              Open chat
            </Link>
          </Button>
        }
      />
      <div className="mb-5">
        <Suspense fallback={<Skeleton className="h-8 w-96 max-w-full rounded-lg" />}>
          <ViewTabs param="status" options={FILTERS} defaultValue="pending" />
        </Suspense>
      </div>
      <Suspense fallback={<ListSkeleton />}>
        <Actions searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Actions({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const status = FILTERS.find((f) => f.value === one(sp.status))?.value ?? "pending";
  const { business } = await requireBusiness();
  const actions = await listActions(await createClient(), business.id, { status: status === "all" ? undefined : status, limit: 100 });
  if (actions.length === 0) {
    const e = EMPTY[status];
    return <EmptyState icon={status === "pending" ? ShieldCheck : History} title={e.title} description={e.description} />;
  }
  // key: remount when the filter changes so the list reloads fresh.
  return (
    <div className="max-w-3xl">
      <ActionGroup key={status} actions={actions} showContext />
    </div>
  );
}
