import "server-only";

/**
 * Zoho Mail: the ringly.ie mailboxes (Zoho EU, free plan; IMAP is paid-only there, the REST API isn't).
 *
 * Read-only by construction: the OAuth scopes are all *.READ, and this file only ever makes GET requests to the Mail
 * API. The only POSTs go to Zoho's accounts server, to swap a code or refresh token for an access token, or to revoke.
 *
 * Settings (server-only): ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, from the "Business OS" server-based client in
 * api-console.zoho.eu. Its Authorized Redirect URIs must include <site>/api/integrations/zoho/callback.
 */

export const ZOHO_SCOPES = ["ZohoMail.accounts.READ", "ZohoMail.folders.READ", "ZohoMail.messages.READ"] as const;

/** Where ringly.ie's Zoho organisation lives. Zoho tells the callback if an account is in another data centre. */
export const ZOHO_DEFAULT_ACCOUNTS = "https://accounts.zoho.eu";

/** Only Zoho's own accounts servers are trusted (the callback's accounts-server parameter comes from the browser). */
const ACCOUNTS_SERVER = /^https:\/\/accounts\.zoho\.(eu|com|in|com\.au|jp|ca|sa|uk|com\.cn)$/;

export function zohoAccountsServer(v: string | null | undefined): string | null {
  const s = (v ?? "").trim().replace(/\/$/, "");
  return ACCOUNTS_SERVER.test(s) ? s : null;
}

/** accounts.zoho.eu → mail.zoho.eu */
export const zohoMailHost = (accountsServer: string) => accountsServer.replace("://accounts.", "://mail.");

export function zohoConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.ZOHO_CLIENT_ID?.trim() && env.ZOHO_CLIENT_SECRET?.trim());
}

export type ZohoErrorKind = "not_connected" | "expired" | "permission" | "unavailable";

export class ZohoError extends Error {
  constructor(
    readonly kind: ZohoErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ZohoError";
  }
}

// OAuth ----------------------------------------------------------------------------------------

export function zohoAuthUrl(redirectUri: string, state: string, scopes: readonly string[] = ZOHO_SCOPES): string {
  const p = new URLSearchParams({
    client_id: process.env.ZOHO_CLIENT_ID?.trim() ?? "",
    response_type: "code",
    redirect_uri: redirectUri,
    scope: scopes.join(","),
    access_type: "offline",
    // Always ask, so Zoho always hands back a refresh token (it only does on a consent).
    prompt: "consent",
    state,
  });
  return `${ZOHO_DEFAULT_ACCOUNTS}/oauth/v2/auth?${p}`;
}

export type ZohoTokens = { access_token: string; refresh_token?: string; expires_in: number; scope?: string };

