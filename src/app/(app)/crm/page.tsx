import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Columns3, List, SearchX, Users } from "lucide-react";
import { ContactTypeBadge, PriorityBadge, StageBadge } from "@/components/badges";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { SearchInput, SelectFilter, ViewTabs } from "@/components/url-filters";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { CONTACT_SORTS, listContacts, listPipelineStages, type ContactFilters } from "@/lib/data/crm";
import { CONTACT_TYPES, CONTACT_TYPE_LABEL, PRIORITIES, PRIORITY_LABEL, contactName } from "@/lib/domain";
import { formatDate, formatRelative, todayIn } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NewContactButton } from "./_components/contact-form";
import { PipelineBoard } from "./_components/pipeline-board";

export const metadata: Metadata = { title: "CRM" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default function CrmPage({ searchParams }: PageProps<"/crm">) {
  return (
    <>
      <PageHeader
        title="CRM"
        description="Leads, customers, contact profiles and interactions."
        actions={
          <Suspense fallback={<Skeleton className="h-8 w-32 rounded-lg" />}>
            <NewContact />
          </Suspense>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <CrmContent searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function NewContact() {
  const stages = await listPipelineStages();
  return <NewContactButton stages={stages} />;
}

async function CrmContent({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const filters: ContactFilters = {
    q: one(sp.q),
    type: one(sp.type),
    stage: one(sp.stage),
    priority: one(sp.priority),
    sort: one(sp.sort),
    archived: one(sp.archived),
  };
  const view = one(sp.view) === "pipeline" ? "pipeline" : "list";
  const { business } = await requireBusiness();
  const [stages, contacts] = await Promise.all([listPipelineStages(), listContacts(filters)]);
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const today = todayIn(business.timezone);
  const filtered = Boolean(filters.q || filters.type || filters.stage || filters.priority || filters.archived);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput placeholder="Search name, company, email…" className="w-full sm:w-72" />
        <SelectFilter
          param="type"
          label="Contact type"
          allLabel="All types"
          options={CONTACT_TYPES.map((t) => ({ value: t, label: CONTACT_TYPE_LABEL[t] }))}
        />
        {view === "list" && (
          <SelectFilter
            param="stage"
            label="Pipeline stage"
            allLabel="All stages"
            options={[...stages.map((s) => ({ value: s.id, label: s.name })), { value: "none", label: "No stage" }]}
          />
        )}
        <SelectFilter
          param="priority"
          label="Priority"
          allLabel="Any priority"
          options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
        />
        {view === "list" && (
          <SelectFilter
            param="sort"
            label="Sort by"
            allLabel={`Sort: ${CONTACT_SORTS.recent.label}`}
            options={Object.entries(CONTACT_SORTS)
              .filter(([k]) => k !== "recent")
              .map(([k, v]) => ({ value: k, label: `Sort: ${v.label}` }))}
          />
        )}
        <SelectFilter
          param="archived"
          label="Archived contacts"
          allLabel="Active"
          options={[{ value: "1", label: "Archived" }]}
          className="min-w-28"
        />
        <div className="ml-auto">
          <ViewTabs
            defaultValue="list"
            options={[
              { value: "list", label: "List", icon: <List /> },
              { value: "pipeline", label: "Pipeline", icon: <Columns3 /> },
            ]}
          />
        </div>
      </div>

      {contacts.length === 0 ? (
        filtered ? (
          <EmptyState icon={SearchX} title="No matching contacts" description="Try a different search or clear the filters." />
        ) : (
          <EmptyState
            icon={Users}
            title="No contacts yet"
            description="Add your first lead or customer. They'll move through your pipeline from New to Won or Lost."
            action={<NewContactButton stages={stages} label="Add a contact" />}
          />
        )
      ) : view === "pipeline" ? (
        <PipelineBoard contacts={contacts} stages={stages} canSell={isAdminRole(business.role)} />
      ) : (
        <div className="overflow-hidden rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4">Name</TableHead>
                <TableHead className="hidden md:table-cell">Type</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead className="hidden lg:table-cell">Priority</TableHead>
                <TableHead className="hidden sm:table-cell">Follow-up</TableHead>
                <TableHead className="hidden xl:table-cell">Last interaction</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {contacts.map((c) => {
                const stage = c.stage_id ? stageById.get(c.stage_id) : undefined;
                const followUp = c.next_follow_up_at?.slice(0, 10);
                const due = followUp ? followUp <= today : false;
                return (
                  <TableRow key={c.id} className="relative">
                    <TableCell className="pl-4">
                      <Link href={`/crm/${c.id}`} className="font-medium after:absolute after:inset-0 hover:underline">
                        {contactName(c)}
                      </Link>
                      <p className="max-w-64 truncate text-xs text-muted-foreground">
                        {[c.company !== contactName(c) ? c.company : null, c.email].filter(Boolean).join(" · ") || " "}
                      </p>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <ContactTypeBadge type={c.contact_type} />
                    </TableCell>
                    <TableCell>
                      <StageBadge name={stage?.name ?? null} isWon={stage?.is_won} isLost={stage?.is_lost} />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <PriorityBadge priority={c.priority} />
                    </TableCell>
                    <TableCell className={cn("hidden text-sm sm:table-cell", due ? "font-medium text-warning" : "text-muted-foreground")}>
                      {followUp ? (
                        <>
                          {due && <span className="sr-only">Due: </span>}
                          {formatDate(followUp)}
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">
                      {c.last_interaction_at ? formatRelative(c.last_interaction_at) : "Never"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {contacts.length >= 200 && (
        <p className="text-xs text-muted-foreground">Showing the first 200 contacts. Narrow the search to find others.</p>
      )}
    </div>
  );
}
