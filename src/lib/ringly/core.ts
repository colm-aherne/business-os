/* eslint-disable @typescript-eslint/no-explicit-any */
/* Ringly outreach: the dashboard's server side, ported from ringly-outreach/netlify/lib/dashboard.mts with only the
 * imports changed and the Netlify routing removed (Business OS routes live in src/app/api/outreach). Keep the two in
 * step: the logic mirrors the Apps Script copies that still do the sending.
 *
 * Nothing here can send email: there is no call to Gmail's send endpoints (test/ringly/core.test.mjs checks that). */
import "server-only";
import { SENDERS } from "./config";
import {
  BLOCKED, MANUAL_STATUSES, MARKER, NICHE, PLACEHOLDER, SETTINGS_MAX_PER_DAY, SETTINGS_TAB, STATUS_FOR_REPLY, TRADE_SHEET_ID,
  addr_, applyRows_, classifyReply_, cleanSettings_, cleanSnippet_, daysText_, displayName_, fromSubject_, guessNiche_, hhmm_,
  settingsDefaults_, settingsRows_, splitAddresses_, stripQuoted_,
} from "./ported";

export type Deps = {
  token(email: string): Promise<string>;
  cache: { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };
};

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE = "https://www.googleapis.com/drive/v3/files";

const TABLES: Record<string, string[]> = {
  Outreach: ["threadId", "email", "business", "contact", "niche", "location", "subject", "sent", "script", "status", "manual", "followUp", "notes",
    "lastReplyDate", "lastReplyFrom", "lastReplySnippet", "lastReplyId", "updated", "replyType", "snoozed"],
  Leads: ["id", "added", "business", "name", "email", "emailType", "phone", "niche", "location", "hook", "score", "signals", "sourceUrl", "templateId", "script"],
  Templates: ["id", "name", "subject", "body"],
  Meta: ["key", "value"],
};
const EDITABLE = ["status", "followUp", "notes", "contact", "niche", "snoozed"];
const STATUSES = ["Sent", "Replied", "Interested", "Call booked", "Won", "Not interested", "Bounced"];
const SYNC_BUDGET_MS = 6000, MAX_THREADS = 300;

/* ---------------- small helpers ---------------- */
const TZ = "Europe/Dublin";
const STAMP = new Intl.DateTimeFormat("sv-SE", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const iso = (d: Date | number) => STAMP.format(new Date(d)).replace(" ", "T");
const day = (d: Date | number) => iso(d).slice(0, 10);
const addDays = (s: string, n: number) => new Date(Date.parse(s + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const col = (n: number) => { let s = ""; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const q = encodeURIComponent;

export class UserError extends Error {}

async function mapLimit<T, R>(list: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const k = i++; out[k] = await fn(list[k]); }
  }));
  return out;
}

/* ringly-divergence:start
 * Gentler on Gmail than Ringly's dashboard.mts, because Business OS syncs every connected account from one place and
 * shares the Google project's per-user quota ("Units per minute per user") with the Netlify dashboard. Changes:
 *   - at most 4 Google calls in flight per account (the callers still ask for 10 at a time; the extras wait here);
 *   - when Google says slow down (429, 503, or a 403 rate-limit), wait as long as it asks (Retry-After) or back off
 *     1s, 2s, 4s, up to 3 retries, instead of a single 600ms retry; a dropped connection is retried the same way;
 *   - Gmail reads of one draft or one thread are remembered for a short while (see FRESH_FOR), and two identical reads
 *     at once share one call, so reloading the page doesn't fetch every draft again. Any change made through an
 *     account forgets that account's remembered reads.
 * A Google API call. Turns the common set-up failures into something readable. */
