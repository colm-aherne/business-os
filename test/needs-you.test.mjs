/* "Needs you today" on the Overview: which outreach rows need you, and where the widget goes in a saved layout.
 * Run: npm run test:needs-you */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const { needingYou, repliesFrom } = await jiti.import(path.join(root, "src/lib/ringly/needs-you.ts"));
const { resolveLayout } = await jiti.import(path.join(root, "src/lib/dashboard-widgets.ts"));
const { SENDERS } = await jiti.import(path.join(root, "src/lib/ringly/config.ts"));
const { readDismissed, withDismissed, MAX_DISMISSED } = await jiti.import(path.join(root, "src/lib/website-leads.ts"));
const { isWaiting } = await jiti.import(path.join(root, "src/lib/data/website-leads.ts"));

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};

const me = SENDERS[0];
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString().slice(0, 19);
const dayOf = (daysAgo) => iso(daysAgo).slice(0, 10);
const row = (o) => ({
  threadId: o.threadId ?? `t-${o.business}`, email: `${o.business.toLowerCase().replace(/\W/g, "")}@example.ie`, business: o.business,
  contact: "", niche: "", location: "", subject: "hi", sent: dayOf(10), script: "", status: "Sent", manual: "", followUp: "",
  notes: "", lastReplyDate: "", lastReplyFrom: "", lastReplySnippet: "", lastReplyId: "", updated: "", replyType: "", snoozed: "", ...o,
});

const rows = [
  row({ business: "Delivered Only" }),
  row({ business: "Wants More", status: "Interested", lastReplyDate: iso(2), lastReplyFrom: "anne@wantsmore.ie", lastReplySnippet: "Yes please, send it over" }),
  row({ business: "Asked A Question", status: "Replied", lastReplyDate: iso(1), lastReplyFrom: "kerry@q.ie", lastReplySnippet: "How much is it?" }),
  row({ business: "My Own Follow Up", status: "Replied", lastReplyDate: iso(1), lastReplyFrom: me }),
  row({ business: "Said No", status: "Not interested", lastReplyDate: iso(1), lastReplyFrom: "x@no.ie" }),
  row({ business: "Already Won", status: "Won", lastReplyDate: iso(1), lastReplyFrom: "x@won.ie" }),
  row({ business: "Old Yes", status: "Interested", lastReplyDate: iso(90), lastReplyFrom: "x@old.ie" }),
  row({ business: "Overdue Nudge", status: "Interested", lastReplyDate: iso(20), lastReplyFrom: "x@nudge.ie", followUp: dayOf(4) }),
  row({ business: "Later This Week", status: "Interested", lastReplyDate: iso(3), lastReplyFrom: "x@later.ie", followUp: dayOf(-3) }),
  row({ business: "No Thread", threadId: "", status: "Interested", lastReplyDate: iso(1) }),
];

const out = needingYou(me, rows);
const names = out.map((r) => r.business);
ok(names.includes("Wants More"), "an Interested reply needs you");
ok(names.includes("Asked A Question"), "a reply without a clear yes or no needs you");
ok(!names.includes("Delivered Only"), "delivered with no reply doesn't");
ok(!names.includes("My Own Follow Up"), "your own follow-up isn't a reply");
ok(!names.includes("Said No") && !names.includes("Already Won"), "no and won are done");
ok(!names.includes("Old Yes"), "an old yes with no follow-up date drops off");
ok(names.includes("Overdue Nudge"), "an overdue follow-up date needs you, however old the reply");
ok(!names.includes("Later This Week"), "a follow-up set for later waits");
ok(!names.includes("No Thread"), "rows without a thread are skipped");

const q = out.find((r) => r.business === "Asked A Question");
ok(q.label === "Needs reply" && q.said === "How much is it?", "label and what they said");
ok(out.find((r) => r.business === "Wants More").label === "Interested", "Interested label");
const n = out.find((r) => r.business === "Overdue Nudge");
ok(n.overdueDays === 4 && n.since === dayOf(4), "overdue days and wait start from the follow-up date");
ok(q.gmailUrl.includes(encodeURIComponent(me)) && q.gmailUrl.endsWith("#all/t-Asked%20A%20Question"), "opens the thread in the right Gmail account");

