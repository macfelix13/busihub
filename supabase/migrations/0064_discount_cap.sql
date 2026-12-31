-- Busihub — 0064: Checkout discount cap enforcement
--
-- Closes Security Audit Item #6 (docs/SECURITY_AUDIT_2026-09.md):
-- `discounts.apply`, `discounts.apply.unlimited`, and
-- `business_settings.pos_settings.default_discount_cap_percent` existed in
-- the schema and settings UI, and the landing page advertised discount
-- caps, but create_sale() never accepted or enforced a discount.
--
-- Design:
--   * `sales.discount_percent` (0..100) and `sales.discount_amount` (>= 0)
--     record the applied order-level discount.
--   * Discount is applied proportionally to each line before tax
--     calculation (inclusive or exclusive) so that:
--       sum(sale_items.line_subtotal) = sales.subtotal
--       sum(sale_items.line_tax)      = sales.tax_total
--       sum(sale_items.line_total)    = sales.total
--     and partial/full refunds (create_refund) automatically refund the
--     actual discounted amount paid, never the undiscounted price.
--   * Server-side enforcement inside create_sale():
--       - p_discount_percent = 0 (default): no discount permission needed.
--       - p_discount_percent > 0: requires `discounts.apply` (or
--         `discounts.apply.unlimited`) at p_branch_id.
--       - p_discount_percent > pos_settings.default_discount_cap_percent
--         (default 5%): requires `discounts.apply.unlimited` at
--         p_branch_id, otherwise rejected with SQLSTATE 42501.

alter table sales
  add column if not exists discount_percent numeric(5, 2) not null default 0
    check (discount_percent >= 0 and discount_percent <= 100),
  add column if not exists discount_amount numeric(14, 2) not null default 0
    check (discount_amount >= 0);

comment on column sales.discount_percent is
  'Order-level discount percentage (0..100) applied at checkout, capped by pos_settings.default_discount_cap_percent unless the caller holds discounts.apply.unlimited.';
comment on column sales.discount_amount is
  'Total currency amount discounted across all lines of the sale.';

-- Freeze discount_percent and discount_amount alongside the other financial
-- columns on completed sales.
create or replace function enforce_sale_status_rules()
returns trigger
language plpgsql
as $$
declare
  v_settling text := coalesce(current_setting('busihub.settling_sale', true), '');
begin
  if new.status is distinct from old.status then
    if old.status = 'awaiting_payment' and new.status = 'completed' then
      if v_settling <> new.id::text then
        raise exception 'A sale is completed by settling its payments, not by writing its status'
          using errcode = 'P0001';
      end if;

    elsif old.status = 'awaiting_payment' and new.status = 'cancelled' then
      if not (app_has_branch_permission(new.branch_id, 'sales.process') or app_is_super_admin()) then
        raise exception 'Missing permission: sales.process' using errcode = '42501';
      end if;

    elsif old.status = 'completed' and new.status = 'voided' then
      if not (app_has_branch_permission(new.branch_id, 'sales.void') or app_is_super_admin()) then
        raise exception 'Missing permission: sales.void' using errcode = '42501';
      end if;

    else
      raise exception 'A sale cannot go from % to %', old.status, new.status using errcode = 'P0001';
    end if;
  end if;

  if new.business_id is distinct from old.business_id
     or new.branch_id is distinct from old.branch_id
     or new.receipt_number is distinct from old.receipt_number
     or new.customer_id is distinct from old.customer_id
     or new.payment_method is distinct from old.payment_method
     or new.subtotal is distinct from old.subtotal
     or new.tax_total is distinct from old.tax_total
     or new.total is distinct from old.total
     or new.discount_percent is distinct from old.discount_percent
     or new.discount_amount is distinct from old.discount_amount
     or new.amount_tendered is distinct from old.amount_tendered
     or new.change_given is distinct from old.change_given
     or new.cashier_id is distinct from old.cashier_id
     or new.created_by is distinct from old.created_by then
    raise exception 'Completed sales cannot be modified' using errcode = '42501';
  end if;

  return new;
end;
$$;

-- Drop the 8-arg signature from 0052 so adding p_discount_percent doesn't
-- create an ambiguous overload.
drop function if exists create_sale(uuid, uuid, uuid, text, numeric, jsonb, jsonb, uuid);

