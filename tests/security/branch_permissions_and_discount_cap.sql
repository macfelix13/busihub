-- Busihub — behaviour/security test for migrations 0063 & 0064:
--   1. Per-branch permission enforcement (app_has_branch_permission + RLS).
--   2. Checkout discount cap enforcement (discounts.apply / discounts.apply.unlimited).
--
-- `TEST FAILED` raises carry SQLSTATE ZZ999, which no handler here catches.

\set ON_ERROR_STOP on
\pset format aligned

-- ── fixtures ─────────────────────────────────────────────────────────────

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at)
values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000081',
   'authenticated', 'authenticated', 'branch-owner@busihub.dev.example', 'x', now()),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-000000000082',
   'authenticated', 'authenticated', 'branch-cashier@busihub.dev.example', 'x', now())
on conflict (id) do nothing;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000081';
select register_business('Branch & Discount Shop', 'Kwame', 'Mensah');

-- Create a second branch as Owner, plus a product and stock at both branches.
insert into branches (business_id, name, timezone)
values (app_current_business_id(), 'Branch Two', 'Africa/Accra');

select create_product(
  app_current_business_id(),
  'Discount Test Item', null, null, 'each', 'zero_rated',
  '{}'::text[],
  '[{"sku": "DISC-1", "barcode": "", "variant_options": {}, "cost_price": 40, "selling_price": 100}]'::jsonb
);

insert into inventory_movements (branch_id, variant_id, quantity_delta, reason, note)
select b.id, v.id, 50, 'receive', 'Initial stock'
from branches b
join product_variants v on v.business_id = b.business_id and v.sku = 'DISC-1'
where b.business_id = app_current_business_id();
reset role;
reset request.jwt.claim.sub;

-- Invite/create a Cashier assigned ONLY to the main branch (NOT Branch Two).
do $$
declare
  v_biz uuid;
  v_main_branch uuid;
  v_cashier_role uuid;
begin
  select id into v_biz from businesses where name = 'Branch & Discount Shop';
  select id into v_main_branch from branches where business_id = v_biz and is_main = true;
  select id into v_cashier_role from roles where business_id = v_biz and name = 'Cashier';

  insert into profiles (id, business_id, first_name, last_name, email, status)
  values ('00000000-0000-0000-0000-000000000082', v_biz, 'Ama', 'Cashier', 'branch-cashier@busihub.dev.example', 'active');

  insert into user_branch_roles (user_id, business_id, branch_id, role_id)
  values ('00000000-0000-0000-0000-000000000082', v_biz, v_main_branch, v_cashier_role);
end $$;

-- ── 1. Owner can sell at Branch Two even without an explicit branch role ─

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000081';

do $$
declare
  v_biz uuid := app_current_business_id();
  v_branch2 uuid;
  v_variant uuid;
  v_sale_id uuid;
begin
  select id into v_branch2 from branches where business_id = v_biz and name = 'Branch Two';
  select id into v_variant from product_variants where business_id = v_biz and sku = 'DISC-1';

  -- Owner can also apply a 20% discount (exceeding the 5% default cap) because Owner holds discounts.apply.unlimited.
  v_sale_id := create_sale(
    v_branch2, null, null, 'cash', 80,
    jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'quantity', 1)),
    null, null, 20
  );

  if not exists (
    select 1 from sales
    where id = v_sale_id and total = 80 and discount_percent = 20 and discount_amount = 20
  ) then
    raise exception 'TEST FAILED: Owner sale with 20%% discount on Branch Two did not record expected totals'
      using errcode = 'ZZ999';
  end if;
end $$;

reset role;
reset request.jwt.claim.sub;

-- ── 2. Cashier assigned to Main Branch CANNOT sell at Branch Two ─────────

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000082';

do $$
declare
  v_biz uuid := app_current_business_id();
  v_branch2 uuid;
  v_variant uuid;
  v_blocked boolean := false;
begin
  select id into v_branch2 from branches where business_id = v_biz and name = 'Branch Two';
  select id into v_variant from product_variants where business_id = v_biz and sku = 'DISC-1';

  begin
    perform create_sale(
      v_branch2, null, null, 'cash', 100,
      jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'quantity', 1))
    );
  exception when sqlstate '42501' then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'TEST FAILED: Cashier was allowed to ring up a sale at Branch Two without a role there'
      using errcode = 'ZZ999';
  end if;
end $$;

-- ── 3. Cashier CAN apply a 5% discount at Main Branch, CANNOT exceed 5% ──

do $$
declare
  v_biz uuid := app_current_business_id();
  v_main_branch uuid;
  v_variant uuid;
  v_sale_id uuid;
  v_blocked boolean := false;
begin
  select id into v_main_branch from branches where business_id = v_biz and is_main = true;
  select id into v_variant from product_variants where business_id = v_biz and sku = 'DISC-1';

  -- Within 5% cap: succeeds (100 -> 95).
  v_sale_id := create_sale(
    v_main_branch, null, null, 'cash', 95,
    jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'quantity', 1)),
    null, null, 5
  );

  if not exists (
    select 1 from sales
    where id = v_sale_id and total = 95 and discount_percent = 5 and discount_amount = 5
  ) then
    raise exception 'TEST FAILED: Cashier 5%% discounted sale did not record expected totals'
      using errcode = 'ZZ999';
  end if;

  -- Above 5% cap (e.g. 10%): rejected with 42501.
  begin
    perform create_sale(
      v_main_branch, null, null, 'cash', 90,
      jsonb_build_array(jsonb_build_object('variant_id', v_variant, 'quantity', 1)),
      null, null, 10
    );
  exception when sqlstate '42501' then
    v_blocked := true;
  end;

  if not v_blocked then
    raise exception 'TEST FAILED: Cashier was allowed to exceed the 5%% discount cap'
      using errcode = 'ZZ999';
  end if;
end $$;

reset role;
reset request.jwt.claim.sub;
