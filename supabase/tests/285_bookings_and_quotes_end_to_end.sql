-- Bookings and quotes, end to end (20270385000100): a booked item with a
-- price becomes bookable, a booking is paid in full and so confirmed, a quote
-- request reaches the business, which prices it, and the customer pays it.

begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, is_anonymous, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'c2850000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'amina285@example.test', now(), false, now(), now()),  -- a customer
  ('00000000-0000-0000-0000-000000000000', 'c2850000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'owner285@example.test', now(), false, now(), now()),  -- the business
  ('00000000-0000-0000-0000-000000000000', 'c2850000-0000-4000-8000-000000000003',
   'authenticated', 'authenticated', 'other285@example.test', now(), false, now(), now());  -- a stranger

insert into public.merchant (id, legal_name, trading_name, category, category_key, contact_name,
                             contact_phone, contact_email, city_id, status,
                             explore_visible, accepting_orders, went_live_at)
values ('c2850000-0000-4000-8000-00000000000a', '[Legal 285] Ltd', '[Spa 285]', 'restaurant', 'wellness',
        '[Contact]', '+254700028500', 'spa285@example.test',
        (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days'),
       ('c2850000-0000-4000-8000-00000000000b', '[Legal 285b] Ltd', '[Laundry 285]', 'restaurant', 'laundry_cleaning',
        '[Contact]', '+254700028501', 'laundry285@example.test',
        (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days');
insert into public.merchant_user (merchant_id, user_id, role) values
  ('c2850000-0000-4000-8000-00000000000a', 'c2850000-0000-4000-8000-000000000002', 'owner');
insert into public.merchant_hours (merchant_id, day_of_week, opens, closes)
select 'c2850000-0000-4000-8000-00000000000a', d, '00:00', '00:00' from generate_series(0, 6) d;
insert into public.catalogue_section (id, merchant_id, name) values
  ('c2850000-0000-4000-8000-0000000000d1', 'c2850000-0000-4000-8000-00000000000a', '[Treatments]'),
  ('c2850000-0000-4000-8000-0000000000d2', 'c2850000-0000-4000-8000-00000000000b', '[Wash]');

create temporary table t (k text primary key, v text);
grant all on t to authenticated;

-- ═════════════════════════════════════════ 1. what the merchant lists decides

insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available, kind, duration_minutes) values
  ('c2850000-0000-4000-8000-0000000000c1', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Massage]', 3000, true, 'appointment', 90),
  ('c2850000-0000-4000-8000-0000000000c2', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Facial]', null, true, 'appointment', null),
  ('c2850000-0000-4000-8000-0000000000c3', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Oil]', 800, true, 'buy', null),
  ('c2850000-0000-4000-8000-0000000000c4', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Airport ride]', 2500, true, 'transfer', null),
  ('c2850000-0000-4000-8000-0000000000c5', 'c2850000-0000-4000-8000-0000000000d2',
   'c2850000-0000-4000-8000-00000000000b', '[Wash and fold]', 200, true, 'service', null);

select is((select model || ' ' || price_cents || ' ' || price_unit || ' ' || duration_minutes || ' ' || active::text
             from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c1'),
  'exclusive 300000 booking 90 true', 'A priced appointment becomes a bookable resource at its price and length.');
select is((select count(*)::int from public.bookable_resource
            where catalogue_item_id in ('c2850000-0000-4000-8000-0000000000c2', 'c2850000-0000-4000-8000-0000000000c3',
                                        'c2850000-0000-4000-8000-0000000000c4', 'c2850000-0000-4000-8000-0000000000c5')),
  0, 'An unpriced item, a bought item, a transfer and a laundry service are not.');

update public.catalogue_item set price_kes = 3500 where id = 'c2850000-0000-4000-8000-0000000000c1';
select is((select price_cents from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c1'),
  350000::bigint, 'A new price reaches the resource.');
update public.catalogue_item set available = false where id = 'c2850000-0000-4000-8000-0000000000c1';
select is((select active from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c1'),
  false, 'An item taken off switches its booking off.');
update public.catalogue_item set available = true where id = 'c2850000-0000-4000-8000-0000000000c1';
update public.catalogue_item set price_kes = 1200 where id = 'c2850000-0000-4000-8000-0000000000c2';
select is((select active from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c2'),
  true, 'Once priced, the facial is bookable too.');
update public.catalogue_item set price_kes = null where id = 'c2850000-0000-4000-8000-0000000000c2';
select is((select active from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c2'),
  false, 'Its price taken away, it is a quote again.');

-- A restaurant's table is booked even when free; its food stays in the cart.
insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available, kind) values
  ('c2850000-0000-4000-8000-0000000000c7', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Table for four]', null, true, 'table');
select is((select model || ' ' || price_cents || ' ' || active::text from public.bookable_resource
            where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c7'),
  'exclusive 0 true', 'A free table is bookable.');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((public.rpc_booking_create(
    (select id from public.bookable_resource where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c7'),
    (current_date + 4)::timestamptz + interval '18 hours', p_guest_name => 'Amina')).status::text,
  'confirmed', 'A free table is confirmed at once, with nothing to pay.');
reset role;

-- A tour from the offerings editor, with a dated departure.
insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available) values
  ('c2850000-0000-4000-8000-0000000000c6', 'c2850000-0000-4000-8000-0000000000d1',
   'c2850000-0000-4000-8000-00000000000a', '[Nairobi walk]', 1500, true);
insert into public.merchant_setup_offering_detail (item_id, merchant_id, version, data)
values ('c2850000-0000-4000-8000-0000000000c6', 'c2850000-0000-4000-8000-00000000000a', 1,
  jsonb_build_object('id', 'c2850000-0000-4000-8000-0000000000c6', 'profileId', 'tours', 'schemaId', 'TOUR_PACKAGE_V1',
    'description', '', 'publication', 'draft', 'version', 0, 'attributes', '{}'::jsonb,
    'resources', '[]'::jsonb, 'sources', '{"details":"nexg","price":"nexg","availability":"nexg"}'::jsonb,
    'history', '[]'::jsonb, 'variants', '[]'::jsonb,
    'name', '[Nairobi walk]', 'price', '1500', 'priceMode', 'fixed', 'unit', '',
    'fields', jsonb_build_object('session_start', to_char((now() at time zone 'Africa/Nairobi') + interval '10 days', 'YYYY-MM-DD"T"09:00'),
                                 'duration_minutes', '180', 'participant_limit', '12')));
select is((select kind::text from public.catalogue_item where id = 'c2850000-0000-4000-8000-0000000000c6'),
  'trip', 'The editor''s tour becomes a trip.');
select is((select model || ' ' || capacity || ' ' || price_unit from public.bookable_resource
            where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c6'),
  'capacity 12 seat', 'It is booked by the seat, twelve places.');
select is((select count(*)::int from public.booking_slot s join public.bookable_resource r on r.id = s.resource_id
            where r.catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c6'
              and to_char(s.starts_at at time zone 'Africa/Nairobi', 'HH24:MI') = '09:00'),
  1, 'Its departure is open to book.');

-- ═════════════════════════════════════════ 2. a booking is paid in full

insert into t select 'res', id::text from public.bookable_resource
 where catalogue_item_id = 'c2850000-0000-4000-8000-0000000000c1';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into t select 'b1', (public.rpc_booking_create((select v::uuid from t where k = 'res'),
  (current_date + 2)::timestamptz + interval '10 hours', p_guest_name => 'Amina')).id::text;
select is((select status::text || ' ' || total_cents from public.booking where id = (select v::uuid from t where k = 'b1')),
  'pending 350000', 'The booking waits for its payment, the whole price.');
insert into t select 'pay1', public.rpc_payment_begin_resource_booking((select v::uuid from t where k = 'b1'))::text;
select is((select (v::jsonb ->> 'amount_cents')::bigint from t where k = 'pay1'), 350000::bigint,
  'The customer opens a payment for the whole price.');
select is((public.rpc_payment_begin_resource_booking((select v::uuid from t where k = 'b1')) ->> 'reused')::boolean,
  true, 'Opening it again reuses it.');
select is(public.rpc_resource_booking_payment_state((select v::uuid from t where k = 'b1')) ->> 'status',
  'unpaid', 'Nothing is paid yet.');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select throws_ok($$select public.rpc_payment_begin_resource_booking((select v::uuid from t where k = 'b1'))$$,
  '42501', 'That booking is not yours.', 'A stranger cannot pay for it.');
select throws_ok($$select public.rpc_resource_booking_payment_state((select v::uuid from t where k = 'b1'))$$,
  '42501', 'That booking is not yours.', 'Nor read its payment.');
reset role;

select is((select intent::text || ' ' || booking_step || ' ' || (expires_at = b.payment_due_by)::text
             from public.payment p join public.booking b on b.id = p.resource_booking_id
            where p.resource_booking_id = (select v::uuid from t where k = 'b1')),
  'booking full true', 'It is a booking payment in full, open until the booking''s deadline.');

update public.payment set state = 'paid', paid_at = now(), updated_at = now(), provider = 'paystack', provider_ref = 'T285-' || id::text
 where resource_booking_id = (select v::uuid from t where k = 'b1');
select is((select status::text || ' ' || paid_cents from public.booking where id = (select v::uuid from t where k = 'b1')),
  'confirmed 350000', 'Paid, the booking is confirmed.');
select is((select count(*)::int from public.user_notification
            where user_id = 'c2850000-0000-4000-8000-000000000002' and kind = 'booking_new'
              and object_id = (select v::uuid from t where k = 'b1')),
  1, 'The business hears of the paid booking.');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is(public.rpc_resource_booking_payment_state((select v::uuid from t where k = 'b1')) ->> 'status',
  'paid', 'The customer sees it paid.');
select throws_ok($$select public.rpc_payment_begin_resource_booking((select v::uuid from t where k = 'b1'))$$,
  '22023', 'This booking is already paid.', 'It cannot be paid twice.');
reset role;

-- The business cancels it: Finance is told to refund.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select public.rpc_booking_set_status((select v::uuid from t where k = 'b1'), 'cancelled');
reset role;
select is((select count(*)::int from audit.audit_event
            where action = 'booking.refund_due' and target_id = (select v::uuid from t where k = 'b1')),
  1, 'A paid booking cancelled is raised for a refund.');

-- An unpaid booking that ends closes its payment.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into t select 'b2', (public.rpc_booking_create((select v::uuid from t where k = 'res'),
  (current_date + 3)::timestamptz + interval '10 hours', p_guest_name => 'Amina')).id::text;
select public.rpc_payment_begin_resource_booking((select v::uuid from t where k = 'b2'));
select public.rpc_booking_set_status((select v::uuid from t where k = 'b2'), 'cancelled');
reset role;
select is((select state::text from public.payment where resource_booking_id = (select v::uuid from t where k = 'b2')),
  'abandoned', 'A booking cancelled unpaid abandons its payment.');

-- ═════════════════════════════════════════ 3. a quote

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into t select 'q1', (public.rpc_quote_request_create('c2850000-0000-4000-8000-00000000000a',
  'c2850000-0000-4000-8000-0000000000c4', 'ignored', '{"date":"2026-12-20","place":"JKIA","travellers":2}'::jsonb)) ->> 'id';
select is((select item_name || ' ' || status from public.quote_request where id = (select v::uuid from t where k = 'q1')),
  '[Airport ride] requested', 'The customer asks for a quote; the item''s own name is kept.');
select throws_ok($$select public.rpc_quote_request_create('c2850000-0000-4000-8000-00000000000a', null, '  ', '{}'::jsonb)$$,
  '22023', 'Say what the request is for.', 'A request says what it is for.');
select throws_ok($$select public.rpc_payment_begin_quote((select v::uuid from t where k = 'q1'))$$,
  '22023', 'This request has no price to pay yet.', 'Nothing is paid before the business prices it.');
select throws_ok($$select public.rpc_merchant_quote_reply((select v::uuid from t where k = 'q1'), 4000)$$,
  'P0002', 'No such request.', 'The customer cannot price it.');
reset role;

select is((select count(*)::int from public.user_notification
            where user_id = 'c2850000-0000-4000-8000-000000000002' and kind = 'quote_request'),
  1, 'The business hears of the request.');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000003","role":"authenticated"}', true);
select is((select count(*)::int from public.quote_request), 0, 'A stranger sees no requests.');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from public.quote_request), 1, 'The business sees its request.');
select throws_ok($$select public.rpc_merchant_quote_reply((select v::uuid from t where k = 'q1'), 0)$$,
  '22023', 'Enter a price in shillings.', 'A quote has a price.');
select is(public.rpc_merchant_quote_reply((select v::uuid from t where k = 'q1'), 4000, 'Includes parking', 3) ->> 'status',
  'quoted', 'The business replies with a price.');
select throws_ok($$select public.rpc_merchant_quote_complete((select v::uuid from t where k = 'q1'))$$,
  '22023', 'Only a paid request can be marked done.', 'It cannot be marked done unpaid.');
reset role;

select is((select count(*)::int from public.user_notification
            where user_id = 'c2850000-0000-4000-8000-000000000001' and kind = 'quote_reply'),
  1, 'The customer hears the price.');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into t select 'qpay', public.rpc_payment_begin_quote((select v::uuid from t where k = 'q1'))::text;
select is((select (v::jsonb ->> 'amount_cents')::bigint from t where k = 'qpay'), 400000::bigint,
  'The customer accepts by paying the quoted price, in full.');
select is((select status from public.quote_request where id = (select v::uuid from t where k = 'q1')),
  'accepted', 'The quote is accepted.');
reset role;

update public.payment set state = 'paid', paid_at = now(), updated_at = now(), provider = 'paystack', provider_ref = 'T285-' || id::text
 where quote_request_id = (select v::uuid from t where k = 'q1');
select is((select status || ' ' || paid_cents from public.quote_request where id = (select v::uuid from t where k = 'q1')),
  'paid 400000', 'Paid, the request is paid.');
select is((select count(*)::int from public.user_notification
            where user_id = 'c2850000-0000-4000-8000-000000000002' and kind = 'quote_paid'),
  1, 'The business hears it is paid.');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.rpc_quote_request_cancel((select v::uuid from t where k = 'q1'))$$,
  '22023', 'This request can no longer be cancelled here. Contact NexG support.',
  'A paid request is not cancelled by the customer.');
select is(public.rpc_quote_payment_state((select v::uuid from t where k = 'q1')) ->> 'status',
  'paid', 'The customer sees it paid.');
reset role;

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(public.rpc_merchant_quote_complete((select v::uuid from t where k = 'q1')) ->> 'status',
  'completed', 'The business marks it done.');
-- Another request, declined.
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
insert into t select 'q2', (public.rpc_quote_request_create('c2850000-0000-4000-8000-00000000000a',
  null, '[Home visit]', '{"brief":"Two people"}'::jsonb)) ->> 'id';
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(public.rpc_merchant_quote_decline((select v::uuid from t where k = 'q2'), 'Fully booked') ->> 'status',
  'declined', 'The business can decline.');
reset role;
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2850000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.rpc_payment_begin_quote((select v::uuid from t where k = 'q2'))$$,
  '22023', 'This request has no price to pay yet.', 'A declined request cannot be paid.');
reset role;

select * from finish();
rollback;
