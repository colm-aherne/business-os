/* The rates on the Analytics page, worked out from analytics_summary()'s output. Run: npm run test:analytics
 * (The SQL itself is tested in supabase/tests/schema.test.mjs.) */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, { alias: { "@": path.join(root, "src") } });
const { derive, pct, duration, compact } = await jiti.import(path.join(root, "src/lib/analytics.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

const base = {
  days: 30, start: "2026-10-23", end: "2026-11-21", timezone: "Europe/Dublin",
  business: { contacts: 0, leads: 0, customers: 0, active_projects: 0, outstanding_tasks: 0, open_with_due: 0, overdue_tasks: 0 },
  tasks: { created: 0, completed: 0, completed_with_due: 0, completed_on_time: 0, daily: [] },
  ai: { conversations: 0, replies: 0, failed_replies: 0, tool_calls: 0, tool_ok: 0, tool_failed: 0, latency_p50_ms: null, latency_p90_ms: null, timed_replies: 0, tools: [], usage: [], daily: [] },
  approvals: { by_status: {}, drafts: 0 },
  integrations: { errors: {}, connections: [] },
};

{
  const d = derive(base);
  ok(d.tasks.onTime.value === null && pct(d.tasks.onTime) === "—", "an empty business shows no rate, not 0%");
  ok(d.ai.toolSuccess.value === null && d.approvals.approval.value === null && d.approvals.execution.value === null, "every rate with nothing to divide by is empty");
  ok(duration(null) === "—", "no timing reads as a dash");
}
{
  const d = derive({
    ...base,
    business: { ...base.business, open_with_due: 4, overdue_tasks: 1 },
    tasks: { ...base.tasks, completed_with_due: 3, completed_on_time: 2 },
    ai: { ...base.ai, tool_ok: 9, tool_failed: 1, replies: 5, failed_replies: 1, usage: [{ provider: "claude-code", replies: 5, input_tokens: 12000, output_tokens: 800 }, { provider: "openai-compatible", replies: 2, input_tokens: 500, output_tokens: 100 }] },
    approvals: { by_status: { pending_approval: 2, succeeded: 5, failed: 1, rejected: 3, expired: 1 }, drafts: 4 },
    integrations: { errors: { "gmail.error": 2 }, connections: [{ provider: "gmail", status: "error", last_error: "x", updated_at: "" }, { provider: "ringly:a@b", status: "connected", last_error: null, updated_at: "" }] },
  });
  ok(pct(d.tasks.onTime) === "67%" && pct(d.tasks.overdue) === "25%", "on-time and overdue rates");
  ok(pct(d.ai.toolSuccess) === "90%" && pct(d.ai.replyFailure) === "20%", "tool success and reply failure rates");
  ok(d.ai.inputTokens === 12500 && d.ai.outputTokens === 900, "tokens add up across providers");
  ok(d.approvals.decided === 10 && d.approvals.proposed === 12 && d.approvals.pending === 2, "decided = approved + rejected + expired; drafts aren't counted");
  ok(pct(d.approvals.approval) === "60%" && pct(d.approvals.rejection) === "30%" && pct(d.approvals.expiry) === "10%", "approval, rejection and expiry rates");
  ok(pct(d.approvals.execution) === "83%", "approved changes carried out successfully (5 of 6)");
  ok(d.integrations.errors === 2 && d.integrations.unhealthy === 1, "integration errors and unhealthy connections");
}
ok(duration(850) === "850 ms" && duration(3000) === "3.0 s" && duration(25_400) === "25 s", "durations read naturally");
ok(compact(950) === "950" && /12(\.\d)?K/.test(compact(12_300)), "large numbers are shortened");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
