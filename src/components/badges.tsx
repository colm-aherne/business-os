import { Badge } from "@/components/ui/badge";
import {
  CONTACT_TYPE_LABEL,
  PRIORITY_LABEL,
  PROJECT_STATUS_LABEL,
  TASK_STATUS_LABEL,
  type ContactType,
  type Priority,
  type ProjectStatus,
  type TaskStatus,
} from "@/lib/domain";
import { cn } from "@/lib/utils";

// Colour carries meaning only: warning for urgency/overdue, success for done,
// AI blue for active work. Everything else stays neutral.

const dot = "size-1.5 rounded-full";

export function PriorityBadge({ priority, className }: { priority: Priority; className?: string }) {
  const tone =
    priority === "urgent"
      ? "bg-destructive"
      : priority === "high"
        ? "bg-warning"
        : priority === "medium"
          ? "bg-muted-foreground/60"
          : "bg-muted-foreground/30";
  return (
    <Badge variant="outline" className={cn("gap-1.5 font-normal text-muted-foreground", className)}>
      <span className={cn(dot, tone)} aria-hidden />
      {PRIORITY_LABEL[priority]}
    </Badge>
  );
}

export function ContactTypeBadge({ type }: { type: ContactType }) {
  return (
    <Badge variant="secondary" className={cn("font-normal", type === "customer" && "bg-success/15 text-success")}>
      {CONTACT_TYPE_LABEL[type]}
    </Badge>
  );
}

export function StageBadge({ name, isWon, isLost }: { name: string | null; isWon?: boolean; isLost?: boolean }) {
  if (!name) return <span className="text-sm text-muted-foreground">No stage</span>;
  return (
    <Badge
      variant="outline"
      className={cn("font-normal", isWon && "border-success/40 text-success", isLost && "text-muted-foreground line-through")}
    >
      {name}
    </Badge>
  );
}

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const tone: Record<ProjectStatus, string> = {
    planning: "text-muted-foreground",
    active: "border-ai/40 text-ai",
    on_hold: "border-warning/40 text-warning",
    completed: "border-success/40 text-success",
    cancelled: "text-muted-foreground line-through",
  };
  return (
    <Badge variant="outline" className={cn("font-normal", tone[status])}>
      {PROJECT_STATUS_LABEL[status]}
    </Badge>
  );
}

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  const tone: Record<TaskStatus, string> = {
    todo: "text-muted-foreground",
    in_progress: "border-ai/40 text-ai",
    waiting: "border-warning/40 text-warning",
    completed: "border-success/40 text-success",
  };
  return (
    <Badge variant="outline" className={cn("font-normal", tone[status])}>
      {TASK_STATUS_LABEL[status]}
    </Badge>
  );
}

export function DueDate({ date, overdue, className }: { date: string | null; overdue?: boolean; className?: string }) {
  if (!date) return <span className={cn("text-muted-foreground", className)}>No date</span>;
  const label = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
  return (
    <time dateTime={date} className={cn(overdue ? "font-medium text-warning" : "text-muted-foreground", className)}>
      {overdue && <span className="sr-only">Overdue: </span>}
      {label}
    </time>
  );
}
