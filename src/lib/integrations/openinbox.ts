import "server-only";

/*
 * OpenInbox: where ringly.ie mail has arrived since 9 Dec 2026 (MX moved from Zoho to Cloudflare). Business OS reads it
 * through the Worker's read-only /api/ext routes (Ringly/openinbox/src/worker/routes/ext.ts) with one shared key.
 * Zoho still sends the cold emails; only reading moved.
 *
 *   OPENINBOX_URL      https://openinbox.colmaherne2.workers.dev
 *   OPENINBOX_API_KEY  the Worker secret EXT_API_KEY
 */

export const OPENINBOX_DEFAULT_URL = "https://openinbox.colmaherne2.workers.dev";

export type OpenInboxMessage = {
  id: number;
  threadId: number;
  /** The mailbox it landed in (shared mailboxes hold several addresses, e.g. admin@ holds info@ and colm.aherne@). */
  mailbox: string;
  /** The ringly.ie address it was sent to. */
  sentTo: string;
  folder: "inbox" | "archive" | "spam" | "trash";
  fromEmail: string | null;
  fromName: string | null;
  subject: string | null;
  snippet: string | null;
  receivedAt: string;
  unread: boolean;
  messageId: string | null;
  inReplyTo: string | null;
  /** Opens the thread in OpenInbox. */
  url: string;
};

export class OpenInboxError extends Error {}

export function openInboxUrl(): string {
  return (process.env.OPENINBOX_URL || OPENINBOX_DEFAULT_URL).replace(/\/+$/, "");
}

export function openInboxConfigured(): boolean {
  return !!process.env.OPENINBOX_API_KEY;
}

async function call<T>(path: string): Promise<T> {
  const key = process.env.OPENINBOX_API_KEY;
  if (!key) throw new OpenInboxError("OpenInbox isn't linked yet (OPENINBOX_API_KEY).");
  let res: Response;
  try {
    res = await fetch(`${openInboxUrl()}/api/ext${path}`, {
      headers: { authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new OpenInboxError(`OpenInbox didn't answer: ${(e as Error).message}`);
  }
  if (res.status === 401) throw new OpenInboxError("OpenInbox refused the key: check OPENINBOX_API_KEY matches the Worker's EXT_API_KEY.");
  if (res.status === 404 && path.startsWith("/messages?")) throw new OpenInboxError("OpenInbox has no read API yet: set EXT_API_KEY on the Worker.");
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new OpenInboxError(`OpenInbox answered: ${data.error?.message ?? res.status}`);
  return data;
}

/** The most emails one call returns. */
export const OPENINBOX_MAX = 500;

/** Received mail, newest first. `to` limits it to mail sent to those addresses; `since` is a time in ms; `trash` adds deleted mail. */
export async function openInboxMessages(opts: { to?: string[]; since?: number; limit?: number; trash?: boolean } = {}): Promise<OpenInboxMessage[]> {
  const q = new URLSearchParams();
  for (const t of opts.to ?? []) q.append("to", t);
  if (opts.since) q.set("since", String(Math.floor(opts.since)));
  if (opts.trash) q.set("trash", "1");
  q.set("limit", String(opts.limit ?? 100));
  return (await call<{ messages: OpenInboxMessage[] }>(`/messages?${q}`)).messages;
}

/** One received message, or null when it's gone (deleted or moved to trash). */
export async function openInboxMessage(id: number): Promise<OpenInboxMessage | null> {
  try {
    return (await call<{ message: OpenInboxMessage }>(`/messages/${id}`)).message;
  } catch (e) {
    if (e instanceof OpenInboxError && /No such message/.test(e.message)) return null;
    throw e;
  }
}

/** The plain-text body of one received message. */
export async function openInboxText(id: number): Promise<string> {
  return (await call<{ text: string }>(`/messages/${id}/text`)).text;
}
