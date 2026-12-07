"use client";

import Link from "next/link";
import { CheckCircle2, CircleAlert, Link2, Loader2, Mail, Unplug } from "lucide-react";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { fmtDT } from "@/lib/ringly/view";
import { useOutreach } from "./store";

/** Connect each Ringly sending account's Gmail and Sheets with Google (replaces the Netlify site's accounts page). */
export function AccountsTab() {
  const { status, disconnect, checkAccount } = useOutreach();
  const [checking, setChecking] = useState<string | null>(null);

  if (!status) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Loading accounts…
      </p>
    );
  }
  const ready = status.googleConfigured && status.storageConfigured;

  return (
    <div className="grid gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Each sending account gives Ringly Manager read access to its Gmail and its Ringly sheets, and can draft and file email. Ringly Manager
        never sends email: sending, drafting and lead finding keep running in each account&apos;s Apps Script copy.
      </p>

      {!ready && (
        <Card className="border-warning/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleAlert className="size-4 text-warning" aria-hidden />
              One-time setup
            </CardTitle>
            <CardDescription>Add these to <code className="font-mono">.env.local</code> (server-only, never NEXT_PUBLIC_), then restart.</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid list-decimal gap-2 pl-5 text-sm">
              <li className={cn(status.googleConfigured && "text-muted-foreground line-through")}>
                <code className="font-mono">GOOGLE_CLIENT_ID</code> and <code className="font-mono">GOOGLE_CLIENT_SECRET</code>: the same
                OAuth client the Ringly Netlify site uses (Google Cloud, with the Gmail, Sheets and Drive APIs on).
              </li>
              <li>
                In that client&apos;s Authorized redirect URIs, add <code className="font-mono break-all">{status.redirectUri}</code>
              </li>
              <li className={cn(status.storageConfigured && "text-muted-foreground line-through")}>
                <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code> (Supabase → Project Settings → API Keys), used only to store each
                account&apos;s Google key where no browser can read it.
              </li>
            </ol>
          </CardContent>
        </Card>
      )}

      <Card className="border-primary/30">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="size-4" aria-hidden />
              Zoho senders (ringly.ie)
            </CardTitle>
            <CardDescription className="mt-1">New @ringly.ie mailboxes that Ringly Manager sends from itself, with warm-up and follow-ups.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/outreach?tab=zoho">Open Zoho sending</Link>
            </Button>
            <Button asChild size="sm">
              <a href="/api/integrations/zoho/connect?purpose=send">
                <Link2 aria-hidden />
                Connect a Zoho sender
              </a>
            </Button>
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Gmail accounts (Apps Script)</CardTitle>
          <CardDescription>
            Ringly Manager reads these. Each one&apos;s own Apps Script copy drafts and sends; switch that on or off in Setup → Automations. Sign in with the account
            named on each row when Google asks.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y rounded-lg border">
            {status.accounts.map((a) => (
              <li key={a.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
                {a.connected ? (
                  <CheckCircle2 className="size-4 text-success" aria-hidden />
                ) : (
                  <CircleAlert className={cn("size-4", a.status === "expired" || a.status === "error" ? "text-destructive" : "text-muted-foreground")} aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-all">{a.email}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.connected
                      ? `Connected${a.connectedAt ? ` ${fmtDT(a.connectedAt)}` : ""}`
                      : a.status === "expired"
                        ? "Google cancelled this connection. Connect it again."
                        : a.lastError ?? "Not connected"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {a.connected && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={checking === a.email}
                      onClick={async () => {
                        setChecking(a.email);
                        await checkAccount(a.email);
                        setChecking(null);
                      }}
                    >
                      {checking === a.email && <Loader2 className="animate-spin" aria-hidden />}
                      Check
                    </Button>
                  )}
                  {ready && (
                    <Button asChild size="sm" variant={a.connected ? "ghost" : "default"}>
                      <a href={`/api/outreach/connect?account=${encodeURIComponent(a.email)}`}>
                        <Link2 aria-hidden />
                        {a.connected ? "Reconnect" : "Connect"}
                      </a>
                    </Button>
                  )}
                  {a.connected && (
                    <ConfirmAction
                      trigger={
                        <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive">
                          <Unplug aria-hidden />
                          Disconnect
                        </Button>
                      }
                      title={`Disconnect ${a.email}?`}
                      description="Ringly Manager deletes its key for this account and asks Google to revoke it. Its outreach stops showing here. Sending in Apps Script isn't affected."
                      confirmLabel="Disconnect"
                      action={async () => {
                        await disconnect(a.email);
                      }}
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
