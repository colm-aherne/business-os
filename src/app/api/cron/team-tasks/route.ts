import { NextResponse, type NextRequest } from "next/server";
import { getNeedsYou } from "@/lib/data/needs-you";
import { growthBusinessId, secretMatches } from "@/lib/growth-server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { runFindWork } from "@/lib/team-tasks-run";

/**
 * The morning Find work (Team tasks): every day at 07:00 UTC (vercel.json; Vercel may start it any time in that hour).
 * Same as pressing Find work on /team: everything waiting becomes a task and goes to someone. Vercel sends
 * `Authorization: Bearer <CRON_SECRET>`; nothing else gets in. Logged in the activity log as an automatic run.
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
    const id = await growthBusinessId(admin);
    const { data: biz, error } = await admin.from("businesses").select("timezone").eq("id", id).single();
    if (error) throw new Error(`Could not read the business: ${error.message}`);
    const business = { id, timezone: (biz?.timezone as string | null) || "Europe/Dublin" };
    const r = await runFindWork(admin, business, { type: "system" }, () => getNeedsYou({ supabase: admin, business }));
    if (!r.ok) {
      // "Nobody in the team yet" isn't a failure of the job.
      if (r.cause) console.error("[team tasks cron]", r.message, r.cause);
      return NextResponse.json({ ok: false, message: r.message }, { status: r.cause ? 500 : 200, headers: { "cache-control": "no-store" } });
    }
    return NextResponse.json({ ok: true, message: r.message, result: r.data }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[team tasks cron]", (e as Error).message);
    return NextResponse.json({ error: "Find work failed." }, { status: 500 });
  }
}
