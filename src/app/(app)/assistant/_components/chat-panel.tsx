"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, BookOpen, CheckCircle2, CircleAlert, FolderKanban, Loader2, Sparkles, Square, User, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ActionGroup } from "@/components/ai/action-card";
import { TOOL_LABEL, type ActionView, type AssistantMeta, type ChatEvent, type SourceRef, type ToolActivity } from "@/lib/ai/events";
import { RichText } from "./rich-text";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta?: AssistantMeta;
  actions?: ActionView[];
  pending?: boolean;
};

/** Shorter list for the chat bubble, across the whole manager. */
const BUBBLE_SUGGESTIONS = [
  "What needs me today?",
  "Who replied to cold emails this week?",
  "How did our Instagram and TikTok posts do this week?",
  "What's our MRR and how many website visitors this month?",
];

const SUGGESTIONS = [
  "What needs my attention today?",
  "Which leads haven't had a follow-up in two weeks?",
  "Summarise my active projects and their deadlines.",
  "What does our Knowledge Base say about refunds?",
  "Add a task to call Brennan Dental tomorrow.",
  "Draft a follow-up email to my newest lead.",
];

export function ChatPanel({
  conversationId,
  initial,
  available,
  providerLabel,
  endpoint = "/api/assistant/chat",
  compact = false,
  page,
  onConversation,
}: {
  endpoint?: string;
  /** The floating chat bubble: fits its box, scrolls inside it and stays on the current page. */
  compact?: boolean;
  /** The page it was opened on, sent as context. */
  page?: string;
  /** Called with a new conversation's id (bubble only; the full page navigates instead). */
  onConversation?: (id: string) => void;
  conversationId: string | null;
  initial: ChatMessage[];
  available: boolean;
  providerLabel: string;
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const convRef = useRef<string | null>(conversationId);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: compact ? "smooth" : "auto" });
  }, [messages, compact]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    const assistantId = `pending-${Date.now()}`;
    setMessages((m) => [
      ...m,
      { id: `u-${Date.now()}`, role: "user", content: message },
      { id: assistantId, role: "assistant", content: "", meta: { tools: [] }, pending: true },
    ]);
    const update = (fn: (m: ChatMessage) => ChatMessage) => setMessages((list) => list.map((x) => (x.id === assistantId ? fn(x) : x)));

    const abort = new AbortController();
    abortRef.current = abort;
    let newConversation: string | null = null;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ conversationId: convRef.current ?? undefined, message, page }),
        signal: abort.signal,
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "The assistant couldn't be reached.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const ev = JSON.parse(line) as ChatEvent;
          if (ev.type === "meta") {
            if (!convRef.current) newConversation = ev.conversationId;
            convRef.current = ev.conversationId;
          } else if (ev.type === "text") {
            update((m) => ({ ...m, content: m.content + ev.delta }));
          } else if (ev.type === "tool_start") {
            update((m) => ({ ...m, meta: { ...m.meta, tools: [...(m.meta?.tools ?? []), { id: ev.id, name: ev.name, input: ev.input }] } }));
          } else if (ev.type === "tool_end") {
            update((m) => ({
              ...m,
              meta: { ...m.meta, tools: (m.meta?.tools ?? []).map((t) => (t.id === ev.id ? { ...t, ok: ev.ok, summary: ev.summary, ms: ev.ms } : t)) },
            }));
          } else if (ev.type === "action") {
            update((m) => ({ ...m, actions: [...(m.actions ?? []).filter((x) => x.id !== ev.action.id), ev.action] }));
          } else if (ev.type === "error") {
            update((m) => ({ ...m, meta: { ...m.meta, error: ev.message } }));
          } else if (ev.type === "done") {
            update((m) => ({ ...m, id: ev.messageId || m.id, pending: false, meta: { ...m.meta, sources: ev.sources } }));
          }
        }
      }
    } catch (e) {
      if (abort.signal.aborted) update((m) => ({ ...m, meta: { ...m.meta, stopped: true } }));
      else update((m) => ({ ...m, meta: { ...m.meta, error: e instanceof Error ? e.message : "Something went wrong." } }));
    } finally {
      update((m) => ({ ...m, pending: false }));
      setBusy(false);
      abortRef.current = null;
      if (compact) {
        if (newConversation) onConversation?.(newConversation);
      } else if (newConversation) {
        router.replace(`/assistant?c=${newConversation}`, { scroll: false });
        // The title is written just after the answer; pick it up shortly.
        setTimeout(() => router.refresh(), 5000);
      } else {
        router.refresh();
      }
    }
  }

  return (
    <div className={cn("flex flex-col", compact ? "h-full min-h-0" : "min-h-[calc(100svh-11rem)]")}>
      <div className={cn("flex-1", compact ? "min-h-0 space-y-4 overflow-y-auto overscroll-contain px-3 py-3" : "space-y-6 pb-6")}>
        {messages.length === 0 ? (
          <div className={cn("mx-auto flex max-w-xl flex-col items-center text-center", compact ? "pt-4" : "pt-10")}>
            <span className="mb-4 flex size-11 items-center justify-center rounded-xl border bg-card">
              <Sparkles className="size-5 text-ai" aria-hidden />
            </span>
            <h2 className="text-lg font-semibold">Ask about your business</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {compact
                ? "It sees everything in the manager: leads, cold email, inbox, social posts, sales and tasks. Nothing changes until you approve it."
                : "Answers come from your own records: contacts, projects, tasks, documents and activity. The assistant can propose changes, and nothing changes until you approve it."}
            </p>
            {available && (
              <div className={cn("grid w-full gap-2", compact ? "mt-4" : "mt-6 sm:grid-cols-2")}>
                {(compact ? BUBBLE_SUGGESTIONS : SUGGESTIONS).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-lg border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:border-ai/50 hover:text-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} text={m.content} /> : <AssistantMessage key={m.id} m={m} />))
        )}
        <div ref={endRef} />
      </div>

      <div className={cn("bg-background", compact ? "border-t px-2 pt-2 pb-1.5" : "sticky bottom-0 -mx-1 px-1 pt-2 pb-1")}>
        {!available ? (
          <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            No AI is available here. Run Ringly Manager on the computer where Claude Code is signed in, or add a free key (AI_SMALL_API_KEY). See
            Settings → AI.
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
            className="flex items-end gap-2 rounded-xl border bg-card p-2 focus-within:border-ring"
          >
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder="Ask about leads, tasks, projects or documents…"
              aria-label="Message the assistant"
              rows={1}
              maxLength={8000}
              className="max-h-48 min-h-9 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {busy ? (
              <Button type="button" size="icon" variant="outline" aria-label="Stop" onClick={() => abortRef.current?.abort()}>
                <Square className="fill-current" aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon" aria-label="Send" disabled={!input.trim()}>
                <ArrowUp aria-hidden />
              </Button>
            )}
          </form>
        )}
        <p className="mt-1.5 text-center text-[0.7rem] text-muted-foreground">
          {compact ? `${providerLabel} · Changes need your approval` : `${providerLabel} · Changes need your approval · Enter to send, Shift+Enter for a new line`}
        </p>
      </div>
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-sm whitespace-pre-wrap text-primary-foreground">{text}</div>
    </div>
  );
}

