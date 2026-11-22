"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ArrowRight, Check, CheckCircle2, CircleAlert, Clock, Copy, ExternalLink, Loader2, Mail, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { approveAiAction, approveAiActions, rejectAiAction } from "@/lib/actions/ai-actions";
import { ACTION_STATUS_LABEL, type ActionStatus, type ActionView } from "@/lib/ai/events";
import { formatDate, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE: Record<ActionStatus, string> = {
  proposed: "text-warning border-warning/40",
  pending_approval: "text-warning border-warning/40",
  approved: "text-ai border-ai/40",
  executing: "text-ai border-ai/40",
  succeeded: "text-success border-success/40",
  failed: "text-destructive border-destructive/40",
  rejected: "text-muted-foreground",
  cancelled: "text-muted-foreground",
  expired: "text-muted-foreground",
};

function StatusBadge({ status }: { status: ActionStatus }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-full border px-2 text-[0.7rem] font-medium", TONE[status])}>
      {status === "succeeded" ? <Check className="size-3" aria-hidden /> : status === "pending_approval" ? <Clock className="size-3" aria-hidden /> : null}
      {ACTION_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * One AI action. Pending ones show exactly what would change and wait for the owner; nothing runs until Approve.
 * Drafts (prepare) show the draft with Copy and Open-in-email: nothing is sent from Business OS.
 */
export function ActionCard({ action, onChange, showContext = false }: { action: ActionView; onChange?: (a: ActionView) => void; showContext?: boolean }) {
  const [a, setA] = useState(action);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  const update = (v?: ActionView) => {
    if (!v) return;
    setA(v);
    onChange?.(v);
  };

  function decide(kind: "approve" | "reject") {
    setBusy(kind);
    start(async () => {
      const r = kind === "approve" ? await approveAiAction(a.id) : await rejectAiAction(a.id);
      update(r.view);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      setBusy(null);
    });
  }

  const isDraft = a.permission === "prepare";
  const waiting = a.status === "pending_approval";

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border bg-card",
        waiting && "border-warning/40 shadow-[0_0_0_1px] shadow-warning/10",
        isDraft && "border-ai/30",
      )}
    >
      <div className={cn("flex items-center gap-2 border-b px-3.5 py-2 text-xs", waiting ? "bg-warning/10 text-warning" : isDraft ? "bg-ai-muted text-ai" : "bg-muted/40 text-muted-foreground")}>
        {isDraft ? <Mail className="size-3.5" aria-hidden /> : <ShieldCheck className="size-3.5" aria-hidden />}
        <span className="font-medium">{isDraft ? "Draft from the assistant (not sent)" : waiting ? "Needs your approval" : "Proposed by the assistant"}</span>
        <span className="ml-auto text-muted-foreground">{formatRelative(a.createdAt)}</span>
      </div>

      <div className="grid gap-3 p-3.5">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-medium">{a.title}</p>
          {!isDraft && <StatusBadge status={a.status} />}
        </div>

        {isDraft && a.result?.draft ? (
          <EmailDraft draft={a.result.draft} />
        ) : (
          a.preview.length > 0 && (
            <dl className="grid gap-1.5 text-sm">
              {a.preview.map((p) => (
                <div key={p.label} className="grid grid-cols-[7rem_1fr] gap-3">
                  <dt className="text-muted-foreground">{p.label}</dt>
                  <dd className="min-w-0 break-words">
                    {p.before !== undefined && (
                      <>
                        <span className="text-muted-foreground line-through decoration-muted-foreground/60">{p.before ?? "none"}</span>
                        <ArrowRight className="mx-1.5 inline size-3 text-muted-foreground" aria-label="becomes" />
                      </>
                    )}
                    <span className={cn(p.after === null && "text-muted-foreground")}>{p.after ?? "none"}</span>
                  </dd>
                </div>
              ))}
            </dl>
          )
        )}

        {a.status === "failed" && a.error && (
          <p className="flex items-start gap-2 rounded-md bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            {a.error}. Nothing else was changed.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {waiting && (
            <>
              <Button size="sm" onClick={() => decide("approve")} disabled={pending}>
                {busy === "approve" ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
                Approve
              </Button>
              <Button size="sm" variant="ghost" onClick={() => decide("reject")} disabled={pending}>
                {busy === "reject" ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
                Reject
              </Button>
              {a.expiresAt && <span className="text-xs text-muted-foreground">Expires {formatDate(a.expiresAt, { withYear: false })}</span>}
            </>
          )}
          {a.status === "succeeded" && !isDraft && (
            <>
              <span className="inline-flex items-center gap-1.5 text-xs text-success">
                <CheckCircle2 className="size-3.5" aria-hidden />
                {a.result?.summary ?? "Done"}
              </span>
              {a.result?.href &&
                (/^https:\/\//.test(a.result.href) ? (
                  <Button asChild size="sm" variant="ghost">
                    <a href={a.result.href} target="_blank" rel="noreferrer">
                      {a.result.href.includes("mail.google.com") ? "Open in Gmail" : "Open"}
                      <ExternalLink aria-hidden />
                    </a>
                  </Button>
                ) : (
                  <Button asChild size="sm" variant="ghost">
                    <Link href={a.result.href as "/"}>
                      Open
                      <ArrowRight aria-hidden />
                    </Link>
                  </Button>
                ))}
            </>
          )}
          {a.status === "rejected" && <span className="text-xs text-muted-foreground">Rejected. Nothing was changed.</span>}
          {a.status === "expired" && <span className="text-xs text-muted-foreground">Expired without a decision. Nothing was changed.</span>}
          {showContext && a.conversationId && (
            <Link href={`/assistant?c=${a.conversationId}`} className="ml-auto text-xs text-muted-foreground hover:text-foreground hover:underline">
              Open conversation
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function EmailDraft({ draft }: { draft: NonNullable<ActionView["result"]>["draft"] & object }) {
  const mailto = `mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  return (
    <div className="grid gap-2">
      <div className="overflow-hidden rounded-lg border">
        <div className="grid gap-0.5 border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span>To: {draft.toName ? `${draft.toName} <${draft.to}>` : draft.to}</span>
          <b className="text-sm text-foreground">{draft.subject}</b>
        </div>
        <pre className="m-0 max-h-72 overflow-y-auto px-3 py-2.5 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap">{draft.body}</pre>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
              toast.success("Copied");
            } catch {
              toast.error("Couldn't copy. Select the text instead.");
            }
          }}
        >
          <Copy aria-hidden />
          Copy
        </Button>
        <Button asChild size="sm" variant="outline">
          <a href={mailto}>
            <ExternalLink aria-hidden />
            Open in email app
          </a>
        </Button>
      </div>
    </div>
  );
}

/** Cards for one reply, with "Approve all" (confirmed first) when several are waiting (PRD 5.6). */
export function ActionGroup({ actions, onChange, showContext = false }: { actions: ActionView[]; onChange?: (a: ActionView) => void; showContext?: boolean }) {
  const [list, setList] = useState(actions);
  const [version, setVersion] = useState(0);
  const waiting = list.filter((a) => a.status === "pending_approval");
  const change = (v: ActionView) => {
    setList((l) => l.map((x) => (x.id === v.id ? v : x)));
    onChange?.(v);
  };
  // Keep in step with new proposals streaming in.
  const ids = actions.map((a) => a.id).join(",");
  const [seen, setSeen] = useState(ids);
  if (ids !== seen) {
    setSeen(ids);
    setList((l) => actions.map((a) => l.find((x) => x.id === a.id) ?? a));
  }

  return (
    <div className="grid gap-2">
      {waiting.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-sm">
          <span>
            <b>{waiting.length}</b> changes are waiting for your approval.
          </span>
          <ConfirmAction
            trigger={
              <Button size="sm">
                <Check aria-hidden />
                Approve all {waiting.length}
              </Button>
            }
            title={`Approve ${waiting.length} changes?`}
            description={
              <span className="grid gap-2">
                <span>Each change is carried out in order and reported separately:</span>
                <span className="grid gap-1">
                  {waiting.map((a) => (
                    <span key={a.id} className="block text-foreground">
                      • {a.title}
                    </span>
                  ))}
                </span>
              </span>
            }
            confirmLabel={`Approve ${waiting.length}`}
            destructive={false}
            action={async () => {
              const { results } = await approveAiActions(waiting.map((a) => a.id));
              for (const r of results) if (r.view) change(r.view);
              setVersion((n) => n + 1);
              const ok = results.filter((r) => r.ok).length;
              const failedN = results.length - ok;
              return failedN
                ? { ok: false, message: `${ok} done, ${failedN} didn't go through. See each card.` }
                : { ok: true, message: `${ok} ${ok === 1 ? "change" : "changes"} done` };
            }}
          />
        </div>
      )}
      {list.map((a) => (
        <ActionCard key={`${a.id}-${version}-${a.status}`} action={a} onChange={change} showContext={showContext} />
      ))}
    </div>
  );
}
