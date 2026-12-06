"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { PriorityBadge } from "@/components/badges";
import { NativeSelect } from "@/components/native-select";
import { setContactStage } from "@/lib/actions/crm";
import { contactName, type Contact, type PipelineStage } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Kanban view of the CRM pipeline. Drag a card between columns, or use the
 * "Stage" menu on each card (keyboard and touch friendly).
 */
export function PipelineBoard({ contacts, stages, canSell = false }: { contacts: Contact[]; stages: PipelineStage[]; canSell?: boolean }) {
  const router = useRouter();
  const [optimistic, moveOptimistic] = useOptimistic(contacts, (state, move: { id: string; stageId: string | null }) =>
    state.map((c) => (c.id === move.id ? { ...c, stage_id: move.stageId } : c)),
  );
  const [, startTransition] = useTransition();
  const [dragOver, setDragOver] = useState<string | null>(null);

  function move(id: string, stageId: string | null) {
    const current = optimistic.find((c) => c.id === id);
    if (!current || current.stage_id === stageId) return;
    startTransition(async () => {
      moveOptimistic({ id, stageId });
      const result = await setContactStage(id, stageId);
      if (!result.ok) toast.error(result.message ?? "Couldn't move the contact.");
      else if (canSell && stages.find((s) => s.id === stageId)?.is_won) {
        toast.success(`${contactName(current)} won! Record what they bought so it counts in Growth.`, {
          action: { label: "Record sale", onClick: () => router.push(`/crm/${id}?sale=1`) },
          duration: 10000,
        });
      }
    });
  }

  const columns: { id: string | null; name: string; stage?: PipelineStage }[] = [
    ...stages.map((s) => ({ id: s.id, name: s.name, stage: s })),
    ...(optimistic.some((c) => !c.stage_id) ? [{ id: null, name: "No stage" }] : []),
  ];

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
      <div className="flex min-w-max gap-3">
        {columns.map((col) => {
          const items = optimistic.filter((c) => (c.stage_id ?? null) === col.id);
          const key = col.id ?? "none";
          return (
            <section
              key={key}
              aria-label={`${col.name}, ${items.length} contacts`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(key);
              }}
              onDragLeave={() => setDragOver((k) => (k === key ? null : k))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const id = e.dataTransfer.getData("text/contact-id");
                if (id) move(id, col.id);
              }}
              className={cn(
                "flex w-64 shrink-0 flex-col rounded-xl border bg-card/60 transition-colors",
                dragOver === key && "border-ai/50 bg-ai-muted",
              )}
            >
              <header className="flex items-center justify-between px-3 py-2.5">
                <h3
                  className={cn(
                    "text-sm font-medium",
                    col.stage?.is_won && "text-success",
                    col.stage?.is_lost && "text-muted-foreground",
                  )}
                >
                  {col.name}
                </h3>
                <span className="text-xs text-muted-foreground tabular-nums">{items.length}</span>
              </header>
              <ul className="grid min-h-24 content-start gap-2 px-2 pb-2">
                {items.map((c) => (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/contact-id", c.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className="cursor-grab rounded-lg border bg-background p-3 active:cursor-grabbing"
                  >
                    <Link href={`/crm/${c.id}`} className="block text-sm font-medium hover:underline">
                      {contactName(c)}
                    </Link>
                    {c.company && contactName(c) !== c.company && (
                      <p className="truncate text-xs text-muted-foreground">{c.company}</p>
                    )}
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <PriorityBadge priority={c.priority} />
                      {c.next_follow_up_at && (
                        <span className="text-xs text-muted-foreground">Follow up {formatDate(c.next_follow_up_at, { withYear: false })}</span>
                      )}
                    </div>
                    <NativeSelect
                      aria-label={`Stage for ${contactName(c)}`}
                      value={c.stage_id ?? ""}
                      onChange={(e) => move(c.id, e.target.value || null)}
                      className="mt-2 [&_select]:h-7 [&_select]:text-xs"
                    >
                      <option value="">No stage</option>
                      {stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </li>
                ))}
                {items.length === 0 && (
                  <li className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
                    Drop contacts here
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
