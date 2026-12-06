import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { aiStatus } from "@/lib/ai/config";
import { isAdminRole, requireBusiness } from "@/lib/auth/dal";
import { listTeam } from "@/lib/data/team";
import { listPipelineStages } from "@/lib/data/crm";
import { getDashboardLayout } from "@/lib/data/dashboard";
import { createClient } from "@/lib/supabase/server";
import { BusinessForm, DashboardLayoutEditor, PipelineStagesEditor, SignInForm } from "./_components/settings-forms";
import { TeamPanel } from "./_components/team";

export const metadata: Metadata = { title: "Settings" };

const permissions = [
  { level: "Read", meaning: "Look up information you're authorised to see.", policy: "Allowed" },
  { level: "Prepare", meaning: "Draft emails and propose changes without committing them.", policy: "Allowed, shown for review" },
  { level: "Execute", meaning: "Carry out a specific operation, such as creating a task.", policy: "Needs your approval" },
];

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Business configuration, AI permissions, integrations and account settings." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Business and account</CardTitle>
            <CardDescription>How Ringly Manager describes your business, and your own name.</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-64 rounded-lg" />}>
              <BusinessSection />
            </Suspense>
          </CardContent>
        </Card>

        <Card id="team" className="scroll-mt-20 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Team</CardTitle>
            <CardDescription>
              Who can use Ringly Manager for this business. Admins can do everything except delete the business; members work with the
              records (CRM, projects, tasks, knowledge base) and their own AI conversations.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-40 rounded-lg" />}>
              <TeamSection />
            </Suspense>
          </CardContent>
        </Card>

        <Card id="sign-in" className="scroll-mt-20 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Sign in on other devices</CardTitle>
            <CardDescription>
              On this computer you&apos;re signed in automatically. To use the hosted Ringly Manager on your phone or another computer, choose an email
              and password here. You sign in once on each device and stay signed in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-40 rounded-lg" />}>
              <SignInSection />
            </Suspense>
          </CardContent>
        </Card>

        <Card id="dashboard" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="text-base">Today page layout</CardTitle>
            <CardDescription>Choose which sections the Today page shows, and in what order. Changes save automatically.</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-72 rounded-lg" />}>
              <DashboardSection />
            </Suspense>
          </CardContent>
        </Card>

        <Card id="pipeline" className="scroll-mt-20">
          <CardHeader>
            <CardTitle className="text-base">CRM pipeline</CardTitle>
            <CardDescription>The stages leads move through, in order.</CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<Skeleton className="h-72 rounded-lg" />}>
              <PipelineSection />
            </Suspense>
          </CardContent>
        </Card>

        <Card id="ai" className="scroll-mt-20 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">AI</CardTitle>
            <CardDescription>What answers in the AI Command Centre and writes the daily briefing.</CardDescription>
          </CardHeader>
          <CardContent>
            <AiSection />
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">AI permissions</CardTitle>
            <CardDescription>
              How far the assistant may go on its own. Messages to other people, publishing and deleting always need your approval.
              In this version the assistant can only read. Approvals for changes come next.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y rounded-lg border">
              {permissions.map((p) => (
                <div key={p.level} className="flex items-start justify-between gap-4 px-4 py-3">
                  <div>
                    <dt className="text-sm font-medium">{p.level}</dt>
                    <dd className="mt-0.5 text-xs text-muted-foreground">{p.meaning}</dd>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-muted-foreground">
                    {p.policy}
                  </Badge>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

async function BusinessSection() {
  const { user, business } = await requireBusiness();
  if (!isAdminRole(business.role)) {
    return (
      <div className="grid gap-1 text-sm">
        <p>
          <span className="font-medium">{business.name}</span>
          {business.industry ? <span className="text-muted-foreground"> · {business.industry}</span> : null}
        </p>
        <p className="text-muted-foreground">The owner and admins manage the business&apos;s details. You&apos;re signed in as {user.email}.</p>
      </div>
    );
  }
  const supabase = await createClient();
  const { data, error } = await supabase.from("businesses").select("description").eq("id", business.id).single();
  if (error) throw new Error(`Could not load business: ${error.message}`);
  return (
    <>
      <BusinessForm business={{ ...business, description: data?.description ?? null }} displayName={user.displayName} />
      <p className="mt-4 text-xs text-muted-foreground">Signed in as {user.email}</p>
    </>
  );
}

async function SignInSection() {
  const { user } = await requireBusiness();
  return <SignInForm email={user.email} />;
}

async function TeamSection() {
  const { user, business } = await requireBusiness();
  const people = await listTeam(business);
  return <TeamPanel people={people} me={user.id} canManage={isAdminRole(business.role)} businessName={business.name} />;
}

async function DashboardSection() {
  const { business } = await requireBusiness();
  if (!isAdminRole(business.role)) return <p className="text-sm text-muted-foreground">The owner and admins choose the Today page layout.</p>;
  const layout = await getDashboardLayout();
  return <DashboardLayoutEditor initial={layout} />;
}

async function PipelineSection() {
  const stages = await listPipelineStages();
  return <PipelineStagesEditor stages={stages} />;
}

function AiSection() {
  const s = aiStatus();
  const rows: [string, string, boolean][] = [
    ["Chat and assistant", s.chatLabel, s.chat !== null],
    ["Small tasks (titles, briefing)", s.smallLabel, s.small !== null],
  ];
  return (
    <div className="grid gap-4">
      <dl className="divide-y rounded-lg border">
        {rows.map(([k, v, ok]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-sm font-medium">{k}</dt>
            <dd className={ok ? "text-sm" : "text-sm text-warning"}>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-2 text-sm text-muted-foreground">
        <p>
          <b className="text-foreground">Claude Code</b> runs the assistant through the Claude Code signed in on this computer, using your plan.
          It only works while Ringly Manager runs here, and it&apos;s locked to Ringly Manager&apos;s read-only tools: no shell, files or web.
          Choose the model with <code className="font-mono">AI_CLAUDE_MODEL</code> (sonnet by default).
        </p>
        <p>
          <b className="text-foreground">A free key</b> handles small tasks, and the chat too when Claude Code isn&apos;t available. Set{" "}
          <code className="font-mono">AI_SMALL_API_KEY</code>, plus <code className="font-mono">AI_SMALL_BASE_URL</code> and{" "}
          <code className="font-mono">AI_SMALL_MODEL</code> for anything other than Groq. Avoid free tiers that train on your data (such as
          Gemini&apos;s) for customer records.
        </p>
      </div>
    </div>
  );
}
