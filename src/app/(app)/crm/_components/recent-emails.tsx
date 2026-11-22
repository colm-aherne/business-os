import Link from "next/link";
import { CircleAlert, ExternalLink, Mail } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireBusiness } from "@/lib/auth/dal";
import { formatRelative } from "@/lib/format";
import { GmailError, gmailLink, type MessageSummary } from "@/lib/integrations/gmail";
import { getGmailConnection, gmailFor, gmailUsable } from "@/lib/integrations/gmail-account";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

/** The latest emails to or from a contact, read live from the owner's Gmail (nothing is copied into Business OS). */
export async function RecentEmails({ email, name }: { email: string | null; name: string }) {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const conn = await getGmailConnection(supabase, business.id).catch(() => null);

  let body: React.ReactNode;
  let link: string | null = null;
  if (!conn || !gmailUsable(conn)) {
    body = (
      <p className="text-sm text-muted-foreground">
        <Link href="/applications" className="text-foreground hover:underline">
          Connect Gmail
        </Link>{" "}
        to see your emails with {name} here.
      </p>
    );
  } else if (!email) {
    body = <p className="text-sm text-muted-foreground">Add an email address to see your emails with {name}.</p>;
  } else {
    let messages: MessageSummary[] | null = null;
    let error: string | null = null;
    try {
      messages = await gmailFor(supabase, business.id).search(`from:${email} OR to:${email}`, 5);
    } catch (e) {
      error = e instanceof GmailError ? e.message : "Gmail couldn't be read right now.";
    }
    link = gmailLink(conn.email, null).replace(/#drafts$/, `#search/${encodeURIComponent(email)}`);
    body = error ? (
      <p className="flex items-start gap-2 text-sm text-warning">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {error}
      </p>
    ) : !messages?.length ? (
      <p className="text-sm text-muted-foreground">No emails with {email} in Gmail.</p>
    ) : (
      <ul className="grid gap-3">
        {messages.map((m) => {
          const fromThem = m.from.email === email.toLowerCase();
          return (
            <li key={m.id} className="min-w-0">
              <a href={gmailLink(conn.email, m.threadId)} target="_blank" rel="noreferrer" className="group block">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("truncate text-sm group-hover:underline", m.unread && "font-semibold")}>{m.subject}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatRelative(m.date)}</span>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  <span className="text-foreground/80">{fromThem ? "From them" : "From you"}</span> · {m.snippet}
                </p>
              </a>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="size-4 text-muted-foreground" aria-hidden />
          Email
        </CardTitle>
        {link && (
          <a href={link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            Open in Gmail
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}

export function RecentEmailsSkeleton() {
  return <Skeleton className="h-40 rounded-xl" />;
}
