/**
 * Ringly automations, controlled from Business OS (Outreach → Automations).
 *
 * Add this file to each sending account's Apps Script project, next to Code.gs, then run automationsInstall once.
 * It doesn't change how any automation works. It puts each one behind an on/off switch and lets Business OS:
 *   - turn an automation on or off,
 *   - run its dry run (nothing is sent or changed),
 *   - run it once now.
 *
 * How Business OS talks to it: through two tabs of the Master Leads sheet, which both sides can already edit.
 * There's no web address to call, no new Google permission, and Business OS never runs code here.
 *   "Ringly Automation Requests"  Business OS adds a row per request; this script picks up its own account's rows
 *                                 every 5 minutes, carries them out and writes the result back.
 *   "Ringly Automations"          this script reports each automation's state and last run for its account.
 * Only the actions below can be requested, and only for the automations below.
 * Each account has its own switches, even when several accounts share one script project (see autoKey_).
 *
 * automationsInstall()   run once (again after editing this file). Keeps what was on: an automation whose trigger
 *                        wasn't installed before starts off.
 * automationsStatus()    logs what's on and when each last ran.
 * automationsSelfTest()  checks the request loop from the editor: a dry run of the sender (nothing is sent).
 * automationsUninstall() puts the original triggers back and removes this file's.
 */

const AUTO_VERSION = 3;   // 3: each account has its own on/off switch and last run, even in a shared script project
const AUTO_STATE_TAB = 'Ringly Automations';
const AUTO_REQUESTS_TAB = 'Ringly Automation Requests';
const AUTO_STATE_HEAD = ['account', 'automation', 'available', 'on', 'scheduled', 'last_run', 'last_ok', 'last_summary', 'last_error', 'heartbeat', 'version'];
const AUTO_REQ_HEAD = ['id', 'account', 'automation', 'action', 'requested_at', 'requested_by', 'status', 'started_at', 'finished_at', 'output'];
const AUTO_REQUEST_TTL_MIN = 60;   // a request not picked up within an hour is skipped
const AUTO_CONTROL_MIN = 5;        // how often requests are checked (keeps well inside the daily trigger-time quota)
const AUTO_BUDGET_MS = 270000;     // stop starting new requests after 4.5 minutes (Apps Script stops at 6)
const AUTO_OUTPUT_MAX = 4000;

/* Each automation: the function its trigger runs, the trigger handlers the old install functions created (to tell
 * what was on before), the dry-run functions, and its schedule (the same as the old install functions). */
const AUTOMATIONS_ = {
  sender: {
    run: 'tick', handlers: ['tick', 'sendOutreachDrafts'], dry: ['preview', 'previewFollowUps'],
    schedule: function (b) { return b.everyMinutes(autoTickMin_()); },
  },
  autoReply: {
    run: 'autoReplyTick', handlers: ['autoReplyTick'], dry: ['autoReplyDryRun'],
    schedule: function (b) { return b.everyMinutes(1); },
  },
  signalFinder: {
    run: 'signalFinderDaily', handlers: ['signalFinderDaily'], dry: ['signalFinderDryRun'],
    schedule: function (b) { return b.everyDays(1).atHour(6); },
  },
  tradeList: {
    run: 'tradeListDaily', handlers: ['tradeListDaily'], dry: ['tradeListDryRun'],
    schedule: function (b) { return b.everyDays(1).atHour(7); },
  },
  leadFinder: {
    run: 'finderTick', handlers: ['finderTick'], dry: ['finderDryRun'],
    schedule: function (b) { return b.everyMinutes(30); },
  },
};
const AUTO_WRAPPER_ = { sender: 'autoSender', autoReply: 'autoAutoReply', signalFinder: 'autoSignalFinder', tradeList: 'autoTradeList', leadFinder: 'autoLeadFinder' };
const AUTO_ACTIONS_ = ['enable', 'disable', 'dry_run', 'run_now'];

/* Automations that keep their own triggers and their own on/off switch (only in the account whose copy has them).
 * Business OS asks them to switch on or off, report, or run, through the same requests; their triggers are left to
 * them, so automationsInstall and automationsUninstall never touch them. */
