import { after, type NextRequest } from "next/server";
import { z } from "zod";
import { logActivity } from "@/lib/activity";
import type { AssistantMeta, ChatEvent } from "@/lib/ai/events";
import { runTurn, titleFor, type HistoryItem } from "@/lib/ai/orchestrator";
import { systemPrompt } from "@/lib/ai/prompt";
import { getActiveBusiness, getCurrentUser, isAdminRole } from "@/lib/auth/dal";
import { todayIn } from "@/lib/format";
import { getGmailConnection, gmailUsable } from "@/lib/integrations/gmail-account";
import { createClient } from "@/lib/supabase/server";

/*
 * POST /api/assistant/chat  { conversationId?, message }  →  newline-delimited JSON events (see lib/ai/events.ts).
 * The PRD's AI request lifecycle: check the user and business, load the conversation, send the request with the
 * permitted tools, validate and run each tool call, save the results, and return the confirmed outcome.
 */

const body = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "Write a message.").max(8000, "Keep messages under 8,000 characters."),
  /** The page the chat bubble was opened on, e.g. "Cold email". Context only. */
  page: z.string().trim().max(80).optional(),
});

const json = (d: unknown, status: number) => Response.json(d, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return json({ error: "Sign in first." }, 401);
  const business = await getActiveBusiness();
  if (!business) return json({ error: "Set up your business first." }, 403);

  const parsed = body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return json({ error: parsed.error.issues[0].message }, 400);
  const { message } = parsed.data;
  const supabase = await createClient();

  // The conversation (created on the first message), checked through RLS.
  let conversationId = parsed.data.conversationId;
  let history: HistoryItem[] = [];
  if (conversationId) {
    const { data: conv } = await supabase.from("conversations").select("id").eq("business_id", business.id).eq("id", conversationId).maybeSingle();
    if (!conv) return json({ error: "That conversation no longer exists." }, 404);
    const { data: msgs, error } = await supabase
      .from("messages")
      .select("id, role, content")
      .eq("conversation_id", conversationId)
      .in("role", ["user", "assistant"])
      .order("created_at", { ascending: false })
      .limit(24);
    if (error) return json({ error: "Couldn't load the conversation." }, 500);
    // Tell the model what became of earlier proposals, so it doesn't repeat or misreport them.
    const { data: acts } = await supabase
      .from("ai_actions")
      .select("message_id, description, status")
      .eq("conversation_id", conversationId)
      .order("created_at");
    const byMsg = new Map<string, string[]>();
    for (const a of (acts ?? []) as { message_id: string | null; description: string; status: string }[]) {
      if (!a.message_id) continue;
      const label = a.status === "succeeded" ? "done" : a.status === "pending_approval" ? "still waiting for approval" : a.status.replace("_", " ");
      byMsg.set(a.message_id, [...(byMsg.get(a.message_id) ?? []), `${a.description} (${label})`]);
    }
    history = ((msgs as (HistoryItem & { id?: string })[]) ?? [])
      .reverse()
      .filter((m) => m.content || (m.id && byMsg.has(m.id)))
      .map((m) => {
        const notes = m.id ? byMsg.get(m.id) : undefined;
        return notes ? { role: m.role, content: `${m.content}
[Proposals from this reply: ${notes.join("; ")}]` } : { role: m.role, content: m.content };
      });
  } else {
    const { data: conv, error } = await supabase
      .from("conversations")
      .insert({ business_id: business.id, title: message.replace(/\s+/g, " ").slice(0, 60) })
      .select("id")
      .single();
    if (error || !conv) return json({ error: "Couldn't start a conversation." }, 500);
    conversationId = conv.id as string;
  }

  const { data: userMsg, error: userErr } = await supabase
    .from("messages")
    .insert({ business_id: business.id, conversation_id: conversationId, role: "user", content: message })
    .select("id")
    .single();
  if (userErr || !userMsg) return json({ error: "Couldn't save your message." }, 500);

  const [{ data: biz }, gmail] = await Promise.all([
    supabase.from("businesses").select("description").eq("id", business.id).single(),
    getGmailConnection(supabase, business.id).catch(() => null),
  ]);
  const gmailOn = !!gmail && gmailUsable(gmail);
  const admin = isAdminRole(business.role);
  const system = systemPrompt({
    name: business.name,
    industry: business.industry,
    description: (biz?.description as string | null) ?? null,
    timezone: business.timezone,
    today: todayIn(business.timezone),
    ownerName: user.displayName,
    gmail: gmailOn ? (gmail?.email ?? "your account") : null,
    admin,
    page: parsed.data.page?.replace(/[^\p{L}\p{N} →&/-]/gu, "") || null,
  });

  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort());
  const turn = runTurn({
    ctx: { supabase, businessId: business.id, timezone: business.timezone, businessName: business.name },
    system,
    history,
    message,
    signal: abort.signal,
    conversationId,
    connected: { gmail: gmailOn, admin },
  });
  const firstExchange = history.length === 0;
  const startedAt = Date.now();
  const convId = conversationId;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(ev)}\n`));
        } catch {
          // client went away; keep going so the answer is still saved
        }
      };
      send({ type: "meta", conversationId: convId, provider: turn.provider ?? "none", userMessageId: userMsg.id as string });

      for await (const ev of turn.events) send(ev);

      const r = turn.result;
      const meta: AssistantMeta = {
        provider: r.provider,
        model: r.model || undefined,
        tools: r.tools,
        sources: r.sources,
        actionIds: r.actions.map((a) => a.id),
        usage: r.usage,
        durationMs: Date.now() - startedAt,
        ...(abort.signal.aborted ? { stopped: true } : {}),
        ...(r.error ? { error: r.error } : {}),
      };
      const { data: saved } = await supabase
        .from("messages")
        .insert({ business_id: business.id, conversation_id: convId, role: "assistant", content: r.text, metadata: meta })
        .select("id")
        .single();
      if (saved?.id && r.actions.length) {
        await supabase.from("ai_actions").update({ message_id: saved.id }).in("id", r.actions.map((a) => a.id)).is("message_id", null);
      }
      await supabase.from("conversations").update({ archived_at: null }).eq("id", convId); // bumps updated_at

      if (r.tools.length) {
        await logActivity(supabase, {
          businessId: business.id,
          actorType: "ai",
          action: "ai.turn",
          entityType: "conversation",
          entityId: convId,
          metadata: { tools: r.tools.map((t) => t.name), provider: r.provider },
        });
      }
      send({ type: "done", messageId: (saved?.id as string) ?? "", sources: r.sources });
      controller.close();

      if (firstExchange && r.text) {
        after(async () => {
          const title = await titleFor(message, r.text);
          await supabase.from("conversations").update({ title }).eq("id", convId);
        });
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
