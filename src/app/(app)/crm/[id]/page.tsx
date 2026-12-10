import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, FolderKanban, Globe, Mail, MapPin, MessageSquare, Phone, Sparkles } from "lucide-react";
import { ContactTypeBadge, PriorityBadge, ProjectStatusBadge } from "@/components/badges";
import { DetailSkeleton } from "@/components/list-skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { NewProjectButton, NewTaskButton } from "@/components/work/work-forms";
import { TaskList } from "@/components/work/task-list";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { contactOptions, getContactDetail, listPipelineStages } from "@/lib/data/crm";
import { listSales } from "@/lib/data/sales";
import { projectOptions } from "@/lib/data/work";
import { SERVICE_LABEL, formatMoney, isActive, salesTotals } from "@/lib/sales";
import { INTERACTION_TYPE_LABEL, contactName } from "@/lib/domain";
import { formatDate, formatDateTime, formatRelative, todayIn } from "@/lib/format";
import { EditContactButton } from "../_components/contact-form";
import { RecentEmails, RecentEmailsSkeleton } from "../_components/recent-emails";
import { ResearchCard } from "../_components/research-card";
import { RecordSaleButton, SaleActions } from "../_components/sales-controls";
import {
  ArchiveContactButton,
  DeleteContactButton,
  DeleteInteractionButton,
  FollowUpControl,
  InteractionForm,
  StageSelect,
} from "../_components/contact-controls";

export const metadata: Metadata = { title: "Contact" };

