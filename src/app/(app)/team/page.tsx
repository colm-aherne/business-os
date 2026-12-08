import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersRound } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { loadTeamBoard } from "@/lib/data/team-tasks";
import { shareText } from "@/lib/team-tasks";
import { EmployeeButton, FindWorkButton, PersonCard, type PersonView } from "./_components/team-board";

export const metadata: Metadata = { title: "Team tasks" };

/** Find work (a Server Action on this page) reads the mailboxes, the website form and five Outreach sheets, then asks the AI. */
export const maxDuration = 60;

/**
 * Team tasks: the people who do Ringly's work and what each of them has on. Find work turns everything waiting
 * (cold-email replies, inbox emails, website enquiries, CRM follow-ups) into tasks and the AI picks who does each.
 */
export default function TeamPage() {
  return (
    <>
      <PageHeader
        title="Team tasks"
        description="Add each person by their ringly.ie email and say what they handle. Find work turns everything waiting on Ringly into tasks and the AI gives each one to the right person. Move any task by hand; the AI never undoes your choice."
        actions={
          <>
            <EmployeeButton />
            <FindWorkButton />
          </>
        }
      />
      <Suspense fallback={<ListSkeleton />}>
        <Board />
      </Suspense>
    </>
  );
}

async function Board() {
  const { employees, open, doneThisWeek } = await loadTeamBoard();
  if (employees.length === 0) {
    return (
      <EmptyState
        icon={UsersRound}
        title="Nobody in the team yet"
        description="Add each person with their ringly.ie email and what they handle (for example: calls to dental practices, replies to cold emails, the website and software). Then press Find work."
        action={<EmployeeButton label="Add the first person" />}
      />
    );
  }

  const choices = employees.filter((e) => e.active).map((e) => ({ id: e.id, name: e.name }));
  const people: PersonView[] = employees.map((e) => {
    const tasks = open.get(e.id) ?? [];
    return {
      employee: e,
      tasks,
      doneThisWeek: doneThisWeek.get(e.id) ?? 0,
      share: shareText(e.name.split(/\s+/)[0], tasks),
    };
  });
  const nobody = open.get("") ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {nobody.length > 0 && (
        <PersonCard person={{ employee: null, tasks: nobody, doneThisWeek: 0, share: "" }} choices={choices} />
      )}
      {people.map((p) => (
        <PersonCard key={p.employee!.id} person={p} choices={choices} />
      ))}
    </div>
  );
}