const AUTO_OWN_ = {
  // The social autopilot (Autopost.gs): plans tomorrow's posts each evening and posts them through Make.
  socialAutopilot: {
    needs: ['apSetOn', 'apStatus', 'apPlan', 'apTick'],
    isOn: function () { return autoProps_().getProperty('AP_ON') === '1'; },
    scheduled: function (handlers) { return handlers.indexOf('apTick') !== -1 && handlers.indexOf('apPlan') !== -1; },
    setOn: function (on) { apSetOn(on); },
    last: function () {
      let l = null;
      try { l = JSON.parse(autoProps_().getProperty('AP_LAST') || 'null'); } catch (e) { /* none yet */ }
      if (!l || !l.at) return {};
      return { at: autoIso_(l.at), ok: !!l.ok, summary: autoSummary_(l.note), error: l.ok ? '' : String(l.note || '').slice(0, 300) };
    },
    report: function () {
      const s = apStatus(), p = autoProps_();
      const lines = ['Social autopilot is ' + (s.on ? 'on' : 'off') + '.',
        'Posts a day: ' + s.today + ' today, ' + s.tomorrow + ' tomorrow (planned at about ' + s.planHour + ':05 the evening before).',
        'Instagram through Make: ' + (s.instagram ? 'yes' : 'no') + '.',
        'TikTok: ' + (p.getProperty('TT_ON') === '1' ? 'on (' + (p.getProperty('TT_MODE') === 'direct' ? 'posts directly' : 'sends drafts to the TikTok inbox') + ')' : 'off') + '.',
        'Make webhook: ' + (p.getProperty('FB_MAKE_WEBHOOK') ? 'connected' : 'missing') + '. Gemini key: ' + (p.getProperty('GEMINI_API_KEY') ? 'set' : 'missing') + '.'];
      if (s.last) lines.push('Last planning run ' + s.last.at + ': ' + (s.last.ok ? '' : 'FAILED. ') + s.last.note);
      return lines.join('\n');
    },
    // Fills any of today's and tomorrow's slots that are still empty (the same as the evening run). Nothing is posted
    // here; posts go out at their times.
    runNow: function () { apPlan(); },
  },
};

/** An Autopost time ("2026-11-22T18:05:01", Irish time) as UTC ISO, like the other automations' times. */
function autoIso_(v) {
  const s = String(v || '');
  if (/Z$|[+-]\d\d:\d\d$/.test(s)) return new Date(s).toISOString();
  const zone = typeof TZ !== 'undefined' ? TZ : 'Europe/Dublin';
  const guess = new Date(s + 'Z');
  if (isNaN(guess)) return s;
  // Shift by the zone's offset at that moment (Ireland is UTC+0 or UTC+1).
  const off = Number(Utilities.formatDate(guess, zone, 'Z').replace(/^([+-])(\d\d)(\d\d)$/, function (_, sg, h, m) { return (sg === '-' ? -1 : 1) * (Number(h) * 60 + Number(m)); }));
  return new Date(guess.getTime() - off * 60000).toISOString();
}

/* Trigger handlers (one per automation). */
function autoSender() { autoRun_('sender'); }
function autoAutoReply() { autoRun_('autoReply'); }
function autoSignalFinder() { autoRun_('signalFinder'); }
function autoTradeList() { autoRun_('tradeList'); }
function autoLeadFinder() { autoRun_('leadFinder'); }

/* ---------------- running ---------------- */

function autoProps_() { return PropertiesService.getScriptProperties(); }
function autoNow_() { return new Date().toISOString(); }
function autoTickMin_() { return typeof TICK_MIN !== 'undefined' && [1, 5, 10, 15, 30].indexOf(TICK_MIN) !== -1 ? TICK_MIN : 10; }
function autoMe_() {
  if (typeof myEmail_ === 'function') return myEmail_();
  return String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
}
function autoFn_(name) { return name && typeof globalThis[name] === 'function' ? globalThis[name] : null; }
function autoAvailable_(id) {
  if (AUTO_OWN_[id]) return AUTO_OWN_[id].needs.every(function (f) { return !!autoFn_(f); });
  return !!(AUTOMATIONS_[id] && autoFn_(AUTOMATIONS_[id].run));
}
function autoOn_(id) { return AUTO_OWN_[id] ? AUTO_OWN_[id].isOn() : !autoIsOff_(id); }
function autoAllIds_() { return Object.keys(AUTOMATIONS_).concat(Object.keys(AUTO_OWN_)); }

