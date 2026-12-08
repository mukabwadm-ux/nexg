-- Practise everything with a test key (owner, 8 Dec 2026: "yes, both").
--
-- A developer builds against the sandbox before NexG confirms the connection
-- (20270391000100). Until now a test key could not practise a shop's order
-- steps, pricing a quote, or a specialist workflow: the docs said so. This
-- adds all three, in the sandbox only. Nothing here touches a real order,
-- booking, customer or money.
--
-- 1. Test customer orders. rpc_order_customer_api_test serves
--    POST /v1/test/orders: "a customer orders from your shop". It makes a
--    test order (api_test_order, channel nexg) from the merchant's own
--    catalogue, with its lines, variants and skus, the primary branch, and a
--    test payment, and sends booking.created to the merchant's test
--    endpoints. api_test_order gains channel, fulfilment, items, branch,
--    subtotal_cents and the decline's reason and refund; fn_api_test_order_object
--    shows them, so a test order has the live shape.
-- 2. Order steps on them. rpc_order_step_api_test serves POST
--    /v1/orders/{id}/start, /ready and /decline for a test key, under the
--    rules of fn_order_merchant_step and fn_order_merchant_decline
--    (20270390000100): paid first, start before ready, decline only before
--    the start with a reason from the list, a paid order refunded in full,
--    the same step twice answers changed false. The events
--    (booking.status_changed, booking.stage_changed) come from the existing
--    test order trigger.
-- 3. Quotes. A test reservation can be made with price_required (and a
--    price_guide). Accepting it needs final_price_cents, which becomes its
--    total; the customer then pays (rpc_reservation_act_api_test, as in
--    20270344000200 otherwise).
-- 4. Workflows. A test reservation can carry a specialist workflow (a tour,
--    laundry, made to order, a membership, freight or a service job). The API
--    server plans it and takes each step with the shared workflow rules
--    (@nexg/booking-config, the code the booking engine runs), then saves the
--    result here: rpc_reservation_workflow_read_api_test reads the state,
--    rpc_reservation_workflow_api_test saves a step under the version read.
--    The reservation shows workflow, price_required and price_guide as live
--    ones do.
-- 5. A test payment. rpc_reservation_pay_api_test serves POST
--    /v1/test/reservations/{id}/pay: the customer pays the total, which
--    unlocks the steps that wait for payment. A plain booking confirms itself
--    when paid, as before.
-- 6. A test delivery order can be given a test rider once it is ready
--    (fn_api_test_order_rider), as a test ride or courier can.
--
-- Every function is granted to service_role only and refuses a live key.
--
-- Rollback: drop the five new functions; drop rpc_reservation_create_api_test
-- (text, jsonb, jsonb) and re-run it from 20270344000100; re-run
-- fn_api_test_order_object from 20270390000100, fn_api_test_order_rider from
-- 20270105030100, fn_api_test_reservation_object
-- and rpc_reservation_act_api_test from 20270344000200; drop the new columns
-- of api_test_order and api_test_reservation; delete the four
-- wiring_audit_exempt rows.

-- ═══════════════════════════════════════════════════════════════ 1. test customer orders

alter table public.api_test_order
  add column channel text not null default 'api' check (channel in ('api', 'nexg')),
  add column fulfilment text not null default 'delivery'
    check (fulfilment in ('delivery', 'pickup')),
  add column items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  add column branch jsonb check (branch is null or jsonb_typeof(branch) = 'object'),
  add column subtotal_cents bigint check (subtotal_cents is null or subtotal_cents >= 0),
  add column refund_cents bigint check (refund_cents is null or refund_cents >= 0),
  add column decline_reason text,
  add column decline_note text check (decline_note is null or char_length(decline_note) <= 300);

comment on column public.api_test_order.channel is
  'api: a NexG service the merchant booked with a test key (POST /v1/orders). nexg: a test customer order from the merchant''s catalogue (POST /v1/test/orders).';

-- The live shape (fn_api_order_object), for a test order of either kind.
create or replace function public.fn_api_test_order_object(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', t.id,
    'reference', t.reference,
    'channel', t.channel,
    'service', t.service,
    'quantity', t.quantity,
    'status', public.fn_api_booking_status(t.stage),
    'stage', t.stage,
    'fulfilment', t.fulfilment,
    'payment_method', t.payment_method,
    'payment_status', t.payment_status,
    'currency', t.currency,
    'subtotal_cents', coalesce(t.subtotal_cents, t.total_cents),
    'total_cents', t.total_cents,
    'scheduled_for', t.scheduled_for,
    'pickup_label', t.pickup_label,
    'dropoff_label', t.dropoff_label,
    'created_at', t.created_at,
    'branch', t.branch,
    'items', t.items,
    'rider', public.fn_api_test_booking_rider(t.id)
  )
  from public.api_test_order t
  where t.id = p_id
$$;

/*
 * POST /v1/test/orders: a customer orders from the merchant's shop, in the
 * sandbox. The body is optional:
 *   items           [{item_id, variant_id?, quantity?}], 1 to 20 of the
 *                   merchant's own catalogue items. Left out: up to two items
 *                   that are on sale, or a sample line if the catalogue has none.
 *   fulfilment      delivery (default) or pickup.
 *   payment_method  mpesa_stk (default), card or cash_on_delivery.
 *   paid            true (default): the test payment went through. false: it
 *                   is still waiting, so start is refused, as live.
 *   branch_id       one of the merchant's branches; default the primary one.
 */
