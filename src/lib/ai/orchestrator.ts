import "server-only";
import { z } from "zod";
import { getGmailConnection, gmailUsable } from "@/lib/integrations/gmail-account";
import { AiUnavailableError, aiConfig, chatProvider, smallKeyConfigured, claudeCodeAllowed } from "./config";
import { claudeCodeComplete, claudeCodeTurn } from "./claude-code";
import { randomUUID } from "node:crypto";
import { propose } from "./actions";
import type { ActionView, ChatEvent, SourceRef } from "./events";
import { chatCompletion, type OaiMessage, type OaiTool } from "./openai-compatible";
import { TOOLS, runTool, type ToolContext } from "./tools";
import { WRITE_TOOLS } from "./write-tools";

/*
 * The central orchestrator (PRD 5.2): picks the provider, gives it the conversation, the read tools and the business
 * context, runs the tools it asks for (validated, permission-checked, RLS-scoped, logged into the turn) and streams the
 * answer. It has no database access of its own beyond those tools.
 */

export type HistoryItem = { role: "user" | "assistant"; content: string };

/** A tool as the model sees it. Read tools run; write tools only create proposals (lib/ai/actions.ts). */
export type Callable = {
  name: string;
  description: string;
  shape: z.ZodRawShape;
  call: (args: unknown) => Promise<{ ok: boolean; summary: string; ms: number; data: unknown; action?: ActionView }>;
};

function callables(
  ctx: ToolContext,
  conversationId: string | null,
  onSources: (s: SourceRef[]) => void,
  onAction: (a: ActionView) => void,
  connected: { gmail: boolean; admin?: boolean },
): Callable[] {
  const turnKey = randomUUID();
  const offered = (t: { requires?: "gmail" | "admin" }) => !t.requires || !!connected[t.requires];
  const reads: Callable[] = TOOLS.filter(offered).map((t) => ({
    name: t.name,
    description: t.description,
    shape: t.shape,
    async call(args) {
      const out = await runTool(ctx, t.name, args);
      if (out.sources?.length) onSources(out.sources);
      return out;
    },
  }));
  const writes: Callable[] = WRITE_TOOLS.filter(offered).map((t) => ({
    name: t.name,
    description: t.description,
    shape: t.shape,
    async call(args) {
      const t0 = Date.now();
      const r = await propose(ctx, { tool: t.name, rawArgs: args, conversationId, turnKey });
      if (r.view) onAction(r.view);
      return {
        ok: !!r.view,
        summary: r.view ? (r.view.permission === "prepare" ? "Draft ready" : "Waiting for approval") : String((r.forModel as { error?: string }).error ?? "Not proposed"),
        ms: Date.now() - t0,
        data: r.forModel,
        action: r.view,
      };
    },
  }));
  return [...reads, ...writes];
}

type TurnEvent = ChatEvent | { type: "usage"; input: number; output: number; model: string };

const HISTORY_MESSAGES = 12;
const HISTORY_CHARS = 4000;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Claude Code takes one prompt, so earlier turns are written out as a transcript ahead of the new message. */
function transcript(history: HistoryItem[], message: string) {
  const recent = history.slice(-HISTORY_MESSAGES);
  if (!recent.length) return message;
  const lines = recent.map((h) => `${h.role === "user" ? "Owner" : "Assistant"}: ${clip(h.content, HISTORY_CHARS)}`);
  return `Earlier in this conversation:\n\n${lines.join("\n\n")}\n\n---\nThe owner now says:\n${message}`;
}

/** The first sentence, at most `max` characters. */
const firstSentence = (text: string, max: number) => {
  const one = text.replace(/\s+/g, " ").trim().match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text.trim();
  return one.length > max ? `${one.slice(0, max - 1).replace(/\s+\S*$/, "")}…` : one;
};

/* Keys the model doesn't need: every tool input is checked again on the server (the tool's zod shape) before it's
 * used, so the long uuid patterns and length limits only cost tokens here. */
const DROP = new Set(["pattern", "minLength", "maxLength", "additionalProperties"]);

/** Shortens descriptions and drops checks the server repeats, so free keys' tokens-per-minute go further. */
function compactSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(compactSchema);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(
    Object.entries(node as Record<string, unknown>)
      .filter(([k]) => !DROP.has(k))
      .map(([k, v]) => [k, k === "description" && typeof v === "string" ? firstSentence(v, 90) : compactSchema(v)]),
  );
}

/* The free providers count every call's tool list against a small per-minute token allowance, so they get each
 * tool's first sentence instead of its whole description (Claude Code keeps the full text). */
export const toOai = (tools: Pick<Callable, "name" | "description" | "shape">[]): OaiTool[] =>
  tools.map((t) => {
    const schema = z.toJSONSchema(z.object(t.shape), { target: "draft-7", io: "input" }) as Record<string, unknown>;
    delete schema.$schema;
    return { type: "function", function: { name: t.name, description: firstSentence(t.description, 220), parameters: compactSchema(schema) as Record<string, unknown> } };
  });

