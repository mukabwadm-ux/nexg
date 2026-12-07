-- Cart orders through the NexG API (20270390000100): an order shows its lines
-- and branch; a shop's own system starts, readies and declines its customer
-- orders under the portal's rules, recorded as the system acting for the
-- key. Its own API bookings, another merchant's orders and test keys are
-- refused. The portal's own steps still work as before.

begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, is_anonymous, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'c2910000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'customer291@example.test', now(), false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c2910000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'owner291@example.test', now(), false, now(), now());

insert into public.merchant (id, legal_name, trading_name, category, contact_name,
                             contact_phone, contact_email, city_id, status,
                             explore_visible, accepting_orders, went_live_at)
values
  ('c2910000-0000-4000-8000-00000000000a', '[Legal 291] Ltd', '[Shop 291]', 'restaurant',
   '[Contact]', '+254700029100', 'shop291@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days'),
  ('c2910000-0000-4000-8000-00000000000b', '[Legal 291b] Ltd', '[Shop 291b]', 'restaurant',
   '[Contact]', '+254700029101', 'shop291b@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days');
insert into public.merchant_branch (id, merchant_id, name, address_text, is_primary)
values ('c2910000-0000-4000-8000-0000000000d1', 'c2910000-0000-4000-8000-00000000000a',
        'Westlands', '[Address]', true);
insert into public.merchant_user (merchant_id, user_id, role)
values ('c2910000-0000-4000-8000-00000000000a', 'c2910000-0000-4000-8000-000000000002', 'owner');
insert into public.catalogue_section (id, merchant_id, name)
values ('c2910000-0000-4000-8000-0000000000b1', 'c2910000-0000-4000-8000-00000000000a', 'Menu');
insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available)
values ('c2910000-0000-4000-8000-0000000000c1', 'c2910000-0000-4000-8000-0000000000b1',
        'c2910000-0000-4000-8000-00000000000a', 'Pilau', 500, true);

insert into public.api_key (merchant_id, key_hash, key_prefix, scopes, rate_limit, environment)
values
  ('c2910000-0000-4000-8000-00000000000a',
   encode(sha256(convert_to('cart-live-key-0000000000000000000000', 'UTF8')), 'hex'),
   'cartliv1', '{public_read,merchant_read,merchant_write}', 600, 'live'),
  ('c2910000-0000-4000-8000-00000000000a',
   encode(sha256(convert_to('cart-reader-key-00000000000000000000', 'UTF8')), 'hex'),
   'cartrea1', '{public_read,merchant_read}', 600, 'live'),
  ('c2910000-0000-4000-8000-00000000000a',
   encode(sha256(convert_to('nexg_test_cart-key-000000000000000000', 'UTF8')), 'hex'),
   'nexg_test_cart1', '{public_read,merchant_read,merchant_write}', 600, 'test'),
  ('c2910000-0000-4000-8000-00000000000b',
   encode(sha256(convert_to('cart-other-key-000000000000000000000', 'UTF8')), 'hex'),
   'cartoth1', '{public_read,merchant_read,merchant_write}', 600, 'live');

-- Pickup orders from the customer, as in 142_merchant_order_decline.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2910000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table t on commit drop as
select k, (public.rpc_order_place_web(jsonb_build_object(
    'merchant_id', 'c2910000-0000-4000-8000-00000000000a',
    'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
    'guest_phone', '+254700291001',
    'items', '[{"catalogue_item_id": "c2910000-0000-4000-8000-0000000000c1", "quantity": 2}]'::jsonb))
  ->> 'order_id')::uuid as id
  from unnest(array['unpaid', 'paid', 'declined', 'portal']) k;
reset role;
grant select on t to authenticated;

update public.order set payment_status = 'paid'
 where id in (select id from t where k in ('paid', 'declined', 'portal'));
update public.order set branch_id = 'c2910000-0000-4000-8000-0000000000d1'
 where id in (select id from t);

-- ══════════════════════════════════════════════ what the order shows

