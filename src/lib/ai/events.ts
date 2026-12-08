/* The chat stream's events (newline-delimited JSON). Shared by the server and the Command Centre UI. */

export type ToolActivity = {
  id: string;
  name: string;
  input: unknown;
  ok?: boolean;
  summary?: string;
  ms?: number;
};

export type SourceRef = { id: string; title: string; kind: "document" | "contact" | "project" };

export type ActionStatus = "proposed" | "pending_approval" | "approved" | "rejected" | "cancelled" | "expired" | "executing" | "succeeded" | "failed";

/** An AI action as the UI shows it (PRD 5.3): what it would do, its preview, and where it stands. */
export type ActionView = {
  id: string;
  tool: string;
  permission: "read" | "prepare" | "execute";
  title: string;
  preview: { label: string; before?: string | null; after: string | null }[];
  status: ActionStatus;
  createdAt: string;
  expiresAt: string | null;
  executedAt: string | null;
  conversationId: string | null;
  messageId: string | null;
  result?: { href?: string; summary?: string; draft?: { to: string; toName: string | null; subject: string; body: string } };
  error?: string | null;
};

export type ChatEvent =
  | { type: "meta"; conversationId: string; provider: string; userMessageId: string }
  | { type: "action"; action: ActionView }
  | { type: "text"; delta: string }
  | { type: "tool_start"; id: string; name: string; input: unknown }
  | { type: "tool_end"; id: string; ok: boolean; summary: string; ms: number }
  | { type: "done"; messageId: string; sources: SourceRef[] }
  | { type: "error"; message: string };

/** What an assistant message stores in messages.metadata. */
export type AssistantMeta = {
  provider?: string;
  model?: string;
  tools?: ToolActivity[];
  sources?: SourceRef[];
  actionIds?: string[];
  usage?: { input?: number; output?: number };
  durationMs?: number;
  stopped?: boolean;
  error?: string;
};

export const TOOL_LABEL: Record<string, string> = {
  get_business_overview: "Checked the business overview",
  search_contacts: "Searched contacts",
  get_contact_details: "Read a contact",
  list_tasks: "Listed tasks",
  get_project_status: "Checked projects",
  search_documents: "Searched the Knowledge Base",
  get_recent_activity: "Read recent activity",
  create_task: "Proposed a task",
  update_task: "Proposed a task change",
  create_contact: "Proposed a new contact",
  update_contact: "Proposed a contact change",
  log_interaction: "Proposed logging an interaction",
  create_project: "Proposed a project",
  update_project: "Proposed a project change",
  create_document: "Proposed a Knowledge Base note",
  prepare_email: "Drafted an email",
  search_email: "Searched Gmail",
  read_email_thread: "Read an email conversation",
  create_gmail_draft: "Proposed a Gmail draft",
  get_manager_data: "Checked Ringly Manager",
};

export const ACTION_STATUS_LABEL: Record<ActionStatus, string> = {
  proposed: "Proposed",
  pending_approval: "Needs approval",
  approved: "Approved",
  rejected: "Rejected",
  cancelled: "Cancelled",
  expired: "Expired",
  executing: "Running",
  succeeded: "Done",
  failed: "Failed",
};