const PER_ACCOUNT = 4, RETRIES = 3, REMEMBER_MAX = 5000;
const FRESH_FOR: [RegExp, number][] = [
  [/\/gmail\/v1\/users\/me\/drafts\/[^/?]+\?format=full$/, 10 * 60e3], // a draft as the queue shows it
  [/\/gmail\/v1\/users\/me\/threads\/[^/?]+\?format=minimal$/, 5 * 60e3], // how many messages a draft's thread has
  [/\/gmail\/v1\/users\/me\/threads\/[^/?]+\?format=full$/, 60e3], // a conversation
];
const remembered = new Map<string, { at: number; data: Promise<any> }>();
export function forgetGoogleReads() { remembered.clear(); }
async function g(token: string, url: string, init: RequestInit = {}): Promise<any> {
  if ((init.method || "GET") !== "GET") {
    for (const k of remembered.keys()) if (k.startsWith(token + " ")) remembered.delete(k);
    return call(token, url, init);
  }
  if (!url.includes("gmail.googleapis.com")) return call(token, url, init);
  const key = token + " " + url, ttl = FRESH_FOR.find(([re]) => re.test(url))?.[1] ?? 0, hit = remembered.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  if (hit?.at === Infinity) return hit.data; // the same read is already on its way
  const data = call(token, url, init);
  remembered.set(key, { at: Infinity, data });
  data.then(
    () => { if (ttl && remembered.get(key)?.data === data) remembered.set(key, { at: Date.now(), data }); else if (remembered.get(key)?.data === data) remembered.delete(key); },
    () => { if (remembered.get(key)?.data === data) remembered.delete(key); },
  );
  if (remembered.size > REMEMBER_MAX) for (const k of [...remembered.keys()].slice(0, remembered.size - REMEMBER_MAX)) remembered.delete(k);
  return data;
}
const lanes = new Map<string, { busy: number; queue: (() => void)[] }>();
async function inLane<T>(token: string, fn: () => Promise<T>): Promise<T> {
  const lane = lanes.get(token) ?? { busy: 0, queue: [] };
  lanes.set(token, lane);
  if (lane.busy >= PER_ACCOUNT) await new Promise<void>((r) => lane.queue.push(r));
  else lane.busy++;
  try { return await fn(); } finally {
    const next = lane.queue.shift();
    if (next) next(); else if (--lane.busy === 0) lanes.delete(token);
  }
}
const slowDown = (status: number, data: any) =>
  status === 429 || status === 503 || (status === 403 && /rate ?limit|quota/i.test(JSON.stringify(data.error || "")));
const backOff = (tries: number, asked = NaN) =>
  new Promise((r) => setTimeout(r, Number.isFinite(asked) && asked > 0 ? Math.min(asked * 1000, 8000) : 1000 * 2 ** tries + Math.random() * 250));
async function call(token: string, url: string, init: RequestInit, tries = 0): Promise<any> {
  let res: Response;
  try {
    res = await inLane(token, () => fetch(url, { ...init, headers: { authorization: "Bearer " + token, ...(init.body ? { "content-type": "application/json" } : {}) } }));
  } catch (e) {
    // "fetch failed": the connection dropped before Google answered. Reads are safe to repeat; a change might have landed.
    if (tries >= RETRIES || (init.method || "GET") !== "GET") throw e;
    await backOff(tries);
    return call(token, url, init, tries + 1);
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (slowDown(res.status, data) && tries < RETRIES) {
    await backOff(tries, Number(res.headers.get("retry-after")));
    return call(token, url, init, tries + 1);
  }
  if (res.ok) return data;
  const msg = String(data.error?.message || "Google answered " + res.status);
  const off = msg.match(/(Google \w+(?: \w+)? API|Gmail API) has not been used|(Google \w+(?: \w+)? API|Gmail API)[^.]* is disabled/);
  const e: any = new Error(off ? "Turn on the " + (off[1] || off[2]) + " for the Ringly app in Google Cloud (APIs & Services → Library)." : msg);
  e.status = res.status;
  throw e;
}
/* ringly-divergence:end */

/* Thread ids belong to one mailbox, so the page gets "<sender number>_<id>" and sends it back unchanged. */
const pack = (email: string, id: string) => SENDERS.indexOf(email) + "_" + id;
function unpack(id: unknown): { email: string; raw: string } {
  const m = String(id || "").match(/^(\d+)_([A-Za-z0-9-]+)$/);
  const email = m && SENDERS[Number(m[1])];
  if (!m || !email) throw new UserError("That id isn't recognised. Reload the dashboard.");
  return { email, raw: m[2] };
}

/* ---------------- Gmail ---------------- */
type Msg = { id: string; threadId: string; from: string; to: string; cc: string; bcc: string; subject: string; date: number; body: string; draft: boolean; auto: boolean; headers: Record<string, string> };

const unb64 = (s: string) => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const fromHtml = (h: string) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/[ \t]+\n/g, "\n");

