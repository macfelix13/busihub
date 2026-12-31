"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { requirePermission, requireBranchPermission, AuthorizationError } from "@/lib/rbac/guard";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { getCurrentBusinessId } from "@/lib/auth/current-business";
import { startTillSession, endTillSession } from "@/lib/auth/till-session";
import { assertValidPinFormat, InvalidPinFormatError } from "@/lib/auth/pin";
import { checkoutSchema, normaliseMomoNumber } from "@/lib/validation/sales";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { loadPaystackCredentials, chargeMobileMoney, type MomoNetwork } from "@/lib/paystack/client";
import { zodFieldErrors } from "@/lib/validation/zod-helpers";
import { quickAddProductSchema, duplicateFieldFromError } from "@/lib/validation/products";
import {
  checkRateLimit,
  recordRateLimitAttempt,
  lockoutMessage,
  LOGIN_MAX_ATTEMPTS,
  LOGIN_LOCKOUT_MINUTES,
} from "@/lib/auth/rate-limit";

export interface FormState {
  error?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * Confirms it's really you. The PIN is verified inside the database
 * (migration 0039) against the CALLER's own profile only — there is no
 * parameter here to name anyone else, by design, so this can never be
 * used to sign in "as" a colleague. The hash is never readable by any
 * client, and the lockout counter is maintained in the same call, so an
 * attacker cannot decline to report their own failures.
 */
export async function verifyOwnPin(_prevState: FormState, formData: FormData): Promise<FormState> {
  const pin = String(formData.get("pin") ?? "");

  try {
    assertValidPinFormat(pin);
  } catch (err) {
    if (err instanceof InvalidPinFormatError) {
      return { error: "Enter your 4 to 6 digit PIN.", fieldErrors: { pin: err.message } };
    }
    throw err;
  }

  const supabase = await createServerSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "You're not signed in. Please log in again." };
  }

  const { data: ok, error } = await supabase.rpc("verify_profile_pin", { p_pin: pin });

  if (error) {
    console.error("verifyOwnPin: rpc failed", error);
    // P0001 here is a message written for the user — locked out, no PIN
    // set, or not active — and is worth showing verbatim.
    if (error.code === "P0001" && error.message) {
      return { error: error.message };
    }
    return { error: "Couldn't check that PIN. Please try again." };
  }

  if (!ok) {
    return { error: "That PIN isn't right.", fieldErrors: { pin: "Incorrect PIN." } };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("first_name, last_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    console.error("verifyOwnPin: own-profile lookup failed", profileError);
  }

  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "You";

  await startTillSession(user.id, name);

  revalidatePath("/till");
  redirect("/till");
}

/**
 * Hands the till to a colleague. Deliberately their PASSWORD, not a PIN —
 * this actually re-authenticates the browser as them (the same
 * `signInWithPassword` call the login page uses), so the till's identity
 * always matches a real Supabase login rather than a name someone picked
 * from a list (0039). Ending the till session first means the incoming
 * account can never inherit whatever unlock the outgoing one had.
 */
export async function switchTillUser(_prevState: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email) {
    return { error: "That account has no email on file, so it can't sign in here." };
  }
  if (!password) {
    return { error: "Enter their password.", fieldErrors: { password: "Required." } };
  }

  const supabase = await createServerSupabaseClient();

  // Security-audit Gap #1: this is a real password sign-in (see the
  // doc comment above), so it needs the same lockout login() has —
  // otherwise it is an unlimited second door to guess a colleague's
  // password through, keyed by email since there is no profile row to
  // attach a counter to before a login has succeeded.
  const rateKey = `till_switch:${email.trim().toLowerCase()}`;
  const rateStatus = await checkRateLimit(supabase, rateKey);
  if (!rateStatus.allowed && rateStatus.retryAfter) {
    return { error: lockoutMessage(rateStatus.retryAfter) };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password });

  await recordRateLimitAttempt(supabase, rateKey, !error, LOGIN_MAX_ATTEMPTS, LOGIN_LOCKOUT_MINUTES);

  if (error) {
    // Same generic message as the real login page, for the same reason —
    // do not reveal whether the password (or the account) was the
    // problem. Logged server-side so this is diagnosable during testing.
    console.error("switchTillUser: signInWithPassword failed", {
      status: error.status,
      name: error.name,
      message: error.message,
    });
    return { error: "Incorrect email or password.", fieldErrors: { password: "Incorrect." } };
  }

  await endTillSession();

  revalidatePath("/till");
  redirect("/till");
}

