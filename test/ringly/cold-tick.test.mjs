/* A whole cold email tick against a fake database, OpenInbox and Zoho: a reply stops a lead's follow-ups, nothing is
 * sent when replies can't be read, and a dry run saves and sends nothing. Run: npm run test:cold */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "https://db.test", SUPABASE_SERVICE_ROLE_KEY: "service", ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "secret",
  OPENINBOX_URL: "https://oi.test", OPENINBOX_API_KEY: "key",
});

const NOW = Date.parse("2026-12-11T11:00:00Z"); // a Friday, inside the sending window
const DAY = 864e5;
const SENDER = "colm.aherne@ringly.ie";

/* ---- fake web: OpenInbox, Zoho and the secrets table ---- */
let web;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.host === "db.test") return json(200, { secret: { refreshToken: "r" } });
  if (url.host === "oi.test") {
    web.openInbox.push(url);
    return web.openInboxStatus === 200 ? json(200, { messages: web.mail }) : json(web.openInboxStatus, { error: { message: "down" } });
  }
  if (url.host === "accounts.zoho.eu") return json(200, { access_token: "t", expires_in: 3600 });
  if (url.host === "mail.zoho.eu") {
    if (init.method === "POST") { web.sent.push(JSON.parse(init.body)); return json(200, { data: {} }); }
    if (url.pathname.endsWith("/messages/view")) return web.zohoStatus === 200 ? json(200, { data: [] }) : json(web.zohoStatus, { data: {} });
    return json(200, { data: [] });
  }
  return json(500, { error: { message: `unexpected ${url}` } });
};

