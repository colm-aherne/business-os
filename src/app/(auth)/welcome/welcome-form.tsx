"use client";

import { useActionState } from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { finishSetup, type WelcomeState } from "./actions";

const initial: WelcomeState = { status: "idle" };

export function WelcomeForm({ email, name, businessName }: { email: string; name: string | null; businessName: string | null }) {
  const [state, action, pending] = useActionState(finishSetup, initial);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{businessName ? `Welcome to ${businessName}` : "Welcome"}</CardTitle>
        <CardDescription>
          Choose a password. Next time, sign in with <span className="text-foreground">{email}</span> and this password.
        </CardDescription>
      </CardHeader>
      <form action={action} noValidate>
        <CardContent className="grid gap-4">
          {state.message && (
            <p role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {state.message}
            </p>
          )}
          <FormField id="name" label="Your name" error={state.fieldErrors?.name}>
            {(p) => <Input {...p} name="name" autoComplete="name" defaultValue={name ?? ""} required autoFocus />}
          </FormField>
          <FormField id="password" label="Password" hint="At least 12 characters." error={state.fieldErrors?.password}>
            {(p) => <Input {...p} name="password" type="password" autoComplete="new-password" required />}
          </FormField>
          <FormField id="confirm" label="Same password again" error={state.fieldErrors?.confirm}>
            {(p) => <Input {...p} name="confirm" type="password" autoComplete="new-password" required />}
          </FormField>
          <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Save and continue
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