create or replace function create_sale(
  p_branch_id uuid,
  p_cashier_id uuid,
  p_customer_id uuid,
  p_payment_method text,
  p_amount_tendered numeric,
  p_items jsonb,
  p_payments jsonb default null,
  p_client_transaction_id uuid default null,
  p_discount_percent numeric default 0
)
returns uuid
language plpgsql
as $$
declare
  v_business_id       uuid;
  v_sale_id           uuid;
  v_existing_sale_id  uuid;
  v_item              jsonb;
  v_pay               jsonb;
  v_variant           record;
  v_qty               numeric(14, 3);
  v_reference         text;
  v_settings          jsonb;
  v_pos_settings      jsonb;
  v_vat_enabled       boolean;
  v_inclusive         boolean;
  v_vat               numeric;
  v_levies            numeric;
  v_discount_pct      numeric(5, 2);
  v_discount_cap      numeric(5, 2);
  v_gross_before      numeric(14, 2);
  v_line_discount     numeric(14, 2);
  v_discount_total    numeric(14, 2) := 0;
  v_gross             numeric(14, 2);
  v_base              numeric;
  v_line_tax          numeric(14, 2);
  v_line_subtotal     numeric(14, 2);
  v_subtotal          numeric(14, 2) := 0;
  v_tax_total         numeric(14, 2) := 0;
  v_total             numeric(14, 2) := 0;
  v_change            numeric(14, 2) := 0;
  v_lines             jsonb := '[]'::jsonb;
  v_tenders           jsonb;
  v_method            text;
  v_amount            numeric(14, 2);
  v_cash              numeric(14, 2) := 0;
  v_momo              numeric(14, 2) := 0;
  v_credit            numeric(14, 2) := 0;
  v_methods           text[] := '{}';
  v_credit_is_total   boolean := false;
  v_momo_is_remainder boolean := false;
  v_summary           text;
  v_status            text;
  v_payment_id        uuid;
  v_rendered_by       uuid;
  v_provider_id       uuid;
