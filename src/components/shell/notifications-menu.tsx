"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ArrowRight, AtSign, Bell, Globe, Loader2, ShieldCheck } from "lucide-react";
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
import { inboxLeadAlerts, type InboxLeadAlert } from "@/lib/actions/inbox-leads";
import { websiteLeadAlerts, type WebsiteLeadAlert } from "@/lib/actions/website-leads";
import type { ActionView } from "@/lib/ai/events";
import { formatRelative } from "@/lib/format";

/**
 * Notification centre: AI proposals waiting for the owner's decision, and ringly.ie website enquiries and people who
 * emailed the ringly.ie Zoho mailboxes, not yet in the CRM or marked "Not a lead" (owner and admins). Refreshes on navigation and when opened; decisions happen on the
 * linked pages, never from a one-click menu item.
 */
/** Dispatch this on window after something that changes what the bell shows (a lead added or dismissed). */
export const NOTIFICATIONS_CHANGED = "bos:notifications-changed";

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
  const [approvals, setApprovals] = useState<ActionView[] | null>(null);
  const [leads, setLeads] = useState<WebsiteLeadAlert[] | null>(null);
  const [inbox, setInbox] = useState<InboxLeadAlert[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    // Each half keeps what it had if it fails (signed out, offline, Resend down), so one can't blank the other.
    // A call cut off by the page's own loading right after a navigation is tried once more.
    const once = <T,>(fn: () => Promise<T>, set: (v: T) => void) =>
      fn()
        .catch(() => new Promise<T>((resolve, reject) => setTimeout(() => fn().then(resolve, reject), 1500)))
        .then(set, () => undefined);
    await Promise.all([once(pendingApprovals, setApprovals), once(websiteLeadAlerts, setLeads), once(inboxLeadAlerts, setInbox)]);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, pathname]);

  useEffect(() => {
    const onChange = () => void load();
    window.addEventListener(NOTIFICATIONS_CHANGED, onChange);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, onChange);
  }, [load]);

  const approvalCount = approvals?.length ?? 0;
  const leadCount = leads?.length ?? 0;
  const inboxCount = inbox?.length ?? 0;
  const count = approvalCount + leadCount + inboxCount;
  const label = [
    leadCount && `${leadCount} new website ${leadCount === 1 ? "enquiry" : "enquiries"}`,
    inboxCount && `${inboxCount} new inbox ${inboxCount === 1 ? "lead" : "leads"}`,
    approvalCount && `${approvalCount} waiting for approval`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={count ? `Notifications: ${label}` : "Notifications"} className="relative">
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
            <p className="mt-1 text-xs text-muted-foreground">
              New website enquiries, emails to your ringly.ie inboxes and changes the assistant proposes wait here for you.
            </p>
          </div>
        ) : (
          <>
            {leadCount > 0 && (
              <>
                <p className="px-2 pb-1 text-xs text-muted-foreground">
                  {leadCount} website {leadCount === 1 ? "enquiry" : "enquiries"} waiting
                </p>
                {leads!.slice(0, 5).map((l) => (
                  <DropdownMenuItem key={l.id} asChild className="items-start">
                    <Link href="/website-leads">
                      <Globe className="mt-0.5 text-ai" aria-hidden />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-sm">{l.title}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {[l.detail, formatRelative(l.receivedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem asChild>
                  <Link href="/website-leads" className="justify-between">
                    Open website leads
                    <ArrowRight aria-hidden />
                  </Link>
                </DropdownMenuItem>
              </>
            )}
            {inboxCount > 0 && (
              <>
                {leadCount > 0 && <DropdownMenuSeparator />}
                <p className="px-2 pb-1 text-xs text-muted-foreground">
                  {inboxCount} {inboxCount === 1 ? "person" : "people"} emailed your ringly.ie inboxes
                </p>
                {inbox!.slice(0, 5).map((l) => (
                  <DropdownMenuItem key={l.key} asChild className="items-start">
                    <Link href="/inbox-leads">
                      <AtSign className="mt-0.5 text-ai" aria-hidden />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-sm">{l.title}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {[l.detail, formatRelative(l.receivedAt)].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem asChild>
                  <Link href="/inbox-leads" className="justify-between">
                    Open inbox leads
                    <ArrowRight aria-hidden />
                  </Link>
                </DropdownMenuItem>
              </>
            )}
            {leadCount + inboxCount > 0 && approvalCount > 0 && <DropdownMenuSeparator />}
            {approvalCount > 0 && (
              <>
                <p className="px-2 pb-1 text-xs text-muted-foreground">
                  {approvalCount} {approvalCount === 1 ? "change needs" : "changes need"} your approval
                </p>
                {approvals!.slice(0, 6).map((a) => (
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
                <DropdownMenuItem asChild>
                  <Link href="/assistant/actions" className="justify-between">
                    Review all
                    <ArrowRight aria-hidden />
                  </Link>
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