/* ---- fake database: just the calls a tick makes ---- */
function fakeDb(tables) {
  const writes = [];
  const from = (name) => {
    const where = [];
    let patch = null;
    const run = () => {
      const rows = (tables[name] ?? []).filter((r) => where.every((f) => f(r)));
      if (patch) { writes.push({ name, patch, ids: rows.map((r) => r.id ?? r.email) }); rows.forEach((r) => Object.assign(r, patch)); }
      return { data: structuredClone(rows), error: null };
    };
    const q = {
      select: () => q, order: () => q, like: () => q,
      eq: (k, v) => (where.push((r) => r[k] === v), q),
      update: (v) => ((patch = v), q),
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  };
  return { from, writes };
}

const lead = (id, email, o = {}) => ({
  id, business_id: "b", sender: SENDER, lead_email: email, lead_domain: email.split("@")[1], business_name: id, first_name: "", niche: "Plumber",
  location: "Cork", hook: "", offer: "receptionist", sheet_row: 2, step: 1, subject: "Missed calls", first_message_id: "z1", status: "active",
  first_sent_at: new Date(NOW - 4 * DAY).toISOString(), last_sent_at: new Date(NOW - 4 * DAY).toISOString(), reply_at: null, reply_snippet: null, ...o,
});
const mail = (from, snippet, o = {}) => ({
  id: 1, threadId: 1, mailbox: SENDER, sentTo: SENDER, folder: "inbox", fromEmail: from, fromName: null, subject: "Re: Missed calls", snippet,
  receivedAt: new Date(NOW - DAY).toISOString(), unread: true, messageId: "m", inReplyTo: null, url: "https://oi.test/mail/all/inbox/1", ...o,
});
async function tick({ on = true, dry = false, leads, messages = [], openInboxStatus = 200, zohoStatus = 200 }) {
  web = { mail: messages, openInboxStatus, zohoStatus, openInbox: [], sent: [] };
  const tables = {
    cold_senders: [{ business_id: "b", email: SENDER, display_name: "Colm Aherne", sending_on: on, daily_cap: 20, warmup_start: "2026-12-07", paused_reason: null }],
    integrations: [{
      id: "i1", business_id: "b", provider: `zoho:${SENDER}`, connection_status: "connected", connected_at: null, last_error: null,
      configuration: { email: SENDER, accountId: "a1", inboxFolderId: "f1", accountsServer: "https://accounts.zoho.eu", canSend: true },
    }],
    cold_sends: leads,
  };
  const db = fakeDb(tables);
  const did = (await cold.coldTick(db, "b", { now: NOW, dry })).map((r) => r.did).join("\n");
  const coldWrites = db.writes.filter((w) => w.name.startsWith("cold_"));
  return { did, sent: web.sent, asked: web.openInbox[0], writes: coldWrites, tables };
}

const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const cold = await jiti.import(path.join(root, "src/lib/ringly/cold-sender.ts"));
let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

// The control: with no reply, the follow-up that's due does go.
let r = await tick({ leads: [lead("joes", "joe@joesplumbing.ie")] });
ok(r.sent.length === 1 && r.sent[0].toAddress === "joe@joesplumbing.ie" && r.tables.cold_sends[0].step === 2, "no reply: step 2 goes out on day 4");

// A reply in OpenInbox stops that lead, and only that lead.
const yes = mail("mary@brightsmile.ie", "Yes, I'd be interested, call me Tuesday");
r = await tick({ leads: [lead("bright", "mary@brightsmile.ie"), lead("joes", "joe@joesplumbing.ie")], messages: [yes] });
ok(r.tables.cold_sends[0].status === "interested" && r.tables.cold_sends[0].step === 1, "a reply in OpenInbox marks the lead interested");
ok(r.sent.length === 1 && r.sent[0].toAddress === "joe@joesplumbing.ie", "the lead who replied gets no follow-up; the one who didn't does");
ok(r.asked.searchParams.get("trash") === "1" && r.asked.searchParams.getAll("to").join() === SENDER, "deleted replies are asked for too, for this mailbox only");

// Nothing is sent when replies can't be read.
for (const [what, o] of [["OpenInbox", { openInboxStatus: 500 }], ["OpenInbox's key", { openInboxStatus: 401 }], ["Zoho", { zohoStatus: 400 }]]) {
  r = await tick({ leads: [lead("joes", "joe@joesplumbing.ie")], ...o });
  ok(!r.sent.length && /Stopped:/.test(r.did) && r.tables.cold_sends[0].step === 1 && r.tables.cold_senders[0].sending_on, `${what} failing holds every email, and leaves the sender on`);
}
r = await tick({ leads: [lead("bright", "mary@brightsmile.ie")], messages: [yes], zohoStatus: 400 });
ok(r.tables.cold_sends[0].status === "interested", "a reply in OpenInbox still counts when Zoho can't be read");
r = await tick({ leads: [lead("joes", "joe@joesplumbing.ie")], messages: Array.from({ length: 500 }, (_, i) => mail(`x${i}@other.ie`, "hello")) });
ok(!r.sent.length && /over 500/.test(r.did), "too much mail to read it all holds every email");
delete process.env.OPENINBOX_API_KEY;
r = await tick({ leads: [lead("joes", "joe@joesplumbing.ie")] });
ok(!r.sent.length && /isn't linked/.test(r.did), "no OpenInbox key holds every email");
process.env.OPENINBOX_API_KEY = "key";

// Switched off: replies are still recorded, nothing is sent.
r = await tick({ on: false, leads: [lead("bright", "mary@brightsmile.ie"), lead("joes", "joe@joesplumbing.ie")], messages: [yes] });
ok(r.tables.cold_sends[0].status === "interested" && !r.sent.length && /Switched off/.test(r.did), "a switched-off sender records replies and sends nothing");
ok(!r.writes.some((w) => w.name === "cold_senders"), "and its switch isn't touched");

// After a long pause, OpenInbox is read back to the oldest lead still waiting.
const old = new Date(NOW - 60 * DAY).toISOString();
r = await tick({ leads: [lead("old", "o@old.ie", { first_sent_at: old, last_sent_at: old })] });
ok(Number(r.asked.searchParams.get("since")) === NOW - 60 * DAY, "reads back to the oldest lead still waiting");
r = await tick({ leads: [] });
ok(Number(r.asked.searchParams.get("since")) === NOW - 21 * DAY, "and three weeks otherwise");

// A dry run says what it found and changes nothing.
for (const on of [true, false]) {
  r = await tick({ on, dry: true, leads: [lead("bright", "mary@brightsmile.ie"), lead("joes", "joe@joesplumbing.ie")], messages: [yes] });
  ok(!r.writes.length && !r.sent.length, `dry run (${on ? "on" : "off"}): nothing saved, nothing sent`);
  ok(/Read 1 emails from OpenInbox/.test(r.did) && /Would record: bright replied \(interested\)/.test(r.did), `dry run (${on ? "on" : "off"}): reports the reply`);
  ok(!/step 2 to bright/.test(r.did) && /Would send step 2 to joes/.test(r.did) === on, `dry run (${on ? "on" : "off"}): ${on ? "only the lead who didn't reply is due" : "no follow-ups listed"}`);
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
