-- Practising with a test key (20270392000100): a test customer order from the
-- merchant's own catalogue that start, ready and decline take under the
-- portal's rules; a test quote accepted with its price; a test workflow
-- booking whose steps are saved under the version read; a test payment; and
-- a test rider for a delivery order. Live keys are refused throughout.

begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

insert into public.merchant (id, legal_name, trading_name, category, contact_name,
                             contact_phone, contact_email, city_id, status,
                             explore_visible, accepting_orders, went_live_at)
values
  ('c2930000-0000-4000-8000-00000000000a', '[Legal 293] Ltd', '[Shop 293]', 'restaurant',
   '[Contact]', '+254700029300', 'shop293@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days'),
  ('c2930000-0000-4000-8000-00000000000b', '[Legal 293b] Ltd', '[Shop 293b]', 'restaurant',
   '[Contact]', '+254700029301', 'shop293b@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days');
insert into public.merchant_branch (id, merchant_id, name, address_text, is_primary)
values ('c2930000-0000-4000-8000-0000000000d1', 'c2930000-0000-4000-8000-00000000000a',
        'Westlands', '[Address]', true);
insert into public.catalogue_section (id, merchant_id, name)
values ('c2930000-0000-4000-8000-0000000000b1', 'c2930000-0000-4000-8000-00000000000a', 'Menu');
insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available)
values ('c2930000-0000-4000-8000-0000000000c1', 'c2930000-0000-4000-8000-0000000000b1',
        'c2930000-0000-4000-8000-00000000000a', 'Pilau', 500, true);

insert into public.api_key (merchant_id, key_hash, key_prefix, scopes, rate_limit, environment)
values
  ('c2930000-0000-4000-8000-00000000000a',
   encode(sha256(convert_to('nexg_test_practise-key-0000000000000', 'UTF8')), 'hex'),
   'nexg_test_prac1', '{public_read,merchant_read,merchant_write}', 600, 'test'),
  ('c2930000-0000-4000-8000-00000000000a',
   encode(sha256(convert_to('practise-live-key-000000000000000000', 'UTF8')), 'hex'),
   'praclive', '{public_read,merchant_read,merchant_write}', 600, 'live'),
  ('c2930000-0000-4000-8000-00000000000b',
   encode(sha256(convert_to('nexg_test_practise-other-00000000000', 'UTF8')), 'hex'),
   'nexg_test_prac2', '{public_read,merchant_read,merchant_write}', 600, 'test');

-- ══════════════════════════════════════════════ a test customer order

create temp table o on commit drop as
select k, (public.rpc_order_customer_api_test('nexg_test_practise-key-0000000000000', b) -> 'order') as v
  from (values ('paid', '{}'::jsonb),
               ('unpaid', '{"paid": false}'::jsonb),
               ('declined', '{"fulfilment": "pickup"}'::jsonb),
               ('chosen', '{"items": [{"item_id": "c2930000-0000-4000-8000-0000000000c1", "quantity": 3}]}'::jsonb))
       as x(k, b);

select is(
  (select concat_ws('|', v ->> 'channel', v ->> 'status', v ->> 'stage', v ->> 'payment_status',
                    v #>> '{branch,name}', v #>> '{items,0,name}', v #>> '{items,0,unit_price_cents}',
                    v ->> 'total_cents', left(v ->> 'reference', 5))
     from o where k = 'paid'),
  'nexg|requested|placed|paid|Westlands|Pilau|50000|50000|TEST-',
  'a test order comes from the shop''s own catalogue, at its main branch, paid');
