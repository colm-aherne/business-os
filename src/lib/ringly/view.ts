/* Ringly outreach: the dashboard page's own logic (status shown, next steps, snoozes, stats, script preview and
 * settings checks), ported from ringly-outreach/public/dashboard.html as plain functions so the React tabs share it.
 * Behaviour is kept as it was; only the DOM code was replaced. Safe to import in Client Components. */

import type { AccountSettings, Settings } from "./ported";

// Types: what the API returns ------------------------------------------------------

export type OutreachRow = {
  threadId: string;
  account: string;
  email: string;
  business: string;
  contact: string;
  niche: string;
  location: string;
  subject: string;
  sent: string;
  script: string;
  status: string;
  manual: string;
  followUp: string;
  notes: string;
  lastReplyDate?: string;
  lastReplyFrom?: string;
  lastReplySnippet?: string;
  lastReplyId?: string;
  updated?: string;
  replyType?: string;
  snoozed?: string;
};

export type Lead = {
  id: string;
  account: string;
  added: string;
  business: string;
  name: string;
  email: string;
  emailType: string;
  phone: string;
  niche: string;
  location: string;
  hook: string;
  score: string;
  signals: string;
  sourceUrl: string;
  templateId: string;
  script: string;
};

export type Template = { id: string; name: string; subject: string; body: string };

export type AccountState = {
  email: string;
  connected: boolean;
  outreach: OutreachRow[];
  leads: Lead[];
  templates: Template[];
  templatesRev: string;
  lastLeadRun: string;
  lastSync: string;
  syncComplete: boolean;
  sheetUrl: string;
};

export type SettingsState = {
  values: Settings;
  defaults: Settings;
  senders: string[];
  me: string;
  rev: string;
  updated: string;
  updatedBy: string;
  maxPerDay: number;
  error: string;
  medSpaOnly: boolean;
  sheetUrl: string;
};

export type TeamState = {
  me: string;
  senders: string[];
  settings: SettingsState;
  reported: Record<string, { sent: number; cap: number }>;
  niche: Record<string, string[]>;
  sendWindow: string;
  masterUrl: string;
};

export type QueueItem = { id: string; account: string; to: string; subject: string; body: string; date: string };
export type ConvoMsg = { id: string; mine: boolean; bot: boolean; from: string; date: string; body: string };
export type Convo = { m?: ConvoMsg[]; loading?: boolean; err?: string };

export type Connection = {
  email: string;
  connected: boolean;
  status: "connected" | "disconnected" | "error" | "expired";
  connectedAt: string | null;
  lastError: string | null;
};

export type StatusInfo = { googleConfigured: boolean; storageConfigured: boolean; redirectUri: string; accounts: Connection[] };

// Statuses and groups --------------------------------------------------------------

export type Tone = "info" | "warn" | "good" | "idle" | "bad" | "you";

/* [stored status, tone, label shown] */
export const STATUSES: [string, Tone, string][] = [
  ["Sent", "info", "Delivered"],
  ["Replied", "warn", "Needs reply"],
  ["Interested", "good", "Interested"],
  ["Call booked", "good", "Call booked"],
  ["Won", "good", "Won"],
  ["Not interested", "idle", "Replied no"],
  ["Bounced", "bad", "Bounced"],
];
/* "Answered" is never stored: it is a Needs-reply thread whose last message is yours. */
const SHOWN: [string, Tone, string][] = [...STATUSES, ["Answered", "you", "You replied"]];
export const RE = ["Replied", "Answered", "Interested", "Call booked", "Won", "Not interested"];
export const IN = ["Interested", "Call booked", "Won"];
export const toneOf = (s: string): Tone => SHOWN.find((x) => x[0] === s)?.[1] ?? "idle";
export const labelOf = (s: string) => SHOWN.find((x) => x[0] === s)?.[2] ?? s;

/* [key, name, statuses, what it means] in the order they're listed */
export const GROUPS: [string, string, string[], string][] = [
  ["interested", "Interested", IN, "Said yes or asked for more. Book the call or send the demo."],
  ["reply", "Needs reply", ["Replied"], "They wrote last, without a clear yes or no. Your turn."],
  ["answered", "You replied", ["Answered"], "You answered their last message. Waiting for them to get back to you."],
  ["no", "Replied no", ["Not interested"], "Said no. They won't be emailed again."],
  ["delivered", "Delivered", ["Sent"], "No reply yet. Out-of-office auto-replies and your own follow-ups also land here."],
  ["bounced", "Bounced", ["Bounced"], "The address didn't work."],
];

// Dates (the dashboard works in the viewer's local day, as the original did) -------

