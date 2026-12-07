"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown, CircleAlert, ExternalLink, Link2, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { nextStep, short } from "@/lib/ringly/view";
import { AccountsTab } from "./accounts-tab";
import { AutomationsTab } from "./automations-tab";
import { ChatDrawer } from "./chat-drawer";
import { ColdTab } from "./cold-tab";
import { LeadsTab, QueueTab } from "./leads-queue-tabs";
import { RepliesTab } from "./replies-tab";
import { ScriptsTab, StatsTab } from "./scripts-stats-tabs";
import { SettingsTab } from "./settings-tab";
import { OutreachProvider, useOutreach } from "./store";
import { TodayTab } from "./today-tab";
import { SyncDot } from "./ui";

/** The daily tabs, always on show. */
const MAIN_TABS = [
  ["today", "Today"],
  ["zoho", "Zoho sending"],
  ["replies", "Replies"],
  ["leads", "Leads"],
  ["queue", "Send queue"],
  ["stats", "Stats"],
] as const;
/** Set-and-forget tabs, under the Setup menu so the tab row fits. */
const SETUP_TABS = [
  ["scripts", "Scripts", "Edit the email templates"],
  ["settings", "Settings", "Send times, follow-ups, daily limit"],
  ["automations", "Automations", "Lead finder, sender, auto-reply on/off"],
  ["accounts", "Accounts", "Connect the Gmail accounts and Zoho senders"],
] as const;
const TABS = [...MAIN_TABS, ...SETUP_TABS.map(([id, label]) => [id, label] as const)];
type TabId = (typeof TABS)[number][0];

export function OutreachApp({ apiBase = "/api/outreach" }: { apiBase?: string }) {
  return (
    <OutreachProvider apiBase={apiBase}>
      <OutreachShell />
      <ChatDrawer />
    </OutreachProvider>
  );
}

