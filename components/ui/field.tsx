"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

interface FieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  /** Optional element rendered beside the input (e.g. a "Scan" button next to a barcode field) — the input row becomes a flex row when this is set; omit for the plain single-input layout every other caller already uses. */
  trailing?: React.ReactNode;
}

/** Labeled input with an accessible error/hint association (aria-describedby). */
export function Field({ label, error, hint, className, id, trailing, ...props }: FieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;

  const input = (
    <input
      id={inputId}
      aria-invalid={Boolean(error)}
      aria-describedby={describedBy}
      className={cn(
        "min-h-[44px] rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-base text-neutral-900 placeholder:text-neutral-400",
        "transition-[border-color,box-shadow,background-color] duration-150",
        "hover:border-neutral-400 focus:border-lime-500 focus:outline-none focus:ring-2 focus:ring-lime-400/40",
        "disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:opacity-60",
        "dark:border-surface-line dark:bg-surface dark:text-ink dark:placeholder:text-ink-muted/65 dark:hover:border-brand-400/50 dark:disabled:bg-surface-deep/60",
        error && "border-red-500 hover:border-red-500 focus:border-red-500 focus:ring-red-500/30 dark:border-red-500/80",
        trailing && "min-w-0 flex-1",
        className
      )}
      {...props}
    />
  );

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-sm font-medium text-neutral-800 dark:text-ink">
          {label}
        </label>
      ) : null}
      {trailing ? (
        <div className="flex gap-2">
          {input}
          {trailing}
        </div>
      ) : (
        input
      )}
      {hint && !error ? (
        <p id={hintId} className="text-xs leading-relaxed text-neutral-500 dark:text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}