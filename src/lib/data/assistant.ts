import "server-only";
import { sanitizeSearch } from "@/lib/actions/shared";
import type { AssistantMeta } from "@/lib/ai/events";
import { requireBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";

export type ConversationItem = { id: string; title: string; updated_at: string };
export type StoredMessage = { id: string; role: "user" | "assistant"; content: string; metadata: AssistantMeta; created_at: string };

export async function listConversations(q?: string): Promise<ConversationItem[]> {
  const { business } = await requireBusiness();
  const supabase = await createClient();
  let query = supabase.from("conversations").select("id, title, updated_at").eq("business_id", business.id).is("archived_at", null);
  const text = sanitizeSearch(q);
  if (text) query = query.ilike("title", `%${text}%`);
  const { data, error } = await query.order("updated_at", { ascending: false }).limit(100);
  if (error) throw new Error(`Could not load conversations: ${error.message}`);
  return data as ConversationItem[];
}

export async function getConversation(id: string): Promise<{ conversation: ConversationItem; messages: StoredMessage[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { business } = await requireBusiness();
  const supabase = await createClient();
  const { data: conversation, error } = await supabase
    .from("conversations")
    .select("id, title, updated_at")
    .eq("business_id", business.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the conversation: ${error.message}`);
  if (!conversation) return null;
  const { data: messages, error: mErr } = await supabase
    .from("messages")
    .select("id, role, content, metadata, created_at")
    .eq("conversation_id", id)
    .in("role", ["user", "assistant"])
    .order("created_at")
    .limit(400);
  if (mErr) throw new Error(`Could not load messages: ${mErr.message}`);
  return { conversation: conversation as ConversationItem, messages: messages as StoredMessage[] };
}
