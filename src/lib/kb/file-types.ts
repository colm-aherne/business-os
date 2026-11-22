// Knowledge Base file rules shared by the upload UI and the server.
// Must match storage.buckets.allowed_mime_types in the initial migration.

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const FILE_TYPES = {
  pdf: { mime: "application/pdf", label: "PDF" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", label: "Word" },
  txt: { mime: "text/plain", label: "Text" },
  md: { mime: "text/markdown", label: "Markdown" },
  csv: { mime: "text/csv", label: "CSV" },
} as const;

export type FileExt = keyof typeof FILE_TYPES;

export const ACCEPT_ATTR = Object.keys(FILE_TYPES)
  .map((e) => `.${e}`)
  .join(",");

/** The type is decided by extension, not the browser's guess (Windows reports CSV as Excel). */
export function fileExt(name: string): FileExt | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  return ext in FILE_TYPES ? (ext as FileExt) : null;
}

export function typeLabel(contentType: string | null): string {
  const entry = Object.values(FILE_TYPES).find((t) => t.mime === contentType);
  return entry?.label ?? "File";
}

/** A storage-safe file name: ASCII, no path separators, bounded length. */
export function safeFileName(name: string): string {
  const ext = fileExt(name);
  const base = name
    .replace(/\.[^.]+$/, "")
    .normalize("NFKD")
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
  return `${base || "document"}.${ext ?? "bin"}`;
}