function findPart(p: any, mime: string): string | null {
  if (!p) return null;
  if (p.mimeType === mime && p.body?.data) return unb64(p.body.data);
  for (const c of p.parts || []) { const r = findPart(c, mime); if (r !== null) return r; }
  return null;
}

export function parseMessage(m: any): Msg {
  const h: Record<string, string> = {};
  for (const x of m.payload?.headers || []) h[String(x.name).toLowerCase()] = String(x.value);
  const plain = findPart(m.payload, "text/plain"), html = plain === null ? findPart(m.payload, "text/html") : null;
  const as = String(h["auto-submitted"] || "").trim().toLowerCase();
  return {
    id: m.id, threadId: m.threadId, from: h.from || "", to: h.to || "", cc: h.cc || "", bcc: h.bcc || "", subject: h.subject || "",
    date: Number(m.internalDate) || 0, body: plain ?? (html ? fromHtml(html) : ""), draft: (m.labelIds || []).includes("DRAFT"),
    auto: (!!as && as !== "no") || !!h["x-autoreply"] || !!h["x-autorespond"] || /auto_reply/i.test(h.precedence || ""), headers: h,
  };
}

async function listThreads(token: string, query: string, limit: number): Promise<string[]> {
  const ids: string[] = [];
  let page = "";
  do {
    const d = await g(token, `${GMAIL}/threads?maxResults=100&q=${q(query)}${page ? "&pageToken=" + q(page) : ""}`);
    for (const t of d.threads || []) ids.push(t.id);
    page = d.nextPageToken || "";
  } while (page && ids.length < limit);
  return ids.slice(0, limit);
}

const getThread = async (token: string, id: string): Promise<Msg[]> =>
  ((await g(token, `${GMAIL}/threads/${q(id)}?format=full`)).messages || []).map(parseMessage).sort((a: Msg, b: Msg) => a.date - b.date);

/* Every address that counts as this account (send-as aliases included). */
async function myAddresses(token: string, email: string): Promise<(a: string) => boolean> {
  const set = new Set([email]);
  try { for (const s of (await g(token, GMAIL + "/settings/sendAs")).sendAs || []) set.add(String(s.sendAsEmail).toLowerCase()); } catch { /* the account's own address is enough */ }
  return (a) => set.has(String(a || "").trim().toLowerCase());
}

/* ringly-divergence:start
 * Differs from Ringly's dashboard.mts on purpose: since 16 Nov 2026 (commit 37d07a7, "WhatsApp instead of the phone
 * number") the bot ends with "message me on WhatsApp (link below)" and answers call requests with "Thanks, happy to talk
 * it through.", which the Netlify copy no longer recognises. Both the old and the new wording are matched here, so
 * older threads still read correctly. Since the 30 Nov 2026 pivot (ringly-outreach c87c6d6) the price and "yes" answers
 * open differently again ("Good question. It's €…", "Brilliant, thanks. What day and time suits you"); both are matched.
 * The bot's replies are logged only in Apps Script's own storage, which this can't read, so they're recognised by their fixed wording. */
const BOT_OPENERS = ["No problem at all, I'll come back to you then.", "Thanks, a quick call is the easiest way.", "Thanks, happy to talk it through.",
  "Good question. Building it and testing it costs you nothing", "Brilliant, thanks. I'll build it from your website",
  "Good question. It's €", "Brilliant, thanks. What day and time suits you",
  "Thanks for getting back to me, that's a fair question.", "Thanks for getting back to me. I'll reply properly shortly."];
