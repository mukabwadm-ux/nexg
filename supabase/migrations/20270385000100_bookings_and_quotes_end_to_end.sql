-- Bookings and quotes, end to end (owner, 2 Dec 2026: "Check all the
-- categories ... ensure that each one of them has an end to end workflow";
-- bookings are paid in full when booked; airport transfers are a quote per
-- trip).
--
-- The rule (checkout model, 11 Nov 2026): a priced item shows Add to cart, a
-- bookable resource shows Book, an unpriced item shows Request a quote. It is
-- decided by what the merchant listed.
--
--  1. A catalogue item the merchant lists as something booked (appointment,
--     service, table, rental, ticket, seats or trip) with a price becomes a
--     bookable_resource, kept in step with the item (catalogue_item_id). A
--     restaurant's table is booked even when free (owner, 2 Dec 2026); its
--     food stays in the cart.
--     Items without a price, transfers, requests and passes stay quotes.
--  2. The offerings editor's booked types (tour, rental, ticket, group
--     session, appointment, space, field service) set the item's kind, so
--     step 1 picks them up; a dated session or departure opens its slot.
--     Pickup-and-return (laundry) stays in the cart.
--  3. A built-in booking with a price is paid in full through Paystack
--     (payment.resource_booking_id, intent 'booking'). A paid booking is
--     confirmed by fn_booking_mark_paid. A paid booking that is then
--     cancelled is raised for Finance to refund (booking.refund_due).
--  4. Quote requests (quote_request): the customer asks, the merchant replies
--     with a price or declines, the customer pays it in full through Paystack
--     (payment.quote_request_id), the merchant marks it done.
--  5. Bells: the merchant's team hears of a new booking or request and of a
--     paid quote; the customer hears of a reply.
--
-- Not here: posting booking and quote money to the ledger (as engine
-- bookings, 20270222000100); automatic refunds (Finance refunds by hand from
-- the high audit lines); laundry paid after weighing.
--
-- Rollback: drop the triggers catalogue_item_resource_sync,
-- catalogue_item_resource_retire, offering_setup_resource,
-- booking_payment_closed, booking_paid_cancelled, booking_merchant_bell,
-- payment_resource_booking_settled, payment_quote_settled,
-- quote_request_merchant_bell; drop the functions created here; drop table
-- quote_request; drop the payment columns resource_booking_id and
-- quote_request_id (and payment_booking_target); drop
-- bookable_resource.catalogue_item_id. Resources made by the backfill can be
-- switched off with: update bookable_resource set active = false where
-- catalogue_item_id is not null.

-- ═══════════════════════════════════════════════ 0. audit actions

insert into audit.action_registry (action, module, default_severity, money, description) values
  ('booking.resource_synced', 'merchants', 'info', false,
   'A catalogue item was made bookable, or its booking was switched off'),
  ('payment.resource_booking_begun', 'merchants', 'info', true,
   'A customer began paying for a booking'),
  ('booking.paid_settle_failed', 'merchants', 'high', true,
   'A booking payment was paid but the booking could not be confirmed; refund it'),
  ('booking.refund_due', 'merchants', 'high', true,
   'A paid booking was cancelled; Finance must refund the customer'),
  ('quote.requested', 'merchants', 'info', false, 'A customer asked a business for a quote'),
  ('quote.replied', 'merchants', 'info', true, 'A business replied to a quote request with a price'),
  ('quote.declined', 'merchants', 'info', false, 'A business declined a quote request'),
  ('quote.cancelled', 'merchants', 'info', false, 'A customer cancelled a quote request'),
  ('quote.completed', 'merchants', 'info', false, 'A business marked a paid quote as done'),
  ('payment.quote_begun', 'merchants', 'info', true, 'A customer began paying for a quote'),
  ('quote.paid', 'merchants', 'info', true, 'A quote was paid'),
  ('quote.refund_due', 'merchants', 'high', true,
   'A paid quote was declined, or paid after it closed; Finance must refund the customer')
on conflict (action) do nothing;

-- ═══════════════════════════════════════════════ 1. items that are booked

alter table public.bookable_resource
  add column if not exists catalogue_item_id uuid
    references public.catalogue_item (id) on delete set null;

create unique index if not exists bookable_resource_one_per_item
  on public.bookable_resource (catalogue_item_id) where catalogue_item_id is not null;

comment on column public.bookable_resource.catalogue_item_id is
  'The catalogue item this resource books (fn_catalogue_item_resource_sync keeps name, price and switch in step). Null for a resource made by hand on the Bookings page.';

/*
 * Make, update or switch off the resource for one catalogue item. A booked
 * kind with a price is bookable; anything else is not (its resource, if any,
 * is switched off, never deleted: bookings point at it). Capacity and length
 * come from the item when it has them, otherwise what the merchant set on the
 * Bookings page stays.
 */
