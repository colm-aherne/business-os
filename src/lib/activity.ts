import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type ActorType = "user" | "ai" | "system" | "integration";

/**
 * Append an entry to the business audit trail (activity_logs is insert-only).
 * Logging failures are reported but never undo the operation that was logged.
 */
export async function logActivity(
  supabase: SupabaseClient,
  entry: {
    businessId: string;
    actorType: ActorType;
    actorId?: string | null;
    action: string;
    entityType?: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
  },
) {
  const { error } = await supabase.from("activity_logs").insert({
    business_id: entry.businessId,
    actor_type: entry.actorType,
    actor_id: entry.actorId ?? null,
    action: entry.action,
    entity_type: entry.entityType ?? null,
    entity_id: entry.entityId ?? null,
    metadata: entry.metadata ?? {},
  });
  if (error) console.error("[activity] failed to log", entry.action, error.message);
}
