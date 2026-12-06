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

/** Information architecture from PRD section 4. */
export const primaryNav: NavItem[] = [
  {
    href: "/",
    label: "Overview",
    description: "Business status, key metrics, priorities and recent activity.",
    icon: LayoutDashboard,
    keywords: ["dashboard", "home", "briefing", "metrics"],
  },
  {
    href: "/growth",
    label: "Growth",
    description: "Website visitors, social followers and content experiments, cold email, leads by channel and sales (MRR, revenue).",
    icon: TrendingUp,
    keywords: ["visitors", "website", "traffic", "social", "followers", "instagram", "tiktok", "sales", "revenue", "mrr", "funnel", "content", "experiments", "marketing"],
    adminOnly: true,
  },
  {
    href: "/assistant",
    label: "AI Command Centre",
    description: "Central assistant, conversations, tool activity and approvals.",
    icon: Sparkles,
    keywords: ["ai", "chat", "assistant", "approvals", "ask"],
  },
  {
    href: "/crm",
    label: "CRM",
    description: "Leads, customers, contact profiles and interactions.",
    icon: Users,
    keywords: ["contacts", "leads", "customers", "pipeline"],
  },
  {
    href: "/website-leads",
    label: "Website leads",
    description: "Enquiries from the ringly.ie contact form (via Resend); add them to the CRM in one click.",
    icon: Globe,
    keywords: ["ringly.ie", "website", "enquiries", "contact form", "resend", "inbound", "leads"],
    adminOnly: true,
  },
  {
    href: "/inbox-leads",
    label: "Inbox leads",
    description: "People who emailed the ringly.ie mailboxes on Zoho (colm.aherne@, joey.sharkey@, info@); add them to the CRM in one click.",
    icon: Inbox,
    keywords: ["zoho", "email", "inbox", "mailbox", "ringly.ie", "info@", "inbound", "leads"],
    adminOnly: true,
  },
  {
    href: "/outreach",
    label: "Outreach",
    description: "Ringly cold email: replies, leads, send queue, scripts, stats and settings across the sending accounts.",
    icon: Send,
    keywords: ["ringly", "email", "replies", "leads", "queue", "scripts", "cold"],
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
    label: "Applications",
    description: "Connected services and future modular tools.",
    icon: LayoutGrid,
    keywords: ["integrations", "gmail", "calendar", "n8n", "apps"],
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

export const allNav = [...primaryNav, ...secondaryNav];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

export function navItem(href: Route): NavItem {
  const item = allNav.find((n) => n.href === href);
  if (!item) throw new Error(`No nav item for ${href}`);
  return item;
}
