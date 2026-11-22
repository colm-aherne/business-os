import "server-only";

/*
 * Which AI runs what (server-only settings).
 *
 *   Chat and the orchestrator  → Claude Code on this machine (the Agent SDK drives the `claude` you're signed in to,
 *                                using your plan's usage). Only works where Business OS runs on that machine.
 *   Small tasks                → a free OpenAI-compatible key (Groq, OpenRouter, Gemini…): chat titles, the daily
 *                                briefing. Falls back to Claude Code when no key is set.
 *
 * Either can be missing; the app says what's unavailable instead of failing.
 */

export type ChatProvider = "claude-code" | "openai-compatible";

const env = (k: string) => (process.env[k] ?? "").trim();

export const aiConfig = {
  /** auto | claude-code | openai-compatible | off */
  chatProvider: (env("AI_CHAT_PROVIDER") || "auto").toLowerCase(),
  /** Model alias or id for Claude Code: "sonnet", "opus", "haiku" or a full id. */
  claudeModel: env("AI_CLAUDE_MODEL") || "sonnet",
  /** Optional path to a specific `claude` executable; otherwise the SDK's bundled one is used. */
  claudePath: env("CLAUDE_CODE_PATH") || undefined,
  small: {
    baseUrl: (env("AI_SMALL_BASE_URL") || "https://api.groq.com/openai/v1").replace(/\/$/, ""),
    apiKey: env("AI_SMALL_API_KEY"),
    // Groq shut down llama-3.3-70b-versatile on 16 Aug 2026; gpt-oss-120b is its recommended replacement.
    model: env("AI_SMALL_MODEL") || "openai/gpt-oss-120b",
  },
};

/** Claude Code needs a local install and sign-in, so it's never assumed on a serverless host. */
export function claudeCodeAllowed(): boolean {
  if (aiConfig.chatProvider === "off") return false;
  if (aiConfig.chatProvider === "openai-compatible") return false;
  if (process.env.VERCEL || process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return aiConfig.chatProvider === "claude-code";
  }
  return true;
}

export function smallKeyConfigured(): boolean {
  return Boolean(aiConfig.small.apiKey);
}

/** The provider chat should use, or null if none can run here. */
export function chatProvider(): ChatProvider | null {
  if (aiConfig.chatProvider === "off") return null;
  if (aiConfig.chatProvider === "openai-compatible") return smallKeyConfigured() ? "openai-compatible" : null;
  if (claudeCodeAllowed()) return "claude-code";
  return smallKeyConfigured() ? "openai-compatible" : null;
}

export type AiStatus = {
  chat: ChatProvider | null;
  chatLabel: string;
  small: "openai-compatible" | "claude-code" | null;
  smallLabel: string;
};

export function aiStatus(): AiStatus {
  const chat = chatProvider();
  const small = smallKeyConfigured() ? "openai-compatible" : claudeCodeAllowed() ? "claude-code" : null;
  const host = (() => {
    try {
      return new URL(aiConfig.small.baseUrl).hostname;
    } catch {
      return "custom endpoint";
    }
  })();
  return {
    chat,
    chatLabel:
      chat === "claude-code"
        ? `Claude Code on this computer (${aiConfig.claudeModel})`
        : chat === "openai-compatible"
          ? `${aiConfig.small.model} via ${host}`
          : "Not available",
    small,
    smallLabel: small === "openai-compatible" ? `${aiConfig.small.model} via ${host}` : small === "claude-code" ? "Claude Code (haiku)" : "Not available",
  };
}

export class AiUnavailableError extends Error {
  constructor(message = "No AI is set up. Sign in to Claude Code on this computer, or add AI_SMALL_API_KEY.") {
    super(message);
  }
}
