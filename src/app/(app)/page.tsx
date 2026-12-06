import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LayoutDashboard, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DeniedNotice } from "@/components/auth/denied-notice";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { getDashboardLayout } from "@/lib/data/dashboard";
import type { WidgetId } from "@/lib/dashboard-widgets";
import {
  ActivityWidget,
  ApprovalsWidget,
  AttentionWidget,
  BriefingWidget,
  FollowUpsWidget,
  MetricsSkeleton,
  MetricsWidget,
  NeedsYouWidget,
  ProjectsWidget,
  WidgetSkeleton,
} from "./_dashboard/widgets";

export const metadata: Metadata = { title: "Today" };

export default function OverviewPage() {
  return (
    <>
      <div className="mb-8 flex items-end justify-between gap-4">
        <Suspense fallback={<HeaderSkeleton />}>
          <Greeting />
        </Suspense>
        <Suspense fallback={null}>
          <CustomiseLink />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <DeniedNotice />
      </Suspense>
      <Suspense fallback={<MetricsSkeleton />}>
        <Widgets />
      </Suspense>
    </>
  );
}

/** The Overview layout is a business setting: owner and admins. */
async function CustomiseLink() {
  const { business } = await requireBusiness();
  if (!isAdminRole(business.role)) return null;
  return (
    <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
      <Link href="/settings#dashboard">
        <SlidersHorizontal aria-hidden />
        Customise
      </Link>
    </Button>
  );
}

async function Greeting() {
  const { user, business } = await requireBusiness();
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: business.timezone }).format(now));
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const date = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: business.timezone,
  }).format(now);
  const firstName = user.displayName?.split(" ")[0];

  return (
    <div>
      <p className="text-sm text-muted-foreground">
        {business.name} · <time dateTime={now.toISOString()}>{date}</time>
      </p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">
        {part}
        {firstName ? `, ${firstName}` : ""}
      </h1>
    </div>
  );
}

const SPAN: Record<Exclude<WidgetId, "metrics">, string> = {
  needs_you: "lg:col-span-3",
  briefing: "lg:col-span-3",
  attention: "lg:col-span-2",
  follow_ups: "",
  approvals: "",
  projects: "lg:col-span-2",
  activity: "",
};

const RENDER: Record<Exclude<WidgetId, "metrics">, () => Promise<React.ReactNode>> = {
  needs_you: NeedsYouWidget,
  briefing: BriefingWidget,
  attention: AttentionWidget,
  follow_ups: FollowUpsWidget,
  approvals: ApprovalsWidget,
  projects: ProjectsWidget,
  activity: ActivityWidget,
};

async function Widgets() {
  const layout = await getDashboardLayout();
  const visible = layout.order.filter((id) => !layout.hidden.includes(id));

  if (visible.length === 0) {
    return (
      <EmptyState
        icon={LayoutDashboard}
        title="All widgets are hidden"
        description="Choose what the Today page shows in Settings."
        action={
          <Button asChild variant="outline">
            <Link href="/settings#dashboard">Customise the Today page</Link>
          </Button>
        }
      />
    );
  }

  // The metrics row is full width, so the cards are split into those before it and those after it, in the
  // order chosen in Settings.
  const at = visible.indexOf("metrics");
  const isCard = (id: WidgetId): id is Exclude<WidgetId, "metrics"> => id !== "metrics";
  const before = (at === -1 ? visible : visible.slice(0, at)).filter(isCard);
  const after = at === -1 ? [] : visible.slice(at + 1).filter(isCard);

  return (
    <div className="grid gap-6">
      <CardGrid ids={before} />
      {at !== -1 && (
        <Suspense key="metrics" fallback={<MetricsSkeleton />}>
          <MetricsWidget />
        </Suspense>
      )}
      <CardGrid ids={after} />
    </div>
  );
}

function CardGrid({ ids }: { ids: Exclude<WidgetId, "metrics">[] }) {
  if (ids.length === 0) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {ids.map((id) => {
        const Widget = RENDER[id];
        return (
          <div key={id} className={ids.length === 1 ? "lg:col-span-3" : SPAN[id]}>
            <Suspense fallback={<WidgetSkeleton />}>
              <Widget />
            </Suspense>
          </div>
        );
      })}
    </div>
  );
}

function HeaderSkeleton() {
  return (
    <div className="grid gap-2">
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-8 w-72" />
    </div>
  );
}
