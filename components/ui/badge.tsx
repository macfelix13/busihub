import { cn } from "@/lib/utils";

export type BadgeVariant = "neutral" | "brand" | "success" | "warning" | "danger" | "info";

/**
 * Small status pill — for order/payment/stock status, and anywhere else a
 * page currently just prints a plain colored word. Uses Tailwind's stock
 * green/amber/red/blue scales rather than inventing a parallel set of
 * semantic color tokens: this app's `danger` already means `red-600`
 * (components/ui/button.tsx, and every inline form-error box), so this
 * reuses that instead of introducing a second name for the same color.
 */
const variantClasses: Record<BadgeVariant, string> = {
  neutral:
    "bg-neutral-100 text-neutral-700 ring-1 ring-inset ring-neutral-200/80 dark:bg-surface dark:text-ink-muted dark:ring-surface-line",
  brand:
    "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200/70 dark:bg-brand-950/60 dark:text-brand-300 dark:ring-brand-400/25",
  success:
    "bg-green-50 text-green-700 ring-1 ring-inset ring-green-200/80 dark:bg-green-950/55 dark:text-green-300 dark:ring-green-400/25",
  warning:
    "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200/80 dark:bg-amber-950/55 dark:text-amber-300 dark:ring-amber-400/25",
  danger:
    "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200/80 dark:bg-red-950/55 dark:text-red-300 dark:ring-red-400/25",
  info:
    "bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-200/80 dark:bg-blue-950/55 dark:text-blue-300 dark:ring-blue-400/25",
};

export function Badge({
  variant = "neutral",
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        variantClasses[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
}