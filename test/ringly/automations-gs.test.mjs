/* apps-script/Automations.gs, run in Node against simulated Apps Script services (triggers, script properties,
 * the Master Leads sheet). The real automations are stubs that record when they run, so nothing reaches Google.
 * Run: npm run test:automations */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCE = fs.readFileSync(path.join(root, "apps-script", "Automations.gs"), "utf8");

let fails = 0;
const ok = (c, m) => { if (c) console.log("ok  ", m); else { fails++; console.log("FAIL", m); } };

/* ---- one shared spreadsheet (Master Leads) ---- */
function makeSheet(rows) {
  const range = (r, c, nr, nc) => ({
    getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => rows[r - 1 + i]?.[c - 1 + j] ?? "")),
    setValues: (v) => v.forEach((line, i) => line.forEach((x, j) => { (rows[r - 1 + i] ??= [])[c - 1 + j] = x; })),
    setNumberFormat: () => {},
  });
  return { rows, getLastRow: () => rows.length, getMaxRows: () => Math.max(rows.length, 1000), getRange: range, appendRow: (r) => rows.push([...r]) };
}
const tabs = new Map();
const ss = {
  getSheetByName: (n) => (tabs.has(n) ? makeSheet(tabs.get(n)) : null),
  insertSheet: (n) => { tabs.set(n, []); return makeSheet(tabs.get(n)); },
  getNumSheets: () => tabs.size,
};

/* ---- one Apps Script project per account ---- */
function account(email, { has = ["tick", "autoReplyTick", "signalFinderDaily", "tradeListDaily"], triggers = [], extra = "" } = {}) {
  const props = new Map();
  const trig = triggers.map((h) => ({ h, spec: "old" }));
  const calls = [];
  const builder = (h) => {
    const spec = [];
    const b = {
      everyMinutes: (m) => { spec.push(`every ${m}m`); return b; },
      everyDays: (d) => { spec.push(`every ${d}d`); return b; },
      atHour: (x) => { spec.push(`at ${x}h`); return b; },
      create: () => { trig.push({ h, spec: spec.join(" ") }); },
    };
    return b;
  };
  const ctx = {
    // Like Apps Script: console.log can't be replaced (assigning it silently does nothing).
    console: Object.freeze({ log: (...a) => calls.push(["log", a.join(" ")]) }),
    SpreadsheetApp: { openById: (id) => { if (id !== "SHEET") throw new Error("wrong sheet"); return ss; }, flush: () => {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)), deleteProperty: (k) => props.delete(k) }) },
    ScriptApp: {
      getProjectTriggers: () => trig.map((t) => ({ getHandlerFunction: () => t.h, _t: t })),
      deleteTrigger: (t) => { const i = trig.indexOf(t._t); if (i !== -1) trig.splice(i, 1); },
      newTrigger: (h) => ({ timeBased: () => builder(h) }),
    },
    LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => email }) },
    Utilities: { formatDate: (_d, _z, f) => (f === "H" ? "9" : f === "Z" ? "+0000" : "15") },
  };
  vm.createContext(ctx);
  const stub = (name, body = "") => (has.includes(name) ? `function ${name}() { __calls.push(['run', '${name}']); ${body} }` : "");
  const prelude = [
    "const TRADE_SHEET_ID = 'SHEET'; const TICK_MIN = 10;",
    "function myEmail_() { return Session.getEffectiveUser().getEmail(); }",
    // The real scripts log through log_ (Code.gs).
    "function log_(text) { console.log(text); }",
    "function today_() { return '2026-11-21'; }",
    "function maybeSendDigest_() { __calls.push(['run', 'maybeSendDigest_']); }",
    "function shareInbox_() { __calls.push(['run', 'shareInbox_']); }",
    stub("tick", "log_('Today: 3 of 40 emails sent.');"),
    stub("autoReplyTick"),
    stub("signalFinderDaily"),
    stub("tradeListDaily", "throw new Error('Master Leads is busy');"),
    stub("finderTick"),
    has.includes("tick") ? "function preview() { log_('Would send: a@b.ie'); } function previewFollowUps() { log_('Would follow up: c@d.ie'); }" : "",
    has.includes("autoReplyTick") ? "function autoReplyDryRun() { log_('Would answer 2 replies'); }" : "",
    has.includes("tradeListDaily") ? "function tradeListDryRun() { log_('Would draft 25'); }" : "",
    extra,
  ].join("\n");
  ctx.__calls = calls;
  vm.runInContext(prelude + "\n" + SOURCE, ctx);
  return { ctx, props, trig, calls, run: (fn) => vm.runInContext(`${fn}()`, ctx) };
}

