import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ownerModeOn } from "@/lib/auth/owner-mode";
import { isSupabaseConfigured, supabasePublishableKey, supabaseUrl } from "@/lib/env";

// /auth/accept: a team member's setup link, which signs them in itself (also on this computer in owner mode).
// /api/growth/ingest, /api/cron/growth, /api/cron/cold-email and /api/cron/team-tasks check their own shared secrets (src/lib/growth-server.ts).
const PUBLIC_PATHS = ["/login", "/auth/callback", "/auth/owner", "/auth/accept", "/api/growth/ingest", "/api/cron/growth", "/api/cron/cold-email", "/api/cron/team-tasks"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Runs before every page request:
 *  1. Sends everything to /setup until Supabase is configured.
 *  2. Refreshes the Supabase session cookie.
 *  3. Redirects signed-out visitors to /login, or, in owner mode (OWNER_MODE=local), signs the owner in
 *     automatically through /auth/owner (lib/auth/owner-mode.ts).
 *
 * This is the first gate only. Server code re-checks the user (src/lib/auth/dal.ts)
 * and Postgres RLS enforces data access, so nothing relies on this file alone.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!isSupabaseConfigured()) {
    if (pathname === "/setup") return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", request.url));
  }
  if (pathname === "/setup") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
        for (const [key, value] of Object.entries(headers ?? {})) {
          response.headers.set(key, value);
        }
      },
    },
  });

  // getClaims() verifies the JWT, so a forged cookie is not treated as signed in.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && pathname.startsWith("/api/") && !isPublic(pathname)) {
    // API callers get JSON, not a login page.
    return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: { "cache-control": "no-store" } });
  }
  if (ownerModeOn() && !signedIn && (pathname === "/login" || !isPublic(pathname))) {
    const url = new URL("/auth/owner", request.url);
    if (pathname !== "/" && pathname !== "/login") url.searchParams.set("next", pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (!signedIn && !isPublic(pathname)) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (signedIn && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except Next internals, static files and images.
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt)$).*)",
  ],
};
