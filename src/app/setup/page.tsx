import type { Metadata } from "next";
import { BrandMark } from "@/components/brand-mark";

export const metadata: Metadata = { title: "Connect Supabase" };

const steps = [
  {
    title: "Create a Supabase project",
    body: "At supabase.com, create a project. Any region close to you is fine.",
  },
  {
    title: "Apply the database schema",
    body: (
      <>
        Run <code>supabase db push</code> with the Supabase CLI, or open the SQL editor and run every file in{" "}
        <code>supabase/migrations</code> in name order (four files, oldest first).
      </>
    ),
  },
  {
    title: "Add your keys",
    body: (
      <>
        Copy <code>.env.example</code> to <code>.env.local</code> and fill in <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> from Project Settings → API Keys.
      </>
    ),
  },
  {
    title: "Restart the dev server",
    body: (
      <>
        Stop and re-run <code>npm run dev</code>. You&apos;ll be taken to sign in.
      </>
    ),
  },
];

export default function SetupPage() {
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-12">
      <div className="w-full max-w-lg">
        <BrandMark className="mb-8" />
        <h1 className="text-2xl font-semibold tracking-tight">Connect your database</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Ringly Manager stores everything in your own Supabase project. It isn&apos;t configured yet.
        </p>
        <ol className="mt-8 grid gap-3">
          {steps.map((step, i) => (
            <li key={step.title} className="flex gap-4 rounded-lg border bg-card p-4">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums text-muted-foreground">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium">{step.title}</p>
                <p className="mt-1 text-sm break-words text-muted-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.8em] [&_code]:text-foreground">
                  {step.body}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </main>
  );
}
