import { readFile } from "node:fs/promises";
import nodePath from "node:path";
import type { NextRequest } from "next/server";
import { logActivity } from "@/lib/activity";
import { listConnections, removeConnection } from "@/lib/ringly/accounts";
import { json, outreachContext } from "@/lib/ringly/api-context";
import { SENDERS } from "@/lib/ringly/config";
import {
  UserError,
  accountQueue,
  accountState,
  conversation,
  saveOutreach,
  saveScript,
  saveSettings,
  skipDraft,
  team,
} from "@/lib/ringly/core";
import { loadAutomations, requestAutomation } from "@/lib/ringly/automations";
import { coldOverview, coldTestSend, removeColdSender, stopColdLead, updateColdSender } from "@/lib/ringly/cold-sender";
import { MAIN_SENDER } from "@/lib/ringly/config";
import { loadSocial, skipSocialPost } from "@/lib/ringly/social";
import type { SocialData } from "@/lib/ringly/social-types";
import { googleConfigured, redirectUri } from "@/lib/ringly/google";
import { adminConfigured } from "@/lib/supabase/admin";

/*
 * Ringly outreach API (the Business OS home of ringly-outreach/netlify/functions/api.mts).
 *   GET  status                 setup state and which sending accounts are connected
 *   GET  team                   settings and each account's sends today (Master Leads)
 *   GET  account?email=         one account's outreach rows, leads and scripts
 *   GET  queue?email=           one account's waiting outreach drafts
 *   GET  conversation?id=       one thread's messages
 *   POST outreach {id, patch}   status, follow-up date, notes, snooze on one row
 *   POST script {email,tpl,rev} save one script for one account
 *   POST skip-draft {id}        move a waiting draft to Gmail's Bin
 *   POST settings {input,rev}   save the team settings
 *   POST check {email}          check a connected account's key still works
 *   POST disconnect {email}     remove and revoke an account's key
 *   GET  automations            each account's automations (on/off, last run) and recent requests
 *   POST automations/request {account, automation, action}
 *                               ask one account's script to turn an automation on or off, dry-run it or run it now
 *   GET  automations/script     download apps-script/Automations.gs
 *   GET  cold                   the Zoho cold email senders, today's numbers, free leads, results by offer and step
 *   POST cold/sender {email, sendingOn?, dailyCap?, displayName?}   switch a Zoho sender on or off, or change its limit or name
 *   POST cold/remove {email}    take a Zoho mailbox off the sender list (it stays in the Inbox)
 *   POST cold/stop {email}      stop one lead's follow-ups
 *   POST cold/test {email, to}  send the first email and step 2 to your own address (checks Zoho sending works)
 *   GET  social                 the social autopilot's queue (last 3 days and ahead) and its on/off state
 *   POST social/skip {id, skip} skip a planned social post, or bring it back (skip: false)
 * Nothing here sends email or posts anything (the Zoho sender sends from its own cron, /api/cron/cold-email). A "run now" request is carried out by the account's own Apps Script, on its own schedule.
 */

const senderFrom = (v: unknown) => {
  const email = String(v ?? "").toLowerCase();
  if (!SENDERS.includes(email)) throw new UserError("Not a sending account.");
  return email;
};

