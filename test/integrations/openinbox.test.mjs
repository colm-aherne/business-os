/* OpenInbox: the read client against a fake Worker, inbox lead keys, and cold-email replies read from it.
 * Run: npm run test:openinbox */
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

const KEY = "test-key";
const msg = (id, o = {}) => ({
  id, threadId: id, mailbox: "admin@ringly.ie", sentTo: "colm.aherne@ringly.ie", folder: "inbox", fromEmail: "mary@brightsmile.ie",
  fromName: "Mary", subject: "Re: Unbooked treatment plans", snippet: "Yes, I'd be interested, call me Tuesday", receivedAt: "2026-12-11T10:00:00.000Z",
  unread: true, messageId: `m${id}@x`, inReplyTo: null, url: `https://oi.test/mail/all/inbox/${id}`, ...o,
});
const MESSAGES = [
  msg(3, { fromEmail: "mailer-daemon@mx.example", fromName: null, subject: "Undelivered Mail Returned to Sender", snippet: "Delivery failed" }),
  msg(2),
  msg(1, { fromEmail: "joe@joesplumbing.ie", snippet: "Out of office until Monday", subject: "Automatic reply: Missed calls" }),
];
const seen = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  seen.push({ path: url.pathname, query: url.searchParams, auth: req.headers.authorization });
  const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { error: { message: "Wrong or missing key." } });
  if (url.pathname === "/api/ext/messages") return send(200, { messages: MESSAGES });
  const one = /^\/api\/ext\/messages\/(\d+)$/.exec(url.pathname);
  if (one) { const m = MESSAGES.find((x) => x.id === Number(one[1])); return m ? send(200, { message: m }) : send(404, { error: { message: "No such message." } }); }
  const text = /^\/api\/ext\/messages\/(\d+)\/text$/.exec(url.pathname);
  if (text) return send(200, { text: "Your message to a@bounced.ie couldn't be delivered: no such user." });
  send(404, { error: { message: "No such API route." } });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
process.env.OPENINBOX_URL = `http://127.0.0.1:${server.address().port}/`;
process.env.OPENINBOX_API_KEY = KEY;

const oi = await jiti.import(path.join(root, "src/lib/integrations/openinbox.ts"));
const keys = await jiti.import(path.join(root, "src/lib/inbox-leads.ts"));

// The client
ok(oi.openInboxConfigured(), "configured when OPENINBOX_API_KEY is set");
const list = await oi.openInboxMessages({ to: ["colm.aherne@ringly.ie"], since: 1700000000000.7, limit: 50 });
const q = seen.at(-1);
ok(list.length === 3 && list[1].fromEmail === "mary@brightsmile.ie", "lists messages");
ok(q.auth === `Bearer ${KEY}` && q.query.getAll("to").join() === "colm.aherne@ringly.ie" && q.query.get("since") === "1700000000000" && q.query.get("limit") === "50", "sends key, to, since and limit");
ok((await oi.openInboxMessage(2))?.subject === "Re: Unbooked treatment plans", "reads one message");
ok((await oi.openInboxMessage(99)) === null, "a missing message is null");
ok(/a@bounced\.ie/.test(await oi.openInboxText(3)), "reads a body");
process.env.OPENINBOX_API_KEY = "wrong";
let err = null;
try { await oi.openInboxMessages(); } catch (e) { err = e; }
ok(err instanceof oi.OpenInboxError && /refused the key/.test(err.message), "a wrong key says so");
process.env.OPENINBOX_API_KEY = KEY;

// Keys
ok(keys.isInboxLeadKey("oi.42") && keys.isInboxLeadKey("123.456") && !keys.isInboxLeadKey("oi.x") && !keys.isInboxLeadKey("oi.1.2"), "both key kinds are accepted, nothing else");
ok(keys.openInboxLeadKey(42) === "oi.42" && keys.OPENINBOX_LEAD_KEY.exec("oi.42")[1] === "42", "OpenInbox key round-trips");

// Cold-email replies read from OpenInbox mail
const cold = await jiti.import(path.join(root, "src/lib/ringly/cold-sender.ts"));
const updates = [];
const db = { from: () => ({ update: (v) => ({ eq: (_k, id) => { updates.push({ id, ...v }); return Promise.resolve({ error: null }); } }) }) };
const send = (id, email, o = {}) => ({ id, lead_email: email, lead_domain: email.split("@")[1], business_name: id, status: "active", first_sent_at: "2026-12-08T10:00:00.000Z", reply_at: null, ...o });
const sends = [send("bright", "mary@brightsmile.ie"), send("joes", "joe@joesplumbing.ie"), send("bounced", "a@bounced.ie")];
const mail = list.map((x) => ({ fromEmail: x.fromEmail, subject: x.subject, summary: x.snippet, receivedAt: x.receivedAt, content: () => oi.openInboxText(x.id) }));
const notes = await cold.readReplies(db, { email: "colm.aherne@ringly.ie" }, sends, mail);
const by = Object.fromEntries(updates.map((u) => [u.id, u]));
ok(by.bright?.status === "interested" && by.bright.reply_at === "2026-12-11T10:00:00.000Z", "a reply in OpenInbox stops the sequence as interested");
ok(by.bounced?.status === "bounced", "a bounce is matched through its body");
ok(!by.joes, "an out-of-office doesn't stop the sequence");
ok(notes.length === 2, `notes: ${notes.join("; ")}`);

server.close();
if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
