// Leads marked "Not a lead" are stored by id in businesses.settings:
//   websiteLeads.dismissed  Resend email ids (ringly.ie contact form)
//   inboxLeads.dismissed    "<Zoho account id>.<message id>" (ringly.ie Zoho mailboxes)

export const MAX_DISMISSED = 500;

export type DismissedList = "websiteLeads" | "inboxLeads";

export function readDismissed(settings: unknown, list: DismissedList = "websiteLeads"): string[] {
  const raw = (settings as Record<string, { dismissed?: unknown } | undefined> | null)?.[list]?.dismissed;
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

/** The settings object with one id added to or removed from the dismissed list (newest kept when it's full). */
export function withDismissed(settings: unknown, id: string, dismissed: boolean, list: DismissedList = "websiteLeads"): Record<string, unknown> {
  const base = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const current = readDismissed(base, list).filter((x) => x !== id);
  const next = dismissed ? [...current, id].slice(-MAX_DISMISSED) : current;
  return { ...base, [list]: { ...((base[list] as Record<string, unknown>) ?? {}), dismissed: next } };
}
