import "server-only";

// Embeddings power semantic retrieval for the AI in Phase 3. They are optional
// in Phase 2: without OPENAI_API_KEY, documents are still indexed for keyword search.

const MODEL = "text-embedding-3-small"; // 1536 dimensions, matching document_chunks.embedding
const BATCH = 64;

export function embeddingsEnabled(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

export async function embed(texts: string[]): Promise<number[][]> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error("OPENAI_API_KEY is not set");

  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input: batch }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      // Don't echo the provider's body: it can include request details.
      throw new Error(`Embedding request failed (${res.status})`);
    }
    const json = (await res.json()) as { data: { index: number; embedding: number[] }[] };
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    out.push(...sorted.map((d) => d.embedding));
  }
  return out;
}
