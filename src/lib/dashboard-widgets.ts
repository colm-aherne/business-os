// Overview widgets and their default layout. The owner's layout is stored in
// businesses.settings.dashboard as { order: WidgetId[], hidden: WidgetId[] }.

export const WIDGETS = {
  needs_you: {
    label: "Needs you today",
    description: "Everyone waiting on you: website enquiries, outreach replies where it's your move, and follow-ups due.",
  },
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

/** v marks a layout chosen in Ringly Manager; older or missing layouts start from the simple default once. */
export type DashboardLayout = { order: WidgetId[]; hidden: WidgetId[]; v?: number };

/** Bumped when Business OS became Ringly Manager, so the Today page starts simple for everyone, once. */
export const LAYOUT_VERSION = 2;

/** The simple Today page: Needs you, Key metrics and Follow-ups. The rest can be switched back on in Settings. */
export const SIMPLE_HIDDEN: WidgetId[] = ["briefing", "attention", "approvals", "projects", "activity"];

/** New widgets that go to the top of a layout saved before they existed, instead of the bottom. */
const NEW_AT_TOP: WidgetId[] = ["needs_you"];

/** Read a stored layout defensively: unknown ids are dropped, new widgets appended (or put first, see NEW_AT_TOP).
 *  A layout saved before LAYOUT_VERSION keeps its order but starts from SIMPLE_HIDDEN. */
export function resolveLayout(settings: unknown): DashboardLayout {
  const raw = (settings as { dashboard?: { order?: unknown; hidden?: unknown; v?: unknown } } | null)?.dashboard;
  const current = raw?.v === LAYOUT_VERSION;
  const isId = (v: unknown): v is WidgetId => typeof v === "string" && v in WIDGETS;
  const order = Array.isArray(raw?.order) ? raw.order.filter(isId) : [];
  for (const id of [...NEW_AT_TOP].reverse()) if (!order.includes(id)) order.unshift(id);
  for (const id of WIDGET_IDS) if (!order.includes(id)) order.push(id);
  const hidden = !current ? SIMPLE_HIDDEN : Array.isArray(raw?.hidden) ? raw.hidden.filter(isId) : [];
  return { order: Array.from(new Set(order)), hidden: Array.from(new Set(hidden)), v: LAYOUT_VERSION };
}