/** Locks the till. Whoever's still signed in can unlock it again with their own PIN, or switch to someone else. */
export async function signOutCashier(): Promise<void> {
  await endTillSession();
  revalidatePath("/till");
  redirect("/till");
}

/**
 * Rings up the sale.
 *
 * Note what is NOT sent: prices, tax, or totals. create_sale() takes only
 * variant ids, quantities and tenders, and derives the money itself from
 * the catalog and the business's tax settings. The cart's figures are a
 * preview for the person at the counter; the receipt is whatever the
 * database calculated.
 *
 * With mobile money there is a second step, and the order matters. The
 * sale is created FIRST — which commits the stock and produces the
 * reference Paystack will quote back — and only then is the customer's
 * phone prompted. Charging first would mean holding a successful payment
 * with nothing to attach it to.
 */
export async function completeSale(_prevState: FormState, formData: FormData): Promise<FormState> {
  const raw = formData.get("cartJson");
  let items: unknown = [];
  if (typeof raw === "string" && raw.length > 0) {
    try {
      items = JSON.parse(raw);
    } catch {
      return { error: "Something went wrong with the cart. Please try again." };
    }
  }

  const parsed = checkoutSchema.safeParse({
    branchId: formData.get("branchId"),
    customerId: formData.get("customerId"),
    paymentMethod: formData.get("paymentMethod"),
    amountTendered: formData.get("amountTendered"),
    cashAmount: formData.get("cashAmount"),
    momoNumber: formData.get("momoNumber"),
    momoNetwork: formData.get("momoNetwork"),
    discountPercent: formData.get("discountPercent"),
    items,
  });

  if (!parsed.success) {
    const fieldErrors = zodFieldErrors(parsed.error);
    return { error: fieldErrors.items ?? "Please fix the errors below.", fieldErrors };
  }

  const supabase = await createServerSupabaseClient();

  let businessId: string;
  try {
    businessId = await getCurrentBusinessId(supabase);
    await requireBranchPermission(supabase, parsed.data.branchId, PERMISSIONS.SALES_PROCESS);
  } catch (err) {
    if (err instanceof AuthorizationError) return { error: err.message };
    console.error("completeSale: permission/business lookup failed", err);
    return { error: "Something went wrong. Please try again." };
  }

  // The cashier is never taken from the form: create_sale() (0039) always
  // attributes the sale to whoever's actual Supabase session is calling
  // it, so there is nothing to read from the till cookie for this anymore.
  const {
    branchId,
    customerId,
    paymentMethod,
    amountTendered,
    cashAmount,
    momoNumber,
    momoNetwork,
    discountPercent,
    items: lines,
  } = parsed.data;

  const wantsMomo = paymentMethod === "momo" || paymentMethod === "split";

  // Refuse before creating anything if the shop cannot actually take it.
  // The alternative is a sale that commits stock and then discovers there
  // is no Paystack account to charge.
  const credentials = wantsMomo ? await loadPaystackCredentials(businessId) : null;
  if (wantsMomo && (!credentials || !credentials.momoEnabled)) {
    return {
      error: credentials
        ? "Mobile money is switched off for this shop. An owner can turn it on in Settings → Payments."
        : "This shop hasn't connected a Paystack account yet. An owner can do that in Settings → Payments.",
    };
  }

  // The tenders, in the shape create_sale expects. Cash is what was
  // handed over; everything else is exact.
  const payments: Record<string, unknown>[] = [];
  if (paymentMethod === "cash") {
    payments.push({ method: "cash", amount: amountTendered });
  } else if (paymentMethod === "credit") {
    payments.push({ method: "credit" });
  } else {
    if (paymentMethod === "split") {
      payments.push({ method: "cash", amount: cashAmount });
    }
    payments.push({
      // No `amount` key AT ALL, deliberately: create_sale works out what
      // is left to charge after the cash, so the till cannot ask for a
      // different figure than the sale is worth.
      //
      // Note it is omitted rather than set to null. `JSON.stringify`
      // writes an explicit `"amount": null`, and in PostgreSQL
      // `jsonb -> 'amount'` is SQL NULL only for an ABSENT key — an
      // explicit null is the jsonb value `null`, which is not SQL NULL.
      // Sending null therefore missed the branch entirely and every
      // mobile money sale was refused. 0025 now accepts both spellings;
      // this sends the unambiguous one.
      method: "momo",
      momo_number: normaliseMomoNumber(momoNumber ?? ""),
      momo_network: momoNetwork,
    });
  }

  const { data: saleId, error } = await supabase.rpc("create_sale", {
    p_branch_id: branchId,
    p_cashier_id: null,
    p_customer_id: customerId || null,
    p_payment_method: paymentMethod,
    p_amount_tendered: paymentMethod === "cash" ? amountTendered : 0,
    p_items: lines.map((line) => ({
      variant_id: line.variantId,
      quantity: line.quantity,
      // Ignored server-side for a product line; required and validated
      // for a service line — EXACTLY ONE of the two, from either pool
      // (migration 0045): rendered_by (a profiles.id, active in the
      // caller's own business) or provider_id (a service_providers.id,
      // active at THIS sale's own branch). Its errors ("Choose who
      // rendered...") are P0001s already handled below.
      rendered_by: line.renderedByStaffId || null,
      provider_id: line.renderedByProviderId || null,
    })),
    p_payments: payments,
    p_client_transaction_id: null,
    p_discount_percent: discountPercent,
  });

  if (error) {
    console.error("completeSale: rpc failed", error);
    // The database's messages here are written for a person at a counter
    // — "Not enough stock", "over their credit limit", "Not enough cash
    // tendered" — and each names something they can act on.
    if (error.code === "P0001" && error.message) {
      return { error: error.message };
    }
    if (error.code === "P0002") {
      return { error: "A product, branch or customer on this sale could not be found." };
    }
    if (error.code === "42501") {
      return { error: "You don't have permission to complete a sale." };
    }
    return { error: "Couldn't complete the sale. Please try again." };
  }

  const sale = saleId as string;

  if (wantsMomo && credentials) {
    const failure = await promptCustomerPhone(supabase, businessId, sale, credentials);
    if (failure) {
      // Nothing was charged, so the sale should not linger holding stock.
      // Returning the error (rather than redirecting) also keeps the cart
      // on screen, so the cashier can fix the number and try again.
      const { error: cancelError } = await supabase.rpc("cancel_unpaid_sale", {
        p_sale_id: sale,
        p_reason: "Mobile money charge could not be started",
      });
      if (cancelError) {
        console.error("completeSale: could not cancel after a failed charge", cancelError);
        // The sale is still holding stock and is visible at /sales/[id],
        // where it can be cancelled by hand. Say so rather than implying
        // nothing happened.
        return { error: `${failure} The sale is waiting on receipt ${sale} and should be cancelled there.` };
      }
      revalidatePath("/inventory");
      return { error: failure };
    }
  }

  revalidatePath("/till");
  revalidatePath("/inventory");
  redirect(`/sales/${sale}`);
}