async function tokenCall(accountsServer: string, params: Record<string, string>): Promise<ZohoTokens> {
  let res: Response;
  try {
    res = await fetch(`${accountsServer}/oauth/v2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: process.env.ZOHO_CLIENT_ID?.trim() ?? "",
        client_secret: process.env.ZOHO_CLIENT_SECRET?.trim() ?? "",
        ...params,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ZohoError("unavailable", "Couldn't reach Zoho. Try again shortly.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  // Zoho answers 200 with {"error": "..."} for a bad code or a revoked token.
  if (!res.ok || data.error || !data.access_token) {
    const err = String(data.error ?? res.status);
    if (/invalid_code|invalid_token|invalid_grant|access_denied/i.test(err)) {
      throw new ZohoError("expired", `Zoho refused the key (${err}).`);
    }
    if (/invalid_client/i.test(err)) throw new ZohoError("permission", "Zoho doesn't recognise Ringly Manager's client. Check ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET.");
    throw new ZohoError("unavailable", `Zoho answered ${err}. Try again shortly.`);
  }
  return data as unknown as ZohoTokens;
}

export const exchangeZohoCode = (accountsServer: string, code: string, redirectUri: string) =>
  tokenCall(accountsServer, { grant_type: "authorization_code", code, redirect_uri: redirectUri });

export const refreshZohoToken = (accountsServer: string, refreshToken: string) =>
  tokenCall(accountsServer, { grant_type: "refresh_token", refresh_token: refreshToken });

/** Best effort: a failure here still lets Business OS forget its copy. */
export async function revokeZohoToken(accountsServer: string, refreshToken: string): Promise<void> {
  await fetch(`${accountsServer}/oauth/v2/token/revoke?${new URLSearchParams({ token: refreshToken })}`, {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

// Parsing ----------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** An email's HTML as readable plain text (quoted replies and signatures kept; it's for CRM notes). */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** "Mary Byrne <mary@x.ie>", "&lt;mary@x.ie&gt;" or "mary@x.ie" → the address. */
export function addressOf(v: string | null | undefined): string | null {
  const s = decodeEntities(v ?? "");
  const m = s.match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/) ?? s.match(/([^\s<>",;]+@[^\s<>",;]+)/);
  return m ? m[1].toLowerCase() : null;
}

export type ZohoMessage = {
  messageId: string;
  folderId: string;
  receivedAt: string;
  fromEmail: string | null;
  /** The display name, when it's more than the address. */
  fromName: string | null;
  subject: string | null;
  /** Zoho's preview of the body (a couple of hundred characters). */
  summary: string | null;
  to: string | null;
  unread: boolean;
};

type RawMessage = Record<string, unknown>;

export function toMessage(m: RawMessage): ZohoMessage {
  const str = (k: string) => (m[k] === undefined || m[k] === null ? null : String(m[k]));
  const fromEmail = addressOf(str("fromAddress")) ?? addressOf(str("sender"));
  const senderRaw = decodeEntities(str("sender") ?? "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim();
  const fromName = senderRaw && senderRaw.toLowerCase() !== fromEmail && !senderRaw.includes("@") ? senderRaw : null;
  const ms = Number(str("receivedTime") ?? str("sentDateInGMT"));
  const summary = decodeEntities(str("summary") ?? "").replace(/\s+/g, " ").trim();
  const subject = decodeEntities(str("subject") ?? "").trim();
  return {
    messageId: String(m.messageId),
    folderId: String(m.folderId),
    receivedAt: Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : new Date(0).toISOString(),
    fromEmail,
    fromName,
    subject: subject || null,
    summary: summary || null,
    to: str("toAddress") ? decodeEntities(str("toAddress")!) : null,
    // Zoho's "status": "1" read, "0" unread.
    unread: str("status") === "0",
  };
}

// The Mail API -------------------------------------------------------------------------------------

export type ZohoAccount = { accountId: string; email: string };
export type ZohoFolder = { folderId: string; folderName: string; folderType: string };

export type ZohoMailClient = {
  accounts(): Promise<ZohoAccount[]>;
  folders(accountId: string): Promise<ZohoFolder[]>;
  /** Newest first. */
  inbox(accountId: string, folderId: string, limit?: number): Promise<ZohoMessage[]>;
  message(accountId: string, folderId: string, messageId: string): Promise<ZohoMessage | null>;
  /** The body as plain text. */
  content(accountId: string, folderId: string, messageId: string): Promise<string>;
};

export function zohoMail(opts: { mailHost: string; token: () => Promise<string>; invalidate: () => void }): ZohoMailClient {
  async function get<T>(path: string, attempt = 0): Promise<T> {
    const token = await opts.token();
    let res: Response;
    try {
      res = await fetch(`${opts.mailHost}/api${path}`, {
        method: "GET",
        headers: { Authorization: `Zoho-oauthtoken ${token}`, Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      if (attempt < 2) return get<T>(path, attempt + 1);
      throw new ZohoError("unavailable", "Couldn't reach Zoho Mail. Try again shortly.");
    }
    const body = (await res.json().catch(() => ({}))) as { data?: unknown; status?: { code?: number; description?: string } };
    const code = String((body.data as { errorCode?: string } | undefined)?.errorCode ?? "");
    if (res.status === 401 || /INVALID_OAUTHTOKEN|INVALID_TICKET/.test(code)) {
      // An access token can die before its hour is up; refresh once, then the refresh token itself is the problem.
      opts.invalidate();
      if (attempt === 0) return get<T>(path, 1);
      throw new ZohoError("expired", "Zoho cancelled this mailbox's connection. Reconnect it.");
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      return get<T>(path, attempt + 1);
    }
    if (res.status === 403 || /PERMISSION|NOT_ALLOWED|SCOPE/i.test(code)) {
      throw new ZohoError("permission", "Zoho refused: this mailbox didn't grant Ringly Manager read access. Reconnect it and tick the box.");
    }
    if (!res.ok) throw new ZohoError("unavailable", `Zoho Mail answered ${res.status}${code ? ` (${code})` : ""}. Try again shortly.`);
    return body.data as T;
  }

  const enc = encodeURIComponent;
  return {
    async accounts() {
      const data = await get<Array<Record<string, unknown>>>("/accounts");
      return (data ?? []).map((a) => ({ accountId: String(a.accountId), email: String(a.primaryEmailAddress ?? a.mailboxAddress ?? "").toLowerCase() }));
    },
    async folders(accountId) {
      const data = await get<Array<Record<string, unknown>>>(`/accounts/${enc(accountId)}/folders`);
      return (data ?? []).map((f) => ({ folderId: String(f.folderId), folderName: String(f.folderName ?? ""), folderType: String(f.folderType ?? "") }));
    },
    async inbox(accountId, folderId, limit = 50) {
      const q = new URLSearchParams({ folderId, limit: String(limit), sortorder: "false", includeto: "true" });
      const data = await get<RawMessage[]>(`/accounts/${enc(accountId)}/messages/view?${q}`);
      return (data ?? []).map(toMessage);
    },
    async message(accountId, folderId, messageId) {
      const data = await get<RawMessage | null>(`/accounts/${enc(accountId)}/folders/${enc(folderId)}/messages/${enc(messageId)}/details`);
      return data && data.messageId ? toMessage(data) : null;
    },
    async content(accountId, folderId, messageId) {
      const data = await get<{ content?: string } | null>(`/accounts/${enc(accountId)}/folders/${enc(folderId)}/messages/${enc(messageId)}/content`);
      return htmlToText(String(data?.content ?? ""));
    },
  };
}

/** The mailbox's main Inbox (Zoho's free plan also files Newsletter and Notification folders with type "Inbox"). */
export function pickInbox(folders: ZohoFolder[]): ZohoFolder | null {
  return (
    folders.find((f) => f.folderType === "Inbox" && f.folderName.toLowerCase() === "inbox") ??
    folders.find((f) => f.folderType === "Inbox") ??
    null
  );
}
