"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Menu, PanelLeftClose, PanelLeftOpen, Search, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { primaryNav, secondaryNav } from "@/lib/navigation";
import { useRole, visibleTo } from "./role-store";
import { cn } from "@/lib/utils";
import { CommandPalette } from "./command-palette";
import { NotificationsMenu } from "./notifications-menu";
import { ShellContext, type ShellState } from "./shell-context";
import { SidebarNav } from "./sidebar-nav";

const COLLAPSE_KEY = "bos.sidebar.collapsed";

/**
 * Persistent chrome (PRD 4): collapsible sidebar, global search, command palette,
 * AI entry point and notification centre. Static, so it renders instantly; the
 * account slot streams in once the session has been read on the server.
 */
export function AppShell({ account, children, canSignOut = true }: { account: React.ReactNode; children: React.ReactNode; canSignOut?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(COLLAPSE_KEY) === "1") setCollapsed(true);
    } catch {
      // Storage unavailable (private mode): keep the default.
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, prev ? "0" : "1");
      } catch {}
      return !prev;
    });
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if (e.key === "[" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggleCollapsed();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  const shell = useMemo<ShellState>(
    () => ({
      collapsed,
      toggleCollapsed,
      openPalette: () => setPaletteOpen(true),
      closeMobileNav: () => setMobileOpen(false),
    }),
    [collapsed, toggleCollapsed],
  );
  const expandedShell = useMemo<ShellState>(() => ({ ...shell, collapsed: false }), [shell]);

  return (
    <ShellContext value={shell}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <div className="flex min-h-svh">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            "sticky top-0 hidden h-svh shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 md:flex",
            collapsed ? "w-[3.75rem]" : "w-60",
          )}
        >
          <div className={cn("flex h-14 items-center px-3", collapsed ? "justify-center" : "justify-between")}>
            <Link href="/" className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
              <BrandMark showName={!collapsed} />
            </Link>
            {!collapsed && <CollapseButton collapsed={collapsed} onClick={toggleCollapsed} />}
          </div>
          <SidebarBody account={account} />
          {collapsed && (
            <div className="flex justify-center pb-3">
              <CollapseButton collapsed={collapsed} onClick={toggleCollapsed} />
            </div>
          )}
        </aside>

        {/* Mobile navigation */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0" showCloseButton={false}>
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SheetDescription className="sr-only">Move between Business OS applications</SheetDescription>
            <ShellContext value={expandedShell}>
              <div className="flex h-14 items-center px-4">
                <BrandMark />
              </div>
              <SidebarBody account={account} />
            </ShellContext>
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background px-3 md:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              aria-label="Open navigation"
              onClick={() => setMobileOpen(true)}
            >
              <Menu aria-hidden />
            </Button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className={cn(
                "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-card px-3 text-sm text-muted-foreground outline-none transition-colors",
                "hover:border-foreground/20 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:max-w-md",
              )}
            >
              <Search className="size-4 shrink-0" aria-hidden />
              <span className="truncate">Search or jump to…</span>
              <Kbd className="ml-auto hidden sm:inline-flex">Ctrl K</Kbd>
            </button>

            <div className="ml-auto flex items-center gap-1">
              <Button asChild variant="outline" size="sm" className="gap-1.5 border-ai/30 text-ai hover:bg-ai-muted hover:text-ai">
                <Link href="/assistant">
                  <Sparkles aria-hidden />
                  <span className="hidden sm:inline">Ask AI</span>
                  <span className="sr-only sm:hidden">Ask AI</span>
                </Link>
              </Button>
              <NotificationsMenu />
            </div>
          </header>

          <main id="main" tabIndex={-1} className="flex-1 px-4 py-6 outline-none md:px-8 md:py-8">
            <div className="mx-auto w-full max-w-6xl">{children}</div>
          </main>
        </div>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} canSignOut={canSignOut} />
    </ShellContext>
  );
}

function SidebarBody({ account }: { account: React.ReactNode }) {
  const role = useRole();
  return (
    <>
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <SidebarNav items={visibleTo(primaryNav, role)} label="Applications" />
      </div>
      <div className="grid gap-2 border-t border-sidebar-border px-2 py-2">
        <SidebarNav items={secondaryNav} label="Workspace" />
        {account}
      </div>
    </>
  );
}

function CollapseButton({ collapsed, onClick }: { collapsed: boolean; onClick: () => void }) {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" onClick={onClick} aria-label={label} className="text-muted-foreground">
          <Icon aria-hidden />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">
        {label} <span className="text-muted-foreground">Ctrl [</span>
      </TooltipContent>
    </Tooltip>
  );
}
