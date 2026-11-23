import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { logActivity } from "@/lib/activity";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { saveConnection } from "@/lib/ringly/accounts";
import { SENDER_SCOPES } from "@/lib/ringly/config";
import { emailFromIdToken, exchangeCode } from "@/lib/ringly/google";
import { createClient } from "@/lib/supabase/server";

const OAUTH_COOKIE = "bos_ringly_oauth";

const back = (req: NextRequest, msg: string) => {
  const url = new URL("/outreach", req.nextUrl.origin);
  url.searchParams.set("tab", "accounts");
  url.searchParams.set("msg", msg);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/outreach" });
  return res;
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Google returns here after the consent screen for a sending account. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL("/login", req.nextUrl.origin));
  const business = await getActiveBusiness();
  if (!business) return NextResponse.redirect(new URL("/onboarding", req.nextUrl.origin));
  if (!isAdminRole(business.role)) return NextResponse.redirect(new URL("/?denied=1", req.nextUrl.origin));

  let st: { n: string; account: string; exp: number } | null = null;
  try {
    st = JSON.parse(req.cookies.get(OAUTH_COOKIE)?.value ?? "null");
  } catch {
    st = null;
  }
  const params = req.nextUrl.searchParams;
  if (params.get("error")) return back(req, "Google sign-in was cancelled.");
  if (!st || !st.n || Date.now() > st.exp || !same(st.n, String(params.get("state") ?? ""))) {
    return back(req, "That connection link expired. Try again.");
  }
  const code = params.get("code");
  if (!code) return back(req, "Google didn't send a code. Try again.");

  let tokens;
  try {
    tokens = await exchangeCode(code);
  } catch (e) {
    return back(req, (e as Error).message);
  }
  const email = emailFromIdToken(tokens.id_token);
  if (email !== st.account) {
    return back(req, `You signed in as ${email || "another account"}, not ${st.account}. Pick ${st.account} in Google's account list.`);
  }
  const granted = String(tokens.scope ?? "").split(" ");
  if (SENDER_SCOPES.some((s) => s.startsWith("https://") && !granted.includes(s))) {
    return back(req, `Tick every box on Google's permission screen for ${email}, then connect again.`);
  }
  if (!tokens.refresh_token) {
    return back(req, `Google didn't give a lasting key for ${email}. Remove the app at myaccount.google.com/permissions and connect again.`);
  }

  const supabase = await createClient();
  try {
    await saveConnection(supabase, business.id, email, tokens.refresh_token, tokens.scope);
  } catch (e) {
    console.error("[outreach] connect failed", (e as Error).message);
    return back(req, `${email} couldn't be saved. Nothing was connected.`);
  }
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "outreach.account_connected",
    metadata: { account: email },
  });
  return back(req, `${email} is connected.`);
}
