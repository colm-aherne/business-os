/*
 * The Zoho cold email sender's pure parts: reading Master Leads rows, the warm-up limit, the sending window and when
 * each follow-up is due. No I/O, so test/ringly/cold.test.mjs runs them directly.
 *
 * The lead rules copy tradeListRun_ in ringly-outreach/src/Code.gs: a row is free when it has an email in column K and
 * nothing in column L; Irish dental only; clinics first. Column L is how the Gmail copies and this sender keep out of
 * each other's way: whoever writes it first owns the lead.
 */
import { CLINIC_NICHES, offerFor, type ColdLead, type Offer } from "./cold-scripts";

/** Master Leads columns, counted from 0: A phone, B business, C niche, D location, F website, H call status, K email,
 * L Ringly, M to O the lead finder's opening line, its kind and fit. */
export const TC = { phone: 0, business: 1, niche: 2, location: 3, site: 5, call: 7, email: 10, ringly: 11, aiHook: 12, aiKind: 13, aiFit: 14 } as const;

const NICHES: [RegExp, string][] = [
  [/locksmith/i, "Locksmith"], [/appliance/i, "Appliance repair"], [/drain/i, "Drainage"], [/roof|gutter/i, "Roofer"],
  [/electric|solar|ev charg/i, "Electrician"], [/plumb|heating|boiler|\bgas\b/i, "Plumber"], [/paint|decorat/i, "Painter"],
  [/carpent|joiner|cabinet|kitchen|window|door|wood/i, "Carpenter"],
  [/construct|build|contractor|remodel|handyman|maintenance|restoration|renovat/i, "Builder"], [/pest/i, "Pest control"],
  [/dental|dentist|orthodont/i, "Dental"], [/hearing|audiolog/i, "Audiology"], [/physio|osteopath|chiropract|sports injur/i, "Physio"],
  [/aesthetic|skin|laser|beauty|cosmetic/i, "Aesthetics"], [/optic|optometr/i, "Optician"], [/\bvet|veterinar/i, "Vet"],
  [/yoga|pilates/i, "Yoga & Pilates"], [/gym|fitness|personal train/i, "Gym"], [/solicitor|lawyer|legal/i, "Solicitor"],
  [/estate agent|auctioneer|letting/i, "Estate agent"], [/podiatr|chiropod/i, "Podiatry"], [/barber/i, "Barber"], [/hair/i, "Hair salon"],
  [/garage|car repair|mechanic|tyre/i, "Garage"], [/accountan|bookkeep|tax advis/i, "Accountant"], [/driving school|driving instruct/i, "Driving school"],
  [/groom/i, "Pet grooming"],
];
export const nicheOf = (s: string) => NICHES.find(([re]) => re.test(s))?.[1] ?? "Trades";

/** "Lemon Painting | Painter & Decorator Dublin" → "Lemon Painting"; "Dmac Electrical Ltd." → "Dmac Electrical". */
export function businessName(s: string): string {
  const b = String(s || "").trim().split(/\s+[|–—]\s+|\s+-\s+/)[0].trim().replace(/[,\s]+(ltd\.?|limited|t\/a.*)$/i, "").trim();
  return b || String(s || "").trim();
}
/** "Naas, Co. Kildare" → "Naas". */
export const townOf = (s: string) => String(s || "").split(/,|\s+(?:County|Co\.?)\s+/i)[0].trim();
export const isUK = (s: string) => /,\s*(UK|United Kingdom|England|Scotland|Wales|Northern Ireland)\s*$/i.test(String(s || ""));

