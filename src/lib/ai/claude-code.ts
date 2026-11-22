import "server-only";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { aiConfig } from "./config";
import type { ChatEvent } from "./events";
import type { Callable } from "./orchestrator";

/*
 * Chat through the Claude Code signed in on this computer, via the Claude Agent SDK.
 *
 * Locked down: no built-in tools at all (no shell, files or web), none of your personal Claude Code settings, CLAUDE.md
 * files or MCP servers, no transcripts written to disk, an empty working folder, and a trimmed environment so the
 * subprocess never sees Business OS's secrets. The only tools are Business OS's read tools, served in-process.
 */

/* Variables the Claude Code process genuinely needs to start and find its sign-in. Everything else is withheld. */
const PASS_ENV = /^(PATH|PATHEXT|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|SYSTEMROOT|SystemRoot|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|LANG|LC_\w+|TERM|SHELL|USER|USERNAME|XDG_\w+|HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|NODE_EXTRA_CA_CERTS|CLAUDE_CONFIG_DIR|CLAUDE_CODE_\w+|ANTHROPIC_\w+)$/;

function childEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && PASS_ENV.test(k)) out[k] = v;
  out.CLAUDE_AGENT_SDK_CLIENT_APP = "business-os/0.1";
  return out;
}

let workDir: string | null = null;
function emptyDir() {
  if (!workDir) {
    workDir = path.join(tmpdir(), "business-os-ai");
    mkdirSync(workDir, { recursive: true });
  }
  return workDir;
}

type Sdk = typeof import("@anthropic-ai/claude-agent-sdk");
const loadSdk = (): Promise<Sdk> => import("@anthropic-ai/claude-agent-sdk");

/** Turns the SDK's failure text into something an owner can act on. */
function friendly(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/ENOENT|spawn|not found/i.test(m)) return "Claude Code couldn't start on this computer. Is it installed?";
  if (/log ?in|auth|credential|401|unauthori[sz]ed/i.test(m)) return "Claude Code isn't signed in. Run `claude` in a terminal and sign in, then try again.";
  if (/rate|limit|429|usage/i.test(m)) return "Claude Code has reached its usage limit for now. Try again later.";
  if (/abort/i.test(m)) return "Stopped.";
  return "Claude Code couldn't answer. Try again.";
}

/**
 * Runs one assistant turn. `prompt` already contains the earlier conversation. Yields stream events; the caller
 * collects text, tool activity and sources.
 */
export async function* claudeCodeTurn(opts: {
  tools: Callable[];
  system: string;
  prompt: string;
  signal: AbortSignal;
}): AsyncGenerator<ChatEvent | { type: "usage"; input: number; output: number; model: string }> {
  type Ev = ChatEvent | { type: "usage"; input: number; output: number; model: string };
  const sdk = await loadSdk();

  // The SDK loop and the tool handlers both push here; this generator yields as soon as anything arrives,
  // so the page shows a tool as running while it runs.
  const events: Ev[] = [];
  const signal: { wake: (() => void) | null; finished: boolean } = { wake: null, finished: false };
  const push = (e: Ev) => {
    events.push(e);
    signal.wake?.();
    signal.wake = null;
  };

  let n = 0;
  let toolSinceText = false;
  let wroteText = false;
  const server = sdk.createSdkMcpServer({
    name: "bos",
    version: "1.0.0",
    alwaysLoad: true,
    tools: opts.tools.map((t) =>
      sdk.tool(t.name, t.description, t.shape as Record<string, import("zod").ZodType>, async (args: unknown) => {
        const id = `tc${++n}`;
        toolSinceText = true;
        push({ type: "tool_start", id, name: t.name, input: args });
        const out = await t.call(args);
        push({ type: "tool_end", id, ok: out.ok, summary: out.summary, ms: out.ms });
        if (out.action) push({ type: "action", action: out.action });
        return { content: [{ type: "text" as const, text: JSON.stringify(out.data) }], isError: !out.ok };
      }),
    ),
  });

  const abort = new AbortController();
  const onAbort = () => abort.abort();
  opts.signal.addEventListener("abort", onAbort);

  void (async () => {
    try {
      const stream = sdk.query({
        prompt: opts.prompt,
        options: {
          systemPrompt: opts.system,
          model: aiConfig.claudeModel,
          tools: [],
          mcpServers: { bos: server },
          allowedTools: opts.tools.map((t) => `mcp__bos__${t.name}`),
          permissionMode: "dontAsk",
          settingSources: [],
          strictMcpConfig: true,
          persistSession: false,
          includePartialMessages: true,
          maxTurns: 12,
          cwd: emptyDir(),
          env: childEnv(),
          abortController: abort,
          ...(aiConfig.claudePath ? { pathToClaudeCodeExecutable: aiConfig.claudePath } : {}),
        },
      });
      for await (const m of stream) {
        if (m.type === "stream_event") {
          const ev = m.event as { type: string; delta?: { type: string; text?: string } };
          if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta" && ev.delta.text) {
            if (wroteText && toolSinceText) push({ type: "text", delta: "\n\n" });
            toolSinceText = false;
            wroteText = true;
            push({ type: "text", delta: ev.delta.text });
          }
        } else if (m.type === "result") {
          const r = m as { subtype: string; usage?: { input_tokens?: number; output_tokens?: number }; is_error?: boolean };
          push({ type: "usage", input: r.usage?.input_tokens ?? 0, output: r.usage?.output_tokens ?? 0, model: aiConfig.claudeModel });
          if (r.subtype !== "success" || r.is_error) {
            push({
              type: "error",
              message: r.subtype === "error_max_turns" ? "That took too many steps. Try a narrower question." : "Claude Code couldn't finish that answer.",
            });
          }
        }
      }
    } catch (e) {
      if (!opts.signal.aborted) {
        console.error("[ai] claude code failed:", e instanceof Error ? e.message : e);
        push({ type: "error", message: friendly(e) });
      }
    } finally {
      signal.finished = true;
      signal.wake?.();
      opts.signal.removeEventListener("abort", onAbort);
    }
  })();

  while (true) {
    while (events.length) yield events.shift()!;
    if (signal.finished) break;
    await new Promise<void>((r) => (signal.wake = r));
  }
  while (events.length) yield events.shift()!;
}

/** One short completion with no tools (used for small tasks when no free key is set). */
export async function claudeCodeComplete(system: string, prompt: string, signal?: AbortSignal): Promise<string> {
  const sdk = await loadSdk();
  const abort = new AbortController();
  signal?.addEventListener("abort", () => abort.abort());
  let text = "";
  for await (const m of sdk.query({
    prompt,
    options: {
      systemPrompt: system,
      model: "haiku",
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
      maxTurns: 1,
      cwd: emptyDir(),
      env: childEnv(),
      abortController: abort,
      ...(aiConfig.claudePath ? { pathToClaudeCodeExecutable: aiConfig.claudePath } : {}),
    },
  })) {
    if (m.type === "result") {
      const r = m as { subtype: string; result?: string };
      if (r.subtype !== "success") throw new Error("Claude Code couldn't answer.");
      text = r.result ?? "";
    }
  }
  return text.trim();
}
