/* Sales: what customers buy. Shared by the server and the browser (no secrets). */

export const SERVICES = ["ai_receptionist", "ads_management", "other"] as const;
export type Service = (typeof SERVICES)[number];

export const SERVICE_LABEL: Record<Service, string> = {
  ai_receptionist: "AI receptionist",
  ads_management: "Meta & Google ads",
  other: "Other",
};

/** Ringly's list prices (ringly.ie, 30 Nov 2026), used to prefill the sale form. */
export const SERVICE_PRICES: Record<Service, { setup: number; monthly: number }> = {
  ai_receptionist: { setup: 99, monthly: 99 },
  ads_management: { setup: 199, monthly: 299 },
  other: { setup: 0, monthly: 0 },
};

export type Sale = {
  id: string;
  contact_id: string | null;
  service: Service;
  description: string | null;
  setup_amount: number;
  monthly_amount: number;
  currency: string;
  started_at: string;
  ended_at: string | null;
  lead_source: string | null;
  notes: string | null;
  created_at: string;
  /** Joined from the contact, when it still exists. */
  contact_name?: string | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Monthly charges made by `today`: one on the start day and one on the same day of each later month (the last day
 * of a shorter month), stopping before the end date.
 */
export function monthsBilled(startedAt: string, endedAt: string | null, today: string): number {
  const [sy, sm, sd] = startedAt.split("-").map(Number);
  let n = 0;
  for (let i = 0; i < 1200; i++) {
    const y = sy + Math.floor((sm - 1 + i) / 12);
    const m = ((sm - 1 + i) % 12) + 1;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const charge = `${y}-${pad(m)}-${pad(Math.min(sd, last))}`;
    if (charge > today || (endedAt && charge >= endedAt)) break;
    n++;
  }
  return n;
}

export const isActive = (s: Pick<Sale, "started_at" | "ended_at">, today: string) => s.started_at <= today && (!s.ended_at || s.ended_at > today);

export type SalesTotals = {
  count: number;
  customers: number;
  active: number;
  /** Monthly recurring revenue from active sales. */
  mrr: number;
  setupTotal: number;
  /** Setup fees plus every month billed so far. */
  revenueToDate: number;
};

export function salesTotals(sales: Sale[], today: string): SalesTotals {
  const live = sales.filter((s) => s.started_at <= today);
  const active = live.filter((s) => isActive(s, today));
  const customers = new Set(live.map((s) => s.contact_id ?? s.id)).size;
  const mrr = active.reduce((t, s) => t + Number(s.monthly_amount), 0);
  const setupTotal = live.reduce((t, s) => t + Number(s.setup_amount), 0);
  const recurring = live.reduce((t, s) => t + Number(s.monthly_amount) * monthsBilled(s.started_at, s.ended_at, today), 0);
  return { count: live.length, customers, active: active.length, mrr, setupTotal, revenueToDate: setupTotal + recurring };
}

export function formatMoney(n: number, currency = "EUR") {
  return new Intl.NumberFormat("en-IE", { style: "currency", currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
}

/**
 * Groups a free-text lead source into a channel, so "Email to info@ringly.ie" and "Email to joey…" count together.
 * Lead sources are written by Website leads ("ringly.ie website"), Inbox leads ("Email to …") and by hand.
 */
export function channelOf(source: string | null | undefined): string {
  const s = String(source ?? "").trim().toLowerCase();
  if (!s) return "Unknown";
  if (s.includes("ringly.ie website") || s === "website" || s.includes("contact form")) return "Website";
  if (s.startsWith("email to")) return "Inbound email";
  if (/outreach|cold/.test(s)) return "Cold outreach";
  if (/instagram|facebook|tiktok|social|linkedin|youtube/.test(s)) return "Social";
  if (/ads?\b|meta ads|google ads/.test(s)) return "Ads";
  if (/referr|word of mouth|friend/.test(s)) return "Referral";
  return source!.trim().slice(0, 40);
}
