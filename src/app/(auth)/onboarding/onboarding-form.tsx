"use client";

import { useActionState, useEffect, useState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { createBusiness, type OnboardingState } from "./actions";

const initial: OnboardingState = { status: "idle" };

export function OnboardingForm({ displayName }: { displayName: string | null }) {
  const [state, action, pending] = useActionState(createBusiness, initial);
  const [timezone, setTimezone] = useState("UTC");

  useEffect(() => {
    // Detected after mount so server and client render the same markup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{displayName ? `Welcome, ${displayName}` : "Welcome"}</CardTitle>
        <CardDescription>Tell Ringly Manager about the business it will run.</CardDescription>
      </CardHeader>
      <form action={action} noValidate>
        <CardContent className="grid gap-4">
          {state.message && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {state.message}
            </p>
          )}
          <FormField id="name" label="Business name" error={state.fieldErrors?.name}>
            {(p) => <Input {...p} name="name" autoComplete="organization" required autoFocus defaultValue={state.values?.name} />}
          </FormField>
          <FormField id="industry" label="Industry" hint="Optional, e.g. Design studio" error={state.fieldErrors?.industry}>
            {(p) => <Input {...p} name="industry" defaultValue={state.values?.industry} />}
          </FormField>
          <FormField
            id="timezone"
            label="Time zone"
            hint="Used to work out what's due today and what's overdue."
            error={state.fieldErrors?.timezone}
          >
            {(p) => <Input {...p} name="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} />}
          </FormField>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Create workspace
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