/* Each account keeps its own switch and last run. Several accounts can share one script project (colm.aherne.ringly and
 * Joey's three do), and script properties are shared across the project, so the keys carry the account's address:
 *   auto-off-<id>-<account>    '1' off, '0' on
 *   auto-last-<id>-<account>   the last run
 * Up to version 2 the keys had no address ('auto-off-<id>', 'auto-last-<id>'), so turning something off for one account
 * turned it off for every account in the project. An account with no switch of its own yet starts from that old shared
 * switch: it's copied once and never deleted, because the other accounts may not have copied it yet. The old shared
 * last run isn't used, since it could be another account's. */
function autoKey_(kind, id) {
  const me = autoMe_();
  return me ? 'auto-' + kind + '-' + id + '-' + me : '';
}
function autoIsOff_(id) {
  const p = autoProps_(), key = autoKey_('off', id);
  const mine = key ? p.getProperty(key) : null;
  if (mine !== null) return mine === '1';
  const shared = p.getProperty('auto-off-' + id) === '1';
  if (key) p.setProperty(key, shared ? '1' : '0');
  return shared;
}
function autoSetOff_(id, off) {
  const key = autoKey_('off', id);
  if (!key) throw new Error("Can't tell which account this is, so the switch wasn't changed.");
  autoProps_().setProperty(key, off ? '1' : '0'); // '0' rather than deleting, so the old shared switch isn't read again
}
function autoLast_(id) {
  const key = autoKey_('last', id);
  try { return (key && JSON.parse(autoProps_().getProperty(key) || 'null')) || null; } catch (e) { return null; }
}
function autoSetLast_(id, last) {
  const key = autoKey_('last', id);
  if (key) autoProps_().setProperty(key, JSON.stringify(last));
}

/** Runs one automation if it's on, and records the result. The sender's ride-along jobs run even when it's off. */
function autoRun_(id) {
  if (!autoOn_(id)) {
    if (id === 'sender') autoSideJobs_();
    return { ok: true, skipped: true, output: '', error: null };
  }
  const fn = autoFn_(AUTOMATIONS_[id].run);
  if (!fn) return { ok: false, output: '', error: "This account's copy of the script doesn't have it." };
  const r = autoCapture_(fn);
  autoSetLast_(id, { at: autoNow_(), ok: r.ok, summary: autoSummary_(r.output), error: r.error || '' });
  return r;
}

/* The morning email, the daily total and All inboxes run inside the sender's check (tick). When sending is turned
 * off they keep running on the same schedule. */
function autoSideJobs_() {
  const now = new Date(), zone = typeof TZ !== 'undefined' ? TZ : 'Europe/Dublin';
  const mins = Number(Utilities.formatDate(now, zone, 'H')) * 60 + Number(Utilities.formatDate(now, zone, 'm'));
  try { if (typeof maybeSendDigest_ === 'function' && typeof today_ === 'function') maybeSendDigest_(mins, today_()); } catch (e) { console.log('Morning email: ' + e.message); }
  try { if (typeof reportSent_ === 'function') reportSent_(); } catch (e) { /* the team total leaves this account out until next time */ }
  try { if (typeof shareInbox_ === 'function') shareInbox_(false); } catch (e) { console.log('Inbox: ' + e.message); }
}

/**
 * Runs fn and keeps what it logged, so Business OS can show it. The automations log through log_ (Code.gs), which is
 * wrapped for the run; Apps Script doesn't let a script replace console.log, so that's only tried when there's no log_.
 */