const isoDay = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
export const today = () => isoDay(new Date());
export const day = (s: unknown) => String(s ?? "").slice(0, 10);
const toDate = (s: string) => new Date(String(s).length <= 10 ? `${s}T12:00:00` : s);
export const fmtDate = (s?: string) => {
  if (!s) return "";
  const d = toDate(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};
export const fmtDT = (s?: string) => {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
export const fmtTime = (s: string | Date) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};
export const fmtDay = (s?: string) =>
  s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
export const ago = (s?: string) => {
  if (!s) return "";
  const d = toDate(s);
  if (Number.isNaN(d.getTime())) return "";
  const m = (Date.now() - d.getTime()) / 6e4;
  if (m < 1) return "just now";
  if (m < 60) return `${Math.round(m)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  if (m < 10080) return `${Math.round(m / 1440)}d ago`;
  return fmtDate(s);
};
export const pct = (a: number, b: number) => {
  if (!b) return "–";
  const p = (a / b) * 100;
  return `${p > 0 && p < 10 ? p.toFixed(1) : Math.round(p)}%`;
};
export const nowISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 19);
const addDaysISO = (s: string, n: number) => {
  const d = new Date(`${s}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDay(d);
};
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 864e5);
const lastWorkday = (y: number, m: number) => {
  const d = new Date(y, m + 1, 0, 12);
  while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() - 1);
  return d;
};

/* Snooze choices: [label, date it returns]. "End of month" is the last weekday, or next month's if that has passed. */
export const SNOOZE: [string, () => string][] = [
  ["Tomorrow", () => { const d = new Date(); d.setDate(d.getDate() + 1); return isoDay(d); }],
  ["Next week", () => { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); return isoDay(d); }],
  ["End of month", () => {
    const n = new Date();
    const d = isoDay(lastWorkday(n.getFullYear(), n.getMonth()));
    return d > today() ? d : isoDay(lastWorkday(n.getFullYear(), n.getMonth() + 1));
  }],
];

// Who wrote last ------------------------------------------------------------------

const OWN = ["colm aherne", "colmaherne2@gmail.com", "colm.aherne.ringly@gmail.com", "colm.aherne@ringly.ie"];
const BOUNCE = /mailer-daemon|postmaster|mail delivery/i;
export const GENERIC = /^(info|reception|admin|office|hello|contact|enquiries|enquiry|bookings?|appointments?|clinic|practice|team)$/i;

export type View = { me: string; senders: string[]; convo: Record<string, Convo> };

export const short = (e: string) => String(e || "").split("@")[0];

/* A "reply" whose sender is one of your own addresses is your follow-up, not a reply. */
export const isMe = (v: View, s?: string) => {
  const x = String(s ?? "").trim().toLowerCase();
  if (!x) return false;
  return x === v.me.toLowerCase() || OWN.includes(x) || v.senders.includes(x);
};
export const mineMsg = (v: View, m: ConvoMsg) => !!m.mine || isMe(v, m.from);
const ownFU = (v: View, o: OutreachRow) => o.status === "Replied" && isMe(v, o.lastReplyFrom);

/** Who wrote what in a loaded conversation (null until loaded). Bounces and the bot's auto-replies are ignored. */
export function thread(v: View, id: string) {
  const c = v.convo[id];
  if (!c?.m) return null;
  const m = c.m.filter((x) => !BOUNCE.test(x.from || "") && !x.bot);
  if (!m.length) return null;
  const theirs = m.filter((x) => !mineMsg(v, x));
  const last = m[m.length - 1];
  return { theirs: theirs.length, lastTheirs: theirs[theirs.length - 1], last, lastMine: mineMsg(v, last) };
}

/** Status as shown: a Needs-reply thread becomes "You replied" when your message is newest, and Delivered when they never wrote. */
export function st(v: View, o: OutreachRow): string {
  if (o.status !== "Replied") return o.status;
  const t = thread(v, o.threadId);
  if (t) return !t.theirs ? "Sent" : t.lastMine ? "Answered" : "Replied";
  return ownFU(v, o) ? "Sent" : "Replied";
}

const flat = (s?: string) => String(s ?? "").replace(/\s+/g, " ").trim();
export const theirText = (v: View, o: OutreachRow) => {
  const t = thread(v, o.threadId);
  return flat(t?.lastTheirs ? t.lastTheirs.body : o.lastReplySnippet);
};
export const groupIndex = (v: View, o: OutreachRow) => {
  const i = GROUPS.findIndex((g) => g[2].includes(st(v, o)));
  return i < 0 ? GROUPS.length : i;
};
export const isDue = (v: View, o: OutreachRow) => !!o.followUp && day(o.followUp) <= today() && st(v, o) === "Sent";