create or replace function public.fn_catalogue_item_resource_sync(p_item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  i public.catalogue_item;
  r public.bookable_resource;
  v_kind text;
  v_model text;
  v_unit text;
  v_dur integer;
  v_cap integer;
  v_bookable boolean;
begin
  select * into i from public.catalogue_item where id = p_item_id;
  if not found then return null; end if;
  select * into r from public.bookable_resource where catalogue_item_id = i.id;

  v_kind := i.kind::text;
  v_bookable := v_kind in ('appointment', 'service', 'table', 'rental', 'ticket', 'seats', 'trip')
                -- A table is booked even when it is free (owner, 2 Dec 2026: "If the
                -- restaurant has an option for table reservation, use the option to book").
                and (coalesce(i.price_kes, 0) > 0 or v_kind = 'table')
                -- Laundry is a cart order with a pickup time (owner, 11 Nov 2026).
                and not exists (select 1 from public.merchant m where m.id = i.merchant_id
                                  and coalesce(m.category_key, m.category::text) in ('laundry', 'laundry_cleaning'));

  if not v_bookable then
    if r.id is not null and r.active then
      update public.bookable_resource set active = false, updated_at = now() where id = r.id;
      perform audit.log('system'::public.actor_type, 'merchants', 'booking.resource_synced',
        p_target_type => 'bookable_resource', p_target_id => r.id,
        p_after => jsonb_build_object('item', i.id, 'active', false, 'kind', v_kind));
    end if;
    return r.id;
  end if;

  v_model := case when v_kind in ('ticket', 'seats', 'trip') then 'capacity' else 'exclusive' end;
  v_unit := case
    when v_model = 'capacity' then 'seat'
    when v_kind = 'rental' and i.price_per = 'hour' then 'hour'
    when v_kind = 'rental' then 'day'
    else 'booking' end;
  v_dur := case
    when v_kind = 'rental' then null
    when i.duration_minutes between 1 and 43200 then i.duration_minutes
    else coalesce(r.duration_minutes,
                  case v_kind when 'table' then 120 when 'appointment' then 60 when 'service' then 60
                              else 120 end) end;
  v_cap := case when v_model = 'capacity'
                then coalesce(nullif(i.party_max, 0), nullif(r.capacity, 1), 20)
                else 1 end;

  if r.id is null then
    insert into public.bookable_resource (
      merchant_id, model, kind, name, description, price_cents, price_unit, quote_required,
      capacity, duration_minutes, min_notice_minutes, instant_confirm, active, catalogue_item_id)
    values (
      i.merchant_id, v_model, v_kind, left(btrim(i.name), 200), left(i.description, 2000),
      coalesce(nullif(i.price_kes, 0), 0)::bigint * 100, v_unit, false, v_cap, v_dur, 60, true,
      coalesce(i.available, true) and not coalesce(i.sold_out, false), i.id)
    returning * into r;
    perform audit.log('system'::public.actor_type, 'merchants', 'booking.resource_synced',
      p_target_type => 'bookable_resource', p_target_id => r.id,
      p_after => jsonb_build_object('item', i.id, 'active', r.active, 'model', v_model,
                                    'price_cents', r.price_cents, 'created', true));
  else
    update public.bookable_resource
       set model = case when exists (select 1 from public.booking b where b.resource_id = r.id)
                        then model else v_model end,
           kind = v_kind,
           name = left(btrim(i.name), 200),
           description = left(i.description, 2000),
           price_cents = coalesce(nullif(i.price_kes, 0), 0)::bigint * 100,
           price_unit = v_unit,
           quote_required = false,
           capacity = v_cap,
           duration_minutes = v_dur,
           active = coalesce(i.available, true) and not coalesce(i.sold_out, false),
           updated_at = now()
     where id = r.id
    returning * into r;
  end if;
  return r.id;
end;
$$;

revoke execute on function public.fn_catalogue_item_resource_sync(uuid) from public, anon, authenticated;
grant execute on function public.fn_catalogue_item_resource_sync(uuid) to service_role;

create or replace function public.tg_catalogue_item_resource_sync()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.fn_catalogue_item_resource_sync(new.id);
  return null;
end;
$$;

drop trigger if exists catalogue_item_resource_sync on public.catalogue_item;
create trigger catalogue_item_resource_sync
  after insert or update of kind, price_kes, name, description, available, sold_out,
    duration_minutes, party_max, price_per
  on public.catalogue_item
  for each row execute function public.tg_catalogue_item_resource_sync();

-- An item being deleted switches its resource off first (the link then goes null).
create or replace function public.tg_catalogue_item_resource_retire()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.bookable_resource set active = false, updated_at = now()
   where catalogue_item_id = old.id and active;
  return old;
end;
$$;

drop trigger if exists catalogue_item_resource_retire on public.catalogue_item;
create trigger catalogue_item_resource_retire
  before delete on public.catalogue_item
  for each row execute function public.tg_catalogue_item_resource_retire();

-- ═══════════════════════════════════════════════ 2. the offerings editor's booked types

/*
 * Runs after offering_setup_project (triggers fire in name order). A booked
 * type with a price gets its catalogue kind, so the item becomes bookable
 * (step 1) and the "looks like something customers book" line is resolved.
 * Transfers and requests are quotes (owner, 2 Dec 2026), pickup-and-return
 * stays in the cart, and an item already linked to a booking-engine offering
 * is left as it is. A dated session or departure opens its slot.
 */
create or replace function public.tg_offering_setup_resource()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d jsonb := new.data;
  i public.catalogue_item;
  v_kind text;
  v_res uuid;
  v_start timestamptz;
  v_cap integer;
  v_dur integer;
begin
  select * into i from public.catalogue_item where id = new.item_id;
  if not found then return null; end if;

  v_kind := case coalesce(d ->> 'schemaId', '')
    when 'EVENT_TICKET_V1' then 'ticket'
    when 'GROUP_SESSION_V1' then 'ticket'
    when 'TOUR_PACKAGE_V1' then 'trip'
    when 'SERVICE_APPOINTMENT_V1' then 'appointment'
    when 'REMOTE_SESSION_V1' then 'appointment'
    when 'FIELD_SERVICE_V1' then 'service'
    when 'SPACE_RESERVATION_V1' then 'table'
    when 'RENTAL_ASSET_V1' then 'rental'
    else null end;
  if v_kind is null or i.booking_offering_id is not null
     or (v_kind <> 'table' and (coalesce(d ->> 'priceMode', '') not in ('fixed', 'unit')
                               or coalesce(i.price_kes, 0) <= 0)) then
    return null;
  end if;

  if i.kind::text <> v_kind then
    update public.catalogue_item set kind = v_kind::public.catalogue_item_kind where id = i.id;
  else
    perform public.fn_catalogue_item_resource_sync(i.id);
  end if;
  update public.catalogue_setup_review set resolved_at = now()
   where item_id = i.id and kind = 'booking_kind' and resolved_at is null;

  -- A dated session or departure: open it, once.
  if v_kind in ('ticket', 'trip')
     and coalesce(d #>> '{fields,session_start}', '') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$' then
    v_start := (d #>> '{fields,session_start}')::timestamp at time zone 'Africa/Nairobi';
    select id, duration_minutes into v_res, v_dur from public.bookable_resource
     where catalogue_item_id = i.id;
    v_cap := case
      when coalesce(d #>> '{fields,participant_limit}', d #>> '{fields,group_size_max}', '') ~ '^[0-9]{1,5}$'
      then nullif(coalesce(d #>> '{fields,participant_limit}', d #>> '{fields,group_size_max}')::integer, 0) end;
    if v_res is not null and v_start > now() then
      if v_cap is not null then
        update public.bookable_resource set capacity = least(v_cap, 10000), updated_at = now()
         where id = v_res;
      end if;
      insert into public.booking_slot (resource_id, starts_at, ends_at, capacity)
      values (v_res, v_start, v_start + make_interval(mins => coalesce(v_dur, 120)),
              least(v_cap, 10000))
      on conflict (resource_id, starts_at) do nothing;
    end if;
  end if;
  return null;
end;
$$;

drop trigger if exists offering_setup_resource on public.merchant_setup_offering_detail;
create trigger offering_setup_resource
  after insert or update of data on public.merchant_setup_offering_detail
  for each row execute function public.tg_offering_setup_resource();

-- ═══════════════════════════════════════════════ 3. paying for a booking

alter table public.payment
  add column if not exists resource_booking_id uuid references public.booking (id) on delete restrict,
  add column if not exists quote_request_id uuid;

comment on column public.payment.resource_booking_id is
  'A built-in booking (public.booking) this payment is for, paid in full (intent booking).';
comment on column public.payment.quote_request_id is
  'A quote request (public.quote_request) this payment is for, paid in full (intent booking).';

alter table public.payment drop constraint if exists payment_booking_target;
alter table public.payment add constraint payment_booking_target check (
  (resource_booking_id is null and quote_request_id is null)
  or (intent::text = 'booking'
      and num_nonnulls(customer_engine_booking_id, resource_booking_id, quote_request_id) = 1));

create unique index if not exists payment_one_live_per_resource_booking
  on public.payment (resource_booking_id)
  where resource_booking_id is not null and state in ('pending', 'authorised');
create index if not exists payment_resource_booking_idx
  on public.payment (resource_booking_id) where resource_booking_id is not null;

/*
 * The customer opens the payment for their own booking that waits to be paid,
 * for its whole total, open until the booking's payment deadline.
 */
create or replace function public.rpc_payment_begin_resource_booking(p_booking_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  b public.booking;
  v_city uuid;
  p public.payment;
  v_id uuid;
  v_ref text;
begin
  if v_uid is null then
    raise exception 'Start a session first.' using errcode = '42501';
  end if;
  select * into b from public.booking where id = p_booking_id for update;
  if not found or b.guest_user_id is distinct from v_uid then
    raise exception 'That booking is not yours.' using errcode = '42501';
  end if;
  if b.paid_at is not null
     or exists (select 1 from public.payment where resource_booking_id = b.id and state = 'paid') then
    raise exception 'This booking is already paid.' using errcode = '22023', hint = 'booking_paid';
  end if;
  if b.status <> 'pending' or coalesce(b.total_cents, 0) <= 0 or b.payment_due_by is null then
    raise exception 'This booking is not waiting for payment.' using errcode = '22023',
      hint = 'booking_not_due';
  end if;
  if b.payment_due_by <= now() + interval '30 seconds' then
    raise exception 'The time to pay for this booking has run out. Book again.'
      using errcode = '22023', hint = 'booking_expired';
  end if;

  select city_id into v_city from public.merchant where id = b.merchant_id;

  select * into p from public.payment
   where resource_booking_id = b.id and state in ('pending', 'authorised') for update;
  if p.id is not null then
    update public.payment set expires_at = b.payment_due_by, updated_at = now() where id = p.id;
    return jsonb_build_object('ok', true, 'payment_id', p.id, 'reference', p.reference,
      'amount_cents', p.amount_cents, 'currency', p.currency, 'expires_at', b.payment_due_by,
      'reused', true);
  end if;

  v_ref := public.fn_payment_reference();
  insert into public.payment (
    reference, intent, merchant_id, city_id, amount_cents, currency, created_by, created_via,
    expires_at, resource_booking_id, booking_step)
  values (
    v_ref, 'booking', b.merchant_id, v_city, b.total_cents, 'KES', v_uid, 'guest_checkout',
    b.payment_due_by, b.id, 'full')
  returning id into v_id;

  perform audit.log('guest'::public.actor_type, 'merchants', 'payment.resource_booking_begun',
    p_actor_id => v_uid, p_target_type => 'payment', p_target_id => v_id, p_city_id => v_city,
    p_after => jsonb_build_object('booking', b.id, 'amount_cents', b.total_cents, 'reference', v_ref));
  return jsonb_build_object('ok', true, 'payment_id', v_id, 'reference', v_ref,
    'amount_cents', b.total_cents, 'currency', 'KES', 'expires_at', b.payment_due_by);
end;
$$;

revoke execute on function public.rpc_payment_begin_resource_booking(uuid) from public, anon;
grant execute on function public.rpc_payment_begin_resource_booking(uuid) to authenticated;

/* The latest payment for a payment target, in the shape of rpc_cinema_payment_state. */
create or replace function public.fn_payment_state_of(p public.payment)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  a public.paystack_attempt;
  v_wait integer;
begin
  if p.id is null then
    return jsonb_build_object('status', 'unpaid');
  end if;
  if p.state = 'paid' then
    return jsonb_build_object('status', 'paid', 'reference', p.reference, 'channel', p.channel,
      'is_test', p.is_test, 'paid_at', p.paid_at);
  end if;
  select * into a from public.paystack_attempt where payment_id = p.id order by created_at desc limit 1;
  if p.state in ('pending', 'authorised') and (p.expires_at is null or p.expires_at > now()) then
    if a.id is not null and a.outcome is null and a.opened_at is not null
       and a.opened_at > now() - interval '30 minutes' then
      if a.channel not in ('card', 'saved_card') then
        v_wait := greatest(0, ceil(extract(epoch from (a.opened_at + interval '3 minutes' - now())))::integer);
      end if;
      return jsonb_build_object('status', 'pending', 'reference', p.reference,
        'attempt_reference', a.reference, 'channel', a.channel, 'is_test', p.is_test,
        'opened_seconds_ago', floor(extract(epoch from (now() - a.opened_at)))::integer,
        'checked_seconds_ago', case when a.checked_at is not null
          then floor(extract(epoch from (now() - a.checked_at)))::integer end,
        'retry_after_seconds', v_wait,
        'authorization_url', case when a.channel = 'card' then a.authorization_url end);
    end if;
    if a.id is not null and a.outcome = 'failed' then
      return jsonb_build_object('status', 'failed', 'reference', p.reference);
    end if;
    return jsonb_build_object('status', 'unpaid', 'reference', p.reference);
  end if;
  if p.state = 'failed' then
    return jsonb_build_object('status', 'failed', 'reference', p.reference);
  end if;
  return jsonb_build_object('status', 'unpaid');
end;
$$;

revoke execute on function public.fn_payment_state_of(public.payment) from public, anon, authenticated;

create or replace function public.rpc_resource_booking_payment_state(p_booking_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  b public.booking;
  p public.payment;
begin
  if v_uid is null then
    raise exception 'Start a session first.' using errcode = '42501';
  end if;
  select * into b from public.booking where id = p_booking_id;
  if not found or b.guest_user_id is distinct from v_uid then
    raise exception 'That booking is not yours.' using errcode = '42501';
  end if;
  select * into p from public.payment
   where resource_booking_id = b.id and state <> 'abandoned' order by created_at desc limit 1;
  return public.fn_payment_state_of(p) || jsonb_build_object(
    'booking_status', b.status, 'total_cents', b.total_cents,
    'payment_due_by', b.payment_due_by, 'paid_at', b.paid_at);
end;
$$;

revoke execute on function public.rpc_resource_booking_payment_state(uuid) from public, anon;
grant execute on function public.rpc_resource_booking_payment_state(uuid) to authenticated;

/* A paid booking payment confirms its booking. It never raises. */
create or replace function public.tg_payment_resource_booking_settled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
  v_state text;
  v_error text;
begin
  begin
    v_result := public.fn_booking_mark_paid(new.resource_booking_id, new.amount_cents, new.reference);
    if not coalesce((v_result ->> 'ok')::boolean, false) then
      perform audit.log('system'::public.actor_type, 'merchants', 'booking.paid_settle_failed',
        p_actor_label => '[System] · payments',
        p_target_type => 'payment', p_target_id => new.id, p_city_id => new.city_id,
        p_severity => 'high'::public.audit_severity,
        p_reason => 'The booking was paid, but could not be confirmed. Refund the customer.',
        p_after => jsonb_build_object('booking', new.resource_booking_id, 'reference', new.reference,
                                      'amount_cents', new.amount_cents, 'answer', v_result));
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_error = message_text;
    perform audit.log('system'::public.actor_type, 'merchants', 'booking.paid_settle_failed',
      p_actor_label => '[System] · payments',
      p_target_type => 'payment', p_target_id => new.id, p_city_id => new.city_id,
      p_severity => 'high'::public.audit_severity,
      p_reason => 'The booking was paid, but could not be confirmed. Refund the customer.',
      p_after => jsonb_build_object('booking', new.resource_booking_id, 'sqlstate', v_state,
                                    'error', left(v_error, 500)));
  end;
  return null;
end;
$$;

drop trigger if exists payment_resource_booking_settled on public.payment;
create trigger payment_resource_booking_settled
  after update of state on public.payment
  for each row
  when (new.resource_booking_id is not null and new.state = 'paid' and old.state is distinct from 'paid')
  execute function public.tg_payment_resource_booking_settled();

/*
 * A booking that leaves pending unpaid (released, declined, cancelled)
 * abandons its open payment. A paid booking that is cancelled is raised for
 * Finance to refund. Neither raises.
 */
create or replace function public.tg_booking_payment_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_city uuid;
begin
  begin
    if new.paid_at is null then
      update public.payment
         set state = 'abandoned', updated_at = now(),
             failure_reason = 'The booking ended before it was paid.'
       where resource_booking_id = new.id and state in ('pending', 'authorised');
    elsif new.status = 'cancelled' then
      select city_id into v_city from public.merchant where id = new.merchant_id;
      perform audit.log('system'::public.actor_type, 'merchants', 'booking.refund_due',
        p_actor_label => '[System] · bookings',
        p_target_type => 'booking', p_target_id => new.id, p_city_id => v_city,
        p_severity => 'high'::public.audit_severity,
        p_reason => 'A paid booking was cancelled. Refund the customer.',
        p_after => jsonb_build_object('reference', new.reference, 'paid_cents', new.paid_cents,
                                      'payment_reference', new.payment_reference));
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists booking_payment_closed on public.booking;
create trigger booking_payment_closed
  after update of status on public.booking
  for each row
  when (old.status = 'pending' and new.status in ('cancelled', 'no_show')
        or (old.status = 'confirmed' and new.status = 'cancelled'))
  execute function public.tg_booking_payment_closed();

-- ═══════════════════════════════════════════════ 4. bells for the business

/* Rings every member of a business's team. Never raises. */
create or replace function public.fn_notify_merchant_team(
  p_merchant_id uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_href text,
  p_object_type text,
  p_object_id uuid,
  p_tone public.notification_tone default 'info'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  for v_user in select distinct user_id from public.merchant_user where merchant_id = p_merchant_id loop
    begin
      perform public.fn_notify_user(v_user, p_kind, p_title, p_body, p_href, p_tone,
        p_object_type, p_object_id, p_kind || ':' || p_object_id::text);
    exception when others then
      null;
    end;
  end loop;
end;
$$;

revoke execute on function public.fn_notify_merchant_team(uuid, text, text, text, text, text, uuid, public.notification_tone)
  from public, anon, authenticated;

create or replace function public.tg_booking_merchant_bell()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if new.source = 'merchant' or new.status = 'blocked' then return null; end if;
  select name into v_name from public.bookable_resource where id = new.resource_id;
  if (tg_op = 'INSERT' and new.status = 'confirmed')
     or (tg_op = 'UPDATE' and new.status = 'confirmed' and old.paid_at is null and new.paid_at is not null) then
    perform public.fn_notify_merchant_team(new.merchant_id, 'booking_new',
      'New booking: ' || coalesce(v_name, 'booking'),
      to_char(new.starts_at at time zone 'Africa/Nairobi', 'Dy DD Mon, HH24:MI')
        || case when new.paid_at is not null then ' · paid' else '' end
        || ' · ' || new.reference,
      '/merchant/bookings', 'booking', new.id, 'good');
  elsif tg_op = 'INSERT' and new.status = 'pending' and new.total_cents is null then
    perform public.fn_notify_merchant_team(new.merchant_id, 'booking_request',
      'Booking to confirm: ' || coalesce(v_name, 'booking'),
      to_char(new.starts_at at time zone 'Africa/Nairobi', 'Dy DD Mon, HH24:MI') || ' · ' || new.reference,
      '/merchant/bookings', 'booking', new.id, 'warning');
  end if;
  return null;
exception when others then
  return null;
end;
$$;

drop trigger if exists booking_merchant_bell on public.booking;
create trigger booking_merchant_bell
  after insert or update of status on public.booking
  for each row execute function public.tg_booking_merchant_bell();

-- ═══════════════════════════════════════════════ 5. quote requests

create table if not exists public.quote_request (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  merchant_id uuid not null references public.merchant (id) on delete cascade,
  catalogue_item_id uuid references public.catalogue_item (id) on delete set null,
  item_name text not null check (char_length(btrim(item_name)) between 1 and 200),
  customer_id uuid not null references auth.users (id) on delete cascade,
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'
                                                    and pg_column_size(answers) <= 8192),
  status text not null default 'requested' check (status in
    ('requested', 'quoted', 'accepted', 'paid', 'completed', 'declined', 'cancelled')),
  quoted_cents bigint check (quoted_cents is null or quoted_cents between 100 and 100000000000),
  quote_note text check (quote_note is null or char_length(quote_note) <= 1000),
  quote_valid_until timestamptz,
  quoted_at timestamptz,
  quoted_by uuid references auth.users (id) on delete set null,
  declined_reason text check (declined_reason is null or char_length(declined_reason) <= 500),
  accepted_at timestamptz,
  paid_cents bigint,
  paid_at timestamptz,
  payment_reference text,
  completed_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status not in ('quoted', 'accepted', 'paid', 'completed') or quoted_cents is not null)
);

comment on table public.quote_request is
  'A customer asking a business for a price (unpriced items, transfers, requests). The business replies with a price; the customer pays it in full through Paystack.';

create index if not exists quote_request_merchant_idx on public.quote_request (merchant_id, created_at desc);
create index if not exists quote_request_customer_idx on public.quote_request (customer_id, created_at desc);

alter table public.payment drop constraint if exists payment_quote_request_id_fkey;
alter table public.payment add constraint payment_quote_request_id_fkey
  foreign key (quote_request_id) references public.quote_request (id) on delete restrict;
create unique index if not exists payment_one_live_per_quote
  on public.payment (quote_request_id)
  where quote_request_id is not null and state in ('pending', 'authorised');
create index if not exists payment_quote_request_idx
  on public.payment (quote_request_id) where quote_request_id is not null;

alter table public.quote_request enable row level security;

drop policy if exists quote_request_customer_read on public.quote_request;
create policy quote_request_customer_read on public.quote_request
  for select to authenticated using (customer_id = (select auth.uid()));
drop policy if exists quote_request_member_read on public.quote_request;
create policy quote_request_member_read on public.quote_request
  for select to authenticated using (authz.is_merchant_member(merchant_id));
drop policy if exists quote_request_staff_read on public.quote_request;
create policy quote_request_staff_read on public.quote_request
  for select to authenticated
  using (exists (select 1 from public.merchant m
                 where m.id = merchant_id and authz.can_manage_merchants(m.city_id)));

revoke all on public.quote_request from anon;
revoke insert, update, delete on public.quote_request from authenticated;
grant select on public.quote_request to authenticated;

/* The customer asks. */
create or replace function public.rpc_quote_request_create(
  p_merchant_id uuid,
  p_item_id uuid,
  p_item_name text,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  m public.merchant;
  v_item public.catalogue_item;
  v_name text;
  q public.quote_request;
begin
  if v_uid is null then
    raise exception 'Sign in to send a request.' using errcode = '28000';
  end if;
  select * into m from public.merchant where id = p_merchant_id;
  if not found or m.status <> 'live' or m.deleted_at is not null then
    raise exception 'This business is not taking requests right now.' using errcode = '22023';
  end if;
  if p_item_id is not null then
    select * into v_item from public.catalogue_item where id = p_item_id and merchant_id = m.id;
  end if;
  v_name := left(btrim(coalesce(v_item.name, p_item_name, '')), 200);
  if v_name = '' then
    raise exception 'Say what the request is for.' using errcode = '22023';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 8192 then
    raise exception 'The request is too long.' using errcode = '22023';
  end if;
  if (select count(*) from public.quote_request
       where customer_id = v_uid and status in ('requested', 'quoted')) >= 20 then
    raise exception 'You have many open requests. Wait for replies, or cancel some first.'
      using errcode = '22023';
  end if;
  if (select count(*) from public.quote_request
       where customer_id = v_uid and merchant_id = m.id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have sent this business several requests today. Wait for a reply.'
      using errcode = '22023';
  end if;

  insert into public.quote_request (reference, merchant_id, catalogue_item_id, item_name, customer_id, answers)
  values ('Q-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
          m.id, v_item.id, v_name, v_uid, p_answers)
  returning * into q;

  perform audit.log('guest'::public.actor_type, 'merchants', 'quote.requested',
    p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id,
    p_city_id => m.city_id, p_after => jsonb_build_object('reference', q.reference, 'item', v_name));
  perform public.fn_notify_merchant_team(m.id, 'quote_request', 'New request: ' || v_name,
    'Reply with a price, or decline. · ' || q.reference, '/merchant/quotes', 'quote_request', q.id,
    'warning');
  return jsonb_build_object('ok', true, 'id', q.id, 'reference', q.reference);
end;
$$;

revoke execute on function public.rpc_quote_request_create(uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.rpc_quote_request_create(uuid, uuid, text, jsonb) to authenticated;

/* The business replies with a price (KES), or changes it before it is accepted. */
create or replace function public.rpc_merchant_quote_reply(
  p_id uuid,
  p_amount_kes integer,
  p_note text default null,
  p_valid_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  v_city uuid;
begin
  select * into q from public.quote_request where id = p_id for update;
  if not found or not authz.is_merchant_member(q.merchant_id) then
    raise exception 'No such request.' using errcode = 'P0002';
  end if;
  if q.status not in ('requested', 'quoted') then
    raise exception 'This request can no longer be priced.' using errcode = '22023';
  end if;
  if p_amount_kes is null or p_amount_kes < 1 or p_amount_kes > 1000000000 then
    raise exception 'Enter a price in shillings.' using errcode = '22023';
  end if;
  if p_valid_days is null or p_valid_days not between 1 and 60 then
    raise exception 'A quote is open for 1 to 60 days.' using errcode = '22023';
  end if;

  update public.quote_request
     set status = 'quoted', quoted_cents = p_amount_kes::bigint * 100,
         quote_note = nullif(left(btrim(coalesce(p_note, '')), 1000), ''),
         quote_valid_until = now() + make_interval(days => p_valid_days),
         quoted_at = now(), quoted_by = v_uid, updated_at = now()
   where id = q.id
  returning * into q;

  select city_id into v_city from public.merchant where id = q.merchant_id;
  perform audit.log('merchant_user'::public.actor_type, 'merchants', 'quote.replied',
    p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id, p_city_id => v_city,
    p_after => jsonb_build_object('quoted_cents', q.quoted_cents, 'valid_until', q.quote_valid_until));
  begin
    perform public.fn_notify_user(q.customer_id, 'quote_reply',
      'Your quote is ready: ' || q.item_name,
      'KES ' || to_char(q.quoted_cents / 100, 'FM999,999,999,999') || '. Pay to confirm it.',
      '/account?tab=requests', 'good', 'quote_request', q.id, 'quote_reply:' || q.id::text);
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'status', q.status);
end;
$$;

revoke execute on function public.rpc_merchant_quote_reply(uuid, integer, text, integer) from public, anon;
grant execute on function public.rpc_merchant_quote_reply(uuid, integer, text, integer) to authenticated;

/* The business declines (also a paid quote it cannot do: Finance refunds). */
create or replace function public.rpc_merchant_quote_decline(p_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  v_city uuid;
  v_was text;
begin
  select * into q from public.quote_request where id = p_id for update;
  if not found or not authz.is_merchant_member(q.merchant_id) then
    raise exception 'No such request.' using errcode = 'P0002';
  end if;
  if q.status not in ('requested', 'quoted', 'accepted', 'paid') then
    raise exception 'This request is already closed.' using errcode = '22023';
  end if;
  v_was := q.status;
  update public.quote_request
     set status = 'declined', declined_reason = nullif(left(btrim(coalesce(p_reason, '')), 500), ''),
         closed_at = now(), updated_at = now()
   where id = q.id
  returning * into q;
  update public.payment set state = 'abandoned', updated_at = now(),
         failure_reason = 'The business declined the request.'
   where quote_request_id = q.id and state in ('pending', 'authorised');

  select city_id into v_city from public.merchant where id = q.merchant_id;
  perform audit.log('merchant_user'::public.actor_type, 'merchants', 'quote.declined',
    p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id, p_city_id => v_city,
    p_after => jsonb_build_object('was', v_was, 'reason', q.declined_reason));
  if v_was = 'paid' then
    perform audit.log('merchant_user'::public.actor_type, 'merchants', 'quote.refund_due',
      p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id, p_city_id => v_city,
      p_severity => 'high'::public.audit_severity,
      p_reason => 'The business declined a paid request. Refund the customer.',
      p_after => jsonb_build_object('reference', q.reference, 'paid_cents', q.paid_cents,
                                    'payment_reference', q.payment_reference));
  end if;
  begin
    perform public.fn_notify_user(q.customer_id, 'quote_reply',
      'Request declined: ' || q.item_name,
      coalesce(q.declined_reason, 'The business cannot take this request.')
        || case when v_was = 'paid' then ' NexG refunds your payment.' else '' end,
      '/account?tab=requests', 'warning', 'quote_request', q.id, 'quote_reply:' || q.id::text);
  exception when others then null;
  end;
  return jsonb_build_object('ok', true, 'status', q.status);
end;
$$;

revoke execute on function public.rpc_merchant_quote_decline(uuid, text) from public, anon;
grant execute on function public.rpc_merchant_quote_decline(uuid, text) to authenticated;

/* The business marks a paid request as done. */
create or replace function public.rpc_merchant_quote_complete(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  v_city uuid;
begin
  select * into q from public.quote_request where id = p_id for update;
  if not found or not authz.is_merchant_member(q.merchant_id) then
    raise exception 'No such request.' using errcode = 'P0002';
  end if;
  if q.status <> 'paid' then
    raise exception 'Only a paid request can be marked done.' using errcode = '22023';
  end if;
  update public.quote_request set status = 'completed', completed_at = now(), closed_at = now(),
         updated_at = now()
   where id = q.id;
  select city_id into v_city from public.merchant where id = q.merchant_id;
  perform audit.log('merchant_user'::public.actor_type, 'merchants', 'quote.completed',
    p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id, p_city_id => v_city);
  return jsonb_build_object('ok', true, 'status', 'completed');
end;
$$;

revoke execute on function public.rpc_merchant_quote_complete(uuid) from public, anon;
grant execute on function public.rpc_merchant_quote_complete(uuid) to authenticated;

/* The customer cancels a request that is not paid. */
create or replace function public.rpc_quote_request_cancel(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  v_city uuid;
begin
  select * into q from public.quote_request where id = p_id for update;
  if not found or q.customer_id is distinct from v_uid then
    raise exception 'No such request.' using errcode = 'P0002';
  end if;
  if q.status not in ('requested', 'quoted', 'accepted') then
    raise exception 'This request can no longer be cancelled here. Contact NexG support.'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.payment where quote_request_id = q.id and state in ('paid', 'authorised')) then
    raise exception 'A payment on this request is going through. Wait a moment.' using errcode = '22023';
  end if;
  update public.quote_request set status = 'cancelled', closed_at = now(), updated_at = now()
   where id = q.id;
  update public.payment set state = 'abandoned', updated_at = now(),
         failure_reason = 'The customer cancelled the request.'
   where quote_request_id = q.id and state = 'pending';
  select city_id into v_city from public.merchant where id = q.merchant_id;
  perform audit.log('guest'::public.actor_type, 'merchants', 'quote.cancelled',
    p_actor_id => v_uid, p_target_type => 'quote_request', p_target_id => q.id, p_city_id => v_city);
  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

revoke execute on function public.rpc_quote_request_cancel(uuid) from public, anon;
grant execute on function public.rpc_quote_request_cancel(uuid) to authenticated;

/* The customer accepts a quote by starting to pay it, in full. */
create or replace function public.rpc_payment_begin_quote(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  m public.merchant;
  p public.payment;
  v_id uuid;
  v_ref text;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'Start a session first.' using errcode = '42501';
  end if;
  select * into q from public.quote_request where id = p_id for update;
  if not found or q.customer_id is distinct from v_uid then
    raise exception 'That request is not yours.' using errcode = '42501';
  end if;
  if q.status in ('paid', 'completed')
     or exists (select 1 from public.payment where quote_request_id = q.id and state = 'paid') then
    raise exception 'This quote is already paid.' using errcode = '22023', hint = 'quote_paid';
  end if;
  if q.status not in ('quoted', 'accepted') or q.quoted_cents is null then
    raise exception 'This request has no price to pay yet.' using errcode = '22023', hint = 'quote_not_due';
  end if;
  if q.quote_valid_until is not null and q.quote_valid_until <= now() then
    raise exception 'This quote has run out. Ask the business again.' using errcode = '22023',
      hint = 'quote_expired';
  end if;
  select * into m from public.merchant where id = q.merchant_id;
  if m.status <> 'live' or m.deleted_at is not null then
    raise exception 'This business is not taking payments right now.' using errcode = '22023';
  end if;

  if q.status = 'quoted' then
    update public.quote_request set status = 'accepted', accepted_at = now(), updated_at = now()
     where id = q.id;
  end if;
  v_expires := least(now() + interval '1 hour', coalesce(q.quote_valid_until, now() + interval '1 hour'));

  select * into p from public.payment
   where quote_request_id = q.id and state in ('pending', 'authorised') for update;
  if p.id is not null then
    if p.amount_cents = q.quoted_cents then
      update public.payment set expires_at = greatest(expires_at, v_expires), updated_at = now()
       where id = p.id;
      return jsonb_build_object('ok', true, 'payment_id', p.id, 'reference', p.reference,
        'amount_cents', p.amount_cents, 'currency', p.currency, 'reused', true);
    end if;
    if p.state = 'authorised' then
      raise exception 'A payment on this quote is going through. Wait a moment.' using errcode = '22023';
    end if;
    update public.payment set state = 'abandoned', updated_at = now(),
           failure_reason = 'replaced by a payment for the new price'
     where id = p.id;
  end if;

  v_ref := public.fn_payment_reference();
  insert into public.payment (
    reference, intent, merchant_id, city_id, amount_cents, currency, created_by, created_via,
    expires_at, quote_request_id, booking_step)
  values (
    v_ref, 'booking', m.id, m.city_id, q.quoted_cents, 'KES', v_uid, 'guest_checkout',
    v_expires, q.id, 'full')
  returning id into v_id;

  perform audit.log('guest'::public.actor_type, 'merchants', 'payment.quote_begun',
    p_actor_id => v_uid, p_target_type => 'payment', p_target_id => v_id, p_city_id => m.city_id,
    p_after => jsonb_build_object('quote', q.id, 'amount_cents', q.quoted_cents, 'reference', v_ref));
  return jsonb_build_object('ok', true, 'payment_id', v_id, 'reference', v_ref,
    'amount_cents', q.quoted_cents, 'currency', 'KES');
end;
$$;

revoke execute on function public.rpc_payment_begin_quote(uuid) from public, anon;
grant execute on function public.rpc_payment_begin_quote(uuid) to authenticated;

create or replace function public.rpc_quote_payment_state(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  q public.quote_request;
  p public.payment;
begin
  if v_uid is null then
    raise exception 'Start a session first.' using errcode = '42501';
  end if;
  select * into q from public.quote_request where id = p_id;
  if not found or q.customer_id is distinct from v_uid then
    raise exception 'That request is not yours.' using errcode = '42501';
  end if;
  select * into p from public.payment
   where quote_request_id = q.id and state <> 'abandoned' order by created_at desc limit 1;
  return public.fn_payment_state_of(p) || jsonb_build_object(
    'quote_status', q.status, 'quoted_cents', q.quoted_cents, 'quote_valid_until', q.quote_valid_until);
end;
$$;

revoke execute on function public.rpc_quote_payment_state(uuid) from public, anon;
grant execute on function public.rpc_quote_payment_state(uuid) to authenticated;

/* A paid quote payment marks the request paid and rings the business. Never raises. */
create or replace function public.tg_payment_quote_settled()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quote_request;
  v_state text;
  v_error text;
begin
  begin
    select * into q from public.quote_request where id = new.quote_request_id for update;
    if q.status in ('quoted', 'accepted') and new.amount_cents = q.quoted_cents then
      update public.quote_request
         set status = 'paid', paid_cents = new.amount_cents, paid_at = now(),
             payment_reference = new.reference, accepted_at = coalesce(accepted_at, now()),
             updated_at = now()
       where id = q.id;
      perform audit.log('system'::public.actor_type, 'merchants', 'quote.paid',
        p_actor_label => '[System] · payments',
        p_target_type => 'quote_request', p_target_id => q.id, p_city_id => new.city_id,
        p_after => jsonb_build_object('reference', new.reference, 'amount_cents', new.amount_cents));
      perform public.fn_notify_merchant_team(q.merchant_id, 'quote_paid', 'Paid: ' || q.item_name,
        'KES ' || to_char(new.amount_cents / 100, 'FM999,999,999,999') || ' · ' || q.reference
          || '. Do the job, then mark it done.',
        '/merchant/quotes', 'quote_request', q.id, 'good');
    else
      perform audit.log('system'::public.actor_type, 'merchants', 'quote.refund_due',
        p_actor_label => '[System] · payments',
        p_target_type => 'payment', p_target_id => new.id, p_city_id => new.city_id,
        p_severity => 'high'::public.audit_severity,
        p_reason => 'A quote was paid after it closed, or for another amount. Refund the customer.',
        p_after => jsonb_build_object('quote', q.id, 'status', q.status, 'reference', new.reference,
                                      'amount_cents', new.amount_cents, 'quoted_cents', q.quoted_cents));
    end if;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_error = message_text;
    perform audit.log('system'::public.actor_type, 'merchants', 'quote.refund_due',
      p_actor_label => '[System] · payments',
      p_target_type => 'payment', p_target_id => new.id, p_city_id => new.city_id,
      p_severity => 'high'::public.audit_severity,
      p_reason => 'A quote was paid, but could not be recorded. Check it.',
      p_after => jsonb_build_object('quote', new.quote_request_id, 'sqlstate', v_state,
                                    'error', left(v_error, 500)));
  end;
  return null;
end;
$$;

drop trigger if exists payment_quote_settled on public.payment;
create trigger payment_quote_settled
  after update of state on public.payment
  for each row
  when (new.quote_request_id is not null and new.state = 'paid' and old.state is distinct from 'paid')
  execute function public.tg_payment_quote_settled();

revoke execute on function public.tg_catalogue_item_resource_sync(), public.tg_catalogue_item_resource_retire(),
  public.tg_offering_setup_resource(), public.tg_payment_resource_booking_settled(),
  public.tg_booking_payment_closed(), public.tg_booking_merchant_bell(),
  public.tg_payment_quote_settled() from public, anon, authenticated;

-- ═══════════════════════════════════════════════ 6. what is already listed

-- Every booked item with a price, made bookable now. Items linked to a
-- booking-engine offering too: the engine is not switched on, and /book
-- already prefers built-in resources in production (lib/booking/public-access).
do $$
declare
  v_id uuid;
begin
  for v_id in
    select id from public.catalogue_item
     where kind::text in ('appointment', 'service', 'table', 'rental', 'ticket', 'seats', 'trip')
       and coalesce(price_kes, 0) > 0
  loop
    perform public.fn_catalogue_item_resource_sync(v_id);
  end loop;
end;
$$;
