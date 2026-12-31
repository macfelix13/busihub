import Link from "next/link";
import { MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function VerifyEmailPage() {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200/70 dark:bg-surface dark:text-lime-300 dark:ring-surface-line">
        <MailCheck className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="mb-2 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-ink">
        Check your email
      </h1>
      <p className="text-sm leading-relaxed text-neutral-500 dark:text-ink-muted">
        We sent you a confirmation link. Once you confirm your address, sign in and we&apos;ll finish setting up your
        business automatically.
      </p>
      <Link href="/login" className="mt-6 w-full">
        <Button variant="secondary" className="w-full">
          Continue to sign in
        </Button>
      </Link>
    </div>
  );
}