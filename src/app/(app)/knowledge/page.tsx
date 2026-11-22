import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { BookOpen, FileText, Folder, Inbox, NotebookPen, SearchX } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { SearchInput, SelectFilter } from "@/components/url-filters";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { contactOptions } from "@/lib/data/crm";
import { listCategories, listDocuments, listFolders, searchDocuments } from "@/lib/data/knowledge";
import { projectOptions } from "@/lib/data/work";
import { formatBytes, formatDate } from "@/lib/format";
import { typeLabel } from "@/lib/kb/file-types";
import { cn } from "@/lib/utils";
import { DeleteFolderButton } from "./_components/document-controls";
import { ProcessingBadge } from "./_components/processing-badge";
import { NewFolderButton, NewNoteButton, RenameFolderButton, type DocOptions } from "./_components/document-forms";
import { Uploader } from "./_components/uploader";

export const metadata: Metadata = { title: "Knowledge Base" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function KnowledgePage({ searchParams }: PageProps<"/knowledge">) {
  return (
    <>
      <PageHeader
        title="Knowledge Base"
        description="Documents, notes, procedures and persistent business context."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-48 rounded-lg" />}>
            <HeaderActions searchParams={searchParams} />
          </Suspense>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <Library searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function docOptions(): Promise<DocOptions> {
  const [folders, projects, contacts, categories] = await Promise.all([listFolders(), projectOptions(), contactOptions(), listCategories()]);
  return { folders: folders.map((f) => ({ id: f.id, label: f.name })), projects, contacts, categories };
}

async function HeaderActions({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const folder = one(sp.folder);
  const folderId = folder && folder !== "unfiled" ? folder : null;
  const options = await docOptions();
  return (
    <>
      <NewNoteButton options={options} folderId={folderId} />
      <Uploader folderId={folderId} />
    </>
  );
}

async function Library({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const q = one(sp.q)?.trim();
  const folder = one(sp.folder);
  const category = one(sp.category);
  const status = one(sp.status);
  const [folders, categories] = await Promise.all([listFolders(), listCategories()]);
  const activeFolder = folders.find((f) => f.id === folder);

  return (
    <div className="grid gap-6 md:grid-cols-[13rem_1fr]">
      <aside aria-label="Folders" className="grid content-start gap-1">
        <FolderLink href="/knowledge" icon={BookOpen} label="All documents" active={!folder} />
        <FolderLink href="/knowledge?folder=unfiled" icon={Inbox} label="Unfiled" active={folder === "unfiled"} />
        {folders.length > 0 && <div className="my-2 border-t" />}
        {folders.map((f) => (
          <FolderLink key={f.id} href={`/knowledge?folder=${f.id}`} icon={Folder} label={f.name} count={f.count} active={folder === f.id} />
        ))}
        <div className="mt-2">
          <NewFolderButton />
        </div>
      </aside>

      <div className="grid min-w-0 content-start gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput placeholder="Search documents and their contents…" className="w-full sm:w-80" />
          {!q && categories.length > 0 && (
            <SelectFilter param="category" label="Category" allLabel="All categories" options={categories.map((c) => ({ value: c, label: c }))} />
          )}
          {!q && <SelectFilter param="status" label="Processing status" allLabel="Any status" options={[{ value: "failed", label: "Failed" }]} />}
          {activeFolder && (
            <div className="ml-auto flex items-center gap-1">
              <RenameFolderButton id={activeFolder.id} name={activeFolder.name} />
              <DeleteFolderButton id={activeFolder.id} name={activeFolder.name} />
            </div>
          )}
        </div>

        {q ? <SearchResults q={q} /> : <DocumentTable folder={folder} category={category} status={status} folders={folders} />}
      </div>
    </div>
  );
}

function FolderLink({
  href,
  icon: Icon,
  label,
  count,
  active,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  count?: number;
  active: boolean;
}) {
  return (
    <Link
      href={href as "/knowledge"}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
        active && "bg-accent font-medium text-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
      {count !== undefined && <span className="ml-auto text-xs tabular-nums">{count}</span>}
    </Link>
  );
}

async function DocumentTable({
  folder,
  category,
  status,
  folders,
}: {
  folder?: string;
  category?: string;
  status?: string;
  folders: { id: string; name: string }[];
}) {
  const docs = await listDocuments({ folder, category, status });
  const folderName = new Map(folders.map((f) => [f.id, f.name]));

  if (docs.length === 0) {
    return folder || category || status ? (
      <EmptyState icon={SearchX} title="Nothing here" description="No documents match this folder or filter." />
    ) : (
      <EmptyState
        icon={BookOpen}
        title="No documents yet"
        description="Upload business plans, procedures, policies and notes. They're stored privately and indexed so you, and later the AI, can find them."
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-4">Title</TableHead>
            <TableHead className="hidden lg:table-cell">Folder</TableHead>
            <TableHead className="hidden md:table-cell">Category</TableHead>
            <TableHead className="hidden sm:table-cell">Size</TableHead>
            <TableHead>Added</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {docs.map((d) => (
            <TableRow key={d.id} className="relative">
              <TableCell className="pl-4">
                <div className="flex items-center gap-2.5">
                  {d.source === "note" ? (
                    <NotebookPen className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <Link href={`/knowledge/${d.id}`} className="block max-w-80 truncate font-medium after:absolute after:inset-0 hover:underline">
                      {d.title}
                    </Link>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span>{d.source === "note" ? "Note" : typeLabel(d.content_type)}</span>
                      <ProcessingBadge doc={d} />
                    </div>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                {d.folder_id ? folderName.get(d.folder_id) : "—"}
              </TableCell>
              <TableCell className="hidden md:table-cell">
                {d.category ? <Badge variant="secondary" className="font-normal">{d.category}</Badge> : <span className="text-muted-foreground">—</span>}
              </TableCell>
              <TableCell className="hidden text-sm text-muted-foreground tabular-nums sm:table-cell">
                {d.source === "note" ? "—" : formatBytes(d.size_bytes)}
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">{formatDate(d.created_at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

async function SearchResults({ q }: { q: string }) {
  const hits = await searchDocuments(q);
  if (hits.length === 0) {
    return <EmptyState icon={SearchX} title={`No results for "${q}"`} description="Search matches whole words in titles, descriptions, notes and file contents." />;
  }
  return (
    <ol className="grid gap-2" aria-label="Search results">
      {hits.map((h) => (
        <li key={h.document_id} className="relative rounded-xl border bg-card px-4 py-3 transition-colors hover:border-foreground/15">
          <div className="flex items-center gap-2">
            {h.source === "note" ? <NotebookPen className="size-4 text-muted-foreground" aria-hidden /> : <FileText className="size-4 text-muted-foreground" aria-hidden />}
            <Link href={`/knowledge/${h.document_id}`} className="font-medium after:absolute after:inset-0 hover:underline">
              {h.title}
            </Link>
            {h.category && <Badge variant="secondary" className="ml-auto font-normal">{h.category}</Badge>}
          </div>
          {h.snippet && <p className="mt-1.5 line-clamp-2 text-sm text-muted-foreground">{highlight(h.snippet)}</p>}
        </li>
      ))}
    </ol>
  );
}

/** Render Postgres ts_headline markers (<<match>>) as <mark>, without injecting HTML. */
function highlight(snippet: string) {
  return snippet.split(/(<<[^>]*>>)/g).map((part, i) =>
    part.startsWith("<<") && part.endsWith(">>") ? (
      <mark key={i} className="rounded-sm bg-ai/20 px-0.5 text-foreground">
        {part.slice(2, -2)}
      </mark>
    ) : (
      part
    ),
  );
}
