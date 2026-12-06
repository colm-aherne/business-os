import Link from "next/link";
import { AlertTriangle, ArrowRight, AtSign, CalendarClock, CircleAlert, Flag, FolderKanban, Globe, History, Inbox, Mail, ShieldCheck, Sparkles } from "lucide-react";
import { DueDate, PriorityBadge } from "@/components/badges";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity } from "@/lib/activity-labels";
import { requireBusiness } from "@/lib/auth/dal";
import { RichText } from "../assistant/_components/rich-text";
import { aiStatus } from "@/lib/ai/config";
import { TOOL_LABEL } from "@/lib/ai/events";
import { BriefingButton } from "./briefing-button";
import {
  getBriefing,
  getActiveProjects,
  getAttentionTasks,
  getFollowUpsDue,
  getPendingApprovals,
  getRecentActivity,
} from "@/lib/data/dashboard";
import { getNeedsYou, type NeedsYouSource } from "@/lib/data/needs-you";
import { getOverviewMetrics, type Metric } from "@/lib/data/overview";
import { formatDate, formatDateTime, formatRelative, todayIn } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Run a loader; on failure render an honest "unavailable" state instead of throwing the page. */
async function load<T>(fn: () => Promise<T>): Promise<{ data: T } | { error: string }> {
  try {
    return { data: await fn() };
  } catch (e) {
    console.error("[dashboard]", e);
    return { error: "This section couldn't load. Reload to try again." };
  }
}

function Unavailable({ message }: { message: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <CircleAlert className="size-4 text-destructive" aria-hidden />
      {message}
    </p>
  );
}

function WidgetCard({
  icon: Icon,
  title,
  description,
  href,
  hrefLabel = "View all",
  className,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  href?: string;
  hrefLabel?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Icon className="size-4 text-muted-foreground" aria-hidden />
            {title}
          </CardTitle>
          {description && <CardDescription className="mt-1">{description}</CardDescription>}
        </div>
        {href && (
          <Link href={href as "/"} className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            {hrefLabel}
            <ArrowRight className="size-3" aria-hidden />
          </Link>
        )}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function WidgetSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn("h-56 rounded-xl", className)} />;
}

// Metrics ----------------------------------------------------------------------

const metricDefs = [
  { key: "totalLeads", label: "Total leads", href: "/crm?type=lead" },
  { key: "activeCustomers", label: "Active customers", href: "/crm?type=customer" },
  { key: "activeProjects", label: "Active projects", href: "/projects?status=active" },
  { key: "outstandingTasks", label: "Outstanding tasks", href: "/projects/tasks" },
  { key: "overdueTasks", label: "Overdue tasks", href: "/projects/tasks?due=overdue", warn: true },
  { key: "completedTasks", label: "Completed tasks", href: "/projects/tasks?status=completed" },
] as const;

export async function MetricsWidget() {
  const metrics = await getOverviewMetrics();
  return (
    <section aria-labelledby="metrics-heading">
      <h2 id="metrics-heading" className="sr-only">
        Key metrics
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {metricDefs.map((d) => (
          <MetricTile key={d.key} label={d.label} href={d.href} metric={metrics[d.key]} warn={"warn" in d && (metrics[d.key].value ?? 0) > 0} />
        ))}
      </div>
    </section>
  );
}

function MetricTile({ label, href, metric, warn }: { label: string; href: string; metric: Metric; warn: boolean }) {
  return (
    <Link
      href={href as "/"}
      className="rounded-xl border bg-card px-4 py-3.5 outline-none transition-colors hover:border-foreground/15 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      {metric.value === null ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground" title={metric.error}>
          <CircleAlert className="size-3.5 text-destructive" aria-hidden />
          Unavailable
        </p>
      ) : (
        <p className={cn("mt-1 text-2xl font-semibold tracking-tight tabular-nums", warn && "text-warning")}>
          {metric.value.toLocaleString("en-GB")}
        </p>
      )}
    </Link>
  );
}

export function MetricsSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {metricDefs.map((d) => (
        <Skeleton key={d.key} className="h-[4.6rem] rounded-xl" />
      ))}
    </div>
  );
}

