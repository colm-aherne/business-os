import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowUpRight, BadgeEuro, CircleAlert, Globe, Megaphone, Send } from "lucide-react";
import { TrendChart } from "@/components/charts/trend-chart";
import { PageHeader } from "@/components/page-header";
import { ViewTabs } from "@/components/url-filters";
import { Skeleton } from "@/components/ui/skeleton";
import { getGrowth, getOutreachGrowth, type GrowthData } from "@/lib/data/growth";
import { formatDate, formatRelative } from "@/lib/format";
import { GROWTH_PERIODS, MAIN_PLATFORMS, PLATFORM_LABEL, interactionsOf, type Count, type GrowthPeriod } from "@/lib/growth";
import { SERVICE_LABEL, formatMoney, isActive } from "@/lib/sales";
import { cn } from "@/lib/utils";
import { RecordSaleButton } from "../crm/_components/sales-controls";
import { AddPostButton, ContentTypeSelect, SnapshotButton, SyncButton } from "./_components/controls";

export const metadata: Metadata = { title: "Growth" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const n = (v: number | null | undefined) => (v == null ? "–" : new Intl.NumberFormat("en-IE", { maximumFractionDigits: 0 }).format(v));
const pc = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "–");

export default function GrowthPage({ searchParams }: PageProps<"/growth">) {
  return (
    <>
      <PageHeader
        title="Growth"
        description="Ringly's whole funnel in one place: who visits ringly.ie and from where, how the socials and each content type are doing, cold email, leads, and what's been sold."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-48 rounded-lg" />}>
            <ViewTabs param="days" defaultValue="30" options={GROWTH_PERIODS.map((p) => ({ value: String(p), label: `${p} days` }))} />
          </Suspense>
        }
      />
      <Suspense fallback={<GrowthSkeleton />}>
        <Growth searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Growth({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const period = (GROWTH_PERIODS.find((p) => String(p) === one(sp.days)) ?? 30) as GrowthPeriod;
  const g = await getGrowth(period);
  const range = `${formatDate(g.since, { withYear: false })} – ${formatDate(g.today, { withYear: false })}`;
  return (
    <div className="grid gap-10">
      <p className="-mt-4 text-xs text-muted-foreground">
        {range} · days counted in {g.timezone}. Only recorded numbers are shown; a dash means there&apos;s no data, not zero.
      </p>
      <Headline g={g} />
      <SalesSection g={g} />
      <LeadsSection g={g} />
      <WebsiteSection g={g} />
      <SocialSection g={g} />
      <Section title="Cold email" icon={Send} description="Emails first sent in the period and what came of them. Replies are matched to the CRM by email address.">
        <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
          <OutreachSection since={g.since} />
        </Suspense>
      </Section>
    </div>
  );
}

/* ---------------- building blocks ---------------- */

function Section({ title, description, icon: Icon, actions, children }: { title: string; description?: string; icon?: React.ComponentType<{ className?: string }>; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
            {title}
          </h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {note && <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function Unavailable({ error }: { error: string }) {
  return (
    <p className="flex items-center gap-2 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
      <CircleAlert className="size-4" aria-hidden />
      {error}
    </p>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">{children}</div>;
}

function Table({ head, rows, empty }: { head: { label: string; right?: boolean }[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h.label} scope="col" className={cn("px-4 py-2 font-medium", h.right ? "text-right" : "text-left")}>
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.length ? (
            rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className={cn("px-4 py-2", head[j]?.right && "text-right font-mono tabular-nums")}>
                    {c}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={head.length} className="px-4 py-6 text-center text-muted-foreground">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function CountTable({ title, label, rows, empty = "Nothing yet." }: { title: string; label: string; rows: Count[]; empty?: string }) {
  return (
    <div className="grid content-start gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <Table head={[{ label }, { label: "Visits", right: true }, { label: "Views", right: true }]} rows={rows.map((r) => [r.key, r.visits, r.views])} empty={empty} />
    </div>
  );
}

/* ---------------- sections ---------------- */

function Headline({ g }: { g: GrowthData }) {
  const followers = g.social.ok ? g.social.data.followers.reduce((t, f) => t + f.followers, 0) : null;
  const followerNote = g.social.ok ? g.social.data.followers.map((f) => PLATFORM_LABEL[f.platform]).join(" + ") || "No platform connected" : "Unavailable";
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <Stat label="Website visits" value={g.website.ok && g.website.data.firstHit ? n(g.website.data.summary.visits) : "–"} note={g.website.ok && g.website.data.firstHit ? `${n(g.website.data.summary.views)} page views` : "Counter not live yet"} />
      <Stat label="New leads" value={g.leads.ok ? n(g.leads.data.total) : "–"} note="Added to the CRM" />
      <Stat label="Followers" value={followers ? n(followers) : "–"} note={followerNote} />
      <Stat label="Customers" value={g.sales.ok ? n(g.sales.data.totals.customers) : "–"} note={g.sales.ok ? `${g.sales.data.totals.active} active subscriptions` : "Unavailable"} />
      <Stat label="Monthly recurring" value={g.sales.ok ? formatMoney(g.sales.data.totals.mrr) : "–"} note="MRR now" />
      <Stat label="Revenue to date" value={g.sales.ok ? formatMoney(g.sales.data.totals.revenueToDate) : "–"} note="Setup fees + months billed" />
    </div>
  );
}

function SalesSection({ g }: { g: GrowthData }) {
  return (
    <Section title="Sales" icon={BadgeEuro} description="Every sale recorded in the CRM. Monthly fees count until a sale is marked cancelled." actions={<RecordSaleButton today={g.today} label="Record a sale" />}>
      {!g.sales.ok ? (
        <Unavailable error={g.sales.error} />
      ) : g.sales.data.sales.length === 0 ? (
        <Note>
          No sales recorded yet. When someone buys, open them in the <Link href="/crm" className="underline">CRM</Link> and press <b>Record</b> (moving them to a won stage offers it too), so revenue, MRR and which channel brought them in show up here.
        </Note>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="New sales in the period" value={n(g.sales.data.newInPeriod)} note={`+${formatMoney(g.sales.data.newMrrInPeriod)} a month`} />
            <Stat label="Setup fees, all time" value={formatMoney(g.sales.data.totals.setupTotal)} />
            <Stat label="Sales, all time" value={n(g.sales.data.totals.count)} />
            <Stat label="Average monthly fee" value={g.sales.data.totals.active ? formatMoney(g.sales.data.totals.mrr / g.sales.data.totals.active) : "–"} note="Active subscriptions" />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="grid content-start gap-2">
              <h3 className="text-sm font-medium">By channel (where the customer came from)</h3>
              <Table head={[{ label: "Channel" }, { label: "Sales", right: true }, { label: "MRR", right: true }]} rows={g.sales.data.byChannel.map((r) => [r.key, r.count, formatMoney(r.value ?? 0)])} empty="No sales." />
            </div>
            <div className="grid content-start gap-2">
              <h3 className="text-sm font-medium">By service</h3>
              <Table head={[{ label: "Service" }, { label: "Sales", right: true }, { label: "MRR", right: true }]} rows={g.sales.data.byService.map((r) => [r.key, r.count, formatMoney(r.value ?? 0)])} empty="No sales." />
            </div>
          </div>
          <Table
            head={[{ label: "Customer" }, { label: "Service" }, { label: "Started" }, { label: "Setup", right: true }, { label: "Monthly", right: true }, { label: "Status" }]}
            rows={g.sales.data.sales.slice(0, 25).map((s) => [
              s.contact_id ? (
                <Link key="c" href={`/crm/${s.contact_id}`} className="hover:underline">
                  {s.contact_name ?? "Contact"}
                </Link>
              ) : (
                <span key="c" className="text-muted-foreground">{s.description || "No contact"}</span>
              ),
              s.description || SERVICE_LABEL[s.service],
              formatDate(s.started_at),
              formatMoney(s.setup_amount),
              formatMoney(s.monthly_amount),
              s.ended_at ? `Cancelled ${formatDate(s.ended_at, { withYear: false })}` : isActive(s, g.today) ? "Active" : "Starts later",
            ])}
            empty="No sales."
          />
        </>
      )}
    </Section>
  );
}

function LeadsSection({ g }: { g: GrowthData }) {
  return (
    <Section title="Leads by channel" icon={ArrowUpRight} description="Contacts added to the CRM in the period, grouped by where they came from (their lead source), and how many have bought.">
      {!g.leads.ok ? (
        <Unavailable error={g.leads.error} />
      ) : (
        <Table
          head={[{ label: "Channel" }, { label: "New leads", right: true }, { label: "Bought", right: true }, { label: "Conversion", right: true }]}
          rows={g.leads.data.byChannel.map((r) => [r.key, r.count, r.won, pc(r.won, r.count)])}
          empty="No contacts added in this period."
        />
      )}
    </Section>
  );
}

function WebsiteSection({ g }: { g: GrowthData }) {
  if (!g.website.ok) {
    return (
      <Section title="Website (ringly.ie)" icon={Globe}>
        <Unavailable error={g.website.error} />
      </Section>
    );
  }
  const { summary: w, firstHit } = g.website.data;
  return (
    <Section
      title="Website (ringly.ie)"
      icon={Globe}
      description="A cookieless counter on ringly.ie: no IP addresses or IDs are stored. A visit is a first page view from outside the site; bots are filtered out by their user agent."
    >
      {!firstHit ? (
        <Note>
          The visitor counter isn&apos;t live on ringly.ie yet, so there are no visits to show. It&apos;s ready on the site&apos;s branch and starts counting once the site is deployed and <code>GROWTH_INGEST_KEY</code> is set on both sides.
        </Note>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Visits" value={n(w.visits)} />
            <Stat label="Page views" value={n(w.views)} note={w.visits ? `${(w.views / w.visits).toFixed(1)} pages a visit` : undefined} />
            <Stat label="Top source" value={<span className="text-lg">{w.sources[0]?.key ?? "–"}</span>} note={w.sources[0] ? `${w.sources[0].visits} visits` : undefined} />
            <Stat label="Counting since" value={<span className="text-lg">{formatDate(firstHit)}</span>} />
          </div>
          <div className="rounded-xl border bg-card p-4">
            <TrendChart
              kind="columns"
              label="Website visits and page views per day"
              days={w.daily.map((d) => d.day)}
              series={[
                { key: "visits", label: "Visits", color: "var(--viz-1)", values: w.daily.map((d) => d.visits) },
                { key: "views", label: "Page views", color: "var(--viz-2)", values: w.daily.map((d) => d.views) },
              ]}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <CountTable title="Where visitors came from" label="Source" rows={w.sources} />
            <CountTable title="Pages" label="Page" rows={w.pages} />
            <CountTable title="Campaigns (utm_campaign · utm_content)" label="Campaign" rows={w.campaigns} empty="No tagged links yet. Add ?utm_source=instagram&utm_campaign=… to links you post." />
            <div className="grid content-start gap-4 sm:grid-cols-2">
              <CountTable title="Devices" label="Device" rows={w.devices} />
              <CountTable title="Countries" label="Country" rows={w.countries} />
            </div>
          </div>
        </>
      )}
    </Section>
  );
}

function SocialSection({ g }: { g: GrowthData }) {
  if (!g.social.ok) {
    return (
      <Section title="Social" icon={Megaphone}>
        <Unavailable error={g.social.error} />
      </Section>
    );
  }
  const s = g.social.data;
  const known = [...new Set(s.posts.map((p) => p.content_type).filter((x): x is string => Boolean(x)))];
  const reachDays = Object.keys(s.reachDaily).length;
  return (
    <Section
      title="Social"
      icon={Megaphone}
      description="Followers per platform and every post's numbers, filed by content type so you can see which experiments work."
      actions={
        <>
          {s.windsor && <SyncButton />}
          <SnapshotButton today={g.today} />
          <AddPostButton today={g.today} />
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        {MAIN_PLATFORMS.map((p) => {
          const f = s.followers.find((x) => x.platform === p);
          return (
            <div key={p} className="rounded-lg border bg-card px-4 py-3">
              <p className="text-xs text-muted-foreground">{PLATFORM_LABEL[p]} followers</p>
              {f ? (
                <>
                  <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{n(f.followers)}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {f.change == null ? "No earlier figure yet" : `${f.change >= 0 ? "+" : ""}${f.change} in the period`} · {f.source === "manual" ? "entered" : "synced"} {formatDate(f.day, { withYear: false })}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1 text-sm font-medium">Not connected</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">No numbers yet. Use “Enter numbers”, or connect it in Windsor.ai.</p>
                </>
              )}
            </div>
          );
        })}
      </div>
      {s.followers
        .filter((f) => !MAIN_PLATFORMS.includes(f.platform))
        .map((f) => (
          <p key={f.platform} className="text-xs text-muted-foreground">
            {PLATFORM_LABEL[f.platform]}: {n(f.followers)} followers
          </p>
        ))}

      {reachDays > 1 && (
        <div className="rounded-xl border bg-card p-4">
          <p className="mb-3 text-sm font-medium">Daily reach (accounts that saw a post)</p>
          <TrendChart kind="columns" label="Social reach per day" days={g.days} series={[{ key: "reach", label: "Reach", color: "var(--viz-1)", values: g.days.map((d) => s.reachDaily[d] ?? 0) }]} />
        </div>
      )}

      <div className="grid gap-2">
        <h3 className="text-sm font-medium">Content experiments</h3>
        <p className="text-xs text-muted-foreground">{s.note} Rate = (likes + comments + shares + saves) ÷ reach.</p>
        <Table
          head={[{ label: "Content type" }, { label: "Posts", right: true }, { label: "Avg views", right: true }, { label: "Avg reach", right: true }, { label: "Avg interactions", right: true }, { label: "Rate", right: true }, { label: "Best post" }]}
          rows={s.types.map((t) => [
            t.type,
            t.posts,
            n(t.views),
            n(t.reach),
            t.interactions == null ? "–" : t.interactions.toFixed(1),
            t.rate == null ? "–" : `${(t.rate * 100).toFixed(1)}%`,
            t.best?.url ? (
              <a key="b" href={t.best.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {n(t.best.views ?? t.best.reach)} {t.best.views != null ? "views" : "reach"}
              </a>
            ) : (
              "–"
            ),
          ])}
          empty="No posts in this period yet."
        />
      </div>

      <div className="grid gap-2">
        <h3 className="text-sm font-medium">Posts in the period</h3>
        <Table
          head={[{ label: "Posted" }, { label: "Platform" }, { label: "Post" }, { label: "Content type" }, { label: "Views", right: true }, { label: "Reach", right: true }, { label: "Interactions", right: true }]}
          rows={s.posts.map((p) => [
            p.posted_at ? formatDate(p.posted_at, { withYear: false }) : "–",
            PLATFORM_LABEL[p.platform],
            <span key="post" className="block max-w-72 truncate" title={p.caption ?? ""}>
              {p.url ? (
                <a href={p.url} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {p.caption?.split("\n")[0] || p.media_type || "Open post"}
                </a>
              ) : (
                p.caption?.split("\n")[0] || p.external_id
              )}
            </span>,
            <ContentTypeSelect key="type" id={p.id} value={p.content_type} known={known} />,
            n(p.views),
            n(p.reach),
            n(interactionsOf(p)),
          ])}
          empty="No posts recorded in this period. Instagram syncs daily once Windsor.ai is set up; add TikTok and Facebook posts by hand."
        />
      </div>

      <p className="text-xs text-muted-foreground">
        {s.windsor
          ? s.lastSync
            ? `Instagram syncs daily through Windsor.ai; last sync ${formatRelative(s.lastSync.at)}${s.lastSync.results.some((r) => !r.ok) ? ` (failed: ${s.lastSync.results.find((r) => !r.ok)?.detail})` : ""}.`
            : "Instagram syncs daily through Windsor.ai; it hasn't run yet."
          : "No automatic feed yet: set WINDSOR_API_KEY (Windsor.ai → API key) in Vercel and Instagram syncs daily. Facebook and TikTok sync too once they're connected in Windsor.ai and mapped; until then, enter their numbers by hand."}
      </p>
    </Section>
  );
}

async function OutreachSection({ since }: { since: string }) {
  const r = await getOutreachGrowth(since);
  if (!r.ok) return <Unavailable error={r.error} />;
  const o = r.data;
  if (!o.accounts) return <Note>No sending account is connected. Connect them under <Link href="/outreach" className="underline">Outreach → Accounts</Link>.</Note>;
  const steps = [
    { label: "Sent", value: o.sent },
    { label: "Replied", value: o.replied },
    { label: "Interested", value: o.interested },
    { label: "In the CRM", value: o.inCrm },
    { label: "Bought", value: o.won },
  ];
  return (
    <div className="grid gap-4">
      {o.problems.length > 0 && <p className="text-xs text-warning">{o.problems.join(" ")}</p>}
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.label} className="rounded-lg border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{n(s.value)}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{i === 0 ? `${o.bounced} bounced` : `${pc(s.value, steps[i - 1].value)} of ${steps[i - 1].label.toLowerCase()}`}</p>
          </li>
        ))}
      </ol>
      <div className="grid gap-4 lg:grid-cols-3">
        {(
          [
            ["By vertical", "Niche", o.byNiche],
            ["By script", "Script", o.byScript],
            ["By week sent", "Week of", o.byWeek.map((w) => ({ ...w, key: formatDate(w.key, { withYear: false }) }))],
          ] as const
        ).map(([title, label, rows]) => (
          <div key={title} className="grid content-start gap-2">
            <h3 className="text-sm font-medium">{title}</h3>
            <Table
              head={[{ label }, { label: "Sent", right: true }, { label: "Reply", right: true }, { label: "Interested", right: true }]}
              rows={rows.map((x) => [x.key, x.sent, pc(x.replied, x.sent), x.interested])}
              empty="Nothing sent in this period."
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function GrowthSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-20 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  );
}
