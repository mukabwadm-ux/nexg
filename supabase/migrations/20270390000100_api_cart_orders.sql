-- Cart orders through the NexG API (7 Dec 2026, the owner: "a solid API for all
-- our categories and subcategories").
--
-- 84 subcategories sell from a cart (food, groceries, pharmacy, drinks,
-- fashion, tech, flowers). A shop's own till or ERP could read its NexG orders
-- (GET /v1/orders) but not what was ordered or from which branch, and could
-- not take the steps the merchant portal takes. This adds both, under the
-- portal's own rules:
--
-- 1. The order object (fn_api_order_object), which GET /v1/orders, the order
--    events and the cancel answer all use, gains:
--      channel        nexg: a customer ordered on NexG; api: the merchant's own
--                     service booking (POST /v1/orders).
--      fulfilment     delivery or collection, as the order says.
--      branch         {branch_id, name}: the shop's branch that prepares it.
--      subtotal_cents what the lines come to, before NexG's fees.
--      items          the lines: line_id, item_id, name, variant, sku (the
--                     shop's own code on the variant, when it set one),
--                     quantity, unit, unit_price_cents, total_cents, note and
--                     message (a gift card's words).
--    A sandbox booking answers the same keys (channel api, no branch, no
--    lines). Added keys only: nothing a connected system reads changes.
-- 2. GET /v1/orders builds every order with that one function, so a page and
--    a single order are the same object (signatures unchanged).
-- 3. The portal's steps become internal functions that name who acted
--    (fn_order_merchant_step, fn_order_merchant_decline). The portal's
--    rpc_merchant_order_step and rpc_merchant_order_decline keep their
--    signatures, checks and answers, and call them as the signed-in member.
-- 4. rpc_order_step_api(key, order, step, reason, note), for
--    POST /v1/orders/{id}/start, /ready and /decline: a live key with
--    merchant_write, its own merchant's customer orders only (never its own
--    API bookings), the same steps and refusals as the portal, recorded as
--    the system acting for "API key <prefix>". A test key has no customer
--    orders yet and is refused.
--
-- Rollback: re-run the bodies of rpc_merchant_order_step (20270109000300),
-- rpc_merchant_order_decline (20270223000100), fn_api_order_object,
-- fn_api_test_order_object, rpc_order_read_api and rpc_order_read_api_test
-- (20270311000100), then:
--   drop function public.rpc_order_step_api(text, uuid, text, text, text);
--   drop function public.fn_order_merchant_step(uuid, text, public.actor_type, uuid, text, jsonb);
--   drop function public.fn_order_merchant_decline(uuid, text, text, public.actor_type, uuid, text, jsonb);
--   drop function public.fn_api_order_lines(uuid);
--   delete from public.order_step_rule where actor = 'system' and step in ('api_start', 'api_ready', 'api_decline');

-- ═══════════════════════════════════════════════════════════════ 1. the order object

create function public.fn_api_order_lines(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'line_id', oi.id,
        'item_id', oi.catalogue_item_id,
        'name', oi.name,
        'variant', oi.variant_label,
        'sku', v.sku,
        'quantity', oi.quantity,
        'unit', oi.unit_label,
        'unit_price_cents', oi.unit_price_cents,
        'total_cents', oi.line_total_cents,
        'note', oi.note,
        'message', oi.message
      ) order by oi.created_at, oi.id
    ),
    '[]'::jsonb
  )
  from public.order_item oi
  left join public.catalogue_variant v on v.id = oi.variant_id
  where oi.order_id = p_order_id
    and oi.removed_at is null
$$;

comment on function public.fn_api_order_lines(uuid) is
  'An order''s lines as the NexG API shows them to the shop: what, which variant and its sku, how many, at what price, and the customer''s note and gift message. Removed lines are left out.';

revoke all on function public.fn_api_order_lines(uuid) from public, anon, authenticated;
grant execute on function public.fn_api_order_lines(uuid) to service_role;

