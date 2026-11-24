/* Website leads from Resend, against a fake Resend (global fetch is replaced; nothing reaches Resend).
 * Run: npm run test:resend
 *
 * Checks: the enquiry email that ringly.ie's submission-created.mjs writes parses back into its fields; only
 * "New enquiry:" emails are kept; pagination; retries on 429; a sending-only key gives a clear message; and the
 * code only ever makes GET requests (it can't send email). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const { parseEnquiry, listWebsiteLeads, getWebsiteLead, resendConfigured, ResendError, forgetWebsiteLeadList } = await jiti.import(
  path.join(root, "src/lib/integrations/resend.ts"),
);

let fails = 0;
const ok = (c, m) => {
  if (c) console.log("ok  ", m);
  else {
    fails++;
    console.log("FAIL", m);
  }
};
const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/* The exact layout buildEmails() writes in ringly-website/netlify/functions/submission-created.mjs. */
const enquiry = (o) =>
  [
    `New enquiry from the ${o.form ?? "contact"} form on ringly.ie.`,
    "",
    `Name:     ${o.name ?? "-"}`,
    `Business: ${o.business ?? "-"}`,
    `Email:    ${o.email ?? "-"}`,
    `Phone:    ${o.phone ?? "-"}`,
    `Website:  ${o.website ?? "-"}`,
    `Service:  ${o.service ?? "Not sure yet"}`,
    "",
    "Message:",
    o.message ?? "(none)",
    "",
    o.email ? "Reply to this email to answer them directly." : "Their email address doesn't look valid, so ring them instead.",
  ].join("\n");

/* ---- parsing ---- */
{
  const p = parseEnquiry(
    enquiry({
      name: "Aoife Brennan",
      business: "Brennan Physio",
      email: "aoife@brennanphysio.ie",
      phone: "087 123 4567",
      website: "brennanphysio.ie",
      service: "AI receptionist",
      message: "We miss calls while treating.\n\nName: not a field\nCan you help?",
    }),
  );
  ok(p.name === "Aoife Brennan" && p.business === "Brennan Physio", "name and business");
  ok(p.email === "aoife@brennanphysio.ie" && p.phone === "087 123 4567", "email and phone");
  ok(p.website === "brennanphysio.ie" && p.service === "AI receptionist" && p.form === "contact", "website, service, form");
  ok(p.message === "We miss calls while treating.\n\nName: not a field\nCan you help?", "multi-line message kept whole, with lookalike lines");

  const e = parseEnquiry(enquiry({ name: "Sean", business: "Sean's Garage" }));
  ok(e.email === null && e.phone === null && e.website === null, '"-" becomes empty');
  ok(e.message === null, '"(none)" message becomes empty');
  ok(e.service === "Not sure yet", "default service kept");
  ok(parseEnquiry(enquiry({ name: "A", message: "hi" }).replace(/\n/g, "\r\n")).message === "hi", "CRLF line endings");
}

/* ---- the fake Resend ---- */
let calls = [];
let script = null;
const ID = (n) => `01a1e5bf-07f8-777d-9a9d-${String(n).padStart(12, "0")}`;
const EMAILS = {
  [ID(1)]: { id: ID(1), subject: "New enquiry: Brennan Physio", created_at: "2026-11-20 10:00:00+00", last_event: "delivered",
    text: enquiry({ name: "Aoife Brennan", business: "Brennan Physio", email: "aoife@brennanphysio.ie", message: "Hello" }), reply_to: ["aoife@brennanphysio.ie"] },
  [ID(2)]: { id: ID(2), subject: "Thanks for getting in touch with Ringly", created_at: "2026-11-20 10:00:00+00", last_event: "delivered", text: "Hi" },
  [ID(3)]: { id: ID(3), subject: "New enquiry: Sean's Garage", created_at: "2026-11-19 09:00:00+00", last_event: "bounced",
    text: null, html: "<p>" + enquiry({ name: "Sean", business: "Sean's Garage", email: "not-an-email" }).replace(/\n/g, "<br>") + "</p>",
    reply_to: null },
};
const PAGE1 = [EMAILS[ID(1)], EMAILS[ID(2)]];
const PAGE2 = [EMAILS[ID(3)]];

globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  calls.push({ method: init.method ?? "GET", path: u.pathname + u.search, auth: init.headers?.Authorization });
  const override = script?.(u, init, calls.length);
  if (override) return override;
  if (u.pathname === "/emails") {
    const strip = (e) => ({ id: e.id, subject: e.subject, created_at: e.created_at, last_event: e.last_event });
    return u.searchParams.get("after") === ID(2) ? json(200, { data: PAGE2.map(strip), has_more: false }) : json(200, { data: PAGE1.map(strip), has_more: true });
  }
  const m = u.pathname.match(/^\/emails\/(.+)$/);
  if (m && EMAILS[m[1]]) return json(200, EMAILS[m[1]]);
  return json(404, { message: "not found" });
};

ok(!resendConfigured({}), "not configured without RESEND_API_KEY");
process.env.RESEND_API_KEY = "re_test_full";
ok(resendConfigured(), "configured with RESEND_API_KEY");

{
  const leads = await listWebsiteLeads();
  ok(leads.length === 2, "only New enquiry emails, across both pages");
  ok(leads[0].business === "Brennan Physio" && leads[0].email === "aoife@brennanphysio.ie", "first lead parsed");
  ok(leads[1].business === "Sean's Garage" && leads[1].delivery === "bounced", "HTML-only email parsed, delivery kept");
  ok(leads[1].email === "not-an-email", "body email used even when not valid (the CRM step validates it)");
  ok(calls.some((c) => c.path.includes(`after=${ID(2)}`)), "second page requested with after=");
  ok(calls.every((c) => c.auth === "Bearer re_test_full"), "key sent as a bearer token");
}

{
  calls = [];
  await listWebsiteLeads();
  ok(calls.length === 0, "the list is reused for a minute (the bell checks on every page)");
  forgetWebsiteLeadList();
  calls = [];
  await listWebsiteLeads();
  ok(calls.some((c) => c.path.startsWith("/emails?")) && !calls.some((c) => c.path.startsWith("/emails/")), "after that, only the list is fetched again; email bodies stay cached");
}

{
  ok((await getWebsiteLead(ID(2))) === null, "getWebsiteLead refuses a non-enquiry email");
  ok((await getWebsiteLead(ID(1)))?.name === "Aoife Brennan", "getWebsiteLead returns the lead");
}

{
  let n = 0;
  forgetWebsiteLeadList();
  script = (u) => (u.pathname === "/emails" && n++ === 0 ? json(429, { message: "slow down" }, { "retry-after": "0" }) : undefined);
  const leads = await listWebsiteLeads();
  ok(leads.length === 2 && n >= 2, "retries after a 429");
  script = null;
}

{
  forgetWebsiteLeadList();
  script = () => json(401, { name: "restricted_api_key", message: "This API key is restricted to only send emails" });
  let err;
  try {
    await listWebsiteLeads();
  } catch (e) {
    err = e;
  }
  ok(err instanceof ResendError && /Full access/.test(err.message), "sending-only key explained");
  script = null;
}

ok(calls.every((c) => c.method === "GET"), "only GET requests");
const src = fs.readFileSync(path.join(root, "src/lib/integrations/resend.ts"), "utf8");
ok(!/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(src), "no code path sends, changes or deletes in Resend");

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
