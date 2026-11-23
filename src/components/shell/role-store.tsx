"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { NavItem } from "@/lib/navigation";

/*
 * The signed-in person's role, for the menus. The shell draws before the session is read, so the account slot reports
 * the role once it's known (<RoleReporter>). Until then every item shows; the pages and the database refuse anything a
 * member isn't allowed, so this only tidies the menus.
 */
type Role = "owner" | "admin" | "member";
let current: Role | null = null;
const listeners = new Set<() => void>();

function setRole(role: Role) {
  if (role === current) return;
  current = role;
  listeners.forEach((l) => l());
}

export function useRole(): Role | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}

export function RoleReporter({ role }: { role: Role }) {
  useEffect(() => setRole(role), [role]);
  return null;
}

/** The menu items this role may open. */
export function visibleTo(items: NavItem[], role: Role | null): NavItem[] {
  return role === "member" ? items.filter((i) => !i.adminOnly) : items;
}
