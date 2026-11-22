import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { History } from "lucide-react";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { listActions } from "@/lib/ai/actions";
import { aiStatus } from "@/lib/ai/config";
import { requireBusiness } from "@/lib/auth/dal";
import { createClient } from "@/lib/supabase/server";
import { getConversation, listConversations } from "@/lib/data/assistant";
import { ChatPanel, type ChatMessage } from "./_components/chat-panel";
import { ConversationList } from "./_components/conversation-list";

export const metadata: Metadata = { title: "AI Command Centre" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function AssistantPage({ searchParams }: PageProps<"/assistant">) {
  return (
    <Suspense fallback={<AssistantSkeleton />}>
      <CommandCentre searchParams={searchParams} />
    </Suspense>
  );
}

async function CommandCentre({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const id = one(sp.c) ?? null;
  const [items, convo] = await Promise.all([listConversations(), id ? getConversation(id) : Promise.resolve(null)]);
  if (id && !convo) notFound();
  const status = aiStatus();

  const { business } = await requireBusiness();
  const actions = convo ? await listActions(await createClient(), business.id, { conversationId: convo.conversation.id }) : [];
  const initial: ChatMessage[] = (convo?.messages ?? []).map((m) => ({
    id: m.id,
    role: m.role,
    content: m.content,
    meta: m.metadata,
    actions: actions.filter((a) => a.messageId === m.id || (m.metadata?.actionIds ?? []).includes(a.id)).reverse(),
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <div className="sticky top-20">
          <ConversationList items={items} activeId={id} />
        </div>
      </aside>
      <section aria-label="Chat" className="min-w-0">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{convo?.conversation.title ?? "AI Command Centre"}</h1>
          <Link href="/assistant/actions" className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
            <History className="size-4" aria-hidden />
            AI actions
          </Link>
          <details className="lg:hidden">
            <summary className="cursor-pointer text-sm text-muted-foreground">Conversations</summary>
            <div className="absolute right-4 z-20 mt-2 w-72 rounded-xl border bg-popover p-3 shadow-lg">
              <ConversationList items={items} activeId={id} />
            </div>
          </details>
        </div>
        {/* Remount per conversation so its messages load fresh. */}
        <ChatPanel key={id ?? "new"} conversationId={id} initial={initial} available={status.chat !== null} providerLabel={status.chatLabel} />
      </section>
    </div>
  );
}

function AssistantSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[15rem_1fr]">
      <Skeleton className="hidden h-80 rounded-xl lg:block" />
      <div className="grid gap-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 rounded-xl" />
      </div>
    </div>
  );
}
