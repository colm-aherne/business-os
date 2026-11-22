// Overview widgets and their default layout. The owner's layout is stored in
// businesses.settings.dashboard as { order: WidgetId[], hidden: WidgetId[] }.

export const WIDGETS = {
  metrics: { label: "Key metrics", description: "Leads, customers, projects and task counts." },
  briefing: { label: "Daily briefing", description: "An AI summary of what needs attention, written from your records." },
  attention: { label: "Needs attention", description: "Overdue and high-priority tasks." },
  follow_ups: { label: "Follow-ups due", description: "Contacts whose follow-up date has arrived." },
  approvals: { label: "Pending approvals", description: "AI actions waiting for your decision." },
  projects: { label: "Active projects", description: "Progress, customer and deadline for active work." },
  activity: { label: "Recent activity", description: "Latest changes across the business." },
} as const;

export type WidgetId = keyof typeof WIDGETS;
export const WIDGET_IDS = Object.keys(WIDGETS) as WidgetId[];

export type DashboardLayout = { order: WidgetId[]; hidden: WidgetId[] };

/** Read a stored layout defensively: unknown ids are dropped, new widgets appended. */
export function resolveLayout(settings: unknown): DashboardLayout {
  const raw = (settings as { dashboard?: { order?: unknown; hidden?: unknown } } | null)?.dashboard;
  const isId = (v: unknown): v is WidgetId => typeof v === "string" && v in WIDGETS;
  const order = Array.isArray(raw?.order) ? raw.order.filter(isId) : [];
  for (const id of WIDGET_IDS) if (!order.includes(id)) order.push(id);
  const hidden = Array.isArray(raw?.hidden) ? raw.hidden.filter(isId) : [];
  return { order: Array.from(new Set(order)), hidden: Array.from(new Set(hidden)) };
}
