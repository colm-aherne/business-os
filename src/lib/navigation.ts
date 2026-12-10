import {
  BarChart3,
  BookOpen,
  ClipboardCheck,
  FolderKanban,
  Inbox,
  LayoutGrid,
  LayoutDashboard,
  Megaphone,
  ScanSearch,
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

type Route = "/" | "/growth" | "/assistant" | "/crm" | "/inbox" | "/outreach" | "/research" | "/social" | "/projects" | "/knowledge" | "/analytics" | "/applications" | "/settings" | "/team";

/** The main things Ringly runs on, in the order they're used. */
export const primaryNav: NavItem[] = [
  {
    href: "/",
    label: "Today",
    description: "Who needs you today, follow-ups due and the key numbers.",
    icon: LayoutDashboard,
    keywords: ["overview", "dashboard", "home", "briefing", "metrics"],
  },
  {
    href: "/inbox",
    label: "Inbox",
    description: "One inbox for everything sent to Ringly: emails to every ringly.ie address (colm.aherne@, joey.sharkey@, info@) and the ringly.ie contact form.",
    icon: Inbox,
    keywords: ["ringly.ie", "email", "zoho", "mailbox", "info@", "website", "enquiries", "contact form", "resend", "inbound", "leads", "inbox leads", "website leads"],
    adminOnly: true,
  },
  {
    href: "/crm",
    label: "Leads",
    description: "Clinics, dentists and trades you're talking to: contacts, pipeline and customers.",
    icon: Users,
    keywords: ["crm", "contacts", "leads", "customers", "pipeline"],
  },
  {
    href: "/team",
    label: "Team tasks",
    description: "Who's doing what: Find work turns everything waiting into tasks and the AI gives each one to the right person.",
    icon: ClipboardCheck,
    keywords: ["team", "employees", "staff", "tasks", "assign", "work", "to do", "joey", "kieran", "Donnacha", "delegate"],
    adminOnly: true,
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
    href: "/research",
    label: "Research",
    description: "Paste a business's website: Business OS reads it and writes a personalised cold email from what it finds.",
    icon: ScanSearch,
    keywords: ["research", "personalise", "personalized", "email", "script", "prospect", "website", "lookup", "cold", "write"],
    adminOnly: true,
  },
  {
    href: "/social",
    label: "Social",
    description: "Track every Instagram, Facebook and TikTok post: what went out, what failed, posting streaks and content mix, plus the autopilot queue.",
    icon: Megaphone,
    keywords: ["social", "socials", "facebook", "instagram", "tiktok", "posts", "reels", "autopilot", "tracker", "content", "marketing"],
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
