"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, Download, FlaskConical, Loader2, Mail, Megaphone, Play, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { formatRelative } from "@/lib/format";
import {
  ACTION_LABEL,
  AUTOMATIONS,
  CONTROL_EVERY_MIN,
  OFFLINE_AFTER_MIN,
  automationById,
  type AutomationAction,
  type AutomationInfo,
  type AutomationRequest,
  type AutomationState,
  type AutomationsData,
} from "@/lib/ringly/automations-registry";
import { short } from "@/lib/ringly/view";
import { cn } from "@/lib/utils";
import { useOutreach } from "./store";

/*
 * Outreach → Automations: Ringly's ready-made Apps Script automations, one switch per account.
 * Business OS only asks: each account's own script carries the request out within a few minutes and reports back
 * (apps-script/Automations.gs). Anything that sends email asks for confirmation first.
 */

type Health = { kind: "setup" } | { kind: "offline"; since: string } | { kind: "ok"; at: string };

const isOpen = (r: AutomationRequest) => r.status === "pending" || r.status === "running";
const age = (iso: string | null) => (iso ? (Date.now() - Date.parse(iso)) / 60_000 : Infinity);

const REQ_TONE: Record<AutomationRequest["status"], string> = {
  pending: "text-muted-foreground",
  running: "text-ai",
  done: "text-success",
  failed: "text-destructive",
  expired: "text-muted-foreground",
};
const REQ_LABEL: Record<AutomationRequest["status"], string> = {
  pending: "Waiting",
  running: "Running",
  done: "Done",
  failed: "Failed",
  expired: "Skipped",
};