const BOT_CONTACT = /ring me any time on|message me on WhatsApp \(link below\)/;
export const isBotReply = (body: string) => { const t = String(body || "").replace(/\s+/g, " "); return BOT_CONTACT.test(t) && BOT_OPENERS.some((o) => t.includes(o)); };
/* ringly-divergence:end */

/* ---------------- Sheets ---------------- */
async function dataSheet(deps: Deps, email: string, token: string, fresh = false): Promise<string> {
  const key = "sheet-" + email;
  if (!fresh) {
    const hit = await deps.cache.get(key);
    if (hit) return hit;
  }
  const query = "name='Ringly Outreach Data' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and 'me' in owners";
  /* Most recently changed first: an old copy left by an earlier project stops changing, the live one is rewritten at every sync. */
  const d = await g(token, `${DRIVE}?q=${q(query)}&orderBy=${q("modifiedTime desc")}&pageSize=5&fields=${q("files(id,name)")}`);
  const id = d.files?.[0]?.id;
  if (!id) throw new UserError("No \"Ringly Outreach Data\" sheet in this account yet. Open its Apps Script dashboard once to create it.");
  await deps.cache.set(key, id);
  return id;
}

async function readTables(token: string, sheet: string): Promise<Record<string, any[]>> {
  const names = Object.keys(TABLES);
  const ranges = names.map((n) => "ranges=" + q(`${n}!A2:${col(TABLES[n].length - 1)}`)).join("&");
  const d = await g(token, `${SHEETS}/${sheet}/values:batchGet?${ranges}&valueRenderOption=FORMATTED_VALUE`);
  const out: Record<string, any[]> = {};
  names.forEach((n, i) => {
    out[n] = (d.valueRanges?.[i]?.values || []).map((row: string[]) => Object.fromEntries(TABLES[n].map((c, k) => [c, row[k] ?? ""])));
  });
  return out;
}

