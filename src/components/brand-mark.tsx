import { cn } from "@/lib/utils";

/** Ringly Manager wordmark: the Ringly "R" on its teal square, and the product name. */
export function BrandMark({ className, showName = true }: { className?: string; showName?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 font-medium tracking-tight", className)}>
      <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-md bg-[#226679]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ringly-r.png" alt="" width={12} height={13} className="h-[13px] w-auto" />
      </span>
      {showName && (
        <span className="truncate text-[0.95rem]">
          Ringly <span className="text-primary">Manager</span>
        </span>
      )}
    </span>
  );
}
