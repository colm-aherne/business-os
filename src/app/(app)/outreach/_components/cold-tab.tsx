"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Flame, Link2, Loader2, Mail, RefreshCw, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { SAMPLE_LEADS, SEQUENCES, checkScript, render, type Offer } from "@/lib/ringly/cold-scripts";
import type { ColdOverview, ColdSenderView } from "@/lib/ringly/cold-sender";
import { fmtDT } from "@/lib/ringly/view";
import { cn } from "@/lib/utils";
import { useOutreach } from "./store";

const OFFER_LABEL: Record<Offer, string> = { receptionist: "Receptionist (clinics, trades)", dental: "Dental plan recovery", ads: "Meta and Google ads" };
const STATUS_LABEL: Record<string, string> = {
  active: "In sequence",
  done: "Sequence finished",
  replied: "Replied",
  interested: "Interested",
  not_interested: "Not interested",
  bounced: "Bounced",
  stopped: "Stopped",
};
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 1000) / 10}%` : "–");

function useCold() {
  const { api } = useOutreach();
  const [data, setData] = useState<ColdOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api<ColdOverview>("cold"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  const change = async (path: string, body: unknown, ok?: string) => {
    try {
      const next = await api<ColdOverview | { ok: true }>(path, body);
      if ("senders" in next) setData(next);
      if (ok) toast.success(ok);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return { data, error, loading, load, change };
}

/** The Zoho sending tab: who's sending, how warm each mailbox is, what's left in Master Leads and what's working. */
export function ColdTab() {
  const { data, error, loading, load, change } = useCold();

  if (!data) {
    return error ? (
      <p className="flex items-center gap-2 text-sm text-destructive">
        <CircleAlert className="size-4" aria-hidden />
        {error}
      </p>
    ) : (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden />
        Loading the Zoho senders…
      </p>
    );
  }

  const on = data.senders.filter((s) => s.sendingOn);
  const totals = data.senders.reduce(
    (t, s) => ({ sent: t.sent + s.totals.sent, replied: t.replied + s.totals.replied, interested: t.interested + s.totals.interested, today: t.today + s.sentToday, cap: t.cap + (s.sendingOn ? s.capToday : 0) }),
    { sent: 0, replied: 0, interested: 0, today: 0, cap: 0 },
  );
  const daysLeft = data.freeLeads !== null && totals.cap ? Math.floor(data.freeLeads / totals.cap) : null;

  return (
    <div className="grid gap-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Sent today" value={`${totals.today}`} sub={totals.cap ? `of ${totals.cap} allowed today` : "no sender switched on"} />
        <Stat label="Reply rate" value={pct(totals.replied, totals.sent)} sub={`${totals.replied} replies from ${totals.sent} businesses`} />
        <Stat label="Interested" value={`${totals.interested}`} sub={pct(totals.interested, totals.sent) + " of businesses emailed"} tone={totals.interested ? "good" : undefined} />
        <Stat
          label="Free leads"
          value={data.freeLeads === null ? "?" : `${data.freeLeads}`}
          sub={data.freeLeadsError ?? (daysLeft !== null ? `about ${daysLeft} sending days left` : "rows in Master Leads nobody has emailed")}
          tone={data.freeLeads !== null && daysLeft !== null && daysLeft < 5 ? "warn" : undefined}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Zoho senders (ringly.ie)</CardTitle>
            <CardDescription className="mt-1 max-w-2xl">
              Ringly Manager sends from these itself, one email at a time, weekdays 09:30–16:30
              {data.inWindow ? " (sending now)" : " (outside the window now)"}. New mailboxes warm up: 5 a day in week one, 10 in week two, 15 in week three,
              then their own limit. Replies stop the sequence and show in the Inbox.
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
              Refresh
            </Button>
            <Button asChild size="sm">
              <a href="/api/integrations/zoho/connect?purpose=send">
                <Link2 aria-hidden />
                Connect a Zoho sender
              </a>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {data.senders.length === 0 ? (
            <AddSenderSteps />
          ) : (
            <ul className="divide-y rounded-lg border">
              {data.senders.map((s) => (
                <SenderRow key={s.email} s={s} change={change} />
              ))}
            </ul>
          )}
          {data.senders.length > 0 && on.length === 0 && (
            <p className="mt-3 text-sm text-muted-foreground">Every sender is switched off, so nothing is being sent.</p>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What&apos;s working, by offer</CardTitle>
            <CardDescription>Judge scripts by interested replies, not opens.</CardDescription>
          </CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="pb-2 font-normal">Offer</th>
                  <th className="pb-2 text-right font-normal">Sent</th>
                  <th className="pb-2 text-right font-normal">Replied</th>
                  <th className="pb-2 text-right font-normal">Interested</th>
                  <th className="pb-2 text-right font-normal">Bounced</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.byOffer.map((o) => (
                  <tr key={o.offer}>
                    <td className="py-2">{OFFER_LABEL[o.offer]}</td>
                    <td className="py-2 text-right font-mono">{o.sent}</td>
                    <td className="py-2 text-right font-mono">
                      {o.replied} <span className="text-muted-foreground">({pct(o.replied, o.sent)})</span>
                    </td>
                    <td className="py-2 text-right font-mono">{o.interested}</td>
                    <td className={cn("py-2 text-right font-mono", o.sent >= 10 && o.bounced / o.sent > 0.03 && "text-warning")}>{o.bounced}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Which email got the reply</CardTitle>
            <CardDescription>Step 2 goes on day 3, step 3 (closing the loop) on day 10, both in the same thread.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {data.byStep.map((st) => (
              <div key={st.step} className="grid gap-1">
                <div className="flex justify-between text-sm">
                  <span>{["First email", "Step 2: the idea", "Step 3: closing the loop"][st.step - 1]}</span>
                  <span className="font-mono text-muted-foreground">
                    {st.replies} replies / {st.sent} sent ({pct(st.replies, st.sent)})
                  </span>
                </div>
                <Progress value={st.sent ? Math.min(100, (st.replies / st.sent) * 1000) : 0} aria-label={`Step ${st.step} reply rate`} />
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Bars are scaled so a 10% reply rate fills them.</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Latest</CardTitle>
          <CardDescription>The last 25 businesses emailed or replying.</CardDescription>
        </CardHeader>
        <CardContent>
          {data.recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing sent from Zoho yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {data.recent.map((r) => (
                <li key={r.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{r.business}</span> <span className="text-muted-foreground">{r.email}</span>
                    {r.snippet && <span className="block truncate text-xs text-muted-foreground">“{r.snippet}”</span>}
                  </span>
                  <Badge variant={r.status === "interested" ? "default" : "outline"} className={cn(r.status === "bounced" && "text-destructive")}>
                    {STATUS_LABEL[r.status] ?? r.status}
                    {r.status === "active" ? ` · step ${r.step}` : ""}
                  </Badge>
                  <span className="w-36 text-right text-xs text-muted-foreground">{fmtDT(r.at)}</span>
                  {r.status === "active" && (
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => void change("cold/stop", { email: r.email }, `No more follow-ups to ${r.business}.`).then(load)}>
                      Stop follow-ups
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <SequencePreview />
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "good" | "warn" }) {
  return (
    <div className="rounded-xl border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tracking-tight", tone === "good" && "text-success", tone === "warn" && "text-warning")}>{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function SenderRow({ s, change }: { s: ColdSenderView; change: (path: string, body: unknown, ok?: string) => Promise<void> }) {
  const [cap, setCap] = useState(String(s.dailyCap));
  const [name, setName] = useState(s.displayName);
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState(false);
  const { api } = useOutreach();
  const ready = s.connected && s.canSend;
  const sendTest = async () => {
    setTesting(true);
    try {
      const r = await api<{ ok: true; message: string }>("cold/test", { email: s.email, to: testTo });
      toast.success(r.message, { duration: 15000 });
    } catch (e) {
      toast.error((e as Error).message, { duration: 15000 });
    } finally {
      setTesting(false);
    }
  };
  const warming = s.warmupDay <= 21;
  return (
    <li className="grid gap-3 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        {ready ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <CircleAlert className="size-4 text-destructive" aria-hidden />}
        <div className="min-w-0 flex-1">
          <p className="font-medium break-all">{s.email}</p>
          <p className="text-xs text-muted-foreground">
            {!s.connected
              ? (s.lastError ?? "Not connected: connect it again.")
              : !s.canSend
                ? "Connected for the Inbox only: connect it again as a sender to allow sending."
                : s.pausedReason
                  ? s.pausedReason
                  : s.sendingOn
                    ? `Sending: ${s.sentToday} of ${s.capToday} today`
                    : "Switched off"}
          </p>
        </div>
        {warming && (
          <Badge variant="outline" className="gap-1">
            <Flame className="size-3" aria-hidden />
            Warm-up day {s.warmupDay} of 21
          </Badge>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={s.sendingOn}
            disabled={!ready}
            onCheckedChange={(v) => void change("cold/sender", { email: s.email, sendingOn: v }, v ? `${s.email} will start sending in the next window.` : `${s.email} is switched off.`)}
            aria-label={`Send cold email from ${s.email}`}
          />
          {s.sendingOn ? "On" : "Off"}
        </label>
      </div>
      <div className="grid gap-1">
        <Progress value={s.capToday ? (s.sentToday / s.capToday) * 100 : 0} aria-label={`${s.email} sent today`} />
      </div>
      {ready && (
        <form
          className="flex flex-wrap items-end gap-2 rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground"
          onSubmit={(e) => {
            e.preventDefault();
            void sendTest();
          }}
        >
          <p className="basis-full">
            {s.totals.sent === 0 ? <strong className="text-foreground">Do this before switching it on: </strong> : null}
            send the first email and its follow-up to one of your own addresses outside ringly.ie (e.g. your Gmail), to check Zoho lets this mailbox send and that the emails land in the inbox, not spam.
          </p>
          <label className="grid gap-1">
            Send a test to
            <Input type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} className="h-8 w-56" placeholder="your Gmail address" required />
          </label>
          <Button type="submit" size="sm" variant="outline" className="h-8" disabled={testing}>
            {testing ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />}
            Send a test
          </Button>
        </form>
      )}
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2 text-xs text-muted-foreground">
        <span>
          <span className="font-mono text-foreground">{s.totals.sent}</span> emailed
        </span>
        <span>
          <span className="font-mono text-foreground">{s.totals.replied}</span> replied ({pct(s.totals.replied, s.totals.sent)})
        </span>
        <span>
          <span className="font-mono text-foreground">{s.totals.interested}</span> interested
        </span>
        <span className={cn(s.totals.sent >= 10 && s.totals.bounced / s.totals.sent > 0.03 && "text-warning")}>
          <span className="font-mono">{s.totals.bounced}</span> bounced
        </span>
        <span>
          <span className="font-mono text-foreground">{s.totals.followUpsDue}</span> follow-ups due
        </span>
        <form
          className="ml-auto flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void change("cold/sender", { email: s.email, dailyCap: Number(cap), displayName: name }, "Saved.");
          }}
        >
          <label className="grid gap-1">
            Signs as
            <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 w-36" maxLength={80} />
          </label>
          <label className="grid gap-1">
            Limit a day (after warm-up)
            <Input type="number" min={1} max={40} value={cap} onChange={(e) => setCap(e.target.value)} className="h-8 w-20" />
          </label>
          <Button type="submit" size="sm" variant="outline" className="h-8">
            Save
          </Button>
          <ConfirmAction
            trigger={
              <Button type="button" size="sm" variant="ghost" className="h-8 text-muted-foreground hover:text-destructive" aria-label={`Remove ${s.email} as a sender`}>
                <Trash2 aria-hidden />
              </Button>
            }
            title={`Stop using ${s.email} as a sender?`}
            description="It stops sending and comes off this list. Its history stays, and the mailbox stays in the Inbox."
            confirmLabel="Remove"
            action={async () => {
              await change("cold/remove", { email: s.email }, `${s.email} removed.`);
            }}
          />
        </form>
      </div>
    </li>
  );
}

function AddSenderSteps() {
  return (
    <div className="grid gap-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <Mail className="size-4" aria-hidden />
        No Zoho senders yet. To add one:
      </p>
      <ol className="grid list-decimal gap-1.5 pl-5 text-muted-foreground">
        <li>
          In Zoho Mail Admin (mailadmin.zoho.eu) signed in as info@ringly.ie, add a user, e.g. <span className="font-mono">colm.a@ringly.ie</span>. The free plan
          allows 5 users in all.
        </li>
        <li>Sign in to Zoho as that new user in this browser (or a private window), and send and receive a couple of normal emails from it.</li>
        <li>
          In that user&apos;s Zoho Mail settings, set the display name (e.g. Colm Aherne): that&apos;s the name people see the email come from.
        </li>
        <li>Click <strong>Connect a Zoho sender</strong> above and allow everything on Zoho&apos;s screen.</li>
        <li>
          It arrives switched off. Press <strong>Send a test</strong> on it with your Gmail address (not a ringly.ie one) and check both test emails arrive, and not in spam. Then switch it on, and it
          starts at 5 emails a day.
        </li>
      </ol>
      <p className="text-xs text-muted-foreground">
        These send from ringly.ie itself, so keep volumes low: bounces and spam reports affect every ringly.ie mailbox and the website form.
      </p>
    </div>
  );
}

/** The v7 sequence as a sample lead would get it, with the checks each email passes or fails. */
export function SequencePreview() {
  const [offer, setOffer] = useState<Offer>("receptionist");
  const steps = SEQUENCES[offer];
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle className="text-base">The Zoho sequence (v7)</CardTitle>
          <CardDescription className="mt-1 max-w-2xl">
            Three short emails. Written 7 Dec from what got Ringly interested replies (short &ldquo;Missed calls at&rdquo; emails to clinics) and cold email
            research: under 80 words, one question, no links or prices, then a polite last email.
          </CardDescription>
        </div>
        <div role="tablist" className="flex gap-1 rounded-lg border p-1">
          {(Object.keys(SEQUENCES) as Offer[]).map((o) => (
            <button
              key={o}
              role="tab"
              type="button"
              aria-selected={offer === o}
              onClick={() => setOffer(o)}
              className={cn("rounded-md px-2.5 py-1 text-xs text-muted-foreground", offer === o && "bg-muted font-medium text-foreground")}
            >
              {OFFER_LABEL[o]}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-3">
        {steps.map((st) => {
          const out = render(st, SAMPLE_LEADS[offer], "Colm Aherne");
          const c = checkScript(out.subject, out.body, st.step);
          return (
            <div key={st.step} className="flex flex-col rounded-lg border">
              <div className="flex items-center justify-between border-b px-3 py-2 text-xs">
                <span className="font-medium">{st.step === 1 ? "Day 0: first email" : st.step === 2 ? "Day 3: reply in thread" : "Day 10: closing the loop"}</span>
                <span className={cn("font-mono", c.ok ? "text-success" : "text-warning")}>{c.words} words</span>
              </div>
              <div className="flex-1 px-3 py-2">
                <p className="text-xs text-muted-foreground">Subject: {out.subject || `Re: ${render(steps[0], SAMPLE_LEADS[offer], "Colm").subject}`}</p>
                <pre className="mt-2 font-sans text-sm whitespace-pre-wrap">{out.body}</pre>
              </div>
              <div className="border-t px-3 py-2 text-xs">
                {c.ok ? (
                  <span className="flex items-center gap-1.5 text-success">
                    <CheckCircle2 className="size-3.5" aria-hidden />
                    Short, one question, no links, no spammy words
                  </span>
                ) : (
                  <ul className="grid gap-0.5 text-warning">
                    {c.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