begin
  if p_items is null or jsonb_array_length(p_items) < 1 then
    raise exception 'A sale needs at least one item' using errcode = 'P0001';
  end if;

  if p_cashier_id is not null and p_cashier_id <> auth.uid() then
    raise exception 'A sale can only be attributed to the account that is signed in' using errcode = '42501';
  end if;

  v_discount_pct := round(coalesce(p_discount_percent, 0), 2);
  if v_discount_pct < 0 or v_discount_pct > 100 then
    raise exception 'Discount must be between 0%% and 100%%' using errcode = 'P0001';
  end if;

  if p_payments is null then
    if p_payment_method not in ('cash', 'credit') then
      raise exception 'Unknown payment method' using errcode = '22023';
    end if;
    v_tenders := case
      when p_payment_method = 'credit'
        then jsonb_build_array(jsonb_build_object('method', 'credit'))
      else jsonb_build_array(jsonb_build_object(
        'method', 'cash', 'amount', coalesce(p_amount_tendered, 0)))
    end;
  else
    v_tenders := p_payments;
  end if;

  if jsonb_array_length(v_tenders) < 1 then
    raise exception 'A sale needs at least one payment' using errcode = 'P0001';
  end if;

  select business_id into v_business_id from branches where id = p_branch_id;
  if v_business_id is null then
    raise exception 'Invalid branch_id: branch not found' using errcode = 'P0002';
  end if;

  -- Idempotent replay (0052).
  if p_client_transaction_id is not null then
    select id into v_existing_sale_id
    from sales
    where business_id = v_business_id
      and client_transaction_id = p_client_transaction_id;

    if v_existing_sale_id is not null then
      return v_existing_sale_id;
    end if;
  end if;

  if p_customer_id is not null then
    if not exists (select 1 from customers where id = p_customer_id and business_id = v_business_id) then
      raise exception 'Invalid customer_id: customer not found' using errcode = 'P0002';
    end if;
  end if;

  select tax_settings, pos_settings
  into v_settings, v_pos_settings
  from business_settings
  where business_id = v_business_id;

  -- Enforce discount permissions and cap server-side.
  if v_discount_pct > 0 then
    if not (
      app_has_branch_permission(p_branch_id, 'discounts.apply')
      or app_has_branch_permission(p_branch_id, 'discounts.apply.unlimited')
      or app_is_super_admin()
    ) then
      raise exception 'Missing permission: discounts.apply' using errcode = '42501';
    end if;

    v_discount_cap := coalesce((v_pos_settings ->> 'default_discount_cap_percent')::numeric, 5);

    if v_discount_pct > v_discount_cap
       and not (app_has_branch_permission(p_branch_id, 'discounts.apply.unlimited') or app_is_super_admin()) then
      raise exception 'Discount of %%% exceeds your %%% limit', v_discount_pct, v_discount_cap
        using errcode = '42501';
    end if;
  end if;

  -- ── the tenders, before anything is written ───────────────────────────
  for v_pay in select * from jsonb_array_elements(v_tenders)
  loop
    v_method := v_pay ->> 'method';
    if v_method not in ('cash', 'momo', 'credit') then
      raise exception 'Unknown payment method' using errcode = '22023';
    end if;
    if v_method = 'momo' and p_client_transaction_id is not null then
      raise exception 'Mobile money is not available for a sale synced from offline' using errcode = 'P0001';
    end if;
    if v_method = any (v_methods) then
      raise exception 'The same payment method was given twice' using errcode = 'P0001';
    end if;
    v_methods := v_methods || v_method;

    if v_method = 'cash' then
      v_cash := coalesce((v_pay ->> 'amount')::numeric, 0);
      if v_cash < 0 then
        raise exception 'Cash tendered cannot be negative' using errcode = 'P0001';
      end if;
    elsif v_method = 'credit' and coalesce(jsonb_typeof(v_pay -> 'amount'), 'null') = 'null' then
      v_credit_is_total := true;
    elsif v_method = 'momo' and coalesce(jsonb_typeof(v_pay -> 'amount'), 'null') = 'null' then
      v_momo_is_remainder := true;
      if coalesce(v_pay ->> 'momo_number', '') = '' then
        raise exception 'A mobile money payment needs a phone number' using errcode = 'P0001';
      end if;
      if coalesce(v_pay ->> 'momo_network', '') not in ('mtn', 'vod', 'atl') then
        raise exception 'Choose the customer''s mobile money network' using errcode = 'P0001';
      end if;
    else
      v_amount := (v_pay ->> 'amount')::numeric;
      if v_amount is null or v_amount <= 0 then
        raise exception 'Every payment needs an amount greater than zero' using errcode = 'P0001';
      end if;
      if v_method = 'momo' then
        v_momo := v_amount;
        if coalesce(v_pay ->> 'momo_number', '') = '' then
          raise exception 'A mobile money payment needs a phone number' using errcode = 'P0001';
        end if;
        if coalesce(v_pay ->> 'momo_network', '') not in ('mtn', 'vod', 'atl') then
          raise exception 'Choose the customer''s mobile money network' using errcode = 'P0001';
        end if;
      else
        v_credit := v_amount;
      end if;
    end if;
  end loop;

  if (v_credit > 0 or v_credit_is_total) and array_length(v_methods, 1) > 1 then
    raise exception 'An account sale cannot be part-paid at the till' using errcode = 'P0001';
  end if;

  if (v_credit > 0 or v_credit_is_total) and p_customer_id is null then
    raise exception 'A credit sale needs a customer' using errcode = 'P0001';
  end if;

  if (v_credit > 0 or v_credit_is_total)
     and not (app_has_permission(v_business_id, 'customers.view') or app_is_super_admin()) then
    raise exception 'Missing permission: customers.view' using errcode = '42501';
  end if;

  v_vat_enabled := coalesce((v_settings ->> 'vat_enabled')::boolean, false);
  v_inclusive   := coalesce((v_settings ->> 'vat_inclusive')::boolean, true);
  v_vat         := coalesce((v_settings ->> 'vat_rate')::numeric, 0);
  v_levies      := coalesce((v_settings ->> 'nhil_levy_rate')::numeric, 0)
                 + coalesce((v_settings ->> 'getfund_levy_rate')::numeric, 0)
                 + coalesce((v_settings ->> 'covid_levy_rate')::numeric, 0);

  -- FIRST PASS: price every line, apply discount proportionally, and total.
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item ->> 'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Every line needs a quantity greater than zero' using errcode = 'P0001';
    end if;

    select v.id, v.sku, v.selling_price, v.cost_price, v.status, p.name, p.tax_category, p.type as product_type
    into v_variant
    from product_variants v
    join products p on p.id = v.product_id
    where v.id = (v_item ->> 'variant_id')::uuid
      and v.business_id = v_business_id;

    if v_variant.id is null then
      raise exception 'Invalid variant_id: product not found' using errcode = 'P0002';
    end if;
    if v_variant.status <> 'active' then
      raise exception 'That product is archived and cannot be sold' using errcode = 'P0001';
    end if;

    v_rendered_by := nullif(v_item ->> 'rendered_by', '')::uuid;
    v_provider_id := nullif(v_item ->> 'provider_id', '')::uuid;

    if v_variant.product_type = 'service' then
      if v_rendered_by is not null and v_provider_id is not null then
        raise exception 'Choose one renderer for "%", not two', v_variant.name using errcode = 'P0001';
      end if;
      if v_rendered_by is null and v_provider_id is null then
        raise exception 'Choose who rendered "%"', v_variant.name using errcode = 'P0001';
      end if;

      if v_rendered_by is not null then
        if not exists (
          select 1 from profiles
          where id = v_rendered_by and business_id = v_business_id and status = 'active'
        ) then
          raise exception 'That person is not an active member of this business' using errcode = 'P0002';
        end if;
      else
        if not exists (
          select 1 from service_providers
          where id = v_provider_id
            and business_id = v_business_id
            and branch_id = p_branch_id
            and status = 'active'
        ) then
          raise exception 'That service provider is not active at this branch' using errcode = 'P0002';
        end if;
      end if;
    else
      v_rendered_by := null;
      v_provider_id := null;
    end if;

    v_gross_before := round(v_variant.selling_price * v_qty, 2);
    v_line_discount := case
      when v_discount_pct > 0 then round(v_gross_before * (v_discount_pct / 100), 2)
      else 0
    end;
    v_gross := v_gross_before - v_line_discount;
    v_discount_total := v_discount_total + v_line_discount;

    if not v_vat_enabled or v_variant.tax_category in ('zero_rated', 'exempt') then
      v_line_tax := 0;
      v_line_subtotal := v_gross;
    elsif v_inclusive then
      v_base := v_gross / ((1 + v_levies) * (1 + v_vat));
      v_line_subtotal := round(v_base, 2);
      v_line_tax := v_gross - v_line_subtotal;
    else
      v_line_subtotal := v_gross;
      v_line_tax := round((v_gross * v_levies) + ((v_gross * (1 + v_levies)) * v_vat), 2);
      v_gross := v_line_subtotal + v_line_tax;
    end if;

    v_lines := v_lines || jsonb_build_object(
      'variant_id', v_variant.id,
      'description', v_variant.name,
      'sku', v_variant.sku,
      'quantity', v_qty,
      'unit_price', v_variant.selling_price,
      'unit_cost', coalesce(v_variant.cost_price, 0),
      'tax_category', v_variant.tax_category,
      'line_subtotal', v_line_subtotal,
      'line_tax', v_line_tax,
      'line_total', v_gross,
      'is_service', (v_variant.product_type = 'service'),
      'rendered_by', v_rendered_by,
      'provider_id', v_provider_id
    );

    v_subtotal  := v_subtotal + v_line_subtotal;
    v_tax_total := v_tax_total + v_line_tax;
    v_total     := v_total + v_gross;
  end loop;

  if v_credit_is_total then
    v_credit := v_total;
  end if;

  if v_momo_is_remainder then
    v_momo := v_total - v_cash;
    if v_momo <= 0 then
      raise exception 'The cash already covers this sale — there is nothing to charge to mobile money'
        using errcode = 'P0001';
    end if;
  end if;

  if v_momo + v_credit > v_total then
    raise exception 'The payments come to more than the sale' using errcode = 'P0001';
  end if;

  if v_credit > 0 and v_credit <> v_total then
    raise exception 'An account sale must be for the whole amount' using errcode = 'P0001';
  end if;

  if v_cash + v_momo + v_credit < v_total then
    raise exception 'Not enough tendered for a total of %', v_total using errcode = 'P0001';
  end if;

  if v_cash > 0 then
    v_change := v_cash - (v_total - v_momo - v_credit);
  end if;

  v_status := case when v_momo > 0 then 'awaiting_payment' else 'completed' end;

  v_summary := case
    when array_length(v_methods, 1) > 1 then 'split'
    when v_credit > 0 then 'credit'
    when v_momo > 0 then 'momo'
    else 'cash'
  end;

  perform pg_advisory_xact_lock(hashtextextended('receipt:' || v_business_id::text, 0));

  v_reference := next_receipt_number(v_business_id);

  insert into sales (
    business_id, branch_id, receipt_number, customer_id, status, payment_method,
    discount_percent, discount_amount,
    subtotal, tax_total, total, amount_tendered, change_given, cashier_id, created_by,
    client_transaction_id
  )
  values (
    v_business_id, p_branch_id, v_reference, p_customer_id,
    'awaiting_payment', v_summary,
    v_discount_pct, v_discount_total,
    v_subtotal, v_tax_total, v_total, v_cash, v_change,
    auth.uid(), auth.uid(),
    p_client_transaction_id
  )
  returning id into v_sale_id;

  -- SECOND PASS: the lines.
  for v_item in select * from jsonb_array_elements(v_lines)
  loop
    insert into sale_items (
      sale_id, business_id, variant_id, description, sku, quantity,
      unit_price, unit_cost, cost_is_estimated, tax_category,
      line_subtotal, line_tax, line_total, rendered_by, provider_id
    )
    values (
      v_sale_id, v_business_id, (v_item ->> 'variant_id')::uuid,
      v_item ->> 'description', v_item ->> 'sku', (v_item ->> 'quantity')::numeric,
      (v_item ->> 'unit_price')::numeric, (v_item ->> 'unit_cost')::numeric,
      false,
      v_item ->> 'tax_category',
      (v_item ->> 'line_subtotal')::numeric, (v_item ->> 'line_tax')::numeric,
      (v_item ->> 'line_total')::numeric,
      nullif(v_item ->> 'rendered_by', '')::uuid,
      nullif(v_item ->> 'provider_id', '')::uuid
    );

    if not (v_item ->> 'is_service')::boolean then
      insert into inventory_movements (
        business_id, branch_id, variant_id, quantity_delta, reason,
        reference_type, reference_id, note
      )
      values (
        '00000000-0000-0000-0000-000000000000',
        p_branch_id, (v_item ->> 'variant_id')::uuid, -(v_item ->> 'quantity')::numeric,
        case when p_client_transaction_id is not null then 'sale_synced' else 'sale' end,
        'sale', v_sale_id, 'Sold on ' || v_reference
      );
    end if;
  end loop;

  -- THIRD PASS: the tenders themselves.
  for v_pay in select * from jsonb_array_elements(v_tenders)
  loop
    v_method := v_pay ->> 'method';
    v_amount := case
      when v_method = 'cash' then v_cash
      when v_method = 'credit' then v_credit
      when v_method = 'momo' then v_momo
      else (v_pay ->> 'amount')::numeric
    end;

    continue when v_amount is null or v_amount <= 0;

    v_payment_id := gen_random_uuid();

    insert into sale_payments (
      id, business_id, sale_id, branch_id, method, amount, status,
      provider, provider_reference, momo_number, momo_network, settled_at, created_by
    )
    values (
      v_payment_id, v_business_id, v_sale_id, p_branch_id, v_method, v_amount,
      case when v_method = 'momo' then 'pending' else 'success' end,
      case when v_method = 'momo' then 'paystack' else null end,
      case when v_method = 'momo' then v_payment_id::text else null end,
      v_pay ->> 'momo_number', v_pay ->> 'momo_network',
      case when v_method = 'momo' then null else now() end,
      auth.uid()
    );
  end loop;

  if v_status = 'completed' then
    perform finalize_sale(v_sale_id);
  end if;

  return v_sale_id;
end;
$$;

grant execute on function create_sale(uuid, uuid, uuid, text, numeric, jsonb, jsonb, uuid, numeric) to authenticated;

comment on function create_sale(uuid, uuid, uuid, text, numeric, jsonb, jsonb, uuid, numeric) is
  'Prices and records a sale entirely server-side and moves stock through inventory_movements. 0064 adds p_discount_percent, enforcing discounts.apply and pos_settings.default_discount_cap_percent (unless discounts.apply.unlimited is held).';
