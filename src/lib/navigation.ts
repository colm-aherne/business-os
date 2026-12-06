import {
  BarChart3,
  BookOpen,
  FolderKanban,
  Globe,
  Inbox,
  LayoutGrid,
  LayoutDashboard,
  Megaphone,
  Send,
  Settings,
  Sparkles,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  href: Route;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Keywords the command palette matches on. */
  keywords: string[];
  /** Owner and admins only (hidden from members; the page and the database refuse them too). */
  adminOnly?: boolean;
};

type Route = "/" | "/growth" | "/assistant" | "/crm" | "/website-leads" | "/inbox-leads" | "/outreach" | "/socials" | "/projects" | "/knowledge" | "/analytics" | "/applications" | "/settings";

/** The five things Ringly runs on, in the order they're used. */
export const primaryNav: NavItem[] = [
  {
    href: "/",
    label: "Today",
    description: "Who needs you today, follow-ups due and the key numbers.",
    icon: LayoutDashboard,
    keywords: ["overview", "dashboard", "home", "briefing", "metrics"],
  },
  {
    href: "/crm",
    label: "Leads",
    description: "Clinics, dentists and trades you're talking to: contacts, pipeline and customers.",
    icon: Users,
    keywords: ["crm", "contacts", "leads", "customers", "pipeline"],
  },
  {
    href: "/outreach",
    label: "Cold email",
    description: "Ringly cold email: replies, leads, send queue, scripts, stats and settings across the sending accounts.",
    icon: Send,
    keywords: ["outreach", "ringly", "email", "replies", "leads", "queue", "scripts", "cold"],
    adminOnly: true,
  },
  {
    href: "/growth",
    label: "Growth",
    description: "Sales and MRR, website visitors, social followers, content experiments and the cold-email funnel.",
    icon: TrendingUp,
    keywords: ["visitors", "website", "traffic", "social", "followers", "instagram", "tiktok", "sales", "revenue", "mrr", "funnel", "content", "experiments", "marketing"],
    adminOnly: true,
  },
  {
    href: "/assistant",
    label: "Ask AI",
    description: "Ask about leads, replies and sales; approve what the AI wants to do.",
    icon: Sparkles,
    keywords: ["ai", "chat", "assistant", "approvals", "ask", "command centre"],
  },
];

/** Everything else: still one click away, under "More" in the sidebar. */
export const moreNav: NavItem[] = [
  {
    href: "/website-leads",
    label: "Website leads",
    description: "Enquiries from the ringly.ie contact form (via Resend); add them to Leads in one click.",
    icon: Globe,
    keywords: ["ringly.ie", "website", "enquiries", "contact form", "resend", "inbound", "leads"],
    adminOnly: true,
  },
  {
    href: "/inbox-leads",
    label: "Inbox leads",
    description: "People who emailed the ringly.ie mailboxes on Zoho (colm.aherne@, joey.sharkey@, info@); add them to Leads in one click.",
    icon: Inbox,
    keywords: ["zoho", "email", "inbox", "mailbox", "ringly.ie", "info@", "inbound", "leads"],
    adminOnly: true,
  },
  {
    href: "/socials",
    label: "Socials",
    description: "Ringly's social autopilot: planned and posted Facebook, Instagram and TikTok posts, skip a post, on/off.",
    icon: Megaphone,
    keywords: ["social", "facebook", "instagram", "tiktok", "posts", "autopilot", "marketing"],
    adminOnly: true,
  },
  {
    href: "/projects",
    label: "Projects",
    description: "Projects, tasks, deadlines and progress.",
    icon: FolderKanban,
    keywords: ["tasks", "kanban", "deadlines", "calendar"],
  },
  {
    href: "/knowledge",
    label: "Knowledge Base",
    description: "Documents, notes, procedures and persistent business context.",
    icon: BookOpen,
    keywords: ["documents", "files", "notes", "sop", "search"],
  },
  {
    href: "/analytics",
    label: "Analytics",
    description: "Task completion, AI use, approval rates and integration health.",
    icon: BarChart3,
    keywords: ["metrics", "stats", "reports", "usage", "rates"],
    adminOnly: true,
  },
  {
    href: "/applications",
    label: "Connections",
    description: "Connected services: Gmail, Zoho, AI and the rest.",
    icon: LayoutGrid,
    keywords: ["applications", "integrations", "gmail", "calendar", "n8n", "apps"],
    adminOnly: true,
  },
];

export const secondaryNav: NavItem[] = [
  {
    href: "/settings",
    label: "Settings",
    description: "Business configuration, AI permissions, integrations and account settings.",
    icon: Settings,
    keywords: ["account", "permissions", "configuration", "profile"],
  },
];

export const allNav = [...primaryNav, ...moreNav, ...secondaryNav];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function navItem(href: Route): NavItem {
  const item = allNav.find((n) => n.href === href);
  if (!item) throw new Error(`No nav item for ${href}`);
  return item;
}
