import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logActivity } from "@/lib/activity";
import { getSiteUrl } from "@/lib/env";
import { refreshAccessToken, revokeToken, type TokenResponse } from "@/lib/ringly/google";
import { createAdminClient } from "@/lib/supabase/admin";
import { gmail, GmailError, type GmailClient } from "./gmail";
import { GMAIL_PROVIDER, GMAIL_SCOPES, type GmailConnection, type GmailStatus } from "./gmail-config";

/*
 * The owner's Gmail connection (PRD 5.8).
 *   public.integrations         provider "gmail": status, granted scopes, the account address, the last error.
 *                               Owner-readable through RLS; never holds a secret.
 *   public.integration_secrets  the Google refresh token. Only the service-role client reads it, and only after the
 *                               RLS client has shown the integration row belongs to this business.
 */

type Row = { id: string; connection_status: GmailStatus; connected_at: string | null; last_error: string | null; scopes: string[]; configuration: { email?: string } };

async function row(supabase: SupabaseClient, businessId: string): Promise<Row | null> {
  const { data, error } = await supabase
    .from("integrations")
    .select("id, connection_status, connected_at, last_error, scopes, configuration")
    .eq("business_id", businessId)
    .eq("provider", GMAIL_PROVIDER)
    .maybeSingle();
  if (error) throw new Error(`Couldn't read the Gmail connection: ${error.message}`);
  return (data as Row) ?? null;
}

export async function getGmailConnection(supabase: SupabaseClient, businessId: string): Promise<GmailConnection> {
  const r = await row(supabase, businessId);
  return {
    status: r?.connection_status ?? "disconnected",
    email: r?.configuration?.email ?? null,
    connectedAt: r?.connected_at ?? null,
    lastError: r?.last_error ?? null,
    scopes: r?.scopes ?? [],
  };
}

/** Connected, or in error but still holding a key (errors can be passing ones such as rate limits). */
export const gmailUsable = (c: GmailConnection) => c.status === "connected" || c.status === "error";

// OAuth --------------------------------------------------------------------------------------

/** Add this exact address to the OAuth client's Authorized redirect URIs in Google Cloud. */
export const gmailRedirectUri = () => `${getSiteUrl()}/api/integrations/gmail/callback`;

export function gmailAuthUrl(state: string, loginHint?: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    state,
    prompt: "consent",
    access_type: "offline",
  });
  if (loginHint) p.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export async function exchangeGmailCode(code: string): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      grant_type: "authorization_code",
      code,
      redirect_uri: gmailRedirectUri(),
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok) throw new Error(`Google refused: ${data.error_description || data.error || res.status}`);
  return data as unknown as TokenResponse;
}

// Storing and removing the connection --------------------------------------------------------

export async function saveGmail(supabase: SupabaseClient, businessId: string, email: string, refreshToken: string, scopes: string) {
  const { data, error } = await supabase
    .from("integrations")
    .upsert(
      {
        business_id: businessId,
        provider: GMAIL_PROVIDER,
        connection_status: "connected",
        scopes: scopes.split(" ").filter(Boolean),
        configuration: { email },
        connected_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "business_id,provider" },
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(`Couldn't save the connection: ${error?.message ?? "no row"}`);

  const { error: secretError } = await createAdminClient()
    .from("integration_secrets")
    .upsert({ integration_id: data.id, business_id: businessId, secret: { refreshToken } }, { onConflict: "integration_id" });
  if (secretError) {
    await supabase.from("integrations").update({ connection_status: "error", last_error: "The key couldn't be stored." }).eq("id", data.id);
    throw new Error(`Couldn't store the Gmail key: ${secretError.message}`);
  }
  tokens.delete(businessId);
}

/** Revokes the key at Google, deletes our copy and marks the connection disconnected. */
export async function removeGmail(supabase: SupabaseClient, businessId: string) {
  const r = await row(supabase, businessId);
  if (!r) return;
  const admin = createAdminClient();
  const { data: secret } = await admin.from("integration_secrets").select("secret").eq("integration_id", r.id).eq("business_id", businessId).maybeSingle();
  const token = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (token) await revokeToken(token);
  await admin.from("integration_secrets").delete().eq("integration_id", r.id).eq("business_id", businessId);
  await supabase.from("integrations").update({ connection_status: "disconnected", last_error: null, connected_at: null }).eq("id", r.id);
  tokens.delete(businessId);
}

// Access tokens and the client -----------------------------------------------------------------

/* Access tokens are kept for most of their hour so one page doesn't refresh for every call. */
const tokens = new Map<string, { value: string; until: number }>();

async function accessToken(supabase: SupabaseClient, businessId: string): Promise<string> {
  const hit = tokens.get(businessId);
  if (hit && hit.until > Date.now()) return hit.value;

  const r = await row(supabase, businessId);
  if (!r || r.connection_status === "disconnected") throw new GmailError("not_connected", "Gmail isn't connected. Connect it under Applications.");
  if (r.connection_status === "expired") throw new GmailError("expired", "Google cancelled the Gmail connection. Reconnect it under Applications.");

  const { data: secret } = await createAdminClient()
    .from("integration_secrets")
    .select("secret")
    .eq("integration_id", r.id)
    .eq("business_id", businessId)
    .maybeSingle();
  const refreshToken = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (!refreshToken) throw new GmailError("not_connected", "Gmail isn't connected. Connect it under Applications.");

  try {
    const t = await refreshAccessToken(refreshToken);
    tokens.set(businessId, { value: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 });
    return t.access_token;
  } catch (e) {
    if (/expired or revoked|invalid_grant/i.test((e as Error).message)) {
      await markGmail(supabase, businessId, "expired", "Google cancelled this connection.");
      throw new GmailError("expired", "Google cancelled the Gmail connection. Reconnect it under Applications.");
    }
    throw new GmailError("unavailable", "Couldn't reach Google to open Gmail. Try again shortly.");
  }
}

/**
 * Records an integration problem on the connection and in the activity log (PRD 5.8 "log integration activity and
 * errors"). Logs only when the state changes, so a burst of failures is one entry.
 */
export async function markGmail(supabase: SupabaseClient, businessId: string, status: GmailStatus, error: string | null) {
  const r = await row(supabase, businessId);
  if (!r || r.connection_status === "disconnected") return;
  if (r.connection_status === status && r.last_error === error) return;
  await supabase.from("integrations").update({ connection_status: status, last_error: error }).eq("id", r.id);
  if (status !== "connected") {
    await logActivity(supabase, { businessId, actorType: "integration", action: "gmail.error", entityType: "integration", entityId: r.id, metadata: { status, error } });
  }
}

/** A Gmail client for this business that keeps the connection's status honest. */
export function gmailFor(supabase: SupabaseClient, businessId: string): GmailClient {
  const client = gmail({ token: () => accessToken(supabase, businessId), invalidate: () => tokens.delete(businessId) });
  const track =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      try {
        const out = await fn(...a);
        await markGmail(supabase, businessId, "connected", null);
        return out;
      } catch (e) {
        if (e instanceof GmailError && ["expired", "permission", "api_disabled"].includes(e.kind)) {
          await markGmail(supabase, businessId, e.kind === "expired" ? "expired" : "error", e.message);
        }
        throw e;
      }
    };
  return { search: track(client.search), thread: track(client.thread), createDraft: track(client.createDraft) };
}