const writeCells = (token: string, sheet: string, data: { range: string; values: string[][] }[]) =>
  g(token, `${SHEETS}/${sheet}/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });

const metaOf = (rows: any[]) => Object.fromEntries(rows.map((r) => [r.key, r.value]));

/* Runs fn on an account's data sheet; if the remembered sheet has gone, looks it up again once. */
async function withSheet<T>(deps: Deps, email: string, fn: (token: string, sheet: string) => Promise<T>): Promise<T> {
  const token = await deps.token(email);
  const sheet = await dataSheet(deps, email, token);
  try {
    return await fn(token, sheet);
  } catch (e: any) {
    if (e.status !== 404) throw e;
    await deps.cache.del("sheet-" + email);
    return fn(token, await dataSheet(deps, email, token, true));
  }
}

/* ---------------- what's newer in Gmail than the sheet ---------------- */
/* Same rules as sync_ and processThread_ in App.gs, but the result stays in memory. */
function applyThread(id: string, all: Msg[], c: { map: Record<string, any>; byEmail: Record<string, any>; leadByEmail: Record<string, any>; isMe: (a: string) => boolean }) {
  const msgs = all.filter((m) => !m.draft);
  if (!msgs.length) return;
  let r = c.map[id];
  const lastDate = iso(msgs[msgs.length - 1].date);
  if (r && r.updated && r.updated >= lastDate) return;
  if (!r) {
    const first = msgs.find((m) => c.isMe(addr_(m.from)));
    if (!first) return;
    const to = splitAddresses_(first.to);
    if (to.length !== 1 || c.isMe(to[0])) return;
    if (c.byEmail[to[0]] && c.byEmail[to[0]].threadId !== id) return; // already tracked under another thread
    const g2 = fromSubject_(first.subject, to[0]), lead = c.leadByEmail[to[0]], sent = day(first.date);
    r = { threadId: id, email: to[0], business: lead ? lead.business : g2.business, contact: lead ? lead.name || "" : "",
      niche: lead ? lead.niche : guessNiche_(first.subject + " " + to[0]), location: lead ? lead.location || "" : "",
      subject: first.subject, sent, script: lead && lead.script ? lead.script : g2.script, status: "Sent", manual: "", followUp: addDays(sent, 3), notes: "" };
    c.map[id] = r;
    c.byEmail[to[0]] = r;
  }
  for (const m of msgs) {
    const from = addr_(m.from);
    if (c.isMe(from)) continue;
    const d = iso(m.date);
    if (r.lastReplyDate && r.lastReplyDate >= d) continue;
    const bounce = /mailer-daemon|postmaster/.test(from);
    const text = bounce ? "" : cleanSnippet_(stripQuoted_(m.body).replace(/\s+/g, " "));
    const type = bounce ? "bounce" : classifyReply_(text, m.subject, m.auto);
    if (type === "auto" && r.replyType && r.replyType !== "auto") continue; // never let an auto-reply hide a real reply
    r.lastReplyDate = d; r.lastReplyFrom = displayName_(m.from); r.lastReplyId = m.id;
    r.lastReplySnippet = bounce ? "Bounced: this address could not be reached." : text.slice(0, 240);
    r.replyType = type;
    if (!r.manual) r.status = (STATUS_FOR_REPLY as Record<string, string>)[type];
  }
  r.updated = lastDate;
}

async function overlay(token: string, email: string, rows: any[], leads: any[], lastSync: string) {
  const t0 = Date.now(), isMe = await myAddresses(token, email);
  const map: Record<string, any> = {}, byEmail: Record<string, any> = {}, leadByEmail: Record<string, any> = {};
  for (const r of rows) { if (!r.threadId) continue; map[r.threadId] = r; if (r.email) byEmail[String(r.email).toLowerCase()] = r; }
  for (const l of leads) if (l.email) leadByEmail[String(l.email).toLowerCase()] = l;

  const synced = Date.parse(lastSync), oldest = Date.now() - 30 * 864e5;
  const after = Math.floor((Number.isFinite(synced) ? Math.max(synced - 2 * 36e5, oldest) : oldest) / 1000);
  const [sent, recent, bounces] = await Promise.all([
    listThreads(token, `in:sent ("no thanks" OR "won't email again") after:${after}`, MAX_THREADS),
    listThreads(token, `-from:me after:${after}`, MAX_THREADS),
    listThreads(token, `from:(mailer-daemon OR postmaster) after:${after}`, 50),
  ]);
  const ids = [...new Set([...sent, ...recent.filter((id) => map[id])])];
  let complete = sent.length < MAX_THREADS;
  await mapLimit(ids, 10, async (id) => {
    if (Date.now() - t0 > SYNC_BUDGET_MS) { complete = false; return; }
    applyThread(id, await getThread(token, id), { map, byEmail, leadByEmail, isMe });
  });
  /* A bounce that arrived in its own thread names the address only in its text. */
  await mapLimit(bounces.filter((id) => !map[id]), 5, async (id) => {
    if (Date.now() - t0 > SYNC_BUDGET_MS) { complete = false; return; }
    const first = (await getThread(token, id))[0];
    if (!first) return;
    const body = first.body.toLowerCase();
    for (const e of Object.keys(byEmail)) {
      const r = byEmail[e];
      if (body.includes(e) && r.status !== "Bounced" && !r.manual) {
        r.status = "Bounced"; r.replyType = "bounce"; r.lastReplyDate = iso(first.date); r.lastReplyFrom = addr_(first.from);
        r.lastReplySnippet = "Bounced: this address could not be reached."; r.lastReplyId = first.id;
      }
    }
  });
  return { rows: Object.values(map), complete };
}

/* ---------------- what the page asks for ---------------- */
export async function accountState(deps: Deps, email: string) {
  return withSheet(deps, email, async (token, sheet) => {
    const t = await readTables(token, sheet), meta = metaOf(t.Meta);
    const { rows, complete } = await overlay(token, email, t.Outreach, t.Leads, meta.lastSync || "");
    return {
      email, connected: true,
      outreach: rows.map((r) => ({ ...r, threadId: pack(email, r.threadId), account: email })),
      leads: t.Leads.map((l) => ({ ...l, account: email })),
      templates: t.Templates.filter((x) => x.id),
      templatesRev: String(meta.templatesRev || "0"),
      lastLeadRun: meta.lastLeadRun || "",
      lastSync: meta.lastSync || "",
      syncComplete: complete,
      sheetUrl: "https://docs.google.com/spreadsheets/d/" + sheet + "/edit",
    };
  });
}

/* A draft counts as outreach under the same rules as checkDraft_ in Code.gs, so the queue shows what the sender would really send. */
function checkDraft(m: Msg, isMe: (a: string) => boolean) {
  const to = splitAddresses_(m.to);
  if (to.length !== 1 || isMe(to[0]) || m.cc || m.bcc) return null;
  const subject = m.subject || "";
  if (!subject.trim() || /^RINGLY /.test(subject) || /^\s*(re|fwd?)\s*:/i.test(subject)) return null;
  if (!MARKER.test(m.body) || PLACEHOLDER.test(subject) || PLACEHOLDER.test(m.body) || BLOCKED.test(to[0])) return null;
  return { to: to[0], subject, body: m.body, date: m.date };
}

const threadSize = async (token: string, id: string) => ((await g(token, `${GMAIL}/threads/${q(id)}?format=minimal`)).messages || []).length;

export async function accountQueue(deps: Deps, email: string) {
  const token = await deps.token(email), isMe = await myAddresses(token, email);
  const ids: string[] = [];
  let page = "";
  do {
    const d = await g(token, `${GMAIL}/drafts?maxResults=200${page ? "&pageToken=" + q(page) : ""}`);
    for (const x of d.drafts || []) ids.push(x.id);
    page = d.nextPageToken || "";
  } while (page && ids.length < 600);
  const items = await mapLimit(ids, 10, async (id) => {
    const m = parseMessage((await g(token, `${GMAIL}/drafts/${q(id)}?format=full`)).message);
    const c = checkDraft(m, isMe);
    if (!c || (await threadSize(token, m.threadId)) > 1) return null; // a draft inside a conversation is a reply being written
    return { id: pack(email, id), account: email, to: c.to, subject: c.subject, body: c.body, at: c.date };
  });
  return items.filter(Boolean).sort((a: any, b: any) => a.at - b.at).map(({ at, ...x }: any) => ({ ...x, date: iso(at) }));
}

export async function conversation(deps: Deps, id: unknown) {
  const { email, raw } = unpack(id);
  const token = await deps.token(email), isMe = await myAddresses(token, email);
  return (await getThread(token, raw)).filter((m) => !m.draft).map((m) => {
    const mine = isMe(addr_(m.from)), body = stripQuoted_(m.body) || "(no text)";
    return { id: m.id, mine, bot: mine && isBotReply(body), from: displayName_(m.from), date: iso(m.date), body };
  });
}

/* A person's edit to one row. A thread sent since the last sync isn't in the sheet yet, so its row is added with the edit. */
export async function saveOutreach(deps: Deps, id: unknown, patch: any) {
  const { email, raw } = unpack(id);
  const keys = EDITABLE.filter((k) => patch && k in patch);
  if (!keys.length) throw new UserError("Nothing to save.");
  for (const k of keys) if (String(patch[k]).length > 5000) throw new UserError("That's too long to save.");
  if ("status" in (patch || {}) && !STATUSES.includes(patch.status)) throw new UserError("That status isn't recognised.");
  const set: Record<string, string> = Object.fromEntries(keys.map((k) => [k, String(patch[k] ?? "")]));
  if ("status" in set) set.manual = MANUAL_STATUSES.includes(set.status) ? "1" : "";
  const C = TABLES.Outreach;

  return withSheet(deps, email, async (token, sheet) => {
    const d = await g(token, `${SHEETS}/${sheet}/values/${q("Outreach!A2:A")}`);
    const at = (d.values || []).findIndex((r: string[]) => r[0] === raw);
    if (at >= 0) {
      await writeCells(token, sheet, Object.keys(set).map((k) => ({ range: `Outreach!${col(C.indexOf(k))}${at + 2}`, values: [[set[k]]] })));
      return { ok: true };
    }
    const t = await readTables(token, sheet);
    const { rows } = await overlay(token, email, t.Outreach, t.Leads, metaOf(t.Meta).lastSync || "");
    const row = rows.find((r) => r.threadId === raw);
    if (!row) throw new UserError("That conversation is no longer in the list.");
    Object.assign(row, set);
    await g(token, `${SHEETS}/${sheet}/values/${q("Outreach!A:A")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
      method: "POST", body: JSON.stringify({ values: [C.map((c) => String(row[c] ?? ""))] }),
    });
    return { ok: true };
  });
}

