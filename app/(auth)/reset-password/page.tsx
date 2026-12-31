"use client";

import Link from "next/link";
import { useFormState } from "react-dom";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { requestPasswordReset, type ResetPasswordState } from "./actions";

const initialState: ResetPasswordState = {};

export default function ResetPasswordPage() {
  const [state, formAction] = useFormState(requestPasswordReset, initialState);

  if (state.submitted) {
    return (
      <div className="text-center">
        <h1 className="mb-2 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-ink">
          Check your email
        </h1>
        <p className="text-sm leading-relaxed text-neutral-500 dark:text-ink-muted">
          If an account exists for that address, we&apos;ve sent a link to choose a new password.
        </p>
        <p className="mt-6 text-sm">
          <Link href="/login" className="font-medium text-brand-700 hover:underline dark:text-lime-300">
            Back to sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-ink">
        Reset your password
      </h1>
      <p className="mb-6 text-sm text-neutral-500 dark:text-ink-muted">
        Enter your account email and we&apos;ll send a reset link.
      </p>

      <form action={formAction} className="flex flex-col gap-4" noValidate>
        {state.error ? (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 ring-1 ring-inset ring-red-200/80 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-400/25"
          >
            {state.error}
          </p>
        ) : null}
        <Field label="Email" name="email" type="email" required autoComplete="email" />

        <TurnstileWidget />

        <SubmitButton pendingText="Sending…" className="w-full">
          Send reset link
        </SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-neutral-500 dark:text-ink-muted">
        <Link href="/login" className="font-medium text-brand-700 hover:underline dark:text-lime-300">
          Back to sign in
        </Link>
      </p>
    </>
  );
}