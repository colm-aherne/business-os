/*
 * Business research, pure parts: turns a business's web pages into facts and true opening lines for a cold email.
 * No I/O and no secrets, so test/research.test.mjs runs it directly and the browser can import the types.
 *
 * Everything here is read from the pages themselves. A fact is only kept with the page it came from, so the email
 * writer (email.ts) can quote nothing it can't point to.
 */
import { nicheOf, townOf } from "@/lib/ringly/cold-leads";

export type Page = { url: string; html: string };

export type Fact = { kind: FactKind; text: string; source: string };
export type FactKind =
  | "phone_booking"
  | "online_booking"
  | "chat"
  | "hours"
  | "weekend_closed"
  | "late_opening"
  | "since"
  | "years"
  | "reviews"
  | "award"
  | "service"
  | "team"
  | "location"
  | "stale_site"
  | "tagline";

export type Hook = { line: string; kind: FactKind; source: string; score: number };

export type BusinessProfile = {
  url: string;
  business: string;
  niche: string;
  town: string;
  description: string;
  /** A person's first name when the site names an owner, founder or principal; "" otherwise. */
  ownerFirstName: string;
  ownerFullName: string;
  emails: string[];
  phones: string[];
  socials: { network: string; url: string }[];
  bookingSystem: string | null;
  chatWidget: string | null;
  services: string[];
  facts: Fact[];
  /** True opening lines, best first ("Saw that…", "I noticed…"), each backed by a fact. */
  hooks: Hook[];
  pages: { url: string; title: string }[];
};

/* ---------- HTML helpers ---------- */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", hellip: "…", copy: "©", eacute: "é", aacute: "á", iacute: "í", oacute: "ó", uacute: "ú" };
export function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

const clean = (s: string) => decode(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** The page's readable text, one block per line (scripts, styles, svgs and comments dropped). */
export function visibleText(html: string): string {
  return decode(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/footer|\/td|\/dt|\/dd)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? decode(m[2] ?? m[3] ?? m[4] ?? "").trim() : null;
}

function meta(html: string, key: string): string {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = (attr(tag, "name") ?? attr(tag, "property") ?? "").toLowerCase();
    if (k === key) return (attr(tag, "content") ?? "").replace(/\s+/g, " ").trim();
  }
  return "";
}

export function headings(html: string, levels = "1-3"): string[] {
  const re = new RegExp(`<h([${levels}])\\b[^>]*>([\\s\\S]*?)<\\/h\\1>`, "gi");
  return [...html.matchAll(re)].map((m) => clean(m[2])).filter((h) => h.length > 1 && h.length < 120);
}

export type Link = { href: string; text: string };
export function links(html: string, base: string): Link[] {
  const out: Link[] = [];
  for (const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const raw = attr(m[1], "href");
    if (!raw) continue;
    let href = raw;
    if (!/^(mailto|tel|sms|whatsapp):/i.test(raw)) {
      try {
        href = new URL(raw, base).toString();
      } catch {
        continue;
      }
    }
    out.push({ href, text: clean(m[2]).slice(0, 80) });
  }
  return out;
}

/* ---------- what the site says ---------- */

