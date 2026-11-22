import { CircleAlert, Loader2 } from "lucide-react";
import type { DocListItem } from "@/lib/data/knowledge";

export function ProcessingBadge({ doc }: { doc: Pick<DocListItem, "processing_status" | "processing_error"> }) {
  if (doc.processing_status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 text-destructive">
        <CircleAlert className="size-3" aria-hidden />
        Failed
      </span>
    );
  }
  if (doc.processing_status === "pending" || doc.processing_status === "processing") {
    return (
      <span className="inline-flex items-center gap-1">
        <Loader2 className="size-3 animate-spin" aria-hidden />
        Indexing
      </span>
    );
  }
  if (doc.processing_error) {
    return <span className="text-warning">Partly indexed</span>;
  }
  return null;
}
