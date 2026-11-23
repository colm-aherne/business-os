import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/*
 * A team member's setup link (made in Settings → Team, lib/actions/team.ts). The one-time token signs them in, then
 * /welcome asks them to choose a password. Works whoever is signed in on this browser: the link's person replaces them.
 */

const page = (title: string, body: string, status: number) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font:15px system-ui;background:#141414;color:#eee;max-width:560px;margin:15vh auto;padding:0 16px"><h1 style="font-size:20px">${title}</h1><p style="color:#bbb;line-height:1.5">${body}</p></body>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash") ?? "";
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(tokenHash)) {
    return page("That link isn't complete", "Copy the whole setup link from the message you were sent, or ask for a new one.", 400);
  }
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  const { error } = await supabase.auth.verifyOtp({ type: "magiclink", token_hash: tokenHash });
  if (error) {
    return page(
      "This setup link has expired",
      "Setup links work once, for a limited time. Ask whoever invited you for a new one (Settings → Team → New link).",
      410,
    );
  }
  return NextResponse.redirect(new URL("/welcome", request.url));
}
