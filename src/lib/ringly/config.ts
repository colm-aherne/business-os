/* Ringly outreach: who sends. Ported from ringly-outreach/netlify/lib/config.mts.
 * Keep SENDERS identical to SENDERS in ringly-outreach/src/Code.gs (same order) while the Apps Script copies still
 * run: the lead split between accounts depends on the order. */
export const SENDERS = [
  "sharkeyjoey7@gmail.com",
  "joeysharkey47@gmail.com",
  "sharkeyjoey20@gmail.com",
  "colm.aherne.ringly@gmail.com",
  "ringlyoutreach@gmail.com",
];

/* Gets every report and the morning email. Never sends outreach. */
export const REPORT_EMAIL = "shark.joey52@gmail.com";

/* The account that owns the Master Leads sheet, tried first for team-wide reads. */
export const MAIN_SENDER = SENDERS[3];

/* What a sending account grants: read, draft and send its Gmail, edit the Google Sheets, and find its
 * "Ringly Outreach Data" sheet by name. Business OS itself never calls Gmail's send endpoints. */
export const SENDER_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
];

/* Shown on every signature and used by the script preview (SENDER_PHONE in Code.gs). */
export const SENDER_PHONE = "089 256 4906";
export const SENDER_NAME = "Colm Aherne";

/* Provider key for each sender's row in public.integrations. */
export const providerFor = (email: string) => `ringly:${email}`;
