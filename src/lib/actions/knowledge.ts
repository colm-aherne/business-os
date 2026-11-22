"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import type { KbDocument } from "@/lib/domain";
import { FILE_TYPES, MAX_UPLOAD_BYTES, fileExt, safeFileName } from "@/lib/kb/file-types";
import { processDocument } from "@/lib/kb/process";
import { actionContext, failed, formObject, invalid, optionalText, tagList, uuid, type ActionResult } from "./shared";

const metaSchema = z.object({
  title: z.string().min(1, "Give it a title.").max(300),
  description: optionalText(2000, "Description"),
  category: optionalText(60, "Category"),
  tags: tagList,
  folder_id: uuid.optional(),
  project_id: uuid.optional(),
  contact_id: uuid.optional(),
});

function metaRow(d: z.infer<typeof metaSchema>) {
  return {
    title: d.title,
    description: d.description ?? null,
    category: d.category ?? null,
    tags: d.tags,
    folder_id: d.folder_id ?? null,
    project_id: d.project_id ?? null,
    contact_id: d.contact_id ?? null,
  };
}

async function loadDoc(supabase: Awaited<ReturnType<typeof actionContext>>["supabase"], businessId: string, id: string) {
  const { data, error } = await supabase.from("documents").select("*").eq("business_id", businessId).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data as KbDocument | null;
}

// Upload: 1) prepare (server picks the path and signs it), 2) browser uploads
// straight to private storage, 3) finalize (server verifies and indexes).

const prepareSchema = z.object({
  fileName: z.string().min(1).max(255),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES, "Files must be 25 MB or smaller."),
  folderId: uuid.nullable().optional(),
  projectId: uuid.nullable().optional(),
});

export type PreparedUpload = { documentId: string; path: string; token: string; contentType: string };

export async function prepareUpload(input: z.input<typeof prepareSchema>): Promise<ActionResult<PreparedUpload>> {
  const { user, business, supabase } = await actionContext();
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) return failed(parsed.error.issues[0].message);

  const ext = fileExt(parsed.data.fileName);
  if (!ext) return failed("Only PDF, Word (.docx), text, Markdown and CSV files are supported.");

  const documentId = crypto.randomUUID();
  const fileName = safeFileName(parsed.data.fileName);
  const path = `${business.id}/${documentId}/${fileName}`;
  const contentType = FILE_TYPES[ext].mime;
  const title = parsed.data.fileName.replace(/\.[^.]+$/, "").slice(0, 300) || "Untitled";

  const { error } = await supabase.from("documents").insert({
    id: documentId,
    business_id: business.id,
    title,
    source: "upload",
    file_path: path,
    file_name: parsed.data.fileName.slice(0, 255),
    content_type: contentType,
    size_bytes: parsed.data.size,
    folder_id: parsed.data.folderId ?? null,
    project_id: parsed.data.projectId ?? null,
    processing_status: "pending",
  });
  if (error) return failed("We couldn't start the upload.", error);

  const { data: signed, error: signError } = await supabase.storage.from("documents").createSignedUploadUrl(path);
  if (signError || !signed) {
    await supabase.from("documents").delete().eq("id", documentId).eq("business_id", business.id);
    return failed("We couldn't start the upload.", signError);
  }

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "document.upload_started",
    entityType: "document",
    entityId: documentId,
    metadata: { file_name: parsed.data.fileName },
  });
  return { ok: true, data: { documentId, path, token: signed.token, contentType } };
}

export async function finalizeUpload(documentId: string): Promise<ActionResult<{ chunks: number }>> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(documentId).success) return failed("Unknown document.");
  const doc = await loadDoc(supabase, business.id, documentId);
  if (!doc) return failed("That document no longer exists.");

  const result = await processDocument(supabase, doc);
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: result.ok ? "document.indexed" : "document.processing_failed",
    entityType: "document",
    entityId: documentId,
    metadata: result.ok ? { chunks: result.chunks, embedded: result.embedded } : { error: result.error },
  });
  refresh();
  if (!result.ok) return { ok: false, message: result.error };
  return { ok: true, message: result.warning ?? `“${doc.title}” is ready`, data: { chunks: result.chunks } };
}

/** Called when the browser upload itself fails, so no orphan "pending" row is left behind. */
export async function abandonUpload(documentId: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(documentId).success) return failed("Unknown document.");
  await supabase.from("documents").delete().eq("business_id", business.id).eq("id", documentId).eq("processing_status", "pending");
  refresh();
  return { ok: true };
}

export async function reprocessDocument(id: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown document.");
  const doc = await loadDoc(supabase, business.id, id);
  if (!doc) return failed("That document no longer exists.");
  const result = await processDocument(supabase, doc);
  refresh();
  return result.ok ? { ok: true, message: result.warning ?? "Document reprocessed" } : { ok: false, message: result.error };
}

// Notes ------------------------------------------------------------------------

const noteSchema = metaSchema.extend({
  body: z.string().min(1, "Write something.").max(200_000, "Notes are limited to 200,000 characters."),
});

