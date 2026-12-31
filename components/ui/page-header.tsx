import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  /** Usually a plain string; accepts a node too so a caller can style part
   *  of it (e.g. bolding a name within the sentence) without giving up the
   *  shared layout. */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

/**
 * The shared page-title block: a title, an optional one-line description,
 * and a slot for the page's primary action button(s) — "Add Product",
 * "New sale", "Save" — all aligned the same way everywhere instead of
 * each page hand-rolling its own <h1> and button row. Stacks the actions
 * below the title on narrow screens so a wide action row never pushes the
 * title off-screen or forces horizontal scroll.
 */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("flex flex-col gap-3.5 sm:flex-row sm:items-start sm:justify-between", className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-brand-950 dark:text-ink sm:text-[1.65rem]">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-neutral-500 dark:text-ink-muted">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}