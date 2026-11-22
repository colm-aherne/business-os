/* Ringly outreach in Business OS: tests for src/lib/ringly (ported from ringly-outreach/test/netlify-test.mjs),
 * run against a fake Google that throws if anything tries to send an email. Run: npm run test:ringly
 *
 * If the Ringly repo is next to this one (or RINGLY_REPO points at it), the copied code is also checked against it, so
 * the two can't drift apart unnoticed. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { MASTER, OPT, OUTREACH_COLS, SENDERS, addSheet, fakeDeps, installFakeGoogle, msg, newState } from "./fake-google.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: {
    "server-only": path.join(root, "node_modules", "server-only", "empty.js"),
    "@": path.join(root, "src"),
  },
});
const core = await jiti.import(path.join(root, "src/lib/ringly/core.ts"));
// These tests edit the fake mailbox between calls, so each call starts without core.ts's short-lived Gmail read cache
// (that cache has its own test below).
const fresh = (fn) => (...a) => { core.forgetGoogleReads(); return fn(...a); };
const { UserError, isBotReply } = core;
const [accountQueue, accountState, conversation, saveOutreach, saveScript, saveSettings, skipDraft, team] =
  [core.accountQueue, core.accountState, core.conversation, core.saveOutreach, core.saveScript, core.saveSettings, core.skipDraft, core.team].map(fresh);
const { SENDERS: CONFIG_SENDERS } = await jiti.import(path.join(root, "src/lib/ringly/config.ts"));
const P = await jiti.import(path.join(root, "src/lib/ringly/ported.js"));

const ringly = [process.env.RINGLY_REPO, "C:/Users/Colm/Ringly/ringly-outreach", path.join(root, "..", "ringly-outreach")].find(
  (d) => d && fs.existsSync(path.join(d, "netlify/lib/dashboard.mts")),
);
const readFrom = (base, f) => fs.readFileSync(path.join(base, f), "utf8").replace(/\r\n/g, "\n");
const read = (f) => readFrom(root, f);
let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };
const refuses = async (fn, re, m) => { try { await fn(); ok(false, m + " (no error)"); } catch (e) { ok(re.test(e.message), m + " (" + e.message + ")"); } };

const [A, B, , COLM] = SENDERS;
const now = Date.now(), H = 36e5, D = 864e5;
const syncedAt = new Date(now - 5 * H).toISOString();
const isoNow = (t) => new Date(t).toISOString().slice(0, 19);

function world() {
  const s = newState();
  addSheet(s, A, {
    Outreach: [
      { threadId: "t1", email: "info@oak.ie", business: "Oak Dental", niche: "Dental", subject: "enquiries at Oak Dental", sent: "2026-11-01", script: "1", status: "Sent", updated: isoNow(now - 3 * D) },
      { threadId: "t2", email: "info@elm.ie", business: "Elm Physio", niche: "Physio", subject: "calls at Elm Physio", sent: "2026-11-02", script: "2", status: "Interested", manual: "1", updated: isoNow(now - 3 * D) },
      { threadId: "t5", email: "info@bad.ie", business: "Bad Address", niche: "Other", subject: "idea", sent: "2026-11-02", script: "2", status: "Sent", updated: isoNow(now - 3 * D) },
    ],
    Leads: [{ id: "l1", added: "2026-11-08", business: "Ash Vets", name: "Mary", email: "hello@ash.ie", niche: "Vet", location: "Naas", script: "3 · Calls" }],
    Templates: [{ id: "t1", name: "One", subject: "s1", body: "b1" }, { id: "t2", name: "Two", subject: "s2", body: "b2" }],
    Meta: [{ key: "lastSync", value: syncedAt }, { key: "templatesRev", value: "111" }, { key: "lastLeadRun", value: '{"at":"2026-11-09T07:00:00","count":5,"note":"x"}' }],
  });
  const g = s.gmail[A].threads;
  g.t1 = [msg({ id: "m1", thread: "t1", labels: ["SENT"], at: now - 3 * D, from: "Colm <" + A + ">", to: "info@oak.ie", subject: "enquiries at Oak Dental", body: "Hi\n\n" + OPT }),
    msg({ id: "m2", thread: "t1", labels: ["INBOX"], at: now - H, from: "Oak Reception <info@oak.ie>", to: A, subject: "Re: enquiries at Oak Dental", body: "Yes please send it over\n\nOn Mon 1 Nov, Colm wrote:\n> Hi" })];
  g.t2 = [msg({ id: "m3", thread: "t2", labels: ["SENT"], at: now - 3 * D, from: A, to: "info@elm.ie", subject: "calls", body: OPT }),
    msg({ id: "m4", thread: "t2", labels: ["INBOX"], at: now - H, from: "info@elm.ie", to: A, subject: "Re: calls", body: "no thanks" })];
  g.t3 = [msg({ id: "m5", thread: "t3", labels: ["SENT"], at: now - 2 * H, from: "Colm <" + A + ">", to: "hello@ash.ie", subject: "calls at Ash Vets", body: "Hi\n\n" + OPT })];
  g.t4 = [msg({ id: "m6", thread: "t4", labels: ["INBOX"], at: now - H, from: "Newsletter <news@shop.ie>", to: A, subject: "Sale", body: "buy" })];
  g.t6 = [msg({ id: "m7", thread: "t6", labels: ["INBOX"], at: now - H, from: "mailer-daemon@googlemail.com", to: A, subject: "Delivery failure", body: "Address not found: info@bad.ie" })];
  const dr = (id, thread, o) => { const m = msg({ id: "dm" + id, thread, labels: ["DRAFT"], at: now - D, from: A, ...o }); s.gmail[A].threads[thread] = (s.gmail[A].threads[thread] || []).concat(m); s.gmail[A].drafts[id] = { id, message: m }; };
  dr("d1", "td1", { to: "a@one.ie", subject: "idea for One", body: "Hello\n\n" + OPT });
  dr("d2", "td2", { to: "b@two.ie", subject: "Re: thanks", body: "Hello\n\n" + OPT });
  dr("d3", "td3", { to: "c@three.ie", subject: "RINGLY TEMPLATES (used by the lead finder, do not send)", body: "[] " + OPT });
  dr("d4", "td4", { to: "d@four.ie", subject: "no opt out", body: "Hello" });
  dr("d5", "td5", { to: "e@five.ie", subject: "{{business}} gap", body: "Hello\n\n" + OPT });
  dr("d6", "t2", { to: "info@elm.ie", subject: "in a thread", body: "Hello\n\n" + OPT });
  return s;
}

/* ---- the copies still match the Ringly repo ---- */
ok(JSON.stringify(CONFIG_SENDERS) === JSON.stringify(SENDERS), "config.ts has the five senders in order");
if (!ringly) {
  console.log("skip  drift checks: the ringly-outreach repo isn't next to this one (set RINGLY_REPO to run them)");
} else {
  const fromImports = (s) => s.slice(s.indexOf("\nimport ") + 1).replace(/from "\.\/(config|ported)(\.mts)?";/g, 'from "./$1";');
  ok(fromImports(read("src/lib/ringly/ported.js")) === fromImports(readFrom(ringly, "netlify/lib/ported.mts")), "ported.js is identical to Ringly's ported.mts");
  const ROUTES = "/* ---------------- routes ---------------- */";
  const body = (s) => s.slice(s.indexOf("export type Deps"), s.includes(ROUTES) ? s.indexOf(ROUTES) : undefined).trim();
  // The bot-detection block is a documented divergence (see ringly-divergence in core.ts); everything else must match.
  // So is the gentler Google fetch helper, which replaces Ringly's g().
  const ours = body(read("src/lib/ringly/core.ts")).replace(/\/\* ringly-divergence:start[\s\S]*?ringly-divergence:end \*\/\n/g, "");
  const theirs = body(readFrom(ringly, "netlify/lib/dashboard.mts"))
    .replace(/\/\* The bot's replies are logged only[\s\S]*?export const isBotReply = .*\n/, "")
    .replace(/\/\* A Google API call\. Retries once[\s\S]*?\n}\n/, "");
  ok(ours === theirs, "core.ts matches Ringly's dashboard.mts line for line (apart from the documented bot-wording fix)");
  const live = vm.runInNewContext(readFrom(ringly, "src/Code.gs").match(/const SENDERS = \[[\s\S]*?\];/)[0].replace(/\/\/.*$/gm, "") + "; SENDERS");
  ok(JSON.stringify([...live]) === JSON.stringify(CONFIG_SENDERS), "same senders, same order as the live Apps Script Code.gs");
}