// Next steps on warm leads ----------------------------------------------------------

const WARM = ["Replied", "Answered", "Interested", "Call booked"];

/** "you" when they wrote last, "them" when you did; null until the conversation is loaded. */
export function whoseMove(v: View, o: OutreachRow): "you" | "them" | null {
  const t = thread(v, o.threadId);
  if (t) return t.lastMine ? "them" : "you";
  return o.status === "Replied" ? "you" : null;
}
export const theirAt = (v: View, o: OutreachRow) => {
  const t = thread(v, o.threadId);
  return String(t?.lastTheirs ? t.lastTheirs.date : (o.lastReplyDate ?? ""));
};
export const theirDay = (v: View, o: OutreachRow) => day(theirAt(v, o));

export type NextStep = {
  kind: "over" | "today" | "you" | "later" | "wait";
  due: string;
  move: "you" | "them" | null;
  days?: number;
};

/** The next step on a warm lead. The follow-up date is the reminder: past it is overdue, whoever has the next move. */
export function nextStep(v: View, o: OutreachRow): NextStep | null {
  const s = st(v, o);
  if (!WARM.includes(s)) return null;
  const move = whoseMove(v, o);
  const t = today();
  const th = thread(v, o.threadId);
  const lastDay = th ? day(th.last.date) : theirDay(v, o);
  let due = day(o.followUp);
  // A date set before the latest message is stale. When you wrote last, the nudge falls due 3 days later.
  if (due && lastDay && lastDay >= due) due = move === "them" ? addDaysISO(lastDay, 3) : "";
  if (due && due < t) return { kind: "over", due, move, days: daysBetween(due, t) };
  if (due === t) return { kind: "today", due, move };
  if (due && (move !== "you" || (o.snoozed && String(o.snoozed) >= theirAt(v, o)))) return { kind: "later", due, move };
  return { kind: move === "them" ? "wait" : "you", due, move };
}

export function stepText(v: View, o: OutreachRow, n: NextStep) {
  const t = thread(v, o.threadId);
  if (n.move === "them" && t) {
    return `You wrote last on ${fmtDate(day(t.last.date))}. ${n.kind === "over" || n.kind === "today" ? "Time to nudge them." : "Waiting on them."}`;
  }
  const said = theirText(v, o);
  if (said) return `“${said.slice(0, 180)}”`;
  return o.status === "Call booked" ? "Call booked. Prepare the demo." : "Said yes. Book the call or send the demo.";
}

/* Opens a conversation in the Gmail account that holds it. Ids are "<sender number>_<Gmail id>". */
export function gmailUrl(senders: string[], id: string) {
  const m = String(id).match(/^(\d+)_(.+)$/);
  const e = m && senders[Number(m[1])];
  return e ? `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(e)}#all/${m![2]}` : "https://mail.google.com/";
}

// Sending limits --------------------------------------------------------------------

export function capOf(team: TeamState, e: string) {
  const a = team.settings.values.accounts[e];
  if (!a) return 0;
  if (a.mode === "off") return 0;
  if (a.mode === "fixed") return Number(a.perDay) || 0;
  return team.reported[e]?.cap ?? 0;
}
export const sentOf = (team: TeamState, e: string) => team.reported[e]?.sent ?? 0;

// Scripts --------------------------------------------------------------------------

export const FILL_INS = ["greeting", "business", "town", "town_in", "hook", "pain", "example", "niche_one", "niche_many", "request", "busy", "lost", "sender_name"];

export function scriptVars(niche: Record<string, string[]>, l: Partial<Lead>, senderName: string, phone: string) {
  const n = niche[l.niche ?? ""] ?? niche.Other ?? [];
  const town = (l.location ?? "").trim();
  const b = (l.business ?? "").trim();
  const greeting = (l.name ?? "").trim() || (b && b.split(/\s+/).length <= 3 ? `${b} team` : "there");
  return {
    greeting,
    business: l.business ?? "",
    town,
    town_in: town ? ` in ${town}` : "",
    hook: (l.hook ?? "").trim() || `I came across ${l.business}${town ? ` in ${town}` : ""} and had a quick idea.`,
    pain: n[2] ?? "",
    example: n[3] || "Are you open on Saturdays?",
    niche_one: n[0] ?? "",
    niche_many: n[1] ?? "",
    request: n[4] || "enquiry",
    busy: n[5] || "after hours",
    lost: n[6] || "go elsewhere",
    sender_name: senderName,
    sender_phone: phone,
  } as Record<string, string>;
}
export const fillScript = (s: string, v: Record<string, string>) =>
  String(s ?? "").replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k) => (k in v ? v[k] : m));
