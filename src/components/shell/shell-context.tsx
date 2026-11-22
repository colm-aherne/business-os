"use client";

import { createContext, use } from "react";

export type ShellState = {
  collapsed: boolean;
  toggleCollapsed: () => void;
  openPalette: () => void;
  closeMobileNav: () => void;
};

export const ShellContext = createContext<ShellState | null>(null);

export function useShell(): ShellState {
  const ctx = use(ShellContext);
  if (!ctx) throw new Error("useShell must be used inside <AppShell>");
  return ctx;
}
