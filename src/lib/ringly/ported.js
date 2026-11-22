/* Ringly: the Apps Script code's own logic, copied unchanged from ringly-outreach/netlify/lib/ported.mts (itself from src/App.gs, Code.gs, Settings.gs, AutoReply.gs), so the
 * Netlify dashboard sorts replies, checks drafts and reads settings exactly as the running copies do until the switch-over.
 * Plain JavaScript on purpose. test/netlify-test.mjs checks it still matches src/. Don't edit one without the other. */
import { SENDERS } from "./config";

/* ---- limits and defaults (Code.gs, AutoReply.gs) ---- */
export const DAILY_CAP = 60;          // the most emails of any kind one account ever sends in a day
export const CAP_START = 10;          // a new address's first day (WARMUP_FROM)
export const CAP_STEP = 5;            // added to the limit after each healthy day, up to DAILY_CAP
export const MED_SPA_ONLY = false;    // off since 7 Nov 2026 (was on from 29 Oct): the trade list and signal finder draft again, alongside the
                               // med spa drafts from the Claude scheduled task at 07:32. true = med spa drafts only
export const CAP_MIN = 5;             // the limit is never cut below this
export const FOLLOWUP_CAP = 0;        // follow-ups are off: all DAILY_CAP emails are new outreach (set e.g. 10 to turn them back on)
export const FOLLOWUP_AFTER = 3;      // days to wait before the follow-up
export const FOLLOWUP_WITHIN = 14;    // only follow up emails sent in the last N days
export const BOUNCE_LIMIT = 0.05;     // more than 5% of the last 7 days' emails bounced (and at least 3): halve the limit
export const BOUNCE_HOLD = 0.03;      // more than 3% (and at least 2): stop growing
export const NO_HOLD = 0.15;          // more than 15% of the last 7 days' emails got a "no" or unsubscribe (20+ sent): stop growing
export const START_MIN = 9 * 60 + 30; // 09:30
export const END_MIN = 16 * 60 + 30;  // 16:30
export const TICK_MIN = 10;           // trigger interval in minutes
export const FIXED_CAP = { 'colm.aherne.ringly@gmail.com': 40, 'ringlyoutreach@gmail.com': 25 }; // Colm's two keep their earlier fixed amounts; Joey's three warm up automatically
export const MARKER = /reply "no thanks"|won['’]t email again/i;  // old and new opt-out lines
export const PLACEHOLDER = /\{\{|\[(your|name|phone|business|clinic|first|company)[^\]]*\]/i;
export const BLOCKED = /(\.gov(\.|$)|@yourclinic\.|@(.+\.)?(example|test|domain)\.)/i;
export const DIGEST_MIN = 8 * 60 + 30;   // 08:30: the first tick after this sends it
export const TRADE_SHEET_ID = '1B3aEsPFacPfyiZ650_SPXcUqefUHzZxz-nuSfEBumNk';
export const TRADE_PER_DAY = 40;      // matches DAILY_CAP, so every day's 40 emails are new outreach
export const AUTO_REPLY_DELAY = 43;      // seconds after their reply arrives (a default: the Settings tab can change this and the next one)
export const AUTO_REPLY_CAP = 30;        // most auto-replies in one day
export const MANUAL_STATUSES = ['Interested', 'Call booked', 'Won', 'Not interested'];

/* ---- reading email (App.gs, Code.gs) ---- */
export function addr_(s) { const m = String(s || '').match(/<([^>]+)>/); return (m ? m[1] : String(s || '')).trim().toLowerCase(); }
export function displayName_(s) { const m = String(s || '').match(/^\s*"?([^"<]+?)"?\s*</); return m ? m[1].trim() : addr_(s); }
export function stripQuoted_(t) {
  t = String(t || '').replace(/\r/g, '');
  t = t.split(/\nOn [^\n]{4,160}wrote:\s*\n/)[0];
  t = t.split(/\n-{2,}\s*Original Message\s*-{2,}/i)[0];
  t = t.split(/\n\s*_{8,}\s*(\n|$)/)[0];                                           // Outlook separator line
  t = t.split(/\n\s*From:[^\n]*\n(?:[^\n]*\n){0,2}?\s*(?:Sent|Date):/i)[0];        // Outlook "From: … Sent: …" block
  return t.split('\n').filter(function (x) { return !/^\s*>/.test(x); }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Cuts quoted mail and phone sign-offs out of a one-line reply snippet. */
export function cleanSnippet_(s) {
  return String(s || '').split(/\s(?:_{6,}|-{2,} ?Original Message|From: [^:]{1,120}? Sent: |Sent from (?:my |Outlook|Yahoo|Mail for))/i)[0].trim();
}
export function splitAddresses_(s) {
  return String(s || '').split(',').map(function (x) {
    const m = x.match(/<([^>]+)>/);
    return (m ? m[1] : x).trim().toLowerCase();
  }).filter(function (x) { return x.indexOf('@') > 0; });
}

/* ---- reply sorting (App.gs) ---- */
export const STATUS_FOR_REPLY = { bounce: 'Bounced', auto: 'Sent', no: 'Not interested', yes: 'Interested', maybe: 'Replied' };
export const AUTO_SUBJECT = /\b(auto(matic)?[\s-]*(reply|response)|autoreply|out of (the )?office|abwesenheit|r[ée]ponse automatique)\b/i;
export const AUTO_TEXT = /\b(out of (the )?office|automatic reply|auto-?reply|i am (currently )?(away|out of|on (annual )?leave|on holiday|on vacation|on maternity)|i'm (currently )?(away|out of|on (annual )?leave|on holiday|on vacation|on maternity)|(on|taking) annual leave|limited access to (my )?e-?mail|this is an automated|this mailbox is not monitored|do not reply to this (e-?mail|message)|we have received your (e-?mail|message|enquiry|inquiry)|will (respond|reply|get back to you) (on my return|when i return|upon my return))/i;
export const NO_TEXT = /(\bno\b[\s,.!-]*(thanks?|thank you|thx|ty)\b|\bno,? but thank|\b(thanks|thank you),? (but )?no\b|\bnot (interested|for us|for me|needed|required|looking|proceed|at (this|the) (moment|time|minute|stage|present)|right now|now\b)|\bnot be (proceeding|taking|going ahead)|\bwon'?t be (proceeding|taking|going ahead)|\bno interest\b|\bno longer\b|\bunsubscribe\b|\bremove (me|us|my|our|this)\b|\btake (me|us) off\b|\bleave (me|us) alone\b|\bstop (e-?mailing|contacting|sending|messaging)\b|\b(don'?t|do not) (e-?mail|contact|send|message)\b|\bwe'?re (all )?(set|good|fine|covered|sorted|ok|okay)\b|\bwe are (all )?(set|good|fine|covered|sorted|ok|okay)\b|\balready (have|use|got|using)\b|\bno need\b|\b(we|i) (don'?t|do not) need\b|\bpass on this\b|^\s*(no|nope|nah|stop)\b(?![\s,]*(problem|worries|bother|rush|doubt)))/i;
export const YES_TEXT = /\b(yes|yeah|yep|sure|interested|sounds (good|great|interesting|ok)|go ahead|go for it|send (it|one|me|over|through|that|on)|please send|happy to (try|test|have|see|look|chat|talk|give)|(would|i'?d) (love|like) (to|that|one|a)|keen|let'?s (do|try|chat|talk|go)|book (a|the|in a) call|give me a (call|ring|bell)|call me|ring me|tell me more|more (info|information|details)|how much|what (does|would) it cost|pricing)\b/i;
export const NOT_YES = /\b(not (really |very |at all )?(interested|keen|sure)|no interest|make sure|(don'?t|do not) send( me| us)?|no need to send)\b/gi;

/** Sorts a reply into 'auto', 'no', 'yes' or 'maybe' from what it says. Mixed or unclear replies are 'maybe'. */
export function classifyReply_(text, subject, autoHeader) {
  if (autoHeader || AUTO_SUBJECT.test(String(subject || ''))) return 'auto';
  const t = String(text || '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const head = t.slice(0, 220);
  const no = NO_TEXT.test(head);
  const yes = YES_TEXT.test(head.replace(NOT_YES, ' '));
  if (!no && !yes && AUTO_TEXT.test(t.slice(0, 400))) return 'auto';
  if (no && !yes) return 'no';
  if (yes && !no) return 'yes';
  return 'maybe';
}
export const SUBJ_PATTERNS = [
  [/^Missed enquiries at (.+?)\??$/i, '1 · Missed enquiries'],
  [/^After-hours enquiries at (.+)$/i, '2 · After hours'],
  [/^Calls you can.t get to at (.+)$/i, '3 · Missed calls'],
  [/^Quick idea for (.+)$/i, '4 · Quick idea'],
  [/^A free assistant for (.+) to test$/i, '5 · Free test'],
  [/^Helping (.+) answer enquiries 24\/7$/i, 'Earlier emails'],
  [/^enquiries at (.+)$/i, '1 · Enquiries v2'],
  [/^quick question about (.+)$/i, '2 · Question v2'],
  [/^calls at (.+)$/i, '3 · Calls v2'],
  [/^idea for (.+)$/i, '4 · Idea v2'],
  [/^free trial for (.+?)\??$/i, '5 · Free trial v2']
];
export function fromSubject_(subject, email) {
  for (let i = 0; i < SUBJ_PATTERNS.length; i++) {
    const m = String(subject || '').match(SUBJ_PATTERNS[i][0]);
    if (m) return { business: m[1].trim(), script: SUBJ_PATTERNS[i][1] };
  }
  const dom = String(email || '').split('@')[1] || '';
  return { business: dom.replace(/\.(ie|com|net|org|co\.uk)$/i, ''), script: 'Earlier emails' };
}
export function guessNiche_(text) {
  const t = String(text || '').toLowerCase();
  if (/dental|dentist|orthodont|smile/.test(t)) return 'Dental';
  if (/hearing|audiolog/.test(t)) return 'Audiology';
  if (/physio|osteo|chiro|spine|sports injury|pilates/.test(t)) return 'Physio';
  if (/\bvet|veterinar/.test(t)) return 'Vet';
  if (/optic|optom|eye/.test(t)) return 'Optician';
  if (/aesthetic|skin|laser|beauty|cosmetic/.test(t)) return 'Aesthetics';
  if (/estate|property|auction|lettings/.test(t)) return 'Estate agent';
  if (/solicitor|law/.test(t)) return 'Solicitor';
  if (/plumb|roof|electric|joinery|builder|carpent/.test(t)) return 'Trades';
  return 'Other';
}

/* ---- script wording per niche (Code.gs) ---- */
export const CLINIC_ = ['booking request', 'after hours', 'book with another clinic'];
export const TRADE_ = function (one) { return ['job details', "while you're on a job", 'ring the next ' + one + ' on Google']; };
export const NICHE = {
  'Dental': ['dental clinic', 'dental clinics', 'New patients who call while the front desk is busy usually book with the next clinic that answers.', 'Are you taking new patients?'].concat(CLINIC_),
  'Audiology': ['hearing clinic', 'hearing clinics', 'People looking into a hearing test often have one question about price or the PRSI grant, and move on if nobody answers.', 'How much are hearing aids?'].concat(CLINIC_),
  'Physio': ['physio clinic', 'physio clinics', 'People in pain want an appointment today, and they book with whoever answers first.', 'Can I get an appointment this week?'].concat(CLINIC_),
  'Aesthetics': ['clinic', 'aesthetic clinics', 'Most treatment enquiries arrive in the evening, when nobody is there to reply.', 'How much is a consultation?', 'booking request', 'in the evening', 'book somewhere else'],
  'Optician': ['opticians', 'opticians', 'Questions about eye tests and frames often come in outside opening hours.', 'Do I need to book an eye test?', 'booking request', 'after hours', 'book somewhere else'],
  'Vet': ['vet clinic', 'vet clinics', 'Worried pet owners want an answer straight away, even when the phones are busy.', 'Can you see my dog today?', 'booking request', 'after hours', 'ring another vet'],
  'Gym': ['gym', 'gyms and PT studios', 'Most people ask about prices and trial offers in the evening, when nobody is at the desk.', 'Do you have a free trial?', 'enquiry', 'in the evening', 'join somewhere else'],
  'Yoga & Pilates': ['studio', 'yoga and Pilates studios', 'People ask which class suits them and when, usually late in the evening.', 'Which class is best for a beginner?', 'booking request', 'in the evening', 'book somewhere else'],
  'Solicitor': ['practice', 'solicitors', 'New clients often get in touch outside office hours and go with the first firm that replies.', 'How much do you charge for a will?', 'enquiry', 'after hours', 'contact another firm'],
  'Estate agent': ['estate agent', 'estate agents', 'Buyers and sellers often get in touch in the evening and go with the first agent who replies.', 'Can I book a viewing this weekend?', 'viewing request', 'after hours', 'go with another agent'],
  'Podiatry': ['podiatry clinic', 'podiatry and chiropody clinics', 'People with sore feet want an appointment soon, and they book with whoever answers first.', 'Can I get an appointment this week?'].concat(CLINIC_),
  'Hair salon': ['salon', 'hair salons', "Most people look to book a cut or colour in the evening, or while you're busy with a client.", 'Have you anything free on Saturday?', 'booking request', "while you're with a client", 'book somewhere else'],
  'Barber': ['barbershop', 'barbers', 'People want a cut today, and they go to whoever answers first.', 'Can I get in this afternoon?', 'booking request', "while you're cutting", 'go to another barber'],
  'Garage': ['garage', 'garages', "People book a service with whoever answers first, and the phone usually rings while you're under a car.", 'Can you fit in a service this week?', 'booking request', "while you're working on a car", 'ring another garage'],
  'Accountant': ['practice', 'accountants', 'New clients often get in touch in the evening and go with the first firm that replies.', 'Can you do my tax return this year?', 'enquiry', 'after hours', 'contact another firm'],
  'Driving school': ['driving school', 'driving schools', "Learners ask about lessons and test prep in the evening, or while you're out teaching.", 'Have you lessons before my test next month?', 'booking request', "while you're out on a lesson", 'book with another instructor'],
  'Pet grooming': ['groomer', 'dog groomers', 'Owners want a slot soon, and they book with whoever replies first.', 'Have you any space next week?', 'booking request', "while you're with a dog", 'book somewhere else'],
  'Electrician': ['electrician', 'electricians', 'Most callers want someone out this week, and they book with whoever answers first.', 'Can you come out today?'].concat(TRADE_('electrician')),
  'Plumber': ['plumber', 'plumbers', "A burst pipe or no hot water can't wait, so people call the first plumber who picks up.", 'Can you come out today?'].concat(TRADE_('plumber')),
  'Roofer': ['roofer', 'roofers', 'People with a leak want a quote quickly, and they ring the first roofer who answers.', 'Can you look at a leak this week?'].concat(TRADE_('roofer')),
  'Painter': ['painter', 'painters and decorators', 'People asking for a quote often send a message and move on if nobody replies that day.', 'Can you quote for painting a house?'].concat(TRADE_('painter')),
  'Carpenter': ['carpenter', 'carpenters and joiners', 'People asking for a quote often want an answer the same day.', 'Can you quote for fitted wardrobes?'].concat(TRADE_('carpenter')),
  'Builder': ['builder', 'builders', 'People planning an extension or renovation contact a few builders and go with whoever gets back first.', 'Do you do extensions?'].concat(TRADE_('builder')),
  'Drainage': ['drainage company', 'drainage companies', 'A blocked drain is urgent, so people book whoever answers the phone first.', 'Can you clear a blocked drain today?'].concat(TRADE_('drainage company')),
  'Locksmith': ['locksmith', 'locksmiths', 'Someone who is locked out calls the first locksmith who picks up.', 'Can you get here in the next hour?'].concat(TRADE_('locksmith')),
  'Appliance repair': ['appliance repair business', 'appliance repair businesses', 'When a washing machine or oven breaks, people book whoever can come soonest.', 'Can you fix a washing machine this week?'].concat(TRADE_('repair company')),
  'Pest control': ['pest control company', 'pest control companies', 'A pest problem is urgent, so people call whoever answers first.', 'How quickly can you come out?'].concat(TRADE_('pest control company')),
  'Gutter cleaning': ['gutter cleaner', 'gutter cleaners', 'Quote requests usually go to the first person who replies.', 'Do you clean gutters on a two storey house?'].concat(TRADE_('gutter cleaner')),
  'Trades': ['business', 'tradespeople', 'People looking for a quote usually go with whoever gets back to them first.', 'Can you give me a quote?'].concat(TRADE_('tradesperson')),
  'Other': ['business', 'local businesses', 'Enquiries that come in outside opening hours often go unanswered.', 'Are you open on Saturdays?', 'enquiry', 'after hours', 'go elsewhere']
};

/* ---- settings (Settings.gs) ---- */
export const SETTINGS_TAB = 'Ringly Settings';

export const SETTINGS_MAX_PER_DAY = 100;   // the most any one account can be set to send in a day
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* [key, kind, min, max, what it does]. kind: num, pct, time (minutes after midnight), days (1 = Monday), bool. */
export const SETTING_FIELDS = [
  ['days', 'days', 0, 0, 'Days the sender runs'],
  ['start', 'time', 0, 1439, 'Sending starts (Irish time)'],
  ['end', 'time', 1, 1440, 'Sending stops (Irish time)'],
  ['gapMin', 'num', 5, 180, 'Shortest gap between two emails, in seconds'],
  ['gapMax', 'num', 5, 180, 'Longest gap between two emails, in seconds'],
  ['followUpAfter', 'num', 1, 30, 'Days to wait before the one follow-up'],
  ['followUpWithin', 'num', 2, 60, 'Only follow up emails sent in the last this many days'],
  ['capStart', 'num', 1, SETTINGS_MAX_PER_DAY, 'Automatic limit: emails on a new address\'s first day'],
  ['capStep', 'num', 0, 20, 'Automatic limit: added after each healthy day'],
  ['capMin', 'num', 0, SETTINGS_MAX_PER_DAY, 'Automatic limit: never cut below this'],
  ['capMax', 'num', 1, SETTINGS_MAX_PER_DAY, 'Automatic limit: never above this'],
  ['bounceCut', 'pct', 1, 50, 'Over this % of the last 7 days bounced: the automatic limit is halved (a fixed amount is never changed)'],
  ['bounceHold', 'pct', 0.5, 50, 'Over this % bounced: the automatic limit stops growing'],
  ['noHold', 'pct', 1, 100, 'Over this % said no or unsubscribe: the automatic limit stops growing'],
  ['tradePerDay', 'num', 0, SETTINGS_MAX_PER_DAY, 'Drafts made each morning from Master Leads (never more than that day\'s limit)'],
  ['finderOn', 'bool', 0, 0, 'Lead finder on (runs in the main account, adds new leads to Master Leads)'],
  ['finderPerDay', 'num', 0, 400, 'Lead finder: new leads with an email added a day, all accounts together'],
  ['finderIreland', 'bool', 0, 0, 'Lead finder: look in Ireland'],
  ['finderUK', 'bool', 0, 0, 'Lead finder: look in the UK'],
  ['autoReplyOn', 'bool', 0, 0, 'Auto-reply bot on'],
  ['autoReplyDelay', 'num', 0, 120, 'Auto-reply: seconds after their reply arrives'],
  ['autoReplyPerDay', 'num', 0, 100, 'Auto-reply: most answers a day, per account'],
  ['digestOn', 'bool', 0, 0, 'Morning email on'],
  ['digestAt', 'time', 0, 1439, 'Morning email: sent at the first run after this time']
];
/* Per account. mode: auto (sets its own limit from how its emails do), fixed (perDay every day) or off (sends nothing). */
export const ACCOUNT_FIELDS = [
  ['mode', 'mode', 0, 0, 'auto, fixed or off'],
  ['perDay', 'num', 0, SETTINGS_MAX_PER_DAY, 'Emails a day when the mode is fixed'],
  ['followUps', 'num', 0, 40, 'How many of the day\'s emails can be follow-ups (0 = off)']
];

export function settingsDefaults_() {
  const accounts = {};
  SENDERS.forEach(function (s) {
    accounts[s] = { mode: FIXED_CAP[s] ? 'fixed' : 'auto', perDay: FIXED_CAP[s] || DAILY_CAP, followUps: FOLLOWUP_CAP };
  });
  return {
    accounts: accounts,
    days: [1, 2, 3, 4, 5, 6, 7], start: START_MIN, end: END_MIN, gapMin: 20, gapMax: 90,
    followUpAfter: FOLLOWUP_AFTER, followUpWithin: FOLLOWUP_WITHIN,
    capStart: CAP_START, capStep: CAP_STEP, capMin: CAP_MIN, capMax: DAILY_CAP,
    bounceCut: BOUNCE_LIMIT * 100, bounceHold: BOUNCE_HOLD * 100, noHold: NO_HOLD * 100,
    tradePerDay: typeof TRADE_PER_DAY === 'number' ? TRADE_PER_DAY : DAILY_CAP,
    finderOn: true, finderPerDay: 200, finderIreland: true, finderUK: true,
    autoReplyOn: true,
    autoReplyDelay: typeof AUTO_REPLY_DELAY === 'number' ? AUTO_REPLY_DELAY : 43,
    autoReplyPerDay: typeof AUTO_REPLY_CAP === 'number' ? AUTO_REPLY_CAP : 30,
    digestOn: true, digestAt: typeof DIGEST_MIN === 'number' ? DIGEST_MIN : 8 * 60 + 30
  };
}

/** Puts the sheet's text values into s, skipping anything that doesn't parse. */
export function applyRows_(s, rows) {
  SETTING_FIELDS.forEach(function (f) {
    if (rows[f[0]] !== undefined && rows[f[0]] !== '') { const v = parseSetting_(f, rows[f[0]]); if (v !== null) s[f[0]] = v; }
  });
  Object.keys(s.accounts).forEach(function (email) {
    ACCOUNT_FIELDS.forEach(function (f) {
      const raw = rows['account ' + email + ' ' + f[0]];
      if (raw !== undefined && raw !== '') { const v = parseSetting_(f, raw); if (v !== null) s.accounts[email][f[0]] = v; }
    });
  });
  if (s.end <= s.start) s.end = Math.min(1440, s.start + 60);
  if (s.gapMax < s.gapMin) s.gapMax = s.gapMin;
  if (s.capMax < s.capMin) s.capMax = s.capMin;
}

export function parseSetting_(f, raw) {
  const kind = f[1], txt = String(raw).trim();
  if (kind === 'bool') return /^(on|yes|true|1)$/i.test(txt) ? true : /^(off|no|false|0)$/i.test(txt) ? false : null;
  if (kind === 'mode') { const m = txt.toLowerCase(); return ['auto', 'fixed', 'off'].indexOf(m) !== -1 ? m : null; }
  if (kind === 'days') {
    const d = txt.split(/[\s,]+/).map(function (x) { return WEEKDAYS.indexOf(x.slice(0, 1).toUpperCase() + x.slice(1, 3).toLowerCase()) + 1; })
      .filter(function (n) { return n > 0; });
    return dedupeDays_(d);
  }
  if (kind === 'time') {
    const m = txt.match(/^(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return clamp_(Number(m[1]) * 60 + Number(m[2]), f[2], f[3]);
  }
  const n = Number(txt.replace('%', ''));
  return isFinite(n) && txt !== '' ? clamp_(n, f[2], f[3]) : null;
}

export function showSetting_(f, v) {
  if (f[1] === 'bool') return v ? 'on' : 'off';
  if (f[1] === 'days') return v.map(function (d) { return WEEKDAYS[d - 1]; }).join(' ');
  if (f[1] === 'time') return hhmm_(v);
  return String(v);
}

export function clamp_(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
export function dedupeDays_(d) { return d.filter(function (x, i) { return d.indexOf(x) === i; }).sort(); }
export function hhmm_(mins) { return ('0' + Math.floor(mins / 60)).slice(-2) + ':' + ('0' + (mins % 60)).slice(-2); }

/** "every day", "Mon to Fri" or "Mon, Wed, Fri". */
export function daysText_(days) {
  if (days.length === 7) return 'every day';
  if (!days.length) return 'no days';
  const run = days.every(function (d, i) { return !i || d === days[i - 1] + 1; });
  return run && days.length > 2 ? WEEKDAYS[days[0] - 1] + ' to ' + WEEKDAYS[days[days.length - 1] - 1]
    : days.map(function (d) { return WEEKDAYS[d - 1]; }).join(', ');
}

/** Turns values from the page into clean settings: every number clamped, unknown keys dropped. */
export function cleanSettings_(input, cur) {
  const s = settingsDefaults_();
  const take = function (f, from, into) {
    let v = from == null ? undefined : from[f[0]];
    if (v === undefined || v === null || v === '') return;
    if (f[1] === 'bool') { into[f[0]] = v === true || /^(on|yes|true|1)$/i.test(String(v)); return; }
    if (f[1] === 'days') { into[f[0]] = Array.isArray(v) ? dedupeDays_(v.map(Number).filter(function (d) { return d >= 1 && d <= 7; })) : into[f[0]]; return; }
    if (f[1] === 'mode') { if (['auto', 'fixed', 'off'].indexOf(v) !== -1) into[f[0]] = v; return; }
    const n = Number(v);
    if (isFinite(n)) into[f[0]] = clamp_(f[1] === 'pct' ? Math.round(n * 10) / 10 : Math.round(n), f[2], f[3]);
  };
  SETTING_FIELDS.forEach(function (f) { s[f[0]] = cur[f[0]]; take(f, input, s); });
  Object.keys(s.accounts).forEach(function (email) {
    s.accounts[email] = Object.assign({}, cur.accounts[email]);
    ACCOUNT_FIELDS.forEach(function (f) { take(f, input && input.accounts && input.accounts[email], s.accounts[email]); });
    if (s.accounts[email].followUps > s.accounts[email].perDay && s.accounts[email].mode === 'fixed') s.accounts[email].followUps = s.accounts[email].perDay;
  });
  if (s.end <= s.start) throw new Error('Sending has to stop after it starts.');
  if (s.end - s.start < 30) throw new Error('Leave at least 30 minutes between the start and end of sending.');
  if (s.gapMax < s.gapMin) throw new Error('The longest gap between emails can\'t be shorter than the shortest one.');
  if (s.capMax < s.capMin) throw new Error('The automatic limit\'s highest value can\'t be below its lowest.');
  if (s.bounceHold > s.bounceCut) throw new Error('The "stop growing" bounce rate should be at or below the "halve" bounce rate.');
  return s;
}

/** The sheet rows for a full set of settings. */
export function settingsRows_(s) {
  const rows = SETTING_FIELDS.map(function (f) { return [f[0], showSetting_(f, s[f[0]]), f[4]]; });
  Object.keys(s.accounts).forEach(function (email) {
    ACCOUNT_FIELDS.forEach(function (f) { rows.push(['account ' + email + ' ' + f[0], showSetting_(f, s.accounts[email][f[0]]), f[4]]); });
  });
  return rows;
}
