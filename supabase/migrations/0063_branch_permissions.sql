-- Busihub — 0063: Enforce per-branch permissions at the database layer
--
-- Closes Security Audit Item #3 (docs/SECURITY_AUDIT_2026-09.md):
-- app_has_branch_permission() (0008) and requireBranchPermission()
-- (lib/rbac/guard.ts) existed, but operational RLS policies and RPCs
-- checked app_has_permission(business_id, ...) only, allowing a staff
-- member assigned a role at Branch A to transact at Branch B of the same
-- business.
--
-- Owner access across new branches:
-- When a business creates a second branch (app/(app)/branches/actions.ts),
-- user_branch_roles is not automatically populated for the Owner at the
-- new branch. app_has_branch_permission() therefore grants access when:
--   1. app_is_super_admin(), OR
--   2. the caller holds a role at p_branch_id granting p_permission_key, OR
--   3. the caller holds 'business.manage' on p_branch_id's business (Owner).
-- Non-owners (Managers, Cashiers, Inventory Managers, custom roles) do
-- not hold 'business.manage' and are strictly scoped to the branch(es)
-- where they hold the required role.

-- ── 1. Branch permission helper ──────────────────────────────────────────

create or replace function app_has_branch_permission(p_branch_id uuid, p_permission_key text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    app_is_super_admin()
    or exists (
      select 1
      from user_branch_roles ubr
      join role_permissions rp on rp.role_id = ubr.role_id
      join permissions p on p.id = rp.permission_id
      where ubr.user_id = auth.uid()
        and ubr.branch_id = p_branch_id
        and p.key = p_permission_key
    )
    or exists (
      select 1
      from branches b
      where b.id = p_branch_id
        and app_has_permission(b.business_id, 'business.manage')
    );
$$;

alter function app_has_branch_permission(uuid, text) parallel safe;

comment on function app_has_branch_permission(uuid, text) is
  'Branch-level permission check. True for Super Admins, business Owners (business.manage), or users holding a role at p_branch_id that grants p_permission_key.';

-- ── 2. Sales, sale items, sale payments ──────────────────────────────────

drop policy if exists sales_insert on sales;
create policy sales_insert on sales
  for insert
  with check (app_has_branch_permission(branch_id, 'sales.process') or app_is_super_admin());

drop policy if exists sale_items_insert on sale_items;
create policy sale_items_insert on sale_items
  for insert
  with check (
    app_is_super_admin()
    or exists (
      select 1 from sales s
      where s.id = sale_items.sale_id
        and app_has_branch_permission(s.branch_id, 'sales.process')
    )
  );

drop policy if exists sale_payments_insert on sale_payments;
create policy sale_payments_insert on sale_payments
  for insert
  with check (app_has_branch_permission(branch_id, 'sales.process') or app_is_super_admin());

-- ── 3. Refunds & refund items ────────────────────────────────────────────

drop policy if exists refunds_insert on refunds;
create policy refunds_insert on refunds
  for insert
  with check (
    app_is_super_admin()
    or exists (
      select 1 from sales s
      where s.id = refunds.sale_id
        and app_has_branch_permission(s.branch_id, 'sales.refund')
    )
  );

drop policy if exists refund_items_insert on refund_items;
create policy refund_items_insert on refund_items
  for insert
  with check (
    app_is_super_admin()
    or exists (
      select 1 from refunds r
      join sales s on s.id = r.sale_id
      where r.id = refund_items.refund_id
        and app_has_branch_permission(s.branch_id, 'sales.refund')
    )
  );

-- ── 4. Inventory movements & expiry batches ──────────────────────────────

drop policy if exists inventory_movements_insert on inventory_movements;
create policy inventory_movements_insert on inventory_movements
  for insert
  with check (
    app_is_super_admin()
    or (reason = 'receive' and app_has_branch_permission(branch_id, 'inventory.receive'))
    or (reason in ('adjustment', 'stock_count') and app_has_branch_permission(branch_id, 'inventory.adjust'))
  );

drop policy if exists inventory_movements_insert_sale on inventory_movements;
create policy inventory_movements_insert_sale on inventory_movements
  for insert
  with check (
    (reason = 'sale' and app_has_branch_permission(branch_id, 'sales.process'))
    or (
      reason = 'sale_refund'
      and (
        app_has_branch_permission(branch_id, 'sales.process')
        or app_has_branch_permission(branch_id, 'sales.refund')
        or app_has_branch_permission(branch_id, 'sales.void')
      )
    )
  );

drop policy if exists inventory_movements_insert_sale_synced on inventory_movements;
create policy inventory_movements_insert_sale_synced on inventory_movements
  for insert
  with check (
    reason = 'sale_synced'
    and app_has_branch_permission(branch_id, 'sales.process')
  );

drop policy if exists stock_batches_insert on stock_batches;
create policy stock_batches_insert on stock_batches
  for insert
  with check (app_has_branch_permission(branch_id, 'inventory.receive') or app_is_super_admin());

drop policy if exists stock_batches_delete on stock_batches;
create policy stock_batches_delete on stock_batches
  for delete
  using (app_has_branch_permission(branch_id, 'inventory.adjust') or app_is_super_admin());

-- ── 5. Expenses ──────────────────────────────────────────────────────────

drop policy if exists expenses_insert on expenses;
create policy expenses_insert on expenses
  for insert
  with check (app_has_branch_permission(branch_id, 'expenses.create') or app_is_super_admin());

drop policy if exists expenses_update on expenses;
create policy expenses_update on expenses
  for update
  using (app_has_branch_permission(branch_id, 'expenses.approve') or app_is_super_admin())
  with check (app_has_branch_permission(branch_id, 'expenses.approve') or app_is_super_admin());

-- ── 6. Purchase orders ───────────────────────────────────────────────────

drop policy if exists purchase_orders_insert on purchase_orders;
create policy purchase_orders_insert on purchase_orders
  for insert
  with check (app_has_branch_permission(branch_id, 'purchase_orders.create') or app_is_super_admin());

drop policy if exists purchase_orders_update on purchase_orders;
create policy purchase_orders_update on purchase_orders
  for update
  using (
    app_has_branch_permission(branch_id, 'purchase_orders.create')
    or app_has_branch_permission(branch_id, 'purchase_orders.approve')
    or app_has_branch_permission(branch_id, 'inventory.receive')
    or app_is_super_admin()
  )
  with check (
    app_has_branch_permission(branch_id, 'purchase_orders.create')
    or app_has_branch_permission(branch_id, 'purchase_orders.approve')
    or app_has_branch_permission(branch_id, 'inventory.receive')
    or app_is_super_admin()
  );

drop policy if exists purchase_order_items_insert on purchase_order_items;
create policy purchase_order_items_insert on purchase_order_items
  for insert
  with check (
    app_is_super_admin()
    or exists (
      select 1 from purchase_orders po
      where po.id = purchase_order_items.purchase_order_id
        and app_has_branch_permission(po.branch_id, 'purchase_orders.create')
    )
  );

drop policy if exists purchase_order_items_update on purchase_order_items;
create policy purchase_order_items_update on purchase_order_items
  for update
  using (
    app_is_super_admin()
    or exists (
      select 1 from purchase_orders po
      where po.id = purchase_order_items.purchase_order_id
        and (
          app_has_branch_permission(po.branch_id, 'purchase_orders.create')
          or app_has_branch_permission(po.branch_id, 'inventory.receive')
        )
    )
  )
  with check (
    app_is_super_admin()
    or exists (
      select 1 from purchase_orders po
      where po.id = purchase_order_items.purchase_order_id
        and (
          app_has_branch_permission(po.branch_id, 'purchase_orders.create')
          or app_has_branch_permission(po.branch_id, 'inventory.receive')
        )
    )
  );

drop policy if exists purchase_order_items_delete on purchase_order_items;
create policy purchase_order_items_delete on purchase_order_items
  for delete
  using (
    app_is_super_admin()
    or exists (
      select 1 from purchase_orders po
      where po.id = purchase_order_items.purchase_order_id
        and app_has_branch_permission(po.branch_id, 'purchase_orders.create')
    )
  );

create or replace function enforce_purchase_order_rules()
returns trigger
language plpgsql
as $$
declare
  v_allowed_next text[];
begin
  if new.status is distinct from old.status then
    v_allowed_next := case old.status
      when 'draft'              then array['approved', 'cancelled']
      when 'approved'           then array['partially_received', 'received', 'cancelled']
      when 'partially_received' then array['partially_received', 'received', 'cancelled']
      else array[]::text[]
    end;

    if not (new.status = any (v_allowed_next)) then
      raise exception 'Cannot move a purchase order from % to %', old.status, new.status
        using errcode = 'P0001';
    end if;

    if new.status = 'approved'
       and not (app_has_branch_permission(new.branch_id, 'purchase_orders.approve') or app_is_super_admin()) then
      raise exception 'Missing permission: purchase_orders.approve' using errcode = '42501';
    end if;

    if new.status = 'cancelled'
       and not (app_has_branch_permission(new.branch_id, 'purchase_orders.approve') or app_is_super_admin()) then
      raise exception 'Missing permission: purchase_orders.approve' using errcode = '42501';
    end if;

    if new.status in ('partially_received', 'received')
       and not (app_has_branch_permission(new.branch_id, 'inventory.receive') or app_is_super_admin()) then
      raise exception 'Missing permission: inventory.receive' using errcode = '42501';
    end if;
  end if;

  if old.status <> 'draft' and (
       new.supplier_id is distinct from old.supplier_id
    or new.branch_id is distinct from old.branch_id
    or new.reference is distinct from old.reference
    or new.expected_date is distinct from old.expected_date
  ) then
    raise exception 'An approved purchase order can no longer be edited' using errcode = 'P0001';
  end if;

  if old.status = 'draft' and (
       new.supplier_id is distinct from old.supplier_id
    or new.branch_id is distinct from old.branch_id
    or new.reference is distinct from old.reference
    or new.expected_date is distinct from old.expected_date
    or new.notes is distinct from old.notes
  ) and not (app_has_branch_permission(new.branch_id, 'purchase_orders.create') or app_is_super_admin()) then
    raise exception 'Missing permission: purchase_orders.create' using errcode = '42501';
  end if;

  if new.created_by is distinct from old.created_by then
    raise exception 'created_by cannot be changed' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function enforce_purchase_order_item_rules()
returns trigger
language plpgsql
as $$
declare
  v_status    text;
  v_branch_id uuid;
begin
  select status, branch_id into v_status, v_branch_id
  from purchase_orders where id = new.purchase_order_id;

  if new.quantity_received is distinct from old.quantity_received then
    if new.quantity_received < old.quantity_received then
      raise exception 'Received quantity cannot be reduced' using errcode = 'P0001';
    end if;
    if not (app_has_branch_permission(v_branch_id, 'inventory.receive') or app_is_super_admin()) then
      raise exception 'Missing permission: inventory.receive' using errcode = '42501';
    end if;
    if v_status not in ('approved', 'partially_received') then
      raise exception 'This purchase order is not approved for receiving' using errcode = 'P0001';
    end if;
  end if;

  if (
       new.variant_id is distinct from old.variant_id
    or new.quantity_ordered is distinct from old.quantity_ordered
    or new.unit_cost is distinct from old.unit_cost
  ) then
    if v_status <> 'draft' then
      raise exception 'An approved purchase order can no longer be edited' using errcode = 'P0001';
    end if;
    if not (app_has_branch_permission(v_branch_id, 'purchase_orders.create') or app_is_super_admin()) then
      raise exception 'Missing permission: purchase_orders.create' using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

-- ── 7. Sale lifecycle functions (finalize_sale, enforce_sale_status_rules, void_sale) ──

create or replace function finalize_sale(p_sale_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale sales%rowtype;
  v_paid numeric(14, 2);
begin
  select * into v_sale from sales where id = p_sale_id;
  if v_sale.id is null then
    raise exception 'Sale not found' using errcode = 'P0002';
  end if;
  if v_sale.status = 'completed' then
    return;
  end if;
  if v_sale.status <> 'awaiting_payment' then
    raise exception 'A % sale cannot be completed', v_sale.status using errcode = 'P0001';
  end if;

  select coalesce(sum(amount), 0) - v_sale.change_given into v_paid
  from sale_payments
  where sale_id = p_sale_id and status = 'success';

  if v_paid < v_sale.total then
    raise exception 'This sale has not been paid for' using errcode = 'P0001';
  end if;

  if auth.uid() is not null
     and not (app_has_branch_permission(v_sale.branch_id, 'sales.process') or app_is_super_admin()) then
    raise exception 'Missing permission: sales.process' using errcode = '42501';
  end if;

  perform set_config('busihub.settling_sale', p_sale_id::text, true);

  update sales set status = 'completed' where id = p_sale_id;

  if v_sale.payment_method = 'credit' then
    insert into customer_account_entries (
      business_id, customer_id, branch_id, amount, entry_type, reference_type, reference_id, note
    )
    values (
      v_sale.business_id, v_sale.customer_id, v_sale.branch_id, v_sale.total,
      'sale', 'sale', v_sale.id, 'Sale ' || v_sale.receipt_number
    );
  end if;

  perform set_config('busihub.settling_sale', '', true);
end;
$$;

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
     or new.amount_tendered is distinct from old.amount_tendered
     or new.change_given is distinct from old.change_given
     or new.cashier_id is distinct from old.cashier_id
     or new.created_by is distinct from old.created_by then
    raise exception 'Completed sales cannot be modified' using errcode = '42501';
  end if;

  return new;
end;
$$;

create or replace function void_sale(p_sale_id uuid, p_reason text default null)
returns void
language plpgsql
as $$
declare
  v_sale sales%rowtype;
  v_item sale_items%rowtype;
  v_rows int;
begin
  perform pg_advisory_xact_lock(hashtextextended('sale_correction:' || p_sale_id::text, 0));

  select * into v_sale from sales where id = p_sale_id;

  if v_sale.id is null then
    raise exception 'Sale not found' using errcode = 'P0002';
  end if;

  if not (app_has_branch_permission(v_sale.branch_id, 'sales.void') or app_is_super_admin()) then
    raise exception 'Missing permission: sales.void' using errcode = '42501';
  end if;

  if v_sale.status <> 'completed' then
    raise exception '%', case v_sale.status
      when 'voided' then 'This sale has already been voided'
      when 'awaiting_payment' then 'This sale is still waiting for payment — cancel it instead'
      when 'cancelled' then 'This sale was cancelled before it was paid for'
      else 'This sale cannot be voided'
    end using errcode = 'P0001';
  end if;

  if exists (select 1 from refunds where sale_id = p_sale_id) then
    raise exception 'This sale has been refunded and cannot be voided. Refund the rest instead.'
      using errcode = 'P0001';
  end if;

  for v_item in select * from sale_items where sale_id = p_sale_id
  loop
    insert into inventory_movements (
      business_id, branch_id, variant_id, quantity_delta, reason,
      reference_type, reference_id, note
    )
    values (
      '00000000-0000-0000-0000-000000000000',
      v_sale.branch_id, v_item.variant_id, v_item.quantity, 'sale_refund',
      'sale_void', p_sale_id,
      'Void of ' || v_sale.receipt_number || coalesce(' — ' || nullif(p_reason, ''), '')
    );
  end loop;

  if v_sale.payment_method = 'credit' and v_sale.customer_id is not null then
    insert into customer_account_entries (
      business_id, customer_id, branch_id, amount, entry_type, reference_type, reference_id, note
    )
    values (
      '00000000-0000-0000-0000-000000000000',
      v_sale.customer_id, v_sale.branch_id, -v_sale.total, 'refund',
      'sale_void', p_sale_id,
      'Void of ' || v_sale.receipt_number
    );
  end if;

  update sales set status = 'voided' where id = p_sale_id;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception 'Could not void this sale' using errcode = '42501';
  end if;

  insert into notifications (business_id, branch_id, type, severity, reference_type, reference_id, actor_user_id, data)
  values (
    v_sale.business_id, v_sale.branch_id, 'sale_voided', 'warning', 'sale', p_sale_id, (select auth.uid()),
    jsonb_build_object(
      'receipt_number', v_sale.receipt_number,
      'total', v_sale.total,
      'reason', nullif(p_reason, ''),
      'cashier_id', v_sale.cashier_id
    )
  );

  perform log_audit_event(
    v_sale.business_id, v_sale.branch_id, 'sale.voided', 'sale', p_sale_id,
    jsonb_build_object(
      'receipt_number', v_sale.receipt_number,
      'total', v_sale.total,
      'reason', nullif(p_reason, ''),
      'cashier_id', v_sale.cashier_id
    )
  );
end;
$$;
