"use client";

import Link from "next/link";
import { useState } from "react";
import { MessageSquarePlus, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { FormDialog, errorFor } from "@/components/form-dialog";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { deleteConversation, renameConversation } from "@/lib/actions/assistant";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

type Item = { id: string; title: string; updated_at: string };

export function ConversationList({ items, activeId }: { items: Item[]; activeId: string | null }) {
  const [q, setQ] = useState("");
  const shown = q ? items.filter((c) => c.title.toLowerCase().includes(q.toLowerCase())) : items;
  return (
    <div className="grid content-start gap-2">
      <Button asChild variant="outline" className="justify-start">
        <Link href="/assistant">
          <MessageSquarePlus aria-hidden />
          New conversation
        </Link>
      </Button>
      {items.length > 5 && (
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search conversations" aria-label="Search conversations" />
      )}
      <nav aria-label="Conversations">
        <ul className="grid gap-0.5">
          {shown.map((c) => (
            <Row key={c.id} c={c} active={c.id === activeId} />
          ))}
          {items.length === 0 && <li className="px-2 py-3 text-xs text-muted-foreground">No conversations yet.</li>}
        </ul>
      </nav>
    </div>
  );
}

function Row({ c, active }: { c: Item; active: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <li className={cn("group flex items-center rounded-md hover:bg-accent", active && "bg-accent")}>
      <Link
        href={`/assistant?c=${c.id}`}
        aria-current={active ? "page" : undefined}
        className="min-w-0 flex-1 px-2.5 py-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className={cn("block truncate text-sm", active ? "font-medium" : "text-foreground/85")}>{c.title}</span>
        <span className="block text-[0.7rem] text-muted-foreground">{formatRelative(c.updated_at)}</span>
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="mr-1 opacity-60 group-hover:opacity-100" aria-label={`Options for ${c.title}`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil aria-hidden />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(true)}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <FormDialog title="Rename conversation" action={renameConversation.bind(null, c.id)} open={renaming} onOpenChange={setRenaming}>
        {(state) => (
          <FormField id={`title-${c.id}`} label="Name" error={errorFor(state, "title")}>
            {(p) => <Input {...p} name="title" defaultValue={c.title} autoFocus autoComplete="off" />}
          </FormField>
        )}
      </FormDialog>
      <ConfirmAction
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete "${c.title}"?`}
        description="The conversation and its messages are deleted. This can't be undone."
        action={() => deleteConversation(c.id)}
      />
    </li>
  );
}