async function handle(req: NextRequest, ctx: RouteContext<"/api/outreach/[...path]">) {
  const { path } = await ctx.params;
  const name = path.join("/");
  const post = req.method === "POST";
  const c = await outreachContext();
  if ("error" in c) return c.error;
  const { user, business, supabase, deps } = c;
  const url = req.nextUrl;
  const body = post ? await req.json().catch(() => ({})) : {};

  try {
    if (name === "status" && !post) {
      return json({
        googleConfigured: googleConfigured(),
        storageConfigured: adminConfigured(),
        redirectUri: redirectUri(),
        accounts: await listConnections(supabase, business.id),
      });
    }
    if (name === "team" && !post) return json(await team(deps, user.email));
    if (name === "account" && !post) return json(await accountState(deps, senderFrom(url.searchParams.get("email"))));
    if (name === "queue" && !post) return json(await accountQueue(deps, senderFrom(url.searchParams.get("email"))));
    if (name === "conversation" && !post) return json(await conversation(deps, url.searchParams.get("id")));
    if (name === "outreach" && post) return json(await saveOutreach(deps, body.id, body.patch));
    if (name === "script" && post) {
      const r = await saveScript(deps, senderFrom(body.email), body.tpl, body.rev);
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: "outreach.script_saved",
        metadata: { account: body.email, script: body.tpl?.name },
      });
      return json(r);
    }
    if (name === "skip-draft" && post) return json(await skipDraft(deps, body.id));
    if (name === "settings" && post) {
      const r = await saveSettings(deps, user.email, body.input, body.rev);
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: "outreach.settings_saved",
      });
      return json(r);
    }
    if (name === "check" && post) {
      const email = senderFrom(body.email);
      try {
        const token = await deps.token(email);
        const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        });
        const p = await res.json();
        if (!res.ok) throw new Error(p.error?.message || "Gmail said no.");
        return json({ ok: true, email: p.emailAddress, messages: p.messagesTotal });
      } catch (e) {
        return json({ ok: false, error: (e as Error).message });
      }
    }
    if (name === "automations" && !post) {
      const connected = (await listConnections(supabase, business.id)).filter((a) => a.connected).map((a) => a.email);
      if (!connected.length) throw new UserError("Connect a sending account first.");
      return json(await loadAutomations(deps, connected));
    }
    if (name === "automations/request" && post) {
      const r = await requestAutomation(deps, { account: body.account, automation: body.automation, action: body.action, by: user.email });
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: "outreach.automation_requested",
        metadata: { account: r.account, automation: r.automation, request: r.action },
      });
      return json(r);
    }
    if (name === "automations/script" && !post) {
      const text = await readFile(nodePath.join(process.cwd(), "apps-script", "Automations.gs"), "utf8");
      return new Response(text, {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "content-disposition": 'attachment; filename="Automations.gs"',
          "cache-control": "no-store",
        },
      });
    }
    if (name === "cold" && !post) return json(await coldOverview(supabase, business.id));
    if (name === "cold/sender" && post) {
      await updateColdSender(supabase, business.id, String(body.email ?? ""), {
        sendingOn: body.sendingOn,
        dailyCap: body.dailyCap,
        displayName: body.displayName,
      });
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: "outreach.cold_sender_changed",
        metadata: { account: body.email, sendingOn: body.sendingOn ?? null, dailyCap: body.dailyCap ?? null },
      });
      return json(await coldOverview(supabase, business.id));
    }
    if (name === "cold/remove" && post) {
      await removeColdSender(supabase, business.id, String(body.email ?? ""));
      return json(await coldOverview(supabase, business.id));
    }
    if (name === "cold/test" && post) {
      return json({ ok: true, message: await coldTestSend(supabase, business.id, String(body.email ?? ""), String(body.to ?? "")) });
    }
    if (name === "cold/stop" && post) {
      await stopColdLead(supabase, business.id, String(body.email ?? ""));
      return json({ ok: true });
    }
    if (name === "social" && !post) {
      const connected = (await listConnections(supabase, business.id)).filter((a) => a.connected).map((a) => a.email);
      const [social, autos] = await Promise.all([
        loadSocial(deps),
        loadAutomations(deps, connected).catch((e: Error) => e),
      ]);
      const autopilot: SocialData["autopilot"] =
        autos instanceof Error
          ? { account: MAIN_SENDER, state: null, requests: [], error: autos.message }
          : {
              account: MAIN_SENDER,
              state: autos.states.find((s) => s.account === MAIN_SENDER && s.automation === "socialAutopilot") ?? null,
              requests: autos.requests.filter((r) => r.account === MAIN_SENDER && r.automation === "socialAutopilot").slice(0, 10),
            };
      return json({ ...social, autopilot } satisfies SocialData);
    }
    if (name === "social/skip" && post) {
      const r = await skipSocialPost(deps, { id: body.id, skip: body.skip });
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: r.status === "skipped" ? "social.post_skipped" : "social.post_restored",
        metadata: { post: r.id },
      });
      return json(r);
    }
    if (name === "disconnect" && post) {
      const email = senderFrom(body.email);
      await removeConnection(supabase, business.id, email);
      await logActivity(supabase, {
        businessId: business.id,
        actorType: "user",
        actorId: user.id,
        action: "outreach.account_disconnected",
        metadata: { account: email },
      });
      return json({ ok: true });
    }
  } catch (e) {
    // One account failing shouldn't look like a crash: the page shows this and carries on with the others.
    const message = (e as Error).message || "Something went wrong.";
    if (!(e instanceof UserError)) console.error("[outreach]", name, message);
    return json({ error: message }, e instanceof UserError ? 400 : 502);
  }
  return json({ error: "Unknown call." }, 404);
}

export const GET = handle;
export const POST = handle;
