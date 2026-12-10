/* Business research and the personalised email writer. Run: npm run test:research (no network, no AI key). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const X = await jiti.import(path.join(root, "src/lib/research/extract.ts"));
const E = await jiti.import(path.join(root, "src/lib/research/email.ts"));
const F = await jiti.import(path.join(root, "src/lib/research/fetch.ts"));
let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

const HOME = `<!doctype html><html><head><title>Home | Glow Aesthetics Clinic Mallow</title>
<meta name="description" content="Award-winning aesthetic clinic in Mallow offering anti-wrinkle injections, fillers and skin treatments.">
<script>var x = "call to book fake";</script></head><body>
<nav><a href="/about-us/">About us</a><a href="/treatments">Treatments</a><a href="/contact">Contact</a><a href="https://www.instagram.com/glowmallow/">IG</a>
<a href="https://facebook.com/glowmallow">FB</a><a href="/blog/post.pdf">pdf</a><a href="https://other.ie/about">other site</a></nav>
<h1>Glow Aesthetics Clinic</h1><h2>Anti-Wrinkle Injections</h2><h2>Dermal Fillers</h2><h2>Skin Peels</h2>
<p>Please call us to book your consultation. Tel: <a href="tel:+353221234567">022 123 4567</a></p>
<p>Rated 4.9 stars from 120 Google reviews.</p>
<p>Established 2014 &amp; trusted by Cork.</p>
<footer>Glow Aesthetics, 12 Main Street, Mallow, Co. Cork P51 AB12 · info@glowmallow.ie · © 2019 Glow</footer></body></html>`;
const ABOUT = `<html><head><title>About | Glow</title></head><body><p>Nurse Sarah Byrne is the founder of Glow and has 12 years of experience in aesthetics.</p></body></html>`;
const CONTACT = `<html><body><h3>Opening hours</h3><ul><li>Monday 9am - 5pm</li><li>Tuesday 9am - 8pm</li><li>Wednesday 9:00 - 17:00</li><li>Thursday 9am - 5pm</li><li>Friday 9am - 5pm</li><li>Saturday Closed</li><li>Sunday Closed</li></ul></body></html>`;

const want = X.pagesToRead(HOME, "https://www.glowmallow.ie/", 4);
ok(want.includes("https://www.glowmallow.ie/about-us/") && want.includes("https://www.glowmallow.ie/contact"), "picks about and contact pages");
ok(!want.some((u) => /other\.ie|\.pdf|instagram/.test(u)), "skips other sites, files and socials");

const p = X.buildProfile([
  { url: "https://www.glowmallow.ie/", html: HOME },
  { url: "https://www.glowmallow.ie/about-us/", html: ABOUT },
  { url: "https://www.glowmallow.ie/contact", html: CONTACT },
]);
console.log(JSON.stringify({ ...p, pages: undefined }, null, 1).slice(0, 2500));
ok(p.business === "Glow Aesthetics Clinic Mallow" || p.business === "Glow Aesthetics Clinic", `business name (${p.business})`);
ok(p.niche === "Aesthetics", `niche (${p.niche})`);
ok(p.town === "Mallow", `town (${p.town})`);
ok(p.ownerFullName === "Sarah Byrne" && p.ownerFirstName === "Sarah", `owner (${p.ownerFullName})`);
ok(p.emails.includes("info@glowmallow.ie"), "email");
ok(p.phones.length === 1 && /4567$/.test(p.phones[0].replace(/\D/g, "")), `phone de-duplicated (${p.phones})`);
ok(p.socials.map((s) => s.network).sort().join() === "Facebook,Instagram", "socials");
ok(p.facts.some((f) => f.kind === "phone_booking" && f.source.endsWith("/")), "phone booking with its source");
ok(!p.facts.some((f) => /fake/.test(f.text)), "ignores text inside scripts");
ok(p.facts.some((f) => f.kind === "reviews" && /4\.9/.test(f.text) && /120/.test(f.text)), "reviews");
ok(p.facts.some((f) => f.kind === "since" && /2014/.test(f.text)), "since 2014");
ok(p.facts.some((f) => f.kind === "weekend_closed"), "closed weekends");
ok(p.facts.some((f) => f.kind === "late_opening"), "late opening");
ok(p.facts.some((f) => f.kind === "stale_site"), "stale footer");
ok(p.hooks[0]?.line === "Saw that your site asks people to ring to book.", `best hook (${p.hooks[0]?.line})`);
ok(p.hooks.every((h) => X.validHook(h.line)), "every hook passes the lead finder's rules");

// Online booking wins over phone booking.
const booked = X.buildProfile([{ url: "https://x.ie/", html: `<title>Smile Dental</title><script src="https://widget.dentally.co/x.js"></script><p>Call to book or book online</p>` }]);
ok(booked.bookingSystem === "Dentally" && !booked.hooks.some((h) => h.kind === "phone_booking"), "online booking system detected, no ring-to-book hook");
ok(booked.niche === "Dental", "dental niche");

ok(X.startUrl("glow.ie") === "https://glow.ie" && X.startUrl(null, "mary@glow.ie") === "https://glow.ie" && X.startUrl(null, "mary@gmail.com") === null, "start URL from website or business email");
ok(X.nameFrom("Welcome | Bob's Plumbing Ltd", "", "bob.ie") === "Bob's Plumbing", "name from title");

// SSRF guard.
for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) ok(F.isPrivateIp(ip), `blocks ${ip}`);
for (const ip of ["8.8.8.8", "185.199.108.153", "2606:4700::1111"]) ok(!F.isPrivateIp(ip), `allows ${ip}`);
for (const u of ["http://localhost/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd", "http://example.ie:8080/", "http://user:pw@example.ie/"]) {
  let threw = false;
  try { await F.fetchPage(u); } catch (e) { threw = e instanceof F.ResearchError; }
  ok(threw, `refuses ${u}`);
}

// Email: template fallback with no AI.
const t = await E.writeEmail(p, { sender: "Colm Aherne" });
ok(t.source === "template" && t.offer === "receptionist", "no AI → template, receptionist offer for aesthetics");
ok(/^Hi Sarah,/.test(t.body) && t.body.includes("Saw that your site asks people to ring to book.") && t.subject.includes(p.business), "template is personalised with name, hook and business");
ok(t.check.ok, `template passes checks (${t.check.notes.join(" ")})`);
ok(t.followUps.length === 2 && t.followUps.every((f) => !/\{\{/.test(f.body)), "two follow-ups, no gaps");

// Email: a good AI draft is used, wrapped with greeting, sign-off and opt-out.
const good = JSON.stringify({ subject: `Weekend calls at ${p.business}`, body: `Saw that your site asks people to ring to book, and you're closed at weekends.\n\nThat's when a lot of people get round to booking, and most won't leave a voicemail. Ringly answers those calls as ${p.business} and texts you the booking request straight away.\n\nWorth a quick look?`, facts_used: ["ring to book", "closed weekends"] });
const ai = await E.writeEmail(p, { sender: "Colm Aherne", complete: async () => ({ text: "```json\n" + good + "\n```", provider: "fake" }) });
ok(ai.source === "ai" && ai.provider === "fake", `good AI draft used (${ai.notes.join(" ")})`);
ok(/^Hi Sarah,\n\n/.test(ai.body) && /\nColm\nRingly\n\n/.test(ai.body) && ai.body.endsWith("I won't email again."), "greeting, sign-off and opt-out added");

// Email: invented numbers, links and prices are rejected twice → template.
let calls = 0;
const bad = await E.writeEmail(p, {
  sender: "Colm",
  complete: async () => { calls++; return { text: JSON.stringify({ subject: "Hi", body: `Glow has 500 missed calls a month! See https://ringly.ie, only €99. Worth a look?`, facts_used: [] }), provider: "fake" }; },
});
ok(calls === 2 && bad.source === "template", "bad drafts retried once, then template");
ok(bad.notes.some((n) => /500/.test(n)) && bad.notes.some((n) => /price, link/.test(n)), "says why the drafts were rejected");

// Email: AI errors fall back quietly.
const down = await E.writeEmail(p, { sender: "Colm", complete: async () => { throw new Error("rate limit"); } });
ok(down.source === "template" && down.notes.some((n) => /rate limit/.test(n)), "AI error → template with a note");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