const FIRST_NAMES = new Set(
  ("aaron adam adrian aidan aileen alan alex amy andrew andy anna anne anthony aoife barry ben bernard brendan brian bridget caoimhe carl " +
    "catherine cathal ciara cian ciaran claire colin colm conor damien daniel danny darragh darren dave david declan denis dermot des " +
    "desmond donal donncha eamon eamonn eddie eileen emma eoin eric fergal fiona frank gareth gary gavin ger gerard gerry grace graham " +
    "helen hugh ian jack james jamie jason jennifer jim jimmy joe john jonathan joseph josh kate keith ken kevin kieran laura leo liam " +
    "linda lisa louise luke mairead marc margaret maria mario mark martin mary matt maurice michael mick mike neil niall noel oisin " +
    "oliver padraig pat patrick paul peter philip ray richard rob robbie robert ronan rory ross ruth ryan sarah sean seamus shane " +
    "sharon simon sinead stephen steve steven sue tadhg thomas tom tommy tony trevor una vincent william").split(" "),
);
/** The owner's first name from the address (mario@, rory.hartwood@), never guessed otherwise. */
export function firstNameOf(email: string): string {
  const m = email.toLowerCase().match(/^([a-z]+)(?:[._][a-z]+)?@/);
  return m && FIRST_NAMES.has(m[1]) ? m[1][0].toUpperCase() + m[1].slice(1) : "";
}

/** The lead finder's opening line, when it passes the Apps Script's checks (tradeAiHook_). */
export function aiHook(line: string, kind: string): { hook: string; kind: string } | null {
  const hook = String(line || "").replace(/\s+/g, " ").trim();
  if (!/^(I noticed|Looks like|Saw that) /.test(hook) || hook.length > 170 || /[{}[\]<>|*#@?!]|https?:|www\./.test(hook)) return null;
  return { hook: /[.]$/.test(hook) ? hook : `${hook}.`, kind: String(kind || "").trim().toLowerCase() };
}

/** Irish dental only, and never a dental lab (dentalIrishOk_). True for every other row. */
export function dentalOk(niche: string, location: string, email: string, business: string): boolean {
  if (niche !== "Dental") return true;
  if (isUK(location) || /\.uk$/i.test(email)) return false;
  return !/laborator|\blabs?\b|technician|prosthetic|dental suppl/i.test(business);
}

const GENERIC_DOMAINS = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|protonmail|proton|eircom|gmx)\./i;
/** The business's own domain, or "" for a webmail address (many unrelated businesses share gmail.com). */
export function domainOf(email: string): string {
  const d = email.split("@")[1]?.toLowerCase() ?? "";
  return !d || GENERIC_DOMAINS.test(d) ? "" : d;
}

const BLOCKED = /(\.gov(\.|$)|@yourclinic\.|@(.+\.)?(example|test|domain)\.)/i;
const ROLE_SKIP = /^(noreply|no-reply|donotreply|privacy|gdpr|dpo|abuse|postmaster|webmaster|careers|jobs|recruitment|accounts|invoices|billing)@/i;
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const rank = (niche: string) => (niche === "Dental" ? 0 : CLINIC_NICHES.includes(niche) ? 2 : 3);

export type Candidate = ColdLead & { row: number; email: string; domain: string; offer: Offer };

/**
 * The free Master Leads rows, best first (dental, then clinics, then everyone else, in a fixed shuffle so towns and
 * niches mix). `rows` starts at sheet row 2. Leaves out anyone already emailed by this sender (by address or domain).
 */
export function candidates(rows: unknown[][], taken: { emails: Set<string>; domains: Set<string> }, ownDomains: string[] = []): Candidate[] {
  const out: Candidate[] = [];
  const seen = new Set<string>();
  // A business the Gmail accounts already emailed may sit on another row with a different address at the same domain
  // (lfKnown_ guards this in Apps Script), so every handled row's address and domain count as taken too.
  for (const r of rows) {
    const email = String(r[TC.email] ?? "").trim().toLowerCase();
    if (!email || !(String(r[TC.ringly] ?? "").trim() || /^contacted$/i.test(String(r[TC.call] ?? "").trim()))) continue;
    seen.add(email);
    const d = domainOf(email);
    if (d) seen.add(d);
  }
  rows.forEach((r, i) => {
    const cell = (k: number) => String(r[k] ?? "").trim();
    const email = cell(TC.email).toLowerCase();
    if (!email || cell(TC.ringly) || /^contacted$/i.test(cell(TC.call))) return;
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email) || BLOCKED.test(email) || ROLE_SKIP.test(email)) return;
    const domain = domainOf(email);
    if (ownDomains.includes(email.split("@")[1]) || taken.emails.has(email) || (domain && taken.domains.has(domain))) return;
    if (seen.has(email) || (domain && seen.has(domain))) return;
    const niche = nicheOf(cell(TC.niche));
    const raw = cell(TC.business);
    if (!raw || !dentalOk(niche, cell(TC.location), email, raw)) return;
    seen.add(email);
    if (domain) seen.add(domain);
    const offer = offerFor(niche);
    const ai = offer === "ads" ? null : aiHook(cell(TC.aiHook), cell(TC.aiKind));
    // Dental only takes the finder's line about the practice's own treatments; ads take no hook at all.
    const hook = !ai ? "" : offer === "dental" ? (ai.kind === "treatment" ? ai.hook : "") : ai.kind === "treatment" ? "" : ai.hook;
    out.push({ row: i + 2, email, domain, offer, business: businessName(raw), name: firstNameOf(email), niche, location: townOf(cell(TC.location)), hook });
  });
  return out.sort((a, b) => rank(a.niche) - rank(b.niche) || hash(a.email) - hash(b.email));
}