const STATE = "Ringly Automations";
const REQ = "Ringly Automation Requests";
const now = new Date().toISOString();
const ran = (a, name) => a.calls.some((c) => c[0] === "run" && c[1] === name);
const reset = (a) => a.calls.splice(0);

/* ---- install keeps what was on ---- */
const A = account("a@ringly.ie", { triggers: ["tick", "autoReplyTick", "fbDailyPost"] });
A.run("automationsInstall");
const handlers = A.trig.map((t) => t.h).sort();
ok(!handlers.includes("tick") && !handlers.includes("autoReplyTick"), "the old triggers are replaced");
ok(handlers.includes("fbDailyPost"), "unrelated triggers (Facebook) are left alone");
ok(["autoSender", "autoAutoReply", "autoSignalFinder", "autoTradeList", "automationControlTick"].every((h) => handlers.includes(h)), "each automation in this copy gets its switchable trigger, plus the control check");
ok(!handlers.includes("autoLeadFinder"), "an automation missing from this copy gets no trigger");
ok(A.trig.find((t) => t.h === "autoSender").spec === "every 10m" && A.trig.find((t) => t.h === "autoSignalFinder").spec === "every 1d at 6h", "schedules match the old install functions");
ok(A.trig.find((t) => t.h === "automationControlTick").spec === "every 5m", "requests are checked every 5 minutes");
// v3: each account's own switch, '1' off and '0' on (the old shared auto-off-<id> keys are left alone).
const sw = (id) => A.props.get(`auto-off-${id}-a@ringly.ie`);
ok(sw("signalFinder") === "1" && sw("tradeList") === "1" && sw("sender") === "0" && sw("autoReply") === "0" && !A.props.has("auto-off-sender"), "what was on stays on; what wasn't installed starts off");
const stateRows = () => tabs.get(STATE).slice(1);
ok(stateRows().filter((r) => r[0] === "a@ringly.ie").length === 6 && tabs.get(STATE)[0][0] === "account", "the state tab gets a header and one row per automation (the social autopilot too)");
ok(stateRows().find((r) => r[0] === "a@ringly.ie" && r[1] === "socialAutopilot")[2] === "no", "a copy without the social autopilot says so");
A.run("automationsInstall");
ok(A.trig.filter((t) => t.h === "autoSender").length === 1 && sw("signalFinder") === "1" && sw("sender") === "0", "installing again doesn't duplicate triggers or reset switches");
ok(stateRows().filter((r) => r[0] === "a@ringly.ie").length === 6, "and doesn't duplicate state rows");

/* ---- the switch ---- */
reset(A);
A.run("autoSender");
ok(ran(A, "tick"), "an automation that's on runs");
ok(JSON.parse(A.props.get("auto-last-sender-a@ringly.ie")).summary === "Today: 3 of 40 emails sent.", "its last log line is kept as the summary");
reset(A);
A.props.set("auto-off-sender-a@ringly.ie", "1");
A.run("autoSender");
ok(!ran(A, "tick") && ran(A, "maybeSendDigest_") && ran(A, "shareInbox_"), "with sending off, the morning email and All inboxes still run, but nothing sends");
A.props.delete("auto-off-sender-a@ringly.ie");
reset(A);
A.run("autoSignalFinder");
ok(!ran(A, "signalFinderDaily"), "an automation that's off doesn't run");
A.props.delete("auto-off-tradeList-a@ringly.ie");
A.run("autoTradeList");
const tl = JSON.parse(A.props.get("auto-last-tradeList-a@ringly.ie"));
ok(tl.ok === false && /busy/.test(tl.error), "a failure is recorded with its message, not thrown");

