"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isActive, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { useShell } from "./shell-context";

/**
 * The active-page highlight needs the URL, which isn't known while a dynamic
 * route prerenders. The nav renders immediately without it, then the
 * highlighted version streams in.
 */
export function SidebarNav({ items, label }: { items: NavItem[]; label: string }) {
  return (
    <Suspense fallback={<NavList items={items} label={label} pathname={null} />}>
      <ActiveNavList items={items} label={label} />
    </Suspense>
  );
}

function ActiveNavList({ items, label }: { items: NavItem[]; label: string }) {
  return <NavList items={items} label={label} pathname={usePathname()} />;
}

function NavList({ items, label, pathname }: { items: NavItem[]; label: string; pathname: string | null }) {
  const { collapsed, closeMobileNav } = useShell();

  return (
    <nav aria-label={label}>
      <ul className="grid gap-0.5">
        {items.map((item) => {
          const active = pathname !== null && isActive(pathname, item.href);
          const Icon = item.icon;
          const link = (
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={closeMobileNav}
              className={cn(
                "group flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-sidebar-foreground/80 outline-none transition-colors",
                "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
                collapsed && "justify-center px-0",
              )}
            >
              <Icon
                className={cn(
                  "size-4 shrink-0 text-muted-foreground group-hover:text-foreground",
                  active && "text-foreground",
                  item.href === "/assistant" && "text-ai group-hover:text-ai",
                )}
                aria-hidden
              />
              {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
            </Link>
          );
          return (
            <li key={item.href}>
              {collapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>{link}</TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              ) : (
                link
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
