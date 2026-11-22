import type { Metadata } from "next";
import { Suspense } from "react";
import { CircleAlert } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { ViewTabs } from "@/components/url-filters";
import { Skeleton } from "@/components/ui/skeleton";
import { PERIODS, type Period } from "@/lib/analytics";
import { getAnalytics } from "@/lib/data/analytics";
import { AnalyticsView } from "./_components/view";

export const metadata: Metadata = { title: "Analytics" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function AnalyticsPage({ searchParams }: PageProps<"/analytics">) {
  return (
    <>
      <PageHeader
        title="Analytics"
        description="How the business and the assistant are doing: tasks, AI use, approvals and integration health."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-48 rounded-lg" />}>
            <ViewTabs param="days" defaultValue="30" options={PERIODS.map((p) => ({ value: String(p), label: `${p} days` }))} />
          </Suspense>
        }
      />
      <Suspense fallback={<AnalyticsSkeleton />}>
        <Analytics searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Analytics({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const days = (PERIODS.find((p) => String(p) === one(sp.days)) ?? 30) as Period;
  const r = await getAnalytics(days);
  if ("error" in r) return <EmptyState icon={CircleAlert} title="Analytics unavailable" description={r.error} />;
  return <AnalyticsView raw={r.raw} derived={r.derived} />;
}

function AnalyticsSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
