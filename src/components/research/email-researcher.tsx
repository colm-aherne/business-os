"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Copy, ExternalLink, Globe, Loader2, Mail, RefreshCw, Save, Search, Sparkles, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { NativeSelect } from "@/components/native-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addResearchedLead, researchBusiness, saveResearchDraftToGmail, saveResearchToContact, type ResearchResult } from "@/lib/actions/research";
import { checkScript } from "@/lib/ringly/cold-scripts";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<string, string> = {
  phone_booking: "Books by phone",
  online_booking: "Online booking",
  chat: "Chat",
  hours: "Hours",
  weekend_closed: "Weekends",
  late_opening: "Late opening",
  since: "Since",
  years: "Experience",
  reviews: "Reviews",
  award: "Award",
  service: "Service",
  team: "Owner",
  location: "Address",
  stale_site: "Site age",
  tagline: "About",
};

/**
 * Research a business from its website and write its personalised cold email. With `contactId` it reads that
 * contact's website (or email domain) and saves back to them; without, it's the standalone Research page.
 */
export function EmailResearcher({ contactId, defaultUrl = "", defaultName = "", compact = false }: { contactId?: string; defaultUrl?: string; defaultName?: string; compact?: boolean }) {
  const router = useRouter();
  const [url, setUrl] = useState(defaultUrl);
  const [name, setName] = useState(defaultName);
  const [offer, setOffer] = useState("");
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [running, startRun] = useTransition();
  const [saving, startSave] = useTransition();
  const [copied, setCopied] = useState(false);
  const [leadId, setLeadId] = useState<string | null>(null);

  const run = () =>
    startRun(async () => {
      setError(null);
      const r = await researchBusiness({
        url: url.trim() || undefined,
        contactId,
        name: name.trim() || undefined,
        offer: (offer || undefined) as "receptionist" | "dental" | "ads" | undefined,
      });
      if (!r.ok || !r.data) {
        setError(r.message ?? "Research failed.");
        return;
      }
      setResult(r.data);
      setTo(r.data.to ?? "");
      setSubject(r.data.email.subject);
      setBody(r.data.email.body);
      setLeadId(null);
      if (!url.trim()) setUrl(r.data.url);
    });

  const check = result ? checkScript(subject, body, 1) : null;
  const summary = () => {
    if (!result) return "";
    const p = result.profile;
    return [
      `Researched ${p.url}`,
      ...p.facts.slice(0, 10).map((f) => `- ${KIND_LABEL[f.kind] ?? f.kind}: ${f.text}`),
      "",
      `Personalised email (${result.email.source === "ai" ? "AI" : "template"}):`,
      `Subject: ${subject}`,
      "",
      body,
    ].join("\n");
  };

  const copy = async () => {
    await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const toGmail = () =>
    startSave(async () => {
      const r = await saveResearchDraftToGmail({ to: to.trim(), subject, body, contactId: contactId ?? leadId ?? undefined });
      if (r.ok) toast.success(r.message ?? "Saved to Gmail Drafts", r.data ? { action: { label: "Open Gmail", onClick: () => window.open(r.data!.href, "_blank", "noopener") } } : undefined);
      else toast.error(r.message ?? "Couldn't save the draft.");
    });

  const toContact = () =>
    startSave(async () => {
      if (contactId || leadId) {
        const r = await saveResearchToContact({ contactId: (contactId ?? leadId)!, text: summary().slice(0, 5000) });
        if (r.ok) toast.success(r.message ?? "Saved");
        else toast.error(r.message ?? "Couldn't save.");
        return;
      }
      const p = result!.profile;
      const [first, ...rest] = p.ownerFullName.replace(/^Dr\.?\s+/, "").split(/\s+/).filter(Boolean);
      const r = await addResearchedLead({
        business: p.business,
        firstName: name.trim() || first || undefined,
        lastName: name.trim() ? undefined : rest.join(" ") || undefined,
        email: to.trim() || undefined,
        phone: p.phones[0],
        website: p.url,
        address: p.facts.find((f) => f.kind === "location")?.text,
        notes: summary(),
      });
      if (r.ok && r.data) {
        setLeadId(r.data.id);
        toast.success("Added to Leads", { action: { label: "Open", onClick: () => router.push(`/crm/${r.data!.id}`) } });
      } else toast.error(r.message ?? "Couldn't add the lead.");
    });

  const p = result?.profile;
  const e = result?.email;

  return (
    <div className="grid gap-4">
      <form
        className={cn("grid gap-3", compact ? "" : "sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end")}
        onSubmit={(ev) => {
          ev.preventDefault();
          run();
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor="research-url">Website</Label>
          <Input
            id="research-url"
            placeholder={contactId ? "Their website (blank: use the contact's)" : "glowclinic.ie or owner@glowclinic.ie"}
            value={url}
            onChange={(ev) => setUrl(ev.target.value)}
            autoComplete="off"
            required={!contactId}
          />
        </div>
        <div className={cn("grid gap-3", compact && "grid-cols-2")}>
          <div className="grid gap-1.5">
            <Label htmlFor="research-name">First name (optional)</Label>
            <Input id="research-name" placeholder="Found on their site if blank" value={name} onChange={(ev) => setName(ev.target.value)} />
          </div>
          {compact && <OfferSelect value={offer} onChange={setOffer} />}
        </div>
        {!compact && <OfferSelect value={offer} onChange={setOffer} />}
        <Button type="submit" disabled={running}>
          {running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Search className="size-4" aria-hidden />}
          {running ? "Reading their site…" : result ? "Research again" : "Research & write"}
        </Button>
      </form>

      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}

      {p && e && (
        <div className={cn("grid gap-4", !compact && "lg:grid-cols-5")}>
          <Card className={cn(!compact && "lg:col-span-2")}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Globe className="size-4 text-muted-foreground" aria-hidden />
                {p.business}
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {[p.niche, p.town, `${p.pages.length} page${p.pages.length === 1 ? "" : "s"} read in ${(result!.ms / 1000).toFixed(1)}s`].filter(Boolean).join(" · ")}
              </p>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                <Row k="Owner" v={p.ownerFullName} />
                <Row k="Booking" v={p.bookingSystem ?? (p.facts.some((f) => f.kind === "phone_booking") ? "By phone" : null)} />
                <Row k="Chat" v={p.chatWidget} />
                <Row k="Phone" v={p.phones.join(", ")} />
                <Row k="Email" v={p.emails.join(", ")} />
                <Row k="Socials" v={p.socials.length ? p.socials.map((s) => s.network).join(", ") : null} />
              </dl>
              {p.facts.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Found on their site</h3>
                  <ul className="grid gap-1.5">
                    {p.facts.map((f, i) => (
                      <li key={i} className="flex gap-2">
                        <Badge variant="outline" className="h-5 shrink-0 font-normal text-muted-foreground">
                          {KIND_LABEL[f.kind] ?? f.kind}
                        </Badge>
                        <span className="min-w-0">
                          {f.text}{" "}
                          <a href={f.source} target="_blank" rel="noopener noreferrer nofollow" className="text-muted-foreground hover:text-foreground" title={f.source}>
                            <ExternalLink className="inline size-3" aria-label="Source" />
                          </a>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {p.hooks.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Opening lines</h3>
                  <ul className="grid gap-1 text-muted-foreground">
                    {p.hooks.map((h) => (
                      <li key={h.line}>“{h.line}”</li>
                    ))}
                  </ul>
                </div>
              )}
              {result!.failedPages.length > 0 && <p className="text-xs text-muted-foreground">Couldn&apos;t read {result!.failedPages.length} page(s); the rest is above.</p>}
            </CardContent>
          </Card>

          <Card className={cn(!compact && "lg:col-span-3")}>
            <CardHeader className="flex flex-row items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Mail className="size-4 text-muted-foreground" aria-hidden />
                  Personalised email
                </CardTitle>
                <p className="mt-1 text-xs text-muted-foreground">
                  {e.source === "ai" ? (
                    <span className="inline-flex items-center gap-1 text-ai">
                      <Sparkles className="size-3" aria-hidden /> Written by AI from the facts found ({e.provider})
                    </span>
                  ) : (
                    "Ringly's template with the best opening line found"
                  )}
                  {" · "}
                  {e.offer === "receptionist" ? "AI receptionist" : e.offer === "dental" ? "Dental follow-ups" : "Ads"}
                </p>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={run} disabled={running} title="Write it again">
                <RefreshCw className={cn("size-4", running && "animate-spin")} aria-hidden />
                <span className="sr-only">Write again</span>
              </Button>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="research-to">To</Label>
                <Input id="research-to" type="email" placeholder="Their email" value={to} onChange={(ev) => setTo(ev.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="research-subject">Subject</Label>
                <Input id="research-subject" value={subject} onChange={(ev) => setSubject(ev.target.value)} maxLength={200} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="research-body">Email</Label>
                <Textarea id="research-body" value={body} onChange={(ev) => setBody(ev.target.value)} rows={13} className="font-[inherit] leading-relaxed" />
              </div>
              {check && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant={check.ok ? "secondary" : "outline"} className={cn("font-normal", !check.ok && "border-amber-500/50 text-amber-700 dark:text-amber-400")}>
                    {check.words} words{check.ok ? " · passes Ringly's checks" : ""}
                  </Badge>
                  {check.notes.map((n) => (
                    <span key={n} className="text-amber-700 dark:text-amber-400">
                      {n}
                    </span>
                  ))}
                </div>
              )}
              {e.notes.length > 0 && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">Notes from writing it</summary>
                  <ul className="mt-1 grid list-disc gap-0.5 pl-4">
                    {e.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </details>
              )}
              <div className="flex flex-wrap gap-2 border-t pt-3">
                <Button type="button" size="sm" onClick={copy} variant="outline">
                  {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
                  {copied ? "Copied" : "Copy"}
                </Button>
                <Button type="button" size="sm" variant="outline" asChild>
                  <a href={`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}>
                    <ExternalLink className="size-4" aria-hidden />
                    Open in email app
                  </a>
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={toGmail} disabled={saving || !to.trim()} title={to.trim() ? "Saves to Gmail Drafts. Nothing is sent." : "Add their email first"}>
                  <Mail className="size-4" aria-hidden />
                  Save to Gmail drafts
                </Button>
                <Button type="button" size="sm" onClick={toContact} disabled={saving}>
                  {contactId || leadId ? <Save className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}
                  {contactId || leadId ? "Save to timeline" : "Add to Leads"}
                </Button>
                {leadId && (
                  <Button type="button" size="sm" variant="ghost" asChild>
                    <Link href={`/crm/${leadId}`}>Open lead</Link>
                  </Button>
                )}
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Follow-ups (sent as replies in the same thread)</summary>
                <div className="mt-2 grid gap-3">
                  {e.followUps.map((f) => (
                    <div key={f.step} className="rounded-lg border bg-muted/30 p-3">
                      <p className="mb-1 text-xs text-muted-foreground">
                        Email {f.step} · day {f.dayAfterFirst}
                      </p>
                      <p className="whitespace-pre-wrap">{f.body}</p>
                    </div>
                  ))}
                </div>
              </details>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function OfferSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="research-offer">Pitch</Label>
      <NativeSelect id="research-offer" value={value} onChange={(ev) => onChange(ev.target.value)}>
        <option value="">Auto (from the kind of business)</option>
        <option value="receptionist">AI receptionist</option>
        <option value="dental">Dental follow-ups</option>
        <option value="ads">Meta & Google ads</option>
      </NativeSelect>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  if (!v) return null;
  return (
    <>
      <dt className="text-muted-foreground">{k}</dt>
      <dd className="min-w-0 break-words">{v}</dd>
    </>
  );
}