export async function createNote(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult<{ id: string }>> {
  const { user, business, supabase } = await actionContext();
  const parsed = noteSchema.safeParse(formObject(formData));
  if (!parsed.success) return invalid(parsed.error);

  const { data, error } = await supabase
    .from("documents")
    .insert({ business_id: business.id, source: "note", body: parsed.data.body, ...metaRow(parsed.data) })
    .select("*")
    .single();
  if (error || !data) return failed("We couldn't save the note. Nothing was changed.", error);

  const result = await processDocument(supabase, data as KbDocument);
  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "document.note_created",
    entityType: "document",
    entityId: data.id,
    metadata: { title: parsed.data.title },
  });
  refresh();
  return {
    ok: true,
    message: result.ok ? "Note saved" : `Note saved, but indexing failed: ${result.error}`,
    data: { id: data.id },
  };
}

export async function updateDocument(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown document.");
  const doc = await loadDoc(supabase, business.id, id);
  if (!doc) return failed("That document no longer exists.");

  const raw = formObject(formData);
  const parsed = (doc.source === "note" ? noteSchema : metaSchema).safeParse(raw);
  if (!parsed.success) return invalid(parsed.error);

  const row: Record<string, unknown> = metaRow(parsed.data);
  const bodyChanged = doc.source === "note" && "body" in parsed.data && parsed.data.body !== doc.body;
  if (bodyChanged) row.body = (parsed.data as z.infer<typeof noteSchema>).body;

  const { data, error } = await supabase.from("documents").update(row).eq("business_id", business.id).eq("id", id).select("*");
  if (error?.code === "23503") return { ok: false, message: "The linked folder, project or contact no longer exists." };
  if (error) return failed("We couldn't save your changes. Nothing was changed.", error);
  if (!data?.length) return failed("That document no longer exists.");

  // Titles live in chunk metadata, and note text is the content, so re-index on change.
  let warning: string | undefined;
  if (bodyChanged || parsed.data.title !== doc.title) {
    const result = await processDocument(supabase, data[0] as KbDocument);
    if (!result.ok) warning = `Saved, but re-indexing failed: ${result.error}`;
  }

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "document.updated",
    entityType: "document",
    entityId: id,
    metadata: { title: parsed.data.title },
  });
  refresh();
  return warning ? { ok: false, message: warning } : { ok: true, message: "Document updated" };
}

export async function deleteDocument(id: string): Promise<ActionResult> {
  const { user, business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown document.");
  const doc = await loadDoc(supabase, business.id, id);
  if (!doc) return failed("That document no longer exists.");

  // Row first: its chunks cascade, so the content leaves search and AI retrieval immediately.
  const { error } = await supabase.from("documents").delete().eq("business_id", business.id).eq("id", id);
  if (error) return failed("We couldn't delete the document. Nothing was changed.", error);

  if (doc.file_path) {
    const { error: storageError } = await supabase.storage.from("documents").remove([doc.file_path]);
    if (storageError) console.error("[kb] orphaned storage object", doc.file_path, storageError.message);
  }

  await logActivity(supabase, {
    businessId: business.id,
    actorType: "user",
    actorId: user.id,
    action: "document.deleted",
    entityType: "document",
    entityId: id,
    metadata: { title: doc.title },
  });
  redirect("/knowledge");
}

/** Short-lived link for downloading a private file. */
export async function getDownloadUrl(id: string): Promise<ActionResult<{ url: string }>> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown document.");
  const doc = await loadDoc(supabase, business.id, id);
  if (!doc?.file_path) return failed("This document has no file to download.");
  const { data, error } = await supabase.storage
    .from("documents")
    .createSignedUrl(doc.file_path, 60, { download: doc.file_name ?? true });
  if (error || !data) return failed("We couldn't create a download link.", error);
  return { ok: true, data: { url: data.signedUrl } };
}

// Folders ----------------------------------------------------------------------

const folderName = z.string().trim().min(1, "Name the folder.").max(120, "Keep it under 120 characters.");

export async function createFolder(_prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const parsed = folderName.safeParse(formData.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };
  const { error } = await supabase.from("kb_folders").insert({ business_id: business.id, name: parsed.data });
  if (error?.code === "23505") return { ok: false, fieldErrors: { name: "A folder with this name already exists." } };
  if (error) return failed("We couldn't create the folder.", error);
  refresh();
  return { ok: true, message: "Folder created" };
}

export async function renameFolder(id: string, _prev: ActionResult<unknown>, formData: FormData): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  const parsed = folderName.safeParse(formData.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };
  const { data, error } = await supabase
    .from("kb_folders")
    .update({ name: parsed.data })
    .eq("business_id", business.id)
    .eq("id", id)
    .select("id");
  if (error?.code === "23505") return { ok: false, fieldErrors: { name: "A folder with this name already exists." } };
  if (error) return failed("We couldn't rename the folder.", error);
  if (!data?.length) return failed("That folder no longer exists.");
  refresh();
  return { ok: true, message: "Folder renamed" };
}

export async function deleteFolder(id: string): Promise<ActionResult> {
  const { business, supabase } = await actionContext();
  if (!uuid.safeParse(id).success) return failed("Unknown folder.");
  const { data, error } = await supabase.from("kb_folders").delete().eq("business_id", business.id).eq("id", id).select("id");
  if (error) return failed("We couldn't delete the folder.", error);
  if (!data?.length) return failed("That folder no longer exists.");
  redirect("/knowledge");
}