async function* openAiTurn(tools: Callable[], system: string, history: HistoryItem[], message: string, signal: AbortSignal): AsyncGenerator<TurnEvent> {
  const oaiTools = toOai(tools);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const messages: OaiMessage[] = [
    { role: "system", content: system },
    ...history.slice(-HISTORY_MESSAGES).map((h) => ({ role: h.role, content: clip(h.content, HISTORY_CHARS) }) as OaiMessage),
    { role: "user", content: message },
  ];
  let n = 0;
  let input = 0;
  let output = 0;
  for (let step = 0; step < 6; step++) {
    if (signal.aborted) return;
    let r;
    try {
      r = await chatCompletion(messages, { tools: oaiTools, maxTokens: 900, signal });
    } catch (e) {
      if (signal.aborted) return;
      yield { type: "error", message: e instanceof Error ? e.message : "The AI provider failed." };
      return;
    }
    input += r.usage?.prompt_tokens ?? 0;
    output += r.usage?.completion_tokens ?? 0;
    const calls = r.message.tool_calls ?? [];
    if (!calls.length) {
      if (r.message.content) yield { type: "text", delta: r.message.content };
      yield { type: "usage", input, output, model: r.model };
      return;
    }
    messages.push({ role: "assistant", content: r.message.content ?? null, tool_calls: calls });
    for (const call of calls) {
      const id = `tc${++n}`;
      let args: unknown = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
      } catch {
        args = null;
      }
      yield { type: "tool_start", id, name: call.function.name, input: args };
      const tool = byName.get(call.function.name);
      const out = tool ? await tool.call(args) : { ok: false, summary: "Unknown tool", ms: 0, data: { error: "Unknown tool." } };
      yield { type: "tool_end", id, ok: out.ok, summary: out.summary, ms: out.ms };
      if ("action" in out && out.action) yield { type: "action", action: out.action };
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out.data).slice(0, 20000) });
    }
  }
  yield { type: "error", message: "That took too many steps. Try a narrower question." };
}

export type TurnResult = {
  actions: ActionView[];
  text: string;
  tools: { id: string; name: string; input: unknown; ok?: boolean; summary?: string; ms?: number }[];
  sources: SourceRef[];
  usage: { input: number; output: number };
  model: string;
  provider: string;
  error?: string;
};

/**
 * Runs one turn. Yields events for the browser as they happen; `result` holds the complete turn once the
 * generator finishes, for saving.
 */
export function runTurn(opts: {
  ctx: ToolContext;
  system: string;
  history: HistoryItem[];
  message: string;
  signal: AbortSignal;
  conversationId?: string | null;
  /** Which integrations are connected (looked up when not given). Their tools are only offered when they are. */
  connected?: { gmail: boolean; admin?: boolean };
}) {
  const provider = chatProvider();
  const result: TurnResult = { actions: [], text: "", tools: [], sources: [], usage: { input: 0, output: 0 }, model: "", provider: provider ?? "none" };
  const seen = new Set<string>();
  const onSources = (list: SourceRef[]) => {
    for (const s of list) {
      const key = `${s.kind}:${s.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        result.sources.push(s);
      }
    }
  };

  async function* events(): AsyncGenerator<ChatEvent> {
    if (!provider) {
      result.error = new AiUnavailableError().message;
      yield { type: "error", message: result.error };
      return;
    }
    const connected =
      opts.connected ??
      (await getGmailConnection(opts.ctx.supabase, opts.ctx.businessId)
        .then((c) => ({ gmail: gmailUsable(c) }))
        .catch(() => ({ gmail: false })));
    const tools = callables(
      opts.ctx,
      opts.conversationId ?? null,
      onSources,
      (a) => {
        if (!result.actions.some((x) => x.id === a.id)) result.actions.push(a);
      },
      connected,
    );
    const source =
      provider === "claude-code"
        ? claudeCodeTurn({ tools, system: opts.system, prompt: transcript(opts.history, opts.message), signal: opts.signal })
        : openAiTurn(tools, opts.system, opts.history, opts.message, opts.signal);
    for await (const ev of source) {
      if (ev.type === "usage") {
        result.usage = { input: ev.input, output: ev.output };
        result.model = ev.model;
        continue;
      }
      if (ev.type === "text") result.text += ev.delta;
      if (ev.type === "tool_start") result.tools.push({ id: ev.id, name: ev.name, input: ev.input });
      if (ev.type === "tool_end") Object.assign(result.tools.find((t) => t.id === ev.id) ?? {}, { ok: ev.ok, summary: ev.summary, ms: ev.ms });
      if (ev.type === "error") result.error = ev.message;
      yield ev;
    }
  }

  return { provider, result, events: events() };
}

/** Short, tool-free completions: chat titles and the daily briefing. Free key first, then Claude Code. */
export async function smallComplete(system: string, prompt: string, opts: { maxTokens?: number; signal?: AbortSignal } = {}): Promise<{ text: string; provider: string }> {
  if (smallKeyConfigured()) {
    const r = await chatCompletion(
      [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      { maxTokens: opts.maxTokens ?? 600, signal: opts.signal },
    );
    return { text: (r.message.content ?? "").trim(), provider: `${r.model} (free key)` };
  }
  if (claudeCodeAllowed()) {
    return { text: await claudeCodeComplete(system, prompt, opts.signal), provider: "Claude Code (haiku)" };
  }
  throw new AiUnavailableError();
}

/** A short title for a conversation from its first exchange; falls back to the first words if AI is unavailable. */
export async function titleFor(message: string, answer: string): Promise<string> {
  const fallback = clip(message.replace(/\s+/g, " ").trim(), 60);
  try {
    const { text } = await smallComplete(
      "You name chat conversations. Reply with a title of 2 to 6 words, no quotes, no full stop.",
      `Owner asked: ${clip(message, 600)}\n\nAssistant answered: ${clip(answer, 600)}`,
      { maxTokens: 20 },
    );
    const t = text.replace(/^["'“]|["'”.]$/g, "").replace(/\s+/g, " ").trim();
    return t && t.length <= 80 ? t : fallback;
  } catch {
    return fallback;
  }
}

export { aiConfig };