/* ---- when and how much ---- */

const TZ = "Europe/Dublin";
const PARTS = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });

/** Dublin's date ("2026-12-07"), minutes past midnight and weekday (Mon = 1 … Sun = 7) at `at`. */
export function dublin(at: Date | number | string): { day: string; minutes: number; weekday: number } {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday) + 1 };
}

/** Weekdays 09:30 to 16:30 Dublin time, when owners read email. */
export const SEND_START = 9 * 60 + 30;
export const SEND_END = 16 * 60 + 30;
export function inWindow(at: Date | number): boolean {
  const d = dublin(at);
  return d.weekday >= 1 && d.weekday <= 5 && d.minutes >= SEND_START && d.minutes < SEND_END;
}

/** The hard ceiling for any one mailbox, whatever its setting (Zoho's free plan doesn't allow bulk sending). */
export const MAX_PER_DAY = 40;
/** At least this long between two emails from the same mailbox. */
export const MIN_GAP_MS = 12 * 60_000;

/**
 * Today's limit for a mailbox that started warming up on `start`: 5 a day in week one, 10 in week two, 15 in week
 * three, then its own daily limit. Follow-ups count towards it.
 */
export function warmupCap(start: string, today: string, dailyCap: number): number {
  const days = Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 864e5);
  const cap = Math.min(Math.max(1, dailyCap), MAX_PER_DAY);
  if (!Number.isFinite(days) || days < 7) return Math.min(5, cap);
  if (days < 14) return Math.min(10, cap);
  if (days < 21) return Math.min(15, cap);
  return cap;
}
export const warmupDay = (start: string, today: string) => Math.max(0, Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 864e5)) + 1;

/** Days after the first email that steps 2 and 3 go (see SEQUENCES). */
export const FOLLOW_UP_DAYS: Record<2 | 3, number> = { 2: 3, 3: 10 };

/** The step due now for an active send, or null. One step a day at most, and only once the earlier one has gone. */
export function dueStep(send: { step: number; status: string; first_sent_at: string; last_sent_at: string }, at: number): 2 | 3 | null {
  if (send.status !== "active" || send.step >= 3) return null;
  const next = (send.step + 1) as 2 | 3;
  const due = Date.parse(send.first_sent_at) + FOLLOW_UP_DAYS[next] * 864e5;
  if (at < due) return null;
  if (dublin(send.last_sent_at).day === dublin(at).day) return null;
  return next;
}

/** True for a bounce notice (Mail Delivery Subsystem, "Undelivered Mail Returned to Sender"...). */
export function isBounce(from: string | null, subject: string | null): boolean {
  return /^(mailer-daemon|postmaster|mail-daemon|mailerdaemon)@/i.test(from ?? "") || /undeliver|delivery (status notification|has failed|failure)|returned mail|failure notice|could not be delivered/i.test(subject ?? "");
}