/* ---- layout ---- */
const fresh = resolveLayout(null);
ok(fresh.order[0] === "needs_you" && fresh.order[1] === "metrics", "new layouts start with Needs you, then metrics");
const saved = resolveLayout({ dashboard: { order: ["metrics", "projects", "briefing"], hidden: ["activity"], v: 2 } });
ok(saved.order[0] === "needs_you" && saved.order[1] === "metrics" && saved.order[2] === "projects", "a saved layout gets Needs you on top, the rest kept in order");
ok(saved.hidden.join() === "activity", "hidden widgets kept");
const moved = resolveLayout({ dashboard: { order: ["metrics", "needs_you", "projects"], hidden: [], v: 2 } });
ok(moved.order[0] === "metrics" && moved.order[1] === "needs_you", "once placed, your own order wins");
const off = resolveLayout({ dashboard: { order: ["metrics", "needs_you"], hidden: ["needs_you"], v: 2 } });
ok(off.hidden.includes("needs_you"), "it can be hidden");
ok(fresh.hidden.join() === "briefing,attention,approvals,projects,activity", "a new Today page shows only Needs you, metrics and follow-ups");
const old = resolveLayout({ dashboard: { order: ["projects", "metrics"], hidden: [] } });
ok(old.order[1] === "projects" && old.hidden.includes("projects") && !old.hidden.includes("follow_ups"), "a layout from before Ringly Manager keeps its order but starts simple");

/* ---- website leads: "Not a lead" and what counts as waiting ---- */
{
  const base = { dashboard: { order: ["metrics"], hidden: [] }, briefing: { text: "hi" } };
  const a = withDismissed(base, "id-1", true);
  ok(readDismissed(a).join() === "id-1", "a lead can be marked not a lead");
  ok(a.dashboard === base.dashboard && a.briefing === base.briefing, "other settings are kept");
  ok(readDismissed(withDismissed(a, "id-1", true)).length === 1, "marking twice doesn't duplicate");
  ok(readDismissed(withDismissed(a, "id-1", false)).length === 0, "and it can be undone");
  ok(readDismissed(null).length === 0 && readDismissed({ websiteLeads: { dismissed: "x" } }).length === 0, "bad stored values are ignored");
  let big = {};
  for (let i = 0; i < MAX_DISMISSED + 5; i++) big = withDismissed(big, `id-${i}`, true);
  const kept = readDismissed(big);
  ok(kept.length === MAX_DISMISSED && kept.at(-1) === `id-${MAX_DISMISSED + 4}`, "the list is capped, newest kept");

  const lead = (o) => ({ id: "x", receivedAt: new Date().toISOString(), email: "jo@bakery.ie", contactId: null, dismissed: false, ...o });
  ok(isWaiting(lead({})), "a new enquiry waits on you");
  ok(!isWaiting(lead({ contactId: "c1" })), "not once it's in the CRM");
  ok(!isWaiting(lead({ dismissed: true })), "not once it's marked not a lead");
  ok(!isWaiting(lead({ receivedAt: new Date(Date.now() - 31 * 864e5).toISOString() })), "not after 30 days");
  ok(!isWaiting(lead({ email: "colmaherne2@gmail.com" })) && !isWaiting(lead({ email: "Colm@Ringly.ie" })), "your own test enquiries never wait");
}

{
  // Cold-email replies in the Inbox: real replies only, newest message, opens in the right Gmail account.
  const got = repliesFrom(me, [
    ...rows,
    row({ business: "Bounced", status: "Replied", lastReplyDate: iso(1), lastReplyFrom: "mailer-daemon@x.ie", replyType: "bounce" }),
    row({ business: "Out Of Office", status: "Replied", lastReplyDate: iso(1), lastReplyFrom: "x@ooo.ie", replyType: "auto" }),
  ]);
  const by = Object.fromEntries(got.map((r) => [r.business, r]));
  ok(by["Wants More"] && by["Asked A Question"] && by["Already Won"], "replies, yeses and wins are in the inbox");
  ok(!by["Delivered Only"] && !by["Said No"], "no reply and a no are left out");
  ok(!by["Bounced"] && !by["Out Of Office"], "bounces and auto-replies are left out");
  ok(!by["My Own Follow Up"], "your own follow-up isn't their reply");
  ok(!by["No Thread"], "rows without a thread are skipped");
  ok(by["Asked A Question"].move === "you" && by["Asked A Question"].said === "How much is it?", "their words and whose move");
  ok(/^\d{4}-\d\d-\d\dT/.test(by["Wants More"].at) && by["Wants More"].email === "wantsmore@example.ie", "ISO time and lower-case email");
  ok(by["Wants More"].chatId === `${SENDERS.indexOf(me)}_t-Wants More`, "chat id matches the Cold email page");
}

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