const STALE_SCRIPTS = "Your scripts were changed since this page loaded, so nothing was saved. Reload the dashboard and make your edit again.";
const rawMail = (to: string, subject: string, body: string) => Buffer.from(
  [`To: ${to}`, `Subject: ${subject}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", Buffer.from(body, "utf8").toString("base64")].join("\r\n"),
).toString("base64url");

/* Saves one script for one account, only if the page loaded the current version (saveScript in App.gs). */
export async function saveScript(deps: Deps, email: string, tpl: any, rev: unknown) {
  if (!SENDERS.includes(email)) throw new UserError("Not a sending account.");
  if (!tpl?.id) throw new UserError("No script to save.");
  return withSheet(deps, email, async (token, sheet) => {
    const t = await readTables(token, sheet), meta = metaOf(t.Meta);
    if (rev === undefined || rev === null || String(rev) !== String(meta.templatesRev || "0")) throw new UserError(STALE_SCRIPTS);
    const at = t.Templates.findIndex((x) => x.id === tpl.id);
    if (at < 0) throw new UserError(STALE_SCRIPTS);
    Object.assign(t.Templates[at], { name: String(tpl.name), subject: String(tpl.subject), body: String(tpl.body) });
    const next = String(Date.now()), metaAt = t.Meta.findIndex((m) => m.key === "templatesRev");
    await writeCells(token, sheet, [
      { range: `Templates!B${at + 2}:D${at + 2}`, values: [[String(tpl.name), String(tpl.subject), String(tpl.body)]] },
      { range: `Meta!A${(metaAt < 0 ? t.Meta.length : metaAt) + 2}:B${(metaAt < 0 ? t.Meta.length : metaAt) + 2}`, values: [["templatesRev", next]] },
    ]);
    /* The copy the outside lead finder reads: a draft to itself, which the sender always ignores (subject starts "RINGLY "). */
    try {
      for (const id of await listThreads(token, 'in:drafts subject:"RINGLY TEMPLATES"', 10)) await g(token, `${GMAIL}/threads/${q(id)}/trash`, { method: "POST" });
      await g(token, `${GMAIL}/drafts`, { method: "POST", body: JSON.stringify({ message: { raw: rawMail(email, "RINGLY TEMPLATES (used by the lead finder, do not send)", JSON.stringify(t.Templates)) } }) });
    } catch (e) {
      console.error("Scripts saved, but the lead finder's copy wasn't refreshed for " + email + ": " + (e as Error).message);
    }
    return { rev: next };
  });
}

/* Moves a draft to Gmail's Bin (recoverable for 30 days), and only if it really is a waiting outreach draft. */
export async function skipDraft(deps: Deps, id: unknown) {
  const { email, raw } = unpack(id);
  const token = await deps.token(email), isMe = await myAddresses(token, email);
  const m = parseMessage((await g(token, `${GMAIL}/drafts/${q(raw)}?format=full`)).message);
  if (!checkDraft(m, isMe) || (await threadSize(token, m.threadId)) > 1) throw new UserError("That draft isn't a waiting outreach email, so it was left alone.");
  await g(token, `${GMAIL}/threads/${q(m.threadId)}/trash`, { method: "POST" });
  return { ok: true };
}

/* ---------------- settings and the team's totals (the Master Leads sheet) ---------------- */
/* Any connected account can use Master Leads; Colm's main account first because it owns the sheet. */
async function masterToken(deps: Deps): Promise<string> {
  let last: Error | null = null;
  for (const e of [SENDERS[3], ...SENDERS.filter((x, i) => i !== 3)]) {
    try { return await deps.token(e); } catch (err) { last = err as Error; }
  }
  throw last || new UserError("No sending account is connected yet.");
}

async function tab(token: string, range: string): Promise<string[][]> {
  try {
    return (await g(token, `${SHEETS}/${TRADE_SHEET_ID}/values/${q(range)}?valueRenderOption=FORMATTED_VALUE`)).values || [];
  } catch (e: any) {
    if (e.status === 400 && /parse range/i.test(e.message)) return []; // the tab doesn't exist yet
    throw e;
  }
}

const quoted = "'" + SETTINGS_TAB + "'";

async function storedRows(token: string): Promise<Record<string, string>> {
  const rows: Record<string, string> = {};
  for (const r of await tab(token, quoted + "!A2:B")) { const k = String(r[0] || "").trim(); if (k) rows[k] = String(r[1] ?? "").trim(); }
  return rows;
}

function settingsFrom(rows: Record<string, string>) {
  const s = settingsDefaults_();
  applyRows_(s, rows);
  return s;
}

function settingsState(rows: Record<string, string>, me: string, error = "") {
  return {
    values: settingsFrom(rows), defaults: settingsDefaults_(), senders: SENDERS, me,
    rev: rows.rev || "", updated: rows.updated || "", updatedBy: rows.updatedBy || "",
    maxPerDay: SETTINGS_MAX_PER_DAY, error, medSpaOnly: false,
    sheetUrl: "https://docs.google.com/spreadsheets/d/" + TRADE_SHEET_ID + "/edit",
  };
}

/* Everything that isn't per mailbox: settings, and each account's sends and limit as it last reported them (every 10 minutes). */
export async function team(deps: Deps, me: string) {
  const token = await masterToken(deps);
  const [rows, senders] = await Promise.all([storedRows(token), tab(token, "Senders!A:D")]);
  const today = day(Date.now()), reported: Record<string, { sent: number; cap: number }> = {};
  for (const r of senders) if (SENDERS.includes(r[0])) reported[r[0]] = { sent: String(r[1]) === today ? Number(r[2]) || 0 : 0, cap: Number(r[3]) || 0 };
  const settings = settingsState(rows, me);
  const v = settings.values;
  return { me, senders: SENDERS, settings, reported, niche: NICHE, sendWindow: daysText_(v.days) + " " + hhmm_(v.start) + "-" + hhmm_(v.end), masterUrl: settings.sheetUrl };
}

export async function saveSettings(deps: Deps, me: string, input: unknown, rev: unknown) {
  const token = await masterToken(deps);
  const rows = await storedRows(token);
  if (String(rev || "") !== String(rows.rev || "")) {
    throw new UserError("The settings were changed on another dashboard since this page loaded, so nothing was saved. Reload the dashboard and make your change again.");
  }
  let s;
  try { s = cleanSettings_(input, settingsFrom(rows)); } catch (e) { throw new UserError((e as Error).message); }
  const info = await g(token, `${SHEETS}/${TRADE_SHEET_ID}?fields=${q("sheets.properties.title")}`);
  if (!(info.sheets || []).some((x: any) => x.properties?.title === SETTINGS_TAB)) {
    await g(token, `${SHEETS}/${TRADE_SHEET_ID}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: SETTINGS_TAB } } }] }) });
  }
  const values: string[][] = [["key", "value", "what it does"], ...settingsRows_(s),
    ["rev", String(Date.now()), "Changes on every save. Don't edit."], ["updated", iso(Date.now()), "Last saved"], ["updatedBy", me, "Saved from this account's dashboard"]];
  /* Overwrite first and tidy after, so a sender reading at this moment never finds the tab empty. */
  await writeCells(token, TRADE_SHEET_ID, [{ range: `${quoted}!A1:C${values.length}`, values }]);
  await g(token, `${SHEETS}/${TRADE_SHEET_ID}/values/${q(`${quoted}!A${values.length + 1}:C`)}:clear`, { method: "POST", body: "{}" });
  return settingsState(await storedRows(token), me);
}
