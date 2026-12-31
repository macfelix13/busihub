"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "children"> {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  options: SelectOption[];
}

/** Labeled select, styled to match components/ui/field.tsx with a crisp chevron indicator. */
export function Select({ label, error, hint, className, id, options, ...props }: SelectProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-sm font-medium text-neutral-800 dark:text-ink">
          {label}
        </label>
      ) : null}
      <div className="relative">
        <select
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={cn(
            "min-h-[44px] w-full appearance-none rounded-xl border border-neutral-300 bg-white py-2.5 pl-3.5 pr-10 text-base text-neutral-900",
            "transition-[border-color,box-shadow,background-color] duration-150",
            "hover:border-neutral-400 focus:border-lime-500 focus:outline-none focus:ring-2 focus:ring-lime-400/40",
            "disabled:cursor-not-allowed disabled:bg-neutral-100 disabled:opacity-60",
            "dark:border-surface-line dark:bg-surface dark:text-ink dark:hover:border-brand-400/50 dark:disabled:bg-surface-deep/60",
            error && "border-red-500 hover:border-red-500 focus:border-red-500 focus:ring-red-500/30 dark:border-red-500/80",
            className
          )}
          {...props}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-ink-muted"
          aria-hidden="true"
        />
      </div>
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
