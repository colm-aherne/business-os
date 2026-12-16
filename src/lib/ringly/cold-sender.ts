import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ZohoError } from "@/lib/integrations/zoho";
import { OPENINBOX_MAX, OpenInboxError, openInboxMessages, openInboxText } from "@/lib/integrations/openinbox";
import { listZohoMailboxes, zohoFor, zohoTokenFor, zohoUsable, type ZohoMailbox } from "@/lib/integrations/zoho-account";
import { zohoMailHost } from "@/lib/integrations/zoho";
import { zohoSender, type ZohoSender } from "@/lib/integrations/zoho-send";
import { businessDeps } from "./accounts";
import { MAIN_SENDER } from "./config";
import { UserError } from "./core";
import { SEQUENCES, render, type Offer } from "./cold-scripts";
import { MIN_GAP_MS, TC, candidates, domainOf, dublin, dueStep, inWindow, isBounce, warmupCap, warmupDay } from "./cold-leads";
import { classifyReply_, TRADE_SHEET_ID } from "./ported";

/*
 * Ringly's cold email from ringly.ie Zoho mailboxes (7 Dec 2026). The one place Ringly Manager sends email on its own.
 *
 * A tick (/api/cron/cold-email, from GitHub Actions) does, for each mailbox (one that's switched off only gets step 1,
 * so a reply that came while it was off still stops that lead's follow-ups when it's switched back on):
 *   1. reads its replies, from OpenInbox (where ringly.ie mail arrives since 9 Dec 2026) and its Zoho Inbox (Zoho's own
 *      bounce notices, and anything from before): replies stop the sequence (and are sorted into interested / not interested / replied),
 *      bounces mark the address bounced; more than 5% bounced over the last 7 days switches the mailbox off. If either
 *      place can't be read, nothing is sent this tick: a reply could be sitting there unseen;
 *   2. inside weekdays 09:30–16:30 Dublin, at most ONE email, and only if the mailbox is under today's limit
 *      (warm-up: 5, 10, 15 a day over three weeks, then its own limit) and 12 minutes have passed since its last one:
 *      a follow-up that's due (step 2 on day 3, step 3 on day 10, as replies in the same thread), else the next free
 *      Master Leads row (column L empty), whose column L it then writes so no Gmail copy emails the same business.
 * A lead is claimed in cold_sends before anything is sent (one row per address), so two ticks can't email it twice.
 */

const TAB = "Master Leads";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

export type ColdSender = {
  email: string;
  displayName: string;
  sendingOn: boolean;
  dailyCap: number;
  warmupStart: string;
  pausedReason: string | null;
  mailbox: ZohoMailbox | null;
};

export type ColdSendRow = {
  id: string;
  sender: string;
  lead_email: string;
  lead_domain: string;
  business_name: string;
  first_name: string;
  niche: string;
  location: string;
  hook: string;
  offer: Offer;
  sheet_row: number | null;
  step: number;
  subject: string;
  first_message_id: string | null;
  first_sent_at: string;
  last_sent_at: string;
  status: string;
  reply_at: string | null;
  reply_snippet: string | null;
};

export async function listColdSenders(db: SupabaseClient, businessId: string): Promise<ColdSender[]> {
  const [{ data, error }, boxes] = await Promise.all([
    db.from("cold_senders").select("*").eq("business_id", businessId).order("created_at"),
    listZohoMailboxes(db, businessId),
  ]);
  if (error) throw new Error(`Couldn't read the cold email senders: ${error.message}`);
  return (data ?? []).map((r) => ({
    email: r.email,
    displayName: r.display_name,
    sendingOn: r.sending_on,
    dailyCap: r.daily_cap,
    warmupStart: r.warmup_start,
    pausedReason: r.paused_reason,
    mailbox: boxes.find((b) => b.email === r.email) ?? null,
  }));
}

/* ---- Master Leads (read with the main Gmail account's Google key) ---- */

type Sheet = { rows(): Promise<unknown[][]>; cell(row: number): Promise<string>; mark(row: number, text: string): Promise<void> };