select is(
  (select concat_ws('|', v #>> '{items,0,quantity}', v ->> 'subtotal_cents') from o where k = 'chosen'),
  '3|150000',
  'the items chosen, in the quantity chosen');
select is(
  (select v ->> 'payment_status' from o where k = 'unpaid'),
  'pending',
  'paid false waits for payment');
select ok(
  (select bool_and(public.fn_api_test_order_object((v ->> 'order_id')::uuid) = v) from o),
  'the order reads back the same');
select throws_ok(
  $$select public.rpc_order_customer_api_test('practise-live-key-000000000000000000', '{}')$$,
  '42501', null,
  'a live key never places a test order');
select throws_ok(
  $$select public.rpc_order_customer_api_test('nexg_test_practise-key-0000000000000',
      '{"items": [{"item_id": "c2930000-0000-4000-8000-0000000000ff"}]}')$$,
  '22023', null,
  'only the shop''s own items');
select throws_ok(
  $$select public.rpc_order_customer_api_test('nexg_test_practise-key-0000000000000',
      '{"payment_method": "cash_on_delivery", "paid": true}')$$,
  '22023', null,
  'cash on delivery is never paid up front');
select is(
  (select v ->> 'name' from jsonb_array_elements(
     public.rpc_order_customer_api_test('nexg_test_practise-other-00000000000', '{}') #> '{order,items}') v),
  'Sample item',
  'a shop with no catalogue gets a sample line');

-- ══════════════════════════════════════════════ its steps, under the portal's rules

select throws_ok(
  format($$select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000', %L, 'start')$$,
         (select v ->> 'order_id' from o where k = 'unpaid')),
  '22023', 'Wait for the customer''s payment before starting this order.',
  'an unpaid order is not started');
select throws_ok(
  format($$select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000', %L, 'ready')$$,
         (select v ->> 'order_id' from o where k = 'paid')),
  '22023', 'Start this order before marking it ready.',
  'ready only after start');
select is(
  (select concat_ws('|', r ->> 'changed', r ->> 'previous_status', r #>> '{order,stage}', r #>> '{order,status}')
     from (select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'order_id')::uuid from o where k = 'paid'), 'start') as r) x),
  'true|requested|preparing|confirmed',
  'start moves a paid order to preparing');
select is(
  (select r ->> 'changed'
     from (select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'order_id')::uuid from o where k = 'paid'), 'start') as r) x),
  'false',
  'the same step twice changes nothing');
select is(
  (select concat_ws('|', r ->> 'changed', r #>> '{order,stage}', r ->> 'rider_search')
     from (select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'order_id')::uuid from o where k = 'paid'), 'ready') as r) x),
  'true|ready|true',
  'ready, and a delivery looks for a rider');
select throws_ok(
  format($$select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000', %L, 'decline', 'too_busy')$$,
         (select v ->> 'order_id' from o where k = 'paid')),
  '22023', 'This order is ready and can no longer be declined. Ask NexG support to cancel it.',
  'a started order is not declined');
select throws_ok(
  format($$select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000', %L, 'decline', 'other')$$,
         (select v ->> 'order_id' from o where k = 'declined')),
  '22023', 'Say why, so the customer knows.',
  'other needs a note');
select is(
  (select concat_ws('|', r ->> 'refund_cents', r #>> '{order,stage}', r #>> '{order,payment_status}')
     from (select public.rpc_order_step_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'order_id')::uuid from o where k = 'declined'), 'decline', 'out_of_stock') as r) x),
  '50000|cancelled|refunded',
  'a declined paid order is refunded in full');
select throws_ok(
  format($$select public.rpc_order_step_api_test('nexg_test_practise-other-00000000000', %L, 'start')$$,
         (select v ->> 'order_id' from o where k = 'chosen')),
  'P0002', 'Order not found.',
  'another merchant''s test key is told there is no such order');
select throws_ok(
  format($$select public.rpc_order_step_api_test('practise-live-key-000000000000000000', %L, 'start')$$,
         (select v ->> 'order_id' from o where k = 'chosen')),
  '42501', null,
  'a live key never steps a test order');

-- ══════════════════════════════════════════════ a test rider for a delivery

select is(
  (select r #>> '{order,rider,first_name}'
     from (select public.fn_api_test_order_rider(
             (select (v ->> 'order_id')::uuid from o where k = 'paid'),
             'c2930000-0000-4000-8000-00000000000a') as r) x),
  'Test',
  'a ready delivery order gets a test rider');
select throws_ok(
  format($$select public.fn_api_test_order_rider(%L, 'c2930000-0000-4000-8000-00000000000a')$$,
         (select v ->> 'order_id' from o where k = 'declined')),
  '22023', 'The customer collects this order, so it has no rider.',
  'a pickup order has no rider');

-- ══════════════════════════════════════════════ a test quote

create temp table q on commit drop as
select public.rpc_reservation_create_api_test('nexg_test_practise-key-0000000000000',
         '{"price_required": true, "price_guide": {"min_cents": 300000, "max_cents": 500000}}') -> 'reservation' as v;

select is(
  (select concat_ws('|', v ->> 'kind', v ->> 'price_required', v #>> '{price_guide,max_cents}',
                    coalesce(v ->> 'total_cents', 'null'))
     from q),
  'request|true|500000|null',
  'a test quote waits for its price');
select throws_ok(
  $$select public.rpc_reservation_create_api_test('nexg_test_practise-key-0000000000000',
      '{"price_required": true, "total_cents": 100}')$$,
  '22023', 'A quote has no price yet: leave total_cents out, and accept it with final_price_cents.',
  'a quote has no total');
