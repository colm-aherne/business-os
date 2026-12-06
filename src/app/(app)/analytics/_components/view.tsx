import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleAlert } from "lucide-react";
import { TrendChart } from "@/components/charts/trend-chart";
import { TOOL_LABEL } from "@/lib/ai/events";
import { compact, duration, pct, type AnalyticsRaw, type Derived, type Rate } from "@/lib/analytics";
import { formatDate, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

/* The Analytics page body (PRD 11). Presentational: everything comes from analytics_summary(). */

const PROVIDER: Record<string, string> = { "claude-code": "Claude Code", "openai-compatible": "Free API key", none: "No AI", unknown: "Unknown" };
const INTEGRATION: Record<string, string> = { gmail: "Gmail", zoho: "Zoho Mail" };
const integrationName = (p: string) => INTEGRATION[p] ?? (p.startsWith("ringly:") ? `Outreach: ${p.slice(7)}` : p.startsWith("zoho:") ? `Zoho: ${p.slice(5)}` : p);
const toolName = (t: string) => TOOL_LABEL[t] ?? t;

function Stat({ label, value, note, warn }: { label: string; value: React.ReactNode; note?: React.ReactNode; warn?: boolean }) {
  return (
    <div className="min-w-0 rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 flex items-center gap-1.5 text-2xl font-semibold tracking-tight tabular-nums", warn && "text-warning")}>
        {warn && <AlertTriangle className="size-4" aria-label="Needs attention" />}
        {value}
      </p>
      {note && <p className="mt-0.5 truncate text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

const rateNote = (r: Rate, of: string, empty: string) => (r.whole === 0 ? empty : `${r.part} of ${r.whole} ${of}`);

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6";

export function AnalyticsView({ raw, derived: d }: { raw: AnalyticsRaw; derived: Derived }) {
  const days = raw.tasks.daily.map((x) => x.day);
  const period = `${formatDate(raw.start, { withYear: false })} – ${formatDate(raw.end, { withYear: false })}`;

  return (
    <div className="grid gap-10">
      <p className="-mt-4 text-xs text-muted-foreground">
        {period} · days counted in {raw.timezone}. Figures come from your records; nothing is estimated.
      </p>

      <Section title="Business now" description="Current totals, whatever the period.">
        <div className={grid}>
          <Stat label="Contacts" value={raw.business.contacts} note="Not archived" />
          <Stat label="Leads" value={raw.business.leads} />
          <Stat label="Customers" value={raw.business.customers} />
          <Stat label="Active projects" value={raw.business.active_projects} />
          <Stat label="Outstanding tasks" value={raw.business.outstanding_tasks} />
          <Stat
            label="Overdue tasks"
            value={raw.business.overdue_tasks}
            warn={raw.business.overdue_tasks > 0}
            note={rateNote(d.tasks.overdue, "with a due date", "None have a due date")}
          />
        </div>
      </Section>

      <Section title="Tasks" description="Created and completed in the period.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Created" value={raw.tasks.created} />
          <Stat label="Completed" value={raw.tasks.completed} />
          <Stat label="Completed on time" value={pct(d.tasks.onTime)} note={rateNote(d.tasks.onTime, "with a due date", "No completed tasks had a due date")} />
          <Stat label="Overdue rate" value={pct(d.tasks.overdue)} note="Of open tasks with a due date, now" />
        </div>
        <div className="rounded-xl border bg-card p-4">
          <TrendChart
            kind="lines"
            label={`Tasks created and completed per day, ${period}`}
            days={days}
            series={[
              { key: "created", label: "Created", color: "var(--viz-1)", values: raw.tasks.daily.map((x) => x.created) },
              { key: "completed", label: "Completed", color: "var(--viz-2)", values: raw.tasks.daily.map((x) => x.completed) },
            ]}
          />
        </div>
      </Section>

      <Section title="AI assistant" description="Conversations, tool use and response times in the period.">
        <div className={grid}>
          <Stat label="Conversations started" value={raw.ai.conversations} />
          <Stat label="Replies" value={raw.ai.replies} note={raw.ai.failed_replies ? `${raw.ai.failed_replies} couldn't be answered` : "None failed"} />
          <Stat label="Tool calls" value={raw.ai.tool_calls} />
          <Stat
            label="Tool success"
            value={pct(d.ai.toolSuccess)}
            warn={(d.ai.toolSuccess.value ?? 1) < 0.9}
            note={rateNote(d.ai.toolSuccess, "calls", "No tool calls yet")}
          />
          <Stat label="Response time (median)" value={duration(raw.ai.latency_p50_ms)} note={raw.ai.timed_replies ? `90% within ${duration(raw.ai.latency_p90_ms)}` : "No timed replies"} />
          <Stat label="Tokens" value={compact(d.ai.inputTokens + d.ai.outputTokens)} note={`${compact(d.ai.inputTokens)} in · ${compact(d.ai.outputTokens)} out`} />
        </div>

        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border bg-card p-4">
            <p className="mb-3 text-sm font-medium">Replies per day</p>
            <TrendChart kind="columns" label={`Assistant replies per day, ${period}`} days={raw.ai.daily.map((x) => x.day)} series={[{ key: "replies", label: "Replies", color: "var(--viz-1)", values: raw.ai.daily.map((x) => x.replies) }]} />
          </div>

          <div className="rounded-xl border bg-card p-4">
            <p className="mb-3 text-sm font-medium">Tools</p>
            {raw.ai.tools.length === 0 ? (
              <p className="text-sm text-muted-foreground">No tool calls in this period.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm tabular-nums">
                  <thead className="text-xs text-muted-foreground">
                    <tr className="text-left">
                      <th className="pb-2 font-normal">Tool</th>
                      <th className="pb-2 text-right font-normal">Calls</th>
                      <th className="pb-2 text-right font-normal">Failed</th>
                      <th className="pb-2 text-right font-normal">Median</th>
                    </tr>
                  </thead>
                  <tbody>
                    {raw.ai.tools.map((t) => {
                      const top = raw.ai.tools[0].calls || 1;
                      return (
                        <tr key={t.name} className="border-t">
                          <td className="py-1.5 pr-3">
                            <span className="block truncate" title={t.name}>
                              {toolName(t.name)}
                            </span>
                            <span className="mt-1 block h-1 rounded-full bg-viz-1/80" style={{ width: `${Math.max(4, (t.calls / top) * 100)}%` }} aria-hidden />
                          </td>
                          <td className="py-1.5 text-right">{t.calls}</td>
                          <td className={cn("py-1.5 text-right", t.failed > 0 && "text-warning")}>{t.failed}</td>
                          <td className="py-1.5 text-right text-muted-foreground">{duration(t.p50_ms)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border bg-card p-4 text-sm">
          <p className="mb-2 font-medium">Usage and cost</p>
          {raw.ai.usage.length === 0 ? (
            <p className="text-muted-foreground">No replies in this period.</p>
          ) : (
            <ul className="grid gap-1">
              {raw.ai.usage.map((u) => (
                <li key={u.provider} className="flex flex-wrap justify-between gap-2 tabular-nums">
                  <span>{PROVIDER[u.provider] ?? u.provider}</span>
                  <span className="text-muted-foreground">
                    {u.replies} replies · {compact(u.input_tokens)} tokens in · {compact(u.output_tokens)} out
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Cost isn&apos;t estimated: Ringly Manager doesn&apos;t know your provider&apos;s prices. Claude Code runs on your Claude plan; a free-tier key has no
            charge.
          </p>
        </div>
      </Section>

      <Section title="Approvals" description="Changes the assistant proposed in the period, and what you decided.">
        <div className={grid}>
          <Stat label="Proposed" value={d.approvals.proposed} note={raw.approvals.drafts ? `Plus ${raw.approvals.drafts} email drafts` : undefined} />
          <Stat label="Approved" value={pct(d.approvals.approval)} note={rateNote(d.approvals.approval, "decisions", "No decisions yet")} />
          <Stat label="Rejected" value={pct(d.approvals.rejection)} note={rateNote(d.approvals.rejection, "decisions", "No decisions yet")} />
          <Stat
            label="Expired or cancelled"
            value={pct({ value: d.approvals.decided ? (d.approvals.expiry.part + d.approvals.cancellation.part) / d.approvals.decided : null, part: 0, whole: 0 })}
            note={d.approvals.decided ? `${d.approvals.expiry.part} expired · ${d.approvals.cancellation.part} cancelled` : "No decisions yet"}
          />
          <Stat
            label="Waiting for you"
            value={d.approvals.pending}
            note={
              d.approvals.pending ? (
                <Link href="/assistant/actions" className="hover:text-foreground hover:underline">
                  Review them
                </Link>
              ) : (
                "Nothing waiting"
              )
            }
          />
          <Stat
            label="Carried out OK"
            value={pct(d.approvals.execution)}
            warn={d.approvals.failed > 0}
            note={rateNote(d.approvals.execution, "approved changes", "Nothing carried out yet")}
          />
        </div>
      </Section>

      <Section title="Integrations" description="Connection problems and provider errors.">
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border bg-card p-4 text-sm">
            <p className="mb-2 font-medium">Errors in the period</p>
            {d.integrations.errors === 0 ? (
              <p className="flex items-center gap-2 text-muted-foreground">
                <CheckCircle2 className="size-4 text-success" aria-hidden />
                None logged.
              </p>
            ) : (
              <ul className="grid gap-1">
                {Object.entries(raw.integrations.errors).map(([action, n]) => (
                  <li key={action} className="flex justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <CircleAlert className="size-4 text-warning" aria-hidden />
                      {integrationName(action.replace(/\.error$/, ""))}
                    </span>
                    <span className="tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border bg-card p-4 text-sm">
            <p className="mb-2 font-medium">Connections now</p>
            {raw.integrations.connections.length === 0 ? (
              <p className="text-muted-foreground">
                Nothing connected.{" "}
                <Link href="/applications" className="text-foreground hover:underline">
                  Applications
                </Link>
              </p>
            ) : (
              <ul className="grid gap-1.5">
                {raw.integrations.connections.map((c) => (
                  <li key={c.provider} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>{integrationName(c.provider)}</span>
                    <span className={cn("text-xs", c.status === "connected" ? "text-success" : c.status === "disconnected" ? "text-muted-foreground" : "text-warning")}>
                      {c.status === "connected" ? "Connected" : c.status === "expired" ? "Reconnect needed" : c.status === "error" ? "Needs attention" : "Not connected"}
                      {c.status !== "connected" && c.last_error ? ` · ${c.last_error}` : ""}
                      <span className="text-muted-foreground"> · {formatRelative(c.updated_at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Section>
    </div>
  );
}
