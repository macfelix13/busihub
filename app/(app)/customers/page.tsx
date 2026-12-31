import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertCircle, Users } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { hasPermission } from "@/lib/rbac/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getCurrentBusinessId } from "@/lib/auth/current-business";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { formatMoney, toMinorUnits } from "@/lib/money/money";
import { describeBalance } from "@/lib/validation/customers";

export const metadata = { title: "Customers" };

const PAGE_SIZE = 50;

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; owing?: string; page?: string }>;
}) {
  const { q, status, owing, page } = await searchParams;
  const activeStatus = status === "archived" ? "archived" : "active";
  const owingOnly = owing === "1";
  const pageNumber = Math.max(1, Number.parseInt(page ?? "1", 10) || 1);

  const supabase = await createServerSupabaseClient();
  const businessId = await getCurrentBusinessId(supabase);
  const [canView, canEdit, { data: business }] = await Promise.all([
    hasPermission(supabase, businessId, PERMISSIONS.CUSTOMERS_VIEW),
    hasPermission(supabase, businessId, PERMISSIONS.CUSTOMERS_EDIT),
    supabase.from("businesses").select("currency_code").eq("id", businessId).maybeSingle(),
  ]);
  const currencyCode = business?.currency_code ?? "GHS";

  if (!canView) {
    redirect("/dashboard");
  }

  // Fetch only owing balances (balance > 0) for the header summary and
  // the "Owing" tab filter, rather than scanning every settled customer.
  const { data: owingBalances, error: balancesError } = await supabase
    .from("customer_balances")
    .select("customer_id, balance")
    .gt("balance", 0);

  if (balancesError) console.error("CustomersPage: balances query failed", balancesError);

  const owingBalanceByCustomer = new Map<string, number>(
    (owingBalances ?? []).map((b) => [
      (b as { customer_id: string }).customer_id,
      Number((b as { balance: number | string }).balance),
    ])
  );
  const owingIds = Array.from(owingBalanceByCustomer.keys());

  let customers: {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    credit_limit: number | string;
    status: string;
  }[] = [];
  let totalCount = 0;
  let error: unknown = null;

  if (!owingOnly || owingIds.length > 0) {
    let query = supabase
      .from("customers")
      .select("id, name, phone, email, credit_limit, status", { count: "exact" })
      .eq("status", activeStatus)
      .order("name", { ascending: true })
      .range((pageNumber - 1) * PAGE_SIZE, pageNumber * PAGE_SIZE - 1);

    if (owingOnly) {
      query = query.in("id", owingIds);
    }

    if (q && q.trim().length > 0) {
      // Match a name OR a phone number, since the till looks people up by
      // whichever they give. `or` needs the PostgREST filter syntax.
      const term = q.trim().replace(/[(),]/g, "");
      query = query.or(`name.ilike.%${term}%,phone.ilike.%${term}%`);
    }

    const res = await query;
    customers = (res.data ?? []) as typeof customers;
    totalCount = res.count ?? customers.length;
    error = res.error;
  }

  if (error) console.error("CustomersPage: customers query failed", error);

  // Fetch balances (including credit balances < 0) only for the current page.
  const pageIds = customers.map((c) => c.id);
  const balanceByCustomer = new Map<string, number>(owingBalanceByCustomer);
  if (pageIds.length > 0 && !owingOnly) {
    const { data: pageBalances, error: pageBalancesError } = await supabase
      .from("customer_balances")
      .select("customer_id, balance")
      .in("customer_id", pageIds);
    if (pageBalancesError) {
      console.error("CustomersPage: page balances query failed", pageBalancesError);
    } else {
      for (const b of pageBalances ?? []) {
        balanceByCustomer.set(
          (b as { customer_id: string }).customer_id,
          Number((b as { balance: number | string }).balance)
        );
      }
    }
  }

  const rows = customers.map((c) => ({
    customer: c,
    balance: balanceByCustomer.get(c.id) ?? 0,
  }));

  const totalOwed = Array.from(owingBalanceByCustomer.values()).reduce((sum, bal) => sum + bal, 0);
  const owingCustomerCount = owingBalanceByCustomer.size;
  const lastPage = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  function pageQuery(overrides: Record<string, string | undefined>) {
    const params: Record<string, string> = {};
    if (q) params.q = q;
    if (activeStatus === "archived") params.status = "archived";
    if (owingOnly) params.owing = "1";
    for (const [k, v] of Object.entries(overrides)) {
      if (v) params[k] = v;
      else delete params[k];
    }
    return params;
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Customers"
        description={
          totalOwed > 0
            ? `${formatMoney(toMinorUnits(totalOwed), currencyCode)} owed across ${owingCustomerCount} customer(s).`
            : "People who buy from you."
        }
        actions={
          canEdit ? (
            <Link href="/customers/new">
              <Button>Add customer</Button>
            </Link>
          ) : null
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SegmentedControl
          options={[
            {
              key: "all",
              label: "All",
              active: activeStatus === "active" && !owingOnly,
              href: { pathname: "/customers", query: { ...(q ? { q } : {}) } },
            },
            {
              key: "owing",
              label: "Owing",
              active: owingOnly,
              href: { pathname: "/customers", query: { owing: "1", ...(q ? { q } : {}) } },
            },
            {
              key: "archived",
              label: "Archived",
              active: activeStatus === "archived",
              href: { pathname: "/customers", query: { status: "archived", ...(q ? { q } : {}) } },
            },
          ]}
        />
        <form className="flex flex-wrap gap-2" action="/customers">
          {activeStatus === "archived" ? <input type="hidden" name="status" value="archived" /> : null}
          {owingOnly ? <input type="hidden" name="owing" value="1" /> : null}
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search name or phone…"
            className="min-h-[44px] w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-base text-neutral-900 focus:border-lime-500 focus:outline-none focus:ring-2 focus:ring-lime-400/40 dark:border-surface-line dark:bg-surface dark:text-ink sm:w-56"
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      </div>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden="true" />
          <span>Couldn&apos;t load customers. Please refresh the page.</span>
        </p>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={
            owingOnly
              ? "Nobody owes anything right now"
              : activeStatus === "archived"
                ? "No archived customers"
                : "No customers yet"
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <ul className="divide-y divide-neutral-100 dark:divide-surface-line">
            {rows.map(({ customer, balance }) => {
              const state = describeBalance(balance);
              return (
                <li key={customer.id}>
                  <Link
                    href={`/customers/${customer.id}`}
                    className="flex flex-col gap-1 px-5 py-4 transition-colors hover:bg-neutral-50 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-surface/60"
                  >
                    <div>
                      <span className="font-medium">{customer.name}</span>
                      <p className="mt-0.5 text-sm text-neutral-500 dark:text-ink-muted">{customer.phone || "No phone"}</p>
                    </div>
                    <p
                      className={`text-sm font-medium tabular-nums ${
                        state.owing
                          ? "text-red-600 dark:text-red-400"
                          : state.inCredit
                            ? "text-green-700 dark:text-green-400"
                            : "text-neutral-500 dark:text-ink-muted"
                      }`}
                    >
                      {balance === 0
                        ? "Settled"
                        : `${formatMoney(toMinorUnits(Math.abs(balance)), currencyCode)} ${state.label}`}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {totalCount > PAGE_SIZE ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-neutral-500 dark:text-ink-muted">
            Page {pageNumber} of {lastPage} · {totalCount} customers
          </span>
          <div className="flex gap-2">
            {pageNumber > 1 ? (
              <Link href={{ pathname: "/customers", query: pageQuery({ page: String(pageNumber - 1) }) }}>
                <Button variant="secondary">Previous</Button>
              </Link>
            ) : null}
            {pageNumber < lastPage ? (
              <Link href={{ pathname: "/customers", query: pageQuery({ page: String(pageNumber + 1) }) }}>
                <Button variant="secondary">Next</Button>
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}