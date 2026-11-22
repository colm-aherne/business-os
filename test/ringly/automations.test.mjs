/* Business OS's side of the automations control (src/lib/ringly/automations.ts) against a fake Google Sheets.
 * Run: npm run test:automations (with the Apps Script tests). */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const jiti = createJiti(import.meta.url, {
  alias: { "server-only": path.join(root, "node_modules", "server-only", "empty.js"), "@": path.join(root, "src") },
});
const { loadAutomations, requestAutomation, parseRequests } = await jiti.import(path.join(root, "src/lib/ringly/automations.ts"));
const { AUTOMATIONS } = await jiti.import(path.join(root, "src/lib/ringly/automations-registry.ts"));

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

/* ---- a fake Sheets API over in-memory tabs ---- */
const tabs = new Map();
const calls = [];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const tabOf = (range) => decodeURIComponent(range).match(/^'((?:[^']|'')+)'!/)?.[1].replace(/''/g, "'");
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(String(url));
  const method = init.method ?? "GET";
  calls.push(`${method} ${decodeURIComponent(u.pathname.split("/spreadsheets/")[1])}`);
  const m = u.pathname.match(/\/spreadsheets\/([^/:]+)(?::batchUpdate)?(?:\/values\/(.+?))?(:append)?$/);
  if (!m) return json(404, {});
  const range = m[2];
  if (!range && method === "GET") return json(200, { sheets: [...tabs.keys()].map((t, i) => ({ properties: { title: t, sheetId: i } })) });
  if (u.pathname.endsWith(":batchUpdate")) {
    const body = JSON.parse(init.body);
    const replies = body.requests.map((r) => {
      if (r.addSheet) { tabs.set(r.addSheet.properties.title, []); return { addSheet: { properties: { sheetId: tabs.size - 1 } } }; }
      return {};
    });
    return json(200, { replies });
  }
  const t = tabOf(range);
  if (!tabs.has(t)) return json(400, { error: { message: `Unable to parse range: ${decodeURIComponent(range)}` } });
  const rows = tabs.get(t);
  if (m[3]) { for (const v of JSON.parse(init.body).values) rows.push(v); return json(200, {}); }
  if (method === "PUT") { const v = JSON.parse(init.body).values; v.forEach((line, i) => (rows[i] = line)); return json(200, {}); }
  return json(200, { values: rows.slice(1) }); // every range here starts at row 2
};

const deps = {
  token: async (email) => { if (email === "colm.aherne.ringly@gmail.com") return "tok"; throw new Error(`${email} is not connected yet.`); },
  cache: { get: async () => null, set: async () => {}, del: async () => {} },
};