function AssistantMessage({ m }: { m: ChatMessage }) {
  const tools = m.meta?.tools ?? [];
  const sources = m.meta?.sources ?? [];
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card" aria-hidden>
        <Sparkles className="size-3.5 text-ai" />
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        {tools.length > 0 && (
          <ul className="space-y-1.5" aria-label="What the assistant looked up">
            {tools.map((t) => (
              <ToolCard key={t.id} t={t} />
            ))}
          </ul>
        )}
        {m.content ? (
          <RichText text={m.content} />
        ) : m.pending && !m.meta?.error ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {tools.length ? "Working…" : "Thinking…"}
          </p>
        ) : null}
        {(m.actions?.length ?? 0) > 0 && <ActionGroup actions={m.actions!} />}
        {m.meta?.error && (
          <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {m.meta.error}
          </p>
        )}
        {m.meta?.stopped && <p className="text-xs text-muted-foreground">Stopped.</p>}
        {sources.length > 0 && !m.pending && <Sources sources={sources} />}
      </div>
    </div>
  );
}

/* Tool activity is set apart from the answer (PRD 9): a bordered row per tool with its status. */
function ToolCard({ t }: { t: ToolActivity }) {
  const running = t.ok === undefined;
  return (
    <li className="flex items-center gap-2 rounded-md border border-dashed bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground">
      {running ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
      ) : t.ok ? (
        <CheckCircle2 className="size-3.5 text-success" aria-hidden />
      ) : (
        <CircleAlert className="size-3.5 text-destructive" aria-hidden />
      )}
      <Wrench className="size-3 opacity-60" aria-hidden />
      <span className="font-medium text-foreground/80">{TOOL_LABEL[t.name] ?? t.name}</span>
      {t.summary && <span>· {t.summary}</span>}
      {!running && t.ms !== undefined && <span className="ml-auto font-mono tabular-nums opacity-70">{t.ms} ms</span>}
      <span className="sr-only">{running ? "running" : t.ok ? "done" : "failed"}</span>
    </li>
  );
}

function Sources({ sources }: { sources: SourceRef[] }) {
  const docs = sources.filter((s) => s.kind === "document");
  const others = sources.filter((s) => s.kind !== "document").slice(0, 8);
  const list = [...docs, ...others];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="text-muted-foreground">Sources:</span>
      {list.map((s) => {
        const href = s.kind === "document" ? `/knowledge/${s.id}` : s.kind === "contact" ? `/crm/${s.id}` : `/projects/${s.id}`;
        const Icon = s.kind === "document" ? BookOpen : s.kind === "contact" ? User : FolderKanban;
        return (
          <Link
            key={`${s.kind}-${s.id}`}
            href={href as "/"}
            className={cn("inline-flex max-w-56 items-center gap-1 rounded-full border px-2 py-0.5 hover:border-ai/50 hover:text-ai")}
          >
            <Icon className="size-3 shrink-0" aria-hidden />
            <span className="truncate">{s.title}</span>
          </Link>
        );
      })}
    </div>
  );
}
