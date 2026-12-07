/* The Zoho cold email sender's pure parts and the v7 scripts. Run: npm run test:cold */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const S = await jiti.import(path.join(root, "src/lib/ringly/cold-scripts.ts"));
const L = await jiti.import(path.join(root, "src/lib/ringly/cold-leads.ts"));
let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

// Every v7 email renders with no gaps, ends with the opt-out, and passes its own checks.
for (const [offer, steps] of Object.entries(S.SEQUENCES)) {
  ok(steps.length === 3 && steps.map((s) => s.step).join() === "1,2,3", `${offer}: three steps`);
  for (const st of steps) {
    for (const lead of [S.SAMPLE_LEADS[offer], { business: "Acme", name: "", niche: "Nonsense", location: "", hook: "" }]) {
      const out = S.render(st, lead, "Colm Aherne");
      ok(!/\{\{|\bundefined\b/.test(out.subject + out.body), `${offer} step ${st.step} (${lead.business}): no gaps`);
      ok(st.step === 3 ? /leave it there/.test(out.body) : /won't email again/.test(out.body), `${offer} step ${st.step}: opt-out line, or says it's the last`);
      ok(!/\n{3,}/.test(out.body), `${offer} step ${st.step}: no blank gap where an empty hook was`);
      const c = S.checkScript(out.subject, out.body, st.step);
      ok(c.ok, `${offer} step ${st.step}: passes checks (${c.words} words${c.notes.length ? "; " + c.notes.join(" ") : ""})`);
    }
    ok(!/websit|€|\$|guarantee|results/i.test(st.body), `${offer} step ${st.step}: no website talk, prices or results claims`);
  }
}
ok(S.offerFor("Dental") === "dental" && S.offerFor("Barber") === "ads" && S.offerFor("Plumber") === "receptionist" && S.offerFor("Physio") === "receptionist", "offer routing matches the pivot");
ok(!S.checkScript("Hi", "Click here http://x.ie for a FREE! guarantee", 1).ok, "checkScript flags links and spammy words");

// Master Leads rows → candidates
const row = (o) => { const r = Array(15).fill(""); for (const [k, v] of Object.entries(o)) r[L.TC[k]] = v; return r; };
const rows = [
  row({ business: "Bright Smile Dental Ltd", niche: "Dentist", location: "Naas, Co. Kildare", email: "mary@brightsmile.ie", aiHook: "Saw that you offer Invisalign", aiKind: "treatment" }),
  row({ business: "Joe's Plumbing", niche: "Plumber", location: "Cork", email: "info@joesplumbing.ie", aiHook: "I noticed your site asks people to ring for a quote", aiKind: "phone" }),
  row({ business: "Taken Physio", niche: "Physiotherapy", location: "Cork", email: "a@taken.ie", ringly: "Drafted 2026-12-01" }),
  row({ business: "Called", niche: "Gym", location: "Cork", email: "b@called.ie", call: "Contacted" }),
  row({ business: "UK Dental", niche: "Dental", location: "Leeds, UK", email: "x@ukdental.co.uk" }),
  row({ business: "Dental Lab", niche: "Dental", location: "Cork", email: "x@dlab.ie" }),
  row({ business: "Northside Barbers", niche: "Barber shop", location: "Cork", email: "hello@northside.ie", aiHook: "I noticed you're closed Mondays", aiKind: "other" }),
  row({ business: "Same Domain Two", niche: "Plumber", location: "Cork", email: "sales@joesplumbing.ie" }),
  row({ business: "Already emailed", niche: "Plumber", location: "Cork", email: "z@old.ie" }),
  row({ business: "No email", niche: "Plumber", location: "Cork" }),
  row({ business: "Gmail one", niche: "Electrician", location: "Mallow", email: "liam.walsh@gmail.com" }),
  row({ business: "Gmail two", niche: "Electrician", location: "Mallow", email: "sparks@gmail.com" }),
  row({ business: "Ours", niche: "Other", location: "Cork", email: "info@ringly.ie" }),
  row({ business: "Taken Physio again", niche: "Physiotherapy", location: "Cork", email: "bookings@taken.ie" }),
];
const c = L.candidates(rows, { emails: new Set(["z@old.ie"]), domains: new Set() }, ["ringly.ie"]);
const emails = c.map((x) => x.email);
ok(emails[0] === "mary@brightsmile.ie", "dental first");
ok(!emails.includes("a@taken.ie") && !emails.includes("b@called.ie"), "skips rows with column L or 'Contacted'");
ok(!emails.includes("x@ukdental.co.uk") && emails.includes("x@dlab.ie") === false, "Irish dental only, no labs");
ok(emails.includes("info@joesplumbing.ie") && !emails.includes("sales@joesplumbing.ie"), "one per business domain");
ok(emails.includes("liam.walsh@gmail.com") && emails.includes("sparks@gmail.com"), "webmail addresses aren't treated as one domain");
ok(!emails.includes("z@old.ie") && !emails.includes("info@ringly.ie"), "skips already emailed and our own domain");
ok(!emails.includes("bookings@taken.ie"), "skips another address at a business Gmail already emailed");
const dental = c.find((x) => x.email === "mary@brightsmile.ie");
ok(dental.business === "Bright Smile Dental" && dental.location === "Naas" && dental.name === "Mary" && dental.offer === "dental", "dental lead fields");
ok(dental.hook === "Saw that you offer Invisalign.", "dental takes the finder's treatment line");
ok(c.find((x) => x.email === "hello@northside.ie").hook === "" && c.find((x) => x.email === "hello@northside.ie").offer === "ads", "ads emails take no hook");
ok(c.find((x) => x.email === "info@joesplumbing.ie").hook.startsWith("I noticed"), "receptionist takes the phone line");
ok(c.find((x) => x.email === "liam.walsh@gmail.com").name === "Liam", "first name from the address");
ok(L.candidates(rows.slice(0, 1), { emails: new Set(), domains: new Set(["brightsmile.ie"]) }).length === 0, "skips a domain already emailed");

// warm-up and window
ok(L.warmupCap("2026-12-07", "2026-12-07", 20) === 5 && L.warmupCap("2026-12-07", "2026-12-14", 20) === 10 && L.warmupCap("2026-12-07", "2026-12-21", 20) === 15 && L.warmupCap("2026-12-07", "2026-12-28", 20) === 20, "warm-up 5, 10, 15, then the limit");
ok(L.warmupCap("2026-12-07", "2026-12-07", 3) === 3 && L.warmupCap("2026-01-01", "2026-12-07", 99) === L.MAX_PER_DAY, "never above the limit or the hard cap");
ok(L.inWindow(Date.parse("2026-12-07T10:00:00Z")) && !L.inWindow(Date.parse("2026-12-07T08:00:00Z")) && !L.inWindow(Date.parse("2026-12-06T12:00:00Z")), "weekdays 09:30-16:30 Dublin");
ok(L.inWindow(Date.parse("2026-07-06T09:00:00Z")) && !L.inWindow(Date.parse("2026-07-06T08:00:00Z")), "summer time (09:00 UTC is 10:00 Dublin)");

// follow-ups
const first = "2026-12-01T10:00:00Z", D = 864e5;
const send = { step: 1, status: "active", first_sent_at: first, last_sent_at: first };
ok(L.dueStep(send, Date.parse(first) + 2 * D) === null && L.dueStep(send, Date.parse(first) + 3 * D) === 2, "step 2 on day 3");
ok(L.dueStep({ ...send, step: 2, last_sent_at: "2026-12-04T10:00:00Z" }, Date.parse(first) + 9 * D) === null && L.dueStep({ ...send, step: 2, last_sent_at: "2026-12-04T10:00:00Z" }, Date.parse(first) + 10 * D) === 3, "step 3 on day 10");
ok(L.dueStep({ ...send, status: "replied" }, Date.parse(first) + 20 * D) === null && L.dueStep({ ...send, step: 3 }, Date.parse(first) + 20 * D) === null, "nothing after a reply or step 3");
ok(L.dueStep({ ...send, last_sent_at: "2026-12-04T09:40:00Z" }, Date.parse("2026-12-04T14:00:00Z")) === null, "never two emails to one lead in a day");
ok(L.isBounce("mailer-daemon@zoho.eu", "x") && L.isBounce("a@b.ie", "Undelivered Mail Returned to Sender") && !L.isBounce("mary@x.ie", "Re: Missed calls"), "bounce notices");

// Sending stays in one place: zoho.ts is still read-only, and only zoho-send.ts POSTs to the Mail API.
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
ok(!/method:\s*"POST"/.test(read("src/lib/integrations/zoho.ts").split("// The Mail API")[1] ?? ""), "zoho.ts Mail API client only reads");
ok(/claim/i.test(read("src/lib/ringly/cold-sender.ts")) && /\.eq\("step", step - 1\)/.test(read("src/lib/ringly/cold-sender.ts")), "follow-ups are claimed before sending");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