-- As in 20270311000100, with channel, fulfilment, branch, subtotal_cents and items added.
create or replace function public.fn_api_order_object(p_order_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'order_id', o.id,
    'reference', o.reference,
    'channel', case when o.channel = 'api' then 'api' else 'nexg' end,
    'service', coalesce(o.delivery_context ->> 'service', ''),
    'quantity', coalesce(
      case when o.channel = 'api' then (o.delivery_context ->> 'quantity')::integer end,
      i.quantity, 1),
    'status', public.fn_api_booking_status(o.stage::text),
    'stage', o.stage,
    'fulfilment', o.fulfilment::text,
    'payment_method', o.payment_method,
    'payment_status', o.payment_status,
    'currency', o.currency,
    'subtotal_cents', o.subtotal_cents,
    'total_cents', o.total_cents,
    'scheduled_for', o.scheduled_for,
    'pickup_label', o.delivery_context ->> 'pickup_label',
    'dropoff_label', o.dropoff_label,
    'created_at', o.created_at,
    'branch', (
      select jsonb_build_object('branch_id', b.id, 'name', b.name)
      from public.merchant_branch b
      where b.id = o.branch_id
    ),
    'items', public.fn_api_order_lines(o.id),
    'rider', public.fn_api_booking_rider(o.id)
  )
  from public.order o
  left join lateral (
    select sum(oi.quantity) as quantity
    from public.order_item oi
    where oi.order_id = o.id and oi.removed_at is null
  ) i on true
  where o.id = p_order_id
$$;

-- A sandbox booking in the same shape: a service the merchant booked, so no branch and no lines.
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
    'channel', 'api',
    'service', t.service,
    'quantity', t.quantity,
    'status', public.fn_api_booking_status(t.stage),
    'stage', t.stage,
    'fulfilment', 'delivery',
    'payment_method', t.payment_method,
    'payment_status', t.payment_status,
    'currency', t.currency,
    'subtotal_cents', t.total_cents,
    'total_cents', t.total_cents,
    'scheduled_for', t.scheduled_for,
    'pickup_label', t.pickup_label,
    'dropoff_label', t.dropoff_label,
    'created_at', t.created_at,
    'branch', null,
    'items', '[]'::jsonb,
    'rider', public.fn_api_test_booking_rider(t.id)
  )
  from public.api_test_order t
  where t.id = p_id
$$;

-- ═══════════════════════════════════════════════════════════════ 2. GET /v1/orders

