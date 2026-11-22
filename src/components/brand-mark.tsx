import { cn } from "@/lib/utils";

/** Business OS wordmark: a small grid glyph and the product name. */
export function BrandMark({ className, showName = true }: { className?: string; showName?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-medium tracking-tight", className)}>
      <span
        aria-hidden
        className="grid size-7 shrink-0 grid-cols-2 gap-0.5 rounded-md border border-border bg-card p-1.5"
      >
        <span className="rounded-[2px] bg-foreground/90" />
        <span className="rounded-[2px] bg-foreground/35" />
        <span className="rounded-[2px] bg-foreground/35" />
        <span className="rounded-[2px] bg-ai" />
      </span>
      {showName && <span className="truncate text-[0.95rem]">Business OS</span>}
    </span>
  );
}
