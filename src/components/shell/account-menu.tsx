"use client";

import Link from "next/link";
import { ChevronsUpDown, LogOut, Settings } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";
import { useShell } from "./shell-context";

function initials(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : value.slice(0, 2);
  return letters.toUpperCase();
}

export function AccountMenu({
  name,
  email,
  businessName,
  canSignOut = true,
}: {
  canSignOut?: boolean;
  name: string | null;
  email: string;
  businessName: string;
}) {
  const { collapsed } = useShell();
  const label = name || email;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex h-11 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none transition-colors",
          "hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent",
          collapsed && "justify-center px-0",
        )}
        aria-label={`Account menu for ${label}`}
      >
        <Avatar className="size-7 rounded-md">
          <AvatarFallback className="rounded-md bg-muted text-[0.7rem] font-medium">{initials(label)}</AvatarFallback>
        </Avatar>
        {!collapsed && (
          <>
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate font-medium">{businessName}</span>
              <span className="truncate text-xs text-muted-foreground">{label}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={collapsed ? "right" : "top"} align="start" className="w-60">
        <DropdownMenuLabel className="grid font-normal">
          <span className="truncate text-sm font-medium text-foreground">{label}</span>
          {name && <span className="truncate text-xs text-muted-foreground">{email}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings aria-hidden />
            Settings
          </Link>
        </DropdownMenuItem>
        {canSignOut && (
          <DropdownMenuItem onSelect={() => void signOut()}>
            <LogOut aria-hidden />
            Sign out
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
