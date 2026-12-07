import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { zohoAuthUrl, zohoConfigured } from "@/lib/integrations/zoho";
import { zohoRedirectUri } from "@/lib/integrations/zoho-account";
import { ZOHO_SEND_SCOPES } from "@/lib/integrations/zoho-send";
import { adminConfigured } from "@/lib/supabase/admin";

const OAUTH_COOKIE = "bos_zoho_oauth";
const COOKIE_PATH = "/api/integrations/zoho";

const back = (req: NextRequest, msg: string) => {
  const url = new URL(req.nextUrl.searchParams.get("purpose") === "send" ? "/outreach?tab=accounts" : "/inbox", req.nextUrl.origin);
  url.searchParams.set("msg", msg);
  return NextResponse.redirect(url);
};

/**
 * Starts Zoho's consent screen. Zoho connects whichever ringly.ie mailbox is signed in to Zoho in this browser, so
 * to add another one, sign out of Zoho (or use a private window) first.
 */
export async function GET(req: NextRequest) {
  if (!(await getCurrentUser())) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const business = await getActiveBusiness();
  if (!business) return NextResponse.redirect(new URL("/onboarding", req.nextUrl.origin));
  if (!isAdminRole(business.role)) return NextResponse.redirect(new URL("/?denied=1", req.nextUrl.origin));
  if (!zohoConfigured()) return back(req, "Zoho isn't set up yet: add ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET.");
  if (!adminConfigured()) return back(req, "Add SUPABASE_SERVICE_ROLE_KEY so the Zoho key can be stored securely.");

  // purpose=send (Cold email → Accounts): the mailbox also lets Ringly Manager send cold email from it.
  const send = req.nextUrl.searchParams.get("purpose") === "send";
  const nonce = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(zohoAuthUrl(zohoRedirectUri(), nonce, send ? ZOHO_SEND_SCOPES : undefined));
  res.cookies.set(OAUTH_COOKIE, JSON.stringify({ n: nonce, exp: Date.now() + 10 * 60_000, send }), {
    httpOnly: true,
    secure: req.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: COOKIE_PATH,
    maxAge: 600,
  });
  return res;
}
