import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { growthBusinessId, secretMatches } from "@/lib/growth-server";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/cold-leads/ingest, with the header `x-cold-lead-key: <COLD_LEAD_INGEST_KEY>`.
 * Called by the Ringly call guide whenever a caller logs a lead. Creates a CRM contact of type "lead".
 *   { "caller_name": "Cian", "business_name": "Glow Aesthetics", "contact_name": "Aoife Murphy",
 *     "contact_phone": "", "contact_email": "", "sold_or_wants": "...", "notes": "" }
 */
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

const leadSchema = z.object({
  caller_name: z.string().trim().max(80).default(""),
  business_name: z.string().trim().min(1).max(120),
  contact_name: z.string().trim().max(120).default(""),
  contact_phone: z.string().trim().max(40).default(""),
  contact_email: z.string().trim().max(160).default(""),
  sold_or_wants: z.string().trim().min(1).max(2000),
  notes: z.string().trim().max(2000).default(""),
});

export async function POST(req: NextRequest) {
  if (!secretMatches(req.headers.get("x-cold-lead-key"), process.env.COLD_LEAD_INGEST_KEY)) {
    return json({ error: "Not allowed." }, 401);
  }
  if (!adminConfigured()) return json({ error: "SUPABASE_SERVICE_ROLE_KEY isn't set." }, 503);

  const parsed = leadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "That isn't a lead.", issues: parsed.error.issues.slice(0, 5) }, 400);
  const l = parsed.data;

  const [first, ...rest] = l.contact_name.split(" ").filter(Boolean);
  const notes = [
    `Sold / wants: ${l.sold_or_wants}`,
    l.notes ? `Notes: ${l.notes}` : "",
    l.caller_name ? `Logged by: ${l.caller_name}` : "",
  ].filter(Boolean).join("\n");

  const admin = createAdminClient();
  try {
    const businessId = await growthBusinessId(admin);
    const { data, error } = await admin
      .from("contacts")
      .insert({
        business_id: businessId,
        first_name: first || null,
        last_name: rest.join(" ") || null,
        company: l.business_name,
        email: l.contact_email || null,
        phone: l.contact_phone || null,
        contact_type: "lead",
        lead_source: "Ringly call guide",
        notes,
        last_interaction_at: new Date().toISOString(),
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return json({ ok: true, id: data.id });
  } catch (e) {
    console.error("[cold-leads ingest]", (e as Error).message);
    return json({ error: "Couldn't save that." }, 500);
  }
}
