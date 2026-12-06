import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, Bot, CalendarDays, Inbox, Send, Workflow } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity } from "@/lib/activity-labels";
import { aiStatus } from "@/lib/ai/config";
import { requireBusiness } from "@/lib/auth/dal";
import { formatRelative } from "@/lib/format";
import { getGmailConnection, gmailRedirectUri } from "@/lib/integrations/gmail-account";
import { listZohoMailboxes } from "@/lib/integrations/zoho-account";
import { listConnections } from "@/lib/ringly/accounts";
import { googleConfigured } from "@/lib/ringly/google";
import { adminConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { UrlMessage } from "./_components/client";
import { AppCard, GmailCard, Status } from "./_components/cards";

export const metadata: Metadata = { title: "Applications" };

/** Connected services (PRD 5.8). All optional: Business OS works fully without any of them. */
export default function ApplicationsPage() {
  return (
    <>
      <PageHeader
        title="Applications"
        description="Optional services connected to Ringly Manager. Everything else keeps working without them, and you can disconnect any of them at any time."
      />
      <Suspense>
        <UrlMessage />
      </Suspense>
      <Suspense fallback={<AppsSkeleton />}>
        <Apps />
      </Suspense>
    </>
  );
}

async function Apps() {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const [gmail, senders, zoho, log] = await Promise.all([
    getGmailConnection(supabase, business.id).catch(() => null),
    listConnections(supabase, business.id).catch(() => null),
    listZohoMailboxes(supabase, business.id).catch(() => null),
    supabase
      .from("activity_logs")
      .select("id, action, actor_type, entity_type, entity_id, metadata, created_at")
      .eq("business_id", business.id)
      .or("action.like.gmail.%,action.like.zoho.%,action.like.outreach.account_%")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);
  const ai = aiStatus();
  const setupMissing = !googleConfigured() || !adminConfigured();
  const connectedSenders = senders?.filter((s) => s.connected).length ?? 0;
  const zohoConnected = zoho?.filter((m) => m.status !== "disconnected") ?? [];
  const zohoTrouble = zohoConnected.some((m) => m.status === "expired" || m.status === "error");

  return (
    <div className="grid gap-8">
      <div className="grid gap-4 lg:grid-cols-2">
        <GmailCard
          gmail={gmail}
          setup={
            setupMissing
              ? {
                  google: googleConfigured(),
                  admin: adminConfigured(),
                  redirectUri: gmailRedirectUri(),
                }
              : null
          }
        />

        <AppCard
          icon={Bot}
          name="AI provider"
          blurb="What answers in the AI Command Centre, and what writes chat titles and the daily briefing."
          status={<Status status={ai.chat ? "connected" : "disconnected"} />}
        >
          <dl className="grid gap-1.5 text-sm">
            <div className="grid grid-cols-[6rem_1fr] gap-3">
              <dt className="text-muted-foreground">Chat</dt>
              <dd>{ai.chatLabel}</dd>
            </div>
            <div className="grid grid-cols-[6rem_1fr] gap-3">
              <dt className="text-muted-foreground">Small tasks</dt>
              <dd>{ai.smallLabel}</dd>
            </div>
          </dl>
          <div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings#ai">
                AI settings
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </AppCard>

        <AppCard
          icon={Send}
          name="Outreach sending accounts"
          blurb="The Gmail accounts the Ringly outreach dashboard works with. They're connected separately from your own Gmail above."
          status={senders ? <Status status={connectedSenders ? "connected" : "disconnected"} /> : undefined}
        >
          <p className="text-sm">
            {senders ? `${connectedSenders} of ${senders.length} accounts connected.` : "The account status couldn't be read."}
          </p>
          <div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/outreach?tab=accounts">
                Manage accounts
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </AppCard>

        <AppCard
          icon={Inbox}
          name="Zoho Mail (ringly.ie)"
          blurb="Reads the ringly.ie mailboxes so people who email them show up in Inbox leads. Read-only: Ringly Manager can't send, move or delete mail there."
          status={zoho ? <Status status={zohoTrouble ? "error" : zohoConnected.length ? "connected" : "disconnected"} /> : undefined}
        >
          <p className="text-sm">
            {zoho
              ? zohoConnected.length
                ? `Connected: ${zohoConnected.map((m) => m.email).join(", ")}.`
                : "No mailboxes connected yet."
              : "The mailbox status couldn't be read."}
          </p>
          <div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/inbox-leads">
                Manage mailboxes
                <ArrowRight aria-hidden />
              </Link>
            </Button>
          </div>
        </AppCard>

        <div className="grid gap-4 sm:grid-cols-2">
          <AppCard muted icon={CalendarDays} name="Google Calendar" blurb="Not built yet." />
          <AppCard muted icon={Workflow} name="n8n" blurb="Not built yet." />
        </div>
      </div>

      <section aria-labelledby="integration-log">
        <h2 id="integration-log" className="mb-3 text-sm font-semibold">
          Integration activity
        </h2>
        {log.error ? (
          <p className="text-sm text-muted-foreground">The activity log couldn&apos;t be read.</p>
        ) : !log.data?.length ? (
          <p className="text-sm text-muted-foreground">Connections, disconnections and errors will be listed here.</p>
        ) : (
          <ul className="divide-y rounded-xl border bg-card">
            {log.data.map((a) => {
              const d = describeActivity(a as Parameters<typeof describeActivity>[0]);
              return (
                <li key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className={cn((a.action === "gmail.error" || a.action === "zoho.error") && "text-warning")}>{d.text}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(a.created_at)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function AppsSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-56 rounded-xl" />
      ))}
    </div>
  );
}