/* ---- requests from Business OS ---- */
const B = account("b@ringly.ie", { has: ["tick"], triggers: ["tick"] });
B.run("automationsInstall");
// Business OS creates the requests tab with its header the first time it asks for something.
tabs.set(REQ, [["id", "account", "automation", "action", "requested_at", "requested_by", "status", "started_at", "finished_at", "output"]]);
const reqRow = (id, acct, automation, action, at = now) => tabs.get(REQ).push([id, acct, automation, action, at, "owner@biz.ie", "pending", "", "", ""]);
reqRow("r1", "a@ringly.ie", "autoReply", "disable");
reqRow("r2", "a@ringly.ie", "tradeList", "dry_run");
reqRow("r3", "a@ringly.ie", "signalFinder", "run_now");
reqRow("r4", "a@ringly.ie", "sender", "run_now");
reqRow("r5", "a@ringly.ie", "sender", "delete_everything");
reqRow("r6", "a@ringly.ie", "evilScript", "run_now");
reqRow("r7", "b@ringly.ie", "sender", "dry_run");
reqRow("r8", "a@ringly.ie", "sender", "dry_run", new Date(Date.now() - 3 * 3600e3).toISOString());
reqRow("r9", "a@ringly.ie", "leadFinder", "run_now");
reset(A);
A.run("automationControlTick");
const byId = (id) => tabs.get(REQ).find((r) => r[0] === id);
ok(byId("r1")[6] === "done" && A.props.get("auto-off-autoReply-a@ringly.ie") === "1", "disable turns it off");
ok(byId("r2")[6] === "done" && /Dry run: nothing was sent or changed/.test(byId("r2")[9]) && /Would draft 25/.test(byId("r2")[9]) && !ran(A, "tradeListDaily"), "a dry run returns its log and never runs the real thing");
ok(byId("r3")[6] === "failed" && /turned off/.test(byId("r3")[9]) && !ran(A, "signalFinderDaily"), "run now refuses an automation that's off");
ok(byId("r4")[6] === "done" && ran(A, "tick") && /3 of 40/.test(byId("r4")[9]), "run now runs one check and reports what it did");
ok(byId("r5")[6] === "failed" && /Unknown action/.test(byId("r5")[9]), "unknown actions are refused");
ok(byId("r6")[6] === "failed" && /Unknown automation/.test(byId("r6")[9]), "only the listed automations can be run");
ok(byId("r7")[6] === "pending", "another account's requests are left for that account");
ok(byId("r8")[6] === "expired", "a request older than an hour is skipped, not run");
ok(byId("r9")[6] === "failed" && /doesn't have/.test(byId("r9")[9]), "an automation missing from this copy says so");
ok(byId("r1")[7] && byId("r1")[8], "start and finish times are recorded");
reset(B);
B.run("automationControlTick");
ok(byId("r7")[6] === "done" && /Would send: a@b\.ie/.test(byId("r7")[9]) && !ran(B, "tick"), "the other account carries out its own request");
const aRows = stateRows().filter((r) => r[0] === "a@ringly.ie");
const ar = aRows.find((r) => r[1] === "autoReply");
ok(ar[3] === "no" && ar[4] === "yes" && ar[9], "state shows it's off, still scheduled, with a fresh heartbeat");
ok(stateRows().filter((r) => r[0] === "b@ringly.ie" && r[2] === "yes").length === 1, "the other account reports only what its copy has");

reset(A);
A.run("automationControlTick");
ok(!A.calls.some((c) => c[0] === "run"), "finished requests aren't run again");

/* ---- an old install function run by mistake is flagged ---- */
A.trig.push({ h: "autoReplyTick", spec: "old" });
A.run("automationControlTick");
ok(/run twice/.test(stateRows().find((r) => r[0] === "a@ringly.ie" && r[1] === "autoReply")[8]), "a leftover old trigger is reported (it would run twice)");

/* ---- uninstall ---- */
A.trig.splice(A.trig.findIndex((t) => t.h === "autoReplyTick" && t.spec === "old"), 1);
A.run("automationsUninstall");
const after = A.trig.map((t) => t.h);
ok(!after.some((h) => /^auto[A-Z]/.test(h) || h === "automationControlTick"), "uninstall removes this file's triggers");
ok(after.includes("tick") && after.includes("tradeListDaily") && !after.includes("autoReplyTick") && !after.includes("signalFinderDaily"), "and puts back the original triggers for what's on");

/* ---- the self-test from the editor ---- */
reset(B);
B.run("automationsSelfTest");
const selfRow = tabs.get(REQ).find((r) => String(r[0]).startsWith("selftest-"));
ok(selfRow && selfRow[1] === "b@ringly.ie" && selfRow[3] === "dry_run" && selfRow[6] === "done", "the self-test queues a sender dry run and carries it out at once");
ok(!ran(B, "tick") && B.calls.some((c) => c[0] === "log" && /Self-test passed/.test(c[1]) && /Would send/.test(c[1])), "it logs the dry run's output and sends nothing");

/* ---- the social autopilot (keeps its own triggers and switch) ---- */
{
  const autopost = `
    function apSetOn(on) {
      ScriptApp.getProjectTriggers().forEach(function (t) { if (['apPlan', 'apTick'].indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t); });
      if (on) { ScriptApp.newTrigger('apPlan').timeBased().everyDays(1).atHour(18).create(); ScriptApp.newTrigger('apTick').timeBased().everyMinutes(15).create(); }
      PropertiesService.getScriptProperties().setProperty('AP_ON', on ? '1' : '');
      __calls.push(['run', 'apSetOn ' + on]);
    }
    function apStatus() { const p = PropertiesService.getScriptProperties(); return { on: p.getProperty('AP_ON') === '1', planHour: 18, today: 10, tomorrow: 10, instagram: true, last: JSON.parse(p.getProperty('AP_LAST') || 'null') }; }
    function apPlan() { __calls.push(['run', 'apPlan']); PropertiesService.getScriptProperties().setProperty('AP_LAST', JSON.stringify({ at: '2026-11-22T18:05:10', ok: true, note: '2026-11-23: 10 posts planned.' })); }
    function apTick() { __calls.push(['run', 'apTick']); }`;
  const C = account("c@ringly.ie", { has: ["tick"], triggers: ["tick", "apPlan", "apTick"], extra: autopost });
  C.props.set("AP_ON", "1");
  C.props.set("FB_MAKE_WEBHOOK", "https://hook.example/x");
  C.run("automationsInstall");
  const ch = C.trig.map((t) => t.h);
  ok(ch.includes("apPlan") && ch.includes("apTick") && C.trig.find((t) => t.h === "apTick").spec === "old", "install leaves the autopilot's own triggers alone");
  const soc = () => stateRows().find((r) => r[0] === "c@ringly.ie" && r[1] === "socialAutopilot");
  ok(soc()[2] === "yes" && soc()[3] === "yes" && soc()[4] === "yes", "its state shows available, on and scheduled");
  reqRow("s1", "c@ringly.ie", "socialAutopilot", "dry_run");
  reqRow("s2", "c@ringly.ie", "socialAutopilot", "run_now");
  reqRow("s3", "c@ringly.ie", "socialAutopilot", "disable");
  reqRow("s4", "c@ringly.ie", "socialAutopilot", "run_now");
  reset(C);
  C.run("automationControlTick");
  ok(byId("s1")[6] === "done" && /nothing was posted or changed/.test(byId("s1")[9]) && /10 tomorrow/.test(byId("s1")[9]) && /Make webhook: connected/.test(byId("s1")[9]), "a check reports the setup and changes nothing");
  ok(byId("s2")[6] === "done" && ran(C, "apPlan") && /10 posts planned/.test(byId("s2")[9]), "run now fills the missing posts and reports the planning note");
  ok(byId("s3")[6] === "done" && C.props.get("AP_ON") === "" && !C.trig.some((t) => t.h === "apTick" || t.h === "apPlan"), "turning it off goes through its own switch (its triggers are removed)");
  ok(byId("s4")[6] === "failed" && /turned off/.test(byId("s4")[9]), "run now is refused while it's off");
  ok(soc()[3] === "no" && soc()[4] === "no" && soc()[5] === "2026-11-22T18:05:10.000Z" && /10 posts planned/.test(soc()[7]), "state shows it off, with the last planning run");
  reqRow("s5", "c@ringly.ie", "socialAutopilot", "enable");
  C.run("automationControlTick");
  ok(byId("s5")[6] === "done" && C.props.get("AP_ON") === "1" && C.trig.filter((t) => t.h === "apTick").length === 1, "turning it on installs its triggers once");
  ok(!ran(C, "apTick"), "nothing is posted by a request");
  C.run("automationsUninstall");
  ok(C.trig.some((t) => t.h === "apTick"), "uninstalling Business OS control leaves the autopilot running");
}

/* ---- log capture leaves things as they were ---- */
ok(vm.runInContext("typeof log_ === 'function' && log_.toString().includes('console.log(text)')", A.ctx), "log_ is put back after each run");
ok(/Would follow up: c@d\.ie/.test(byId("r7")[9]) || /Would follow up/.test(tabs.get(REQ).find((r) => String(r[0]).startsWith("selftest-"))[9]), "both dry-run functions' output is kept, through log_, even though console can't be replaced");

/* ---- it never sends on its own ---- */
ok(!/GmailApp|MailApp|UrlFetchApp|Gmail\.Users/.test(SOURCE), "the control file itself never touches Gmail or the web");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
