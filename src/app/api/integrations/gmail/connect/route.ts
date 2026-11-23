import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { gmailAuthUrl } from "@/lib/integrations/gmail-account";
import { googleConfigured } from "@/lib/ringly/google";
import { adminConfigured } from "@/lib/supabase/admin";

const OAUTH_COOKIE = "bos_gmail_oauth";
const COOKIE_PATH = "/api/integrations/gmail";

const back = (req: NextRequest, msg: string) => {
  const url = new URL("/applications", req.nextUrl.origin);
  url.searchParams.set("msg", msg);
  return NextResponse.redirect(url);
};

/** Starts Google's consent screen for the owner's Gmail. */
export async function GET(req: NextRequest) {
  if (!(await getCurrentUser())) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const business = await getActiveBusiness();
  if (!business) return NextResponse.redirect(new URL("/onboarding", req.nextUrl.origin));
  if (!isAdminRole(business.role)) return NextResponse.redirect(new URL("/?denied=1", req.nextUrl.origin));
  if (!googleConfigured()) return back(req, "Google isn't set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  if (!adminConfigured()) return back(req, "Add SUPABASE_SERVICE_ROLE_KEY so the Gmail key can be stored securely.");

  const hint = String(req.nextUrl.searchParams.get("account") ?? "").toLowerCase();
  const nonce = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(gmailAuthUrl(nonce, /^[^\s@]+@[^\s@]+$/.test(hint) ? hint : undefined));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ n: nonce, exp: Date.now() + 10 * 60_000 }), {
    httpOnly: true,
    secure: req.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: COOKIE_PATH,
    maxAge: 600,
  });
  return res;
}
