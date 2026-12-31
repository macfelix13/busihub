"use client";

import { forwardRef } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

type Variant = "primary" | "secondary" | "outline" | "danger" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: ButtonSize;
  /**
   * Shows a spinner before the button's contents and disables the button
   * (in addition to whatever `disabled` was already passed).
   */
  loading?: boolean;
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-[36px] rounded-lg px-3 py-1.5 text-xs",
  md: "min-h-[44px] rounded-xl px-4 py-2.5 text-sm",
  lg: "min-h-[50px] rounded-xl px-6 py-3 text-base",
};

const variantClasses: Record<Variant, string> = {
  primary:
    "bg-lime-400 text-accent-fg shadow-sm shadow-black/10 hover:bg-lime-300 focus-visible:outline-lime-400",
  secondary:
    "bg-white text-neutral-900 border border-neutral-300/90 shadow-sm shadow-black/[0.03] hover:border-neutral-400 hover:bg-neutral-50 focus-visible:outline-brand-600 dark:border-surface-line dark:bg-surface dark:text-ink dark:hover:border-brand-400/40 dark:hover:bg-surface-card dark:focus-visible:outline-lime-400",
  outline:
    "border border-neutral-300 bg-transparent text-neutral-700 hover:border-neutral-400 hover:bg-neutral-100/80 focus-visible:outline-brand-600 dark:border-surface-line dark:text-ink dark:hover:border-brand-400/40 dark:hover:bg-surface/60 dark:focus-visible:outline-lime-400",
  danger: "bg-red-600 text-white shadow-sm shadow-red-950/15 hover:bg-red-700 focus-visible:outline-red-500",
  ghost:
    "bg-transparent text-neutral-700 hover:bg-neutral-100 focus-visible:outline-brand-600 dark:text-ink-muted dark:hover:bg-surface/70 dark:hover:text-ink dark:focus-visible:outline-lime-400",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "primary", size = "md", disabled, loading = false, children, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-150",
        "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "active:scale-[0.98] motion-reduce:active:scale-100",
        sizeClasses[size],
        variantClasses[variant],
        className
      )}
      {...props}
    >
      {loading ? <Spinner className="h-4 w-4" /> : null}
      {children}
    </button>
  );
});

/**
 * Submit button that shows a pending state driven by the enclosing
 * <form>'s Server Action — now a spinner alongside `pendingText` (e.g.
 * "[spinner] Saving…") rather than pendingText alone, and still disabled
 * for the same duration as before, so a form's Server Action can't be
 * double-submitted by an impatient second click.
 */
export function SubmitButton({
  children,
  pendingText,
  ...props
}: ButtonProps & { pendingText?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" loading={pending} {...props}>
      {pending ? pendingText ?? "Working…" : children}
    </Button>
  );
}