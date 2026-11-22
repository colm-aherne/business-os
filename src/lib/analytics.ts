/* Analytics (PRD 11): the shape analytics_summary() returns, and the rates worked out from it.
 * Pure functions, no database access, so they're easy to test. A rate with nothing to divide by is null (shown as
 * "no data yet"), never 0% or a guess. */

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export type AnalyticsRaw = {
  days: number;
  start: string;
  end: string;
  timezone: string;
  business: { contacts: number; leads: number; customers: number; active_projects: number; outstanding_tasks: number; open_with_due: number; overdue_tasks: number };
  tasks: {
    created: number;
    completed: number;
    completed_with_due: number;
    completed_on_time: number;
    daily: { day: string; created: number; completed: number }[];
  };
  ai: {
    conversations: number;
    replies: number;
    failed_replies: number;
    tool_calls: number;
    tool_ok: number;
    tool_failed: number;
    latency_p50_ms: number | null;
    latency_p90_ms: number | null;
    timed_replies: number;
    tools: { name: string; calls: number; ok: number; failed: number; p50_ms: number | null }[];
    usage: { provider: string; replies: number; input_tokens: number; output_tokens: number }[];
    daily: { day: string; replies: number }[];
  };
  approvals: { by_status: Partial<Record<string, number>>; drafts: number };
  integrations: {
    errors: Record<string, number>;
    connections: { provider: string; status: "connected" | "disconnected" | "error" | "expired"; last_error: string | null; updated_at: string }[];
  };
};

/** part ÷ whole, or null when there's nothing to divide by. */
export type Rate = { value: number | null; part: number; whole: number };
export const rate = (part: number, whole: number): Rate => ({ value: whole > 0 ? part / whole : null, part, whole });

export function derive(r: AnalyticsRaw) {
  const s = (k: string) => r.approvals.by_status[k] ?? 0;
  const approved = s("approved") + s("executing") + s("succeeded") + s("failed");
  const decided = approved + s("rejected") + s("expired") + s("cancelled");
  const proposed = decided + s("pending_approval") + s("proposed");
  return {
    tasks: {
      onTime: rate(r.tasks.completed_on_time, r.tasks.completed_with_due),
      overdue: rate(r.business.overdue_tasks, r.business.open_with_due),
    },
    ai: {
      toolSuccess: rate(r.ai.tool_ok, r.ai.tool_ok + r.ai.tool_failed),
      replyFailure: rate(r.ai.failed_replies, r.ai.replies),
      inputTokens: r.ai.usage.reduce((n, u) => n + u.input_tokens, 0),
      outputTokens: r.ai.usage.reduce((n, u) => n + u.output_tokens, 0),
    },
    approvals: {
      proposed,
      pending: s("pending_approval") + s("proposed"),
      decided,
      approval: rate(approved, decided),
      rejection: rate(s("rejected"), decided),
      expiry: rate(s("expired"), decided),
      cancellation: rate(s("cancelled"), decided),
      execution: rate(s("succeeded"), s("succeeded") + s("failed")),
      succeeded: s("succeeded"),
      failed: s("failed"),
    },
    integrations: {
      errors: Object.values(r.integrations.errors).reduce((n, v) => n + v, 0),
      unhealthy: r.integrations.connections.filter((c) => c.status === "error" || c.status === "expired").length,
    },
  };
}

export type Derived = ReturnType<typeof derive>;

export const pct = (r: Rate) => (r.value === null ? "—" : `${Math.round(r.value * 100)}%`);

export function duration(ms: number | null) {
  if (ms === null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

export function compact(n: number) {
  return new Intl.NumberFormat("en-IE", { notation: n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
}
