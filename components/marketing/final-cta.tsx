import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function FinalCta() {
  return (
    <section className="mx-auto max-w-6xl px-5 py-16 sm:px-6 sm:py-24">
      <div className="rounded-3xl border border-surface-line bg-brand-950 px-6 py-14 text-center shadow-modal dark:bg-surface sm:px-12 sm:py-20">
        <h2 className="mx-auto max-w-2xl text-balance text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Ready to run your shop with clarity?
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-pretty text-base leading-relaxed text-brand-100/90">
          Set up your products or services in minutes, invite your team, and start ringing up sales today.
        </p>
        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link href="/register" className="w-full sm:w-auto">
            <Button size="lg" className="w-full sm:w-auto">
              Start 14-day free trial <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/login" className="w-full sm:w-auto">
            <Button
              variant="outline"
              size="lg"
              className="w-full border-surface-line text-white hover:bg-white/10 hover:text-white sm:w-auto"
            >
              Sign in
            </Button>
          </Link>
        </div>
      </div>
    </section>
  );
}