create function public.rpc_order_customer_api_test(p_api_key text, p_order jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key := public.fn_api_sandbox_key(p_api_key);
  v_in jsonb := coalesce(p_order, '{}'::jsonb);
  v_entry jsonb;
  v_items jsonb := '[]'::jsonb;
  v_item public.catalogue_item;
  v_variant public.catalogue_variant;
  v_item_id uuid;
  v_variant_id uuid;
  v_qty integer;
  v_price bigint;
  v_subtotal bigint := 0;
  v_count integer := 0;
  v_fulfilment text;
  v_method text;
  v_paid boolean;
  v_branch jsonb;
  v_branch_id uuid;
  v_sample boolean := false;
  v_ref text;
  v_id uuid;
begin
  if jsonb_typeof(v_in) <> 'object' then
    raise exception 'Send the test order as a JSON object, or nothing.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(v_in) k
             where k not in ('items', 'fulfilment', 'payment_method', 'paid', 'branch_id')) then
    raise exception 'A test order takes items, fulfilment, payment_method, paid and branch_id.'
      using errcode = '22023';
  end if;

  v_fulfilment := coalesce(v_in ->> 'fulfilment', 'delivery');
  if v_fulfilment not in ('delivery', 'pickup') then
    raise exception 'fulfilment is delivery or pickup.' using errcode = '22023';
  end if;
  v_method := coalesce(v_in ->> 'payment_method', 'mpesa_stk');
  if v_method not in ('mpesa_stk', 'card', 'cash_on_delivery') then
    raise exception 'payment_method is mpesa_stk, card or cash_on_delivery.' using errcode = '22023';
  end if;
  if v_in ? 'paid' and jsonb_typeof(v_in -> 'paid') <> 'boolean' then
    raise exception 'paid is true or false.' using errcode = '22023';
  end if;
  if v_method = 'cash_on_delivery' and (v_in ->> 'paid')::boolean then
    raise exception 'A cash on delivery order is paid when it arrives: leave paid out.'
      using errcode = '22023';
  end if;
  v_paid := v_method <> 'cash_on_delivery' and coalesce((v_in ->> 'paid')::boolean, true);

  -- The lines: the merchant's own items, or what it has on sale.
  if v_in ? 'items' then
    if jsonb_typeof(v_in -> 'items') <> 'array'
       or jsonb_array_length(v_in -> 'items') not between 1 and 20 then
      raise exception 'items is a list of 1 to 20 of your catalogue items.' using errcode = '22023';
    end if;
    for v_entry in select value from jsonb_array_elements(v_in -> 'items') loop
      if jsonb_typeof(v_entry) <> 'object'
         or exists (select 1 from jsonb_object_keys(v_entry) k
                    where k not in ('item_id', 'variant_id', 'quantity')) then
        raise exception 'Each item is {item_id, variant_id, quantity}.' using errcode = '22023';
      end if;
      begin
        v_item_id := (v_entry ->> 'item_id')::uuid;
        v_variant_id := (v_entry ->> 'variant_id')::uuid;
        v_qty := coalesce((v_entry ->> 'quantity')::integer, 1);
      exception when others then
        raise exception 'item_id and variant_id are ids from your catalogue; quantity is a whole number.'
          using errcode = '22023';
      end;
      if v_qty not between 1 and 50 then
        raise exception 'quantity is 1 to 50.' using errcode = '22023';
      end if;

      select i.* into v_item from public.catalogue_item i
       where i.id = v_item_id and i.merchant_id = v_key.merchant_id;
      if not found then
        raise exception 'No item % in your catalogue.', coalesce(v_entry ->> 'item_id', '(none)')
          using errcode = '22023';
      end if;

      v_variant := null;
      if v_variant_id is not null then
        select v.* into v_variant from public.catalogue_variant v
         where v.id = v_variant_id and v.item_id = v_item.id and v.archived_at is null;
        if not found then
          raise exception 'Variant % is not one of %''s.', v_variant_id, v_item.name
            using errcode = '22023';
        end if;
      else
        -- An item sold in versions: the first one on sale, as a customer would pick one.
        select v.* into v_variant from public.catalogue_variant v
         where v.item_id = v_item.id and v.archived_at is null
         order by v.available desc, v.created_at, v.id
         limit 1;
      end if;

      v_price := coalesce(v_variant.price_kes, v_item.price_kes);
      if v_price is null then
        raise exception '% has no price yet: set one in your catalogue first.', v_item.name
          using errcode = '22023';
      end if;
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'line_id', gen_random_uuid(),
        'item_id', v_item.id,
        'name', v_item.name,
        'variant', case when v_variant.id is not null then public.fn_variant_label(v_variant.value_ids) end,
        'sku', v_variant.sku,
        'quantity', v_qty,
        'unit', v_item.unit_label,
        'unit_price_cents', v_price * 100,
        'total_cents', v_price * 100 * v_qty,
        'note', null,
        'message', null));
      v_subtotal := v_subtotal + v_price * 100 * v_qty;
      v_count := v_count + v_qty;
    end loop;
  else
    for v_item in
      select i.* from public.catalogue_item i
       where i.merchant_id = v_key.merchant_id
         and i.available and not i.sold_out and not i.digital and i.kind = 'buy'
         and (i.price_kes is not null
              or exists (select 1 from public.catalogue_variant v
                          where v.item_id = i.id and v.archived_at is null))
       order by i.highlighted desc, i.sort, i.created_at, i.id
       limit 2
    loop
      select v.* into v_variant from public.catalogue_variant v
       where v.item_id = v_item.id and v.archived_at is null
       order by v.available desc, v.created_at, v.id
       limit 1;
      if not found then
        v_variant := null;
      end if;
      v_price := coalesce(v_variant.price_kes, v_item.price_kes);
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'line_id', gen_random_uuid(),
        'item_id', v_item.id,
        'name', v_item.name,
        'variant', case when v_variant.id is not null then public.fn_variant_label(v_variant.value_ids) end,
        'sku', v_variant.sku,
        'quantity', 1,
        'unit', v_item.unit_label,
        'unit_price_cents', v_price * 100,
        'total_cents', v_price * 100,
        'note', null,
        'message', null));
      v_subtotal := v_subtotal + v_price * 100;
      v_count := v_count + 1;
    end loop;

    if v_count = 0 then
      v_sample := true;
      v_items := jsonb_build_array(jsonb_build_object(
        'line_id', gen_random_uuid(),
        'item_id', null,
        'name', 'Sample item',
        'variant', null,
        'sku', null,
        'quantity', 2,
        'unit', null,
        'unit_price_cents', 50000,
        'total_cents', 100000,
        'note', null,
        'message', null));
      v_subtotal := 100000;
      v_count := 2;
    end if;
  end if;

  -- The branch that prepares it.
  if v_in ? 'branch_id' then
    begin
      v_branch_id := (v_in ->> 'branch_id')::uuid;
    exception when others then
      raise exception 'branch_id is the id of one of your branches.' using errcode = '22023';
    end;
    select jsonb_build_object('branch_id', b.id, 'name', b.name) into v_branch
      from public.merchant_branch b
     where b.id = v_branch_id and b.merchant_id = v_key.merchant_id and b.deleted_at is null;
    if v_branch is null then
      raise exception 'No branch % is yours.', v_branch_id using errcode = '22023';
    end if;
  else
    select jsonb_build_object('branch_id', b.id, 'name', b.name) into v_branch
      from public.merchant_branch b
     where b.merchant_id = v_key.merchant_id and b.deleted_at is null
     order by b.is_primary desc, b.created_at, b.id
     limit 1;
  end if;

  -- Keep the sandbox small, as for test bookings: 30 days, at most 500.
  delete from public.api_test_order t
   where t.merchant_id = v_key.merchant_id and t.created_at < now() - interval '30 days';
  if (select count(*) from public.api_test_order t where t.merchant_id = v_key.merchant_id) >= 500 then
    raise exception 'This merchant has 500 test orders. Older ones are removed after 30 days.'
      using errcode = 'P0005';
  end if;

  v_ref := 'TEST-' || to_char(now() at time zone 'Africa/Nairobi', 'YYMMDD') || '-'
    || upper(left(replace(gen_random_uuid()::text, '-', ''), 6));

  insert into public.api_test_order (
    merchant_id, api_key_id, reference, service, quantity, stage, payment_method,
    payment_status, total_cents, price_source, pickup_label, dropoff_label, payload,
    channel, fulfilment, items, branch, subtotal_cents
  ) values (
    v_key.merchant_id, v_key.id, v_ref, '', least(greatest(v_count, 1), 60), 'placed', v_method,
    case when v_paid then 'paid' else 'pending' end, v_subtotal,
    case when v_sample then 'sample' else 'settings' end,
    v_branch ->> 'name',
    case when v_fulfilment = 'delivery' then 'Test customer, Westlands' else 'Collected at the shop' end,
    v_in, 'nexg', v_fulfilment, v_items, v_branch, v_subtotal
  ) returning id into v_id;
  -- tg_api_webhook_test_order_event sends booking.created to the test endpoints.

  return jsonb_build_object('ok', true, 'order', public.fn_api_test_order_object(v_id));