/* ---- the two sides agree on the sheet layout ---- */
const gs = fs.readFileSync(path.join(root, "apps-script", "Automations.gs"), "utf8");
const ts = fs.readFileSync(path.join(root, "src", "lib", "ringly", "automations.ts"), "utf8");
const headOf = (src, name) => src.match(new RegExp(`${name}\\s*=\\s*(\\[[^\\]]+\\])`))?.[1].replace(/'/g, '"').replace(/\s/g, "");
ok(headOf(gs, "AUTO_REQ_HEAD") === headOf(ts, "REQ_HEAD"), "the requests tab has the same columns on both sides");
ok(/AUTO_REQUESTS_TAB = 'Ringly Automation Requests'/.test(gs) && /REQUESTS_TAB = "Ringly Automation Requests"/.test(ts), "and the same tab name");
// Both kinds: the ones Automations.gs switches (run:) and the ones that keep their own triggers (AUTO_OWN_, needs:).
const gsIds = [...gs.matchAll(/^ {2}(\w+): \{\n(?:\s+\/\/.*\n)*\s+(?:run|needs):/gm)].map((x) => x[1]).sort().join();
ok(gsIds === AUTOMATIONS.map((a) => a.id).sort().join(), `the same automations (${gsIds})`);
ok(/CONTROL_EVERY_MIN = 5/.test(fs.readFileSync(path.join(root, "src/lib/ringly/automations-registry.ts"), "utf8")) && /AUTO_CONTROL_MIN = 5/.test(gs), "and the same check interval");

/* ---- validation happens before anything reaches Google ---- */
for (const [input, why] of [
  [{ account: "stranger@evil.com", automation: "sender", action: "run_now" }, "an account that isn't a sender"],
  [{ account: "sharkeyjoey7@gmail.com", automation: "deleteAll", action: "run_now" }, "an unknown automation"],
  [{ account: "sharkeyjoey7@gmail.com", automation: "sender", action: "eval" }, "an unknown action"],
]) {
  calls.length = 0;
  let threw = false;
  try { await requestAutomation(deps, { ...input, by: "owner@biz.ie" }); } catch { threw = true; }
  ok(threw && calls.length === 0, `refused before any call: ${why}`);
}

/* ---- the first request creates the tab, later ones append ---- */
calls.length = 0;
const r1 = await requestAutomation(deps, { account: "SharkeyJoey7@gmail.com", automation: "autoReply", action: "disable", by: "owner@biz.ie" });
const REQ = tabs.get("Ringly Automation Requests");
ok(REQ?.[0]?.[0] === "id" && REQ.length === 2, "the requests tab is created with its header, then the request is added");
ok(REQ[1][1] === "sharkeyjoey7@gmail.com" && REQ[1][6] === "pending" && REQ[1][5] === "owner@biz.ie" && r1.status === "pending", "the row names the account, the person who asked and starts pending");
ok(calls.some((c) => c.startsWith("POST") && c.includes(":append")), "rows are appended, never overwritten");
const before = REQ.length;
const again = await requestAutomation(deps, { account: "sharkeyjoey7@gmail.com", automation: "autoReply", action: "disable", by: "owner@biz.ie" });
ok(again.id === r1.id && REQ.length === before, "the same request still waiting isn't added twice");
await requestAutomation(deps, { account: "sharkeyjoey7@gmail.com", automation: "autoReply", action: "dry_run", by: "owner@biz.ie" });
ok(REQ.length === before + 1, "a different request is added");

/* ---- loading state and results ---- */
tabs.set("Ringly Automations", [
  ["account", "automation", "available", "on", "scheduled", "last_run", "last_ok", "last_summary", "last_error", "heartbeat", "version"],
  ["sharkeyjoey7@gmail.com", "sender", "yes", "yes", "yes", "2026-11-21T09:40:00.000Z", "yes", "Today: 3 of 40 emails sent.", "", new Date().toISOString(), "1"],
  ["sharkeyjoey7@gmail.com", "autoReply", "yes", "no", "yes", "", "", "", "", new Date().toISOString(), "1"],
  ["intruder@evil.com", "sender", "yes", "yes", "yes", "", "", "", "", "", "1"],
  ["sharkeyjoey7@gmail.com", "bitcoinMiner", "yes", "yes", "yes", "", "", "", "", "", "1"],
]);
REQ[1][6] = "done";
REQ[1][9] = "Turned off.";
const data = await loadAutomations(deps, ["colm.aherne.ringly@gmail.com"]);
ok(data.states.length === 2 && data.states[0].on === true && data.states[1].on === false && data.states[0].lastOk === true, "state rows are read for known accounts and automations only");
ok(data.requests.find((r) => r.id === r1.id)?.status === "done" && data.requests[0].requestedAt >= data.requests.at(-1).requestedAt, "requests come back newest first with their result");
ok(data.accounts.length === 5 && data.connected[0] === "colm.aherne.ringly@gmail.com", "every sending account is listed");

const old = parseRequests([["x", "sharkeyjoey7@gmail.com", "sender", "run_now", "2026-01-01T00:00:00Z", "o", "done", "", "", ""]]);
ok(old.length === 0, "requests older than two weeks are left out");
const weird = parseRequests([["y", "sharkeyjoey7@gmail.com", "sender", "run_now", new Date().toISOString(), "o", "hacked", "", "", ""]]);
ok(weird[0].status === "failed", "an unexpected status reads as failed, never as done");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
