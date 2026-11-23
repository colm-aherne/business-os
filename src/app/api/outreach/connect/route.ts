import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { SENDERS, SENDER_SCOPES } from "@/lib/ringly/config";
import { authUrl, googleConfigured } from "@/lib/ringly/google";
import { adminConfigured } from "@/lib/supabase/admin";

const OAUTH_COOKIE = "bos_ringly_oauth";

const back = (req: NextRequest, msg: string) => {
  const url = new URL("/outreach", req.nextUrl.origin);
  url.searchParams.set("tab", "accounts");
  url.searchParams.set("msg", msg);
  return NextResponse.redirect(url);
};

/** Starts Google's consent screen for one sending account. */
export async function GET(req: NextRequest) {
  if (!(await getCurrentUser())) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const business = await getActiveBusiness();
  if (!business) return NextResponse.redirect(new URL("/onboarding", req.nextUrl.origin));
  if (!isAdminRole(business.role)) return NextResponse.redirect(new URL("/?denied=1", req.nextUrl.origin));
  if (!googleConfigured()) return back(req, "Google isn't set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  if (!adminConfigured()) return back(req, "Add SUPABASE_SERVICE_ROLE_KEY so connected accounts can be stored securely.");

  const account = String(req.nextUrl.searchParams.get("account") ?? "").toLowerCase();
  if (!SENDERS.includes(account)) return back(req, "That address isn't one of the sending accounts.");

  const nonce = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authUrl({ scopes: SENDER_SCOPES, state: nonce, loginHint: account }));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ n: nonce, account, exp: Date.now() + 10 * 60_000 }), {
    httpOnly: true,
    secure: req.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/api/outreach",
    maxAge: 600,
  });
  return res;
}
