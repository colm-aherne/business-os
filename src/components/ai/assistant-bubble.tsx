"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Maximize2, MessageCircle, Plus, Sparkles, X } from "lucide-react";
import { ChatPanel } from "@/app/(app)/assistant/_components/chat-panel";
import { Button } from "@/components/ui/button";
import { useShell } from "@/components/shell/shell-context";
import { allNav, isActive } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Anything can open the bubble: window.dispatchEvent(new Event(OPEN_ASSISTANT)). The header's Ask AI button does. */
export const OPEN_ASSISTANT = "ringly:open-assistant";

/**
 * The assistant as a chat bubble in the bottom-left corner of every page. It's the same assistant as the Ask AI page
 * (same tools, same approvals, conversations saved there too), told which page it was opened on. The chat stays
 * mounted while the panel is closed, so closing and reopening keeps the conversation.
 */
export function AssistantBubble({ available, providerLabel }: { available: boolean; providerLabel: string }) {
  const pathname = usePathname();
  const { collapsed } = useShell();
  const [open, setOpen] = useState(false);
  const [convId, setConvId] = useState<string | null>(null);
  const [chatKey, setChatKey] = useState(0);
  const [unread, setUnread] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const page = allNav.find((n) => isActive(pathname, n.href))?.label ?? "Ringly Manager";
  const onAssistantPage = pathname === "/assistant" || pathname.startsWith("/assistant/");

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(OPEN_ASSISTANT, show);
    return () => window.removeEventListener(OPEN_ASSISTANT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUnread(false);
    const t = setTimeout(() => panelRef.current?.querySelector("textarea")?.focus(), 60);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (onAssistantPage) return null;

  // Bottom left of the page, just clear of the desktop sidebar.
  const left = collapsed ? "md:left-[4.75rem]" : "md:left-[16rem]";

  return (
    <>
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Ringly AI chat"
        aria-hidden={!open}
        inert={!open}
        className={cn(
          "fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-4 z-40 flex h-[min(38rem,calc(100svh-7rem))] w-[min(26rem,calc(100vw-2rem))] origin-bottom-left flex-col overflow-hidden rounded-2xl border bg-background shadow-2xl transition-[opacity,transform] duration-200 motion-reduce:transition-none",
          left,
          open ? "scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0",
        )}
      >
        <header className="flex items-center gap-2 border-b bg-card px-3 py-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-ai-muted" aria-hidden>
            <Sparkles className="size-3.5 text-ai" />
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-sm font-semibold">Ringly AI</p>
            <p className="truncate text-[0.7rem] text-muted-foreground">On {page} · sees the whole manager</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="New chat"
            title="New chat"
            onClick={() => {
              setConvId(null);
              setChatKey((k) => k + 1);
            }}
          >
            <Plus aria-hidden />
          </Button>
          <Button asChild variant="ghost" size="icon-sm" aria-label="Open in full page" title="Open in full page">
            <Link href={convId ? `/assistant?c=${convId}` : "/assistant"} onClick={() => setOpen(false)}>
              <Maximize2 aria-hidden />
            </Link>
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close chat" title="Close (Esc)" onClick={() => setOpen(false)}>
            <X aria-hidden />
          </Button>
        </header>
        <div className="min-h-0 flex-1">
          <ChatPanel
            key={chatKey}
            compact
            page={page}
            conversationId={null}
            initial={[]}
            available={available}
            providerLabel={providerLabel}
            onConversation={(id) => {
              setConvId(id);
              if (!open) setUnread(true);
            }}
          />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={open ? "Close Ringly AI" : "Ask Ringly AI"}
        className={cn(
          "fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 z-40 flex size-13 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-4 ring-background transition-transform hover:scale-105 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none",
          left,
        )}
      >
        {open ? <X className="size-5" aria-hidden /> : <MessageCircle className="size-5" aria-hidden />}
        {unread && !open && <span className="absolute top-0.5 right-0.5 size-3 rounded-full bg-ai ring-2 ring-background" aria-label="New answer" />}
      </button>
    </>
  );
}