const BOOKING: [RegExp, string][] = [
  [/fresha\.com/i, "Fresha"], [/phorest\.com|phorest/i, "Phorest"], [/gettimely\.com|bookings\.gettimely/i, "Timely"], [/treatwell\./i, "Treatwell"],
  [/cliniko\.com/i, "Cliniko"], [/calendly\.com/i, "Calendly"], [/acuityscheduling\.com|as\.me\//i, "Acuity"], [/simplybook\./i, "SimplyBook"],
  [/setmore\.com/i, "Setmore"], [/squareup\.com\/appointments|square\.site\/book/i, "Square Appointments"], [/booksy\.com/i, "Booksy"],
  [/mindbodyonline\.com|mindbody\.io/i, "Mindbody"], [/janeapp\.com/i, "Jane"], [/dentally\.(co|com)/i, "Dentally"], [/pabau\.(com|me)/i, "Pabau"],
  [/kitomba\.com/i, "Kitomba"], [/vagaro\.com/i, "Vagaro"], [/zenoti\.com/i, "Zenoti"], [/salonized\.com/i, "Salonized"], [/bookwhen\.com/i, "Bookwhen"],
  [/semble\.io|heydoc/i, "Semble"], [/writeupp\.com/i, "WriteUpp"], [/glofox\.com/i, "Glofox"], [/teamup\.com/i, "TeamUp"], [/clinicmaster/i, "ClinicMaster"],
  [/doctify\.com/i, "Doctify"], [/healthmail|hse\.ie/i, ""],
];
const CHAT: [RegExp, string][] = [
  [/tidio/i, "Tidio"], [/intercom(cdn)?\.(io|com)/i, "Intercom"], [/crisp\.chat/i, "Crisp"], [/tawk\.to/i, "Tawk.to"], [/livechatinc\.com/i, "LiveChat"],
  [/js\.driftt?\.com/i, "Drift"], [/hs-scripts\.com|hubspot.*conversations/i, "HubSpot chat"], [/wa\.me\/|api\.whatsapp\.com/i, "WhatsApp"],
  [/zdassets\.com|zopim/i, "Zendesk chat"], [/chatbot|voiceflow|botpress/i, "a chatbot"],
];
const SOCIAL: [RegExp, string][] = [
  [/facebook\.com\/(?!sharer|share|dialog|plugins|tr\b)/i, "Facebook"], [/instagram\.com\/(?!p\/|explore)/i, "Instagram"], [/tiktok\.com\/@/i, "TikTok"],
  [/linkedin\.com\/(company|in)\//i, "LinkedIn"], [/(twitter|x)\.com\/(?!intent|share)/i, "X"], [/youtube\.com\/(@|c\/|channel)/i, "YouTube"],
];

const PHONE_TO_BOOK = /\b(call|ring|phone|contact)\b[^.\n]{0,25}\b(to|and)\b[^.\n]{0,15}\b(book|make an appointment|arrange an appointment|schedule)/i;
const ONLINE_BOOK_TEXT = /\bbook (now|online|an appointment online|your appointment online)\b/i;
const DAY = "(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*";
const TIME = "\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm)?";
const HOURS_LINE = new RegExp(`\\b${DAY}\\b[^\\n]{0,40}?${TIME}\\s*(?:-|–|to)\\s*${TIME}`, "i");
const EIRCODE = /\b([AC-FHKNPRTV-Y]\d{2}|D6W)\s?[0-9AC-FHKNPRTV-Y]{4}\b/;
const COUNTY = /\b(?:Co\.?|County)\s+(Cork|Kerry|Limerick|Clare|Tipperary|Waterford|Dublin|Galway|Mayo|Kildare|Meath|Wicklow|Wexford|Kilkenny|Carlow|Laois|Offaly|Westmeath|Longford|Roscommon|Sligo|Leitrim|Donegal|Cavan|Monaghan|Louth)\b/i;

const NAME = "((?:Dr\\.?\\s+)?[A-Z][a-z]+(?:\\s+(?:O['’]|Mc|Mac)?[A-Z][a-z'’-]+){1,2})";
const ROLE = "(?:founder|co-founder|owner|principal|practice principal|clinical director|lead practitioner|medical director|proprietor|managing director)";
const OWNER_BEFORE = new RegExp(`${NAME},?\\s+(?:is\\s+)?(?:the\\s+|our\\s+)?${ROLE}\\b`);
const OWNER_AFTER = new RegExp(`\\b${ROLE}\\b[,:]?\\s+(?:is\\s+)?${NAME}`, "i");
const NOT_NAMES = /^(Dr\.?\s+)?(Our|The|Meet|About|Book|Call|Contact|Welcome|Home|Read|Learn|Find|Get|Clinic|Practice|Team|Services|Privacy|Terms|Cookie|Opening|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December)\b/;

const SERVICE_WORDS =
  /\b(botox|anti-?wrinkle|filler|lip|skin|facial|peel|laser|hydrafacial|microneedling|prp|consultation|implant|invisalign|whitening|crown|braces|orthodont|hygien|root canal|veneers|physio|massage|sports|rehab|acupuncture|dry needling|hearing|eye test|contact lens|vaccination|neuter|grooming|wiring|rewire|boiler|heating|plumbing|roof|gutter|extension|attic|kitchen|bathroom|painting|wardrobe|haircut|colour|balayage|fade|beard|pilates|yoga|class|personal training|will|probate|conveyanc|tax|bookkeeping|lessons?)\b/i;

function uniq<T>(xs: T[], key: (x: T) => string = String): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => {
    const k = key(x).toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Irish and international numbers as written on the page; at most a few. */
export function phonesIn(text: string, telLinks: string[]): string[] {
  const fromLinks = telLinks.map((t) => decodeURIComponent(t.replace(/^tel:/i, "")).trim());
  const fromText = [...text.matchAll(/(?:\+353|\b0)\s?\(?\d{1,3}\)?[\s-]?\d{3}[\s-]?\d{3,4}\b/g)].map((m) => m[0].trim());
  return uniq([...fromLinks, ...fromText], (p) => p.replace(/\D/g, "").replace(/^353/, "0")).slice(0, 4);
}

export function emailsIn(html: string): string[] {
  const all = [...decode(html).matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)].map((m) => m[0].toLowerCase().replace(/^mailto:/, ""));
  return uniq(all.filter((e) => !/\.(png|jpe?g|gif|webp|svg|css|js)$/.test(e) && !/(sentry|wixpress|example|domain|yourname|email\.com|godaddy|wordpress)/.test(e))).slice(0, 5);
}

/** The business's name from the page title or og:site_name: "Home | Mallow Physio" → "Mallow Physio". */
export function nameFrom(title: string, siteName: string, host: string): string {
  if (siteName && siteName.length <= 60) return siteName;
  const parts = title.split(/\s+[|–—:-]\s+/).map((s) => s.trim()).filter(Boolean);
  const generic = /^(home|homepage|welcome|index|book (now|online)|contact( us)?)$/i;
  const pick = parts.filter((p) => !generic.test(p)).sort((a, b) => a.length - b.length)[0];
  if (pick && pick.length <= 60) return pick.replace(/[,\s]+(ltd\.?|limited)$/i, "");
  const label = host.replace(/^www\./, "").split(".")[0];
  return label.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function sentenceAround(text: string, idx: number, len: number): string {
  const start = Math.max(text.lastIndexOf("\n", idx), text.lastIndexOf(". ", idx) + 1, 0);
  let end = text.slice(idx + len).search(/[.!?\n]/);
  end = end < 0 ? text.length : idx + len + end + 1;
  return text.slice(start, end).replace(/\s+/g, " ").trim().slice(0, 200);
}

/* ---------- one profile from all pages ---------- */

export function buildProfile(pages: Page[], hint: { business?: string; niche?: string } = {}): BusinessProfile {
  if (!pages.length) throw new Error("No pages to read.");
  const home = pages[0];
  const host = new URL(home.url).hostname;
  const facts: Fact[] = [];
  const add = (kind: FactKind, text: string, source: string) => {
    const t = text.replace(/\s+/g, " ").trim();
    if (t && !facts.some((f) => f.kind === kind && f.text.toLowerCase() === t.toLowerCase())) facts.push({ kind, text: t, source });
  };

  const homeTitle = clean(home.html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const business = hint.business?.trim() || nameFrom(homeTitle, meta(home.html, "og:site_name"), host);
  const description = meta(home.html, "description") || meta(home.html, "og:description");
  if (description.length >= 25) add("tagline", description.slice(0, 220), home.url);

  let bookingSystem: string | null = null;
  let chatWidget: string | null = null;
  let phoneBooking = false;
  let ownerFull = "";
  const emails: string[] = [];
  const tel: string[] = [];
  const socials: { network: string; url: string }[] = [];
  const services: string[] = [];
  const pageList: { url: string; title: string }[] = [];
  const allText: string[] = [];
  const hoursLines: string[] = [];

  for (const p of pages) {
    const text = visibleText(p.html);
    allText.push(text);
    pageList.push({ url: p.url, title: clean(p.html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 120) });
    const ls = links(p.html, p.url);

    for (const [re, name] of BOOKING) {
      if (!bookingSystem && name && re.test(p.html)) {
        bookingSystem = name;
        add("online_booking", `Takes bookings online through ${name}`, p.url);
      }
    }
    if (!bookingSystem && ls.some((l) => ONLINE_BOOK_TEXT.test(l.text)) && ls.some((l) => /book/i.test(l.href) && !/facebook/i.test(l.href))) {
      add("online_booking", "Has a 'Book online' button", p.url);
    }
    for (const [re, name] of CHAT) {
      if (!chatWidget && re.test(p.html)) {
        chatWidget = name;
        add("chat", `Has ${name} on the site`, p.url);
      }
    }
    const pb = text.match(PHONE_TO_BOOK);
    if (pb && pb.index !== undefined) {
      phoneBooking = true;
      add("phone_booking", sentenceAround(text, pb.index, pb[0].length), p.url);
    }

    emails.push(...emailsIn(p.html));
    tel.push(...ls.filter((l) => /^tel:/i.test(l.href)).map((l) => l.href));
    for (const l of ls) {
      const s = SOCIAL.find(([re]) => re.test(l.href));
      if (s) socials.push({ network: s[1], url: l.href.split("?")[0] });
    }

    for (const line of text.split("\n")) {
      if (HOURS_LINE.test(line) && line.length < 120) hoursLines.push(line);
    }

    const since = text.match(/\b(?:since|established|est\.?|founded in|opened in)\s+((?:19|20)\d{2})\b/i);
    if (since && Number(since[1]) <= new Date().getFullYear()) add("since", `Going since ${since[1]}`, p.url);
    const years = text.match(/\b(over|more than)?\s*(\d{1,2})\+?\s+years(?:'|’)?\s+(?:of\s+)?(experience|in business|serving)/i);
    if (years && Number(years[2]) >= 3) add("years", `${years[2]}${years[1] ? "+" : ""} years ${years[3].toLowerCase()}`, p.url);

    const rating = text.match(/\b([45]\.\d)\s*(?:\/\s*5|stars?|out of 5|★)/i);
    const count = text.match(/(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d{2,5})\+?\s+(?:5[- ]star\s+|google\s+|five[- ]star\s+|verified\s+)?reviews\b/i);
    if (rating) add("reviews", `${rating[1]}-star rating on the site${count ? ` from ${count[1]} reviews` : ""}`, p.url);
    else if (count) add("reviews", `${count[1]} reviews mentioned on the site`, p.url);

    const award = text.match(/[^.\n]{0,80}\baward(?:s|ed)?\b[^.\n]{0,80}/i);
    if (award && !/cookie|privacy/i.test(award[0])) add("award", award[0].trim(), p.url);

    if (!ownerFull) {
      const o = text.match(OWNER_BEFORE) ?? text.match(OWNER_AFTER);
      const n = o?.[1]?.trim().replace(/^(Nurse|Mr|Mrs|Ms|Miss|Prof|Professor)\.?\s+/, "");
      if (n && /\s/.test(n) && !NOT_NAMES.test(n)) {
        ownerFull = n;
        add("team", sentenceAround(text, o!.index ?? 0, o![0].length), p.url);
      }
    }

    for (const h of headings(p.html, "1-3")) if (SERVICE_WORDS.test(h) && h.split(" ").length <= 6) services.push(h);
    for (const l of ls) if (SERVICE_WORDS.test(l.text) && l.text.split(" ").length <= 5 && new URL(l.href, p.url).hostname === host) services.push(l.text);

    const copy = p.html.match(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})/i);
    if (copy && Number(copy[1]) <= new Date().getFullYear() - 3) add("stale_site", `Footer still says © ${copy[1]}`, p.url);
  }

  const hours = uniq(hoursLines).slice(0, 7);
  if (hours.length) add("hours", hours.join("; "), pages[0].url);
  const hoursText = hours.join(" ").toLowerCase();
  if (/\b(sat|sun)[a-z]*\b[^;]{0,15}\bclosed\b/.test(hoursText) || (hours.length && !/\b(sat|sun)/.test(hoursText))) add("weekend_closed", "Closed at weekends (from the opening hours)", pages[0].url);
  if (/\b(7|8|9)(?:[:.]\d{2})?\s*pm\b|\b(19|20|21)[:.]\d{2}\b/.test(hoursText)) add("late_opening", "Opens late some evenings", pages[0].url);

  const text = allText.join("\n");
  const eir = text.match(EIRCODE)?.[0];
  const county = text.match(COUNTY)?.[0];
  const addrLine = text.split("\n").find((l) => (eir && l.includes(eir)) || (county && l.includes(county)));
  const town = addrLine ? townFromAddress(addrLine) : "";
  if (addrLine) add("location", addrLine.slice(0, 160), pages[0].url);

  const svc = uniq(services.map((s) => s.replace(/[»›>→]+$/, "").trim())).filter((s) => !/^(book|contact|home|about)/i.test(s)).slice(0, 8);
  for (const s of svc.slice(0, 5)) add("service", s, pages[0].url);

  const niche = hint.niche?.trim() || nicheOf(`${business} ${homeTitle} ${description} ${svc.join(" ")}`);
  const ownerFirst = ownerFull.replace(/^Dr\.?\s+/, "").split(/\s+/)[0] ?? "";

  const profile: BusinessProfile = {
    url: home.url,
    business,
    niche,
    town: /^[A-Z][A-Za-z' -]{1,30}$/.test(town) ? town : "",
    description,
    ownerFirstName: ownerFull.startsWith("Dr") ? `Dr ${ownerFull.replace(/^Dr\.?\s+/, "").split(/\s+/).at(-1)}` : ownerFirst,
    ownerFullName: ownerFull,
    emails: uniq(emails).slice(0, 5),
    phones: phonesIn(text, tel),
    socials: uniq(socials, (s) => s.network).slice(0, 6),
    bookingSystem,
    chatWidget,
    services: svc,
    facts,
    hooks: [],
    pages: pageList,
  };
  profile.hooks = hooksFor(profile, phoneBooking);
  return profile;
}

/** "12 Main Street, Mallow, Co. Cork P51 AB12" → "Mallow": the part just before the county or Eircode. */
export function townFromAddress(line: string): string {
  const parts = line.split(/[,·|\n]/).map((x) => x.trim()).filter(Boolean);
  const i = parts.findIndex((x) => COUNTY.test(x) || EIRCODE.test(x));
  if (i < 0) return "";
  const here = parts[i].replace(COUNTY, "").replace(EIRCODE, "").trim();
  const pick = here && !/\d/.test(here) ? here : (parts[i - 1] ?? "");
  const t = townOf(pick);
  return /\d|\b(street|st\.?|road|rd\.?|avenue|ave|lane|square|park|business|unit|floor|centre|center)\b/i.test(t) ? "" : t;
}

/* ---------- opening lines ---------- */

/** Same shape the Apps Script lead finder writes and cold-leads.aiHook accepts: starts "Saw that/I noticed/Looks like", no "?", ≤170 chars. */
export function validHook(line: string): boolean {
  return /^(I noticed|Looks like|Saw that) /.test(line) && line.length <= 170 && !/[{}[\]<>|*#@?!]|https?:|www\./.test(line);
}

export function hooksFor(p: BusinessProfile, phoneBooking: boolean): Hook[] {
  const out: Hook[] = [];
  const f = (k: FactKind) => p.facts.find((x) => x.kind === k);
  const push = (line: string, kind: FactKind, score: number) => {
    const fact = f(kind);
    if (fact && validHook(line)) out.push({ line, kind, source: fact.source, score });
  };
  const clinic = /Dental|Audiology|Physio|Aesthetics|Optician|Vet|Podiatry/.test(p.niche);

  if (phoneBooking && !p.bookingSystem) push("Saw that your site asks people to ring to book.", "phone_booking", 10);
  if (f("weekend_closed")) push("I noticed you're closed at weekends, when a lot of people get round to booking.", "weekend_closed", 8);
  if (f("late_opening")) push("Saw that you open late some evenings.", "late_opening", 5);
  const rev = f("reviews");
  if (rev) {
    const r = rev.text.match(/^([45]\.\d)-star/);
    push(r ? `Saw the ${r[1]}-star reviews on your site.` : "Saw the reviews on your site.", "reviews", 6);
  }
  const since = f("since");
  if (since) push(`Saw that ${p.business} has been going since ${since.text.slice(-4)}.`, "since", 6);
  else if (f("years")) {
    const y = f("years")!.text.match(/^(\d+\+?) years (experience|in business|serving)/);
    if (y) push(y[2] === "experience" ? `Saw that you've ${y[1].replace("+", "")} years' experience.` : `Saw that ${p.business} has been going for ${y[1].replace("+", "")} years.`, "years", 4);
  }
  if (p.bookingSystem) push(`Saw that you take bookings through ${p.bookingSystem}.`, "online_booking", clinic ? 4 : 3);
  if (p.chatWidget) push(`I noticed you've ${p.chatWidget === "WhatsApp" ? "a WhatsApp button" : `${p.chatWidget}`} on the site for questions.`, "chat", 3);
  const s = [...p.services].sort((a, b) => a.length - b.length).find((x) => x.split(/\s+/).length <= 4 && !/offer|new client|deal|sale|voucher|%|€|\bfrom\b/i.test(x));
  if (s && s.length < 50) push(`I noticed you offer ${s.toLowerCase().replace(/^our\s+/, "")}.`, "service", 2);
  return out.sort((a, b) => b.score - a.score).slice(0, 5);
}

/* ---------- which pages to read after the home page ---------- */

const WANT: [RegExp, string][] = [
  [/about|our-story|who-we-are/i, "about"],
  [/team|staff|meet|our-people|clinicians|practitioners/i, "team"],
  [/contact|find-us|location|opening|hours/i, "contact"],
  [/book|appointment|schedule/i, "book"],
  [/service|treatment|price|fees|menu/i, "services"],
  [/review|testimonial/i, "reviews"],
];

/** Up to `max` same-site pages worth reading, one per kind (about, team, contact, booking, services, reviews). */
export function pagesToRead(homeHtml: string, homeUrl: string, max = 4): string[] {
  const host = new URL(homeUrl).hostname.replace(/^www\./, "");
  const picked = new Map<string, string>();
  for (const l of links(homeHtml, homeUrl)) {
    let u: URL;
    try {
      u = new URL(l.href);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(u.protocol) || u.hostname.replace(/^www\./, "") !== host) continue;
    if (/\.(pdf|jpe?g|png|gif|webp|zip|docx?|mp4)$/i.test(u.pathname) || u.pathname === "/" || u.pathname === new URL(homeUrl).pathname) continue;
    const key = `${u.pathname} ${l.text}`;
    const kind = WANT.find(([re]) => re.test(key))?.[1];
    if (kind && !picked.has(kind)) picked.set(kind, `${u.origin}${u.pathname}`);
  }
  return [...new Set(picked.values())].slice(0, max);
}

/** A starting URL from what we have: the website, else the business domain of their email. */
export function startUrl(website: string | null | undefined, email?: string | null): string | null {
  const w = (website ?? "").trim();
  if (w) return /^https?:\/\//i.test(w) ? w : `https://${w}`;
  const d = (email ?? "").split("@")[1]?.toLowerCase() ?? "";
  if (!d || /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|mac|aol|protonmail|proton|eircom|gmx)\./.test(d)) return null;
  return `https://${d}`;
}