select throws_ok(
  format($$select public.rpc_reservation_act_api_test('nexg_test_practise-key-0000000000000', %L, 'accept', '{"expected_version": 1}')$$,
         (select v ->> 'id' from q)),
  '22023', 'This is a quote: accept it with final_price_cents, the price the customer then pays in full.',
  'a quote is never accepted without its price');
select throws_ok(
  format($$select public.rpc_reservation_pay_api_test('nexg_test_practise-key-0000000000000', %L)$$,
         (select v ->> 'id' from q)),
  'P0005', null,
  'nothing to pay before the price');
select is(
  (select concat_ws('|', r #>> '{reservation,status}', r #>> '{reservation,total_cents}',
                    r #>> '{reservation,payment_state}', r #>> '{reservation,price_required}')
     from (select public.rpc_reservation_act_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'id')::uuid from q), 'accept',
             '{"expected_version": 1, "final_price_cents": 420000}') as r) x),
  'confirmed|420000|awaiting_payment|false',
  'accepted at the business''s price, waiting for payment');
select is(
  (select concat_ws('|', r ->> 'changed', r #>> '{reservation,payment_state}', r #>> '{reservation,paid_cents}')
     from (select public.rpc_reservation_pay_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'id')::uuid from q)) as r) x),
  'true|paid|420000',
  'the customer pays it in full');
select is(
  (select r ->> 'changed'
     from (select public.rpc_reservation_pay_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'id')::uuid from q)) as r) x),
  'false',
  'paying again changes nothing');

-- ══════════════════════════════════════════════ a test workflow booking

create temp table w on commit drop as
select k, public.rpc_reservation_create_api_test('nexg_test_practise-key-0000000000000',
         '{"offering_model": "TOUR"}',
         '{"state": {"model": "TOUR", "state": "ITINERARY_REVIEW"},
           "view": {"state": "ITINERARY_REVIEW", "summary": null,
                    "next_steps": ["AcceptTourScope", "RequestSpecialistCancellation"], "scope_version": 1},
           "total_cents": 1500000}') -> 'reservation' as v
  from unnest(array['stepped', 'declined']) k;

select is(
  (select concat_ws('|', v ->> 'kind', v ->> 'stage', v ->> 'total_cents', v #>> '{workflow,next_steps,0}')
     from w where k = 'stepped'),
  'request|itinerary_review|1500000|AcceptTourScope',
  'a workflow booking shows its steps, priced as planned');
select throws_ok(
  format($$select public.rpc_reservation_act_api_test('nexg_test_practise-key-0000000000000', %L, 'accept', '{"expected_version": 1}')$$,
         (select v ->> 'id' from w where k = 'stepped')),
  '22023', 'This booking runs through its own steps: send one of workflow.next_steps to POST /v1/reservations/{id}/steps.',
  'a workflow booking is not accepted');
select throws_ok(
  format($$select public.rpc_reservation_workflow_api_test('nexg_test_practise-key-0000000000000', %L, 2,
             'AcceptTourScope', '{"model": "TOUR", "state": "APPROVED"}',
             '{"state": "APPROVED", "summary": null, "next_steps": ["ConfirmTour"], "scope_version": 1}', 'confirmed')$$,
         (select v ->> 'id' from w where k = 'stepped')),
  'P0005', null,
  'a step is saved only under the version read');
select is(
  (select concat_ws('|', r ->> 'step', r #>> '{reservation,status}', r #>> '{reservation,stage}',
                    r #>> '{reservation,version}', r #>> '{reservation,workflow,next_steps,0}')
     from (select public.rpc_reservation_workflow_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'id')::uuid from w where k = 'stepped'), 1, 'AcceptTourScope',
             '{"model": "TOUR", "state": "APPROVED"}',
             '{"state": "APPROVED", "summary": null, "next_steps": ["ConfirmTour"], "scope_version": 1}',
             'confirmed') as r) x),
  'AcceptTourScope|confirmed|approved|2|ConfirmTour',
  'a step is saved with its state, status and next steps');
select is(
  (select concat_ws('|', r #>> '{reservation,status}', r #>> '{reservation,workflow,state}',
                    jsonb_array_length(r #> '{reservation,workflow,next_steps}')::text)
     from (select public.rpc_reservation_act_api_test('nexg_test_practise-key-0000000000000',
             (select (v ->> 'id')::uuid from w where k = 'declined'), 'decline',
             '{"expected_version": 1}') as r) x),
  'cancelled|CANCELLED|0',
  'a declined workflow booking has no steps left');

select * from finish();
rollback;
