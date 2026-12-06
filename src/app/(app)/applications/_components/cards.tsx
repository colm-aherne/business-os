import { CircleAlert, Mail, PlugZap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { GMAIL_PERMISSIONS, type GmailConnection, type GmailStatus } from "@/lib/integrations/gmail-config";
import { cn } from "@/lib/utils";
import { DisconnectGmail } from "./client";

const STATUS: Record<GmailStatus, { label: string; tone: string }> = {
  connected: { label: "Connected", tone: "text-success border-success/40" },
  error: { label: "Needs attention", tone: "text-warning border-warning/40" },
  expired: {
    label: "Reconnect needed",
    tone: "text-destructive border-destructive/40",
  },
  disconnected: { label: "Not connected", tone: "text-muted-foreground" },
};

export function Status({ status }: { status: GmailStatus }) {
  const s = STATUS[status];
  return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[0.7rem] font-medium", s.tone)}>{s.label}</span>;
}

export function AppCard({
  icon: Icon,
  name,
  blurb,
  status,
  children,
  muted,
}: {
  icon: typeof Mail;
  name: string;
  blurb: string;
  status?: React.ReactNode;
  children?: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <section className={cn("flex flex-col rounded-xl border bg-card p-5", muted && "bg-transparent")}>
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background">
          <Icon className={cn("size-4", muted ? "text-muted-foreground" : "text-foreground")} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{name}</h2>
            {status}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
        </div>
      </div>
      {children && <div className="mt-4 grid gap-3">{children}</div>}
    </section>
  );
}

/** Gmail's card: status, account, permissions in plain words, and connect / reconnect / disconnect. */
export function GmailCard({
  gmail,
  setup,
}: {
  gmail: GmailConnection | null;
  setup: { google: boolean; admin: boolean; redirectUri: string } | null;
}) {
  return (
    <AppCard
      icon={Mail}
      name="Gmail"
      blurb="Lets the assistant search and read your email when you ask, shows recent emails on contact pages, and saves approved replies to your Gmail Drafts. Ringly Manager never sends email."
      status={gmail ? <Status status={gmail.status} /> : undefined}
    >
      {!gmail ? (
        <p className="flex items-start gap-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          The connection status couldn&apos;t be read.
        </p>
      ) : (
        <>
          {gmail.email && gmail.status !== "disconnected" && (
            <p className="text-sm">
              <span className="text-muted-foreground">Account </span>
              {gmail.email}
              {gmail.connectedAt && <span className="text-muted-foreground"> · since {formatDate(gmail.connectedAt)}</span>}
            </p>
          )}
          {gmail.lastError && gmail.status !== "connected" && (
            <p className="flex items-start gap-2 rounded-md bg-warning/10 px-2.5 py-1.5 text-xs text-warning">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {gmail.lastError}
            </p>
          )}
          <div>
            <p className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Permissions requested</p>
            <ul className="grid gap-1.5 text-sm">
              {GMAIL_PERMISSIONS.map((p) => (
                <li key={p.scope}>
                  {p.label}. <span className="text-muted-foreground">{p.why}</span>
                </li>
              ))}
            </ul>
          </div>
          {setup ? (
            <div className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">Setup needed before connecting</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {!setup.google && <li>Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (a Google Cloud OAuth client).</li>}
                {!setup.admin && <li>Add SUPABASE_SERVICE_ROLE_KEY so the Gmail key is stored server-side.</li>}
                <li>Turn on the Gmail API in Google Cloud.</li>
                <li className="break-all">
                  Add this redirect URI to the OAuth client: <code className="text-foreground">{setup.redirectUri}</code>
                </li>
              </ul>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {gmail.status === "disconnected" ? (
                <Button asChild size="sm">
                  <a href="/api/integrations/gmail/connect">
                    <PlugZap aria-hidden />
                    Connect Gmail
                  </a>
                </Button>
              ) : (
                <>
                  {gmail.status !== "connected" && (
                    <Button asChild size="sm">
                      <a href={`/api/integrations/gmail/connect${gmail.email ? `?account=${encodeURIComponent(gmail.email)}` : ""}`}>
                        <PlugZap aria-hidden />
                        Reconnect
                      </a>
                    </Button>
                  )}
                  <DisconnectGmail email={gmail.email} />
                </>
              )}
            </div>
          )}
        </>
      )}
    </AppCard>
  );
}
