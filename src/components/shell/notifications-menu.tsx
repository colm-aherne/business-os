"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ArrowRight, Bell, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { pendingApprovals } from "@/lib/actions/ai-actions";
import type { ActionView } from "@/lib/ai/events";
import { formatRelative } from "@/lib/format";

/**
 * Notification centre: AI proposals waiting for the owner's decision. Refreshes on navigation and when opened;
 * the decision itself happens on the card (chat or the AI actions page), never from a one-click menu item.
 */
export function NotificationsMenu() {
  // The pathname is request-time data, so the live menu streams in; the plain bell shows meanwhile.
  return (
    <Suspense
      fallback={
        <Button variant="ghost" size="icon" aria-label="Notifications" disabled>
          <Bell aria-hidden />
        </Button>
      }
    >
      <LiveNotificationsMenu />
    </Suspense>
  );
}

function LiveNotificationsMenu() {
  const pathname = usePathname();
  const [items, setItems] = useState<ActionView[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await pendingApprovals());
    } catch {
      // Signed out or offline: keep what we had.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, pathname]);

  const count = items?.length ?? 0;
  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={count ? `Notifications: ${count} waiting for approval` : "Notifications"} className="relative">
          <Bell aria-hidden />
          {count > 0 && (
            <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[0.625rem] leading-none font-semibold text-background">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          Notifications
          {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label="Loading" />}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {count === 0 ? (
          <div className="px-3 py-6 text-center">
            <p className="text-sm font-medium">You&apos;re all caught up</p>
            <p className="mt-1 text-xs text-muted-foreground">When the assistant proposes a change, it waits here for your approval.</p>
          </div>
        ) : (
          <>
            <p className="px-2 pb-1 text-xs text-muted-foreground">
              {count} {count === 1 ? "change needs" : "changes need"} your approval
            </p>
            {items!.slice(0, 6).map((a) => (
              <DropdownMenuItem key={a.id} asChild className="items-start">
                <Link href={a.conversationId ? `/assistant?c=${a.conversationId}` : "/assistant/actions"}>
                  <ShieldCheck className="mt-0.5 text-warning" aria-hidden />
                  <span className="grid min-w-0 gap-0.5">
                    <span className="truncate text-sm">{a.title}</span>
                    <span className="text-xs text-muted-foreground">Proposed {formatRelative(a.createdAt)}</span>
                  </span>
                </Link>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/assistant/actions" className="justify-between">
                Review all
                <ArrowRight aria-hidden />
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
