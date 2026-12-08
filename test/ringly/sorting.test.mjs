/* Sorting and filtering on the Cold email page's Replies and Leads tabs (src/lib/ringly/view.ts). Run: npm run test:sorting */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, { alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") } });
const V = await jiti.import(path.join(root, "src/lib/ringly/view.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };
const view = { me: "me@x.ie", senders: ["me@x.ie"], convo: {} };
const row = (o) => ({ threadId: o.id, account: "me@x.ie", email: `${o.id}@c.ie`, business: o.b ?? o.id, contact: "", niche: o.niche ?? "", location: "", subject: "", sent: o.sent ?? "2026-12-01", script: "", status: o.status ?? "Sent", manual: o.manual ?? "", followUp: o.fu ?? "", notes: "", lastReplyDate: o.reply ?? "", replyType: "" });
const ids = (xs) => xs.map((x) => x.threadId ?? x.id).join();

const rows = [
  row({ id: "a", b: "Zeta Dental", status: "Sent", sent: "2026-12-05", fu: "2026-12-09" }),
  row({ id: "b", b: "alpha Skin", status: "Interested", manual: "1", reply: "2026-12-06T10:00:00", niche: "Aesthetics" }),
  row({ id: "c", b: "Beta Physio", status: "Interested", manual: "1", reply: "2026-12-02T10:00:00", niche: "Physio" }),
  row({ id: "d", b: "Gamma Vets", status: "Sent", sent: "2026-12-07", fu: "2026-12-08" }),
];
const st = rows.map((r) => V.st(view, r)).join();
ok(/Interested/.test(st), `statuses read as ${st}`);
ok(ids(V.sortReplies(view, rows, "smart")) === "c,b,d,a", "smart: Interested first with the longest-waiting on top, then the rest newest first");
ok(ids(V.sortReplies(view, rows, "newest")) === "d,b,a,c", "newest activity first, across groups");
ok(ids(V.sortReplies(view, rows, "waiting")) === "c,a,b,d", "waiting longest first");
ok(ids(V.sortReplies(view, rows, "followup")) === "d,a,b,c", "earliest follow-up first; none last");
ok(ids(V.sortReplies(view, rows, "business")) === "b,c,d,a", "business A–Z ignores case");
ok(V.replySortGroups("smart") && !V.replySortGroups("newest"), "only smart order shows group headings");
ok(ids(rows) === "a,b,c,d", "sorting doesn't change the list it was given");

const lead = (id, o = {}) => ({ id, account: "me@x.ie", added: o.added ?? "2026-12-01", business: o.b ?? id, name: "", email: `${id}@c.ie`, emailType: "", phone: "", niche: o.niche ?? "", location: "", hook: "", score: o.score ?? "", signals: "", sourceUrl: "", templateId: "", script: "" });
const leads = [lead("a", { score: "9", added: "2026-12-01" }), lead("b", { score: "6", added: "2026-12-07" }), lead("c", { score: "", added: "2026-12-08" }), lead("d", { score: "8", added: "2026-12-02" })];
const sentBy = new Map([["a@c.ie", rows[0]]]);
ok(ids(V.sortLeads(leads, "best", sentBy)) === "d,b,c,a", "best: not emailed yet first, top score first, unscored after scored");
ok(ids(V.sortLeads(leads, "newest", sentBy)) === "c,b,d,a", "newest added first");
ok(ids(V.sortLeads(leads, "score", sentBy)) === "a,d,b,c", "highest score first, unscored last");
ok(V.leadStage(view, undefined) === "new", "a lead with no outreach row is 'not emailed yet'");
ok(V.leadStage(view, rows[0]) === "sent" && V.leadStage(view, rows[1]) === "interested", "emailed and interested stages");
ok(V.leadStage(view, row({ id: "x", status: "Bounced", manual: "1" })) === "dead", "a bounce counts as dead");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
