"use client";

import Link from "next/link";
import { useFormState } from "react-dom";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { GoogleSignInButton } from "@/components/auth/google-signin-button";
import { login, type LoginFormState } from "./actions";

const initialState: LoginFormState = {};

export default function LoginPage() {
  const [state, formAction] = useFormState(login, initialState);

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-ink">Sign in</h1>
      <p className="mb-6 text-sm text-neutral-500 dark:text-ink-muted">Welcome back — sign in to open your shop.</p>

      <GoogleSignInButton label="Continue with Google" />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-neutral-200 dark:bg-surface-line" />
        <span className="text-xs font-medium text-neutral-400 dark:text-ink-muted">or sign in with email</span>
        <div className="h-px flex-1 bg-neutral-200 dark:bg-surface-line" />
      </div>

      <form action={formAction} className="flex flex-col gap-4" noValidate>
        {state.error ? (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 ring-1 ring-inset ring-red-200/80 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-400/25"
          >
            {state.error}
          </p>
        ) : null}

        <Field label="Email" name="email" type="email" required autoComplete="email" error={state.fieldErrors?.email} />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="current-password"
          error={state.fieldErrors?.password}
        />

        <div className="flex justify-end">
          <Link
            href="/reset-password"
            className="text-sm font-medium text-brand-700 hover:underline dark:text-lime-300"
          >
            Forgot password?
          </Link>
        </div>

        <TurnstileWidget />

        <SubmitButton pendingText="Signing in…" className="mt-1 w-full">
          Sign in
        </SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-neutral-500 dark:text-ink-muted">
        New to Busihub?{" "}
        <Link href="/register" className="font-medium text-brand-700 hover:underline dark:text-lime-300">
          Register your business
        </Link>
      </p>
    </>
  );
}