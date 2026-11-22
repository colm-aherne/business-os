import "server-only";
import { cache } from "react";
import { requireBusiness } from "@/lib/auth/dal";
import type { KbDocument, KbFolder } from "@/lib/domain";
import { createClient } from "@/lib/supabase/server";
import { contactNames, projectNames } from "./work";

const isUuid = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/i.test(v);

export const listFolders = cache(async (): Promise<(KbFolder & { count: number })[]> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const [folders, docs] = await Promise.all([
    supabase.from("kb_folders").select("id, parent_id, name").eq("business_id", business.id).order("name"),
    supabase.from("documents").select("folder_id").eq("business_id", business.id),
  ]);
  if (folders.error) throw new Error(`Could not load folders: ${folders.error.message}`);
  if (docs.error) throw new Error(`Could not load folders: ${docs.error.message}`);
  const counts = new Map<string, number>();
  for (const d of docs.data as { folder_id: string | null }[]) {
    if (d.folder_id) counts.set(d.folder_id, (counts.get(d.folder_id) ?? 0) + 1);
  }
  return (folders.data as KbFolder[]).map((f) => ({ ...f, count: counts.get(f.id) ?? 0 }));
});

export type DocFilters = { folder?: string; category?: string; status?: string };

export type DocListItem = Pick<
  KbDocument,
  "id" | "title" | "source" | "file_name" | "content_type" | "size_bytes" | "category" | "tags" | "folder_id" | "processing_status" | "processing_error" | "created_at"
>;

export async function listDocuments(filters: DocFilters): Promise<DocListItem[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  let query = supabase
    .from("documents")
    .select("id, title, source, file_name, content_type, size_bytes, category, tags, folder_id, processing_status, processing_error, created_at")
    .eq("business_id", business.id);
  if (filters.folder === "unfiled") query = query.is("folder_id", null);
  else if (isUuid(filters.folder)) query = query.eq("folder_id", filters.folder);
  if (filters.category) query = query.eq("category", filters.category.slice(0, 60));
  if (filters.status === "failed") query = query.eq("processing_status", "failed");
  const { data, error } = await query.order("created_at", { ascending: false }).limit(300);
  if (error) throw new Error(`Could not load documents: ${error.message}`);
  return data as DocListItem[];
}

export type SearchHit = {
  document_id: string;
  title: string;
  category: string | null;
  source: "upload" | "note";
  created_at: string;
  rank: number;
  snippet: string;
};

export async function searchDocuments(q: string, limit = 30): Promise<SearchHit[]> {
  const query = q.trim().slice(0, 200);
  if (!query) return [];
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("search_documents", {
    target_business_id: business.id,
    query,
    max_results: limit,
  });
  if (error) throw new Error(`Search failed: ${error.message}`);
  return data as SearchHit[];
}

export const listCategories = cache(async (): Promise<string[]> => {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").select("category").eq("business_id", business.id).not("category", "is", null);
  if (error) throw new Error(`Could not load categories: ${error.message}`);
  return Array.from(new Set((data as { category: string }[]).map((d) => d.category))).sort((a, b) => a.localeCompare(b));
});

export type DocumentDetail = {
  doc: KbDocument;
  folderName: string | null;
  project: { id: string; name: string } | null;
  contact: { id: string; name: string } | null;
  chunkCount: number;
  embeddedCount: number;
  preview: string;
};

export async function getDocumentDetail(id: string): Promise<DocumentDetail | null> {
  if (!isUuid(id)) return null;
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data, error } = await supabase.from("documents").select("*").eq("business_id", business.id).eq("id", id).maybeSingle();
  if (error) throw new Error(`Could not load document: ${error.message}`);
  if (!data) return null;
  const doc = data as KbDocument;

  const [chunks, embedded, preview, folder, projects, contacts] = await Promise.all([
    supabase.from("document_chunks").select("id", { count: "exact", head: true }).eq("document_id", id),
    supabase.from("document_chunks").select("id", { count: "exact", head: true }).eq("document_id", id).not("embedding", "is", null),
    supabase.from("document_chunks").select("content").eq("document_id", id).order("chunk_index").limit(3),
    doc.folder_id ? supabase.from("kb_folders").select("name").eq("id", doc.folder_id).maybeSingle() : Promise.resolve({ data: null }),
    projectNames([doc.project_id]),
    contactNames([doc.contact_id]),
  ]);

  return {
    doc,
    folderName: (folder.data as { name: string } | null)?.name ?? null,
    project: doc.project_id ? { id: doc.project_id, name: projects.get(doc.project_id) ?? "Project" } : null,
    contact: doc.contact_id ? { id: doc.contact_id, name: contacts.get(doc.contact_id) ?? "Contact" } : null,
    chunkCount: chunks.count ?? 0,
    embeddedCount: embedded.count ?? 0,
    preview: ((preview.data ?? []) as { content: string }[]).map((c) => c.content).join("\n\n…\n\n"),
  };
}
