import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { logActivity } from "@/lib/activity";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import {
  ZOHO_DEFAULT_ACCOUNTS,
  ZOHO_SCOPES,
  ZohoError,
  exchangeZohoCode,
  pickInbox,
  revokeZohoToken,
  zohoAccountsServer,
  zohoMail,
  zohoMailHost,
} from "@/lib/integrations/zoho";
import { forgetInboxLists } from "@/lib/data/inbox-leads";
import { saveZohoMailbox, zohoRedirectUri } from "@/lib/integrations/zoho-account";
import { createClient } from "@/lib/supabase/server";

const OAUTH_COOKIE = "bos_zoho_oauth";

const back = (req: NextRequest, msg: string) => {
  const url = new URL("/inbox-leads", req.nextUrl.origin);
  url.searchParams.set("msg", msg);
  const res = NextResponse.redirect(url);
  res.cookies.delete({ name: OAUTH_COOKIE, path: "/api/integrations/zoho" });
  return res;
};

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Zoho returns here after its consent screen. */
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
  if (params.get("error")) return back(req, "Zoho sign-in was cancelled. Nothing was connected.");
  if (!st?.n || Date.now() > st.exp || !same(st.n, String(params.get("state") ?? ""))) return back(req, "That connection link expired. Try again.");
  const code = params.get("code");
  if (!code) return back(req, "Zoho didn't send a code. Try again.");
  // An account in another Zoho data centre names its own accounts server; only Zoho's are accepted.
  const accountsServer = params.get("accounts-server") ? zohoAccountsServer(params.get("accounts-server")) : ZOHO_DEFAULT_ACCOUNTS;
  if (!accountsServer) return back(req, "Zoho sent the sign-in back from an address Ringly Manager doesn't trust. Nothing was connected.");

  let tokens;
  try {
    tokens = await exchangeZohoCode(accountsServer, code, zohoRedirectUri());
  } catch (e) {
    return back(req, e instanceof ZohoError ? e.message : "Zoho couldn't be reached. Try again.");
  }
  const granted = String(tokens.scope ?? "").split(/[\s,]+/);
  if (tokens.scope && ZOHO_SCOPES.some((s) => !granted.includes(s))) {
    return back(req, "Tick the box on Zoho's permission screen, then connect again. Nothing was connected.");
  }
  if (!tokens.refresh_token) return back(req, "Zoho didn't give a lasting key. Try connecting again.");

  // Find which mailbox signed in, and its Inbox folder.
  const mail = zohoMail({ mailHost: zohoMailHost(accountsServer), token: async () => tokens.access_token, invalidate: () => undefined });
  let mailbox: { email: string; accountId: string; inboxFolderId: string };
  try {
    const accounts = await mail.accounts();
    const account = accounts.find((a) => a.email) ?? null;
    if (!account) throw new ZohoError("unavailable", "Zoho didn't say which mailbox signed in.");
    const inbox = pickInbox(await mail.folders(account.accountId));
    if (!inbox) throw new ZohoError("unavailable", `Couldn't find the Inbox of ${account.email}.`);
    mailbox = { email: account.email, accountId: account.accountId, inboxFolderId: inbox.folderId };
  } catch (e) {
    await revokeZohoToken(accountsServer, tokens.refresh_token);
    return back(req, e instanceof ZohoError ? e.message : "Couldn't read the mailbox from Zoho. Nothing was connected.");
  }

  const supabase = await createClient();
  try {
    await saveZohoMailbox(supabase, business.id, { ...mailbox, accountsServer, scopes: [...ZOHO_SCOPES] }, tokens.refresh_token);
  } catch (e) {
    console.error("[zoho] connect failed", (e as Error).message);
    return back(req, "The mailbox couldn't be saved. Nothing was connected.");
  }
  forgetInboxLists();
  await logActivity(supabase, { businessId: business.id, actorType: "user", actorId: user.id, action: "zoho.connected", metadata: { account: mailbox.email } });
  return back(req, `${mailbox.email} is connected.`);
}