function autoCapture_(fn) {
  const lines = [];
  const keep = function (args) {
    lines.push(Array.prototype.map.call(args, function (a) { return typeof a === 'string' ? a : JSON.stringify(a); }).join(' '));
  };
  const origLog = typeof globalThis.log_ === 'function' ? globalThis.log_ : null;
  const origConsole = console.log;
  let restore = null;
  if (origLog) {
    globalThis.log_ = function () { keep(arguments); return origLog.apply(this, arguments); };
    restore = function () { globalThis.log_ = origLog; };
  } else {
    try {
      console.log = function () { keep(arguments); return origConsole.apply(console, arguments); };
      restore = function () { console.log = origConsole; };
    } catch (e) { /* the run still happens; only its log isn't kept */ }
  }
  let error = null;
  try {
    fn();
  } catch (e) {
    error = e && e.message ? e.message : String(e);
  } finally {
    if (restore) restore();
  }
  const output = lines.join('\n');
  return { ok: !error, output: output.length > AUTO_OUTPUT_MAX ? '…' + output.slice(-AUTO_OUTPUT_MAX) : output, error: error };
}

function autoSummary_(output) {
  const last = String(output || '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean).pop() || '';
  return last.length > 200 ? last.slice(0, 199) + '…' : last;
}

/** One requested action. Only these actions, only these automations. */
function autoAction_(id, action) {
  const a = AUTOMATIONS_[id], own = AUTO_OWN_[id];
  if (!a && !own) return { ok: false, output: 'Unknown automation "' + id + '".' };
  if (AUTO_ACTIONS_.indexOf(action) === -1) return { ok: false, output: 'Unknown action "' + action + '".' };
  if (!autoAvailable_(id)) return { ok: false, output: "This account's copy of the script doesn't have this automation." };
  if (own) return autoOwnAction_(own, action);

  if (action === 'enable' || action === 'disable') {
    autoSetOff_(id, action === 'disable');
    autoEnsureTrigger_(id);
    return { ok: true, output: action === 'enable' ? 'Turned on.' : 'Turned off.' };
  }
  if (action === 'dry_run') {
    const fns = a.dry.map(autoFn_).filter(Boolean);
    if (!fns.length) return { ok: false, output: "This account's copy has no dry run for it." };
    const out = [];
    let ok = true;
    fns.forEach(function (f) {
      const r = autoCapture_(f);
      out.push(r.output || '(nothing to report)');
      if (!r.ok) { ok = false; out.push('Error: ' + r.error); }
    });
    return { ok: ok, output: ('Dry run: nothing was sent or changed.\n\n' + out.join('\n\n')).slice(0, AUTO_OUTPUT_MAX) };
  }
  // run_now
  if (!autoOn_(id)) return { ok: false, output: "It's turned off. Turn it on first." };
  const r = autoRun_(id);
  return { ok: r.ok, output: ((r.output || 'Ran; nothing to report.') + (r.error ? '\nError: ' + r.error : '')).slice(0, AUTO_OUTPUT_MAX) };
}

/** The same four actions for an automation that keeps its own triggers (AUTO_OWN_). */
function autoOwnAction_(own, action) {
  if (action === 'enable' || action === 'disable') {
    own.setOn(action === 'enable');
    return { ok: true, output: action === 'enable' ? 'Turned on.' : 'Turned off.' };
  }
  if (action === 'dry_run') return { ok: true, output: ('Check only: nothing was posted or changed.\n\n' + own.report()).slice(0, AUTO_OUTPUT_MAX) };
  if (!own.isOn()) return { ok: false, output: "It's turned off. Turn it on first." };
  const r = autoCapture_(own.runNow);
  const last = own.last();
  return { ok: r.ok && last.ok !== false, output: ((last.summary ? 'Done. ' + last.summary : 'Ran; nothing to report.') + (r.error ? '\nError: ' + r.error : '') + (last.error ? '\n' + last.error : '')).slice(0, AUTO_OUTPUT_MAX) };
}

/* ---------------- talking to Business OS (the Master Leads sheet) ---------------- */

function autoTab_(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getNumSheets());
    sh.getRange(1, 1, 1, head.length).setValues([head]);
  }
  // Plain text, so dates and ids stay exactly as written.
  sh.getRange(1, 1, Math.max(sh.getMaxRows(), 1), head.length).setNumberFormat('@');
  return sh;
}

function autoTime_(v) { return v instanceof Date ? v.getTime() : Date.parse(String(v || '')); }

