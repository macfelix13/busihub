import Link from "next/link";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { isSuperAdmin } from "@/lib/auth/is-super-admin";
import { LogoutButton } from "@/components/logout-button";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { AdminNav } from "./admin-nav";

/**
 * Deliberately separate from app/(app)/layout.tsx — not a variant of it,
 * not sharing AppShell/Sidebar. Everything under (app) assumes a
 * business_id and renders tenant nav (Till, Products, Reports…) scoped to
 * one business; a Super Admin profile has business_id = null (0004) and
 * has no business to be scoped to here at all. Keeping this shell
 * completely separate means there is no shared component that could ever
 * accidentally leak a "which business" assumption between the two.
 *
 * The redirect below is UX, not the security boundary — same as every
 * other layout guard in this app. The real boundary is that every /admin
 * page and Server Action calls isSuperAdmin()/requires it again itself,
 * and RLS (app_is_super_admin(), 0008) is the backstop under that.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // Sent to the ordinary tenant dashboard, not an error page — a business
  // user hitting /admin by guessing the URL should see nothing suggesting
  // this area exists, just land somewhere normal.
  if (!(await isSuperAdmin(supabase))) {
    redirect("/dashboard");
  }

  return (
    <div className="min-h-screen bg-canvas dark:bg-canvas-dark">
      <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-neutral-200/80 bg-canvas/90 px-4 py-3 backdrop-blur-md dark:border-surface-line dark:bg-canvas-dark/90 sm:px-6">
        <Link href="/admin" className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-ink">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-lime-400 text-xs font-bold text-brand-950 shadow-sm">
            B
          </span>
          <span>Busihub Admin</span>
        </Link>
        <span className="rounded-full bg-brand-950 px-2.5 py-0.5 text-xs font-medium text-lime-300 ring-1 ring-inset ring-surface-line dark:bg-surface">
          Platform
        </span>
        <AdminNav />
        <div className="ml-auto flex flex-shrink-0 items-center gap-2">
          <ThemeToggle />
          <LogoutButton />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}