/* Same as withPhone_ in Code.gs: scripts saved before {{sender_phone}} get the number under the "Ringly" line. */
export const withPhone = (b: string, phone: string) => (b.includes(phone) ? b : b.replace(/(\nRingly)(\n|$)/, `$1\n${phone}$2`));

// Stats ----------------------------------------------------------------------------

export type StatGroup = { sent: number; rep: number; int: number; bnc: number };
export function groupStats(v: View, rows: OutreachRow[], key: (o: OutreachRow) => string) {
  const m = new Map<string, StatGroup>();
  for (const o of rows) {
    const k = key(o) || "Unknown";
    const g = m.get(k) ?? { sent: 0, rep: 0, int: 0, bnc: 0 };
    const s = st(v, o);
    g.sent++;
    if (RE.includes(s)) g.rep++;
    if (IN.includes(s)) g.int++;
    if (s === "Bounced") g.bnc++;
    m.set(k, g);
  }
  return m;
}

/** Sent and replies per local day for the last n days (oldest first). */
export function dailySeries(v: View, rows: OutreachRow[], n: number) {
  const days: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(isoDay(d));
  }
  const sent: Record<string, number> = {};
  const rep: Record<string, number> = {};
  for (const o of rows) {
    const s = day(o.sent);
    sent[s] = (sent[s] ?? 0) + 1;
    if (RE.includes(st(v, o))) {
      const r = day(o.lastReplyDate);
      rep[r] = (rep[r] ?? 0) + 1;
    }
  }
  return days.map((d) => ({ day: d, sent: sent[d] ?? 0, replies: rep[d] ?? 0 }));
}