-- As in 20270311000100, except that every order is built by the one shape function.
create or replace function public.rpc_order_read_api(
  p_api_key text,
  p_order_id uuid default null,
  p_limit integer default 25,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_has_cursor boolean := p_cursor_created_at is not null and p_cursor_id is not null;
  v_items jsonb;
  v_found integer;
  v_last jsonb;
begin
  -- The credential: the key decides the merchant, and only merchant_read reads.
  select k.* into v_key
  from public.api_key k
  where k.key_hash = encode(sha256(convert_to(p_api_key, 'UTF8')), 'hex')
    and k.state = 'active'
    and (k.expires_at is null or k.expires_at > now());

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if v_key.environment <> 'live' then
    raise exception 'A test key reads test bookings, never real orders.' using errcode = '42501';
  end if;

  if not ('merchant_read'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot read a merchant''s orders.' using errcode = '42501';
  end if;

  if v_key.merchant_id is null
     or not exists (select 1 from public.merchant m where m.id = v_key.merchant_id) then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  /*
   * One order, or a page of them, through the same shape builder, so a
   * single order and a list item are the same object. A page fetches one
   * row more than it returns; that row only says there is a next page.
   */
  with page as (
    select
      o.id,
      o.reference,
      o.stage,
      o.payment_method,
      o.payment_status,
      o.currency,
      o.total_cents,
      o.scheduled_for,
      o.dropoff_label,
      o.created_at,
      o.delivery_context,
      -- An API booking answers the quantity it was booked with; its line
      -- may say 1 for a flat service. Other orders count their lines.
      coalesce(
        case when o.channel = 'api' then (o.delivery_context ->> 'quantity')::integer end,
        i.quantity, 1
      ) as quantity,
      row_number() over (order by o.created_at desc, o.id desc) as n
    from public.order o
    left join lateral (
      select sum(oi.quantity) as quantity
      from public.order_item oi
      where oi.order_id = o.id and oi.removed_at is null
    ) i on true
    where o.merchant_id = v_key.merchant_id
      and (
        (p_order_id is not null and o.id = p_order_id)
        or (
          p_order_id is null
          and (not v_has_cursor or (o.created_at, o.id) < (p_cursor_created_at, p_cursor_id))
        )
      )
    order by o.created_at desc, o.id desc
    limit case when p_order_id is not null then 1 else v_limit + 1 end
  )
  select
    coalesce(
      jsonb_agg(
        public.fn_api_order_object(p.id) order by p.n
      ) filter (where p.n <= v_limit),
      '[]'::jsonb
    ),
    count(*)
  into v_items, v_found
  from page p;

  if p_order_id is not null then
    if v_found = 0 then
      raise exception 'That order does not exist.' using errcode = '22023';
    end if;
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  if v_found <= v_limit then
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  -- The next page starts after the last order kept on this one.
  v_last := v_items -> (v_limit - 1);
  return jsonb_build_object(
    'ok', true,
    'items', v_items,
    'next_cursor', jsonb_build_object(
      'created_at', v_last -> 'created_at',
      'id', v_last -> 'order_id'
    )
  );
end;
$$;

create or replace function public.rpc_order_read_api_test(
  p_api_key text,
  p_order_id uuid default null,
  p_limit integer default 25,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_has_cursor boolean := p_cursor_created_at is not null and p_cursor_id is not null;
  v_items jsonb;
  v_found integer;
  v_last jsonb;
begin
  select k.* into v_key
  from public.api_key k
  where k.key_hash = encode(sha256(convert_to(p_api_key, 'UTF8')), 'hex')
    and k.state = 'active'
    and (k.expires_at is null or k.expires_at > now());

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if v_key.environment <> 'test' then
    raise exception 'A live key reads real orders, not test bookings.' using errcode = '42501';
  end if;

  if not ('merchant_read'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot read a merchant''s orders.' using errcode = '42501';
  end if;

  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  with page as (
    select
      t.*,
      row_number() over (order by t.created_at desc, t.id desc) as n
    from public.api_test_order t
    where t.merchant_id = v_key.merchant_id
      and (
        (p_order_id is not null and t.id = p_order_id)
        or (
          p_order_id is null
          and (not v_has_cursor or (t.created_at, t.id) < (p_cursor_created_at, p_cursor_id))
        )
      )
    order by t.created_at desc, t.id desc
    limit case when p_order_id is not null then 1 else v_limit + 1 end
  )
  select
    coalesce(
      jsonb_agg(
        public.fn_api_test_order_object(p.id) order by p.n
      ) filter (where p.n <= v_limit),
      '[]'::jsonb
    ),
    count(*)
  into v_items, v_found
  from page p;

  if p_order_id is not null then
    if v_found = 0 then
      raise exception 'That order does not exist.' using errcode = '22023';
    end if;
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  if v_found <= v_limit then
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  v_last := v_items -> (v_limit - 1);
  return jsonb_build_object(
    'ok', true,
    'items', v_items,
    'next_cursor', jsonb_build_object(
      'created_at', v_last -> 'created_at',
      'id', v_last -> 'order_id'
    )
  );
end;
$$;

-- ═══════════════════════════════════════════════════════════════ 3. the portal's steps, by who acted

/*
 * The shop's start and ready steps (rpc_merchant_order_step, 20270109000300),
 * for whoever the caller checked: the signed-in member, or a merchant's own
 * system through the API. Internal: callers decide who may act.
 */
create function public.fn_order_merchant_step(
  p_order_id uuid,
  p_step text,
  p_actor_type public.actor_type,
  p_actor_id uuid,
  p_actor_label text default null,
  p_audit jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.order;
  v_dispatch jsonb;
begin
  select * into o from public.order where id = p_order_id for update;
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  if p_step not in ('start', 'ready') then
    raise exception 'Unknown step: %.', p_step using errcode = '22023';
  end if;

  /* Already there: answer as if it had just happened, so a double tap is harmless. */
  if (p_step = 'start' and o.stage = 'preparing') or (p_step = 'ready' and o.stage = 'ready') then
    return jsonb_build_object('ok', true, 'order_id', o.id, 'stage', o.stage, 'already', true);
  end if;

  if o.payment_method in ('mpesa_stk', 'card', 'bank_transfer')
     and o.payment_status not in ('paid', 'collected') then
    raise exception 'Wait for the customer''s payment before starting this order.'
      using errcode = '22023', hint = 'awaiting_payment';
  end if;

  if p_step = 'start' then
    if o.stage not in ('placed', 'confirmed') then
      raise exception 'This order is % and cannot be started.', o.stage
        using errcode = '22023', hint = 'wrong_stage';
    end if;

    if o.confirmed_at is null then
      insert into public.order_event (order_id, kind, title, actor_type, actor_id, actor_label)
      values (o.id, 'confirmed', 'Confirmed by the shop', p_actor_type, p_actor_id, p_actor_label);
    end if;
    update public.order
       set stage = 'preparing', confirmed_at = coalesce(confirmed_at, now())
     where id = o.id;
    insert into public.order_event (order_id, kind, title, actor_type, actor_id, actor_label)
    values (o.id, 'preparing', 'Being prepared', p_actor_type, p_actor_id, p_actor_label);

    perform audit.log(p_actor_type => p_actor_type, p_actor_id => p_actor_id,
      p_actor_label => p_actor_label,
      p_module => 'orders', p_action => 'order.merchant_started',
      p_target_type => 'order', p_target_id => o.id, p_target_label => o.reference,
      p_city_id => o.city_id, p_after => p_audit);

    return jsonb_build_object('ok', true, 'order_id', o.id, 'stage', 'preparing');
  end if;

  -- 'ready'
  if o.stage <> 'preparing' then
    raise exception 'Start this order before marking it ready.'
      using errcode = '22023', hint = 'wrong_stage';
  end if;

  update public.order set stage = 'ready', ready_at = now() where id = o.id;
  insert into public.order_event (order_id, kind, title, actor_type, actor_id, actor_label)
  values (o.id, 'ready', 'Ready for the rider', p_actor_type, p_actor_id, p_actor_label);

  /* The rider search starts by itself. If it cannot (no pickup pin, say), the
     order is still ready and live operations see it waiting for a rider. */
  begin
    v_dispatch := dispatch.fn_job_start(o.id);
  exception when others then
    v_dispatch := jsonb_build_object('ok', false, 'message', sqlerrm);
    insert into public.order_event (order_id, kind, title, detail, actor_type)
    values (o.id, 'dispatch_not_started', 'Rider search did not start', sqlerrm, 'system');
  end;

  perform audit.log(p_actor_type => p_actor_type, p_actor_id => p_actor_id,
    p_actor_label => p_actor_label,
    p_module => 'orders', p_action => 'order.merchant_ready',
    p_target_type => 'order', p_target_id => o.id, p_target_label => o.reference,
    p_city_id => o.city_id,
    p_after => coalesce(p_audit, '{}'::jsonb) || jsonb_build_object('dispatch', v_dispatch));

  return jsonb_build_object('ok', true, 'order_id', o.id, 'stage', 'ready',
                            'rider_search', coalesce((v_dispatch ->> 'ok')::boolean, false));
end;
$$;

comment on function public.fn_order_merchant_step(uuid, text, public.actor_type, uuid, text, jsonb) is
  'Internal: the shop''s start (placed/confirmed -> preparing, paid orders only) or ready (preparing -> ready, starts the rider search), by the actor the caller checked. rpc_merchant_order_step and rpc_order_step_api call it.';

revoke all on function public.fn_order_merchant_step(uuid, text, public.actor_type, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.fn_order_merchant_step(uuid, text, public.actor_type, uuid, text, jsonb)
  to service_role;

/*
 * The shop declines an order it cannot take (rpc_merchant_order_decline,
 * 20270223000100), for whoever the caller checked. Internal.
 */
create function public.fn_order_merchant_decline(
  p_order_id uuid,
  p_reason text,
  p_note text,
  p_actor_type public.actor_type,
  p_actor_id uuid,
  p_actor_label text default null,
  p_audit jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.order;
  v_label text;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_paid boolean;
  v_owed bigint := 0;
  v_refund uuid;
  v_customer uuid;
  v_shop text;
begin
  select * into o from public.order where id = p_order_id for update;
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  /* A double tap answers as if it had just happened. */
  if o.stage = 'cancelled' and o.cancel_reason_code = 'merchant_declined' then
    return jsonb_build_object('ok', true, 'order_id', o.id, 'stage', o.stage, 'already', true);
  end if;
  if o.stage not in ('placed', 'confirmed') then
    raise exception 'This order is % and can no longer be declined. Ask NexG support to cancel it.', o.stage
      using errcode = '22023', hint = 'wrong_stage';
  end if;

  v_label := case p_reason
    when 'out_of_stock'   then 'Something in the order has run out'
    when 'closing'        then 'The shop is closing'
    when 'too_busy'       then 'The shop is too busy right now'
    when 'cannot_deliver' then 'The shop cannot serve this address'
    when 'other'          then 'Other'
  end;
  if v_label is null then
    raise exception 'Choose why: out of stock, closing, too busy, cannot deliver there, or other.'
      using errcode = '22023', hint = 'bad_reason';
  end if;
  if p_reason = 'other' and v_note is null then
    raise exception 'Say why, so the customer knows.' using errcode = '22023', hint = 'note_needed';
  end if;
  v_note := left(v_note, 300);

  if exists (select 1 from public.payment_prompt pr
               join public.payment p on p.id = pr.payment_id
              where p.order_id = o.id and pr.resolved_at is null
                and pr.sent_at > now() - interval '2 minutes') then
    raise exception 'The customer has an M-Pesa prompt open. Wait a minute, then decline.'
      using errcode = '22023', hint = 'prompt_open';
  end if;

  v_paid := o.payment_status in ('paid', 'collected', 'partially_refunded')
         or exists (select 1 from public.payment p where p.order_id = o.id and p.state = 'paid');

  update public.payment
     set state = 'abandoned', updated_at = now(),
         failure_reason = coalesce(failure_reason, 'declined by the shop')
   where order_id = o.id and state in ('pending', 'authorised', 'failed');

  update public.order
     -- cancelled_by names a staff member; the reason code says it was the shop.
     set stage = 'cancelled', cancelled_at = now(), cancel_reason_code = 'merchant_declined',
         cancel_note = left(v_label || coalesce(': ' || v_note, '') || '.', 500)
   where id = o.id;

  update dispatch.job
     set state = 'cancelled', ended_at = now(), end_reason = 'merchant_declined'
   where order_id = o.id and state not in ('completed', 'cancelled');
  update dispatch.offer set outcome = 'withdrawn', responded_at = now()
   where outcome = 'pending'
     and job_id in (select id from dispatch.job where order_id = o.id);

  insert into public.order_event (order_id, kind, title, detail, actor_type, actor_id, actor_label, payload)
  values (o.id, 'merchant_declined', 'Declined by the shop',
          v_label || coalesce(': ' || v_note, '') || '.',
          p_actor_type, p_actor_id, p_actor_label, jsonb_build_object('reason', p_reason));

  /* Paid: everything not already refunded goes back, approved at once. */
  if v_paid then
    select greatest(o.total_cents - coalesce(sum(r.amount_cents), 0), 0) into v_owed
      from public.refund r
     where r.order_id = o.id and r.status in ('requested', 'awaiting_approval', 'approved', 'issued');
    if v_owed > 0 then
      insert into public.refund (order_id, amount_cents, method, reason_code, reason_text, requested_by, status)
      values (o.id, v_owed,
              case when o.payment_method in ('mpesa_stk', 'card') then 'original' else 'mpesa_b2c' end,
              'merchant_declined', 'Declined by the shop: ' || v_label || coalesce(': ' || v_note, '') || '.',
              null, 'approved')
      returning id into v_refund;
      insert into public.order_event (order_id, kind, title, detail, actor_type, actor_id, actor_label, payload)
      values (o.id, 'refund_approved', 'Refund approved',
              'KES ' || (v_owed / 100) || ' · the shop declined the order',
              p_actor_type, p_actor_id, p_actor_label,
              jsonb_build_object('refund_id', v_refund, 'amount_cents', v_owed, 'automatic', true));
    end if;
  end if;

  /* The customer hears who declined and why. Same tag as the generic
     "cancelled" notice the stage change just sent, so this one replaces it. */
  select g.user_id into v_customer from public.guest g where g.id = o.guest_id;
  select m.trading_name into v_shop from public.merchant m where m.id = o.merchant_id;
  if v_customer is not null then
    perform public.fn_notify_user(
      v_customer, 'order.cancelled',
      coalesce(v_shop, 'The shop') || ' could not take your order',
      v_label || coalesce(': ' || v_note, '') || '. '
        || case when v_owed > 0
                then 'Your full refund of KES ' || (v_owed / 100) || ' is on its way.'
                else 'Nothing has been charged.' end,
      '/o/' || o.reference, 'warning'::public.notification_tone, 'order', o.id,
      'order:' || o.id::text);
  end if;

  perform audit.log(
    p_actor_type => p_actor_type, p_actor_id => p_actor_id, p_actor_label => p_actor_label,
    p_module => 'orders', p_action => 'order.merchant_declined',
    p_target_type => 'order', p_target_id => o.id, p_target_label => o.reference,
    p_city_id => o.city_id, p_reason => p_reason || coalesce(' · ' || v_note, ''),
    p_after => coalesce(p_audit, '{}'::jsonb)
               || jsonb_build_object('refund_cents', v_owed, 'refund_id', v_refund));

  return jsonb_build_object('ok', true, 'order_id', o.id, 'stage', 'cancelled',
                            'refund_cents', v_owed, 'refund_id', v_refund);
end;
$$;

comment on function public.fn_order_merchant_decline(uuid, text, text, public.actor_type, uuid, text, jsonb) is
  'Internal: the shop declines an order before starting it, with a reason; a paid order is refunded in full at once. By the actor the caller checked: rpc_merchant_order_decline and rpc_order_step_api call it.';

revoke all on function public.fn_order_merchant_decline(uuid, text, text, public.actor_type, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.fn_order_merchant_decline(uuid, text, text, public.actor_type, uuid, text, jsonb)
  to service_role;

-- The portal's functions: same signatures, checks and answers; the work is the internal function's.
create or replace function public.rpc_merchant_order_step(p_order_id uuid, p_step text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_merchant uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to your shop first.' using errcode = '42501';
  end if;

  select o.merchant_id into v_merchant from public.order o where o.id = p_order_id;
  if not found or not authz.is_merchant_member(v_merchant) then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  return public.fn_order_merchant_step(p_order_id, p_step, 'merchant_user', v_uid);
end;
$$;

create or replace function public.rpc_merchant_order_decline(
  p_order_id uuid,
  p_reason text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_merchant uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to your shop first.' using errcode = '42501';
  end if;

  select o.merchant_id into v_merchant from public.order o where o.id = p_order_id;
  if not found or not authz.is_merchant_member(v_merchant) then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;

  return public.fn_order_merchant_decline(p_order_id, p_reason, p_note, 'merchant_user', v_uid);
end;
$$;

-- ═══════════════════════════════════════════════════════════════ 4. the steps through the API

create function public.rpc_order_step_api(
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
set statement_timeout = '5s'
set lock_timeout = '2s'
as $$
declare
  v_key public.api_key;
  o public.order;
  v_from text;
  v_label text;
  v_audit jsonb;
  v_result jsonb;
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;
  if not ('merchant_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot change orders: it needs merchant_write.' using errcode = '42501';
  end if;
  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;
  if v_key.environment <> 'live' then
    raise exception 'Test keys have no customer orders yet. Start, ready and decline work with a live key.'
      using errcode = '42501';
  end if;
  if p_step not in ('start', 'ready', 'decline') then
    raise exception 'The step is start, ready or decline.' using errcode = '22023';
  end if;

  /* Only this merchant's customer orders: its own API bookings are NexG's to carry. */
  select * into o from public.order
   where id = p_order_id and merchant_id = v_key.merchant_id and channel <> 'api';
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  v_from := public.fn_api_booking_status(o.stage::text);

  v_label := 'API key ' || v_key.key_prefix;
  v_audit := jsonb_build_object('channel', 'api', 'api_key_id', v_key.id,
                                'key_prefix', v_key.key_prefix);

  if p_step = 'decline' then
    v_result := public.fn_order_merchant_decline(
      o.id, p_reason, p_note, 'system', null, v_label, v_audit);
  else
    v_result := public.fn_order_merchant_step(o.id, p_step, 'system', null, v_label, v_audit);
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', coalesce((v_result ->> 'already')::boolean, false) = false,
    'order', public.fn_api_order_object(o.id),
    'previous_status', v_from,
    'refund_cents', coalesce((v_result ->> 'refund_cents')::bigint, 0),
    'rider_search', (v_result ->> 'rider_search')::boolean);
end;
$$;

comment on function public.rpc_order_step_api(text, uuid, text, text, text) is
  'POST /v1/orders/{id}/start, /ready and /decline: a live key with merchant_write takes the merchant portal''s steps on its own merchant''s customer orders, under the same rules (fn_order_merchant_step, fn_order_merchant_decline), recorded as the system acting for the key. A repeated step answers changed false.';

revoke all on function public.rpc_order_step_api(text, uuid, text, text, text)
  from public, anon, authenticated;
grant execute on function public.rpc_order_step_api(text, uuid, text, text, text) to service_role;

/* The stage guard (20270221000100) already allows these moves; the rules
   record who takes this path, as the API's cancel did (20270302000100). */
insert into public.order_step_rule (actor, step, from_stages, to_stage, fulfilment, call, args, needs) values
  ('system', 'api_start', '{placed,confirmed}', 'preparing', null,
   'rpc_order_step_api', '{"p_step": "start"}',
   'The shop''s own system, through the API (POST /v1/orders/{id}/start). Paid orders only.'),
  ('system', 'api_ready', '{preparing}', 'ready', null,
   'rpc_order_step_api', '{"p_step": "ready"}',
   'The shop''s own system, through the API (POST /v1/orders/{id}/ready). Starts the rider search.'),
  ('system', 'api_decline', '{placed,confirmed}', 'cancelled', null,
   'rpc_order_step_api', '{"p_step": "decline", "p_reason": null, "p_note": null}',
   'The shop''s own system, through the API (POST /v1/orders/{id}/decline). A paid order is refunded in full.')
on conflict (actor, step) do nothing;