end;
$$;

comment on function public.rpc_order_customer_api_test(text, jsonb) is
  'POST /v1/test/orders: a test customer order at the merchant''s shop, from its own catalogue, for practising start, ready and decline with a test key. Sandbox only: no real order, customer or money.';

revoke all on function public.rpc_order_customer_api_test(text, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_order_customer_api_test(text, jsonb) to service_role;

-- ═══════════════════════════════════════════════════════════════ 2. order steps in the sandbox

/*
 * POST /v1/orders/{id}/start, /ready and /decline with a test key, on a test
 * customer order. The rules and words of fn_order_merchant_step and
 * fn_order_merchant_decline; the answer of rpc_order_step_api.
 */
create function public.rpc_order_step_api_test(
  p_api_key text,
  p_order_id uuid,
  p_step text,
  p_reason text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key := public.fn_api_sandbox_key(p_api_key);
  t public.api_test_order;
  v_from text;
  v_already boolean := false;
  v_refund bigint := 0;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_rider boolean;
begin
  if p_step not in ('start', 'ready', 'decline') then
    raise exception 'The step is start, ready or decline.' using errcode = '22023';
  end if;

  -- Only test customer orders: a test booking of a NexG service moves with POST /v1/test/orders/{id}/status.
  select * into t from public.api_test_order
   where id = p_order_id and merchant_id = v_key.merchant_id and channel = 'nexg'
   for update;
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  v_from := public.fn_api_booking_status(t.stage);

  if p_step = 'decline' then
    if t.stage = 'cancelled' and t.decline_reason is not null then
      v_already := true;
    else
      if t.stage not in ('placed', 'confirmed') then
        raise exception 'This order is % and can no longer be declined. Ask NexG support to cancel it.', t.stage
          using errcode = '22023', hint = 'wrong_stage';
      end if;
      if p_reason is null
         or p_reason not in ('out_of_stock', 'closing', 'too_busy', 'cannot_deliver', 'other') then
        raise exception 'Choose why: out of stock, closing, too busy, cannot deliver there, or other.'
          using errcode = '22023', hint = 'bad_reason';
      end if;
      if p_reason = 'other' and v_note is null then
        raise exception 'Say why, so the customer knows.' using errcode = '22023', hint = 'note_needed';
      end if;
      if v_note is not null and char_length(v_note) > 300 then
        raise exception 'Keep the note to 300 characters.' using errcode = '22023';
      end if;
      v_refund := case when t.payment_status in ('paid', 'collected') then t.total_cents else 0 end;
      update public.api_test_order
         set stage = 'cancelled',
             payment_status = case when v_refund > 0 then 'refunded' else payment_status end,
             refund_cents = v_refund,
             decline_reason = p_reason,
             decline_note = v_note
       where id = t.id;
    end if;
  else
    if (p_step = 'start' and t.stage = 'preparing') or (p_step = 'ready' and t.stage = 'ready') then
      v_already := true;
    else
      if t.payment_method in ('mpesa_stk', 'card', 'bank_transfer')
         and t.payment_status not in ('paid', 'collected') then
        raise exception 'Wait for the customer''s payment before starting this order.'
          using errcode = '22023', hint = 'awaiting_payment';
      end if;
      if p_step = 'start' then
        if t.stage not in ('placed', 'confirmed') then
          raise exception 'This order is % and cannot be started.', t.stage
            using errcode = '22023', hint = 'wrong_stage';
        end if;
        update public.api_test_order set stage = 'preparing' where id = t.id;
      else
        if t.stage <> 'preparing' then
          raise exception 'Start this order before marking it ready.'
            using errcode = '22023', hint = 'wrong_stage';
        end if;
        update public.api_test_order set stage = 'ready' where id = t.id;
        -- In the sandbox the rider search always starts for a delivery; a rider
        -- is assigned with POST /v1/test/orders/{id}/rider.
        v_rider := t.fulfilment = 'delivery';
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', not v_already,
    'order', public.fn_api_test_order_object(t.id),
    'previous_status', v_from,
    'refund_cents', v_refund,
    'rider_search', v_rider);
end;
$$;

comment on function public.rpc_order_step_api_test(text, uuid, text, text, text) is
  'POST /v1/orders/{id}/start, /ready and /decline with a test key: the merchant portal''s rules on a test customer order (rpc_order_customer_api_test). Sandbox only.';

revoke all on function public.rpc_order_step_api_test(text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.rpc_order_step_api_test(text, uuid, text, text, text) to service_role;

/*
 * A test rider for a test customer order sent by delivery, as for a test ride
 * or courier (20270105030100): POST /v1/test/orders/{id}/rider, once it is
 * ready, sends booking.rider_assigned. A pickup order has no rider.
 */
create or replace function public.fn_api_test_order_rider(p_id uuid, p_merchant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.api_test_order;
  v_kind text;
  v_at timestamptz := clock_timestamp();
begin
  select * into t
  from public.api_test_order
  where id = p_id and merchant_id = p_merchant_id
  for update;

  if not found then
    raise exception 'That order does not exist.' using errcode = 'P0002';
  end if;

  if t.channel = 'nexg' then
    if t.fulfilment <> 'delivery' then
      raise exception 'The customer collects this order, so it has no rider.' using errcode = '22023';
    end if;
  else
    select s.kind into v_kind from public.api_service s where s.code = t.service;
    if v_kind is null or v_kind not in ('ride', 'courier') then
      raise exception 'Only a ride or a courier has a rider.' using errcode = '22023';
    end if;
  end if;

  if t.stage in ('delivered', 'cancelled') then
    raise exception 'This test booking is %, so it needs no rider.',
      public.fn_api_booking_status(t.stage) using errcode = '22023';
  end if;

  update public.api_test_order set rider_assigned_at = v_at where id = p_id;

  return jsonb_build_object(
    'order', public.fn_api_test_order_object(p_id),
    'assigned_at', v_at);
end;
$$;

-- ═══════════════════════════════════════════════════════════════ 3 and 4. quotes and workflows

alter table public.api_test_reservation
  add column price_required boolean not null default false,
  add column price_guide jsonb check (price_guide is null or jsonb_typeof(price_guide) = 'object'),
  add column workflow jsonb check (workflow is null or jsonb_typeof(workflow) = 'object'),
  add column workflow_state jsonb
    check (workflow_state is null or jsonb_typeof(workflow_state) = 'object');

comment on column public.api_test_reservation.workflow_state is
  'The specialist workflow''s full state, planned and moved by the API server with @nexg/booking-config. workflow is what the API shows of it.';

/* The live shape, for a test reservation: as in 20270344000200, plus price_required, price_guide, deposit and workflow. */
create or replace function public.fn_api_test_reservation_object(r public.api_test_reservation)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', r.id::text,
    'kind', r.kind,
    'status', r.status,
    'stage', r.stage,
    'offering', jsonb_build_object('id', null, 'name', r.offering_name, 'model', r.offering_model),
    'starts_at', r.starts_at,
    'ends_at', r.ends_at,
    'quantity', r.quantity,
    'payment_state', r.payment_state,
    'version', r.version,
    'updated_at', r.updated_at,
    'occurrence_id', null,
    'resource_ids', '[]'::jsonb,
    'ticket_type', null,
    'capacity_unit', 'place',
    'guest_name', r.guest_name,
    'trip', r.trip,
    'service_location', null,
    'notes', r.notes,
    'currency', 'KES',
    'total_cents', r.total_cents,
    'paid_cents', r.paid_cents,
    'checked_in_at', null,
    'booked_on', 'nexg',
    'created_at', r.created_at,
    'driver', case
      when r.driver is null then null
      when r.status in ('confirmed', 'in_progress')
           and (r.driver -> 'location' ->> 'at')::timestamptz >= now() - interval '30 minutes'
        then r.driver
      else (r.driver - 'location') || jsonb_build_object('location', null)
    end,
    'refund_state', r.refund_state,
    'price_required', r.price_required,
    'price_guide', r.price_guide,
    'deposit', null,
    -- A cancelled or declined workflow booking has no steps left.
    'workflow', case
      when r.workflow is not null and r.status = 'cancelled'
        then r.workflow || jsonb_build_object('state', 'CANCELLED', 'next_steps', '[]'::jsonb)
      else r.workflow
    end);
$$;

revoke all on function public.fn_api_test_reservation_object(public.api_test_reservation)
  from public, anon, authenticated;

/*
 * POST /v1/test/reservations, as in 20270344000100, plus:
 *   price_required  true: a quote waiting for the business's price. It has no
 *                   total until it is accepted with final_price_cents.
 *   price_guide     {min_cents, max_cents}, the range shown to the customer.
 *   p_workflow      {state, view, total_cents}: a specialist workflow the API
 *                   server planned (never the developer's own body).
 */
drop function public.rpc_reservation_create_api_test(text, jsonb);

create function public.rpc_reservation_create_api_test(
  p_api_key text,
  p_reservation jsonb,
  p_workflow jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := public.fn_api_test_reservation_key(p_api_key, 'merchant_write');
  v_in jsonb := coalesce(p_reservation, '{}'::jsonb);
  v_start timestamptz;
  v_end timestamptz;
  v_total bigint;
  v_kind text;
  v_quote boolean;
  v_guide jsonb;
  v_row public.api_test_reservation;
begin
  if jsonb_typeof(v_in) <> 'object' then
    raise exception 'Send the test reservation as a JSON object.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_object_keys(v_in) k
             where k not in ('kind', 'offering_name', 'offering_model', 'starts_at', 'ends_at',
                             'quantity', 'guest_name', 'trip', 'notes', 'total_cents',
                             'price_required', 'price_guide')) then
    raise exception 'A test reservation takes kind, offering_name, offering_model, starts_at, ends_at, quantity, guest_name, trip, notes, total_cents, price_required and price_guide.'
      using errcode = '22023';
  end if;
  if p_workflow is not null
     and (jsonb_typeof(p_workflow -> 'state') is distinct from 'object'
          or jsonb_typeof(p_workflow -> 'view') is distinct from 'object'
          or jsonb_typeof(p_workflow -> 'view' -> 'next_steps') is distinct from 'array') then
    raise exception 'A planned workflow has a state and a view.' using errcode = '22023';
  end if;

  v_quote := coalesce((v_in ->> 'price_required')::boolean, false);
  begin
    v_start := coalesce((v_in ->> 'starts_at')::timestamptz, date_trunc('hour', now()) + interval '1 day');
    v_end := coalesce((v_in ->> 'ends_at')::timestamptz, v_start + interval '1 hour');
    v_total := case when v_quote then null
                    else coalesce((v_in ->> 'total_cents')::bigint,
                                  (p_workflow ->> 'total_cents')::bigint, 0) end;
  exception when others then
    raise exception 'starts_at and ends_at are times with an offset; total_cents is a whole number.'
      using errcode = '22023';
  end;
  v_kind := coalesce(v_in ->> 'kind',
                     case when v_quote or p_workflow is not null then 'request' else 'reservation' end);
  if v_kind not in ('reservation', 'request') then
    raise exception 'kind is reservation or request.' using errcode = '22023';
  end if;
  if v_end <= v_start then
    raise exception 'ends_at must follow starts_at.' using errcode = '22023';
  end if;
  if v_quote and v_in ? 'total_cents' then
    raise exception 'A quote has no price yet: leave total_cents out, and accept it with final_price_cents.'
      using errcode = '22023';
  end if;
  if v_quote and p_workflow is not null then
    raise exception 'A workflow booking is priced with its own steps: leave price_required out.'
      using errcode = '22023';
  end if;
  if v_in ? 'price_guide' then
    if not v_quote then
      raise exception 'price_guide goes with price_required: true.' using errcode = '22023';
    end if;
    if jsonb_typeof(v_in -> 'price_guide') <> 'object'
       or exists (select 1 from jsonb_object_keys(v_in -> 'price_guide') k
                  where k not in ('min_cents', 'max_cents'))
       or jsonb_typeof(v_in -> 'price_guide' -> 'min_cents') <> 'number'
       or jsonb_typeof(v_in -> 'price_guide' -> 'max_cents') <> 'number'
       or (v_in -> 'price_guide' ->> 'min_cents')::numeric < 0
       or (v_in -> 'price_guide' ->> 'min_cents')::numeric > (v_in -> 'price_guide' ->> 'max_cents')::numeric
       or (v_in -> 'price_guide' ->> 'max_cents')::numeric > 100000000000
       or (v_in -> 'price_guide' ->> 'min_cents')::numeric <> trunc((v_in -> 'price_guide' ->> 'min_cents')::numeric)
       or (v_in -> 'price_guide' ->> 'max_cents')::numeric <> trunc((v_in -> 'price_guide' ->> 'max_cents')::numeric) then
      raise exception 'price_guide is {min_cents, max_cents}: whole numbers, min no more than max.'
        using errcode = '22023';
    end if;
    v_guide := jsonb_build_object(
      'min_cents', (v_in -> 'price_guide' ->> 'min_cents')::bigint,
      'max_cents', (v_in -> 'price_guide' ->> 'max_cents')::bigint);
  end if;

  -- Keep the sandbox small: 30 days, at most 500 a merchant.
  delete from public.api_test_reservation t
  where t.merchant_id = v_merchant and t.created_at < now() - interval '30 days';
  if (select count(*) from public.api_test_reservation t where t.merchant_id = v_merchant) >= 500 then
    raise exception 'This merchant has 500 test reservations. Older ones are removed after 30 days.'
      using errcode = 'P0005';
  end if;

  begin
    insert into public.api_test_reservation
      (merchant_id, kind, stage, offering_name, offering_model, starts_at, ends_at, quantity,
       guest_name, trip, notes, total_cents, payment_state, price_required, price_guide,
       workflow, workflow_state)
    values (
      v_merchant,
      v_kind,
      case when p_workflow is not null then lower(left(p_workflow -> 'view' ->> 'state', 40))
           when v_kind = 'request' then 'pending'
           when v_total > 0 then 'held'
           else 'pending' end,
      coalesce(nullif(btrim(v_in ->> 'offering_name'), ''),
               case when p_workflow is not null then 'Test ' || lower(replace(v_in ->> 'offering_model', '_', ' '))
                    when v_quote then 'Test quote'
                    else 'Test transfer' end),
      upper(coalesce(nullif(v_in ->> 'offering_model', ''),
                     case when v_quote then 'REQUEST_QUOTE' else 'TRANSFER' end)),
      v_start,
      v_end,
      coalesce((v_in ->> 'quantity')::integer, 1),
      coalesce(nullif(btrim(v_in ->> 'guest_name'), ''), 'Test Guest'),
      case when jsonb_typeof(v_in -> 'trip') = 'object' then v_in -> 'trip' end,
      nullif(v_in ->> 'notes', ''),
      v_total,
      case when coalesce(v_total, 0) > 0 then 'awaiting_payment' else 'not_required' end,
      v_quote,
      v_guide,
      p_workflow -> 'view',
      p_workflow -> 'state')
    returning * into v_row;
  exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'A value is out of range: quantity 1 to 1000, names up to 120 or 200 characters, notes up to 2000.'
      using errcode = '22023';
  end;

  perform public.fn_api_webhook_enqueue(v_merchant, 'test', 'reservation.created', null,
    jsonb_build_object('reservation', public.fn_api_test_reservation_summary(v_row)));

  return jsonb_build_object('ok', true, 'reservation', public.fn_api_test_reservation_object(v_row));
end;
$$;

revoke all on function public.rpc_reservation_create_api_test(text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.rpc_reservation_create_api_test(text, jsonb, jsonb) to service_role;

/*
 * accept, decline and driver on a test reservation, as in 20270344000200,
 * except accept: a workflow booking is refused (its own steps accept it, as
 * live), and a quote (price_required) needs final_price_cents, which becomes
 * its total; the customer then pays it (POST /v1/test/reservations/{id}/pay).
 */
create or replace function public.rpc_reservation_act_api_test(
  p_api_key text,
  p_id uuid,
  p_action text,
  p_input jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := public.fn_api_test_reservation_key(p_api_key, 'merchant_write');
  v_in jsonb := coalesce(p_input, '{}'::jsonb);
  v_row public.api_test_reservation;
  v_before text;
  v_driver jsonb;
  v_name text;
  v_vehicle text;
  v_plate text;
  v_final bigint;
begin
  if p_action not in ('accept', 'decline', 'driver') then
    raise exception 'The action is accept, decline or driver.' using errcode = '22023';
  end if;

  select t.* into v_row
  from public.api_test_reservation t
  where t.merchant_id = v_merchant and t.id = p_id
  for update;
  if not found then
    raise exception 'No test reservation with that id.' using errcode = 'P0002';
  end if;

  if jsonb_typeof(v_in -> 'expected_version') is distinct from 'number'
     or (v_in ->> 'expected_version')::numeric <> v_row.version then
    raise exception 'The reservation changed. Read it again and send its version as expected_version.'
      using errcode = 'P0005';
  end if;
  v_before := v_row.status;

  if p_action = 'accept' then
    if v_row.workflow is not null then
      raise exception 'This booking runs through its own steps: send one of workflow.next_steps to POST /v1/reservations/{id}/steps.'
        using errcode = '22023';
    end if;
    if v_row.price_required and not (v_in ? 'final_price_cents') then
      raise exception 'This is a quote: accept it with final_price_cents, the price the customer then pays in full.'
        using errcode = '22023';
    end if;
    if not v_row.price_required and v_in ? 'final_price_cents' then
      raise exception 'final_price_cents is only for a quote whose price_required is true.'
        using errcode = '22023';
    end if;
    if v_row.status <> 'requested' then
      raise exception 'Only a reservation that is still waiting can be accepted.' using errcode = 'P0005';
    end if;
    if v_row.price_required then
      if jsonb_typeof(v_in -> 'final_price_cents') is distinct from 'number'
         or (v_in ->> 'final_price_cents')::numeric < 0
         or (v_in ->> 'final_price_cents')::numeric > 100000000000
         or (v_in ->> 'final_price_cents')::numeric <> trunc((v_in ->> 'final_price_cents')::numeric) then
        raise exception 'final_price_cents is a whole number of cents, 0 or more.' using errcode = '22023';
      end if;
      v_final := (v_in ->> 'final_price_cents')::bigint;
      update public.api_test_reservation
        set status = 'confirmed', stage = 'accepted', total_cents = v_final, price_required = false,
            payment_state = case when v_final > 0 then 'awaiting_payment' else 'not_required' end,
            version = version + 1, updated_at = now()
        where id = v_row.id
        returning * into v_row;
    else
      if v_row.payment_state = 'awaiting_payment' then
        raise exception 'The customer has not paid yet: a paid booking confirms itself. Pay it with POST /v1/test/reservations/{id}/pay to try that.'
          using errcode = 'P0005';
      end if;
      update public.api_test_reservation
        set status = 'confirmed', stage = case when kind = 'request' then 'accepted' else 'confirmed' end,
            version = version + 1, updated_at = now()
        where id = v_row.id
        returning * into v_row;
    end if;
  elsif p_action = 'decline' then
    if v_row.status <> 'requested' or v_row.paid_cents > 0 then
      raise exception 'Only a booking that is still waiting and unpaid can be declined. NexG support cancels a confirmed or paid booking.'
        using errcode = 'P0005';
    end if;
    update public.api_test_reservation
      set status = 'cancelled', stage = 'cancelled', version = version + 1, updated_at = now()
      where id = v_row.id
      returning * into v_row;
  else
    if v_row.status in ('completed', 'cancelled') then
      raise exception 'A cancelled or finished booking cannot be given a driver.' using errcode = 'P0005';
    end if;
    if exists (select 1 from jsonb_object_keys(v_in) k where k not in ('expected_version', 'driver'))
       or not (v_in ? 'driver') then
      raise exception 'Send expected_version and driver.' using errcode = '22023';
    end if;
    if jsonb_typeof(v_in -> 'driver') = 'null' then
      v_driver := null;
    else
      if jsonb_typeof(v_in -> 'driver') <> 'object'
         or exists (select 1 from jsonb_object_keys(v_in -> 'driver') k
                    where k not in ('first_name', 'vehicle', 'plate')) then
        raise exception 'A driver has only first_name, vehicle and plate. Never a phone number.'
          using errcode = '22023';
      end if;
      v_name := btrim(coalesce(v_in -> 'driver' ->> 'first_name', ''));
      v_vehicle := btrim(coalesce(v_in -> 'driver' ->> 'vehicle', ''));
      v_plate := nullif(btrim(coalesce(v_in -> 'driver' ->> 'plate', '')), '');
      if v_name = '' or char_length(v_name) > 60 or v_name ~ '\d' then
        raise exception 'The driver''s first name is required: at most 60 characters, no digits.'
          using errcode = '22023';
      end if;
      if v_vehicle = '' or char_length(v_vehicle) > 80 then
        raise exception 'Describe the vehicle in at most 80 characters.' using errcode = '22023';
      end if;
      if v_plate is not null and v_plate !~ '^[A-Za-z0-9][A-Za-z0-9 -]{0,18}[A-Za-z0-9]$' then
        raise exception 'A plate is 2 to 20 letters, digits, spaces or dashes.' using errcode = '22023';
      end if;
      v_driver := jsonb_build_object(
        'first_name', v_name,
        'vehicle', v_vehicle,
        'plate', upper(regexp_replace(v_plate, '\s+', ' ', 'g')),
        'assigned_at', now());
    end if;
    update public.api_test_reservation
      set driver = v_driver, version = version + 1, updated_at = now()
      where id = v_row.id
      returning * into v_row;
  end if;

  perform public.fn_api_webhook_enqueue(v_merchant, 'test',
    case when v_row.status <> v_before then 'reservation.status_changed' else 'reservation.updated' end,
    null,
    jsonb_build_object('reservation', public.fn_api_test_reservation_summary(v_row))
      || case when v_row.status <> v_before then jsonb_build_object('previous_status', v_before)
              else '{}'::jsonb end);

  return jsonb_build_object('ok', true, 'reservation', public.fn_api_test_reservation_object(v_row));
end;
$$;

/*
 * A test workflow booking's full state, for the API server to take a step:
 * the version, status, money and the workflow state. merchant_write, as the
 * step itself.
 */
create function public.rpc_reservation_workflow_read_api_test(p_api_key text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := public.fn_api_test_reservation_key(p_api_key, 'merchant_write');
  v_row public.api_test_reservation;
begin
  select t.* into v_row
  from public.api_test_reservation t
  where t.merchant_id = v_merchant and t.id = p_id;
  if not found then
    raise exception 'No test reservation with that id.' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'ok', true,
    'version', v_row.version,
    'status', v_row.status,
    'total_cents', v_row.total_cents,
    'paid_cents', v_row.paid_cents,
    'payment_state', v_row.payment_state,
    'workflow', v_row.workflow,
    'workflow_state', v_row.workflow_state,
    'reservation', public.fn_api_test_reservation_object(v_row));
end;
$$;

revoke all on function public.rpc_reservation_workflow_read_api_test(text, uuid)
  from public, anon, authenticated;
grant execute on function public.rpc_reservation_workflow_read_api_test(text, uuid) to service_role;

/*
 * Saves one workflow step the API server took with the shared workflow rules:
 * the new state and what the API shows of it, the status it means, and a new
 * total when the step set a price. Refused unless the version is the one read.
 * Sends reservation.status_changed or reservation.updated to the test
 * endpoints.
 */
create function public.rpc_reservation_workflow_api_test(
  p_api_key text,
  p_id uuid,
  p_expected_version integer,
  p_step text,
  p_state jsonb,
  p_view jsonb,
  p_status text,
  p_total_cents bigint default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := public.fn_api_test_reservation_key(p_api_key, 'merchant_write');
  v_row public.api_test_reservation;
  v_before text;
  v_total bigint;
begin
  if p_status not in ('requested', 'confirmed', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Unknown status %.', p_status using errcode = '22023';
  end if;
  if jsonb_typeof(p_state) is distinct from 'object'
     or jsonb_typeof(p_view) is distinct from 'object'
     or jsonb_typeof(p_view -> 'next_steps') is distinct from 'array'
     or jsonb_typeof(p_view -> 'state') is distinct from 'string' then
    raise exception 'A workflow step saves a state and a view.' using errcode = '22023';
  end if;
  if p_total_cents is not null and p_total_cents not between 0 and 100000000000 then
    raise exception 'A price is a whole number of cents, 0 or more.' using errcode = '22023';
  end if;

  select t.* into v_row
  from public.api_test_reservation t
  where t.merchant_id = v_merchant and t.id = p_id
  for update;
  if not found then
    raise exception 'No test reservation with that id.' using errcode = 'P0002';
  end if;
  if v_row.workflow_state is null then
    raise exception 'This booking has no workflow steps: use accept, start, complete or cancel.'
      using errcode = '22023';
  end if;
  if v_row.version <> p_expected_version then
    raise exception 'The reservation changed. Read it again and send its version as expected_version.'
      using errcode = 'P0005';
  end if;
  v_before := v_row.status;
  v_total := coalesce(p_total_cents, v_row.total_cents);

  update public.api_test_reservation
     set workflow_state = p_state,
         workflow = p_view,
         status = p_status,
         stage = lower(left(p_view ->> 'state', 40)),
         total_cents = v_total,
         payment_state = case
           when coalesce(v_total, 0) = 0 then 'not_required'
           when paid_cents >= v_total then 'paid'
           else 'awaiting_payment' end,
         version = version + 1,
         updated_at = now()
   where id = v_row.id
   returning * into v_row;

  perform public.fn_api_webhook_enqueue(v_merchant, 'test',
    case when v_row.status <> v_before then 'reservation.status_changed' else 'reservation.updated' end,
    null,
    jsonb_build_object('reservation', public.fn_api_test_reservation_summary(v_row))
      || case when v_row.status <> v_before then jsonb_build_object('previous_status', v_before)
              else '{}'::jsonb end);

  return jsonb_build_object('ok', true, 'step', p_step,
                            'reservation', public.fn_api_test_reservation_object(v_row));
end;
$$;

comment on function public.rpc_reservation_workflow_api_test(text, uuid, integer, text, jsonb, jsonb, text, bigint) is
  'POST /v1/reservations/{id}/steps with a test key: saves the step the API server took with @nexg/booking-config''s workflow rules, under the version read. Sandbox only.';

revoke all on function public.rpc_reservation_workflow_api_test(text, uuid, integer, text, jsonb, jsonb, text, bigint)
  from public, anon, authenticated;
grant execute on function public.rpc_reservation_workflow_api_test(text, uuid, integer, text, jsonb, jsonb, text, bigint)
  to service_role;

-- ═══════════════════════════════════════════════════════════════ 5. a test payment

/*
 * POST /v1/test/reservations/{id}/pay: the customer pays the total in the
 * sandbox. Paying again changes nothing. A booking without a workflow that is
 * still waiting confirms itself, as a paid customer booking does.
 */
create function public.rpc_reservation_pay_api_test(p_api_key text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := public.fn_api_test_reservation_key(p_api_key, 'merchant_write');
  v_row public.api_test_reservation;
  v_before text;
begin
  select t.* into v_row
  from public.api_test_reservation t
  where t.merchant_id = v_merchant and t.id = p_id
  for update;
  if not found then
    raise exception 'No test reservation with that id.' using errcode = 'P0002';
  end if;

  if v_row.payment_state = 'paid' then
    return jsonb_build_object('ok', true, 'changed', false,
                              'reservation', public.fn_api_test_reservation_object(v_row));
  end if;
  if v_row.status = 'cancelled' then
    raise exception 'A cancelled booking cannot be paid.' using errcode = 'P0005';
  end if;
  if coalesce(v_row.total_cents, 0) = 0 then
    raise exception 'Nothing to pay yet: a quote is paid once it is accepted with its price, and a workflow once a step sets one.'
      using errcode = 'P0005';
  end if;
  v_before := v_row.status;

  update public.api_test_reservation
     set paid_cents = total_cents,
         payment_state = 'paid',
         status = case when workflow is null and status = 'requested' then 'confirmed' else status end,
         stage = case when workflow is null and status = 'requested'
                      then case when kind = 'request' then 'accepted' else 'confirmed' end
                      else stage end,
         version = version + 1,
         updated_at = now()
   where id = v_row.id
   returning * into v_row;

  perform public.fn_api_webhook_enqueue(v_merchant, 'test',
    case when v_row.status <> v_before then 'reservation.status_changed' else 'reservation.updated' end,
    null,
    jsonb_build_object('reservation', public.fn_api_test_reservation_summary(v_row))
      || case when v_row.status <> v_before then jsonb_build_object('previous_status', v_before)
              else '{}'::jsonb end);

  return jsonb_build_object('ok', true, 'changed', true,
                            'reservation', public.fn_api_test_reservation_object(v_row));
end;
$$;

comment on function public.rpc_reservation_pay_api_test(text, uuid) is
  'POST /v1/test/reservations/{id}/pay: the customer pays a test reservation''s total in the sandbox. No money moves.';

revoke all on function public.rpc_reservation_pay_api_test(text, uuid) from public, anon, authenticated;
grant execute on function public.rpc_reservation_pay_api_test(text, uuid) to service_role;

-- ═══════════════════════════════════════════════════════════════ the audit rule

insert into public.wiring_audit_exempt (function_name, reason, recorded_in)
values
  ('rpc_order_customer_api_test',
   'Makes a sandbox customer order with a test API key. Test orders are never orders: no customer, money, rider or stock is touched, so they are not audited business events.',
   'api_test_order and the booking.created event in api_webhook_event'),
  ('rpc_order_step_api_test',
   'Starts, readies or declines a sandbox customer order with a test API key. Nothing real moves, so it is not an audited business event.',
   'api_test_order and the booking events in api_webhook_event'),
  ('rpc_reservation_workflow_api_test',
   'Saves a workflow step on a sandbox reservation with a test API key. Sandbox reservations are never bookings, so this is not an audited business event.',
   'api_test_reservation and the reservation events in api_webhook_event'),
  ('rpc_reservation_pay_api_test',
   'Marks a sandbox reservation paid with a test API key. No money moves, so this is not an audited business event.',
   'api_test_reservation and the reservation events in api_webhook_event');
