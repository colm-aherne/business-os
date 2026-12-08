// Domain types and labels shared by server and client code. Mirrors the SQL
// schema in supabase/migrations. Replace with generated Supabase types once
// the project is linked (see README).

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { low: "Low", medium: "Medium", high: "High", urgent: "Urgent" };

export const CONTACT_TYPES = ["lead", "customer", "partner", "supplier", "other"] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];
export const CONTACT_TYPE_LABEL: Record<ContactType, string> = {
  lead: "Lead",
  customer: "Customer",
  partner: "Partner",
  supplier: "Supplier",
  other: "Other",
};

export const INTERACTION_TYPES = ["email", "call", "meeting", "message", "note", "other"] as const;
export type InteractionType = (typeof INTERACTION_TYPES)[number];
export const INTERACTION_TYPE_LABEL: Record<InteractionType, string> = {
  email: "Email",
  call: "Call",
  meeting: "Meeting",
  message: "Message",
  note: "Note",
  other: "Other",
};

export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const TASK_STATUSES = ["todo", "in_progress", "waiting", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  waiting: "Waiting",
  completed: "Completed",
};

export type DocumentSource = "upload" | "note";
export type ProcessingStatus = "pending" | "processing" | "ready" | "failed";

export type PipelineStage = {
  id: string;
  name: string;
  position: number;
  is_won: boolean;
  is_lost: boolean;
};

export type Contact = {
  id: string;
  business_id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  contact_type: ContactType;
  lead_source: string | null;
  stage_id: string | null;
  priority: Priority;
  tags: string[];
  notes: string | null;
  last_interaction_at: string | null;
  next_follow_up_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Interaction = {
  id: string;
  contact_id: string;
  type: InteractionType;
  description: string;
  occurred_at: string;
  actor_type: "user" | "ai" | "system" | "integration";
};

export type Project = {
  id: string;
  business_id: string;
  contact_id: string | null;
  name: string;
  description: string | null;
  notes: string | null;
  status: ProjectStatus;
  priority: Priority;
  start_date: string | null;
  deadline: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ProjectOverview = Project & { task_count: number; completed_task_count: number; progress: number };

export type Task = {
  id: string;
  business_id: string;
  project_id: string | null;
  contact_id: string | null;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  position: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  /** Team tasks (phase 9): who it's for, who chose them, why, and what it was made from. */
  assignee_id: string | null;
  assigned_by: "ai" | "user" | null;
  assign_reason: string | null;
  source_key: string | null;
};

export type TaskOverview = Task & { is_overdue: boolean };

export type KbFolder = { id: string; parent_id: string | null; name: string };

export type KbDocument = {
  id: string;
  business_id: string;
  folder_id: string | null;
  project_id: string | null;
  contact_id: string | null;
  title: string;
  description: string | null;
  source: DocumentSource;
  file_path: string | null;
  file_name: string | null;
  content_type: string | null;
  size_bytes: number | null;
  body: string | null;
  category: string | null;
  tags: string[];
  processing_status: ProcessingStatus;
  processing_error: string | null;
  extracted_chars: number | null;
  created_at: string;
  updated_at: string;
};

export type ActivityEntry = {
  id: string;
  actor_type: "user" | "ai" | "system" | "integration";
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
};

/** "Ada Lovelace", or the company, or the email: whatever identifies the contact. */
export function contactName(c: Pick<Contact, "first_name" | "last_name" | "company" | "email">): string {
  const full = [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
  return full || c.company || c.email || "Unnamed contact";
}