export interface NoSaleResult {
  ok: boolean;
  error?: string;
  /** Present only when ok — the small slip to print, see below. */
  slipText?: string;
}

/**
 * "No sale" — open the cash drawer without ringing anything up (giving
 * change, correcting a mistake). Gated by sales.no_sale (migration 0044),
 * deliberately separate from sales.process: every cashier can sell, but
 * not every cashier is meant to be able to pop the drawer on demand — see
 * that migration's own header for why it isn't handed out by default.
 *
 * This never touches the sales table — there is no transaction here, on
 * purpose, so it can never be mistaken for a real one in reports. It is
 * recorded exclusively as an audit_logs row via log_audit_event() (0008),
 * the same sanctioned write path every other sensitive action in this app
 * uses, so authorization and logging cannot drift apart.
 *
 * The chosen printing architecture is the browser's own print dialog
 * against a formatted receipt/slip (see ARCHITECTURE.md and the receipt
 * page), relying on the physical printer's own driver setting to pulse
 * the cash drawer on any print job — not direct in-app hardware control.
 * That means this action cannot pop the drawer by itself; what it CAN do
 * is hand back a small printable slip, and printing it on the same
 * printer the drawer is wired to pops it exactly the way a sale's receipt
 * does. The slip text is returned here, not fetched back from audit_logs
 * afterward — a plain Cashier who holds sales.no_sale but not audit.view
 * could not read their own row back under audit_logs' RLS policy
 * (0009, requires audit.view), so the caller's own request/response is
 * the only place this data can safely come from.
 */