/** Every 5 minutes: carry out this account's pending requests, then report state. */
function automationControlTick() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(2000)) return;
  const t0 = Date.now();
  try {
    const me = autoMe_();
    const ss = SpreadsheetApp.openById(TRADE_SHEET_ID);
    const req = autoTab_(ss, AUTO_REQUESTS_TAB, AUTO_REQ_HEAD);
    const n = req.getLastRow();
    if (n > 1) {
      const rows = req.getRange(2, 1, n - 1, AUTO_REQ_HEAD.length).getValues();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (String(r[1]).trim().toLowerCase() !== me) continue;
        const status = String(r[6] || '').trim();
        if (status && status !== 'pending') continue;
        const row = i + 2;
        const age = (Date.now() - autoTime_(r[4])) / 60000;
        if (!(age > -10 && age <= AUTO_REQUEST_TTL_MIN)) {
          req.getRange(row, 7, 1, 4).setValues([['expired', '', autoNow_(), 'Not picked up within an hour, so it was skipped.']]);
          continue;
        }
        if (Date.now() - t0 > AUTO_BUDGET_MS) break; // the rest wait for the next check
        req.getRange(row, 7, 1, 2).setValues([['running', autoNow_()]]);
        SpreadsheetApp.flush();
        let res;
        try {
          res = autoAction_(String(r[2]).trim(), String(r[3]).trim());
        } catch (e) {
          res = { ok: false, output: 'Error: ' + (e && e.message ? e.message : e) };
        }
        req.getRange(row, 7, 1, 1).setValues([[res.ok ? 'done' : 'failed']]);
        req.getRange(row, 9, 1, 2).setValues([[autoNow_(), res.output]]);
        SpreadsheetApp.flush();
      }
    }
    autoWriteState_(ss, me);
  } finally {
    lock.releaseLock();
  }
}

/** This account's row for each automation in "Ringly Automations" (updated in place; never touches other accounts' rows). */
function autoWriteState_(ss, me) {
  const sh = autoTab_(ss, AUTO_STATE_TAB, AUTO_STATE_HEAD);
  const handlers = ScriptApp.getProjectTriggers().map(function (t) { return t.getHandlerFunction(); });
  const now = autoNow_();
  const n = sh.getLastRow();
  const keys = (n > 1 ? sh.getRange(2, 1, n - 1, 2).getValues() : []).map(function (r) { return String(r[0]).trim().toLowerCase() + '|' + String(r[1]).trim(); });
  autoAllIds_().forEach(function (id) {
    const own = AUTO_OWN_[id];
    const last = own ? (autoAvailable_(id) ? own.last() : {}) : autoLast_(id) || {};
    const scheduled = own ? own.scheduled(handlers) : handlers.indexOf(AUTO_WRAPPER_[id]) !== -1;
    const twice = !own && AUTOMATIONS_[id].handlers.some(function (h) { return handlers.indexOf(h) !== -1; });
    const note = twice ? 'An old trigger for this is also installed, so it may run twice. Run automationsInstall again.' : (last.error || '');
    const row = [me, id, autoAvailable_(id) ? 'yes' : 'no', autoOn_(id) ? 'yes' : 'no', scheduled ? 'yes' : 'no',
      last.at || '', last.at ? (last.ok ? 'yes' : 'no') : '', last.summary || '', note, now, String(AUTO_VERSION)];
    const i = keys.indexOf(me + '|' + id);
    if (i === -1) {
      sh.appendRow(row);
      keys.push(me + '|' + id);
    } else {
      sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
    }
  });
}

/* ---------------- install, status, uninstall ---------------- */

function autoEnsureTrigger_(id) {
  const h = AUTO_WRAPPER_[id];
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === h; })) {
    AUTOMATIONS_[id].schedule(ScriptApp.newTrigger(h).timeBased()).create();
  }
}

