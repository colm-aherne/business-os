import "server-only";
import { randomUUID } from "node:crypto";
import { SENDERS } from "./config";
import { UserError, type Deps } from "./core";
import { TRADE_SHEET_ID } from "./ported";
import {
  AUTOMATION_ACTIONS,
  automationById,
  type AutomationAction,
  type AutomationRequest,
  type AutomationState,
  type AutomationsData,
} from "./automations-registry";

/*
 * Business OS's side of the Ringly automations control (apps-script/Automations.gs is the other side).
 *
 * Business OS never runs anything in Google itself. It adds a request row to the "Ringly Automation Requests" tab of
 * Master Leads; each sending account's script picks up its own rows every few minutes, carries them out, and reports
 * each automation's state in the "Ringly Automations" tab, which Business OS reads. Both tabs live in the sheet the
 * Outreach module already reads and edits (the settings tab), so no new Google permission is needed.
 */

const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
const STATE_TAB = "Ringly Automations";
const REQUESTS_TAB = "Ringly Automation Requests";
const REQ_HEAD = ["id", "account", "automation", "action", "requested_at", "requested_by", "status", "started_at", "finished_at", "output"];
const KEEP_DAYS = 14;
const q = encodeURIComponent;
const quote = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

type SheetError = Error & { status?: number };

async function g<T = Record<string, unknown>>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, ...(init.body ? { "content-type": "application/json" } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 1) {
      await new Promise((r) => setTimeout(r, 700));
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.ok) return data as T;
    const e: SheetError = new Error(
      /has not been used|is disabled/.test(String(data.error?.message))
        ? "Turn on the Google Sheets API for the Ringly app in Google Cloud (APIs & Services → Library)."
        : `Google Sheets answered: ${data.error?.message ?? res.status}`,
    );
    e.status = res.status;
    throw e;
  }
}

/** Any connected account can use Master Leads; the main account first because it owns the sheet. */
async function masterToken(deps: Deps): Promise<string> {
  let last: Error | null = null;
  for (const e of [SENDERS[3], ...SENDERS.filter((_, i) => i !== 3)]) {
    try {
      return await deps.token(e);
    } catch (err) {
      last = err as Error;
    }
  }
  throw last ?? new UserError("No sending account is connected yet.");
}

async function rows(token: string, range: string): Promise<string[][]> {
  try {
    const r = await g<{ values?: string[][] }>(token, `${SHEETS}/${TRADE_SHEET_ID}/values/${q(range)}?valueRenderOption=FORMATTED_VALUE`);
    return r.values ?? [];
  } catch (e) {
    if ((e as SheetError).status === 400) return []; // the tab doesn't exist yet
    throw e;
  }
}

const yes = (v: unknown) => String(v ?? "").trim().toLowerCase() === "yes";
const str = (v: unknown) => String(v ?? "").trim();
const STATUSES = ["pending", "running", "done", "failed", "expired"] as const;

export function parseStates(values: string[][]): AutomationState[] {
  return values
    .filter((r) => SENDERS.includes(str(r[0]).toLowerCase()) && automationById.has(str(r[1]) as never))
    .map((r) => ({
      account: str(r[0]).toLowerCase(),
      automation: str(r[1]),
      available: yes(r[2]),
      on: yes(r[3]),
      scheduled: yes(r[4]),
      lastRun: str(r[5]) || null,
      lastOk: str(r[6]) ? yes(r[6]) : null,
      lastSummary: str(r[7]),
      lastError: str(r[8]),
      heartbeat: str(r[9]) || null,
      version: str(r[10]),
    }));
}

