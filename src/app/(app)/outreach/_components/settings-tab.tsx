"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { Settings } from "@/lib/ringly/ported";
import {
  DAYS,
  accountOff,
  capOf,
  checkSettings,
  fmtDT,
  hhmm,
  perDayNote,
  sentOf,
  teamOf,
  toMin,
  windowText,
} from "@/lib/ringly/view";
import { useOutreach } from "./store";

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/**
 * One set of settings for every sending account, kept in the "Ringly Settings" tab of Master Leads, so a saved
 * change reaches every Apps Script copy within about 2 minutes. Ported from the dashboard's Settings tab.
 */
export function SettingsTab() {
  const { all, saveSettings } = useOutreach();
  const st = all?.team.settings;
  const [v, setV] = useState<Settings | null>(st ? clone(st.values) : null);
  const [rev, setRev] = useState(st?.rev ?? "");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  // Take fresh settings from a reload, unless there are unsaved changes.
  useEffect(() => {
    if (st && !dirty) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setV(clone(st.values));
      setRev(st.rev);
    }
  }, [st, dirty]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!all || !st || !v) return null;
  const d = st.defaults;
  const mx = st.maxPerDay;
  const team = teamOf(v);

  const change = (next: Settings) => {
    setV(next);
    setDirty(true);
  };
  const set = <K extends keyof Settings>(k: K, val: Settings[K]) => change({ ...v, [k]: val });
  const setAcc = (e: string, patch: Partial<Settings["accounts"][string]>) =>
    change({ ...v, accounts: { ...v.accounts, [e]: { ...v.accounts[e], ...patch } } });

  const def = ({ k, show }: { k: keyof Settings; show?: (x: never) => string }) =>
    String(v[k]) !== String(d[k]) ? (
      <button type="button" className="w-fit text-xs text-ai hover:underline" onClick={() => set(k, clone(d[k]))}>
        Default: {show ? show(d[k] as never) : String(d[k])}
      </button>
    ) : null;

  const num = ({ k, label, min, max, unit, help, step }: { k: NumKey; label: string; min: number; max: number; unit?: string; help?: string; step?: number }) => (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={`s-${k}`}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={`s-${k}`}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step ?? 1}
          value={String(v[k] ?? "")}
          onChange={(e) => set(k, (e.target.value === "" ? "" : Number(e.target.value)) as never)}
          onBlur={(e) => {
            if (e.target.value === "") return;
            const n = Number(e.target.value);
            if (n < min || n > max) set(k, Math.min(max, Math.max(min, n)) as never);
          }}
          className="w-28"
        />
        {unit && <span className="text-xs whitespace-nowrap text-muted-foreground">{unit}</span>}
      </div>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      {def({ k: k })}
    </div>
  );

  const time = ({ k, label, help }: { k: "start" | "end" | "digestAt"; label: string; help?: string }) => (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={`s-${k}`}>{label}</Label>
      <Input
        id={`s-${k}`}
        type="time"
        step={300}
        value={hhmm(v[k])}
        onChange={(e) => {
          const m = toMin(e.target.value);
          if (m !== null) set(k, m);
        }}
        className="w-32"
      />
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      {def({ k: k, show: (x: number) => hhmm(x) })}
    </div>
  );

  const toggle = ({ k, label }: { k: BoolKey; label: string }) => (
    <label className="flex items-center gap-2.5 text-sm">
      <Switch checked={v[k]} onCheckedChange={(c) => set(k, c)} aria-label={label} />
      {v[k] ? "On" : "Off"}
    </label>
  );

  async function save() {
    const bad = checkSettings(v!, mx);
    if (bad) {
      toast.error(bad);
      return;
    }
    setSaving(true);
    const saved = await saveSettings(v!, rev);
    setSaving(false);
    if (saved) {
      setDirty(false);
      setV(clone(saved.values));
      setRev(saved.rev);
    }
  }

  return (
    <div className="grid gap-4 pb-20">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted-foreground">
          One set of settings for every sending account. They&apos;re kept in the Ringly Settings tab of the Master Leads sheet, so a change
          saved here reaches every account within about 2 minutes.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            change(clone(d));
            toast.message("Defaults filled in. Save to keep them.");
          }}
        >
          Restore defaults
        </Button>
      </div>
      {st.error && <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">{st.error}</p>}

      <Card>
        <CardHeader className="flex flex-row items-baseline justify-between">
          <CardTitle className="text-base">Sending accounts</CardTitle>
          <span className="text-xs text-muted-foreground">{st.senders.length} Gmail accounts</span>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="grid gap-3 md:grid-cols-2">
            {st.senders.map((e, i) => {
              const a = v.accounts[e];
              if (!a) return null;
              const note = perDayNote(a.perDay, v);
              return (
                <div key={e} className={cn("grid gap-3 rounded-lg border p-4", accountOff(a) && "bg-muted/40")}>
                  <p className="font-medium break-all">{e}</p>
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label={`How ${e} sets its daily amount`}>
                    {(
                      [
                        ["fixed", "Fixed amount"],
                        ["auto", "Automatic"],
                        ["off", "Off"],
                      ] as const
                    ).map(([m, l]) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={a.mode === m}
                        onClick={() => setAcc(e, { mode: m, ...(m === "fixed" && !Number(a.perDay) ? { perDay: d.accounts[e]?.perDay || 25 } : {}) })}
                        className={cn(
                          "rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:border-foreground/30",
                          a.mode === m && "border-foreground bg-foreground text-background",
                        )}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  {a.mode === "fixed" ? (
                    <div className="grid gap-1.5">
                      <Label htmlFor={`pd-${i}`}>Emails a day</Label>
                      <div className="grid grid-cols-[1fr_5.5rem] items-center gap-3">
                        <input
                          type="range"
                          min={0}
                          max={mx}
                          value={a.perDay}
                          onChange={(x) => setAcc(e, { perDay: Number(x.target.value) })}
                          aria-label={`Emails a day from ${e}`}
                          className="accent-[var(--ai)]"
                        />
                        <Input id={`pd-${i}`} type="number" min={0} max={mx} value={a.perDay} onChange={(x) => setAcc(e, { perDay: Number(x.target.value) })} />
                      </div>
                      <p className={cn("text-xs", note[0] === "warn" ? "text-warning" : "text-muted-foreground")}>{note[1]}</p>
                    </div>
                  ) : a.mode === "auto" ? (
                    <p className="text-xs text-muted-foreground">
                      Sets its own amount every morning from how its emails did: starts at {v.capStart}, adds {v.capStep} after each healthy day
                      up to {v.capMax}, and halves after a Gmail refusal or too many bounces.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Sends no outreach and drafts no new leads until you turn it back on. Replies still sync, and the auto-reply bot still
                      answers.
                    </p>
                  )}
                  {a.mode !== "off" && (
                    <div className="grid gap-1.5">
                      <Label htmlFor={`fu-${i}`}>
                        Follow-ups a day <span className="font-normal text-muted-foreground">(part of the day&apos;s emails, 0 = off)</span>
                      </Label>
                      <Input id={`fu-${i}`} type="number" min={0} max={40} value={a.followUps} onChange={(x) => setAcc(e, { followUps: Number(x.target.value) })} className="w-28" />
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Today: {sentOf(all.team, e)} of {capOf(all.team, e)} sent from this account. A saved change applies from its next 10-minute run.
                  </p>
                </div>
              );
            })}
          </div>
          <SameForAll max={mx} initial={v.accounts[st.senders[0]]?.perDay ?? 25} onApply={(n) => {
            const accounts = Object.fromEntries(Object.entries(v.accounts).map(([e, a]) => [e, { ...a, mode: "fixed" as const, perDay: n }]));
            change({ ...v, accounts });
            toast.message(`Every account set to ${n} a day. Save to keep it.`);
          }} />
          <p className="border-t pt-3 text-sm">
            <b className="text-lg tabular-nums">{team.fixed}</b> emails a day from all accounts together
            {team.auto ? `, plus ${team.auto} on automatic` : ""}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-baseline justify-between">
          <CardTitle className="text-base">When to send</CardTitle>
          <span className="text-xs text-muted-foreground">{v.days.length ? windowText(v) : "No sending days picked: nothing will send"}</span>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-1.5">
            <Label>Days</Label>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sending days">
              {DAYS.map((x, i) => {
                const n = i + 1;
                const on = v.days.includes(n);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("days", on ? v.days.filter((y) => y !== n) : [...v.days, n].sort())}
                    className={cn("rounded-full border px-3 py-1 text-xs font-medium hover:border-foreground/30", on && "border-foreground bg-foreground text-background")}
                  >
                    {x}
                  </button>
                );
              })}
            </div>
            {def({ k: "days", show: () => "every day" })}
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {time({ k: "start", label: "Start sending", help: "Irish time" })}
            {time({ k: "end", label: "Stop sending" })}
            {num({ k: "gapMin", label: "Shortest gap between emails", min: 5, max: 180, unit: "seconds" })}
            {num({ k: "gapMax", label: "Longest gap between emails", min: 5, max: 180, unit: "seconds", help: "Each gap is picked at random in between, so sending looks human." })}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Follow-ups</CardTitle>
            <CardDescription>How many is set per account above.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-5 sm:grid-cols-2">
            {num({ k: "followUpAfter", label: "Wait before following up", min: 1, max: 30, unit: "days", help: "One follow-up, in the same thread, to people who haven't replied." })}
            {num({ k: "followUpWithin", label: "Only follow up emails sent in the last", min: 2, max: 60, unit: "days" })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lead drafting</CardTitle>
          </CardHeader>
          <CardContent>
            {num({ k: "tradePerDay", label: "Drafts made each morning from Master Leads", min: 0, max: mx, unit: "per account", help: "Never more than that account's amount for the day." })}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Automatic limit</CardTitle>
          <CardDescription>For accounts set to Automatic.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {num({ k: "capStart", label: "First day of a new address", min: 1, max: mx, unit: "emails" })}
            {num({ k: "capStep", label: "Added after each healthy day", min: 0, max: 20, unit: "emails" })}
            {num({ k: "capMin", label: "Never cut below", min: 0, max: mx, unit: "emails" })}
            {num({ k: "capMax", label: "Never above", min: 1, max: mx, unit: "emails" })}
          </div>
          <h3 className="text-sm font-medium">Safety rules (last 7 days)</h3>
          <div className="grid gap-5 sm:grid-cols-3">
            {num({ k: "bounceCut", label: "Halve the limit when bounces are over", min: 1, max: 50, unit: "%", step: 0.5, help: "Accounts on a fixed amount aren't changed by these rules." })}
            {num({ k: "bounceHold", label: "Stop growing when bounces are over", min: 0.5, max: 50, unit: "%", step: 0.5 })}
            {num({ k: "noHold", label: "Stop growing when no-thanks are over", min: 1, max: 100, unit: "%", help: "Only once 20+ were sent." })}
          </div>
          <p className="text-xs text-muted-foreground">A Gmail sending-limit refusal always stops that account for the rest of the day. Automatic accounts are also halved the next day.</p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Lead finder</CardTitle>
            {toggle({ k: "finderOn", label: "Lead finder" })}
          </CardHeader>
          <CardContent className="grid gap-4">
            {num({ k: "finderPerDay", label: "New leads with an email, per day", min: 0, max: 400, unit: "all accounts" })}
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={v.finderIreland} onCheckedChange={(c) => set("finderIreland", c)} aria-label="Look in Ireland" />
                Ireland
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={v.finderUK} onCheckedChange={(c) => set("finderUK", c)} aria-label="Look in the UK" />
                UK
              </label>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Auto-reply bot</CardTitle>
            {toggle({ k: "autoReplyOn", label: "Auto-reply bot" })}
          </CardHeader>
          <CardContent className="grid gap-4">
            {num({ k: "autoReplyDelay", label: "Answer after", min: 0, max: 120, unit: "seconds", help: "Counted from when their reply arrived." })}
            {num({ k: "autoReplyPerDay", label: "Most answers a day", min: 0, max: 100, unit: "per account" })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base">Morning email</CardTitle>
            {toggle({ k: "digestOn", label: "Morning email" })}
          </CardHeader>
          <CardContent>
            {time({ k: "digestAt", label: "Send it after", help: "Yesterday's numbers and what needs you today. Goes to the main inbox." })}
          </CardContent>
        </Card>
      </div>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>{st.updated ? `Last saved ${fmtDT(st.updated)}${st.updatedBy ? ` from ${st.updatedBy}` : ""}` : "Not saved yet: these are the defaults from the code."}</span>
        <a href={st.sheetUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ai hover:underline">
          Master Leads sheet
          <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>

      {dirty && (
        <div className="sticky bottom-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-popover px-4 py-3 shadow-lg" role="region" aria-label="Unsaved settings">
          <span className="text-sm font-medium">Unsaved changes</span>
          <div className="flex gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDirty(false);
                setV(clone(st.values));
              }}
            >
              Discard
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 className="animate-spin" aria-hidden />}
              Save settings
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function SameForAll({ max, initial, onApply }: { max: number; initial: number; onApply: (n: number) => void }) {
  const [n, setN] = useState(String(initial));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor="set-all-n" className="font-normal text-muted-foreground">
        Same amount for every account
      </Label>
      <Input id="set-all-n" type="number" min={0} max={max} value={n} onChange={(e) => setN(e.target.value)} className="w-24" />
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          const x = Number(n);
          if (!(x >= 0 && x <= max)) {
            toast.error(`Pick 0 to ${max}.`);
            return;
          }
          onApply(x);
        }}
      >
        Apply to all
      </Button>
    </div>
  );
}
