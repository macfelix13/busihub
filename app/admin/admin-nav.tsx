"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ADMIN_LINKS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/businesses", label: "Businesses", exact: false },
  { href: "/admin/plans", label: "Plans", exact: false },
  { href: "/admin/support", label: "Support", exact: false },
  { href: "/admin/super-admins", label: "Super Admins", exact: false },
  { href: "/admin/audit-log", label: "Activity", exact: false },
] as const;

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav className="flex flex-wrap items-center gap-1 text-sm" aria-label="Admin sections">
      {ADMIN_LINKS.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "rounded-lg px-3 py-1.5 font-medium transition-colors",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 dark:focus-visible:outline-lime-400",
              active
                ? "bg-brand-950 text-white shadow-sm dark:bg-surface dark:text-lime-300 dark:ring-1 dark:ring-inset dark:ring-surface-line"
                : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-ink-muted dark:hover:bg-surface/60 dark:hover:text-ink"
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
