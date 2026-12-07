import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logActivity } from "@/lib/activity";
import { getSiteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import type { GmailStatus } from "./gmail-config";
import { ZohoError, refreshZohoToken, revokeZohoToken, zohoMail, zohoMailHost, type ZohoMailClient } from "./zoho";

/*
 * The ringly.ie Zoho mailboxes, one connection each.
 *   public.integrations         provider "zoho:<address>": status, scopes, and (non-secret) the Zoho account id,
 *                               the Inbox folder id and the accounts server. Owner-readable through RLS.
 *   public.integration_secrets  that mailbox's Zoho refresh token. Only the service-role client reads it, and only
 *                               after the RLS client has shown the integration row belongs to this business.
 */

export const ZOHO_PROVIDER_PREFIX = "zoho:";

/** The ringly.ie mailboxes on Zoho, so the page can offer to connect the ones that aren't yet. */
export const ZOHO_EXPECTED_MAILBOXES = ["colm.aherne@ringly.ie", "joey.sharkey@ringly.ie", "info@ringly.ie"] as const;

export type ZohoStatus = GmailStatus;

export type ZohoMailbox = {
  integrationId: string;
  email: string;
  status: ZohoStatus;
  connectedAt: string | null;
  lastError: string | null;
  accountId: string;
  inboxFolderId: string;
  accountsServer: string;
  /** Connected with the send permission (as a cold email sender). */
  canSend: boolean;
};

type Row = {
  id: string;
  provider: string;
  connection_status: ZohoStatus;
  connected_at: string | null;
  last_error: string | null;
  configuration: { email?: string; accountId?: string; inboxFolderId?: string; accountsServer?: string; canSend?: boolean };
};

const toMailbox = (r: Row): ZohoMailbox => ({
  integrationId: r.id,
  email: r.configuration?.email ?? r.provider.slice(ZOHO_PROVIDER_PREFIX.length),
  status: r.connection_status,
  connectedAt: r.connected_at,
  lastError: r.last_error,
  accountId: r.configuration?.accountId ?? "",
  inboxFolderId: r.configuration?.inboxFolderId ?? "",
  accountsServer: r.configuration?.accountsServer ?? "https://accounts.zoho.eu",
  canSend: r.configuration?.canSend === true,
});

/** Every Zoho mailbox this business has ever connected (disconnected ones too, so they can be reconnected). */
export async function listZohoMailboxes(supabase: SupabaseClient, businessId: string): Promise<ZohoMailbox[]> {
  const { data, error } = await supabase
    .from("integrations")
    .select("id, provider, connection_status, connected_at, last_error, configuration")
    .eq("business_id", businessId)
    .like("provider", `${ZOHO_PROVIDER_PREFIX}%`)
    .order("provider");
  if (error) throw new Error(`Couldn't read the Zoho mailboxes: ${error.message}`);
  return ((data ?? []) as Row[]).map(toMailbox);
}

/** Connected, or in error but still holding a key (errors can be passing ones such as rate limits). */
export const zohoUsable = (m: ZohoMailbox) => (m.status === "connected" || m.status === "error") && Boolean(m.accountId && m.inboxFolderId);

/** Add this exact address to the "Business OS" client's Authorized Redirect URIs in api-console.zoho.eu. */
export const zohoRedirectUri = () => `${getSiteUrl()}/api/integrations/zoho/callback`;

export async function saveZohoMailbox(
  supabase: SupabaseClient,
  businessId: string,
  m: { email: string; accountId: string; inboxFolderId: string; accountsServer: string; scopes: string[]; canSend?: boolean },
  refreshToken: string,
) {
  const email = m.email.toLowerCase();
  const { data, error } = await supabase
    .from("integrations")
    .upsert(
      {
        business_id: businessId,
        provider: `${ZOHO_PROVIDER_PREFIX}${email}`,
        connection_status: "connected",
        scopes: m.scopes,
        configuration: { email, accountId: m.accountId, inboxFolderId: m.inboxFolderId, accountsServer: m.accountsServer, canSend: m.canSend === true },
        connected_at: new Date().toISOString(),
        last_error: null,
      },
      { onConflict: "business_id,provider" },
    )
    .select("id")
    .single();
  if (error || !data) throw new Error(`Couldn't save the mailbox: ${error?.message ?? "no row"}`);

  const { error: secretError } = await createAdminClient()
    .from("integration_secrets")
    .upsert({ integration_id: data.id, business_id: businessId, secret: { refreshToken } }, { onConflict: "integration_id" });
  if (secretError) {
    await supabase.from("integrations").update({ connection_status: "error", last_error: "The key couldn't be stored." }).eq("id", data.id);
    throw new Error(`Couldn't store the Zoho key: ${secretError.message}`);
  }
  tokens.delete(String(data.id));
}

/** Revokes the key at Zoho, deletes our copy and marks the mailbox disconnected. */
export async function removeZohoMailbox(supabase: SupabaseClient, businessId: string, email: string): Promise<boolean> {
  const m = (await listZohoMailboxes(supabase, businessId)).find((x) => x.email === email.toLowerCase());
  if (!m) return false;
  const admin = createAdminClient();
  const { data: secret } = await admin.from("integration_secrets").select("secret").eq("integration_id", m.integrationId).eq("business_id", businessId).maybeSingle();
  const token = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (token) await revokeZohoToken(m.accountsServer, token);
  await admin.from("integration_secrets").delete().eq("integration_id", m.integrationId).eq("business_id", businessId);
  await supabase.from("integrations").update({ connection_status: "disconnected", last_error: null, connected_at: null }).eq("id", m.integrationId);
  tokens.delete(m.integrationId);
  return true;
}

/**
 * Records a mailbox problem on its connection and in the activity log. Logs only when the state changes, so a burst
 * of failures is one entry.
 */
async function markZoho(supabase: SupabaseClient, businessId: string, m: ZohoMailbox, status: ZohoStatus, error: string | null) {
  if (m.status === status && m.lastError === error) return;
  await supabase.from("integrations").update({ connection_status: status, last_error: error }).eq("id", m.integrationId);
  m.status = status;
  m.lastError = error;
  if (status !== "connected") {
    await logActivity(supabase, {
      businessId,
      actorType: "integration",
      action: "zoho.error",
      entityType: "integration",
      entityId: m.integrationId,
      metadata: { status, error, account: m.email },
    });
  }
}

/* Access tokens last an hour; each is kept for most of it so the bell doesn't refresh on every page. */
const tokens = new Map<string, { value: string; until: number }>();

async function accessToken(supabase: SupabaseClient, businessId: string, m: ZohoMailbox): Promise<string> {
  const hit = tokens.get(m.integrationId);
  if (hit && hit.until > Date.now()) return hit.value;
  if (m.status === "disconnected") throw new ZohoError("not_connected", `${m.email} isn't connected.`);
  if (m.status === "expired") throw new ZohoError("expired", `Zoho cancelled ${m.email}'s connection. Reconnect it.`);

  const { data: secret } = await createAdminClient()
    .from("integration_secrets")
    .select("secret")
    .eq("integration_id", m.integrationId)
    .eq("business_id", businessId)
    .maybeSingle();
  const refreshToken = (secret?.secret as { refreshToken?: string } | undefined)?.refreshToken;
  if (!refreshToken) throw new ZohoError("not_connected", `${m.email} isn't connected.`);

  try {
    const t = await refreshZohoToken(m.accountsServer, refreshToken);
    tokens.set(m.integrationId, { value: t.access_token, until: Date.now() + (Number(t.expires_in || 3600) - 300) * 1000 });
    return t.access_token;
  } catch (e) {
    if (e instanceof ZohoError && e.kind === "expired") {
      await markZoho(supabase, businessId, m, "expired", "Zoho cancelled this connection.");
      throw new ZohoError("expired", `Zoho cancelled ${m.email}'s connection. Reconnect it.`);
    }
    throw e;
  }
}

/** One mailbox's access token, for the cold email sender (zoho-send.ts), which needs more than the read client. */
export function zohoTokenFor(supabase: SupabaseClient, businessId: string, m: ZohoMailbox) {
  return { token: () => accessToken(supabase, businessId, m), invalidate: () => tokens.delete(m.integrationId) };
}

/** A read-only Zoho Mail client for one mailbox that keeps its connection status honest. */
export function zohoFor(supabase: SupabaseClient, businessId: string, m: ZohoMailbox): ZohoMailClient {
  const client = zohoMail({
    mailHost: zohoMailHost(m.accountsServer),
    token: () => accessToken(supabase, businessId, m),
    invalidate: () => tokens.delete(m.integrationId),
  });
  const track =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A): Promise<R> => {
      try {
        const out = await fn(...a);
        if (m.status !== "connected") await markZoho(supabase, businessId, m, "connected", null);
        return out;
      } catch (e) {
        if (e instanceof ZohoError && (e.kind === "expired" || e.kind === "permission")) {
          await markZoho(supabase, businessId, m, e.kind === "expired" ? "expired" : "error", e.message);
        }
        throw e;
      }
    };
  return {
    accounts: track(client.accounts),
    folders: track(client.folders),
    inbox: track(client.inbox),
    message: track(client.message),
    content: track(client.content),
  };
}
