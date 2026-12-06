import { NextResponse, type NextRequest } from "next/server";
import { growthBusinessId, runCollectors, secretMatches } from "@/lib/growth-server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

/**
 * Daily at 05:30 UTC (vercel.json). Vercel sends `Authorization: Bearer <CRON_SECRET>`; nothing else gets in.
 * Pulls social numbers from every configured collector (Instagram via Windsor.ai when WINDSOR_API_KEY is set).
 */
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  if (!secretMatches(auth.replace(/^Bearer\s+/i, ""), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  if (!adminConfigured()) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY isn't set." }, { status: 503 });
  const admin = createAdminClient();
  try {
    const results = await runCollectors(admin, await growthBusinessId(admin));
    return NextResponse.json({ ok: true, results }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[growth cron]", (e as Error).message);
    return NextResponse.json({ error: "The sync failed." }, { status: 500 });
  }
}