function masterLeads(db: SupabaseClient, businessId: string): Sheet {
  const token = () => businessDeps(db, businessId).token(MAIN_SENDER);
  const range = (a1: string) => encodeURIComponent(`'${TAB}'!${a1}`);
  const L = String.fromCharCode(65 + TC.ringly);
  async function g(url: string, init: RequestInit = {}) {
    const res = await fetch(url, { ...init, headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json" }, signal: AbortSignal.timeout(20_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Master Leads: ${data.error?.message ?? res.status}`);
    return data;
  }
  let cached: unknown[][] | null = null;
  return {
    async rows() {
      cached ??= ((await g(`${SHEETS}/${TRADE_SHEET_ID}/values/${range("A2:O")}?valueRenderOption=UNFORMATTED_VALUE`)).values ?? []) as unknown[][];
      return cached;
    },
    async cell(row) {
      const v = (await g(`${SHEETS}/${TRADE_SHEET_ID}/values/${range(`${L}${row}`)}`)).values;
      return String(v?.[0]?.[0] ?? "").trim();
    },
    async mark(row, text) {
      await g(`${SHEETS}/${TRADE_SHEET_ID}/values/${range(`${L}${row}`)}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [[text]] }) });
    },
  };
}

/* ---- one tick ---- */

export type TickResult = { sender: string; did: string };

const STATUS_FOR: Record<string, string> = { yes: "interested", no: "not_interested", maybe: "replied" };

/** One received email, from OpenInbox or Zoho; `content` reads its whole body when the preview isn't enough. */
export type ReplyMail = { fromEmail: string | null; subject: string | null; summary: string | null; receivedAt: string; content: () => Promise<string> };

/** OpenInbox is read at least this far back, and further when a lead still waiting on a follow-up is older. */
const REPLY_LOOKBACK_MS = 21 * 864e5;

/**
 * The mailbox's received mail from both places, deleted OpenInbox mail included. One place failing doesn't lose the
 * other's replies, but `problem` is set and nothing may be sent: someone who already replied could get a follow-up.
 */
async function receivedMail(db: SupabaseClient, businessId: string, s: ColdSender, sends: ColdSendRow[], now: number) {
  const waiting = sends.filter((x) => x.status === "active").map((x) => Date.parse(x.first_sent_at));
  const since = Math.min(now - REPLY_LOOKBACK_MS, ...waiting);
  const openInbox = async (): Promise<ReplyMail[]> =>
    (await openInboxMessages({ to: [s.email], since, limit: OPENINBOX_MAX, trash: true })).map((x) => ({
      fromEmail: x.fromEmail,
      subject: x.subject,
      summary: x.snippet,
      receivedAt: x.receivedAt,
      content: () => openInboxText(x.id),
    }));
  const zohoInbox = async (): Promise<ReplyMail[]> => {
    const m = s.mailbox;
    if (!m || !zohoUsable(m)) return [];
    const read = zohoFor(db, businessId, m);
    return (await read.inbox(m.accountId, m.inboxFolderId, 100)).map((x) => ({
      fromEmail: x.fromEmail,
      subject: x.subject,
      summary: x.summary,
      receivedAt: x.receivedAt,
      content: () => read.content(m.accountId, x.folderId, x.messageId),
    }));
  };
  const [open, zoho] = await Promise.allSettled([openInbox(), zohoInbox()]);
  const openMail = open.status === "fulfilled" ? open.value : [];
  const zohoMail = zoho.status === "fulfilled" ? zoho.value : [];
  let problem: Error | null = null;
  // Zoho's own error goes first: an expired key also switches the mailbox off.
  if (zoho.status === "rejected") problem = zoho.reason as Error;
  else if (open.status === "rejected") problem = open.reason as Error;
  else if (openMail.length >= OPENINBOX_MAX) problem = new OpenInboxError(`OpenInbox has over ${OPENINBOX_MAX} emails to check, so older replies could be missed.`);
  return { mail: [...openMail, ...zohoMail], problem, read: `Read ${openMail.length} emails from OpenInbox and ${zohoMail.length} from Zoho.` };
}

/** Reads the mailbox's received mail for replies and bounces to its cold emails. Returns what changed (`dry`: saves nothing). */
export async function readReplies(db: SupabaseClient, s: Pick<ColdSender, "email">, sends: ColdSendRow[], inbox: ReplyMail[], dry?: boolean): Promise<string[]> {
  const open = sends.filter((x) => x.status === "active" || x.status === "done");
  if (!open.length) return [];
  const byEmail = new Map(open.map((x) => [x.lead_email, x]));
  const byDomain = new Map(open.filter((x) => x.lead_domain).map((x) => [x.lead_domain, x]));
  const notes: string[] = [];
  for (const m of inbox) {
    const from = m.fromEmail ?? "";
    if (isBounce(from, m.subject)) {
      // The bounced address is in the body, not the sender line.
      let text = `${m.subject ?? ""} ${m.summary ?? ""}`;
      if (!open.some((x) => text.toLowerCase().includes(x.lead_email))) {
        text = await m.content().catch(() => text);
      }
      const hit = open.find((x) => text.toLowerCase().includes(x.lead_email) && Date.parse(m.receivedAt) > Date.parse(x.first_sent_at));
      if (hit && hit.status !== "bounced") {
        if (!dry) await db.from("cold_sends").update({ status: "bounced", reply_at: m.receivedAt }).eq("id", hit.id);
        hit.status = "bounced";
        notes.push(`${hit.lead_email} bounced`);
      }
      continue;
    }
    const send = byEmail.get(from) ?? byDomain.get(domainOf(from));
    if (!send || send.reply_at || Date.parse(m.receivedAt) <= Date.parse(send.first_sent_at)) continue;
    const kind = classifyReply_(m.summary ?? "", m.subject ?? "", false);
    if (kind === "auto") continue; // out of office: the sequence carries on
    const status = STATUS_FOR[kind] ?? "replied";
    if (!dry) await db.from("cold_sends").update({ status, reply_at: m.receivedAt, reply_snippet: (m.summary ?? "").slice(0, 500) }).eq("id", send.id);
    send.status = status;
    send.reply_at = m.receivedAt;
    notes.push(`${send.business_name} replied (${status.replace("_", " ")})`);
  }
  return notes;
}

/** Switches a mailbox off when more than 5% of its last 7 days' emails bounced (at least 10 sent). */
async function bounceGuard(db: SupabaseClient, businessId: string, s: ColdSender, sends: ColdSendRow[], now: number, dry?: boolean): Promise<string | null> {
  const week = sends.filter((x) => Date.parse(x.first_sent_at) > now - 7 * 864e5);
  const bounced = week.filter((x) => x.status === "bounced").length;
  if (week.length < 10 || bounced / week.length <= 0.05) return null;
  const why = `Switched off: ${bounced} of the last ${week.length} emails bounced (over 5%). Clean the list, then switch it back on.`;
  if (!dry) await db.from("cold_senders").update({ sending_on: false, paused_reason: why }).eq("business_id", businessId).eq("email", s.email);
  return why;
}

export async function coldTick(db: SupabaseClient, businessId: string, opts: { now?: number; dry?: boolean } = {}): Promise<TickResult[]> {
  const now = opts.now ?? Date.now();
  const today = dublin(now).day;
  const senders = await listColdSenders(db, businessId);
  if (!senders.length) return [];
  const sheet = masterLeads(db, businessId);
  const { data: allSends, error } = await db.from("cold_sends").select("*").eq("business_id", businessId);
  if (error) throw new Error(`Couldn't read cold_sends: ${error.message}`);
  const sends = (allSends ?? []) as ColdSendRow[];
  const taken = { emails: new Set(sends.map((x) => x.lead_email)), domains: new Set(sends.map((x) => x.lead_domain).filter(Boolean)) };
  const out: TickResult[] = [];

  for (const s of senders) {
    const say = (did: string) => out.push({ sender: s.email, did });
    const m = s.mailbox;
    const mine = sends.filter((x) => x.sender === s.email);
    try {
      const got = await receivedMail(db, businessId, s, mine, now);
      if (opts.dry) say(got.read);
      (await readReplies(db, s, mine, got.mail, opts.dry)).forEach((n) => say(opts.dry ? `Would record: ${n}. No more emails to them.` : n));
      if (!s.sendingOn) {
        if (got.problem) say(`Couldn't read every reply: ${got.problem.message}`);
        say("Switched off: not sending.");
        continue;
      }
      if (!m || !zohoUsable(m) || !m.canSend) {
        say("Not connected as a sender: reconnect it in Accounts.");
        continue;
      }
      if (got.problem) throw got.problem;
      const paused = await bounceGuard(db, businessId, s, mine, now, opts.dry);
      if (paused) { say(paused); continue; }

      if (!inWindow(now)) { say("Outside the sending window (weekdays 09:30–16:30)."); continue; }
      const sentToday = mine.filter((x) => dublin(x.last_sent_at).day === today).length;
      const cap = warmupCap(s.warmupStart, today, s.dailyCap);
      if (sentToday >= cap) { say(`Done for today: ${sentToday} of ${cap}.`); continue; }
      const last = Math.max(0, ...mine.map((x) => Date.parse(x.last_sent_at)));
      if (now - last < MIN_GAP_MS) { say("Waiting: sent one less than 12 minutes ago."); continue; }

      const mail = senderFor(db, businessId, m);

      // Follow-ups first: they're the ones most likely to get a reply.
      const due = mine.map((x) => ({ x, step: dueStep(x, now) })).find((d) => d.step);
      if (due?.step) {
        say(await followUp(db, s, mail, due.x, due.step, now, opts.dry));
        continue;
      }
      say(await firstEmail(db, businessId, s, mail, sheet, taken, now, today, opts.dry));
    } catch (e) {
      const msg = e instanceof ZohoError ? e.message : (e as Error).message;
      say(`Stopped: ${msg}`);
      if (!opts.dry && e instanceof ZohoError && (e.kind === "expired" || e.kind === "permission")) {
        await db.from("cold_senders").update({ sending_on: false, paused_reason: msg }).eq("business_id", businessId).eq("email", s.email);
      }
    }
  }
  return out;
}

const senderFor = (db: SupabaseClient, businessId: string, m: ZohoMailbox) =>
  zohoSender({ mailHost: zohoMailHost(m.accountsServer), accountId: m.accountId, fromAddress: m.email, ...zohoTokenFor(db, businessId, m) });

/**
 * Sends step 2 as a reply in the first email's thread. If Zoho won't reply (the original isn't found, or the reply call
 * is refused), it sends it as a new email with "Re:" instead, so one awkward lead never blocks the mailbox.
 */
async function sendFollowUp(mail: ZohoSender, original: string | null, to: string, subject: string, body: string): Promise<"thread" | "new"> {
  if (original) {
    try {
      await mail.reply(original, to, subject, body);
      return "thread";
    } catch (e) {
      if (e instanceof ZohoError && (e.kind === "expired" || e.kind === "permission")) throw e;
    }
  }
  await mail.send(to, subject, body);
  return "new";
}

const leadOf = (x: ColdSendRow) => ({ business: x.business_name, name: x.first_name, niche: x.niche, location: x.location, hook: x.hook });

async function followUp(db: SupabaseClient, s: ColdSender, mail: ZohoSender, x: ColdSendRow, step: 2 | 3, now: number, dry?: boolean): Promise<string> {
  const tpl = SEQUENCES[x.offer][step - 1];
  const { body } = render(tpl, leadOf(x), s.displayName);
  const subject = /^re:/i.test(x.subject) ? x.subject : `Re: ${x.subject}`;
  if (dry) return `Would send step ${step} to ${x.business_name} <${x.lead_email}>:\n${body}`;
  // Claim the step first, so a second tick running at the same time can't send it too.
  const stamp = new Date(now).toISOString();
  const { data: claimed } = await db
    .from("cold_sends")
    .update({ step, last_sent_at: stamp, ...(step === 3 ? { status: "done" } : {}) })
    .eq("id", x.id)
    .eq("step", step - 1)
    .eq("status", "active")
    .select("id");
  if (!claimed?.length) return `Skipped ${x.business_name}: already handled.`;
  try {
    const original = x.first_message_id ?? (await mail.findSent(x.lead_email, x.subject).catch(() => null));
    await sendFollowUp(mail, original, x.lead_email, subject, body);
    if (original && !x.first_message_id) await db.from("cold_sends").update({ first_message_id: original }).eq("id", x.id);
  } catch (e) {
    await db.from("cold_sends").update({ step: x.step, last_sent_at: x.last_sent_at, status: "active" }).eq("id", x.id);
    throw e;
  }
  x.step = step;
  x.last_sent_at = stamp;
  return `Sent step ${step} to ${x.business_name} <${x.lead_email}>.`;
}

async function firstEmail(
  db: SupabaseClient,
  businessId: string,
  s: ColdSender,
  mail: ZohoSender,
  sheet: Sheet,
  taken: { emails: Set<string>; domains: Set<string> },
  now: number,
  today: string,
  dry?: boolean,
): Promise<string> {
  const pool = candidates(await sheet.rows(), taken, ["ringly.ie"]);
  if (!pool.length) return "No free leads left in Master Leads (column L is filled on every row with an email).";
  for (const c of pool.slice(0, 5)) {
    const tpl = SEQUENCES[c.offer][0];
    const { subject, body } = render(tpl, c, s.displayName);
    if (dry) return `Would send the first email to ${c.business} <${c.email}> (row ${c.row}, ${c.offer}):\nSubject: ${subject}\n\n${body}\n\n(${pool.length} free leads)`;
    // Claim the address, then make sure no Gmail copy took the row since the sheet was read.
    const stamp = new Date(now).toISOString();
    const { data: row, error } = await db
      .from("cold_sends")
      .insert({
        business_id: businessId, sender: s.email, lead_email: c.email, lead_domain: c.domain, business_name: c.business, first_name: c.name,
        niche: c.niche, location: c.location, hook: c.hook, offer: c.offer, sheet_row: c.row, step: 1, subject, first_sent_at: stamp, last_sent_at: stamp,
      })
      .select("id")
      .single();
    taken.emails.add(c.email);
    if (c.domain) taken.domains.add(c.domain);
    if (error || !row) continue; // another sender claimed it a moment ago
    if (await sheet.cell(c.row)) {
      await db.from("cold_sends").delete().eq("id", row.id);
      continue;
    }
    try {
      await mail.send(c.email, subject, body);
    } catch (e) {
      await db.from("cold_sends").delete().eq("id", row.id);
      throw e;
    }
    await sheet.mark(c.row, `Sent ${today} (Zoho ${s.email}, v7 ${c.offer})`).catch(() => undefined);
    return `Sent the first email to ${c.business} <${c.email}> (${c.offer}).`;
  }
  return "The next leads were all taken by another account just now; trying again next tick.";
}

/**
 * "Send a test": the first email and its step 2, to an address of yours, through the same calls a real lead gets.
 * Checks Zoho lets this mailbox send by API, that the email shows up in Sent, and whether step 2 threads.
 */
export async function coldTestSend(db: SupabaseClient, businessId: string, email: string, to: string): Promise<string> {
  const s = (await listColdSenders(db, businessId)).find((x) => x.email === email.toLowerCase());
  if (!s?.mailbox || !zohoUsable(s.mailbox) || !s.mailbox.canSend) throw new UserError("Connect this mailbox as a sender first.");
  const target = to.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(target)) throw new UserError("Give an address to send the test to.");
  const mail = senderFor(db, businessId, s.mailbox);
  const lead = { business: "Test Clinic", name: "", niche: "Physio", location: "Cork", hook: "" };
  const first = render(SEQUENCES.receptionist[0], lead, s.displayName);
  const subject = `[Test] ${first.subject}`;
  try {
    await mail.send(target, subject, first.body);
  } catch (e) {
    throw new UserError(`Zoho wouldn't send: ${(e as Error).message}`);
  }
  await new Promise((r) => setTimeout(r, 4000));
  const original = await mail.findSent(target, subject).catch(() => null);
  const second = render(SEQUENCES.receptionist[1], lead, s.displayName);
  const how = await sendFollowUp(mail, original, target, `Re: ${subject}`, second.body).catch((e: Error) => {
    throw new UserError(`The first email went, but step 2 failed: ${e.message}`);
  });
  return how === "thread"
    ? `Sent two test emails to ${target}. The second should sit in the same thread as the first. Check they arrived (and not in spam).`
    : `Sent two test emails to ${target}. The second went as a new email with "Re:" (Zoho wouldn't reply in the thread), which is fine. Check they arrived (and not in spam).`;
}

/* ---- for the Accounts tab ---- */

export type ColdSenderView = {
  email: string;
  displayName: string;
  sendingOn: boolean;
  dailyCap: number;
  pausedReason: string | null;
  connected: boolean;
  canSend: boolean;
  lastError: string | null;
  warmupDay: number;
  capToday: number;
  sentToday: number;
  totals: { sent: number; replied: number; interested: number; notInterested: number; bounced: number; followUpsDue: number };
};

export type ColdOverview = {
  senders: ColdSenderView[];
  freeLeads: number | null;
  freeLeadsError: string | null;
  byOffer: { offer: Offer; sent: number; replied: number; interested: number; bounced: number }[];
  byStep: { step: number; sent: number; replies: number }[];
  recent: { business: string; email: string; sender: string; status: string; step: number; at: string; snippet: string | null }[];
  inWindow: boolean;
};

export async function coldOverview(db: SupabaseClient, businessId: string): Promise<ColdOverview> {
  const now = Date.now();
  const today = dublin(now).day;
  const [senders, { data }] = await Promise.all([listColdSenders(db, businessId), db.from("cold_sends").select("*").eq("business_id", businessId)]);
  const sends = (data ?? []) as ColdSendRow[];
  const replied = (x: ColdSendRow) => ["replied", "interested", "not_interested"].includes(x.status);
  let freeLeads: number | null = null;
  let freeLeadsError: string | null = null;
  try {
    const taken = { emails: new Set(sends.map((x) => x.lead_email)), domains: new Set(sends.map((x) => x.lead_domain).filter(Boolean)) };
    freeLeads = candidates(await masterLeads(db, businessId).rows(), taken, ["ringly.ie"]).length;
  } catch (e) {
    freeLeadsError = (e as Error).message;
  }
  // Which step got the reply: the last one sent before it.
  const byStep = [1, 2, 3].map((step) => ({
    step,
    sent: sends.filter((x) => x.step >= step).length,
    replies: sends.filter((x) => replied(x) && x.step === step).length,
  }));
  return {
    senders: senders.map((s) => {
      const mine = sends.filter((x) => x.sender === s.email);
      return {
        email: s.email,
        displayName: s.displayName,
        sendingOn: s.sendingOn,
        dailyCap: s.dailyCap,
        pausedReason: s.pausedReason,
        connected: !!s.mailbox && zohoUsable(s.mailbox),
        canSend: !!s.mailbox?.canSend,
        lastError: s.mailbox?.lastError ?? null,
        warmupDay: warmupDay(s.warmupStart, today),
        capToday: warmupCap(s.warmupStart, today, s.dailyCap),
        sentToday: mine.filter((x) => dublin(x.last_sent_at).day === today).length,
        totals: {
          sent: mine.length,
          replied: mine.filter(replied).length,
          interested: mine.filter((x) => x.status === "interested").length,
          notInterested: mine.filter((x) => x.status === "not_interested").length,
          bounced: mine.filter((x) => x.status === "bounced").length,
          followUpsDue: mine.filter((x) => dueStep(x, now)).length,
        },
      };
    }),
    freeLeads,
    freeLeadsError,
    byOffer: (["receptionist", "dental", "ads"] as Offer[]).map((offer) => {
      const o = sends.filter((x) => x.offer === offer);
      return { offer, sent: o.length, replied: o.filter(replied).length, interested: o.filter((x) => x.status === "interested").length, bounced: o.filter((x) => x.status === "bounced").length };
    }),
    byStep,
    recent: sends
      .slice()
      .sort((a, b) => Date.parse(b.reply_at ?? b.last_sent_at) - Date.parse(a.reply_at ?? a.last_sent_at))
      .slice(0, 25)
      .map((x) => ({ business: x.business_name, email: x.lead_email, sender: x.sender, status: x.status, step: x.step, at: x.reply_at ?? x.last_sent_at, snippet: x.reply_snippet })),
    inWindow: inWindow(now),
  };
}

export async function updateColdSender(
  db: SupabaseClient,
  businessId: string,
  email: string,
  patch: { sendingOn?: boolean; dailyCap?: number; displayName?: string },
): Promise<void> {
  const row: Record<string, unknown> = {};
  if (typeof patch.sendingOn === "boolean") {
    row.sending_on = patch.sendingOn;
    if (patch.sendingOn) row.paused_reason = null;
  }
  if (patch.dailyCap !== undefined) {
    const n = Math.round(Number(patch.dailyCap));
    if (!Number.isFinite(n) || n < 1 || n > 40) throw new UserError("The daily limit must be between 1 and 40.");
    row.daily_cap = n;
  }
  if (patch.displayName !== undefined) {
    const name = String(patch.displayName).trim().slice(0, 80);
    if (!name) throw new UserError("Give the sender a name.");
    row.display_name = name;
  }
  if (!Object.keys(row).length) return;
  const { data, error } = await db.from("cold_senders").update(row).eq("business_id", businessId).eq("email", email.toLowerCase()).select("email");
  if (error) throw new Error(error.message);
  if (!data?.length) throw new UserError("That isn't one of the Zoho senders.");
}

/** Takes a mailbox off the sender list (its history stays). The Zoho connection is kept for the Inbox. */
export async function removeColdSender(db: SupabaseClient, businessId: string, email: string): Promise<void> {
  const { error } = await db.from("cold_senders").delete().eq("business_id", businessId).eq("email", email.toLowerCase());
  if (error) throw new Error(error.message);
}

/** Stops a lead's sequence by hand (e.g. they replied by phone). */
export async function stopColdLead(db: SupabaseClient, businessId: string, leadEmail: string): Promise<void> {
  const { error } = await db.from("cold_sends").update({ status: "stopped" }).eq("business_id", businessId).eq("lead_email", leadEmail.toLowerCase()).in("status", ["active"]);
  if (error) throw new Error(error.message);
}
