import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { SENDERS, providerFor } from "./config";
import type { Deps } from "./core";
import { refreshAccessToken, revokeToken } from "./google";

/*
 * Connected Ringly sending accounts.
 *   public.integrations         one row per sender (provider "ringly:<email>"): status, scopes, the cached sheet id.
 *                               Owner-readable through RLS, never holds a secret.
 *   public.integration_secrets  the Google refresh token. No client role can read it; only the service-role client
 *                               here does, and only after the RLS client has proved the row belongs to this business.
 */

export type Connection = {
  email: string;
  connected: boolean;
  status: "connected" | "disconnected" | "error" | "expired";
  connectedAt: string | null;
  lastError: string | null;
};

type IntegrationRow = {
  id: string;
  provider: string;
  connection_status: Connection["status"];
  connected_at: string | null;
  last_error: string | null;
  configuration: Record<string, unknown>;
};

async function integrationRows(supabase: SupabaseClient, businessId: string): Promise<Map<string, IntegrationRow>> {
  const { data, error } = await supabase
    .from("integrations")
    .select("id, provider, connection_status, connected_at, last_error, configuration")
    .eq("business_id", businessId)
    .like("provider", "ringly:%");
  if (error) throw new Error(`Could not load connected accounts: ${error.message}`);
  return new Map((data as IntegrationRow[]).map((r) => [r.provider.slice("ringly:".length), r]));
}

export async function listConnections(supabase: SupabaseClient, businessId: string): Promise<Connection[]> {
  const rows = await integrationRows(supabase, businessId);
  return SENDERS.map((email) => {
    const r = rows.get(email);
    return {
      email,
      connected: r?.connection_status === "connected",
      status: r?.connection_status ?? "disconnected",
      connectedAt: r?.connected_at ?? null,
      lastError: r?.last_error ?? null,
    };
  });
}

export async function saveConnection(
  supabase: SupabaseClient,
  businessId: string,
  email: string,
  refreshToken: string,
  scopes: string,
): Promise<void> {
  // The RLS client writes the visible row, which proves this business owns it.
  const { data, error } = await supabase
    .from("integrations")
    .upsert(
      {
        business_id: businessId,
        provider: providerFor(email),
        connection_status: "connected",
        scopes: scopes.split(" ").filter(Boolean),
        connected_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "business_id,provider" },
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not save the connection: ${error?.message ?? "no row"}`);

  const admin = createAdminClient();
  const { error: secretError } = await admin
    .from("integration_secrets")
    .upsert({ integration_id: data.id, business_id: businessId, secret: { refreshToken } }, { onConflict: "integration_id" });
  if (secretError) {
    await supabase.from("integrations").update({ connection_status: "error", last_error: "Key not stored" }).eq("id", data.id);
    throw new Error(`Could not store the account key: ${secretError.message}`);
  }
  tokenCache.delete(`${businessId}:${email}`);
}

export async function removeConnection(supabase: SupabaseClient, businessId: string, email: string): Promise<void> {
  const row = (await integrationRows(supabase, businessId)).get(email);
  if (!row) return;
  const admin = createAdminClient();
  const { data: secret } = await admin
    .from("integration_secrets")
    .select("secret")
    .eq("integration_id", row.id)
    .eq("business_id", businessId)
    .maybeSingle();
  const token = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (token) await revokeToken(token);
  await admin.from("integration_secrets").delete().eq("integration_id", row.id).eq("business_id", businessId);
  await supabase
    .from("integrations")
    .update({ connection_status: "disconnected", last_error: null, connected_at: null })
    .eq("id", row.id);
  tokenCache.delete(`${businessId}:${email}`);
}

/* Access tokens are kept for most of their hour so one page load doesn't refresh for every call. */
const tokenCache = new Map<string, { value: string; until: number }>();

async function accessToken(supabase: SupabaseClient, businessId: string, email: string): Promise<string> {
  const key = `${businessId}:${email}`;
  const hit = tokenCache.get(key);
  if (hit && hit.until > Date.now()) return hit.value;

  const row = (await integrationRows(supabase, businessId)).get(email);
  if (!row || row.connection_status === "disconnected") throw new Error(`${email} is not connected yet.`);

  const admin = createAdminClient();
  const { data: secret, error } = await admin
    .from("integration_secrets")
    .select("secret")
    .eq("integration_id", row.id)
    .eq("business_id", businessId)
    .maybeSingle();
  const refreshToken = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (error || !refreshToken) throw new Error(`${email} is not connected yet.`);

  try {
    const t = await refreshAccessToken(refreshToken);
    tokenCache.set(key, { value: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 });
    if (row.connection_status !== "connected") {
      await supabase.from("integrations").update({ connection_status: "connected", last_error: null }).eq("id", row.id);
    }
    return t.access_token;
  } catch (e) {
    const msg = (e as Error).message;
    if (/expired or revoked|invalid_grant/i.test(msg)) {
      await supabase
        .from("integrations")
        .update({ connection_status: "expired", last_error: "Google cancelled this connection." })
        .eq("id", row.id);
      throw new Error(`Google has cancelled ${email}'s connection. Connect it again under Outreach → Accounts.`);
    }
    throw e;
  }
}

/** The dependencies core.ts needs, bound to one business. */
export function businessDeps(supabase: SupabaseClient, businessId: string): Deps {
  return {
    token: (email) => accessToken(supabase, businessId, email),
    // Which sheet is each account's "Ringly Outreach Data", so Drive is only asked once. Stored on the
    // integration row (not a secret). Keys look like "sheet-<email>".
    cache: {
      async get(k) {
        const email = k.replace(/^sheet-/, "");
        const row = (await integrationRows(supabase, businessId)).get(email);
        const id = row?.configuration?.sheetId;
        return typeof id === "string" ? id : null;
      },
      async set(k, v) {
        const email = k.replace(/^sheet-/, "");
        const row = (await integrationRows(supabase, businessId)).get(email);
        if (row) await supabase.from("integrations").update({ configuration: { ...row.configuration, sheetId: v } }).eq("id", row.id);
      },
      async del(k) {
        const email = k.replace(/^sheet-/, "");
        const row = (await integrationRows(supabase, businessId)).get(email);
        if (row) {
          const rest = { ...row.configuration };
          delete rest.sheetId;
          await supabase.from("integrations").update({ configuration: rest }).eq("id", row.id);
        }
      },
    },
  };
}
