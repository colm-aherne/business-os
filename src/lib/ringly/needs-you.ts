import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { businessDeps, listConnections } from "./accounts";
import { SENDERS } from "./config";
import { nextStep, st, theirAt, theirText, type OutreachRow, type View } from "./view";

/**
 * Outreach replies where the next move is yours, for the Overview's "Needs you today" list.
 *
 * The Outreach page syncs each mailbox with Gmail, which is too slow to do on every Overview load. This reads only
 * each connected account's "Outreach" tab in its "Ringly Outreach Data" sheet (one Sheets call per account), which
 * the Apps Script sender keeps up to date through the day. The rules for "your move" are the Outreach page's own
 * (nextStep in view.ts). Read-only: nothing here writes to Google.
 */

/* Column order of the Outreach tab: TABLES.Outreach in core.ts. */
const COLUMNS = [
  "threadId", "email", "business", "contact", "niche", "location", "subject", "sent", "script", "status", "manual", "followUp", "notes",
  "lastReplyDate", "lastReplyFrom", "lastReplySnippet", "lastReplyId", "updated", "replyType", "snoozed",
] as const;
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
/** Interested threads with no follow-up date drop off after this long, so the list doesn't fill with old yeses. */
const FRESH_DAYS = 45;

export type ReplyNeedingYou = {
  account: string;
  threadId: string;
  email: string;
  business: string;
  contact: string;
  /** "Interested", "Call booked" or "Needs reply". */
  label: string;
  /** What they last wrote, if the sheet has it. */
  said: string;
  /** When the wait started: their last message, or the follow-up date for an overdue one. */
  since: string;
  overdueDays: number | null;
  gmailUrl: string;
};

export type RepliesResult = { replies: ReplyNeedingYou[]; problems: string[] };

export async function outreachRows(token: string, sheet: string): Promise<OutreachRow[]> {
  const range = encodeURIComponent(`Outreach!A2:T`);
  const res = await fetch(`${SHEETS}/${sheet}/values/${range}?valueRenderOption=FORMATTED_VALUE`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Google Sheets answered ${res.status}`);
  const data = (await res.json()) as { values?: string[][] };
  return (data.values ?? []).map((row) => Object.fromEntries(COLUMNS.map((c, i) => [c, row[i] ?? ""])) as unknown as OutreachRow);
}

const LABEL: Record<string, string> = { Replied: "Needs reply", Interested: "Interested", "Call booked": "Call booked" };

/** One account's rows that need you, using the Outreach page's next-step rules. */
export function needingYou(account: string, rows: OutreachRow[], now = new Date()): ReplyNeedingYou[] {
  const v: View = { me: account, senders: SENDERS, convo: {} };
  const index = SENDERS.indexOf(account);
  const freshFrom = new Date(now.getTime() - FRESH_DAYS * 864e5).toISOString().slice(0, 10);
  const out: ReplyNeedingYou[] = [];
  for (const o of rows) {
    if (!o.threadId || !o.email) continue;
    const s = st(v, o);
    const n = nextStep(v, o);
    if (!n || !["over", "today", "you"].includes(n.kind)) continue;
    const their = theirAt(v, o);
    if (n.kind === "you" && !n.due && their && their.slice(0, 10) < freshFrom) continue;
    out.push({
      account,
      threadId: o.threadId,
      email: o.email.toLowerCase(),
      business: o.business,
      contact: o.contact,
      label: LABEL[s] ?? s,
      said: theirText(v, o).slice(0, 200),
      since: n.kind === "over" || n.kind === "today" ? n.due : their || n.due || o.sent,
      overdueDays: n.kind === "over" ? (n.days ?? null) : null,
      gmailUrl:
        index >= 0
          ? `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account)}#all/${encodeURIComponent(o.threadId)}`
          : "https://mail.google.com/",
    });
  }
  return out;
}

/** Replies needing you across every connected sending account. One account failing doesn't hide the others. */
export async function repliesNeedingYou(supabase: SupabaseClient, businessId: string): Promise<RepliesResult> {
  const deps = businessDeps(supabase, businessId);
  const connected = (await listConnections(supabase, businessId)).filter((c) => c.connected);
  const problems: string[] = [];
  const lists = await Promise.all(
    connected.map(async ({ email }) => {
      try {
        const sheet = await deps.cache.get(`sheet-${email}`);
        if (!sheet) {
          problems.push(`${email}: open Outreach once so Ringly Manager can find its sheet.`);
          return [];
        }
        return needingYou(email, await outreachRows(await deps.token(email), sheet));
      } catch (e) {
        console.error("[needs-you]", email, (e as Error).message);
        problems.push(`${email}: couldn't read its replies.`);
        return [];
      }
    }),
  );
  // The same person can be in two accounts' sheets; keep the one waiting longest.
  const byEmail = new Map<string, ReplyNeedingYou>();
  for (const r of lists.flat()) {
    const had = byEmail.get(r.email);
    if (!had || (r.since && r.since < had.since)) byEmail.set(r.email, r);
  }
  return { replies: [...byEmail.values()], problems };
}
