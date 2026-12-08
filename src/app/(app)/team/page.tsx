import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersRound } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ListSkeleton } from "@/components/list-skeleton";
import { PageHeader } from "@/components/page-header";
import { listEmployees, loadTeamBoard } from "@/lib/data/team-tasks";
import { shareText } from "@/lib/team-tasks";
import { AddWorkButton, EmployeeButton, PersonCard, type PersonView } from "./_components/team-board";

export const metadata: Metadata = { title: "Team tasks" };

/**
 * Team tasks: the people who do Ringly's work and what each of them has on. The owner writes the work (Add work) and
 * picks who does it; nothing is found or assigned automatically.
 */
export default function TeamPage() {
  return (
    <>
      <PageHeader
        title="Team tasks"
        description="Use Add work to write what needs doing and pick who does it. Each card shows what that person has on, ready to copy to them on WhatsApp."
        actions={
          <>
            <EmployeeButton />
            <Suspense fallback={null}>
              <AddWork />
            </Suspense>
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
        description="Add each person with their ringly.ie email. Then use Add work to give them tasks."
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

  return (
    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {people.map((p) => (
        <PersonCard key={p.employee.id} person={p} choices={choices} />
      ))}
    </div>
  );
}

async function AddWork() {
  const people = (await listEmployees()).filter((e) => e.active).map((e) => ({ id: e.id, name: e.name }));
  return <AddWorkButton people={people} />;
}