export async function openDrawerNoSale(branchId: string, reason?: string): Promise<NoSaleResult> {
  const supabase = await createServerSupabaseClient();

  let businessId: string;
  try {
    businessId = await getCurrentBusinessId(supabase);
    await requireBranchPermission(supabase, branchId, PERMISSIONS.SALES_NO_SALE);
  } catch (err) {
    if (err instanceof AuthorizationError) return { ok: false, error: err.message };
    console.error("openDrawerNoSale: permission/business lookup failed", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: business }, { data: branch }] = await Promise.all([
    supabase.from("businesses").select("name").eq("id", businessId).maybeSingle(),
    // A branch id from the browser is never trusted at face value (see
    // this project's standing rule against trusting client-supplied IDs)
    // — scoping by business_id means a branch belonging to another
    // tenant simply won't be found here.
    supabase.from("branches").select("name").eq("id", branchId).eq("business_id", businessId).maybeSingle(),
  ]);

  if (!branch) {
    return { ok: false, error: "That branch could not be found." };
  }

  let cashierName = "Unknown";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("display_name, first_name, last_name")
      .eq("id", user.id)
      .maybeSingle();
    cashierName =
      (profile as { display_name: string | null } | null)?.display_name ||
      [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") ||
      "Unknown";
  }

  const trimmedReason = reason?.trim() || null;

  const { data: auditId, error: auditError } = await supabase.rpc("log_audit_event", {
    p_business_id: businessId,
    p_branch_id: branchId,
    p_action: "till.no_sale",
    p_resource_type: "till",
    p_resource_id: null,
    p_metadata: trimmedReason ? { reason: trimmedReason } : {},
  });

  if (auditError) {
    console.error("openDrawerNoSale: log_audit_event failed", auditError);
    return { ok: false, error: "Couldn't record this. Please try again." };
  }

  const now = new Date();
  const lines = [
    (business?.name ?? "Busihub").toUpperCase(),
    branch.name,
    "",
    "*** NO SALE - DRAWER OPENED ***",
    `Cashier: ${cashierName}`,
    `Time: ${now.toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`,
  ];
  if (trimmedReason) lines.push(`Reason: ${trimmedReason}`);
  lines.push("", `Ref: ${typeof auditId === "string" ? auditId.slice(0, 8) : "—"}`);

  return { ok: true, slipText: lines.join("\n") };
}

export interface QuickAddProductResult {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
  /** Present only when ok — enough for the till to add the new item to its
   *  own product list and cart without a full page reload (which would
   *  lose whatever else was already in the cart). */
  product?: {
    variantId: string;
    label: string;
    price: number;
    unit: string;
    sku: string | null;
    barcode: string | null;
    onHand: number;
  };
}

