// Public configuration. Only NEXT_PUBLIC_* values may appear here: this module
// is imported by code that also runs in the proxy and could reach the browser.
// Server-only secrets (OpenAI key, service role key) belong in src/lib/server-env.ts.

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

// Supabase now issues "publishable" keys; the legacy anon key works the same way.
export const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
  "";

export function isSupabaseConfigured(): boolean {
  return supabaseUrl.startsWith("http") && supabasePublishableKey.length > 0;
}

export function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

/**
 * Where team setup links point. Members use the hosted Business OS, so links made on this computer (owner mode, a
 * localhost address) still go to the hosted site when APP_PUBLIC_URL is set.
 */
export function inviteBaseUrl(): string {
  return (process.env.APP_PUBLIC_URL || getSiteUrl()).replace(/\/$/, "");
}
