"use client";

import { useRef, useState } from "react";
import { CheckCircle2, CircleAlert, FileUp, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { abandonUpload, finalizeUpload, prepareUpload } from "@/lib/actions/knowledge";
import { formatBytes } from "@/lib/format";
import { ACCEPT_ATTR, MAX_UPLOAD_BYTES, fileExt } from "@/lib/kb/file-types";
import { getBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

type Item = {
  key: string;
  file: File;
  state: "queued" | "uploading" | "indexing" | "done" | "error";
  message?: string;
};

const STATE_LABEL: Record<Item["state"], string> = {
  queued: "Waiting",
  uploading: "Uploading",
  indexing: "Extracting and indexing",
  done: "Ready",
  error: "Failed",
};

/**
 * Uploads go browser → private storage via a one-time signed URL issued by the
 * server (keeps large files off the app server), then the server verifies the
 * file and indexes it.
 */
export function Uploader({ folderId, projectId }: { folderId?: string | null; projectId?: string | null }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = items.some((i) => i.state === "uploading" || i.state === "indexing");

  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function uploadOne(item: Item) {
    const { file, key } = item;
    if (!fileExt(file.name)) return update(key, { state: "error", message: "Unsupported file type" });
    if (file.size > MAX_UPLOAD_BYTES) return update(key, { state: "error", message: "Larger than 25 MB" });
    if (file.size === 0) return update(key, { state: "error", message: "File is empty" });

    update(key, { state: "uploading" });
    const prepared = await prepareUpload({ fileName: file.name, size: file.size, folderId: folderId ?? null, projectId: projectId ?? null });
    if (!prepared.ok || !prepared.data) return update(key, { state: "error", message: prepared.message ?? "Couldn't start upload" });

    const { documentId, path, token, contentType } = prepared.data;
    const { error } = await getBrowserClient().storage.from("documents").uploadToSignedUrl(path, token, file, { contentType });
    if (error) {
      await abandonUpload(documentId);
      return update(key, { state: "error", message: "Upload failed. Check your connection and try again." });
    }

    update(key, { state: "indexing" });
    const result = await finalizeUpload(documentId);
    if (!result.ok) return update(key, { state: "error", message: result.message ?? "Indexing failed" });
    update(key, { state: "done", message: result.message });
  }

  async function addFiles(files: FileList | File[]) {
    const fresh = Array.from(files).map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, state: "queued" as const }));
    if (fresh.length === 0) return;
    setItems((list) => [...list, ...fresh]);
    // One at a time keeps memory and API usage predictable.
    for (const item of fresh) await uploadOne(item);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy && !o) {
          toast.message("Uploads are still running. They'll finish if you keep this page open.");
        }
        setOpen(o);
        if (!o && !busy) setItems([]);
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Upload aria-hidden />
          Upload
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload documents</DialogTitle>
          <DialogDescription>PDF, Word (.docx), text, Markdown or CSV, up to 25 MB each. Files are stored privately.</DialogDescription>
        </DialogHeader>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
            dragging && "border-ai/60 bg-ai-muted",
          )}
        >
          <FileUp className="mb-3 size-6 text-muted-foreground" aria-hidden />
          <p className="text-sm">Drag files here, or</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => inputRef.current?.click()}>
            Choose files
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPT_ATTR}
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              if (e.target.files) void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
        </div>

        {items.length > 0 && (
          <ul className="grid max-h-64 gap-2 overflow-y-auto" aria-live="polite">
            {items.map((i) => (
              <li key={i.key} className="flex items-start gap-3 rounded-lg border px-3 py-2">
                <span className="mt-0.5">
                  {i.state === "done" ? (
                    <CheckCircle2 className="size-4 text-success" aria-hidden />
                  ) : i.state === "error" ? (
                    <CircleAlert className="size-4 text-destructive" aria-hidden />
                  ) : (
                    <Loader2 className={cn("size-4 text-muted-foreground", i.state !== "queued" && "animate-spin")} aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{i.file.name}</p>
                  <p className={cn("text-xs text-muted-foreground", i.state === "error" && "text-destructive")}>
                    {formatBytes(i.file.size)} · {i.message && i.state !== "done" ? i.message : STATE_LABEL[i.state]}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {busy ? "Hide" : "Done"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