/** Run once. Replaces each automation's trigger with its switchable one, keeping what was on. */
function automationsInstall() {
  const p = autoProps_();
  const triggers = ScriptApp.getProjectTriggers();
  const handlers = triggers.map(function (t) { return t.getHandlerFunction(); });
  const ids = Object.keys(AUTOMATIONS_).filter(autoAvailable_);
  if (!p.getProperty('auto-installed')) {
    ids.forEach(function (id) {
      const wasOn = AUTOMATIONS_[id].handlers.some(function (h) { return handlers.indexOf(h) !== -1; });
      autoSetOff_(id, !wasOn);
    });
  }
  const ours = Object.keys(AUTO_WRAPPER_).map(function (id) { return AUTO_WRAPPER_[id]; }).concat(['automationControlTick']);
  const old = [].concat.apply([], Object.keys(AUTOMATIONS_).map(function (id) { return AUTOMATIONS_[id].handlers; }));
  triggers.forEach(function (t) {
    const h = t.getHandlerFunction();
    if (ours.indexOf(h) !== -1 || old.indexOf(h) !== -1) ScriptApp.deleteTrigger(t);
  });
  ids.forEach(function (id) { AUTOMATIONS_[id].schedule(ScriptApp.newTrigger(AUTO_WRAPPER_[id]).timeBased()).create(); });
  ScriptApp.newTrigger('automationControlTick').timeBased().everyMinutes(AUTO_CONTROL_MIN).create();
  p.setProperty('auto-installed', autoNow_());
  autoWriteState_(SpreadsheetApp.openById(TRADE_SHEET_ID), autoMe_());
  automationsStatus();
}

function automationsStatus() {
  const lines = autoAllIds_().map(function (id) {
    if (!autoAvailable_(id)) return id + ': not in this copy';
    const own = AUTO_OWN_[id], o = own && own.last();
    const last = own ? (o.at ? o : null) : autoLast_(id);
    return id + ': ' + (autoOn_(id) ? 'on' : 'off') + (last ? ', last ran ' + last.at + (last.ok ? '' : ' (failed: ' + last.error + ')') : ', not run yet');
  });
  console.log('Ringly automations for ' + autoMe_() + ' (controlled from Business OS):\n' + lines.join('\n'));
}

/**
 * Checks the whole request loop from the editor, without Business OS: adds a dry run of the sender for this account
 * to the requests tab, carries it out straight away and logs the result. Nothing is sent (the sender's dry run only
 * lists what it would send).
 */
function automationsSelfTest() {
  if (!autoAvailable_('sender')) { console.log("This copy has no sender (tick), so there's nothing to dry-run."); return; }
  const me = autoMe_();
  const ss = SpreadsheetApp.openById(TRADE_SHEET_ID);
  const req = autoTab_(ss, AUTO_REQUESTS_TAB, AUTO_REQ_HEAD);
  const id = 'selftest-' + Date.now();
  req.appendRow([id, me, 'sender', 'dry_run', autoNow_(), me + ' (self-test)', 'pending', '', '', '']);
  SpreadsheetApp.flush();
  automationControlTick();
  const n = req.getLastRow();
  const rows = n > 1 ? req.getRange(2, 1, n - 1, AUTO_REQ_HEAD.length).getValues() : [];
  const row = rows.filter(function (r) { return String(r[0]) === id; })[0];
  if (!row) { console.log('Self-test: the request row went missing. Check the "' + AUTO_REQUESTS_TAB + '" tab.'); return; }
  console.log('Self-test ' + (String(row[6]) === 'done' ? 'passed' : 'did not pass (' + row[6] + ')') + ' for ' + me + '.\n\n' + row[9]);
}

/** Puts back the original triggers for the automations that are on, and removes this file's triggers. */
function automationsUninstall() {
  const ours = Object.keys(AUTO_WRAPPER_).map(function (id) { return AUTO_WRAPPER_[id]; }).concat(['automationControlTick']);
  ScriptApp.getProjectTriggers().forEach(function (t) { if (ours.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t); });
  Object.keys(AUTOMATIONS_).filter(autoAvailable_).forEach(function (id) {
    if (autoOn_(id)) AUTOMATIONS_[id].schedule(ScriptApp.newTrigger(AUTOMATIONS_[id].run).timeBased()).create();
  });
  autoProps_().deleteProperty('auto-installed');
  console.log('Business OS control removed. The automations that were on are back on their own triggers.');
}
