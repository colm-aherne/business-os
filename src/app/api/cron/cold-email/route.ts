import { NextResponse, type NextRequest } from "next/server";
import { growthBusinessId, secretMatches } from "@/lib/growth-server";
import { coldTick } from "@/lib/ringly/cold-sender";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

/**
 * One tick of the Zoho cold email sender (src/lib/ringly/cold-sender.ts): reads every mailbox's replies, then sends at
 * most one email per switched-on mailbox. Called on weekdays by GitHub Actions
 * (ringly-social/.github/workflows/cold-email.yml) with `Authorization: Bearer <CRON_SECRET>`; nothing else gets in.
 * ?dry=1 shows what it would record and send, without sending anything or changing any lead or sender.
 */
export const maxDuration = 60;

async function handle(req: NextRequest) {
  const auth = req.headers.get("authorization") ?? "";
  if (!secretMatches(auth.replace(/^Bearer\s+/i, ""), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  }
  if (!adminConfigured()) return NextResponse.json({ error: "SUPABASE_SERVICE_ROLE_KEY isn't set." }, { status: 503 });
  const admin = createAdminClient();
  try {
    const results = await coldTick(admin, await growthBusinessId(admin), { dry: req.nextUrl.searchParams.get("dry") === "1" });
    return NextResponse.json({ ok: true, results }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[cold email cron]", (e as Error).message);
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
