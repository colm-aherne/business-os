import { NextResponse, type NextRequest } from "next/server";
import { growthBusinessId, hitSchema, recordHit, saveSocial, secretMatches, socialBatchSchema } from "@/lib/growth-server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/growth/ingest, with the header `x-growth-key: <GROWTH_INGEST_KEY>`. Signed-out by design (the proxy lets
 * it through); the shared key is the only way in.
 *   { "hit": { "path": "/", "referrer": "l.instagram.com", "utm_source": "", …, "entry": true } }
 *     one page view from the ringly.ie counter (functions/api/hit.js)
 *   { "social": { "source": "import", "snapshots": [ … ], "posts": [ … ] } }
 *     followers and post numbers from a script or a scheduled task (shapes: snapshotSchema / postSchema)
 */
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  if (!secretMatches(req.headers.get("x-growth-key"), process.env.GROWTH_INGEST_KEY)) return json({ error: "Not allowed." }, 401);
  if (!adminConfigured()) return json({ error: "SUPABASE_SERVICE_ROLE_KEY isn't set." }, 503);
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 2_000_000) return json({ error: "Too big." }, 413);

  const body = (await req.json().catch(() => null)) as { hit?: unknown; social?: unknown } | null;
  if (!body || typeof body !== "object") return json({ error: "Send JSON." }, 400);

  const admin = createAdminClient();
  try {
    const businessId = await growthBusinessId(admin);
    if (body.hit !== undefined) {
      const hit = hitSchema.safeParse(body.hit);
      if (!hit.success) return json({ error: "That isn't a page view.", issues: hit.error.issues.slice(0, 5) }, 400);
      await recordHit(admin, businessId, hit.data);
      return json({ ok: true });
    }
    if (body.social !== undefined) {
      const batch = socialBatchSchema.safeParse(body.social);
      if (!batch.success) return json({ error: "That isn't a social batch.", issues: batch.error.issues.slice(0, 5) }, 400);
      return json({ ok: true, ...(await saveSocial(admin, businessId, batch.data)) });
    }
    return json({ error: "Send { hit } or { social }." }, 400);
  } catch (e) {
    console.error("[growth ingest]", (e as Error).message);
    return json({ error: "Couldn't save that." }, 500);
  }
}
