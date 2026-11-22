import "server-only";
import { aiConfig } from "./config";

/*
 * A minimal client for any OpenAI-compatible Chat Completions endpoint (Groq, OpenRouter, Gemini's compatibility
 * endpoint, OpenAI itself). Plain fetch, no SDK. Provider error bodies are never passed on, as they can echo the request.
 */

export type OaiMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: OaiToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type OaiToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type OaiTool = { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };

export type OaiResult = {
  message: { content: string | null; tool_calls?: OaiToolCall[] };
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  model: string;
};

export class ProviderError extends Error {}

const RATE_WAIT_MAX_MS = 45_000;

/** How long the provider asks us to wait: Retry-After (seconds), else Groq's token-reset header ("7.66s", "1m2s"), else 5s. */
export function retryAfterMs(h: Headers): number {
  const secs = Number(h.get("retry-after"));
  if (Number.isFinite(secs) && secs > 0) return Math.ceil(secs * 1000) + 250;
  const reset = h.get("x-ratelimit-reset-tokens") ?? h.get("x-ratelimit-reset-requests") ?? "";
  const m = reset.match(/^(?:(\d+)m)?(?:([\d.]+)s)?$/);
  if (m && (m[1] || m[2])) return Math.ceil((Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0)) * 1000) + 250;
  return 5_000;
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(signal.reason); }, { once: true });
  });
}

export async function chatCompletion(
  messages: OaiMessage[],
  opts: { tools?: OaiTool[]; maxTokens?: number; temperature?: number; signal?: AbortSignal } = {},
): Promise<OaiResult> {
  const { baseUrl, apiKey, model } = aiConfig.small;
  if (!apiKey) throw new ProviderError("AI_SMALL_API_KEY is not set.");

  const body = JSON.stringify({
    model,
    messages,
    max_tokens: opts.maxTokens ?? 1024,
    temperature: opts.temperature ?? 0.3,
    ...(opts.tools?.length ? { tools: opts.tools, tool_choice: "auto" } : {}),
  });

  // Free keys allow only a few thousand tokens a minute, and one question can take two or three calls. When the
  // provider says "slow down", wait as long as it asks (at most RATE_WAIT_MAX_MS in all) and try again.
  let res: Response;
  let waited = 0;
  for (;;) {
    res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
      signal: opts.signal ?? AbortSignal.timeout(60_000),
    });
    if (res.status !== 429) break;
    const wait = retryAfterMs(res.headers);
    if (waited + wait > RATE_WAIT_MAX_MS) {
      throw new ProviderError("The free AI key hit its rate limit (a few thousand words a minute). Try again in a minute.");
    }
    await res.body?.cancel().catch(() => {});
    await sleep(wait, opts.signal);
    waited += wait;
  }

  if (res.status === 401 || res.status === 403) throw new ProviderError("The AI key was refused. Check AI_SMALL_API_KEY.");
  if (!res.ok) {
    // Only an unknown-model message is passed on (it names the model, nothing from the request), never anything else.
    const detail = await res
      .json()
      .then((b: { error?: { message?: string; code?: string } }) => `${b?.error?.code ?? ""} ${b?.error?.message ?? ""}`)
      .catch(() => "");
    if (res.status === 404 || /model_not_found|model .*(not exist|decommissioned|not found)/i.test(detail)) {
      throw new ProviderError(`The AI provider doesn't offer the model "${model}" (any more). Set AI_SMALL_MODEL to one it lists.`);
    }
    throw new ProviderError(`The AI provider returned an error (${res.status}).`);
  }

  const json = (await res.json()) as {
    choices?: { message?: OaiResult["message"] }[];
    usage?: OaiResult["usage"];
    model?: string;
  };
  const message = json.choices?.[0]?.message;
  if (!message) throw new ProviderError("The AI provider returned no answer.");
  return { message, usage: json.usage, model: json.model ?? model };
}
