#!/usr/bin/env node
/*
 * Research a business from its website and write a personalised Ringly cold email, from the terminal.
 * Same code as the Research page in Business OS (src/lib/research/*).
 *
 *   npm run research -- https://www.someclinic.ie
 *   npm run research -- someclinic.ie --name Aoife --sender "Colm Aherne"
 *   npm run research -- mary@someclinic.ie --json > out.json
 *
 * Options: --name <first name>  --business <name>  --niche <e.g. Aesthetics>  --offer receptionist|dental|ads
 *          --sender <your name>  --json (machine-readable)  --no-ai (template only)
 * AI: uses AI_SMALL_API_KEY / AI_SMALL_BASE_URL / AI_SMALL_MODEL from .env.local (Groq by default). Without a key
 * you still get the research and Ringly's template with the best opening line.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});

// .env.local, without overriding real environment variables.
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

const argv = process.argv.slice(2);
const flag = (k) => argv.includes(`--${k}`);
const opt = (k) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const target = argv.find((a, i) => !a.startsWith("--") && !(i > 0 && argv[i - 1].startsWith("--") && !["--json", "--no-ai"].includes(argv[i - 1])));
if (!target) {
  console.error("Usage: npm run research -- <website or business email> [--name Aoife] [--sender \"Colm Aherne\"] [--json] [--no-ai]");
  process.exit(2);
}

const X = await jiti.import(path.join(root, "src/lib/research/extract.ts"));
const F = await jiti.import(path.join(root, "src/lib/research/fetch.ts"));
const E = await jiti.import(path.join(root, "src/lib/research/email.ts"));

const url = target.includes("@") ? X.startUrl(null, target) : X.startUrl(target);
if (!url) {
  console.error("That email is on a free mail service (gmail, outlook…), so there's no website to read. Pass the website instead.");
  process.exit(2);
}

const key = (process.env.AI_SMALL_API_KEY ?? "").trim();
const base = (process.env.AI_SMALL_BASE_URL || "https://api.groq.com/openai/v1").replace(/\/$/, "");
const model = process.env.AI_SMALL_MODEL || "openai/gpt-oss-120b";
const complete =
  key && !flag("no-ai")
    ? async (system, prompt) => {
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify({ model, temperature: 0.5, max_tokens: 900, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
          signal: AbortSignal.timeout(60_000),
        });
        if (!res.ok) throw new Error(`AI provider answered ${res.status}`);
        const j = await res.json();
        return { text: j.choices?.[0]?.message?.content ?? "", provider: j.model ?? model };
      }
    : null;

try {
  const r = await F.researchWebsite(url, { business: opt("business"), niche: opt("niche") });
  const email = await E.writeEmail(r.profile, { sender: opt("sender") || process.env.RESEARCH_SENDER || "Colm Aherne", name: opt("name"), offer: opt("offer"), complete });
  if (flag("json")) {
    console.log(JSON.stringify({ research: r, email }, null, 2));
  } else {
    const p = r.profile;
    const line = (k, v) => v && console.log(`${k.padEnd(12)} ${v}`);
    console.log(`\n=== ${p.business} ===  (${r.profile.pages.length} pages, ${(r.ms / 1000).toFixed(1)}s)`);
    line("Website", p.url);
    line("Kind", p.niche);
    line("Town", p.town);
    line("Owner", p.ownerFullName);
    line("Emails", p.emails.join(", "));
    line("Phones", p.phones.join(", "));
    line("Booking", p.bookingSystem ?? (p.facts.some((f) => f.kind === "phone_booking") ? "by phone" : ""));
    line("Chat", p.chatWidget);
    line("Socials", p.socials.map((s) => s.network).join(", "));
    console.log("\nFacts:");
    for (const f of p.facts) console.log(`  - [${f.kind}] ${f.text}`);
    console.log("\nOpening lines:");
    for (const h of p.hooks) console.log(`  - ${h.line}`);
    console.log(`\n=== Email (${email.source === "ai" ? `AI: ${email.provider}` : "template"}, ${email.check.words} words) ===`);
    console.log(`Subject: ${email.subject}\n\n${email.body}`);
    for (const f of email.followUps) console.log(`\n--- Follow-up ${f.step} (day ${f.dayAfterFirst}) ---\n${f.body}`);
    if (email.notes.length) console.log(`\nNotes:\n  - ${email.notes.join("\n  - ")}`);
    if (r.failedPages.length) console.log(`\nCouldn't read: ${r.failedPages.join(", ")}`);
  }
} catch (e) {
  console.error(e instanceof F.ResearchError ? e.message : e);
  process.exit(1);
}
