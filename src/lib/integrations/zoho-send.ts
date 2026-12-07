import "server-only";
import { ZohoError } from "./zoho";

/*
 * Zoho Mail: sending. The only file that writes to the Mail API, used only by the cold email sender
 * (src/lib/ringly/cold-sender.ts), and only for mailboxes connected with the send permission from
 * Cold email → Setup → Accounts. zoho.ts stays read-only.
 *
 * API (zoho.com/mail/help/api): POST /api/accounts/{accountId}/messages sends; POST .../messages/{messageId} with
 * action "reply" replies in the same thread. Scope ZohoMail.messages.CREATE. Plain text only, no tracking.
 */

export const ZOHO_SEND_SCOPES = ["ZohoMail.accounts.READ", "ZohoMail.folders.READ", "ZohoMail.messages.READ", "ZohoMail.messages.CREATE"] as const;

export type ZohoSender = {
  send(to: string, subject: string, text: string): Promise<void>;
  reply(messageId: string, to: string, subject: string, text: string): Promise<void>;
  /** The id of the newest email in Sent to this address with this subject, or null. */
  findSent(to: string, subject: string): Promise<string | null>;
};

export function zohoSender(opts: {
  mailHost: string;
  accountId: string;
  /** The bare address: the name people see comes from the mailbox's Zoho profile. */
  fromAddress: string;
  token: () => Promise<string>;
  invalidate: () => void;
}): ZohoSender {
  const base = `${opts.mailHost}/api/accounts/${encodeURIComponent(opts.accountId)}`;
  let sentFolder: string | null = null;

  async function call<T>(method: "GET" | "POST", path: string, body?: unknown, attempt = 0): Promise<T> {
    const token = await opts.token();
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      // A send that timed out may still have gone, so it is never repeated.
      if (method === "GET" && attempt < 2) return call<T>(method, path, body, attempt + 1);
      throw new ZohoError("unavailable", "Couldn't reach Zoho Mail.");
    }
    const data = (await res.json().catch(() => ({}))) as { data?: unknown; status?: { code?: number; description?: string } };
    const code = String((data.data as { errorCode?: string } | undefined)?.errorCode ?? "");
    if (res.status === 401 || /INVALID_OAUTHTOKEN|INVALID_TICKET/.test(code)) {
      opts.invalidate();
      if (attempt === 0) return call<T>(method, path, body, 1);
      throw new ZohoError("expired", `Zoho cancelled ${opts.fromAddress}'s connection. Reconnect it.`);
    }
    if (res.status === 403 || /PERMISSION|NOT_ALLOWED|SCOPE/i.test(code)) {
      throw new ZohoError("permission", `${opts.fromAddress} hasn't given Ringly Manager permission to send. Reconnect it as a sender.`);
    }
    if (!res.ok) {
      const why = data.status?.description || code || String(res.status);
      throw new ZohoError("unavailable", `Zoho Mail said no (${why}).`);
    }
    return data.data as T;
  }

  const from = opts.fromAddress;
  const enc = encodeURIComponent;

  return {
    async send(to, subject, text) {
      await call("POST", "/messages", { fromAddress: from, toAddress: to, subject, content: text, mailFormat: "plaintext", askReceipt: "no" });
    },
    async reply(messageId, to, subject, text) {
      await call("POST", `/messages/${enc(messageId)}`, {
        action: "reply",
        isSchedule: false,
        fromAddress: from,
        toAddress: to,
        subject,
        content: text,
        mailFormat: "plaintext",
        askReceipt: "no",
      });
    },
    async findSent(to, subject) {
      if (!sentFolder) {
        const folders = await call<Array<Record<string, unknown>>>("GET", "/folders");
        sentFolder = String((folders ?? []).find((f) => String(f.folderType) === "Sent")?.folderId ?? "") || null;
        if (!sentFolder) return null;
      }
      const q = new URLSearchParams({ folderId: sentFolder, limit: "50", sortorder: "false", includeto: "true" });
      const list = await call<Array<Record<string, unknown>>>("GET", `/messages/view?${q}`);
      const want = to.toLowerCase();
      const hit = (list ?? []).find(
        (m) => String(m.toAddress ?? "").toLowerCase().includes(want) && String(m.subject ?? "").trim() === subject.trim(),
      );
      return hit ? String(hit.messageId) : null;
    },
  };
}