/**
 * "New item" on the Till — for ringing up something that was never added
 * to the catalog (a walk-in item, a one-off). Deliberately requires BOTH
 * products.create (to add the catalog row at all) and inventory.receive
 * (the quantity given is real stock, going through the same ledger a
 * normal Receive Stock does) — the same two-permission split
 * app/(app)/products/actions.ts's createProduct() already documents for
 * opening stock on the full Add Product form (its own 42501 branch: "You
 * can add the product, but not the opening stock").
 *
 * Reuses create_product() rather than a new database function: a name +
 * price + quantity is exactly a one-variant, no-options product with an
 * opening stock, just filled in with sensible defaults (unit "each", tax
 * "standard", no category, no SKU/barcode) instead of asked for. Those
 * defaults are corrected later from the full Products page by anyone with
 * products.edit — this form's whole point is speed at the counter, not a
 * complete catalog entry.
 *
 * Unlike the full Add Product form, the quantity here is REQUIRED and
 * must be positive (quickAddProductSchema) — a brand-new product with no
 * stock could be added, but create_sale() would immediately refuse to
 * sell it ("Not enough stock"), leaving the cashier exactly where they
 * started. Asking for a real quantity up front avoids that dead end.
 *
 * Takes plain parameters rather than FormData: the Till calls this
 * directly from controlled React state inside a transition (same shape as
 * openDrawerNoSale above), not from a native form submission.
 */
