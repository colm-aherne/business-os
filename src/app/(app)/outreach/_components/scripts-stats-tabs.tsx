"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SENDER_NAME, SENDER_PHONE } from "@/lib/ringly/config";
import {
  FILL_INS,
  dailySeries,
  day,
  fillScript,
  groupStats,
  pct,
  scriptVars,
  short,
  withPhone,
  type Lead,
  type OutreachRow,
  type StatGroup,
  type Template,
} from "@/lib/ringly/view";
import { useOutreach } from "./store";
import { DayBars } from "./ui";

const SAMPLE: Partial<Lead> = {
  business: "Sample Dental",
  niche: "Dental",
  location: "Galway",
  name: "Dr Walsh",
  email: "info@sampledental.ie",
  hook: "I noticed appointments on your site are booked by phone only.",
};

export function ScriptsTab() {
  const { data, all } = useOutreach();
  if (!data || !all) return null;
  if (!data.templates.length) {
    return <EmptyState icon={FileText} title="No scripts loaded" description="This account's scripts couldn't be loaded. Pick another account, or refresh." />;
  }
  // Remount the editor when the account or saved version changes, so the form starts from what's saved.
  return <ScriptEditor key={`${data.tplAccount}-${data.templatesRev}`} templates={data.templates} rev={data.templatesRev} account={data.tplAccount} leads={data.leads} niche={all.team.niche} />;
}

