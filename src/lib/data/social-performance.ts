import "server-only";
import { requireAdmin } from "@/lib/auth/dal";
import type { SocialPostRow } from "@/lib/growth";
import { createClient } from "@/lib/supabase/server";

/**
 * How Ringly's posts did (views, likes, comments, shares, saves) over the last 90 days, from the social_posts table
 * that the Growth sync fills (Windsor.ai, or the platforms directly). Empty list, not an error, before the first sync.
 */
export async function loadSocialPerformance(): Promise<{ posts: SocialPostRow[]; error: string | null }> {
  const { business } = await requireAdmin();
  const supabase = await createClient();
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data, error } = await supabase
    .from("social_posts")
    .select("*")
    .eq("business_id", business.id)
    .in("platform", ["instagram", "facebook", "tiktok"])
    .gte("posted_at", since)
    .order("posted_at", { ascending: false })
    .limit(1000);
  if (error) return { posts: [], error: "Couldn't read post stats." };
  return { posts: (data ?? []) as SocialPostRow[], error: null };
}
