"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CircleAlert, Loader2, MailCheck } from "lucide-react";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { signIn, signUp, type AuthFormState } from "@/lib/auth/actions";

const initial: AuthFormState = { status: "idle" };

export function LoginForm({ signupAllowed }: { signupAllowed: boolean }) {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const params = useSearchParams();
  const next = params.get("next") ?? "/";
  const linkError = params.get("error") === "link";

  const [signInState, signInAction, signingIn] = useActionState(signIn, initial);
  const [signUpState, signUpAction, signingUp] = useActionState(signUp, initial);

  const isSignUp = mode === "sign-up" && signupAllowed;
  const state = isSignUp ? signUpState : signInState;
  const pending = isSignUp ? signingUp : signingIn;

  if (isSignUp && signUpState.status === "check-email") {
    return (
      <Card>
        <CardHeader>
          <MailCheck className="mb-2 size-5 text-success" aria-hidden />
          <CardTitle>Check your email</CardTitle>
          <CardDescription>{signUpState.message}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isSignUp ? "Create the owner account" : "Sign in"}</CardTitle>
        <CardDescription>
          {isSignUp
            ? "This account owns your Ringly Manager workspace."
            : "Welcome back. Sign in to your workspace."}
        </CardDescription>
      </CardHeader>

      <form action={isSignUp ? signUpAction : signInAction} noValidate>
        <CardContent className="grid gap-4">
          {(state.message || linkError) && state.status !== "check-email" && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              {state.message ?? "That sign-in link is invalid or has expired. Sign in again."}
            </p>
          )}

          <input type="hidden" name="next" value={next} />

          {isSignUp && (
            <FormField id="displayName" label="Your name" error={state.fieldErrors?.displayName}>
              {(p) => <Input {...p} name="displayName" autoComplete="name" defaultValue={state.values?.displayName} />}
            </FormField>
          )}

          <FormField id="email" label="Email" error={state.fieldErrors?.email}>
            {(p) => (
              <Input
                {...p}
                name="email"
                type="email"
                autoComplete="email"
                required
                autoFocus
                defaultValue={state.values?.email}
              />
            )}
          </FormField>

          <FormField
            id="password"
            label="Password"
            error={state.fieldErrors?.password}
            hint={isSignUp ? "At least 10 characters." : undefined}
          >
            {(p) => (
              <Input
                {...p}
                name="password"
                type="password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                required
              />
            )}
          </FormField>
        </CardContent>

        <CardFooter className="mt-6 flex flex-col gap-3">
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {isSignUp ? "Create account" : "Sign in"}
          </Button>
          {signupAllowed && (
            <Button
              type="button"
              variant="link"
              className="text-muted-foreground"
              onClick={() => setMode(isSignUp ? "sign-in" : "sign-up")}
            >
              {isSignUp ? "Already have an account? Sign in" : "First time here? Create the owner account"}
            </Button>
          )}
        </CardFooter>
      </form>
    </Card>
  );
}
