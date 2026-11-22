import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import type { NavItem } from "@/lib/navigation";

/** A module page that exists in the shell but whose features arrive in a later phase. */
export function ModulePlaceholder({
  item,
  phase,
  emptyTitle,
  emptyDescription,
  capabilities,
}: {
  item: NavItem;
  phase: string;
  emptyTitle: string;
  emptyDescription: string;
  capabilities: string[];
}) {
  return (
    <>
      <PageHeader
        title={item.label}
        description={item.description}
        actions={<Badge variant="outline" className="text-muted-foreground">{phase}</Badge>}
      />
      <EmptyState icon={item.icon} title={emptyTitle} description={emptyDescription} />
      <section aria-labelledby="planned" className="mt-8">
        <h2 id="planned" className="mb-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Planned for this module
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {capabilities.map((c) => (
            <li key={c} className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">
              {c}
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
