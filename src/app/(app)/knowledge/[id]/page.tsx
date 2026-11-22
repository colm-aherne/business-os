import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, CircleAlert, Sparkles } from "lucide-react";
import { DetailSkeleton } from "@/components/list-skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { contactOptions } from "@/lib/data/crm";
import { getDocumentDetail, listCategories, listFolders } from "@/lib/data/knowledge";
import { projectOptions } from "@/lib/data/work";
import { formatBytes, formatDateTime } from "@/lib/format";
import { requireBusiness } from "@/lib/auth/dal";
import { typeLabel } from "@/lib/kb/file-types";
import { DeleteDocumentButton, DownloadButton, ReprocessButton } from "../_components/document-controls";
import { EditDocumentButton } from "../_components/document-forms";
import { ProcessingBadge } from "../_components/processing-badge";

export const metadata: Metadata = { title: "Document" };

export default function DocumentPage({ params }: PageProps<"/knowledge/[id]">) {
  return (
    <>
      <Link href="/knowledge" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        Knowledge Base
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <DocumentDetail params={params} />
      </Suspense>
    </>
  );
}

async function DocumentDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [{ business }, detail, folders, projects, contacts, categories] = await Promise.all([
    requireBusiness(),
    getDocumentDetail(id),
    listFolders(),
    projectOptions(),
    contactOptions(),
    listCategories(),
  ]);
  if (!detail) notFound();
  const { doc } = detail;
  const options = { folders: folders.map((f) => ({ id: f.id, label: f.name })), projects, contacts, categories };
  // Keep a linked (but completed) project selectable in the edit form.
  if (detail.project && !options.projects.some((p) => p.id === detail.project!.id)) {
    options.projects = [{ id: detail.project.id, label: detail.project.name }, ...options.projects];
  }

  return (
    <div className="grid gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight break-words">{doc.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span>{doc.source === "note" ? "Note" : `${typeLabel(doc.content_type)} · ${formatBytes(doc.size_bytes)}`}</span>
            <ProcessingBadge doc={doc} />
            {doc.category && <Badge variant="secondary" className="font-normal">{doc.category}</Badge>}
            {doc.tags.map((t) => (
              <Badge key={t} variant="outline" className="font-normal text-muted-foreground">
                #{t}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EditDocumentButton doc={doc} options={options} />
          {doc.source === "upload" && <DownloadButton id={doc.id} />}
          {(doc.processing_status === "failed" || doc.processing_error || doc.processing_status === "pending") && <ReprocessButton id={doc.id} />}
          <DeleteDocumentButton id={doc.id} title={doc.title} />
        </div>
      </header>

      {doc.processing_error && (
        <p
          role="status"
          className={
            doc.processing_status === "failed"
              ? "flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              : "flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning"
          }
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {doc.processing_error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">{doc.source === "note" ? "Note" : "Extracted text"}</CardTitle>
          </CardHeader>
          <CardContent>
            {doc.source === "note" ? (
              <div className="max-h-[32rem] overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap">{doc.body}</div>
            ) : detail.preview ? (
              <>
                <div className="max-h-[32rem] overflow-y-auto rounded-lg bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                  {detail.preview}
                </div>
                {detail.chunkCount > 3 && (
                  <p className="mt-2 text-xs text-muted-foreground">Showing the start of the document. Download the file to read all of it.</p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No text has been extracted yet.</p>
            )}
          </CardContent>
        </Card>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm">
                <Row label="Folder">{detail.folderName ?? "Unfiled"}</Row>
                <Row label="Project">
                  {detail.project ? (
                    <Link href={`/projects/${detail.project.id}`} className="hover:underline">
                      {detail.project.name}
                    </Link>
                  ) : (
                    "—"
                  )}
                </Row>
                <Row label="Contact">
                  {detail.contact ? (
                    <Link href={`/crm/${detail.contact.id}`} className="hover:underline">
                      {detail.contact.name}
                    </Link>
                  ) : (
                    "—"
                  )}
                </Row>
                {doc.file_name && <Row label="File">{doc.file_name}</Row>}
                <Row label="Added">{formatDateTime(doc.created_at, business.timezone)}</Row>
                <Row label="Updated">{formatDateTime(doc.updated_at, business.timezone)}</Row>
              </dl>
              {doc.description && <p className="mt-4 border-t pt-4 text-sm text-muted-foreground">{doc.description}</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="size-4 text-ai" aria-hidden />
                Search index
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-sm">
              <p>
                <span className="font-medium tabular-nums">{detail.chunkCount}</span>{" "}
                <span className="text-muted-foreground">searchable {detail.chunkCount === 1 ? "section" : "sections"}</span>
              </p>
              <p className="text-muted-foreground">
                {detail.embeddedCount > 0
                  ? `${detail.embeddedCount} of ${detail.chunkCount} sections are ready for the AI assistant.`
                  : "Keyword search only. AI retrieval needs an OpenAI key (Phase 3)."}
              </p>
              {doc.extracted_chars != null && (
                <p className="text-xs text-muted-foreground tabular-nums">{doc.extracted_chars.toLocaleString("en-GB")} characters extracted</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right break-words">{children}</dd>
    </div>
  );
}