select is(
  (select concat_ws('|', o ->> 'channel', o #>> '{branch,name}', jsonb_array_length(o -> 'items')::text,
                    o #>> '{items,0,name}', o #>> '{items,0,quantity}', o #>> '{items,0,unit_price_cents}')
     from (select public.fn_api_order_object((select id from t where k = 'paid')) as o) x),
  'nexg|Westlands|1|Pilau|2|50000',
  'an order shows it came from NexG, its branch and its lines');

select is(
  (select jsonb_array_length(r -> 'items')::text || '|' || (r #>> '{items,0,items,0,name}')
     from (select public.rpc_order_read_api('cart-reader-key-00000000000000000000',
             (select id from t where k = 'paid')) as r) x),
  '1|Pilau',
  'GET /v1/orders/{id} answers the same object, with its lines');

select ok(
  (select bool_and(i ? 'items' and i ? 'branch' and i ? 'channel')
     from jsonb_array_elements(public.rpc_order_read_api('cart-reader-key-00000000000000000000') -> 'items') i),
  'every order on a page has the new keys');

-- ══════════════════════════════════════════════ who may take a step

select throws_ok(
  format($$select public.rpc_order_step_api('cart-reader-key-00000000000000000000', %L, 'start')$$,
         (select id from t where k = 'paid')),
  '42501', 'This key cannot change orders: it needs merchant_write.',
  'a read-only key cannot take a step');
select throws_ok(
  format($$select public.rpc_order_step_api('nexg_test_cart-key-000000000000000000', %L, 'start')$$,
         (select id from t where k = 'paid')),
  '42501', 'Test keys have no customer orders yet. Start, ready and decline work with a live key.',
  'a test key never reaches a real order');
select throws_ok(
  format($$select public.rpc_order_step_api('cart-other-key-000000000000000000000', %L, 'start')$$,
         (select id from t where k = 'paid')),
  'P0002', 'Order not found.',
  'another merchant''s key is told there is no such order');
select throws_ok(
  format($$select public.rpc_order_step_api('cart-live-key-0000000000000000000000', %L, 'deliver')$$,
         (select id from t where k = 'paid')),
  '22023', 'The step is start, ready or decline.',
  'only the shop''s steps');

-- ══════════════════════════════════════════════ the portal's rules

select throws_ok(
  format($$select public.rpc_order_step_api('cart-live-key-0000000000000000000000', %L, 'start')$$,
         (select id from t where k = 'unpaid')),
  '22023', 'Wait for the customer''s payment before starting this order.',
  'an unpaid order is not started, as in the portal');
select throws_ok(
  format($$select public.rpc_order_step_api('cart-live-key-0000000000000000000000', %L, 'ready')$$,
         (select id from t where k = 'paid')),
  '22023', 'Start this order before marking it ready.',
  'ready only after start');

select is(
  (select concat_ws('|', r ->> 'changed', r ->> 'previous_status', r #>> '{order,stage}', r #>> '{order,status}')
     from (select public.rpc_order_step_api('cart-live-key-0000000000000000000000',
             (select id from t where k = 'paid'), 'start') as r) x),
  'true|requested|preparing|confirmed',
  'the till starts a paid order');
select is(
  (select r ->> 'changed'
     from (select public.rpc_order_step_api('cart-live-key-0000000000000000000000',
             (select id from t where k = 'paid'), 'start') as r) x),
  'false',
  'starting it again changes nothing');
select is(
  (select concat_ws('|', e.actor_type::text, e.actor_label) from public.order_event e
    where e.order_id = (select id from t where k = 'paid') and e.kind = 'preparing'),
  'system|API key cartliv1',
  'the history says the API key started it');
select ok(
  exists (select 1 from audit.audit_event l
           where l.action = 'order.merchant_started'
             and l.target_id = (select id from t where k = 'paid')
             and l.after ->> 'key_prefix' = 'cartliv1'),
  'and it is audited with the key');

select is(
  (select r #>> '{order,stage}'
     from (select public.rpc_order_step_api('cart-live-key-0000000000000000000000',
             (select id from t where k = 'paid'), 'ready') as r) x),
  'ready',
  'the till marks it ready');

-- ══════════════════════════════════════════════ declining

select throws_ok(
  format($$select public.rpc_order_step_api('cart-live-key-0000000000000000000000', %L, 'decline', 'because')$$,
         (select id from t where k = 'declined')),
  '22023', 'Choose why: out of stock, closing, too busy, cannot deliver there, or other.',
  'a decline needs a reason from the list');
select is(
  (select concat_ws('|', r #>> '{order,status}', ((r ->> 'refund_cents')::bigint
                       = (select total_cents from public.order where id = (select id from t where k = 'declined')))::text)
     from (select public.rpc_order_step_api('cart-live-key-0000000000000000000000',
             (select id from t where k = 'declined'), 'decline', 'out_of_stock', 'No pilau left') as r) x),
  'cancelled|true',
  'a paid order declined by the till is refunded in full');
select is(
  (select status || ' ' || reason_code from public.refund
    where order_id = (select id from t where k = 'declined')),
  'approved merchant_declined',
  'the refund is approved at once, as when the portal declines');
select throws_ok(
  format($$select public.rpc_order_step_api('cart-live-key-0000000000000000000000', %L, 'decline', 'closing')$$,
         (select id from t where k = 'paid')),
  '22023', 'This order is ready and can no longer be declined. Ask NexG support to cancel it.',
  'a started order is not declined');

-- ══════════════════════════════════════════════ the portal still works

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2910000-0000-4000-8000-000000000002","role":"authenticated"}', true);
select is(
  public.rpc_merchant_order_step((select id from t where k = 'portal'), 'start') ->> 'stage',
  'preparing',
  'the shop''s team still starts orders in the portal');
reset role;
select is(
  (select concat_ws('|', e.actor_type::text, e.actor_id::text) from public.order_event e
    where e.order_id = (select id from t where k = 'portal') and e.kind = 'preparing'),
  'merchant_user|c2910000-0000-4000-8000-000000000002',
  'and the history names the member, as before');

select * from finish();
rollback;
