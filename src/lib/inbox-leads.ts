// Which emails in the ringly.ie mailboxes (OpenInbox, and Zoho before 9 Dec 2026) count as leads. Pure, so the test can run it without a server.

/** Only emails this recent count as waiting on you. */
export const INBOX_WAITING_DAYS = 30;

/** Senders that are machines, not people: sign-in alerts, receipts, bounces, newsletters. */
const MACHINE_LOCAL = /^(no[-_.]?reply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|postmaster|bounces?|notifications?|notify|alerts?|newsletters?|news|updates?|digest|billing|invoices?|receipts?|support[-_.]?noreply)([+._-].*)?$/i;

/** Services whose mail is never a lead (Zoho's own mail, platforms the business uses). */
const SERVICE_DOMAIN =
  /(^|\.)(zoho|zohocorp|zohoaccounts|zohostore|zohomail|zohocliq|zohopublic|google|youtube|facebookmail|instagram|linkedin|github|vercel|netlify|cloudflare|stripe|resend|apple|microsoft|amazonses|amazon|mailchimp|hubspot|sendgrid|tiktok|metricool|groq|anthropic|openai|blacknight)\.[a-z.]+$/i;

/** Every ringly.ie address is ours; so are these outside it. */
const OWN_DOMAIN = /(^|\.)ringly\.ie$/i;

/**
 * Whether an email in a Zoho inbox is from a person who might be a lead. `own` is your own addresses (the outreach
 * Gmail accounts and so on), whose mail is never a lead.
 */
export function isLeadSender(fromEmail: string | null | undefined, own: ReadonlySet<string>): boolean {
  const email = (fromEmail ?? "").trim().toLowerCase();
  const at = email.lastIndexOf("@");
  if (at < 1) return false;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (own.has(email) || OWN_DOMAIN.test(domain)) return false;
  if (MACHINE_LOCAL.test(local)) return false;
  return !SERVICE_DOMAIN.test(domain);
}

/** "<Zoho account id>.<message id>": both are long numbers. */
export const INBOX_LEAD_KEY = /^(\d{1,25})\.(\d{1,25})$/;

/** "oi.<OpenInbox message id>": mail that arrived in OpenInbox (since 9 Dec 2026). */
export const OPENINBOX_LEAD_KEY = /^oi\.(\d{1,15})$/;

export const openInboxLeadKey = (id: number) => `oi.${id}`;

/** Either kind of inbox email key. */
export const isInboxLeadKey = (key: string) => INBOX_LEAD_KEY.test(key) || OPENINBOX_LEAD_KEY.test(key);

export const inboxLeadKey = (accountId: string, messageId: string) => `${accountId}.${messageId}`;

/** The Zoho web app's link to one message. */
export const zohoMessageUrl = (mailHost: string, messageId: string) => `${mailHost}/zm/#mail/folder/inbox/p/${messageId}`;
