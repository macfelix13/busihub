import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-14 dark:bg-canvas-dark">
      <div className="fixed inset-x-0 top-0 z-10 flex items-center justify-between px-4 py-3 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-neutral-600 transition-colors hover:bg-neutral-200/60 hover:text-neutral-900 dark:text-ink-muted dark:hover:bg-surface dark:hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Home</span>
        </Link>
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md">
        <Link href="/" className="mb-7 flex items-center justify-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime-400 text-sm font-bold text-brand-950 shadow-sm">
            B
          </span>
          <span className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-ink">Busihub</span>
        </Link>
        <div className="rounded-2xl border border-neutral-200/90 bg-white p-6 shadow-card dark:border-surface-line dark:bg-surface-card dark:shadow-card-dark sm:p-8">
          {children}
        </div>
      </div>
    </div>
  );
}