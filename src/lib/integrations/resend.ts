import "server-only";

/**
 * Website leads from ringly.ie, read back from Resend.
 *
 * Every genuine ringly.ie contact-form submission runs the website's Netlify function
 * (ringly-website: netlify/functions/submission-created.mjs), which emails the enquiry to the owner through Resend
 * with the subject "New enquiry: <business>" and a fixed plain-text layout. Resend keeps every email it sent, so
 * Business OS lists those emails and parses each one back into a lead. Nothing is sent from here: this file only
 * reads (GET), and the key it needs is a Resend "Full access" key, because "Sending access" keys can't list emails.
 *
 * Settings (server-only): RESEND_API_KEY.
 */

const API = "https://api.resend.com";
const SUBJECT_PREFIX = "New enquiry:";
/** Resend allows a few requests a second per team, so details are fetched two at a time. */
const CONCURRENCY = 2;
/** At most this many pages of 100 sent emails are scanned (newest first). */
const MAX_PAGES = 5;

export class ResendError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ResendError";
  }
}

export type WebsiteLead = {
  /** Resend's id for the enquiry email. */
  id: string;
  receivedAt: string;
  name: string | null;
  business: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  service: string | null;
  message: string | null;
  /** Which website form it came from ("contact"). */
  form: string | null;
  /** Resend's last delivery event for the notification to you ("delivered", "bounced", …). */
  delivery: string | null;
};

type ListedEmail = { id: string; subject?: string; created_at: string; last_event?: string | null };
type FullEmail = ListedEmail & { text?: string | null; html?: string | null; reply_to?: string[] | string | null };

export function resendConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

async function call<T>(path: string, attempt = 0): Promise<T> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw new ResendError("RESEND_API_KEY isn't set.");
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, "User-Agent": "business-os" },
      cache: "no-store",
    });
  } catch {
    throw new ResendError("Couldn't reach Resend. Check your connection and try again.");
  }
  if ((res.status === 429 || res.status >= 500) && attempt < 3) {
    const wait = Number(res.headers.get("retry-after")) || 2 ** attempt;
    await new Promise((r) => setTimeout(r, Math.min(wait, 5) * 1000));
    return call<T>(path, attempt + 1);
  }
  if (res.status === 401 || res.status === 403) {
    const body = await res.text().catch(() => "");
    const restricted = /restricted|sending access|not allowed/i.test(body);
    throw new ResendError(
      restricted
        ? "The Resend key only has sending access. Ringly Manager needs a Full access key to read sent emails."
        : "Resend refused the key. Check RESEND_API_KEY.",
      res.status,
    );
  }
  if (!res.ok) throw new ResendError(`Resend answered ${res.status}. Try again in a minute.`, res.status);
  return (await res.json()) as T;
}

/** Sent emails, newest first, whose subject marks them as website enquiries. */
async function listEnquiryEmails(): Promise<ListedEmail[]> {
  const out: ListedEmail[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const q = new URLSearchParams({ limit: "100" });
    if (after) q.set("after", after);
    const res = await call<{ data?: ListedEmail[]; has_more?: boolean }>(`/emails?${q}`);
    const data = res.data ?? [];
    out.push(...data.filter((e) => e.subject?.startsWith(SUBJECT_PREFIX)));
    if (!res.has_more || data.length === 0) break;
    after = data.at(-1)!.id;
  }
  return out;
}

/** A sent email never changes, so each one is fetched once per server process. */
const details = new Map<string, Promise<FullEmail>>();
function getEmail(id: string): Promise<FullEmail> {
  let p = details.get(id);
  if (!p) {
    p = call<FullEmail>(`/emails/${encodeURIComponent(id)}`);
    p.catch(() => details.delete(id));
    if (details.size > 1000) details.delete(details.keys().next().value!);
    details.set(id, p);
  }
  return p;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

const blank = (v: string | undefined) => {
  const t = v?.trim();
  return !t || t === "-" ? null : t;
};

/**
 * Reads one enquiry email back into its fields. The layout is the one buildEmails() writes in the website's
 * submission-created.mjs: "Name:     …" lines, then "Message:" and the message, then a closing line.
 */
export function parseEnquiry(text: string): Omit<WebsiteLead, "id" | "receivedAt" | "delivery"> {
  const body = text.replace(/\r\n?/g, "\n");
  const field = (label: string) => blank(body.match(new RegExp(`^${label}:[ \\t]*(.*)$`, "m"))?.[1]);
  const form = body.match(/^New enquiry from the (.+?) form on /m)?.[1] ?? null;

  let message: string | null = null;
  const start = body.search(/^Message:[ \t]*$/m);
  if (start !== -1) {
    const rest = body.slice(start).replace(/^Message:[ \t]*\n/, "");
    const end = rest.search(/\n\n(Reply to this email to answer them directly\.|Their email address doesn't look valid)/);
    const m = (end === -1 ? rest : rest.slice(0, end)).trim();
    message = m && m !== "(none)" ? m : null;
  }

  return {
    name: field("Name"),
    business: field("Business"),
    email: field("Email"),
    phone: field("Phone"),
    website: field("Website"),
    service: field("Service"),
    message,
    form,
  };
}

/** The text part, or the HTML with its tags stripped if an email ever had no text part. */
function plainText(e: FullEmail): string {
  if (e.text) return e.text;
  return (e.html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function toLead(e: FullEmail): WebsiteLead {
  const parsed = parseEnquiry(plainText(e));
  // The enquiry is sent with Reply-To set to the person, so use it if the body's email line was mangled.
  const replyTo = Array.isArray(e.reply_to) ? e.reply_to[0] : e.reply_to;
  // Resend writes "2026-11-23 14:26:04.779000+00"; store a standard ISO timestamp.
  const at = new Date(e.created_at);
  return {
    id: e.id,
    receivedAt: Number.isNaN(at.getTime()) ? e.created_at : at.toISOString(),
    ...parsed,
    email: parsed.email ?? blank(replyTo ?? undefined),
    delivery: e.last_event ?? null,
  };
}

/** The list of sent emails is reused for this long, so the notification bell can check on every page. */
const LIST_FRESH_MS = 60e3;
let recentList: { at: number; list: Promise<ListedEmail[]> } | null = null;
/** Forget the reused list (tests, or to see a brand-new enquiry at once). */
export function forgetWebsiteLeadList() {
  recentList = null;
}

/** Every website lead Resend still has, newest first. */
export async function listWebsiteLeads(): Promise<WebsiteLead[]> {
  if (!recentList || Date.now() - recentList.at > LIST_FRESH_MS) {
    const list = listEnquiryEmails();
    recentList = { at: Date.now(), list };
    list.catch(() => {
      if (recentList?.list === list) recentList = null;
    });
  }
  const listed = await recentList.list;
  const full = await mapLimit(listed, CONCURRENCY, (e) => getEmail(e.id));
  return full.map((e, i) => toLead({ ...e, last_event: listed[i].last_event ?? e.last_event }));
}

/** One website lead by its Resend id, or null if that email isn't a website enquiry. */
export async function getWebsiteLead(id: string): Promise<WebsiteLead | null> {
  const e = await getEmail(id);
  if (!e.subject?.startsWith(SUBJECT_PREFIX)) return null;
  return toLead(e);
}