export function AutomationsTab() {
  const s = useOutreach();
  const [data, setData] = useState<AutomationsData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        setData(await s.api<AutomationsData>("automations"));
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load the automations.");
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [s.api],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // While anything is waiting for an account, look again every 20 seconds.
  const waiting = data?.requests.some(isOpen) ?? false;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void load(true), 20_000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const ask = useCallback(
    async (account: string, automation: string, action: AutomationAction) => {
      try {
        const r = await s.api<AutomationRequest>("automations/request", { account, automation, action });
        setData((d) => (d ? { ...d, requests: [r, ...d.requests.filter((x) => x.id !== r.id)] } : d));
        return { ok: true as const, message: `Sent to ${short(account)}. It'll be carried out within ${CONTROL_EVERY_MIN} minutes.` };
      } catch (e) {
        return { ok: false as const, message: e instanceof Error ? e.message : "That couldn't be sent." };
      }
    },
    [s.api],
  );

  const accounts = useMemo(() => {
    const all = data?.accounts ?? [];
    return s.account === "all" ? all : all.filter((a) => a === s.account);
  }, [data, s.account]);

  const health = useMemo(() => {
    const out: Record<string, Health> = {};
    for (const a of data?.accounts ?? []) {
      const beats = (data?.states ?? [])
        .filter((x) => x.account === a && x.heartbeat)
        .map((x) => x.heartbeat!)
        .sort();
      const last = beats.at(-1);
      out[a] = !last ? { kind: "setup" } : age(last) > OFFLINE_AFTER_MIN ? { kind: "offline", since: last } : { kind: "ok", at: last };
    }
    return out;
  }, [data]);

  if (!data) {
    return error ? (
      <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        {error}
      </p>
    ) : (
      <div className="grid gap-3" aria-busy="true">
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="h-40 animate-pulse rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }

  const notSetUp = data.accounts.filter((a) => health[a]?.kind === "setup");

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Ringly&apos;s ready-made automations run as Google Apps Script in each sending account. Switch them on or off, dry-run them or run them once
          from here. Each account picks up what you ask within {CONTROL_EVERY_MIN} minutes and reports back. Ringly Manager itself never sends.
        </p>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
          Refresh
        </Button>
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <Setup apiBase={s.apiBase} accounts={data.accounts} health={health} open={notSetUp.length > 0} />

      {AUTOMATIONS.map((a) => (
        <AutomationCard key={a.id} info={a} accounts={accounts} data={data} health={health} ask={ask} />
      ))}

      <p className="-mt-2 text-xs text-muted-foreground">
        The morning email and All inboxes run with the sender&apos;s 10-minute check and carry on when sending is off.
      </p>

      <Requests requests={data.requests} />
    </div>
  );
}

function Setup({ apiBase, accounts, health, open }: { apiBase: string; accounts: string[]; health: Record<string, Health>; open: boolean }) {
  return (
    <details open={open} className="group rounded-xl border bg-card">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span className="text-sm font-medium">Set up each account</span>
        <span className="flex flex-wrap gap-1.5">
          {accounts.map((a) => {
            const h = health[a];
            return (
              <span
                key={a}
                className={cn(
                  "inline-flex h-5 items-center rounded-full border px-2 text-[0.7rem]",
                  h?.kind === "ok"
                    ? "border-success/40 text-success"
                    : h?.kind === "offline"
                      ? "border-warning/40 text-warning"
                      : "text-muted-foreground",
                )}
                title={
                  h?.kind === "ok"
                    ? `Checked in ${formatRelative(h.at)}`
                    : h?.kind === "offline"
                      ? `Last checked in ${formatRelative(h.since)}`
                      : "Not set up yet"
                }
              >
                {short(a)}: {h?.kind === "ok" ? "ready" : h?.kind === "offline" ? "not checking in" : "not set up"}
              </span>
            );
          })}
        </span>
      </summary>
      <div className="grid gap-3 border-t px-4 py-4 text-sm">
        <ol className="grid list-decimal gap-1.5 pl-5">
          <li>Download the control file below.</li>
          <li>
            In each sending account, open its Apps Script project (&ldquo;Ringly Outreach System&rdquo;), add a script file called{" "}
            <code className="text-foreground">Automations</code> and paste the file in.
          </li>
          <li>
            Choose <code className="text-foreground">automationsInstall</code> in the Run menu and run it once. Whatever is on now stays on; anything
            that wasn&apos;t installed starts off.
          </li>
          <li>Within {CONTROL_EVERY_MIN} minutes the account shows as ready here.</li>
        </ol>
        <p className="text-xs text-muted-foreground">
          After that, use the switches here rather than the old install functions (running one again would make that automation run twice; this page
          warns you if it happens). <code>automationsUninstall</code> puts everything back as it was.
        </p>
        <div>
          <Button asChild size="sm" variant="outline">
            <a href={`${apiBase}/automations/script`} download="Automations.gs">
              <Download aria-hidden />
              Download Automations.gs
            </a>
          </Button>
        </div>
      </div>
    </details>
  );
}

function AutomationCard({
  info,
  accounts,
  data,
  health,
  ask,
}: {
  info: AutomationInfo;
  accounts: string[];
  data: AutomationsData;
  health: Record<string, Health>;
  ask: (account: string, automation: string, action: AutomationAction) => Promise<{ ok: boolean; message: string }>;
}) {
  return (
    <section className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {info.label}
            {info.sends && (
              <span className="inline-flex h-5 items-center gap-1 rounded-full border border-warning/40 px-2 text-[0.7rem] font-medium text-warning">
                {info.sends === "posts" ? <Megaphone className="size-3" aria-hidden /> : <Mail className="size-3" aria-hidden />}
                {info.sends === "posts" ? "Posts publicly" : "Sends email"}
              </span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground">{info.schedule}</p>
        </div>
      </div>
      <p className="px-4 pt-3 text-sm text-muted-foreground">{info.does}</p>
      <ul className="divide-y px-4 pb-1">
        {accounts.map((acct) => (
          <AccountRow
            key={acct}
            info={info}
            account={acct}
            state={data.states.find((x) => x.account === acct && x.automation === info.id)}
            open={data.requests.filter((r) => r.account === acct && r.automation === info.id && isOpen(r))}
            health={health[acct]}
            ask={ask}
          />
        ))}
      </ul>
    </section>
  );
}

function AccountRow({
  info,
  account,
  state,
  open,
  health,
  ask,
}: {
  info: AutomationInfo;
  account: string;
  state: AutomationState | undefined;
  open: AutomationRequest[];
  health: Health | undefined;
  ask: (account: string, automation: string, action: AutomationAction) => Promise<{ ok: boolean; message: string }>;
}) {
  const [confirm, setConfirm] = useState<null | "enable" | "run_now">(null);
  const [busy, setBusy] = useState(false);
  const toggle = open.find((r) => r.action === "enable" || r.action === "disable");
  const on = toggle ? toggle.action === "enable" : !!state?.on;
  const setUp = health?.kind !== "setup" && !!state;
  const usable = setUp && state!.available;
  const waitingFor = (a: AutomationAction) => open.some((r) => r.action === a);

  async function send(action: AutomationAction) {
    setBusy(true);
    const r = await ask(account, info.id, action);
    setBusy(false);
    if (r.ok) toast.success(r.message);
    else toast.error(r.message);
  }

  let status: React.ReactNode;
  if (!setUp) status = <span className="text-muted-foreground">Not set up</span>;
  else if (!state!.available) status = <span className="text-muted-foreground">Not in this account&apos;s copy</span>;
  else if (toggle) status = <span className="text-ai">{toggle.action === "enable" ? "Turning on…" : "Turning off…"}</span>;
  else status = <span className={on ? "text-success" : "text-muted-foreground"}>{on ? "On" : "Off"}</span>;

  return (
    <li className="grid gap-2 py-3 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium" title={account}>
          {short(account)}
        </p>
        <p className="text-xs">{status}</p>
      </div>
      <div className="min-w-0 text-xs text-muted-foreground">
        {health?.kind === "offline" && (
          <p className="flex items-center gap-1.5 text-warning">
            <CircleAlert className="size-3.5 shrink-0" aria-hidden />
            Hasn&apos;t checked in since {formatRelative(health.since)}; requests will wait.
          </p>
        )}
        {state?.lastError && (
          <p className="flex items-start gap-1.5 text-warning">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="line-clamp-2">{state.lastError}</span>
          </p>
        )}
        {usable &&
          (state!.lastRun ? (
            <p className="truncate" title={state!.lastSummary}>
              Last ran {formatRelative(state!.lastRun)}
              {state!.lastOk === false ? " (failed)" : ""}
              {state!.lastSummary ? `: ${state!.lastSummary}` : ""}
            </p>
          ) : (
            <p>Hasn&apos;t run since it was set up.</p>
          ))}
        {open
          .filter((r) => r.action === "dry_run" || r.action === "run_now")
          .map((r) => (
            <p key={r.id} className="flex items-center gap-1.5 text-ai">
              <Loader2 className="size-3 animate-spin" aria-hidden />
              {ACTION_LABEL[r.action as AutomationAction]} {r.status === "running" ? "running" : "waiting for the account"}…
            </p>
          ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="mr-1 inline-flex items-center gap-2 text-xs text-muted-foreground">
          <Switch
            checked={on}
            disabled={!usable || busy || !!toggle}
            aria-label={`${info.label} for ${short(account)}`}
            onCheckedChange={(v) => {
              if (v && info.sends) setConfirm("enable");
              else void send(v ? "enable" : "disable");
            }}
          />
          {on ? "On" : "Off"}
        </label>
        <Button
          size="sm"
          variant="outline"
          disabled={!usable || busy || waitingFor("dry_run")}
          onClick={() => void send("dry_run")}
          title={info.dryRun}
        >
          <FlaskConical aria-hidden />
          Dry run
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!usable || busy || !on || waitingFor("run_now")}
          onClick={() => setConfirm("run_now")}
          title={on ? info.runNow : "Turn it on first"}
        >
          <Play aria-hidden />
          Run now
        </Button>
      </div>
      <ConfirmAction
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm === "enable"
            ? `Turn on ${info.label.toLowerCase()} for ${short(account)}?`
            : `Run ${info.label.toLowerCase()} for ${short(account)} now?`
        }
        description={
          <span className="grid gap-2">
            <span>{confirm === "enable" ? info.does : info.runNow}</span>
            {info.sends === "email" && <span className="text-foreground">This sends real emails from {account}.</span>}
            {info.sends === "posts" && confirm === "enable" && (
              <span className="text-foreground">Posts go out publicly on Ringly&apos;s Facebook Page and Instagram at their times.</span>
            )}
          </span>
        }
        confirmLabel={confirm === "enable" ? "Turn on" : "Run now"}
        destructive={false}
        action={async () => {
          const r = await ask(account, info.id, confirm === "enable" ? "enable" : "run_now");
          setConfirm(null);
          return r;
        }}
      />
    </li>
  );
}

function Requests({ requests }: { requests: AutomationRequest[] }) {
  if (!requests.length) return null;
  return (
    <section aria-labelledby="auto-requests" className="grid gap-2">
      <h3 id="auto-requests" className="text-sm font-semibold">
        Recent requests
      </h3>
      <ul className="divide-y rounded-xl border bg-card">
        {[...requests]
          .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
          .slice(0, 25)
          .map((r) => (
            <li key={r.id} className="px-4 py-2.5 text-sm">
              <details className="group">
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-2">
                  <span className="min-w-0">
                    {ACTION_LABEL[r.action as AutomationAction] ?? r.action}{" "}
                    <span className="text-muted-foreground">
                      {automationById.get(r.automation as never)?.label ?? r.automation} · {short(r.account)}
                    </span>
                  </span>
                  <span className="flex items-baseline gap-3 text-xs">
                    <span className={REQ_TONE[r.status]}>{REQ_LABEL[r.status]}</span>
                    <span className="text-muted-foreground">{formatRelative(r.finishedAt ?? r.requestedAt)}</span>
                  </span>
                </summary>
                {r.output ? (
                  <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted/50 p-2.5 font-mono text-xs whitespace-pre-wrap">{r.output}</pre>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">{isOpen(r) ? "Waiting for the account to pick this up." : "No output."}</p>
                )}
              </details>
            </li>
          ))}
      </ul>
    </section>
  );
}
