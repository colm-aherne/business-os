import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { KbDocument } from "@/lib/domain";
import { chunkText, estimateTokens } from "./chunk";
import { embed, embeddingsEnabled } from "./embed";
import { ExtractionError, extractText } from "./extract";
import { FILE_TYPES, MAX_UPLOAD_BYTES, fileExt } from "./file-types";

export type ProcessResult = { ok: true; chunks: number; embedded: boolean; warning?: string } | { ok: false; error: string };

/**
 * Extract → chunk → (embed) → store. Runs as the signed-in user, so RLS covers
 * every read and write. Status moves pending → processing → ready | failed,
 * and the outcome is always written back so the UI never shows a stale state.
 */
export async function processDocument(supabase: SupabaseClient, doc: KbDocument): Promise<ProcessResult> {
  const setStatus = (fields: Record<string, unknown>) =>
    supabase.from("documents").update(fields).eq("id", doc.id).eq("business_id", doc.business_id);

  await setStatus({ processing_status: "processing", processing_error: null });

  try {
    let text: string;
    if (doc.source === "note") {
      text = doc.body ?? "";
    } else {
      if (!doc.file_path || !doc.file_name) throw new ExtractionError("This document has no file.");
      const ext = fileExt(doc.file_name);
      if (!ext || doc.content_type !== FILE_TYPES[ext].mime) throw new ExtractionError("This file type isn't supported.");

      const { data: blob, error } = await supabase.storage.from("documents").download(doc.file_path);
      if (error || !blob) throw new ExtractionError("The file wasn't found in storage. Upload it again.");
      if (blob.size > MAX_UPLOAD_BYTES) throw new ExtractionError("This file is larger than 25 MB.");
      if (blob.size === 0) throw new ExtractionError("This file is empty.");

      text = await extractText(new Uint8Array(await blob.arrayBuffer()), ext);
      // Record the real size from storage rather than what the browser claimed.
      await setStatus({ size_bytes: blob.size });
    }

    const chunks = chunkText(text);
    if (chunks.length === 0) {
      throw new ExtractionError(
        doc.source === "note" ? "This note is empty." : "No text was found. Scanned PDFs need text recognition first.",
      );
    }

    let embeddings: number[][] | null = null;
    let warning: string | undefined;
    if (embeddingsEnabled()) {
      try {
        embeddings = await embed(chunks);
      } catch (e) {
        warning = "Indexed for keyword search, but AI embeddings failed. Reprocess to retry.";
        console.error("[kb] embedding failed for", doc.id, e instanceof Error ? e.message : e);
      }
    }

    // Replace any earlier chunks for this document.
    const { error: delError } = await supabase.from("document_chunks").delete().eq("document_id", doc.id);
    if (delError) throw new Error(`Could not clear old chunks: ${delError.message}`);

    const rows = chunks.map((content, i) => ({
      business_id: doc.business_id,
      document_id: doc.id,
      chunk_index: i,
      content,
      token_count: estimateTokens(content),
      embedding: embeddings ? JSON.stringify(embeddings[i]) : null,
      metadata: { title: doc.title, source: doc.source },
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await supabase.from("document_chunks").insert(rows.slice(i, i + 200));
      if (error) throw new Error(`Could not store chunks: ${error.message}`);
    }

    await setStatus({
      processing_status: "ready",
      processing_error: warning ?? null,
      extracted_chars: text.length,
    });
    return { ok: true, chunks: chunks.length, embedded: !!embeddings, warning };
  } catch (e) {
    const message = e instanceof ExtractionError ? e.message : "Processing failed. Try again, or re-upload the file.";
    if (!(e instanceof ExtractionError)) console.error("[kb] processing failed for", doc.id, e);
    await setStatus({ processing_status: "failed", processing_error: message });
    return { ok: false, error: message };
  }
}
