/**
 * Ringly Google Business poster: puts some of the social autopilot's posts on Ringly's Google Business Profile.
 *
 * A small Apps Script project of its own ("Ringly Google Business poster", in colm.aherne.ringly's Drive), separate from
 * the outreach project, so nothing in outreach or in the Facebook/Instagram posting changes. It only:
 *   - reads the "Queue" tab of the Ringly Social Queue sheet (the autopilot's posts),
 *   - posts a "What's new" update to the Business Profile, with the post's image and a "Learn more" button,
 *   - writes what happened into the queue's "gbp" column (added the first time):
 *       gbp <post name>   posted          -                  not going to Google (over the day's number, or too late)
 *       failed: <why>     Google said no  skipped: <why>     left out on purpose
 * Free: Google doesn't charge for the Business Profile API. Google has to approve the API for the Cloud project first.
 *
 * Which posts: each day the first GBP_PER_DAY (default 2) autopilot posts that went out on Facebook, posted shortly
 * after they go out. Posts that were skipped, failed or missed on Facebook never go to Google.
 *
 * Set up (once Google has approved Business Profile API access for the Cloud project; see the Business OS README):
 *   1. Project Settings: link the project to that Google Cloud project (its number), and show appsscript.json;
 *      paste this folder's appsscript.json over it.
 *   2. Run gbpSetup and approve the permissions. It finds the Business Profile and logs it.
 *   3. Run gbpDryRun: lists what it would post, posts nothing.
 *   4. Run gbpOn. From then on gbpTick runs every 15 minutes. gbpOff stops it; gbpStatus logs where it stands.
 */

const GBP_SHEET_ID = '1S7MwTs3DOqbJFcjjo8rFkhV_DsqxXqHwVIju0C98Lp4';   // Ringly Social Queue
const GBP_TAB = 'Queue';
const GBP_COL = 'gbp';
const GBP_TZ = 'Europe/Dublin';
const GBP_PER_DAY_DEFAULT = 2;
const GBP_LATE_H = 6;            // a post that went out on Facebook more than this long ago isn't sent to Google
const GBP_PER_TICK = 2;
const GBP_SUMMARY_MAX = 1500;
const GBP_LINK = 'https://ringly.ie';
const GBP_ACCOUNTS_API = 'https://mybusinessaccountmanagement.googleapis.com/v1/';
const GBP_INFO_API = 'https://mybusinessbusinessinformation.googleapis.com/v1/';
const GBP_POSTS_API = 'https://mybusiness.googleapis.com/v4/';

function gbpProps_() { return PropertiesService.getScriptProperties(); }
function gbpDay_(d) { return Utilities.formatDate(d, GBP_TZ, 'yyyy-MM-dd'); }
/** Posts a day to Google: the GBP_PER_DAY script property (0 to 10), else 2. */
function gbpPerDay_() {
  const v = gbpProps_().getProperty('GBP_PER_DAY');
  const n = Math.floor(Number(v));
  return v !== null && v !== '' && n >= 0 && n <= 10 ? n : GBP_PER_DAY_DEFAULT;
}

/** A Business Profile API call with this script's own login. */
function gbpApi_(url, method, body) {
  const res = UrlFetchApp.fetch(url, {
    method: method || 'get', muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    payload: body ? JSON.stringify(body) : undefined,
  });
  const code = res.getResponseCode();
  let data = {};
  try { data = JSON.parse(res.getContentText() || '{}'); } catch (e) { /* not JSON */ }
  if (code >= 300) {
    const msg = (data.error && data.error.message) || ('Google answered ' + code);
    if (code === 403 && /has not been used|is disabled|quota|PERMISSION_DENIED/i.test(msg + JSON.stringify(data.error || {}))) {
      throw new Error('Google refused (' + msg + '). Has Business Profile API access been approved for this Cloud project, ' +
        'and are the My Business APIs enabled? See gbpSetup in this file.');
    }
    throw new Error(msg);
  }
  return data;
}

/* ---------------- the queue ---------------- */