// Settings -------------------------------------------------------------------------

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const toMin = (t: string) => {
  const m = String(t ?? "").match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const daysText = (d: number[]) =>
  d.length === 7
    ? "every day"
    : !d.length
      ? "no days"
      : d.length > 2 && d.every((x, i) => !i || x === d[i - 1] + 1)
        ? `${DAYS[d[0] - 1]} to ${DAYS[d[d.length - 1] - 1]}`
        : d.map((x) => DAYS[x - 1]).join(", ");
export const windowText = (v: Settings) => `${daysText(v.days)} ${hhmm(v.start)}-${hhmm(v.end)}`;
export const accountOff = (a: AccountSettings) => a.mode === "off" || (a.mode === "fixed" && !Number(a.perDay));
export function teamOf(v: Settings) {
  const a = Object.values(v.accounts);
  return {
    fixed: a.reduce((n, x) => n + (x.mode === "fixed" ? Number(x.perDay) || 0 : 0), 0),
    auto: a.filter((x) => x.mode === "auto").length,
  };
}
/* About the most one account can send in its hours: a run every 10 minutes, each up to 4 minutes, emails the average gap apart. */
const windowRoom = (v: Settings) =>
  Math.max(1, Math.ceil((v.end - v.start) / 10)) * (Math.floor(240 / Math.max(5, (Number(v.gapMin) + Number(v.gapMax)) / 2)) + 1);
export function perDayNote(nIn: number, v: Settings): ["warn" | "", string] {
  const n = Number(nIn) || 0;
  const room = windowRoom(v);
  if (!n) return ["warn", "0 a day: this account sends nothing."];
  if (n > room) return ["warn", `At these hours and gaps one account fits about ${room} a day. Widen the hours or shorten the gaps.`];
  if (n > 50) return ["warn", "Over 50 a day from one Gmail address raises the risk of the spam folder. Go up a few a day."];
  if (n > 40) return ["", "More than the 40 a day the sender was built around. Watch the bounce rate."];
  return ["", `About one every ${Math.max(1, Math.round((v.end - v.start) / n))} minutes.`];
}
/** The same checks the server makes, so the common mistakes show before saving. */
export function checkSettings(v: Settings, maxPerDay: number): string {
  for (const e of Object.keys(v.accounts)) {
    const a = v.accounts[e];
    if (a.mode === "fixed" && (String(a.perDay) === "" || a.perDay < 0 || a.perDay > maxPerDay)) {
      return `Emails a day for ${e} must be 0 to ${maxPerDay}.`;
    }
  }
  if (!v.days.length) return "Pick at least one sending day, or turn the accounts off.";
  if (v.end <= v.start) return "Sending has to stop after it starts.";
  if (v.end - v.start < 30) return "Leave at least 30 minutes between the start and end of sending.";
  if (Number(v.gapMax) < Number(v.gapMin)) return "The longest gap can't be shorter than the shortest one.";
  if (Number(v.capMax) < Number(v.capMin)) return "The automatic limit's highest value can't be below its lowest.";
  if (Number(v.bounceHold) > Number(v.bounceCut)) return 'The "stop growing" bounce rate should be at or below the "halve" rate.';
  return "";
}

// Misc ------------------------------------------------------------------------------

export const initials = (n: string) =>
  String(n || "?")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

// Sorting the Replies and Leads tabs ------------------------------------------------

/** Statuses where the next move is yours: the longest-waiting goes first in Smart order. */
const YOUR_MOVE = ["Interested", "Call booked", "Replied"];
const lastTouch = (o: OutreachRow) => String(o.lastReplyDate || o.sent || "");
const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

export const REPLY_SORTS = [
  ["smart", "Smart: your move first"],
  ["newest", "Newest activity"],
  ["waiting", "Waiting longest"],
  ["followup", "Follow-up date"],
  ["business", "Business A–Z"],
  ["niche", "Niche"],
] as const;
export type ReplySort = (typeof REPLY_SORTS)[number][0];
/** Only Smart order keeps the status groups and their headings. */
export const replySortGroups = (s: ReplySort) => s === "smart";

export function sortReplies(v: View, rows: OutreachRow[], sort: ReplySort): OutreachRow[] {
  const out = [...rows];
  const newest = (a: OutreachRow, b: OutreachRow) => lastTouch(b).localeCompare(lastTouch(a));
  const cmp: Record<ReplySort, (a: OutreachRow, b: OutreachRow) => number> = {
    smart: (a, b) => {
      const g = groupIndex(v, a) - groupIndex(v, b);
      if (g) return g;
      // Where it's your move, whoever has waited longest is on top; everywhere else, the latest first.
      return YOUR_MOVE.includes(st(v, a)) ? lastTouch(a).localeCompare(lastTouch(b)) : newest(a, b);
    },
    newest,
    waiting: (a, b) => lastTouch(a).localeCompare(lastTouch(b)),
    followup: (a, b) => (day(a.followUp) || "9999").localeCompare(day(b.followUp) || "9999") || newest(a, b),
    business: (a, b) => byText(a.business, b.business),
    niche: (a, b) => byText(a.niche || "~", b.niche || "~") || newest(a, b),
  };
  return out.sort(cmp[sort] ?? cmp.smart);
}

export const LEAD_SORTS = [
  ["best", "Best first: unsent, top score"],
  ["newest", "Newest added"],
  ["score", "Highest score"],
  ["business", "Business A–Z"],
  ["niche", "Niche"],
] as const;
export type LeadSort = (typeof LEAD_SORTS)[number][0];
export const LEAD_STAGES = [
  ["all", "Any stage"],
  ["new", "Not emailed yet"],
  ["sent", "Emailed, no reply"],
  ["replied", "Replied"],
  ["interested", "Interested"],
  ["dead", "Said no or bounced"],
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number][0];

/** Which stage a lead is at, from the outreach row its email matches (none = drafted, not sent yet). */
export function leadStage(v: View, o: OutreachRow | undefined): Exclude<LeadStage, "all"> {
  if (!o) return "new";
  const s = st(v, o);
  if (IN.includes(s)) return "interested";
  if (s === "Not interested" || s === "Bounced") return "dead";
  if (s === "Sent") return "sent";
  return "replied";
}

const scoreOf = (l: Lead) => (l.score === "" || l.score == null || Number.isNaN(Number(l.score)) ? -1 : Number(l.score));

export function sortLeads(leads: Lead[], sort: LeadSort, sentBy: Map<string, OutreachRow>): Lead[] {
  const added = (a: Lead, b: Lead) => String(b.added).localeCompare(String(a.added));
  const score = (a: Lead, b: Lead) => scoreOf(b) - scoreOf(a);
  const unsent = (l: Lead) => (sentBy.has(String(l.email).toLowerCase()) ? 1 : 0);
  const cmp: Record<LeadSort, (a: Lead, b: Lead) => number> = {
    best: (a, b) => unsent(a) - unsent(b) || score(a, b) || added(a, b),
    newest: (a, b) => added(a, b) || score(a, b),
    score: (a, b) => score(a, b) || added(a, b),
    business: (a, b) => byText(a.business, b.business),
    niche: (a, b) => byText(a.niche || "~", b.niche || "~") || score(a, b),
  };
  return [...leads].sort(cmp[sort] ?? cmp.best);
}
