import "server-only";

/*
 * A small Gmail API client: search, read a thread, save a draft. That is all Business OS does with Gmail.
 * It has no send function, on purpose: drafts are sent by the owner from Gmail (a test checks for send calls).
 *
 * Errors come back as GmailError with a message fit to show the owner. Rate limits and outages are retried a
 * couple of times with backoff; an expired access token is refreshed once.
 */

const BASE = "https://gmail.googleapis.com/gmail/v1/users/me";

export type GmailErrorKind = "not_connected" | "expired" | "permission" | "api_disabled" | "rate_limited" | "not_found" | "bad_request" | "unavailable";

export class GmailError extends Error {
  constructor(
    public kind: GmailErrorKind,
    message: string,
  ) {
    super(message);
  }
}

export type GmailDeps = {
  /** A valid access token (cached by the caller). */
  token: () => Promise<string>;
  /** Forget the cached token after Google rejects it. */
  invalidate: () => void;
  /** For tests: how long to wait before a retry. */
  sleep?: (ms: number) => Promise<void>;
};

export type MessageSummary = {
  id: string;
  threadId: string;
  from: { name: string | null; email: string };
  to: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
};

export type ThreadMessage = MessageSummary & { cc: string; messageId: string | null; references: string | null; body: string; truncated: boolean };

type Header = { name: string; value: string };
type Part = { mimeType?: string; filename?: string; body?: { data?: string; size?: number }; parts?: Part[]; headers?: Header[] };
type RawMessage = { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: Part };

const MAX_BODY = 6000;
const MAX_THREAD_CHARS = 20000;

