import type { ActivityEntry } from "@/lib/domain";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/domain";

/** Human-readable sentence and link for an audit log entry. */
export function describeActivity(a: ActivityEntry): { text: string; href: string | null } {
  const m = a.metadata ?? {};
  const name = (m.name ?? m.title) as string | undefined;
  const quoted = name ? `“${name}”` : "";
  const link = (base: string) => (a.entity_id ? `${base}/${a.entity_id}` : null);

  switch (a.action) {
    case "business.created":
      return { text: "Workspace created", href: null };
    case "contact.created":
      return { text: `Added contact ${quoted}`.trim(), href: link("/crm") };
    case "contact.updated":
      return { text: "Updated a contact", href: link("/crm") };
    case "contact.stage_changed":
      return { text: "Moved a contact in the pipeline", href: link("/crm") };
    case "contact.archived":
      return { text: "Archived a contact", href: link("/crm") };
    case "contact.restored":
      return { text: "Restored a contact", href: link("/crm") };
    case "contact.deleted":
      return { text: `Deleted contact ${quoted}`.trim(), href: null };
    case "contact.follow_up_set":
      return { text: "Scheduled a follow-up", href: link("/crm") };
    case "contact.follow_up_cleared":
      return { text: "Cleared a follow-up", href: link("/crm") };
    case "sale.recorded":
      return { text: `Recorded a sale${name ? `: ${name}` : ""}`, href: a.entity_type === "contact" ? link("/crm") : "/growth" };
    case "sale.ended":
      return { text: "Marked a sale as cancelled", href: a.entity_type === "contact" ? link("/crm") : "/growth" };
    case "sale.reopened":
      return { text: "Reopened a sale", href: a.entity_type === "contact" ? link("/crm") : "/growth" };
    case "sale.deleted":
      return { text: "Deleted a sale", href: null };
    case "interaction.logged":
      return { text: `Logged a ${String(m.type ?? "interaction")}`, href: link("/crm") };
    case "project.created":
      return { text: `Created project ${quoted}`.trim(), href: link("/projects") };
    case "project.updated":
      return { text: `Updated project ${quoted}`.trim(), href: link("/projects") };
    case "project.archived":
      return { text: "Archived a project", href: link("/projects") };
    case "project.restored":
      return { text: "Restored a project", href: link("/projects") };
    case "project.deleted":
      return { text: "Deleted a project", href: null };
    case "task.created":
      return { text: `Created task ${quoted}`.trim(), href: "/projects/tasks" };
    case "task.updated":
      return { text: `Updated task ${quoted}`.trim(), href: "/projects/tasks" };
    case "task.completed":
      return { text: `Completed ${quoted || "a task"}`, href: "/projects/tasks" };
    case "task.status_changed":
      return {
        text: `Moved ${quoted || "a task"} to ${TASK_STATUS_LABEL[m.status as TaskStatus] ?? "a new status"}`,
        href: "/projects/tasks",
      };
    case "task.deleted":
      return { text: `Deleted task ${quoted}`.trim(), href: null };
    case "task.assigned":
      return { text: `Moved ${quoted || "a task"} to someone else`, href: "/team" };
    case "team.work_found": {
      const made = Number(m.created ?? 0);
      const moved = Number(m.assigned ?? 0);
      const how = m.automatic ? " (morning run)" : "";
      return { text: `Find work${how}: ${made} new ${made === 1 ? "task" : "tasks"}${moved ? `, ${moved} assigned` : ""}`, href: "/team" };
    }
    case "employee.added":
      return { text: `Added ${name ?? "someone"} to Team tasks`, href: "/team" };
    case "employee.updated":
      return { text: `Updated ${name ?? "someone"} in Team tasks`, href: "/team" };
    case "employee.removed":
      return { text: `Removed ${name ?? "someone"} from Team tasks`, href: "/team" };
    case "document.indexed":
      return { text: "Added a document to the Knowledge Base", href: link("/knowledge") };
    case "document.note_created":
      return { text: `Wrote note ${quoted}`.trim(), href: link("/knowledge") };
    case "document.updated":
      return { text: `Updated ${quoted || "a document"}`, href: link("/knowledge") };
    case "document.deleted":
      return { text: `Deleted ${quoted || "a document"}`, href: null };
    case "document.processing_failed":
      return { text: "A document couldn't be indexed", href: link("/knowledge") };
    case "ai.turn":
      return { text: "The assistant looked up business records", href: a.entity_id ? `/assistant?c=${a.entity_id}` : "/assistant" };
    case "ai.action_failed":
      return { text: `An approved AI change didn't go through${m.tool ? ` (${String(m.tool).replace(/_/g, " ")})` : ""}`, href: "/assistant/actions?status=closed" };
    case "ai.action_rejected":
      return { text: "Rejected an AI proposal", href: "/assistant/actions?status=closed" };
    case "ai.briefing":
      return { text: "Generated the daily briefing", href: "/" };
    case "gmail.connected":
      return { text: `Connected Gmail${m.account ? ` (${String(m.account)})` : ""}`, href: "/applications" };
    case "gmail.disconnected":
      return { text: "Disconnected Gmail", href: "/applications" };
    case "gmail.error":
      return { text: `Gmail: ${String(m.error ?? "a connection problem")}`, href: "/applications" };
    case "gmail.draft_created":
      return { text: `Saved a Gmail draft${m.to ? ` to ${String(m.to)}` : ""}`, href: "/applications" };
    case "outreach.automation_requested": {
      const verb: Record<string, string> = { enable: "turn on", disable: "turn off", dry_run: "dry-run", run_now: "run" };
      return {
        text: `Asked ${String(m.account ?? "an account")} to ${verb[String(m.request)] ?? "change"} ${String(m.automation ?? "an automation")}`,
        href: m.automation === "socialAutopilot" ? "/social" : "/outreach?tab=automations",
      };
    }
    case "team.member_invited":
      return { text: `Added ${String(m.email ?? "someone")} to the team as ${m.role === "admin" ? "an admin" : "a member"}`, href: "/settings#team" };
    case "team.member_joined":
      return { text: "Set up their account and joined the team", href: "/settings#team" };
    case "team.role_changed":
      return { text: `Changed someone's role to ${m.role === "admin" ? "admin" : "member"}`, href: "/settings#team" };
    case "team.member_removed":
      return { text: "Removed someone from the team", href: "/settings#team" };
    case "social.post_skipped":
      return { text: "Skipped a planned social post", href: "/social" };
    case "social.post_restored":
      return { text: "Brought back a skipped social post", href: "/social" };
    case "outreach.account_connected":
      return { text: `Connected ${String(m.account ?? "an outreach account")}`, href: "/outreach?tab=accounts" };
    case "outreach.account_disconnected":
      return { text: `Disconnected ${String(m.account ?? "an outreach account")}`, href: "/outreach?tab=accounts" };
    case "outreach.cold_sender_changed":
      return {
        text:
          m.sendingOn === true
            ? `Switched on cold email from ${String(m.account ?? "a Zoho sender")}`
            : m.sendingOn === false
              ? `Switched off cold email from ${String(m.account ?? "a Zoho sender")}`
              : `Changed the Zoho sender ${String(m.account ?? "")}`,
        href: "/outreach?tab=accounts",
      };
    case "outreach.settings_saved":
      return { text: "Saved outreach settings", href: "/outreach?tab=settings" };
    case "outreach.script_saved":
      return { text: "Saved an outreach script", href: "/outreach?tab=scripts" };
    case "inbox_lead.dismissed":
      return { text: "Marked an inbox email as not a lead", href: "/inbox" };
    case "inbox_lead.restored":
      return { text: "Put an inbox email back in the leads", href: "/inbox" };
    case "zoho.connected":
      return { text: `Connected the Zoho mailbox ${String(m.account ?? "")}`.trim(), href: "/inbox" };
    case "zoho.disconnected":
      return { text: `Disconnected the Zoho mailbox ${String(m.account ?? "")}`.trim(), href: "/inbox" };
    case "zoho.error":
      return { text: `Zoho mailbox problem: ${String(m.account ?? "")} ${String(m.error ?? "")}`.trim(), href: "/inbox" };
    case "website_lead.dismissed":
      return { text: "Marked a website enquiry as not a lead", href: "/inbox" };
    case "website_lead.restored":
      return { text: "Put a website enquiry back in the leads", href: "/inbox" };
    case "settings.business_updated":
      return { text: "Updated business settings", href: "/settings" };
    default:
      return { text: a.action.replace(/[._]/g, " "), href: null };
  }
}