/* ---- the bot's own replies are recognised ---- */
if (ringly) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext('const SENDER_PHONE="089 256 4906";\n' + readFrom(ringly, "src/AutoReply.gs") + "\nthis.f = autoReplyText_;", ctx);
  const said = [["next month maybe", "maybe"], ["call me", "maybe"], ["how much is it", "maybe"], ["sure", "yes"], ["does it work?", "maybe"], ["ok", "maybe"]];
  const texts = said.map(([s, t]) => ctx.f(s, t, "Mary"));
  ok(new Set(texts.map((t) => t.kind)).size === 6 && texts.every((t) => isBotReply(t.text)), "all six auto-reply wordings are recognised as the bot");
  ok(!isBotReply("Hi Mary,\n\nThanks for the note. I'll call you Tuesday.\n\nColm"), "a hand-written reply isn't");
}

const s = world(), restore = installFakeGoogle(s), deps = fakeDeps(s);

/* ---- one account's data ---- */
{
  s.writes.length = 0;
  const st = await accountState(deps, A), row = (b) => st.outreach.find((r) => r.business === b);
  ok(st.outreach.length === 4 && st.leads.length === 1 && st.templates.length === 2 && st.templatesRev === "111", "reads the sheet's rows, leads and scripts");
  ok(st.outreach.every((r) => r.account === A && r.threadId.startsWith("0_")), "rows are labelled with their account and carry a packed id");
  ok(row("Oak Dental").status === "Interested" && row("Oak Dental").replyType === "yes", "a reply newer than the sheet is picked up from Gmail and sorted");
  ok(row("Oak Dental").lastReplySnippet === "Yes please send it over", "quoted text is cut from the snippet");
  ok(row("Elm Physio").status === "Interested" && row("Elm Physio").replyType === "no", "a status set by hand is kept, as in the sheet");
  ok(row("Ash Vets") && row("Ash Vets").status === "Sent" && row("Ash Vets").location === "Naas", "an email sent since the last sync appears, matched to its lead");
  ok(row("Bad Address").status === "Bounced", "a bounce in its own thread marks the right row");
  ok(!st.outreach.some((r) => /shop/.test(r.email)), "other mail is ignored");
  ok(st.syncComplete, "reports a complete sync");
  ok(s.writes.length === 0, "loading the page writes nothing at all");
}