export function gmail(deps: GmailDeps) {
  const sleep = deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  async function call<T>(path: string, init: RequestInit = {}, attempt = 0, refreshed = false): Promise<T> {
    const token = await deps.token();
    let res: Response;
    try {
      res = await fetch(`${BASE}${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      if (attempt < 2) {
        await sleep(500 * 2 ** attempt);
        return call(path, init, attempt + 1, refreshed);
      }
      throw new GmailError("unavailable", "Gmail didn't respond. Try again in a minute.");
    }

    if (res.status === 401 && !refreshed) {
      deps.invalidate();
      return call(path, init, attempt, true);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 8000) : 500 * 2 ** attempt);
      return call(path, init, attempt + 1, refreshed);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; errors?: { reason?: string }[]; status?: string; details?: { reason?: string }[] } };
      const reasons = [body.error?.status, ...(body.error?.errors ?? []).map((e) => e.reason), ...(body.error?.details ?? []).map((d) => d.reason)].join(" ");
      if (res.status === 401) throw new GmailError("expired", "Google cancelled the Gmail connection. Reconnect it under Applications.");
      if (res.status === 403 && /accessNotConfigured|SERVICE_DISABLED/i.test(reasons)) {
        throw new GmailError("api_disabled", "Turn on the Gmail API for this app in Google Cloud (APIs & Services → Library), then try again.");
      }
      if (res.status === 403 && /insufficient|PERMISSION_DENIED/i.test(reasons)) {
        throw new GmailError("permission", "Gmail didn't grant every permission. Reconnect it under Applications and tick every box.");
      }
      if (res.status === 429 || /rateLimit|RESOURCE_EXHAUSTED/i.test(reasons)) throw new GmailError("rate_limited", "Gmail is limiting requests right now. Try again in a minute.");
      if (res.status === 404) throw new GmailError("not_found", "That email or conversation isn't in Gmail any more.");
      if (res.status === 400) throw new GmailError("bad_request", "Gmail didn't accept that request.");
      throw new GmailError("unavailable", "Gmail is having problems right now. Try again shortly.");
    }
    return (await res.json()) as T;
  }

  return {
    /** Gmail search syntax (from:, to:, subject:, newer_than:7d …). Newest first. */
    async search(q: string, max = 10): Promise<MessageSummary[]> {
      const list = await call<{ messages?: { id: string }[] }>(`/messages?${new URLSearchParams({ q, maxResults: String(Math.min(Math.max(max, 1), 25)) })}`);
      const ids = (list.messages ?? []).map((m) => m.id);
      const headers = ["From", "To", "Subject", "Date"].map((h) => `metadataHeaders=${h}`).join("&");
      const msgs = await Promise.all(ids.map((id) => call<RawMessage>(`/messages/${encodeURIComponent(id)}?format=metadata&${headers}`)));
      return msgs.map(summary);
    },

    /** A whole conversation, oldest first, with plain-text bodies (clipped). */
    async thread(threadId: string): Promise<{ id: string; subject: string; messages: ThreadMessage[] }> {
      const t = await call<{ id: string; messages?: RawMessage[] }>(`/threads/${encodeURIComponent(threadId)}?format=full`);
      let budget = MAX_THREAD_CHARS;
      const messages = (t.messages ?? []).map((m) => {
        const full = bodyText(m.payload);
        const cap = Math.max(0, Math.min(MAX_BODY, budget));
        budget -= Math.min(full.length, cap);
        const h = headerMap(m.payload);
        return {
          ...summary(m),
          cc: h.get("cc") ?? "",
          messageId: h.get("message-id") ?? null,
          references: h.get("references") ?? null,
          body: full.slice(0, cap),
          truncated: full.length > cap,
        };
      });
      return { id: t.id, subject: messages[0]?.subject ?? "(no subject)", messages };
    },

    /** Saves a draft in the owner's Gmail. It is NOT sent. */
    async createDraft(d: { to: string; cc?: string; subject: string; body: string; threadId?: string; inReplyTo?: string | null; references?: string | null }) {
      const raw = mime(d);
      const r = await call<{ id: string; message?: { id: string; threadId: string } }>(`/drafts`, {
        method: "POST",
        body: JSON.stringify({ message: { raw, ...(d.threadId ? { threadId: d.threadId } : {}) } }),
      });
      return { draftId: r.id, messageId: r.message?.id ?? null, threadId: r.message?.threadId ?? d.threadId ?? null };
    },
  };
}

export type GmailClient = ReturnType<typeof gmail>;

// Parsing ------------------------------------------------------------------------------

function headerMap(p?: Part) {
  return new Map((p?.headers ?? []).map((h) => [h.name.toLowerCase(), h.value]));
}

export function parseAddress(v: string): { name: string | null; email: string } {
  const m = v.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || null, email: m[2].trim().toLowerCase() };
  return { name: null, email: v.trim().toLowerCase() };
}

function summary(m: RawMessage): MessageSummary {
  const h = headerMap(m.payload);
  return {
    id: m.id,
    threadId: m.threadId,
    from: parseAddress(h.get("from") ?? ""),
    to: h.get("to") ?? "",
    subject: h.get("subject") || "(no subject)",
    date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : (h.get("date") ?? ""),
    snippet: decodeEntities(m.snippet ?? ""),
    unread: (m.labelIds ?? []).includes("UNREAD"),
  };
}

const b64 = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function findPart(p: Part | undefined, type: string): Part | null {
  if (!p) return null;
  if (p.mimeType === type && p.body?.data && !p.filename) return p;
  for (const c of p.parts ?? []) {
    const hit = findPart(c, type);
    if (hit) return hit;
  }
  return null;
}

export function bodyText(p?: Part): string {
  const plain = findPart(p, "text/plain");
  if (plain?.body?.data) return tidy(b64(plain.body.data));
  const html = findPart(p, "text/html");
  if (html?.body?.data) return tidy(htmlToText(b64(html.body.data)));
  return "";
}

function htmlToText(h: string) {
  return decodeEntities(
    h
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );
}

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

const tidy = (s: string) => s.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Building a draft -----------------------------------------------------------------------

/** Header values can't carry line breaks (that would let text inject extra headers). */
export const headerSafe = (v: string) => v.replace(/[\r\n]+/g, " ").trim();

const encodeWord = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`);

export function mime(d: { to: string; cc?: string; subject: string; body: string; inReplyTo?: string | null; references?: string | null }): string {
  const lines = [
    `To: ${headerSafe(d.to)}`,
    ...(d.cc ? [`Cc: ${headerSafe(d.cc)}`] : []),
    `Subject: ${encodeWord(headerSafe(d.subject))}`,
    ...(d.inReplyTo ? [`In-Reply-To: ${headerSafe(d.inReplyTo)}`, `References: ${headerSafe([d.references, d.inReplyTo].filter(Boolean).join(" "))}`] : []),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    (Buffer.from(d.body.replace(/\r?\n/g, "\r\n"), "utf8").toString("base64").match(/.{1,76}/g) ?? []).join("\r\n"),
  ];
  return Buffer.from(lines.join("\r\n"), "utf8").toString("base64url");
}

/** Opens a conversation (or the Drafts folder) in Gmail, in the connected account. */
export function gmailLink(account: string | null, threadId?: string | null) {
  const auth = account ? `?authuser=${encodeURIComponent(account)}` : "";
  return `https://mail.google.com/mail/${auth}#${threadId ? `all/${threadId}` : "drafts"}`;
}