function ScriptEditor({
  templates,
  rev,
  account,
  leads,
  niche,
}: {
  templates: Template[];
  rev: string;
  account: string;
  leads: Lead[];
  niche: Record<string, string[]>;
}) {
  const { saveScript } = useOutreach();
  const [id, setId] = useState(templates[0].id);
  const current = templates.find((t) => t.id === id) ?? templates[0];
  const [draft, setDraft] = useState<Template>(current);
  const [sample, setSample] = useState(-1);
  const [saving, setSaving] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const samples = leads.slice(0, 25);
  const lead = samples[sample] ?? SAMPLE;
  const vars = scriptVars(niche, lead, SENDER_NAME, SENDER_PHONE);
  const dirty = draft.name !== current.name || draft.subject !== current.subject || draft.body !== current.body;

  function pick(nextId: string) {
    const t = templates.find((x) => x.id === nextId);
    if (!t) return;
    setId(nextId);
    setDraft(t);
  }

  function insert(token: string) {
    const el = bodyRef.current;
    if (!el) return;
    const a = el.selectionStart;
    const z = el.selectionEnd;
    const body = draft.body.slice(0, a) + token + draft.body.slice(z);
    setDraft({ ...draft, body });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(a + token.length, a + token.length);
    });
  }

  return (
    <div className="grid gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Scripts for <b className="text-foreground">{short(account)}</b>. Saving changes this account only; pick another account at the top to
        edit its copy. New leads are split evenly between the classic scripts (1 to 5) and the offer scripts (6 to 8). Saved changes are used
        from the next morning&apos;s run.
      </p>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="grid gap-4">
            <FormField id="tpl-pick" label="Script">
              {(p) => (
                <NativeSelect {...p} value={id} onChange={(e) => pick(e.target.value)}>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <FormField id="tpl-name" label="Name">
              {(p) => <Input {...p} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />}
            </FormField>
            <FormField id="tpl-subject" label="Subject">
              {(p) => <Input {...p} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />}
            </FormField>
            <FormField id="tpl-body" label="Email">
              {(p) => (
                <Textarea
                  {...p}
                  ref={bodyRef}
                  value={draft.body}
                  onChange={(e) => setDraft({ ...draft, body: e.target.value })}
                  rows={14}
                  className="font-mono text-sm leading-relaxed"
                />
              )}
            </FormField>
            <div className="grid gap-1.5">
              <p className="text-sm font-medium">Fill-ins</p>
              <p className="text-xs text-muted-foreground">Click to insert at the cursor.</p>
              <div className="flex flex-wrap gap-1.5">
                {FILL_INS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => insert(`{{${k}}}`)}
                    className="rounded-md border border-dashed px-1.5 py-0.5 font-mono text-[0.7rem] text-foreground/80 hover:border-solid hover:border-ai hover:text-ai"
                  >
                    {`{{${k}}}`}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                disabled={!dirty || saving}
                onClick={async () => {
                  setSaving(true);
                  await saveScript(account, { ...draft, name: draft.name.trim() || current.name }, rev);
                  setSaving(false);
                }}
              >
                {saving && <Loader2 className="animate-spin" aria-hidden />}
                Save script
              </Button>
              {dirty && (
                <Button variant="ghost" onClick={() => setDraft(current)}>
                  Discard changes
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:sticky lg:top-20">
          <CardContent className="grid gap-4">
            <FormField id="tpl-sample" label="Preview with">
              {(p) => (
                <NativeSelect {...p} value={sample} onChange={(e) => setSample(Number(e.target.value))}>
                  <option value={-1}>Sample clinic</option>
                  {samples.map((l, i) => (
                    <option key={`${l.id}-${i}`} value={i}>
                      {l.business}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </FormField>
            <div className="overflow-hidden rounded-lg border">
              <div className="grid gap-0.5 border-b bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
                <span>From: {SENDER_NAME}</span>
                <span>To: {lead.email}</span>
                <b className="mt-1 text-sm text-foreground">{fillScript(draft.subject, vars)}</b>
              </div>
              <pre className="m-0 px-4 py-3 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">
                {withPhone(fillScript(draft.body, vars).replace(/\n{3,}/g, "\n\n"), SENDER_PHONE)}
              </pre>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// Stats ------------------------------------------------------------------------------

export function StatsTab() {
  const { data, view } = useOutreach();
  if (!data) return null;
  const O = data.outreach;
  return (
    <div className="grid gap-6">
      <p className="text-sm text-muted-foreground">
        Reply and interested rates by account, script, niche, week and day. Your own follow-ups aren&apos;t counted as replies. The whole funnel to sales is on{" "}
        <Link href="/growth" className="underline">
          Growth
        </Link>
        .
      </p>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Last 30 days</CardTitle>
        </CardHeader>
        <CardContent>
          <DayBars series={dailySeries(view, O, 30)} height={160} />
        </CardContent>
      </Card>
      <StatTable title="By account" label="Account" rows={O} keyOf={(o) => short(o.account)} />
      <StatTable title="By script" label="Script" rows={O} keyOf={(o) => o.script} />
      <StatTable title="By niche" label="Niche" rows={O} keyOf={(o) => o.niche} />
      <StatTable title="By week sent" label="Week of" rows={O} keyOf={(o) => weekOf(day(o.sent))} byKey />
      <StatTable title="By day sent" label="Day" rows={O} keyOf={(o) => day(o.sent)} byKey />
    </div>
  );
}

/** Monday of the week a YYYY-MM-DD falls in ("" stays ""). */
function weekOf(d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}

function StatTable({ title, label, rows, keyOf, byKey }: { title: string; label: string; rows: OutreachRow[]; keyOf: (o: OutreachRow) => string; byKey?: boolean }) {
  const { view } = useOutreach();
  const entries = [...groupStats(view, rows, keyOf).entries()];
  if (byKey) entries.sort((a, b) => b[0].localeCompare(a[0]));
  else entries.sort((a, b) => b[1].sent - a[1].sent);
  const tot = entries.reduce<StatGroup>((t, [, g]) => ({ sent: t.sent + g.sent, rep: t.rep + g.rep, int: t.int + g.int, bnc: t.bnc + g.bnc }), { sent: 0, rep: 0, int: 0, bnc: 0 });
  const top = Math.max(0.01, ...entries.filter(([, g]) => g.sent >= 5).map(([, g]) => g.rep / g.sent));

  const row = (k: string, g: StatGroup, total?: boolean) => (
    <tr key={k} className={total ? "bg-muted/40 font-medium" : undefined}>
      <th scope="row" className="px-4 py-2 text-left font-normal">
        {k}
      </th>
      <td className="px-4 py-2 text-right font-mono tabular-nums">{g.sent}</td>
      <td className="px-4 py-2 text-right font-mono tabular-nums">{g.rep}</td>
      <td className="px-4 py-2 text-right font-mono tabular-nums">
        <span className="inline-flex items-center gap-2">
          <span className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="block h-full rounded-full bg-viz-2" style={{ width: `${g.sent ? Math.min(100, (g.rep / g.sent / top) * 100) : 0}%` }} />
          </span>
          {pct(g.rep, g.sent)}
        </span>
      </td>
      <td className="px-4 py-2 text-right font-mono tabular-nums">{g.int}</td>
      <td className="px-4 py-2 text-right font-mono tabular-nums">{pct(g.int, g.sent)}</td>
      <td className="px-4 py-2 text-right font-mono tabular-nums">{g.bnc}</td>
    </tr>
  );

  return (
    <section>
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-2 text-left font-medium">{label}</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Sent</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Replies</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Reply rate</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Interested</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Interested rate</th>
              <th scope="col" className="px-4 py-2 text-right font-medium">Bounced</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {entries.length ? (
              <>
                {entries.map(([k, g]) => row(k, g))}
                {row("Total", tot, true)}
              </>
            ) : (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-muted-foreground">
                  Nothing sent yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
