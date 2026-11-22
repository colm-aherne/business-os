/* apps-script/google-business/GoogleBusiness.gs, run in Node against a simulated queue sheet and Business Profile API.
 * Nothing reaches Google. Run: npm run test:social */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = fs.readFileSync(path.join(root, "apps-script", "google-business", "GoogleBusiness.gs"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(root, "apps-script", "google-business", "appsscript.json"), "utf8"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

const HEAD = ["id", "publish_at", "image_file_id", "facebook", "instagram", "fb_post_id", "ig_media_id", "status", "error", "tiktok", "layout", "eyebrow", "headline", "body", "source"];
const H = 36e5;

function world({ rows, props = {}, apiFails = () => null } = {}) {
  const data = [HEAD.slice(), ...rows.map((o) => HEAD.map((k) => o[k] ?? ""))];
  const sheet = {
    getLastColumn: () => data[0].length,
    getDataRange: () => ({ getValues: () => data.map((r) => data[0].map((_, j) => r[j] ?? "")) }),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => data[r - 1 + i]?.[c - 1 + j] ?? "")),
      setValue: (v) => { (data[r - 1] ??= [])[c - 1] = v; },
    }),
  };
  const p = new Map(Object.entries(props));
  const trig = [];
  const posts = [];
  const calls = [];
  const logs = [];
  const ctx = {
    console: { log: (...a) => logs.push(a.join(" ")) },
    SpreadsheetApp: { openById: (id) => { if (id !== "1S7MwTs3DOqbJFcjjo8rFkhV_DsqxXqHwVIju0C98Lp4") throw new Error("wrong sheet"); return { getSheetByName: (n) => (n === "Queue" ? sheet : null) }; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => p.get(k) ?? null, setProperty: (k, v) => p.set(k, String(v)), deleteProperty: (k) => p.delete(k) }) },
    ScriptApp: {
      getOAuthToken: () => "tok",
      getProjectTriggers: () => trig.map((h) => ({ getHandlerFunction: () => h })),
      deleteTrigger: (t) => trig.splice(trig.indexOf(t.getHandlerFunction()), 1),
      newTrigger: (h) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => trig.push(h) }) }) }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Utilities: { formatDate: (d) => new Date(d.getTime()).toISOString().slice(0, 10) },
    UrlFetchApp: {
      fetch: (url, o) => {
        calls.push([o.method, url]);
        const bad = apiFails(url, o);
        if (bad) return { getResponseCode: () => bad.code, getContentText: () => JSON.stringify({ error: { message: bad.message } }) };
        let body = {};
        if (url.endsWith("/accounts")) body = { accounts: [{ name: "accounts/111" }] };
        else if (url.includes("/locations?")) body = { locations: [{ name: "locations/999", title: "Ringly", websiteUri: "https://ringly.ie" }] };
        else if (url.endsWith("/localPosts") && o.method === "post") { posts.push(JSON.parse(o.payload)); body = { name: `accounts/111/locations/999/localPosts/p${posts.length}` }; }
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(body) };
      },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(SOURCE, ctx);
  const col = () => data[0].indexOf("gbp");
  return { data, p, trig, posts, calls, logs, run: (fn) => vm.runInContext(`${fn}()`, ctx), gbp: (id) => data.find((r) => r[0] === id)?.[col()] ?? "" };
}

const now = Date.now();
const went = (id, msAgo, extra = {}) => ({ id, publish_at: new Date(now - msAgo), status: "done", fb_post_id: "make 1", image_file_id: "img-" + id, facebook: `Missed calls cost you work.\n\nRingly answers them. ringly.ie\n\n#smallbusiness #ireland`, headline: "Head " + id, source: "auto", ...extra });

/* ---- setup ---- */
{
  const w = world({ rows: [] });
  w.run("gbpSetup");
  ok(w.p.get("GBP_LOCATION") === "accounts/111/locations/999" && w.p.get("GBP_TITLE") === "Ringly", "setup finds the profile and remembers it as the posts API addresses it");
  ok(w.calls.every(([m]) => m === "get"), "setup only reads");
  let threw = "";
  try { w.run("gbpTick"); } catch (e) { threw = e.message; }
  ok(!threw && w.posts.length === 0, "nothing posts while it's off");
  w.run("gbpOn");
  ok(w.trig.filter((h) => h === "gbpTick").length === 1 && w.p.get("GBP_ON") === "1", "gbpOn installs one 15-minute check");
  w.run("gbpOn");
  ok(w.trig.filter((h) => h === "gbpTick").length === 1, "and switching on again doesn't add a second");
  w.run("gbpOff");
  ok(w.trig.length === 0 && w.p.get("GBP_ON") === "0", "gbpOff removes it");
}

