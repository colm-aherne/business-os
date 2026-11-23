"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckSquare, FileText, FolderKanban, Loader2, LogOut, Search, Sparkles, User } from "lucide-react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { signOut } from "@/lib/auth/actions";
import { searchRecords, type SearchResult } from "@/lib/actions/search";
import { allNav } from "@/lib/navigation";
import { useRole, visibleTo } from "./role-store";

const KIND = {
  contact: { label: "Contacts", icon: User },
  project: { label: "Projects", icon: FolderKanban },
  task: { label: "Tasks", icon: CheckSquare },
  document: { label: "Documents", icon: FileText },
} as const;

/**
 * Global command palette (⌘K / Ctrl+K): jump to any page, search contacts,
 * projects, tasks and documents, or run an account action.
 */
export function CommandPalette({ open, onOpenChange, canSignOut = true }: { open: boolean; onOpenChange: (open: boolean) => void; canSignOut?: boolean }) {
  const router = useRouter();
  const role = useRole();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  // Debounced record search; stale responses are ignored.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResults([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await searchRecords(q);
        if (!cancelled) setResults(r);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [query]);

  function close() {
    onOpenChange(false);
    setQuery("");
  }

  function go(href: string) {
    close();
    router.push(href);
  }

  const q = query.trim().toLowerCase();
  const nav = visibleTo(allNav, role);
  const pages = q ? nav.filter((n) => n.label.toLowerCase().includes(q) || n.keywords.some((k) => k.includes(q))) : nav;
  const grouped = (Object.keys(KIND) as (keyof typeof KIND)[])
    .map((kind) => ({ kind, items: results.filter((r) => r.kind === kind) }))
    .filter((g) => g.items.length > 0);
  const showActions = !q || "ask ai assistant sign out log out".includes(q);

  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Command palette"
      description="Search records, pages and commands"
    >
      <Command shouldFilter={false}>
        <CommandInput placeholder="Search contacts, projects, tasks, documents…" value={query} onValueChange={setQuery} />
        <CommandList>
          {!loading && <CommandEmpty>{q.length >= 2 ? "No matches." : "Type to search."}</CommandEmpty>}
          {loading && grouped.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Searching…
            </div>
          )}

          {grouped.map(({ kind, items }) => {
            const Icon = KIND[kind].icon;
            return (
              <CommandGroup key={kind} heading={KIND[kind].label}>
                {items.map((r) => (
                  <CommandItem key={`${r.kind}-${r.id}`} value={`${r.kind}-${r.id}`} onSelect={() => go(r.href)}>
                    <Icon aria-hidden />
                    <span className="truncate">{r.title}</span>
                    {r.subtitle && <span className="ml-auto truncate text-xs text-muted-foreground">{r.subtitle}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            );
          })}

          {pages.length > 0 && (
            <>
              {grouped.length > 0 && <CommandSeparator />}
              <CommandGroup heading="Go to">
                {pages.map((item) => (
                  <CommandItem key={item.href} value={`page-${item.href}`} onSelect={() => go(item.href)}>
                    <item.icon aria-hidden />
                    {item.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}

          {q.length >= 2 && (
            <CommandGroup heading="Search">
              <CommandItem value="search-knowledge" onSelect={() => go(`/knowledge?q=${encodeURIComponent(query.trim())}`)}>
                <Search aria-hidden />
                Search inside documents for “{query.trim()}”
              </CommandItem>
            </CommandGroup>
          )}

          {showActions && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Actions">
                <CommandItem value="ask-ai" onSelect={() => go("/assistant")}>
                  <Sparkles className="text-ai" aria-hidden />
                  Ask the AI assistant
                </CommandItem>
                {canSignOut && (
                  <CommandItem
                    value="sign-out"
                    onSelect={() => {
                      close();
                      void signOut();
                    }}
                  >
                    <LogOut aria-hidden />
                    Sign out
                  </CommandItem>
                )}
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