function OutreachShell() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const s = useOutreach();
  const tab = (TABS.find(([id]) => id === params.get("tab"))?.[0] ?? "today") as TabId;
  const [group, setGroup] = useState("all");

  // A message from the Google connect flow (?msg=) shows once.
  const msg = params.get("msg");
  useEffect(() => {
    if (!msg) return;
    if (/connected\.$/.test(msg)) toast.success(msg);
    else toast.error(msg);
    const next = new URLSearchParams(params.toString());
    next.delete("msg");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    void s.loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msg]);

  // ?chat=<chat id> (from the Inbox) opens that conversation once the data has loaded.
  const chat = params.get("chat");
  const hasData = !!s.data;
  useEffect(() => {
    if (!chat || !hasData) return;
    s.openChat(chat);
    const next = new URLSearchParams(params.toString());
    next.delete("chat");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat, hasData]);

  const go = (t: string, g?: string) => {
    if (g) setGroup(g);
    const next = new URLSearchParams(params.toString());
    if (t === "today") next.delete("tab");
    else next.set("tab", t);
    router.replace(next.toString() ? `${pathname}?${next.toString()}` : pathname, { scroll: false });
  };

  const counts = useMemo(() => {
    if (!s.data) return {} as Record<string, number | string>;
    const act = s.data.outreach.filter((o) => {
      const n = nextStep(s.view, o);
      return n && ["over", "today", "you"].includes(n.kind);
    }).length;
    return { replies: act, leads: s.data.leads.length, queue: s.queue ? s.queue.length : "" };
  }, [s.data, s.view, s.queue]);

  const setupTab = SETUP_TABS.find(([id]) => id === tab);
  const connected = s.status?.accounts.filter((a) => a.connected) ?? [];
  const noneConnected = s.status !== null && connected.length === 0;

  return (
    <div className="grid gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Cold email</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Ringly&apos;s cold email across every sending account: who replied, who&apos;s next and how it&apos;s going.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:flex-nowrap">
          <NativeSelect aria-label="Which sending account to show" value={s.account} onChange={(e) => s.setAccount(e.target.value)} className="min-w-48">
            <option value="all">All accounts{s.all ? ` (${s.all.outreach.length})` : ""}</option>
            {(s.status?.accounts ?? []).map((a) => (
              <option key={a.email} value={a.email} disabled={!a.connected}>
                {short(a.email)}
                {a.connected ? (s.all ? ` (${s.all.outreach.filter((o) => o.account === a.email).length})` : "") : " (not connected)"}
              </option>
            ))}
          </NativeSelect>
          <span className="inline-flex items-center gap-2 px-1 text-xs text-muted-foreground" role="status">
            <SyncDot state={s.sync.state} />
            {s.sync.text}
          </span>
          <Button variant="outline" size="sm" onClick={() => void s.load()} disabled={s.loading}>
            <RefreshCw className={cn(s.loading && "animate-spin")} aria-hidden />
            Refresh
          </Button>
        </div>
      </header>

      <nav aria-label="Outreach sections" className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0 [&::-webkit-scrollbar]:hidden">
        <div role="tablist" className="flex min-w-max gap-1 border-b">
          {MAIN_TABS.map(([id, label]) => {
            const n = counts[id as keyof typeof counts];
            const active = tab === id;
            return (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => go(id)}
                className={cn(
                  "-mb-px inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                  active && "border-foreground font-medium text-foreground",
                )}
              >
                {label}
                {n !== undefined && n !== "" && n !== 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 font-mono text-[0.7rem]",
                      id === "replies" ? "bg-warning/20 text-warning" : "bg-muted text-muted-foreground",
                    )}
                  >
                    {n}
                  </span>
                )}
              </button>
            );
          })}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "-mb-px ml-auto inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground",
                  setupTab && "border-foreground font-medium text-foreground",
                )}
              >
                <Settings2 className="size-4" aria-hidden />
                {setupTab ? setupTab[1] : "Setup"}
                {noneConnected && <span className="size-1.5 rounded-full bg-warning" aria-label="needs setup" />}
                <ChevronDown className="size-3.5" aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              {SETUP_TABS.map(([id, label, hint]) => (
                <DropdownMenuItem key={id} onSelect={() => go(id)} className="flex-col items-start gap-0">
                  <span className={cn("flex items-center gap-2", tab === id && "font-medium")}>
                    {label}
                    {id === "accounts" && noneConnected && <span className="size-1.5 rounded-full bg-warning" aria-label="needs setup" />}
                  </span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </DropdownMenuItem>
              ))}
              {s.data?.sheetUrl && s.data.sheetUrl !== "#" && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <a href={s.data.sheetUrl} target="_blank" rel="noopener noreferrer">
                      Open the data sheet
                      <ExternalLink className="ml-auto" aria-hidden />
                    </a>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>

      {s.banner && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {s.banner}
        </p>
      )}

      {tab === "accounts" ? (
        <AccountsTab />
      ) : noneConnected ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed px-6 py-14 text-center">
          <Link2 className="mb-3 size-6 text-muted-foreground" aria-hidden />
          <p className="font-medium">Connect a sending account to start</p>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            Outreach reads each Ringly account&apos;s Gmail and sheets. Connect at least one in Accounts.
          </p>
          <Button className="mt-5" onClick={() => go("accounts")}>
            Go to Accounts
          </Button>
        </div>
      ) : tab === "automations" ? (
        <AutomationsTab />
      ) : tab === "zoho" ? (
        <ColdTab />
      ) : !s.data ? (
        <div className="grid gap-3" aria-busy="true">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-muted/60" />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-xl bg-muted/60" />
        </div>
      ) : tab === "today" ? (
        <TodayTab go={go} />
      ) : tab === "replies" ? (
        <RepliesTab group={group} setGroup={setGroup} />
      ) : tab === "leads" ? (
        <LeadsTab />
      ) : tab === "queue" ? (
        <QueueTab />
      ) : tab === "scripts" ? (
        <ScriptsTab />
      ) : tab === "stats" ? (
        <StatsTab />
      ) : (
        <SettingsTab />
      )}
    </div>
  );
}
