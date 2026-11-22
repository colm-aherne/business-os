import "server-only";
import { derive, type AnalyticsRaw, type Derived, type Period } from "@/lib/analytics";
import { requireBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

/** Every PRD 11 metric for the period, from analytics_summary() (RLS applies; days in the business's time zone). */
export async function getAnalytics(days: Period): Promise<{ raw: AnalyticsRaw; derived: Derived } | { error: string }> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("analytics_summary", { target_business_id: business.id, days });
  if (error) return { error: "Analytics couldn't be loaded. If you've just updated, apply the latest database migration." };
  if (!data) return { error: "Analytics aren't available for this business." };
  const raw = data as AnalyticsRaw;
  return { raw, derived: derive(raw) };
}