// Needs you today --------------------------------------------------------------

const NEEDS_YOU_SHOWN = 10;
const SOURCE_ICON: Record<NeedsYouSource, React.ComponentType<{ className?: string }>> = {
  website: Globe,
  email: AtSign,
  reply: Mail,
  follow_up: CalendarClock,
};
const SOURCE_TONE: Record<NeedsYouSource, string> = {
  website: "border-ai/40 text-ai",
  email: "border-ai/40 text-ai",
  reply: "border-success/40 text-success",
  follow_up: "border-warning/40 text-warning",
};

export async function NeedsYouWidget() {
  const r = await load(getNeedsYou);
  if ("error" in r) {
    return (
      <WidgetCard icon={Inbox} title="Needs you today">
        <Unavailable message={r.error} />
      </WidgetCard>
    );
  }
  const { items, counts, problems, full } = r.data;
  const shown = items.slice(0, NEEDS_YOU_SHOWN);
  const links = [
    full && counts.website > 0 && { href: "/website-leads", label: `${counts.website} website ${counts.website === 1 ? "enquiry" : "enquiries"}` },
    full && counts.email > 0 && { href: "/inbox-leads", label: `${counts.email} inbox ${counts.email === 1 ? "lead" : "leads"}` },
    full && counts.reply > 0 && { href: "/outreach", label: `${counts.reply} ${counts.reply === 1 ? "reply" : "replies"}` },
    counts.follow_up > 0 && { href: "/crm?sort=follow_up", label: `${counts.follow_up} ${counts.follow_up === 1 ? "follow-up" : "follow-ups"}` },
  ].filter((x): x is { href: string; label: string } => Boolean(x));

  return (
    <WidgetCard
      icon={Inbox}
      title="Needs you today"
      description={
        full
          ? "Website enquiries, people who emailed your ringly.ie inboxes, outreach replies where it's your move, and follow-ups due. Longest wait first."
          : "Follow-ups due. Longest wait first."
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody is waiting on you. Nice.</p>
      ) : (
        <>
          {/* minmax(0, 1fr): long replies are cut off with "…" instead of widening the card. */}
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-1">
            {shown.map((i) => {
              const Icon = SOURCE_ICON[i.source];
              const body = (
                <>
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="truncate font-medium">{i.title}</span>
                      <span className={cn("rounded-full border px-1.5 py-px text-[11px] leading-4", SOURCE_TONE[i.source])}>{i.tag}</span>
                    </span>
                    {i.detail && <span className="block truncate text-xs text-muted-foreground">{i.detail}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums" title={formatDateTime(i.since)}>
                    {waited(i.since)}
                  </span>
                </>
              );
              const cls = "flex items-start gap-3 rounded-md px-2 py-2 text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring";
              return (
                <li key={i.key} className="min-w-0">
                  {i.external ? (
                    <a href={i.href} target="_blank" rel="noopener noreferrer" className={cls}>
                      {body}
                    </a>
                  ) : (
                    <Link href={i.href as "/"} className={cls}>
                      {body}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
          {items.length > shown.length && (
            <p className="mt-2 px-2 text-xs text-muted-foreground">and {items.length - shown.length} more.</p>
          )}
        </>
      )}
      {(links.length > 0 || problems.length > 0) && (
        <div className="mt-3 grid gap-1.5 border-t pt-3 text-xs text-muted-foreground">
          {links.length > 0 && (
            <p className="flex flex-wrap gap-x-3 gap-y-1">
              {links.map((l) => (
                <Link key={l.href} href={l.href as "/"} className="inline-flex items-center gap-1 hover:text-foreground">
                  {l.label}
                  <ArrowRight className="size-3" aria-hidden />
                </Link>
              ))}
            </p>
          )}
          {problems.map((p) => (
            <p key={p} className="flex items-center gap-1.5">
              <CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden />
              {p}
            </p>
          ))}
        </div>
      )}
    </WidgetCard>
  );
}

/** "today", "1 day", "5 days": how long they've been waiting. */
function waited(since: string) {
  const t = Date.parse(since.length <= 10 ? `${since}T12:00:00Z` : since);
  if (Number.isNaN(t)) return "";
  const hours = (Date.now() - t) / 36e5;
  if (hours < 1) return "just now";
  if (hours < 24) return `${Math.floor(hours)}h`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

// Attention --------------------------------------------------------------------

export async function AttentionWidget() {
  const r = await load(getAttentionTasks);
  return (
    <WidgetCard icon={AlertTriangle} title="Needs attention" description="Overdue and high-priority work." href="/projects/tasks">
      {"error" in r ? (
        <Unavailable message={r.error} />
      ) : r.data.overdue.length + r.data.highPriority.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing overdue or high priority. Well done.</p>
      ) : (
        <div className="grid gap-4">
          {r.data.overdue.length > 0 && (
            <TaskMiniList heading={`Overdue (${r.data.overdue.length}${r.data.overdue.length === 8 ? "+" : ""})`} tasks={r.data.overdue} tone="warning" />
          )}
          {r.data.highPriority.length > 0 && <TaskMiniList heading="High priority" tasks={r.data.highPriority} />}
        </div>
      )}
    </WidgetCard>
  );
}

function TaskMiniList({
  heading,
  tasks,
  tone,
}: {
  heading: string;
  tasks: Awaited<ReturnType<typeof getAttentionTasks>>["overdue"];
  tone?: "warning";
}) {
  return (
    <div>
      <h3 className={cn("mb-2 text-xs font-medium tracking-wide uppercase", tone === "warning" ? "text-warning" : "text-muted-foreground")}>
        {heading}
      </h3>
      <ul className="grid gap-2">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-center gap-3 text-sm">
            <div className="min-w-0 flex-1">
              <Link href={t.project_id ? `/projects/${t.project_id}` : "/projects/tasks"} className="block truncate hover:underline">
                {t.title}
              </Link>
              {t.project_name && <p className="truncate text-xs text-muted-foreground">{t.project_name}</p>}
            </div>
            <PriorityBadge priority={t.priority} className="hidden sm:inline-flex" />
            <DueDate date={t.due_date} overdue={t.is_overdue} className="w-14 shrink-0 text-right text-xs" />
          </li>
        ))}
      </ul>
    </div>
  );
}

// Follow-ups -------------------------------------------------------------------

export async function FollowUpsWidget() {
  const r = await load(getFollowUpsDue);
  return (
    <WidgetCard icon={CalendarClock} title="Follow-ups due" description="Leads and customers to get back to." href="/crm?sort=follow_up">
      {"error" in r ? (
        <Unavailable message={r.error} />
      ) : r.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No follow-ups due today.</p>
      ) : (
        <ul className="grid gap-2">
          {r.data.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 text-sm">
              <div className="min-w-0">
                <Link href={`/crm/${c.id}`} className="block truncate hover:underline">
                  {c.name}
                </Link>
                <p className="truncate text-xs text-muted-foreground">
                  Last contact: {c.last_interaction_at ? formatRelative(c.last_interaction_at) : "never"}
                </p>
              </div>
              <span className={cn("shrink-0 text-xs", c.overdueDays > 0 ? "font-medium text-warning" : "text-muted-foreground")}>
                {c.overdueDays === 0 ? "Today" : `${c.overdueDays} ${c.overdueDays === 1 ? "day" : "days"} late`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </WidgetCard>
  );
}

// Approvals --------------------------------------------------------------------

export async function ApprovalsWidget() {
  const r = await load(getPendingApprovals);
  return (
    <WidgetCard icon={ShieldCheck} title="Pending approvals" description="AI actions that need your decision." href="/assistant/actions" hrefLabel="Review">
      {"error" in r ? (
        <Unavailable message={r.error} />
      ) : r.data.count === 0 ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-ai" aria-hidden />
          Nothing waiting. When the assistant proposes a change, it appears here for approval.
        </p>
      ) : (
        <ul className="grid gap-2">
          {r.data.items.map((a) => (
            <li key={a.id} className="text-sm">
              <Link href="/assistant/actions" className="block truncate hover:underline">
                {a.description}
              </Link>
              <p className="text-xs text-muted-foreground">
                {TOOL_LABEL[a.tool_name] ?? a.tool_name} · {formatRelative(a.created_at)}
              </p>
            </li>
          ))}
          {r.data.count > r.data.items.length && (
            <li className="text-xs text-muted-foreground">+{r.data.count - r.data.items.length} more</li>
          )}
        </ul>
      )}
    </WidgetCard>
  );
}

// Projects ---------------------------------------------------------------------

export async function ProjectsWidget() {
  const [{ business }, r] = await Promise.all([requireBusiness(), load(getActiveProjects)]);
  const today = todayIn(business.timezone);
  return (
    <WidgetCard icon={FolderKanban} title="Active projects" href="/projects?status=active">
      {"error" in r ? (
        <Unavailable message={r.error} />
      ) : r.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No active projects.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {r.data.map((p) => {
            const late = !!p.deadline && p.deadline < today;
            return (
              <li key={p.id} className="min-w-0">
                <div className="flex items-baseline justify-between gap-2">
                  <Link href={`/projects/${p.id}`} className="truncate text-sm font-medium hover:underline">
                    {p.name}
                  </Link>
                  <span className={cn("shrink-0 text-xs", late ? "font-medium text-warning" : "text-muted-foreground")}>
                    {p.deadline ? formatDate(p.deadline, { withYear: false }) : "No deadline"}
                  </span>
                </div>
                <p className="truncate text-xs text-muted-foreground">{p.contact_name ?? "No customer"}</p>
                <div className="mt-2 flex items-center gap-2">
                  <Progress value={p.progress} className="h-1" aria-label={`${p.name} progress`} />
                  <span className="text-xs text-muted-foreground tabular-nums">{p.progress}%</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </WidgetCard>
  );
}

// Activity ---------------------------------------------------------------------

export async function ActivityWidget() {
  const r = await load(() => getRecentActivity());
  return (
    <WidgetCard icon={History} title="Recent activity">
      {"error" in r ? (
        <Unavailable message={r.error} />
      ) : r.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="grid gap-2.5">
          {r.data.map((a) => {
            const { text, href } = describeActivity(a);
            return (
              <li key={a.id} className="flex items-start gap-2 text-sm">
                {a.actor_type === "ai" ? (
                  <Sparkles className="mt-0.5 size-3.5 shrink-0 text-ai" aria-label="AI" />
                ) : (
                  <Flag className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  {href ? (
                    <Link href={href as "/"} className="line-clamp-1 hover:underline">
                      {text}
                    </Link>
                  ) : (
                    <p className="line-clamp-1">{text}</p>
                  )}
                </div>
                <time dateTime={a.created_at} className="shrink-0 text-xs text-muted-foreground">
                  {formatRelative(a.created_at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
    </WidgetCard>
  );
}

// Daily briefing ---------------------------------------------------------------

export async function BriefingWidget() {
  const [{ business }, r] = await Promise.all([requireBusiness(), load(getBriefing)]);
  const ai = aiStatus();
  const b = "error" in r ? null : r.data;
  const stale = b ? b.generatedAt.slice(0, 10) < todayIn(business.timezone) : false;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-ai" aria-hidden />
            Daily briefing
          </CardTitle>
          <CardDescription className="mt-1">
            {b ? (
              <>
                Written {formatDateTime(b.generatedAt, business.timezone)} from your records{stale ? " · from an earlier day" : ""}
              </>
            ) : (
              "An AI summary of what needs attention, written only from your own records."
            )}
          </CardDescription>
        </div>
        {ai.small && <BriefingButton hasBriefing={!!b} />}
      </CardHeader>
      <CardContent>
        {"error" in r ? (
          <Unavailable message={r.error} />
        ) : b ? (
          <RichText text={b.text} />
        ) : ai.small ? (
          <p className="text-sm text-muted-foreground">No briefing yet. Write one to get a summary of today&apos;s priorities.</p>
        ) : (
          <p className="text-sm text-muted-foreground">
            The briefing needs AI: sign in to Claude Code on this computer, or add a free key (AI_SMALL_API_KEY). The rest of the Today page works
            without it.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
