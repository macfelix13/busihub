import Link from "next/link";
import { ArrowRight, Zap, Boxes, Wallet, LineChart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HeroMockup } from "./hero-mockup";

const VALUE_POINTS = [
  {
    icon: Zap,
    title: "Sell faster",
    description: "Process sales quickly from your phone, tablet, laptop, or desktop.",
  },
  {
    icon: Boxes,
    title: "Know your stock",
    description: "Track inventory and see what's selling and what needs restocking.",
  },
  {
    icon: Wallet,
    title: "Get paid",
    description: "Accept cash and mobile money through your own connected Paystack account.",
  },
  {
    icon: LineChart,
    title: "Understand your business",
    description: "See sales, products, customers and performance in one place.",
  },
];

export function Hero() {
  return (
    <section className="relative overflow-hidden border-b border-neutral-200/70 dark:border-surface-line/70">
      <div className="mx-auto grid max-w-6xl gap-14 px-5 pb-16 pt-12 sm:px-6 sm:pt-20 lg:grid-cols-2 lg:items-center lg:gap-12 lg:pb-24 lg:pt-24">
        <div className="flex flex-col items-start gap-6">
          <h1 className="text-balance text-4xl font-semibold leading-[1.1] tracking-tight text-neutral-900 dark:text-ink sm:text-5xl lg:text-[3.25rem]">
            Run your shop.{" "}
            <span className="text-brand-700 dark:text-lime-300">Know every cedi.</span>
          </h1>
          <p className="max-w-xl text-pretty text-lg leading-relaxed text-neutral-600 dark:text-ink-muted">
            Built for shops and service businesses in Ghana — ring up sales in seconds, track stock across branches,
            take cash or mobile money straight into your own Paystack account, and see your real profit every day.
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href="/register">
              <Button size="lg" className="w-full sm:w-auto">
                Start 14-day free trial <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <a href="#how-it-works">
              <Button variant="secondary" size="lg" className="w-full sm:w-auto">
                See how it works
              </Button>
            </a>
          </div>

          <dl className="mt-2 grid w-full grid-cols-1 gap-4 border-t border-neutral-200/80 pt-6 dark:border-surface-line sm:grid-cols-2">
            {VALUE_POINTS.map((point) => (
              <div key={point.title} className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200/60 dark:bg-surface dark:text-lime-300 dark:ring-surface-line">
                  <point.icon className="h-4 w-4" />
                </div>
                <div>
                  <dt className="text-sm font-semibold text-neutral-900 dark:text-ink">{point.title}</dt>
                  <dd className="mt-0.5 text-sm leading-snug text-neutral-500 dark:text-ink-muted">
                    {point.description}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
        </div>

        <div className="pb-10 pt-2 lg:pb-0 lg:pt-0">
          <HeroMockup />
        </div>
      </div>
    </section>
  );
}