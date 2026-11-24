// Website leads marked "Not a lead" are stored as Resend email ids in businesses.settings.websiteLeads.dismissed.

export const MAX_DISMISSED = 500;

export function readDismissed(settings: unknown): string[] {
  const raw = (settings as { websiteLeads?: { dismissed?: unknown } } | null)?.websiteLeads?.dismissed;
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
}

/** The settings object with one id added to or removed from the dismissed list (newest kept when it's full). */
export function withDismissed(settings: unknown, id: string, dismissed: boolean): Record<string, unknown> {
  const base = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const current = readDismissed(base).filter((x) => x !== id);
  const next = dismissed ? [...current, id].slice(-MAX_DISMISSED) : current;
  const websiteLeads = { ...((base.websiteLeads as Record<string, unknown>) ?? {}), dismissed: next };
  return { ...base, websiteLeads };
}
