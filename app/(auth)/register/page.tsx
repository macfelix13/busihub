"use client";

import Link from "next/link";
// React 18 / Next 14: the form-state hook lives in "react-dom" as
// useFormState (renamed to useActionState in React 19 / Next 15 — this
// project pins React 18.3.1, see package.json).
import { useFormState } from "react-dom";
import { Field } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/auth/turnstile-widget";
import { GoogleSignInButton } from "@/components/auth/google-signin-button";
import { registerBusiness, type RegisterFormState } from "./actions";

const initialState: RegisterFormState = {};

export default function RegisterPage() {
  const [state, formAction] = useFormState(registerBusiness, initialState);

  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-ink">
        Register your business
      </h1>
      <p className="mb-6 text-sm text-neutral-500 dark:text-ink-muted">
        Start your 14-day free trial — no card required.
      </p>

      <GoogleSignInButton label="Continue with Google" />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-neutral-200 dark:bg-surface-line" />
        <span className="text-xs font-medium text-neutral-400 dark:text-ink-muted">or register with email</span>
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

        <Field
          label="Business name"
          name="businessName"
          placeholder="e.g. Makola Fresh Mart"
          required
          autoComplete="organization"
          error={state.fieldErrors?.businessName}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-3">
          <Field
            label="Your first name"
            name="ownerFirstName"
            required
            autoComplete="given-name"
            error={state.fieldErrors?.ownerFirstName}
          />
          <Field
            label="Your last name"
            name="ownerLastName"
            autoComplete="family-name"
            error={state.fieldErrors?.ownerLastName}
          />
        </div>

        <Field label="Email" name="email" type="email" required autoComplete="email" error={state.fieldErrors?.email} />
        <Field
          label="Phone (optional)"
          name="phone"
          type="tel"
          placeholder="024 412 3456"
          autoComplete="tel"
          error={state.fieldErrors?.phone}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          required
          autoComplete="new-password"
          hint="At least 10 characters, with an uppercase letter, lowercase letter, and a number."
          error={state.fieldErrors?.password}
        />

        <TurnstileWidget />

        <SubmitButton pendingText="Creating your account…" className="mt-1 w-full">
          Create account
        </SubmitButton>
      </form>

      <p className="mt-6 text-center text-sm text-neutral-500 dark:text-ink-muted">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-brand-700 hover:underline dark:text-lime-300">
          Sign in
        </Link>
      </p>
    </>
  );
}