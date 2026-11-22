"use client";

import { useTransition } from "react";
import { Download, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { deleteDocument, deleteFolder, getDownloadUrl, reprocessDocument } from "@/lib/actions/knowledge";

export function DownloadButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await getDownloadUrl(id);
          if (r.ok && r.data) window.location.assign(r.data.url);
          else toast.error(r.message ?? "Couldn't download the file.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Download aria-hidden />}
      Download
    </Button>
  );
}

export function ReprocessButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await reprocessDocument(id);
          if (r.ok) toast.success(r.message ?? "Reprocessed");
          else toast.error(r.message ?? "Reprocessing failed.");
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
      {pending ? "Processing…" : "Reprocess"}
    </Button>
  );
}

export function DeleteDocumentButton({ id, title }: { id: string; title: string }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="destructive" aria-label={`Delete ${title}`}>
          <Trash2 aria-hidden />
          <span className="hidden sm:inline">Delete</span>
        </Button>
      }
      title={`Delete "${title}"?`}
      description="This permanently deletes the document, its stored file and its search index. The AI will no longer be able to use it."
      confirmLabel="Delete document"
      action={() => deleteDocument(id)}
    />
  );
}

export function DeleteFolderButton({ id, name }: { id: string; name: string }) {
  return (
    <ConfirmAction
      trigger={
        <Button variant="ghost" size="sm" className="text-destructive">
          <Trash2 aria-hidden />
          Delete folder
        </Button>
      }
      title={`Delete the "${name}" folder?`}
      description="The folder is removed. Documents inside it are kept and become unfiled."
      confirmLabel="Delete folder"
      action={() => deleteFolder(id)}
    />
  );
}
