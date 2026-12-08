/* The Socials page's data (src/lib/ringly/social.ts) against a fake Ringly Social Queue sheet. Run: npm run test:social */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const { loadSocial, skipSocialPost, parseQueue, cellTime, SOCIAL_SHEET_ID } = await jiti.import(path.join(root, "src/lib/ringly/social.ts"));
const { MAIN_SENDER } = await jiti.import(path.join(root, "src/lib/ringly/config.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };
const refuses = async (fn, re, m) => { try { await fn(); ok(false, m + " (no error)"); } catch (e) { ok(re.test(e.message), m + " (" + e.message + ")"); } };

/* ---- times: Sheets serial dates are wall-clock in the sheet's zone ---- */
const serial = (y, mo, d, h, mi) => (Date.UTC(y, mo - 1, d, h, mi) / 864e5) + 25569;
ok(cellTime(serial(2026, 11, 22, 19, 30), "Europe/Dublin") === Date.UTC(2026, 10, 22, 19, 30), "a winter Dublin time is UTC+0");
ok(cellTime(serial(2026, 7, 1, 8, 0), "Europe/Dublin") === Date.UTC(2026, 6, 1, 7, 0), "a summer Dublin time is UTC+1");
ok(cellTime("2026-07-01T08:00:00", "Europe/Dublin") === Date.UTC(2026, 6, 1, 7, 0), "a text time without a zone is read in the sheet's zone");
ok(cellTime("2026-07-01T08:00:00Z", "Europe/Dublin") === Date.UTC(2026, 6, 1, 8, 0), "a time with a zone is taken as it is");
ok(Number.isNaN(cellTime("", "Europe/Dublin")), "an empty cell isn't a time");

/* ---- a queue ---- */
const HEAD = ["id", "publish_at", "image_file_id", "facebook", "instagram", "fb_post_id", "ig_media_id", "status", "error", "tiktok", "layout", "eyebrow", "headline", "body", "source"];
const now = Date.now(), H = 36e5;
const at = (ms) => { const d = new Date(ms); return serial(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes()); };
const row = (o) => HEAD.map((k) => o[k] ?? "");
function queue() {
  return [
    HEAD,
    row({ id: "p1", publish_at: at(now - 5 * H), image_file_id: "img1", facebook: "FB one", instagram: "IG one", fb_post_id: "make 2026", ig_media_id: "make", status: "done", tiktok: "inbox p_1", headline: "Posted one", source: "auto" }),
    row({ id: "p2", publish_at: at(now - 3 * H), fb_post_id: "make 2026", ig_media_id: "make", status: "done", headline: "TikTok waiting", source: "auto" }),
    row({ id: "p3", publish_at: at(now - 2 * H), status: "failed", error: "Make answered 500", headline: "Failed one", source: "auto" }),
    row({ id: "p4", publish_at: at(now + 2 * H), facebook: "FB four", headline: "Later today", source: "auto" }),
    row({ id: "p5", publish_at: at(now + 20 * H), headline: "Tomorrow", source: "auto" }),
    row({ id: "p6", publish_at: at(now + 22 * H), status: "skipped", headline: "Skipped one", source: "auto" }),
    row({ id: "p7", publish_at: at(now + 23 * H), fb_post_id: "scheduled in Business Suite", ig_media_id: "scheduled in Business Suite", tiktok: "-", headline: "By hand" }),
    row({ id: "old", publish_at: at(now - 10 * 864e5), status: "done", fb_post_id: "x", source: "auto" }),
    row({ id: "", publish_at: at(now), headline: "blank id" }),
  ];
}

const parsed = parseQueue({ head: Object.fromEntries(HEAD.map((h, i) => [h, i])), rows: queue().slice(1), timeZone: "UTC" }, now);
const P = Object.fromEntries(parsed.posts.map((p) => [p.id, p]));
ok(parsed.posts.length === 7 && !P.old, "only the last 3 days and ahead, and only rows with an id");
ok(parsed.posts.map((p) => p.id).join() === "p1,p2,p3,p4,p5,p6,p7", "in time order");
ok(parsed.instagramOn && parsed.tiktokOn, "Instagram and TikTok count as on when recent posts went there");
ok(P.p1.facebook === "posted" && P.p1.instagram === "posted" && P.p1.tiktok === "drafted", "a sent post: posted, posted, and a draft in the TikTok inbox");
ok(P.p1.image.includes("img1") && P.p1.facebookCaption === "FB one" && P.p1.instagramCaption === "IG one", "it carries its image and both captions");
ok(P.p2.tiktok === "waiting", "TikTok not sent yet after Facebook went out shows as waiting");
ok(P.p3.facebook === "failed" && P.p3.error === "Make answered 500", "a failure shows, with its error");
ok(P.p4.facebook === "scheduled" && P.p4.instagram === "scheduled" && P.p4.tiktok === "scheduled" && P.p4.canSkip && !P.p4.canRestore, "a planned post is scheduled everywhere and can be skipped");
ok(P.p6.facebook === "skipped" && P.p6.canRestore && !P.p6.canSkip, "a skipped post can be brought back");
ok(P.p7.facebook === "scheduled" && P.p7.tiktok === "none" && !P.p7.canSkip, "a post scheduled by hand can't be skipped here");
ok(!P.p1.canSkip && !P.p3.canSkip, "posts that went out (or failed) can't be skipped");
ok(!parsed.googleOn && parsed.posts.every((p) => p.google === "none"), "without the Google Business poster, nothing shows as going to Google");

/* ---- Google Business Profile (apps-script/google-business writes the gbp column) ---- */
{
  const G = [...HEAD, "gbp"];
  const g = (o) => G.map((k) => o[k] ?? "");
  const rows = [
    g({ id: "g1", publish_at: at(now - 5 * H), fb_post_id: "make", status: "done", source: "auto", gbp: "gbp accounts/1/locations/2/localPosts/9" }),
    g({ id: "g2", publish_at: at(now - 4 * H), fb_post_id: "make", status: "done", source: "auto", gbp: "-" }),
    g({ id: "g3", publish_at: at(now - 3 * H), fb_post_id: "make", status: "done", source: "auto", gbp: "failed: Google refused" }),
    g({ id: "g4", publish_at: at(now - 0.1 * H), fb_post_id: "make", status: "done", source: "auto" }),
    g({ id: "g5", publish_at: at(now + 3 * H), source: "auto" }),
    g({ id: "g6", publish_at: at(now + 4 * H), status: "skipped", source: "auto" }),
  ];
  const r = parseQueue({ head: Object.fromEntries(G.map((h, i) => [h, i])), rows, timeZone: "UTC" }, now);
  const Q = Object.fromEntries(r.posts.map((p) => [p.id, p]));
  ok(r.googleOn, "Google counts as on once the poster has written to recent posts");
  ok(Q.g1.google === "posted" && Q.g2.google === "none" && Q.g3.google === "failed", "posted, not for Google, and failed read from the gbp column");
  ok(Q.g4.google === "waiting", "a post just out on Facebook waits for the poster's next check");
  ok(Q.g5.google === "none" && Q.g6.google === "skipped", "a planned post isn't promised to Google; a skipped one shows skipped");
}

/* ---- against the fake sheet ---- */
let sheet = queue();
const writes = [];
let failNext = 0;
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  if (!u.pathname.includes(SOCIAL_SHEET_ID)) return new Response("{}", { status: 404 });
  if (failNext > 0) { failNext--; return new Response("{}", { status: 503 }); }
  if (u.searchParams.get("fields") === "properties.timeZone") return Response.json({ properties: { timeZone: "UTC" } });
  const range = decodeURIComponent(u.pathname.split("/values/")[1] ?? "");
  if ((init.method ?? "GET") === "GET") return Response.json({ values: sheet });
  const m = range.match(/^Queue!([A-Z]+)(\d+)$/);
  const col = m[1].charCodeAt(0) - 65, r = Number(m[2]) - 1;
  sheet[r][col] = JSON.parse(init.body).values[0][0];
  writes.push(range);
  return Response.json({});
};
const deps = (connected = true) => ({ token: async (e) => { if (!connected || e !== MAIN_SENDER) throw new Error("not connected"); return "tok"; }, cache: null });

failNext = 1;
const data = await loadSocial(deps());
ok(data.posts.length === 7 && data.timeZone === "UTC" && data.sheetUrl.includes(SOCIAL_SHEET_ID), "loads through the main account (and gets past a busy answer)");
await refuses(() => loadSocial(deps(false)), /Connect .* first/, "without the main account it says what to connect");

const r = await skipSocialPost(deps(), { id: "p5", skip: true });
ok(r.status === "skipped" && sheet[5][HEAD.indexOf("status")] === "skipped" && writes.at(-1) === "Queue!H6", "skip writes 'skipped' into that post's status cell only");
await skipSocialPost(deps(), { id: "p5", skip: false });
ok(sheet[5][HEAD.indexOf("status")] === "", "and bringing it back clears it");
const before = writes.length;
await skipSocialPost(deps(), { id: "p6", skip: true });
ok(writes.length === before, "skipping a post that's already skipped writes nothing");
await refuses(() => skipSocialPost(deps(), { id: "p1", skip: true }), /already gone out/, "a post that went out can't be skipped");
await refuses(() => skipSocialPost(deps(), { id: "p7", skip: true }), /Only autopilot posts/, "a post scheduled by hand can't be skipped");
await refuses(() => skipSocialPost(deps(), { id: "nope", skip: true }), /isn't in the queue/, "an unknown post is refused");
sheet[4][HEAD.indexOf("publish_at")] = at(now - 60_000);
await refuses(() => skipSocialPost(deps(), { id: "p4", skip: true }), /time has come/, "a post whose time has come can't be changed");

/* ---- nothing here posts ---- */

/* ---- the Social tab's tracker: history of what went out ---- */
{
  const old = row({ id: "forty", publish_at: at(now - 40 * 864e5), fb_post_id: "123_456", status: "done", headline: "Forty days ago", source: "auto" });
  const ancient = row({ id: "ancient", publish_at: at(now - 120 * 864e5), fb_post_id: "1", status: "done", source: "auto" });
  const h = parseQueue({ head: Object.fromEntries(HEAD.map((x, i) => [x, i])), rows: [...queue().slice(1), old, ancient], timeZone: "UTC" }, now).history;
  ok(h.map((p) => p.id).join() === "p3,p2,p1,old,forty", "history: past posts in the last 90 days, newest first, none from the future");
  ok(!parsed.posts.some((p) => p.id === "old"), "the autopilot list still shows only the last 3 days");
  ok(h.find((p) => p.id === "forty").facebookUrl === "https://www.facebook.com/123_456", "a real Facebook post id links to the post");
  ok(h.find((p) => p.id === "p1").facebookUrl === "", "a Make receipt is not a link");
}
const src = fs.readFileSync(path.join(root, "src/lib/ringly/social.ts"), "utf8");
ok(!/graph\.facebook|hook\.|make\.com|tiktokapis|UrlFetch/.test(src), "social.ts only reads and edits the queue sheet; it never posts");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
