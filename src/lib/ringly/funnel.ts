import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { businessDeps, listConnections } from "./accounts";
import { SENDERS } from "./config";
import { outreachRows } from "./needs-you";
import { IN, RE, st, type OutreachRow, type View } from "./view";

/*
 * Cold email for the Growth page: what was sent in the period and how it turned out, read from each connected
 * account's Outreach tab (the same one-call-per-account read as "Needs you today"). Read-only.
 */

export type FunnelGroup = { key: string; sent: number; replied: number; interested: number; bounced: number };
export type OutreachFunnel = {
  sent: number;
  replied: number;
  interested: number;
  bounced: number;
  /** Emails (lower case) of people who replied, and who said they were interested, from this period's sends. */
  repliedEmails: string[];
  interestedEmails: string[];
  byNiche: FunnelGroup[];
  byScript: FunnelGroup[];
  byWeek: FunnelGroup[];
  accounts: number;
  problems: string[];
};

/** Monday of the week a YYYY-MM-DD falls in. */
export function weekOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export function summariseOutreach(perAccount: { account: string; rows: OutreachRow[] }[], since: string): Omit<OutreachFunnel, "accounts" | "problems"> {
  const seen = new Set<string>();
  const groups = { niche: new Map<string, FunnelGroup>(), script: new Map<string, FunnelGroup>(), week: new Map<string, FunnelGroup>() };
  const total: FunnelGroup = { key: "all", sent: 0, replied: 0, interested: 0, bounced: 0 };
  const replied = new Set<string>();
  const interested = new Set<string>();
  const bump = (m: Map<string, FunnelGroup>, key: string, s: string) => {
    const g = m.get(key) ?? { key, sent: 0, replied: 0, interested: 0, bounced: 0 };
    g.sent++;
    if (RE.includes(s)) g.replied++;
    if (IN.includes(s)) g.interested++;
    if (s === "Bounced") g.bounced++;
    m.set(key, g);
  };
  for (const { account, rows } of perAccount) {
    const v: View = { me: account, senders: SENDERS, convo: {} };
    for (const o of rows) {
      const day = String(o.sent ?? "").slice(0, 10);
      if (!o.threadId || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < since) continue;
      if (seen.has(o.threadId)) continue;
      seen.add(o.threadId);
      const s = st(v, o);
      bump(groups.niche, o.niche?.trim() || "Unknown", s);
      bump(groups.script, o.script?.trim() || "Unknown", s);
      bump(groups.week, weekOf(day), s);
      total.sent++;
      if (RE.includes(s)) {
        total.replied++;
        if (o.email) replied.add(o.email.toLowerCase());
      }
      if (IN.includes(s)) {
        total.interested++;
        if (o.email) interested.add(o.email.toLowerCase());
      }
      if (s === "Bounced") total.bounced++;
    }
  }
  const sorted = (m: Map<string, FunnelGroup>) => [...m.values()].sort((a, b) => b.sent - a.sent);
  return {
    sent: total.sent,
    replied: total.replied,
    interested: total.interested,
    bounced: total.bounced,
    repliedEmails: [...replied],
    interestedEmails: [...interested],
    byNiche: sorted(groups.niche),
    byScript: sorted(groups.script),
    byWeek: [...groups.week.values()].sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export async function outreachFunnel(supabase: SupabaseClient, businessId: string, since: string): Promise<OutreachFunnel> {
  const deps = businessDeps(supabase, businessId);
  const connected = (await listConnections(supabase, businessId)).filter((c) => c.connected);
  const problems: string[] = [];
  const perAccount = await Promise.all(
    connected.map(async ({ email }) => {
      try {
        const sheet = await deps.cache.get(`sheet-${email}`);
        if (!sheet) {
          problems.push(`${email}: open Cold email once so Ringly Manager can find its sheet.`);
          return { account: email, rows: [] };
        }
        return { account: email, rows: await outreachRows(await deps.token(email), sheet) };
      } catch (e) {
        console.error("[funnel]", email, (e as Error).message);
        problems.push(`${email}: couldn't read its sheet.`);
        return { account: email, rows: [] };
      }
    }),
  );
  return { ...summariseOutreach(perAccount, since), accounts: connected.length, problems };
}
