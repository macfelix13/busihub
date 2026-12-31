import { cn } from "@/lib/utils";

/**
 * The shared card shell — so "card" means exactly one border radius, one
 * border color, one background, and one padding scale everywhere it's
 * used, rather than every page picking its own combination of
 * rounded-xl/rounded-2xl, border-neutral-200/300, and ad-hoc padding
 * (which is what most pages did before this).
 *
 * Deliberately plain, composable pieces (Card + optional
 * Header/Title/Description/Content/Footer) rather than one big prop-heavy
 * component — a page that just needs a plain box uses <Card> alone with
 * its own padding; a page that needs a titled section composes the rest.
 */
export function Card({
  className,
  hoverable = false,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  /** Subtle shadow-on-hover, for cards that are themselves clickable (a KPI card linking to its detail page, a list row rendered as a card on mobile) — not for cards that just hold static content. */
  hoverable?: boolean;
}) {
  return (
    <div
      className={cn(
        // A soft shadow instead of relying on the border alone — the
        // border stays (some pages count on it for a hairline division
        // between adjacent cards) but is now the quieter of the two,
        // since the canvas behind every card is no longer the same white
        // as the card itself.
        //
        // Dark mode retuned 2026-09-11: this was a plain desaturated
        // gray (neutral-800/900), unrelated to the brand's dark green —
        // now surface-card/surface-line, the same tinted-green elevation
        // tokens used across every other dark-mode surface (see
        // tailwind.config.ts's `surface` comment).
        "rounded-2xl border border-neutral-200/80 bg-white shadow-card transition-[box-shadow,border-color,transform] duration-150 dark:border-surface-line dark:bg-surface-card dark:shadow-card-dark",
        hoverable &&
          "hover:-translate-y-0.5 hover:border-neutral-300 hover:shadow-card-hover motion-reduce:hover:translate-y-0 dark:hover:border-brand-400/40 dark:hover:shadow-black/40",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("flex flex-col gap-1 border-b border-neutral-200 px-5 py-4 dark:border-surface-line", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({ className, children, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3 className={cn("text-base font-semibold text-neutral-900 dark:text-ink", className)} {...props}>
      {children}
    </h3>
  );
}

export function CardDescription({ className, children, ...props }: React.HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p className={cn("text-sm text-neutral-500 dark:text-ink-muted", className)} {...props}>
      {children}
    </p>
  );
}

export function CardContent({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("px-5 py-4", className)} {...props}>
      {children}
    </div>
  );
}

export function CardFooter({ className, children, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 border-t border-neutral-200 px-5 py-4 dark:border-surface-line",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}