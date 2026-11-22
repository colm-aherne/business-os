import "server-only";
import { getSiteUrl } from "@/lib/env";

/* Google OAuth for connecting Ringly's sending accounts. Ported from ringly-outreach/netlify/lib/google.mts.
 * Business OS sign-in stays with Supabase; Google is only used to grant access to each sender's Gmail and Sheets. */

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

/** Add this exact address to the OAuth client's Authorized redirect URIs in Google Cloud. */
export function redirectUri(): string {
  return `${getSiteUrl()}/api/outreach/oauth/callback`;
}

export function authUrl(o: { scopes: string[]; state: string; loginHint?: string }): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: o.scopes.join(" "),
    state: o.state,
    prompt: "consent",
    access_type: "offline",
    include_granted_scopes: "true",
  });
  if (o.loginHint) p.set("login_hint", o.loginHint);
  return `${AUTH}?${p.toString()}`;
}

export type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  id_token?: string;
};

export class GoogleAuthError extends Error {}

async function tokenCall(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      ...body,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok) throw new GoogleAuthError(`Google refused: ${data.error_description || data.error || res.status}`);
  return data as unknown as TokenResponse;
}

export function exchangeCode(code: string): Promise<TokenResponse> {
  return tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri() });
}

export function refreshAccessToken(refreshToken: string): Promise<TokenResponse> {
  return tokenCall({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/** The address in an ID token received straight from Google's token endpoint over TLS (trusted as is, per Google). */
export function emailFromIdToken(idToken?: string): string {
  if (!idToken) return "";
  try {
    const json = JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString("utf8"));
    return json.email_verified === false ? "" : String(json.email ?? "").toLowerCase();
  } catch {
    return "";
  }
}

export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Already revoked or offline: deleting our copy is what matters.
  }
}
