/* Ringly's ready-made outreach automations (the Apps Script copies in each sending account), as Business OS shows
 * them. Keep the ids in step with AUTOMATIONS_ in apps-script/Automations.gs. No secrets; safe for the browser. */

export type AutomationId = "sender" | "autoReply" | "signalFinder" | "tradeList" | "leadFinder" | "socialAutopilot";
export type AutomationAction = "enable" | "disable" | "dry_run" | "run_now";

export type AutomationInfo = {
  id: AutomationId;
  label: string;
  schedule: string;
  does: string;
  dryRun: string;
  /** What running it puts out in public: real email, or posts on Ringly's social accounts (turning it on and "Run now"
   * ask first). null when it only drafts or reads. */
  sends: "email" | "posts" | null;
  runNow: string;
};

export const AUTOMATIONS: AutomationInfo[] = [
  {
    id: "sender",
    label: "Sender and follow-ups",
    schedule: "Every 10 minutes, inside the sending window",
    does: "Sends waiting outreach drafts and one follow-up to people who haven't replied after 3 days, up to each account's daily limit, spread through the day. The morning email and All inboxes run with it and carry on even when it's off.",
    dryRun: "Lists the next emails and follow-ups it would send. Nothing is sent.",
    sends: "email",
    runNow: "Runs one check now. It still keeps to the sending window, the daily limit and the gaps between emails, and the emails it sends are real.",
  },
  {
    id: "autoReply",
    label: "Auto-reply bot",
    schedule: "Every minute",
    does: "Answers replies to outreach emails 43 seconds after they arrive, depending on what they wrote. Never answers “no thanks”, out-of-office replies or bounces, and sends at most 30 a day.",
    dryRun: "Shows what it would send to the last day's replies. Nothing is sent.",
    sends: "email",
    runNow: "Checks for new replies now and answers any that are due. The answers it sends are real.",
  },
  {
    id: "signalFinder",
    label: "Signal finder",
    schedule: "Daily, about 06:00",
    does: "Finds newly registered dental, vet, physio, hearing and optician companies (CRO open data), matches each to its website and drafts a “new company” email. Drafts only; the sender sends them.",
    dryRun: "Shows what it would draft. Nothing is written.",
    sends: null,
    runNow: "Runs today's search now and writes any drafts. Nothing is sent.",
  },
  {
    id: "tradeList",
    label: "Trade list",
    schedule: "Daily, about 07:00",
    does: "Takes the next 25 Master Leads rows with an email, checks each website and drafts the email; column L records what happened. Drafts only.",
    dryRun: "Shows what it would draft. Nothing is written.",
    sends: null,
    runNow: "Drafts the next 25 now. Nothing is sent.",
  },
  {
    id: "leadFinder",
    label: "Lead finder (Apps Script)",
    schedule: "Every 30 minutes until the day's number is found",
    does: "Finds new Irish and UK businesses with an email printed on their website (OpenStreetMap) and adds them to Master Leads. Usually only the main account has it.",
    dryRun: "Shows what it would add. Nothing is written.",
    sends: null,
    runNow: "Runs one search now and adds what it finds to Master Leads. Nothing is sent.",
  },
  {
    id: "socialAutopilot",
    label: "Social autopilot",
    schedule: "Plans tomorrow at about 18:05 (again at 21:05 and 06:05 if needed); posts every 15 minutes as each one is due",
    does: "Writes up to 10 posts a day with Gemini, draws each image in Ringly's card styles and posts them to the Facebook Page and Instagram through Make; TikTok gets each one as a draft. Only the main account has it. Posts can be skipped on the Socials page before they go out.",
    dryRun: "Reports whether it's on, how many posts a day, and whether Make, Instagram, TikTok and Gemini are set up. Nothing is posted.",
    sends: "posts",
    runNow: "Writes and queues any of today's and tomorrow's posts that are still missing. Nothing goes out until each post's time.",
  },
];

export const automationById = new Map(AUTOMATIONS.map((a) => [a.id, a]));
export const AUTOMATION_ACTIONS: AutomationAction[] = ["enable", "disable", "dry_run", "run_now"];
export const ACTION_LABEL: Record<AutomationAction, string> = { enable: "Turn on", disable: "Turn off", dry_run: "Dry run", run_now: "Run now" };

/** How often each account checks for requests (AUTO_CONTROL_MIN in Automations.gs). */
export const CONTROL_EVERY_MIN = 5;
/** A heartbeat older than this means the account's control check isn't running. */
export const OFFLINE_AFTER_MIN = 15;

export type AutomationState = {
  account: string;
  automation: string;
  available: boolean;
  on: boolean;
  scheduled: boolean;
  lastRun: string | null;
  lastOk: boolean | null;
  lastSummary: string;
  lastError: string;
  heartbeat: string | null;
  version: string;
};

export type AutomationRequest = {
  id: string;
  account: string;
  automation: string;
  action: string;
  requestedAt: string;
  requestedBy: string;
  status: "pending" | "running" | "done" | "failed" | "expired";
  startedAt: string | null;
  finishedAt: string | null;
  output: string;
};

export type AutomationsData = {
  accounts: string[];
  connected: string[];
  states: AutomationState[];
  requests: AutomationRequest[];
  checkedAt: string;
};