export default function ContactPage({ params, searchParams }: PageProps<"/crm/[id]">) {
  return (
    <>
      <Link href="/crm" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden />
        CRM
      </Link>
      <Suspense fallback={<DetailSkeleton />}>
        <ContactDetail params={params} searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function ContactDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const [{ business }, detail, stages, contacts, projectOpts, sales] = await Promise.all([
    requireBusiness(),
    getContactDetail(id),
    listPipelineStages(),
    contactOptions(),
    projectOptions(),
    listSales(id).catch(() => null),
  ]);
  if (!detail) notFound();
  const canSell = isAdminRole(business.role);

  const { contact, interactions, projects, tasks } = detail;
  const name = contactName(contact);
  const today = todayIn(business.timezone);
  const followUp = contact.next_follow_up_at?.slice(0, 10) ?? null;
  const openTasks = tasks.filter((t) => t.status !== "completed");
  const doneTasks = tasks.filter((t) => t.status === "completed");

  return (
    <div className="grid gap-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
            {contact.archived_at && <Badge variant="secondary">Archived</Badge>}
          </div>
          {contact.company && contact.company !== name && <p className="mt-0.5 text-muted-foreground">{contact.company}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ContactTypeBadge type={contact.contact_type} />
            <PriorityBadge priority={contact.priority} />
            {contact.tags.map((t) => (
              <Badge key={t} variant="outline" className="font-normal text-muted-foreground">
                #{t}
              </Badge>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StageSelect contactId={contact.id} stageId={contact.stage_id} stages={stages} canSell={canSell} />
          <EditContactButton contact={contact} stages={stages} />
          <ArchiveContactButton contactId={contact.id} archived={!!contact.archived_at} />
          <DeleteContactButton contactId={contact.id} name={name} />
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="grid content-start gap-6 lg:col-span-2">
          {canSell && <ResearchCard contactId={contact.id} website={contact.website} firstName={contact.first_name} />}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <MessageSquare className="size-4 text-muted-foreground" aria-hidden />
                Interactions
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <InteractionForm contactId={contact.id} today={today} />
              {interactions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No interactions logged yet.</p>
              ) : (
                <ol className="relative grid gap-4 border-l pl-5">
                  {interactions.map((i) => (
                    <li key={i.id} className="relative">
                      <span className="absolute top-1.5 -left-[1.42rem] size-2 rounded-full bg-muted-foreground/50" aria-hidden />
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{INTERACTION_TYPE_LABEL[i.type]}</span>
                          {" · "}
                          <time dateTime={i.occurred_at} title={formatDateTime(i.occurred_at, business.timezone)}>
                            {formatRelative(i.occurred_at)}
                          </time>
                          {i.actor_type === "ai" && (
                            <span className="ml-2 inline-flex items-center gap-1 text-ai">
                              <Sparkles className="size-3" aria-hidden />
                              AI
                            </span>
                          )}
                        </p>
                        <DeleteInteractionButton id={i.id} />
                      </div>
                      <p className="mt-1 text-sm whitespace-pre-wrap">{i.description}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Tasks</CardTitle>
              <NewTaskButton
                projects={projectOpts}
                contacts={contacts}
                defaults={{ contact_id: contact.id }}
                variant="outline"
                size="sm"
                label="Add task"
              />
            </CardHeader>
            <CardContent className="grid gap-3">
              <TaskList
                tasks={openTasks}
                projects={projectOpts}
                contacts={contacts}
                showContact={false}
                emptyText="No open tasks for this contact."
              />
              {doneTasks.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
                    {doneTasks.length} completed
                  </summary>
                  <div className="mt-3">
                    <TaskList tasks={doneTasks} projects={projectOpts} contacts={contacts} showContact={false} />
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Follow-up</CardTitle>
            </CardHeader>
            <CardContent>
              <FollowUpControl contactId={contact.id} date={followUp} due={!!followUp && followUp <= today} />
              <p className="mt-3 text-xs text-muted-foreground">
                Last interaction: {contact.last_interaction_at ? formatRelative(contact.last_interaction_at) : "never"}
              </p>
            </CardContent>
          </Card>

          {canSell && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="text-base">Sales</CardTitle>
                <RecordSaleButton key={String(sp.sale)} contactId={contact.id} today={today} defaultOpen={sp.sale === "1"} label="Record" />
              </CardHeader>
              <CardContent>
                {sales === null ? (
                  <p className="text-sm text-muted-foreground">Sales are unavailable right now.</p>
                ) : sales.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nothing sold to this contact yet. When they buy, record it here so it counts in Growth.</p>
                ) : (
                  <>
                    <ul className="grid gap-3">
                      {sales.map((s) => {
                        const active = isActive(s, today);
                        return (
                          <li key={s.id} className="grid gap-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium">{s.description || SERVICE_LABEL[s.service]}</span>
                              <SaleActions id={s.id} ended={!!s.ended_at} today={today} />
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {s.setup_amount > 0 && <>{formatMoney(s.setup_amount)} setup</>}
                              {s.setup_amount > 0 && s.monthly_amount > 0 && " + "}
                              {s.monthly_amount > 0 && <>{formatMoney(s.monthly_amount)}/month</>}
                              {" · since "}
                              {formatDate(s.started_at)}
                              {s.ended_at ? ` · cancelled ${formatDate(s.ended_at)}` : active ? "" : " · not started"}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                    <p className="mt-3 border-t pt-3 text-xs text-muted-foreground">
                      Paid so far: <span className="font-medium text-foreground">{formatMoney(salesTotals(sales, today).revenueToDate)}</span>
                    </p>
                  </>
                )}
              </CardContent>
            </Card>
          )}

          <Suspense fallback={<RecentEmailsSkeleton />}>
            <RecentEmails email={contact.email} name={contact.first_name || name} />
          </Suspense>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Details</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm">
                <DetailRow icon={Mail} label="Email">
                  {contact.email ? (
                    <a href={`mailto:${contact.email}`} className="hover:underline">
                      {contact.email}
                    </a>
                  ) : null}
                </DetailRow>
                <DetailRow icon={Phone} label="Phone">
                  {contact.phone ? (
                    <a href={`tel:${contact.phone}`} className="hover:underline">
                      {contact.phone}
                    </a>
                  ) : null}
                </DetailRow>
                <DetailRow icon={Globe} label="Website">
                  {contact.website ? (
                    <a href={contact.website} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
                      {contact.website.replace(/^https?:\/\//, "")}
                    </a>
                  ) : null}
                </DetailRow>
                <DetailRow icon={MapPin} label="Address">
                  {contact.address}
                </DetailRow>
              </dl>
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t pt-4 text-xs">
                <div>
                  <dt className="text-muted-foreground">Lead source</dt>
                  <dd className="mt-0.5">{contact.lead_source ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Added</dt>
                  <dd className="mt-0.5">{formatDate(contact.created_at)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <FolderKanban className="size-4 text-muted-foreground" aria-hidden />
                Projects
              </CardTitle>
              <NewProjectButton contacts={contacts} defaultContactId={contact.id} variant="outline" size="sm" label="Add" />
            </CardHeader>
            <CardContent>
              {projects.length === 0 ? (
                <p className="text-sm text-muted-foreground">No projects for this contact.</p>
              ) : (
                <ul className="grid gap-3">
                  {projects.map((p) => (
                    <li key={p.id}>
                      <div className="flex items-center justify-between gap-2">
                        <Link href={`/projects/${p.id}`} className="truncate text-sm font-medium hover:underline">
                          {p.name}
                        </Link>
                        <ProjectStatusBadge status={p.status} />
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <Progress value={p.progress} className="h-1" aria-label={`${p.name} progress`} />
                        <span className="text-xs text-muted-foreground tabular-nums">{p.progress}%</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {contact.notes && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Notes</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm whitespace-pre-wrap text-muted-foreground">{contact.notes}</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailRow({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <dt className="sr-only">{label}</dt>
        <dd className="break-words">{children || <span className="text-muted-foreground">No {label.toLowerCase()}</span>}</dd>
      </div>
    </div>
  );
}