function gbpQueue_() {
  const sh = SpreadsheetApp.openById(GBP_SHEET_ID).getSheetByName(GBP_TAB);
  if (!sh) throw new Error('The Ringly Social Queue sheet has no "' + GBP_TAB + '" tab.');
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  if (head.indexOf(GBP_COL) === -1) {
    sh.getRange(1, head.length + 1).setValue(GBP_COL);
    head.push(GBP_COL);
  }
  const col = {};
  head.forEach(function (h, i) { if (h && !(h in col)) col[h] = i; });
  ['id', 'publish_at', 'status', 'fb_post_id'].forEach(function (k) {
    if (!(k in col)) throw new Error('The Queue tab has no "' + k + '" column.');
  });
  return { sh: sh, col: col };
}

function gbpTime_(v) { const d = v instanceof Date ? v : new Date(v); return d.getTime(); }

/** The Facebook caption as a Google post: no hashtag lines, at most 1500 characters. */
function gbpSummary_(r, c) {
  const text = String(r[c.facebook] || r[c.instagram] || r[c.headline] || '').split('\n')
    .filter(function (l) { return !/^\s*(#\S+\s*)+$/.test(l); }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return text.length > GBP_SUMMARY_MAX ? text.slice(0, GBP_SUMMARY_MAX - 1).replace(/\s+\S*$/, '') + '…' : text;
}

/**
 * What to do with each row now: { i, row, action: 'post' | 'none' | 'skip', note }.
 * Only autopilot rows that went out on Facebook, since gbpOn, without a gbp value yet.
 */
function gbpPlan_(rows, c, now, since) {
  const perDay = gbpPerDay_(), used = {}, out = [];
  // What each day already used (posted or tried).
  for (let i = 1; i < rows.length; i++) {
    const v = String(rows[i][c[GBP_COL]] || '');
    if (/^(gbp |failed)/.test(v)) { const d = gbpDay_(new Date(gbpTime_(rows[i][c.publish_at]))); used[d] = (used[d] || 0) + 1; }
  }
  const due = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (String(r[c[GBP_COL]] || '') !== '') continue;
    if (c.source !== undefined && String(r[c.source]) !== 'auto') continue;
    const at = gbpTime_(r[c.publish_at]);
    if (!isFinite(at) || at > now || at < since) continue;
    const status = String(r[c.status] || '');
    if (status !== 'done' || !String(r[c.fb_post_id] || '')) {
      if (['skipped', 'failed', 'missed'].indexOf(status) !== -1) out.push({ i: i, row: r, action: 'none', note: 'not posted on Facebook' });
      continue; // still waiting to go out on Facebook
    }
    due.push({ i: i, row: r, at: at });
  }
  due.sort(function (a, b) { return a.at - b.at; });
  due.forEach(function (x) {
    const d = gbpDay_(new Date(x.at));
    if ((used[d] || 0) >= perDay) out.push({ i: x.i, row: x.row, action: 'none', note: 'over the day\'s number' });
    else if (now - x.at > GBP_LATE_H * 36e5) out.push({ i: x.i, row: x.row, action: 'skip', note: 'skipped: more than ' + GBP_LATE_H + ' hours late' });
    else { used[d] = (used[d] || 0) + 1; out.push({ i: x.i, row: x.row, action: 'post' }); }
  });
  return out;
}

function gbpLocalPost_(r, c) {
  const body = { languageCode: 'en-GB', topicType: 'STANDARD', summary: gbpSummary_(r, c), callToAction: { actionType: 'LEARN_MORE', url: GBP_LINK } };
  const img = String(r[c.image_file_id] || '').trim();
  if (img) body.media = [{ mediaFormat: 'PHOTO', sourceUrl: 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(img) }];
  return body;
}

/* ---------------- running ---------------- */

/** Every 15 minutes while on. */
function gbpTick() {
  const p = gbpProps_();
  if (p.getProperty('GBP_ON') !== '1') return;
  const loc = p.getProperty('GBP_LOCATION');
  if (!loc) throw new Error('Run gbpSetup first.');
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const q = gbpQueue_(), c = q.col, rows = q.sh.getDataRange().getValues();
    const plan = gbpPlan_(rows, c, Date.now(), Number(p.getProperty('GBP_ON_AT') || Date.now()));
    let sent = 0;
    plan.forEach(function (x) {
      const cell = q.sh.getRange(x.i + 1, c[GBP_COL] + 1);
      if (x.action === 'none') { cell.setValue('-'); return; }
      if (x.action === 'skip') { cell.setValue(x.note); return; }
      if (sent >= GBP_PER_TICK) return; // the rest go next time
      try {
        const res = gbpApi_(GBP_POSTS_API + loc + '/localPosts', 'post', gbpLocalPost_(x.row, c));
        cell.setValue('gbp ' + (res.name || 'posted'));
        sent++;
      } catch (e) {
        cell.setValue('failed: ' + String(e.message).slice(0, 200));
      }
    });
    p.setProperty('GBP_LAST', JSON.stringify({ at: new Date().toISOString(), sent: sent }));
  } finally {
    lock.releaseLock();
  }
}

/** Lists what gbpTick would do now, without posting or writing anything. */
function gbpDryRun() {
  const p = gbpProps_();
  const q = gbpQueue_(), c = q.col, rows = q.sh.getDataRange().getValues();
  const since = Number(p.getProperty('GBP_ON_AT') || 0) || Date.now() - 24 * 36e5;
  const plan = gbpPlan_(rows, c, Date.now(), since);
  const lines = plan.map(function (x) {
    const head = String(x.row[c.headline] || x.row[c.id]);
    if (x.action !== 'post') return '- ' + head + ': ' + x.note;
    const b = gbpLocalPost_(x.row, c);
    return '+ ' + head + ' (' + b.summary.length + ' characters' + (b.media ? ', with its image' : '') + ')';
  });
  console.log('Google Business dry run (nothing posted): ' + gbpPerDay_() + ' a day.\n' + (lines.join('\n') || 'Nothing to post right now.'));
}

/* ---------------- setup and switch ---------------- */

/** Finds the Business Profile this account manages and remembers it. Run once (again to change it). */
function gbpSetup() {
  const accounts = (gbpApi_(GBP_ACCOUNTS_API + 'accounts').accounts || []);
  if (!accounts.length) throw new Error('This Google account doesn\'t manage any Business Profile.');
  const found = [];
  accounts.forEach(function (a) {
    const locs = gbpApi_(GBP_INFO_API + a.name + '/locations?readMask=name,title,websiteUri&pageSize=100').locations || [];
    locs.forEach(function (l) { found.push({ account: a.name, location: l.name, title: l.title || '', website: l.websiteUri || '' }); });
  });
  if (!found.length) throw new Error('No Business Profile locations found for this account.');
  const pick = found.filter(function (f) { return /ringly/i.test(f.title + ' ' + f.website); })[0] || found[0];
  // The posts API (v4) addresses a location under its account.
  gbpProps_().setProperty('GBP_LOCATION', pick.account + '/' + pick.location);
  gbpProps_().setProperty('GBP_TITLE', pick.title);
  console.log('Business Profile: ' + pick.title + (pick.website ? ' (' + pick.website + ')' : '') + '\n' +
    (found.length > 1 ? 'Also found: ' + found.filter(function (f) { return f !== pick; }).map(function (f) { return f.title; }).join(', ') + '\n' : '') +
    'Next: gbpDryRun, then gbpOn.');
}

/** Switches posting on from now (earlier posts aren't sent) and installs the 15-minute check. */
function gbpOn() {
  if (!gbpProps_().getProperty('GBP_LOCATION')) throw new Error('Run gbpSetup first.');
  gbpTrigger_(true);
  gbpProps_().setProperty('GBP_ON', '1');
  gbpProps_().setProperty('GBP_ON_AT', String(Date.now()));
  gbpStatus();
}
function gbpOff() { gbpTrigger_(false); gbpProps_().setProperty('GBP_ON', '0'); gbpStatus(); }
function gbpTrigger_(on) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'gbpTick') ScriptApp.deleteTrigger(t); });
  if (on) ScriptApp.newTrigger('gbpTick').timeBased().everyMinutes(15).create();
}

function gbpStatus() {
  const p = gbpProps_();
  const s = { on: p.getProperty('GBP_ON') === '1', profile: p.getProperty('GBP_TITLE') || '(run gbpSetup)', perDay: gbpPerDay_(),
    scheduled: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'gbpTick'; }),
    last: JSON.parse(p.getProperty('GBP_LAST') || 'null') };
  console.log(JSON.stringify(s));
  return s;
}