/* ---- which posts go ---- */
{
  const rows = [
    went("a1", 3 * H),
    went("a2", 2 * H),
    went("a3", 1 * H),
    { id: "w1", publish_at: new Date(now - 0.1 * H), status: "", source: "auto", headline: "Not out yet" },
    { id: "f1", publish_at: new Date(now - 0.5 * H), status: "failed", source: "auto" },
    { id: "s1", publish_at: new Date(now - 0.4 * H), status: "skipped", source: "auto" },
    { id: "fut", publish_at: new Date(now + 2 * H), source: "auto" },
    went("hand", 0.2 * H, { source: "" }),
    went("old", 30 * H),
  ];
  const w = world({ rows, props: { GBP_ON: "1", GBP_ON_AT: String(now - 4 * H), GBP_LOCATION: "accounts/111/locations/999" } });
  w.run("gbpDryRun");
  ok(w.posts.length === 0 && /\+ Head a1/.test(w.logs.join("\n")) && /\+ Head a2/.test(w.logs.join("\n")), "the dry run lists what it would post and posts nothing");
  ok(w.data[0].includes("gbp"), "the gbp column is added to the queue the first time");
  w.run("gbpTick");
  ok(w.posts.length === 2 && w.gbp("a1").startsWith("gbp accounts/111") && w.gbp("a2").startsWith("gbp "), "the first 2 of the day that went out on Facebook are posted");
  ok(w.gbp("a3") === "-", "the rest of the day is marked as not for Google");
  ok(w.gbp("w1") === "" && w.gbp("fut") === "", "posts not out on Facebook yet are left for later");
  ok(w.gbp("f1") === "-" && w.gbp("s1") === "-", "failed and skipped posts never go to Google");
  ok(w.gbp("hand") === "" && w.gbp("old") === "", "posts scheduled by hand, and anything before switching on, are left alone");
  const b = w.posts[0];
  ok(b.topicType === "STANDARD" && b.languageCode === "en-GB" && b.callToAction.actionType === "LEARN_MORE" && b.callToAction.url === "https://ringly.ie", "a What's new post with a Learn more button to ringly.ie");
  ok(b.media[0].mediaFormat === "PHOTO" && b.media[0].sourceUrl.endsWith("/img-a1"), "with the post's image");
  ok(!/#/.test(b.summary) && /Ringly answers them/.test(b.summary), "the Facebook caption without its hashtag line");
  ok(w.calls.filter(([m]) => m === "post").every(([, u]) => u === "https://mybusiness.googleapis.com/v4/accounts/111/locations/999/localPosts"), "posts go to the profile's localPosts endpoint only");
  const before = w.posts.length;
  w.run("gbpTick");
  ok(w.posts.length === before, "running again posts nothing twice");
}

/* ---- limits and failures ---- */
{
  const rows = [went("x1", 1 * H), went("x2", 0.5 * H), went("late", 8 * H)];
  const w = world({ rows, props: { GBP_ON: "1", GBP_ON_AT: String(now - 10 * H), GBP_LOCATION: "accounts/111/locations/999", GBP_PER_DAY: "5" }, apiFails: (u) => (u.includes("localPosts") ? { code: 403, message: "Google My Business API has not been used in project 123" } : null) });
  w.run("gbpTick");
  ok(w.gbp("late").startsWith("skipped: more than 6 hours"), "a post more than 6 hours after it went out is skipped, not posted late");
  ok(/^failed: Google refused/.test(w.gbp("x1")) && /approved/.test(w.gbp("x1")), "a refusal is written to the row and says what to check");
  const big = "word ".repeat(400);
  const w2 = world({ rows: [went("long", 1 * H, { facebook: big })], props: { GBP_ON: "1", GBP_ON_AT: String(now - 2 * H), GBP_LOCATION: "accounts/111/locations/999" } });
  w2.run("gbpTick");
  ok(w2.posts[0].summary.length <= 1500 && w2.posts[0].summary.endsWith("…"), "long captions are cut to Google's 1500 characters");
  const w3 = world({ rows: [went("z", 1 * H)], props: { GBP_ON: "1", GBP_ON_AT: String(now - 2 * H), GBP_LOCATION: "accounts/111/locations/999", GBP_PER_DAY: "0" } });
  w3.run("gbpTick");
  ok(w3.posts.length === 0 && w3.gbp("z") === "-", "GBP_PER_DAY 0 sends nothing");
}

/* ---- it touches nothing else ---- */
ok(!/GmailApp|MailApp|DriveApp|graph\.facebook|hook\.|tiktok/i.test(SOURCE.replace(/\/\*[\s\S]*?\*\//g, "")), "it only reads the queue and calls the Business Profile API");
ok(MANIFEST.oauthScopes.includes("https://www.googleapis.com/auth/business.manage") && MANIFEST.oauthScopes.length === 4, "the manifest asks for just the four permissions it needs");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
