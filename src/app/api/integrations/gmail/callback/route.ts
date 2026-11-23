import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { logActivity } from "@/lib/activity";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { exchangeGmailCode, saveGmail } from "@/lib/integrations/gmail-account";
import { GMAIL_SCOPES } from "@/lib/integrations/gmail-config";
import { emailFromIdToken } from "@/lib/ringly/google";
import { createClient } from "@/lib/supabase/server";

const OAUTH_COOKIE = "bos_gmail_oauth";

const back = (req: NextRequest, msg: string) => {
  const url = new URL("/applications", req.nextUrl.origin);
  url.searchParams.set("msg", msg);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/integrations/gmail" });
  return res;
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Google returns here after the Gmail consent screen. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const business = await getActiveBusiness();
  if (!business) return NextResponse.redirect(new URL("/onboarding", req.nextUrl.origin));
  if (!isAdminRole(business.role)) return NextResponse.redirect(new URL("/?denied=1", req.nextUrl.origin));

  let st: { n: string; exp: number } | null = null;
  try {
    st = JSON.parse(req.cookies.get(OAUTH_COOKIE)?.value ?? "null");
  } catch {
    st = null;
  }
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return back(req, "Google sign-in was cancelled. Nothing was connected.");
  if (!st?.n || Date.now() > st.exp || !same(st.n, String(params.get("state") ?? ""))) return back(req, "That connection link expired. Try again.");
  const code = params.get("code");
  if (!code) return back(req, "Google didn't send a code. Try again.");

  let tokens;
  try {
    tokens = await exchangeGmailCode(code);
  } catch (e) {
    return back(req, (e as Error).message);
  }
  const email = emailFromIdToken(tokens.id_token);
  if (!email) return back(req, "Google didn't confirm which account signed in. Try again.");
  const granted = String(tokens.scope ?? "").split(" ");
  if (GMAIL_SCOPES.some((s) => s.startsWith("https://") && !granted.includes(s))) {
    return back(req, "Tick every box on Google's permission screen, then connect again. Nothing was connected.");
  }
  if (!tokens.refresh_token) {
    return back(req, `Google didn't give a lasting key for ${email}. Remove the app at myaccount.google.com/permissions and connect again.`);
  }

  const supabase = await createClient();
  try {
    await saveGmail(supabase, business.id, email, tokens.refresh_token, tokens.scope);
  } catch (e) {
    console.error("[gmail] connect failed", (e as Error).message);
    return back(req, "Gmail couldn't be saved. Nothing was connected.");
  }
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "gmail.connected", metadata: { account: email } });
  return back(req, `Gmail is connected (${email}).`);
}
