import { NextResponse, type NextRequest } from "next/server";
import { isLocalHost, ownerEmail, ownerModeOn } from "@/lib/auth/owner-mode";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { adminConfigured, createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/*
 * Owner mode sign-in (see lib/auth/owner-mode.ts). Signs the owner in without a password:
 *   1. the service-role client finds the owner's user, creating it the first time (already confirmed, no email);
 *   2. it makes a one-time sign-in token for that user (nothing is emailed);
 *   3. the token is exchanged here for a normal session cookie.
 * Refused unless OWNER_MODE=local and the request is addressed to this computer.
 */

const page = (title: string, body: string, status: number) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:15px system-ui;background:#141414;color:#eee;max-width:560px;margin:15vh auto;padding:0 16px"><h1 style="font-size:20px">${title}</h1><p style="color:#bbb;line-height:1.5">${body}</p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

/** Runs sign-ins one after another within this server process. */
let queue: Promise<unknown> = Promise.resolve();
function oneAtATime<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

export async function GET(request: NextRequest) {
  if (!ownerModeOn()) return NextResponse.redirect(new URL("/login", request.url));
  if (!isLocalHost(request.headers.get("host")) || !isLocalHost(request.nextUrl.host)) {
    return page("Not available", "Automatic sign-in only works on the computer Ringly Manager runs on.", 403);
  }
  if (!adminConfigured()) {
    return page(
      "One step left",
      "Add your Supabase <b>service role</b> key to <code>.env.local</code> as <code>SUPABASE_SERVICE_ROLE_KEY=…</code> (Supabase → Project Settings → API Keys → secret key), then restart Ringly Manager. It lets Ringly Manager sign you in without a password.",
      503,
    );
  }

  const next = safeRedirectPath(request.nextUrl.searchParams.get("next"));
  const email = ownerEmail();
  const admin = createAdminClient();

  try {
    // Find the owner: by OWNER_EMAIL; else whoever owns the (first) business, since team members have accounts too;
    // else the only account there is (the owner may have changed their sign-in email in Settings). Create them, already
    // confirmed, only if there's nobody.
    const { data: list, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
    if (listError) throw listError;
    const { data: firstBusiness } = await admin.from("businesses").select("owner_id").order("created_at", { ascending: true }).limit(1).maybeSingle();
    let signInEmail =
      list.users.find((u) => u.email?.toLowerCase() === email)?.email ??
      list.users.find((u) => u.id === firstBusiness?.owner_id)?.email ??
      (list.users.length === 1 ? list.users[0].email : undefined);
    if (!signInEmail && list.users.length > 1) {
      return page("Which account?", "This Supabase project has more than one account, so Ringly Manager can't tell which is yours. Set <code>OWNER_EMAIL</code> in <code>.env.local</code> to your sign-in email and restart.", 409);
    }
    if (!signInEmail) {
      const { error } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { display_name: "Owner" } });
      if (error) throw error;
      signInEmail = email;
    }

    // A one-time token for that user, exchanged straight away for a session cookie. Nothing is emailed.
    // Making a token cancels the user's previous one, so two sign-ins at once (a page and its prefetch) would break
    // each other: they take turns, and a token that went stale anyway is retried once.
    const supabase = await createClient();
    const target = signInEmail;
    await oneAtATime(async () => {
      for (let attempt = 0; ; attempt++) {
        const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: target });
        if (linkError || !link.properties?.hashed_token) throw linkError ?? new Error("No sign-in token was returned.");
        const { error: verifyError } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: link.properties.hashed_token });
        if (!verifyError) return;
        if (attempt >= 1 || !/invalid|expired/i.test(verifyError.message)) throw verifyError;
      }
    });
  } catch (e) {
    console.error("[owner sign-in]", (e as Error).message);
    return page("Couldn't sign you in", "Supabase didn't accept the automatic sign-in. Check the service role key in <code>.env.local</code> and that the Supabase project is running, then reload.", 502);
  }

  return NextResponse.redirect(new URL(next, request.url));
}