/* ---- queue ---- */
{
  const q = await accountQueue(deps, A);
  ok(q.length === 1 && q[0].to === "a@one.ie" && q[0].id === "0_d1" && q[0].account === A, "the queue holds only real outreach drafts (not replies, RINGLY, no opt-out, placeholders, or drafts in a thread)");
}

/* ---- conversation ---- */
{
  const bot = msg({ id: "m9", thread: "t1", labels: ["SENT"], at: now - 30 * 6e4, from: A, to: "info@oak.ie", subject: "Re: x", body: "Hi Oak,\n\nBrilliant, thanks. I'll build it from your website and send you the link to test. If you'd like to talk it through first, ring me any time on 089 256 4906.\n\nBest,\nColm" });
  s.gmail[A].threads.t1.push(bot);
  const c = await conversation(deps, "0_t1");
  ok(c.length === 3 && c[0].mine && !c[1].mine, "conversation marks who wrote what");
  ok(c[1].body === "Yes please send it over", "quoted text is removed");
  ok(c[2].bot && c[2].mine && !c[0].bot, "the bot's reply is flagged");
  s.gmail[A].threads.t1.pop();
  await refuses(() => conversation(deps, "9_t1"), /isn't recognised/, "a made-up account number is refused");
  await refuses(() => conversation(deps, "t1"), /isn't recognised/, "an id with no account is refused");
}

/* ---- editing a row ---- */
{
  const sheet = "sheet-" + A, C = OUTREACH_COLS;
  s.writes.length = 0;
  await saveOutreach(deps, "0_t1", { status: "Interested", notes: "rang them", evil: "x", manual: "" });
  const t = s.sheets[sheet].Outreach, row = t[1];
  ok(row[C.indexOf("status")] === "Interested" && row[C.indexOf("manual")] === "1" && row[C.indexOf("notes")] === "rang them", "status and notes are saved, and marked as set by hand");
  ok(s.writes.every((w) => /^Outreach![A-T]2$/.test(w.range)) && s.writes.length === 3, "only those cells are written, never the whole table");
  await saveOutreach(deps, "0_t1", { status: "Sent" });
  ok(s.sheets[sheet].Outreach[1][C.indexOf("manual")] === "", "going back to an automatic status clears the mark");
  const before = t.length;
  await saveOutreach(deps, "0_t3", { status: "Interested" });
  const added = t[t.length - 1];
  ok(t.length === before + 1 && added[0] === "t3" && added[C.indexOf("status")] === "Interested" && added[C.indexOf("business")] === "Ash Vets", "a thread not yet in the sheet is added with the edit");
  await saveOutreach(deps, "0_t3", { notes: "again" });
  ok(t.length === before + 1 && t[t.length - 1][C.indexOf("notes")] === "again", "editing it again updates that row, no duplicate");
  t.pop();
  await refuses(() => saveOutreach(deps, "0_t1", { status: "Hacked" }), /isn't recognised/, "unknown status refused");
  await refuses(() => saveOutreach(deps, "0_t1", { evil: "x" }), /Nothing to save/, "unknown fields refused");
  await refuses(() => saveOutreach(deps, "0_nope", { notes: "x" }), /no longer in the list/, "a thread that doesn't exist is refused");
}

/* ---- scripts ---- */
{
  const sheet = "sheet-" + A;
  s.writes.length = 0;
  await refuses(() => saveScript(deps, A, { id: "t1", name: "N", subject: "S", body: "B" }, "stale"), /changed since this page loaded/, "an out-of-date page can't overwrite scripts");
  await refuses(() => saveScript(deps, A, { id: "t1", name: "N", subject: "S", body: "B" }, undefined), /changed since this page loaded/, "a page with no version can't either");
  ok(s.writes.length === 0, "refused saves write nothing");
  const r = await saveScript(deps, A, { id: "t2", name: "N", subject: "S", body: "B" }, "111");
  const T = s.sheets[sheet];
  ok(T.Templates[2].join("|") === "t2|N|S|B" && T.Templates[1].join("|") === "t1|One|s1|b1", "saves that one script only");
  ok(T.Meta.find((m) => m[0] === "templatesRev")[1] === r.rev && r.rev !== "111", "moves the version on");
  ok(s.writes.some((w) => w.trash === "td3") && s.writes.some((w) => /^RINGLY TEMPLATES/.test(w.draft || "")), "refreshes the lead finder's draft copy");
  const mirror = (await accountQueue(deps, A)).filter((q) => /RINGLY/.test(q.subject));
  ok(mirror.length === 0, "that copy never enters the send queue");
  await refuses(() => saveScript(deps, "someone@else.ie", { id: "t1" }, "1"), /Not a sending account/, "only sending accounts");
}

/* ---- skipping a draft ---- */
{
  await refuses(() => skipDraft(deps, "0_d2"), /left alone/, "a reply being written can't be binned");
  await refuses(() => skipDraft(deps, "0_d6"), /left alone/, "nor a draft inside a conversation");
  ok(!!s.gmail[A].threads.t2, "that conversation is untouched");
  await skipDraft(deps, "0_d1");
  ok(!s.gmail[A].drafts.d1 && s.writes.some((w) => w.trash === "td1"), "a waiting draft goes to the Bin");
}

/* ---- settings and totals ---- */
{
  const tab = s.sheets[MASTER];
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Dublin" }).format(new Date());
  tab.Senders = [[A, today, "7", "15"], [B, "2020-01-01", "9", "10"], ["other@x.ie", today, "99", "99"]];
  let t = await team(deps, COLM);
  ok(t.reported[A].sent === 7 && t.reported[A].cap === 15 && t.reported[B].sent === 0 && t.reported[B].cap === 10 && !t.reported["other@x.ie"], "each account's sends today, ignoring old days and strangers");
  ok(t.settings.rev === "" && t.settings.values.accounts[COLM].perDay === 40 && t.sendWindow === "every day 09:30-16:30", "defaults before anything is saved");
  ok(Object.keys(t.niche).length === 30, "the page gets every niche's wording");

  const v = JSON.parse(JSON.stringify(t.settings.values));
  v.accounts[A] = { mode: "fixed", perDay: 33, followUps: 0 };
  v.start = 600;
  s.writes.length = 0;
  let saved = await saveSettings(deps, COLM, v, "");
  ok(saved.rev && saved.values.accounts[A].perDay === 33 && saved.values.start === 600 && saved.updatedBy === COLM, "settings save and read back");
  ok(tab["Ringly Settings"].find((r) => r[0] === "start")[1] === "10:00", "times are stored as Apps Script reads them (10:00)");
  ok(tab["Ringly Settings"].find((r) => r[0] === "days")[1] === "Mon Tue Wed Thu Fri Sat Sun", "days too");
  ok(tab["Ringly Settings"].find((r) => r[0] === "account " + A + " perDay")[1] === "33", "per-account rows use Apps Script's key names");
  ok(s.writes[0].range && !s.writes[0].clear, "the tab is overwritten first, so a sender never reads it empty");
  /* The running Apps Script code, reading what Netlify wrote. */
  const back = P.settingsDefaults_();
  P.applyRows_(back, Object.fromEntries(tab["Ringly Settings"].slice(1).map((r) => [r[0], r[1]])));
  ok(back.start === 600 && back.accounts[A].mode === "fixed", "the sender's own reader understands it");

  await refuses(() => saveSettings(deps, COLM, v, ""), /changed on another dashboard/, "an out-of-date page can't overwrite settings");
  await refuses(() => saveSettings(deps, COLM, { ...v, start: 1000, end: 900 }, saved.rev), /stop after it starts/, "bad values refused");
  const big = { ...v, accounts: { ...v.accounts, [A]: { mode: "fixed", perDay: 5000, followUps: 0 } } };
  saved = await saveSettings(deps, COLM, big, saved.rev);
  ok(saved.values.accounts[A].perDay === 100, "daily amount is capped at 100");
}

/* ---- failures ---- */
{
  s.gmail[B].notConnected = true;
  await refuses(() => accountState(deps, B), /not connected yet/, "an unconnected account says so");
  delete s.gmail[B].notConnected;
  s.off.sheets = true;
  await refuses(() => accountState(deps, A), /Turn on the Google Sheets API/, "a switched-off Google API says which one");
  s.off.sheets = false;
  const fresh = fakeDeps(s);
  await fresh.cache.set("sheet-" + A, "gone-sheet");
  ok((await accountState(fresh, A)).outreach.length > 0 && (await fresh.cache.get("sheet-" + A)) === "sheet-" + A, "a sheet that's gone is looked up again");
  ok(new UserError("x") instanceof Error, "UserError is an Error");
}

/* ---- gentle on Gmail's per-user quota ---- */
{
  const inner = globalThis.fetch;
  let busy = 0, most = 0, refused = 0;
  globalThis.fetch = async (input, init) => {
    if (!String(input).includes("gmail.googleapis.com")) return inner(input, init);
    busy++; most = Math.max(most, busy);
    try {
      await new Promise((r) => setTimeout(r, 5));
      if (refused < 2 && /\/threads\/[^/?]+\?format=full/.test(String(input))) {
        refused++;
        return new Response(JSON.stringify({ error: { message: "Quota exceeded for quota metric 'Units per minute per user'" } }), { status: 429, headers: { "retry-after": "1" } });
      }
      return await inner(input, init);
    } finally { busy--; }
  };
  try {
    const t = Date.now(), st = await accountState(deps, A);
    ok(st.outreach.length > 0 && refused === 2, "a 'slow down' from Gmail is waited out and the sync still finishes");
    ok(Date.now() - t >= 900, "it waits as long as Google's Retry-After asks");
    ok(most <= 4, "no more than 4 Gmail calls run at once for one account (saw " + most + ")");

    // A reload soon after reads each draft and its thread from memory, not from Gmail again.
    let gmailCalls = 0;
    globalThis.fetch = async (input, init) => { if (String(input).includes("gmail.googleapis.com")) gmailCalls++; return inner(input, init); };
    const m7 = msg({ id: "dmd7", thread: "td7", labels: ["DRAFT"], at: now - D, from: A, to: "g@seven.ie", subject: "idea for Seven", body: "Hello\n\n" + OPT });
    s.gmail[A].threads.td7 = [m7];
    s.gmail[A].drafts.d7 = { id: "d7", message: m7 };
    core.forgetGoogleReads();
    const first = await core.accountQueue(deps, A), firstCalls = gmailCalls;
    const again = await core.accountQueue(deps, A), againCalls = gmailCalls - firstCalls;
    ok(first.length === 1 && JSON.stringify(again) === JSON.stringify(first) && againCalls < firstCalls, `a quick reload of the queue reuses what it read (${firstCalls} Gmail calls, then ${againCalls})`);
    const [x, y] = await Promise.all([core.conversation(deps, "0_t1"), core.conversation(deps, "0_t1")]);
    ok(JSON.stringify(x) === JSON.stringify(y), "two identical reads at once share one answer");
    await core.skipDraft(deps, "0_d7");
    const after = gmailCalls, left = await core.accountQueue(deps, A);
    ok(left.length === 0 && gmailCalls - after > againCalls, "a change made through the account forgets its remembered reads");
  } finally { globalThis.fetch = inner; core.forgetGoogleReads(); }
}

/* ---- Business OS can't send email ---- */
{
  const dirs = ["src/lib/ringly", "src/app/api/outreach", "src/app/(app)/outreach"];
  const files = dirs.flatMap((d) =>
    fs.existsSync(path.join(root, d))
      ? fs.readdirSync(path.join(root, d), { recursive: true }).filter((f) => /\.(ts|tsx|js)$/.test(String(f))).map((f) => path.join(d, String(f)))
      : [],
  );
  const hits = files.filter((f) => /\/send\b|messages\.send|:send\b/.test(read(f).replace(/\/\*[\s\S]*?\*\//g, "")));
  ok(files.length >= 8 && !hits.length, "no outreach code calls Gmail's send (" + files.length + " files checked)" + (hits.length ? ": " + hits.join(", ") : ""));
}

restore();
console.log(fails ? fails + " FAILED" : "all passed");
process.exit(fails ? 1 : 0);
