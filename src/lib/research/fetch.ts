import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { buildProfile, pagesToRead, type BusinessProfile, type Page } from "./extract";

/*
 * Reads a business's public website: the home page plus up to four of its own pages (about, team, contact, booking,
 * services, reviews). Read-only GETs, nothing else.
 *
 * Because the address can come from a lead, every request (and every redirect) is checked first: http(s) only,
 * ports 80/443, and the host must resolve to public addresses only, so it can't be pointed at this server, the
 * local network or a cloud metadata endpoint. Pages are capped in size and time.
 */

export class ResearchError extends Error {}

const UA = "Mozilla/5.0 (compatible; RinglyResearch/1.0; +https://ringly.ie)";
const MAX_BYTES = 1_500_000;
const PAGE_TIMEOUT_MS = 9_000;
const MAX_REDIRECTS = 4;

/** True for loopback, private, link-local, CGNAT, multicast, reserved and IPv6 local/unique-local addresses. */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (v === 6) {
    const s = ip.toLowerCase();
    const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]);
    return s === "::" || s === "::1" || /^(fc|fd|fe[89ab]|ff)/.test(s) || s.startsWith("64:ff9b:") || s.startsWith("2001:db8");
  }
  return true;
}

async function assertPublic(u: URL) {
  if (!/^https?:$/.test(u.protocol)) throw new ResearchError("Only http and https websites can be read.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new ResearchError("That website uses an unusual port, so it wasn't read.");
  if (u.username || u.password) throw new ResearchError("That address has a password in it, so it wasn't read.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new ResearchError("That isn't a public website.");
  let addrs: { address: string }[];
  try {
    addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new ResearchError(`${host} doesn't exist (no DNS record). Check the website address.`);
  }
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new ResearchError("That isn't a public website.");
}

/** One page's HTML, following redirects (each checked). Returns the final URL. */
export async function fetchPage(url: string, signal?: AbortSignal): Promise<Page> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new ResearchError("That isn't a valid website address.");
  }
  for (let hop = 0; ; hop++) {
    await assertPublic(u);
    let res: Response;
    try {
      res = await fetch(u, {
        redirect: "manual",
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "accept-language": "en-IE,en;q=0.9" },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(PAGE_TIMEOUT_MS)]) : AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
    } catch (e) {
      if (u.protocol === "https:" && hop === 0 && !/abort|timeout/i.test(String(e))) {
        // Some small-business sites still only answer on http.
        u = new URL(u.toString().replace(/^https:/, "http:"));
        continue;
      }
      throw new ResearchError(/timeout|abort/i.test(String(e)) ? `${u.hostname} took too long to answer.` : `Couldn't reach ${u.hostname}.`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      if (hop >= MAX_REDIRECTS) throw new ResearchError(`${u.hostname} redirects too many times.`);
      u = new URL(res.headers.get("location")!, u);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ResearchError(`${u.hostname} answered ${res.status}${res.status === 403 ? " (it blocks automatic reading)" : ""}.`);
    }
    const type = res.headers.get("content-type") ?? "";
    if (type && !/html|xml|text\/plain/i.test(type)) {
      await res.body?.cancel().catch(() => {});
      throw new ResearchError(`${u.toString()} isn't a web page.`);
    }
    return { url: u.toString(), html: await readCapped(res) };
  }
}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    chunks.push(value);
    if (size >= MAX_BYTES) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
}

export type Research = { profile: BusinessProfile; failedPages: string[]; ms: number };

/** Reads the site and builds the profile. Only a failed home page is an error; other pages are skipped quietly. */
export async function researchWebsite(url: string, hint: { business?: string; niche?: string } = {}, signal?: AbortSignal): Promise<Research> {
  const t0 = Date.now();
  const home = await fetchPage(url, signal);
  if (visibleLength(home.html) < 40 && !/<a\b/i.test(home.html)) {
    throw new ResearchError(`${new URL(home.url).hostname} has almost nothing on its home page (it may build the page with JavaScript only).`);
  }
  if (isChallenge(home.html)) {
    throw new ResearchError(`${new URL(home.url).hostname} shows a bot check ("One moment, please") instead of the page, so it can't be read automatically. Open it yourself, or add the details by hand.`);
  }
  const extra = pagesToRead(home.html, home.url, 4);
  const failedPages: string[] = [];
  const more = await Promise.all(
    extra.map((u) =>
      fetchPage(u, signal).catch(() => {
        failedPages.push(u);
        return null;
      }),
    ),
  );
  const pages = [home, ...more.filter((p): p is Page => !!p)];
  return { profile: buildProfile(pages, hint), failedPages, ms: Date.now() - t0 };
}

const visibleLength = (html: string) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>]+>/g, "").replace(/\s+/g, "").length;

/** A bot-protection page (Cloudflare, Sucuri, Wordfence…) instead of the real site. */
export function isChallenge(html: string): boolean {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
  return (
    /^(one moment,? please|just a moment|attention required|please wait|checking your browser|access denied|security check|ddos protection)/i.test(title) ||
    /cf-browser-verification|challenge-platform|cf_chl_opt|sucuri_cloudproxy|wordfence-blocked|captcha-delivery/i.test(html)
  );
}