export function parseRequests(values: string[][], now = Date.now()): AutomationRequest[] {
  return values
    .filter((r) => str(r[0]) && SENDERS.includes(str(r[1]).toLowerCase()))
    .map((r) => {
      const status = str(r[6]) || "pending";
      return {
        id: str(r[0]),
        account: str(r[1]).toLowerCase(),
        automation: str(r[2]),
        action: str(r[3]),
        requestedAt: str(r[4]),
        requestedBy: str(r[5]),
        status: (STATUSES as readonly string[]).includes(status) ? (status as AutomationRequest["status"]) : "failed",
        startedAt: str(r[7]) || null,
        finishedAt: str(r[8]) || null,
        output: String(r[9] ?? ""),
      };
    })
    .filter((r) => now - Date.parse(r.requestedAt) < KEEP_DAYS * 864e5)
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
    .slice(0, 100);
}

export async function loadAutomations(deps: Deps, connected: string[]): Promise<AutomationsData> {
  const token = await masterToken(deps);
  const [state, req] = await Promise.all([rows(token, `${quote(STATE_TAB)}!A2:K`), rows(token, `${quote(REQUESTS_TAB)}!A2:J`)]);
  return { accounts: [...SENDERS], connected, states: parseStates(state), requests: parseRequests(req), checkedAt: new Date().toISOString() };
}

async function ensureRequestsTab(token: string) {
  const info = await g<{ sheets?: { properties?: { title?: string; sheetId?: number } }[] }>(token, `${SHEETS}/${TRADE_SHEET_ID}?fields=${q("sheets.properties(title,sheetId)")}`);
  if ((info.sheets ?? []).some((s) => s.properties?.title === REQUESTS_TAB)) return;
  const added = await g<{ replies?: { addSheet?: { properties?: { sheetId?: number } } }[] }>(token, `${SHEETS}/${TRADE_SHEET_ID}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: REQUESTS_TAB } } }] }),
  });
  const sheetId = added.replies?.[0]?.addSheet?.properties?.sheetId;
  await g(token, `${SHEETS}/${TRADE_SHEET_ID}/values/${q(`${quote(REQUESTS_TAB)}!A1:J1`)}?valueInputOption=RAW`, {
    method: "PUT",
    body: JSON.stringify({ values: [REQ_HEAD] }),
  });
  if (sheetId !== undefined) {
    // Plain text, so times and ids stay exactly as written.
    await g(token, `${SHEETS}/${TRADE_SHEET_ID}:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        requests: [{ repeatCell: { range: { sheetId, startColumnIndex: 0, endColumnIndex: 10 }, cell: { userEnteredFormat: { numberFormat: { type: "TEXT" } } }, fields: "userEnteredFormat.numberFormat" } }],
      }),
    });
  }
}

/** Adds one request for one account's script to carry out. The same request still waiting isn't added twice. */
export async function requestAutomation(deps: Deps, input: { account: unknown; automation: unknown; action: unknown; by: string }): Promise<AutomationRequest> {
  const account = str(input.account).toLowerCase();
  const automation = str(input.automation);
  const action = str(input.action) as AutomationAction;
  if (!SENDERS.includes(account)) throw new UserError("Not a sending account.");
  if (!automationById.has(automation as never)) throw new UserError("Not one of the automations.");
  if (!AUTOMATION_ACTIONS.includes(action)) throw new UserError("Not something an automation can be asked to do.");

  const token = await masterToken(deps);
  await ensureRequestsTab(token);
  const existing = parseRequests(await rows(token, `${quote(REQUESTS_TAB)}!A2:J`));
  const same = existing.find(
    (r) => r.account === account && r.automation === automation && r.action === action && r.status === "pending" && Date.now() - Date.parse(r.requestedAt) < 30 * 60_000,
  );
  if (same) return same;

  const req: AutomationRequest = {
    id: randomUUID(),
    account,
    automation,
    action,
    requestedAt: new Date().toISOString(),
    requestedBy: input.by,
    status: "pending",
    startedAt: null,
    finishedAt: null,
    output: "",
  };
  await g(token, `${SHEETS}/${TRADE_SHEET_ID}/values/${q(`${quote(REQUESTS_TAB)}!A:J`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST",
    body: JSON.stringify({ values: [[req.id, req.account, req.automation, req.action, req.requestedAt, req.requestedBy, "pending", "", "", ""]] }),
  });
  return req;
}
