/* Team tasks: who gets what when the AI answers well, badly or not at all.
 * Run: npm run test:team */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const T = await jiti.import(path.join(root, "src/lib/team-tasks.ts"));

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};

const joey = { id: "j", name: "Joey Sharkey", email: "joey.sharkey@ringly.ie", handles: "Phone calls to dental practices, follow-ups", active: true };
const donn = { id: "d", name: "Donnacha Howard", email: "donnacha.howard@ringly.ie", handles: "Sales and marketing, website enquiries, demos", active: true };
const colm = { id: "c", name: "Colm Aherne", email: "colm.aherne@ringly.ie", handles: "Software, the website, replies to cold emails", active: true };
const brian = { id: "b", name: "Brian Jenks", email: "brian@ringly.ie", handles: "Anything", active: false };
const people = [joey, donn, colm, brian];

const item = (o) => ({ key: o.key, kind: o.kind, title: o.title ?? "Someone", detail: o.detail ?? null, tag: o.tag ?? "", since: "2026-12-07", email: o.email ?? null, mailbox: o.mailbox ?? null, contactId: null, taskId: null });

// mailbox owner
ok(T.mailboxOwner("joey.sharkey@ringly.ie", people)?.id === "j", "the exact ringly.ie address belongs to its person");
ok(T.mailboxOwner("sharkeyjoey7@gmail.com", people)?.id === "j", "a Gmail sending account with their first name belongs to them");
ok(T.mailboxOwner("colm.aherne.ringly@gmail.com", people)?.id === "c", "Colm's Gmail sending account is Colm's");
ok(T.mailboxOwner("info@ringly.ie", people) === null, "info@ belongs to nobody");
ok(T.mailboxOwner("ringlyoutreach@gmail.com", people) === null, "a shared sending account belongs to nobody");

// rules
const load = new Map([["j", 0], ["d", 0], ["c", 5]]);
ok(T.ruleAssign(item({ key: "1", kind: "email", mailbox: "joey.sharkey@ringly.ie" }), people, load).employee.id === "j", "rules: email to Joey's mailbox goes to Joey");
ok(T.ruleAssign(item({ key: "2", kind: "website", title: "Smile Dental" }), people, load).employee.id === "d", "rules: a website enquiry goes to whoever handles website enquiries");
ok(T.ruleAssign(item({ key: "3", kind: "task", title: "Zzz qqq" }), [joey, donn, colm], new Map([["j", 3], ["d", 1], ["c", 2]])).employee.id === "d", "rules: no match goes to whoever has least on");
ok(T.ruleAssign(item({ key: "4", kind: "email" }), [brian], new Map()) === null, "rules: nobody switched on, nobody chosen");
ok(T.ruleAssign(item({ key: "5", kind: "email", mailbox: "brian@ringly.ie" }), people, load).employee.id !== "b", "rules: someone switched off never gets work");

// AI answer parsing
const work = [item({ key: "a", kind: "reply", title: "WellDoc" }), item({ key: "b", kind: "website", title: "Smile Dental" })];
const good = `Here you go {"assignments":[{"key":"a","person":"c","title":"Reply to Anne at WellDoc","reason":"Colm handles cold email replies"},{"key":"b","person":"d","title":"Call Smile Dental","reason":"Website enquiries"}]}`;
const parsed = T.parseAnswer(good, work, people);
ok(parsed.size === 2 && parsed.get("a").employeeId === "c" && parsed.get("b").title === "Call Smile Dental", "AI: a good answer is used, even with text around it");
const sneaky = `{"assignments":[{"key":"a","person":"b"},{"key":"zzz","person":"c"},{"key":"b","person":"not-a-person"}]}`;
ok(T.parseAnswer(sneaky, work, people).size === 0, "AI: switched-off people, unknown work and unknown people are dropped");
ok(T.parseAnswer("not json at all", work, people).size === 0, "AI: bad JSON gives nothing (the rules take over)");

// decide: AI where valid, rules for the rest, load goes up as work is given
const mixed = T.decide(work, [joey, donn, colm], new Map(), new Map([["a", { employeeId: "c", title: "Reply to Anne", reason: "fits" }]]));
ok(mixed.length === 2 && mixed[0].by === "ai" && mixed[0].employeeId === "c" && mixed[1].by === "rules" && mixed[1].employeeId === "d", "decide: AI first, rules fill the gaps");
const spread = T.decide(
  [1, 2, 3, 4].map((n) => item({ key: `x${n}`, kind: "task", title: "Zzz" })),
  [joey, donn],
  new Map(),
  new Map(),
);
ok(spread.filter((d) => d.employeeId === "j").length === 2 && spread.filter((d) => d.employeeId === "d").length === 2, "decide: unmatched work is spread evenly");

// text
ok(T.defaultTitle(item({ key: "r", kind: "reply", title: "WellDoc" })) === "Reply to WellDoc", "title: replies");
ok(T.priorityFor(item({ key: "r", kind: "reply", tag: "Interested" })) === "urgent", "priority: an interested reply is urgent");
const desc = T.describe(item({ key: "r", kind: "email", title: "Anne", email: "anne@welldoc.ie", mailbox: "info@ringly.ie", detail: "Pricing?" }));
ok(desc.includes("anne@welldoc.ie") && desc.includes("info@ringly.ie") && desc.includes("Pricing?"), "description says who, their email and where it came");
const share = T.shareText("Joey", [{ title: "Call Meares Dental", due_date: "2026-12-08", description: desc }]);
ok(share.startsWith("Hi Joey") && share.includes("1. Call Meares Dental (by 2026-12-08) – anne@welldoc.ie"), "WhatsApp text lists tasks with due dates and emails");
const prompt = JSON.parse(T.buildPrompt(work, people, new Map()));
ok(prompt.people.length === 3 && !prompt.people.some((p) => p.id === "b"), "prompt: only switched-on people are offered");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