export async function quickAddProduct(
  branchId: string,
  name: string,
  sellingPrice: string,
  openingStock: string
): Promise<QuickAddProductResult> {
  const parsed = quickAddProductSchema.safeParse({ name, sellingPrice, openingStock, branchId });

  if (!parsed.success) {
    return { ok: false, error: "Please fix the errors below.", fieldErrors: zodFieldErrors(parsed.error) };
  }

  const supabase = await createServerSupabaseClient();

  let businessId: string;
  try {
    businessId = await getCurrentBusinessId(supabase);
    await requirePermission(supabase, businessId, PERMISSIONS.PRODUCTS_CREATE);
    await requirePermission(supabase, businessId, PERMISSIONS.INVENTORY_RECEIVE);
  } catch (err) {
    if (err instanceof AuthorizationError) {
      return { ok: false, error: "Adding a new item from the till needs permission to both add products and receive stock." };
    }
    console.error("quickAddProduct: permission/business lookup failed", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }

  const { name: productName, sellingPrice: price, openingStock: quantity, branchId: targetBranchId } = parsed.data;

  const { data: productId, error } = await supabase.rpc("create_product", {
    p_business_id: businessId,
    p_name: productName,
    p_description: null,
    p_category_id: null,
    p_unit_of_measure: "each",
    p_tax_category: "standard",
    p_variant_option_names: [],
    p_variants: [
      {
        sku: null,
        barcode: null,
        variant_options: {},
        cost_price: 0,
        selling_price: price,
        opening_stock: quantity,
      },
    ],
    p_branch_id: targetBranchId,
    p_type: "product",
    p_duration_minutes: null,
    p_photo_url: null,
  });

  if (error) {
    console.error("quickAddProduct: create_product rpc failed", error);
    const dup = error.code === "23505" ? duplicateFieldFromError(error.message ?? "") : null;
    if (dup) {
      return { ok: false, error: dup.text, fieldErrors: { [dup.field]: dup.text } };
    }
    if (error.code === "P0001" && error.message) {
      return { ok: false, error: error.message };
    }
    if (error.code === "P0002") {
      return { ok: false, error: "That branch could not be found." };
    }
    return { ok: false, error: "Couldn't add this item. Please try again." };
  }

  // create_product() returns only the new product's id — with no variant
  // option names, it created exactly one (default) variant, so this
  // lookup is unambiguous.
  const { data: variantRow, error: variantError } = await supabase
    .from("product_variants")
    .select("id, sku, barcode, selling_price")
    .eq("product_id", productId)
    .maybeSingle();

  if (variantError || !variantRow) {
    console.error("quickAddProduct: could not read back the created variant", variantError);
    // The product (and its stock) really was created at this point — this
    // is a display-only failure, not data loss. Say which half happened
    // rather than implying nothing did.
    return {
      ok: false,
      error: `"${productName}" was added to your catalog, but couldn't be loaded onto the till automatically — search for it by name to ring it up.`,
    };
  }

  revalidatePath("/products");
  revalidatePath("/till");

  return {
    ok: true,
    product: {
      variantId: variantRow.id,
      label: productName,
      price: Number(variantRow.selling_price),
      unit: "each",
      sku: variantRow.sku,
      barcode: variantRow.barcode,
      onHand: quantity,
    },
  };
}

/**
 * Asks Paystack to prompt the customer's phone for the pending tender on
 * this sale. Returns null on success, or a message for the counter.
 *
 * The amount is read back from the payment row rather than taken from the
 * form: the database decided what was left to charge after any cash, and
 * that is the only figure allowed to reach Paystack.
 */
async function promptCustomerPhone(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  businessId: string,
  saleId: string,
  credentials: NonNullable<Awaited<ReturnType<typeof loadPaystackCredentials>>>
): Promise<string | null> {
  const { data, error } = await supabase
    .from("sale_payments")
    .select("id, amount, momo_number, momo_network")
    .eq("sale_id", saleId)
    .eq("method", "momo")
    .maybeSingle();

  const payment = data as {
    id: string;
    amount: number | string;
    momo_number: string | null;
    momo_network: string | null;
  } | null;

  if (error || !payment) {
    console.error("promptCustomerPhone: could not read the pending tender", error);
    return "The sale was recorded but the mobile money prompt could not be started.";
  }

  if (!payment.momo_number || !payment.momo_network) {
    return "That sale has no mobile money number to prompt.";
  }

  // Paystack requires an email on a charge. It is the shop's, not the
  // customer's: a walk-in has no email, and inventing one per customer
  // would scatter meaningless records through their Paystack dashboard.
  const { data: business } = await supabase.from("businesses").select("email").eq("id", businessId).maybeSingle();
  const email = (business as { email: string | null } | null)?.email ?? "pos@busihub.app";

  const result = await chargeMobileMoney({
    credentials,
    email,
    amount: Number(payment.amount),
    reference: payment.id,
    phone: payment.momo_number,
    network: payment.momo_network as MomoNetwork,
  });

  if (!result.ok) {
    return result.message ?? "Paystack refused that charge.";
  }

  if (result.status === "failed") {
    // Paystack answered immediately and said no.
    const admin = createServiceRoleClient();
    await admin.rpc("settle_sale_payment", {
      p_business_id: businessId,
      p_payment_id: payment.id,
      p_status: "failed",
      p_provider_charge_id: result.chargeId,
      p_failure_reason: result.message ?? "Charge declined",
    });
    return result.message ?? "That charge was declined.";
  }

  if (result.status === "otp_required") {
    // Vodafone/Telecel: Paystack texted the customer a code instead of a
    // direct approval prompt. Nothing settles until someone submits it, so
    // record that this tender is waiting on one and what to show the
    // cashier — the till reads this back and switches to an OTP-entry form
    // instead of the plain "waiting for approval" screen.
    const admin = createServiceRoleClient();
    const { error: promptError } = await admin.rpc("record_momo_provider_prompt", {
      p_business_id: businessId,
      p_payment_id: payment.id,
      p_prompt_text: result.displayText ?? "Ask the customer for the OTP code Paystack just texted them.",
      p_awaiting_otp: true,
    });
    if (promptError) {
      console.error("promptCustomerPhone: could not flag payment as awaiting OTP", promptError);
    }
    return null;
  }

  // Still pending, and not something a cashier types anywhere — most
  // commonly MTN/AirtelTigo's "pay_offline": the customer approves
  // entirely on their own phone (a USSD prompt or their Mobile Money
  // PIN). Record Paystack's own wording for this specific charge so the
  // waiting screen shows real, network-appropriate instructions instead
  // of a generic guess — this is exactly the gap a 2026-09 support report
  // turned out to be: nothing was wrong with the charge, but nobody could
  // tell the cashier what the customer actually needed to do.
  if (result.displayText) {
    const admin = createServiceRoleClient();
    const { error: promptError } = await admin.rpc("record_momo_provider_prompt", {
      p_business_id: businessId,
      p_payment_id: payment.id,
      p_prompt_text: result.displayText,
      p_awaiting_otp: false,
    });
    if (promptError) {
      console.error("promptCustomerPhone: could not record the provider's prompt text", promptError);
    }
  }

  return null;
}