-- Product sync through the NexG API (20270393000100): product codes once per
-- business; products sent in by code (new ones only once NexG has confirmed
-- the connection); stock per branch; orders go to the nearest branch that has
-- the basket, take from its count and a cancellation puts it back there;
-- sold out once no branch has any; keys for one branch that see that branch's
-- orders and send that branch's stock only.

begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

create function pg_temp.as_member(p_sub text, p_session text) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'session_id', p_session, 'is_anonymous', false)::text, true)
$f$;

insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, is_anonymous, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'c2940000-0000-4000-8000-000000000001',
   'authenticated', 'authenticated', 'customer294@example.test', now(), false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c2940000-0000-4000-8000-000000000002',
   'authenticated', 'authenticated', 'owner294@example.test', now(), false, now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'c2940000-0000-4000-8000-000000000003',
   'authenticated', 'authenticated', 'stranger294@example.test', now(), false, now(), now());

insert into public.merchant (id, legal_name, trading_name, category, contact_name,
                             contact_phone, contact_email, city_id, status,
                             explore_visible, accepting_orders, went_live_at)
values
  ('c2940000-0000-4000-8000-00000000000a', '[Legal 294] Ltd', '[Shop 294]', 'restaurant',
   '[Contact]', '+254700029400', 'shop294@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days'),
  ('c2940000-0000-4000-8000-00000000000b', '[Legal 294b] Ltd', '[Shop 294b]', 'restaurant',
   '[Contact]', '+254700029401', 'shop294b@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days');
insert into public.merchant_branch (id, merchant_id, name, address_text, is_primary) values
  ('c2940000-0000-4000-8000-0000000000d1', 'c2940000-0000-4000-8000-00000000000a', 'Westlands', '[Address]', true),
  ('c2940000-0000-4000-8000-0000000000d2', 'c2940000-0000-4000-8000-00000000000a', 'CBD', '[Address]', false),
  ('c2940000-0000-4000-8000-0000000000d9', 'c2940000-0000-4000-8000-00000000000b', 'Other', '[Address]', true);
insert into public.merchant_user (merchant_id, user_id, role)
values ('c2940000-0000-4000-8000-00000000000a', 'c2940000-0000-4000-8000-000000000002', 'owner');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('c2940000-0000-4000-8000-0000000000e2', 'c2940000-0000-4000-8000-000000000002', now(), now()),
  ('c2940000-0000-4000-8000-0000000000e3', 'c2940000-0000-4000-8000-000000000003', now(), now());
insert into public.merchant_application_session_activity (session_id, user_id, last_activity_at) values
  ('c2940000-0000-4000-8000-0000000000e2', 'c2940000-0000-4000-8000-000000000002', now()),
  ('c2940000-0000-4000-8000-0000000000e3', 'c2940000-0000-4000-8000-000000000003', now());
insert into public.catalogue_section (id, merchant_id, name)
values ('c2940000-0000-4000-8000-0000000000b1', 'c2940000-0000-4000-8000-00000000000a', 'Menu');
insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available) values
  ('c2940000-0000-4000-8000-0000000000c1', 'c2940000-0000-4000-8000-0000000000b1',
   'c2940000-0000-4000-8000-00000000000a', 'Pilau', 500, true),
  ('c2940000-0000-4000-8000-0000000000c2', 'c2940000-0000-4000-8000-0000000000b1',
   'c2940000-0000-4000-8000-00000000000a', 'Chai', 100, true);

insert into public.api_key (merchant_id, branch_id, key_hash, key_prefix, scopes, rate_limit, environment)
values
  ('c2940000-0000-4000-8000-00000000000a', null,
   encode(sha256(convert_to('sync-live-key-0000000000000000000000', 'UTF8')), 'hex'),
   'syncliv1', '{public_read,merchant_read,merchant_write,catalogue_write}', 600, 'live'),
  ('c2940000-0000-4000-8000-00000000000a', 'c2940000-0000-4000-8000-0000000000d2',
   encode(sha256(convert_to('sync-branch-key-00000000000000000000', 'UTF8')), 'hex'),
   'syncbra1', '{public_read,merchant_read,merchant_write,catalogue_write}', 600, 'live'),
  ('c2940000-0000-4000-8000-00000000000a', null,
   encode(sha256(convert_to('nexg_test_sync-key-000000000000000000', 'UTF8')), 'hex'),
   'nexg_test_sync1', '{public_read,merchant_read,catalogue_write}', 600, 'test');

-- ══════════════════════════════════════════════ codes

update public.catalogue_item set code = 'PIL-1' where id = 'c2940000-0000-4000-8000-0000000000c1';
select throws_ok(
  $$update public.catalogue_item set code = 'pil-1' where id = 'c2940000-0000-4000-8000-0000000000c2'$$,
  '23505', 'The code pil-1 is already used by another product of this business.',
  'a code is used once per business, whatever the case');
select is(
  (select item_id::text from public.fn_catalogue_code_find('c2940000-0000-4000-8000-00000000000a', 'Pil-1')),
  'c2940000-0000-4000-8000-0000000000c1',
  'a code finds its product, whatever the case');
select throws_ok(
  $$update public.catalogue_item set code = 'bad code' where id = 'c2940000-0000-4000-8000-0000000000c2'$$,
  '23514', null,
  'a code with a space is refused');

-- ══════════════════════════════════════════════ products sent in

select throws_ok(
  $$select public.rpc_catalogue_items_sync_api('sync-branch-key-00000000000000000000',
      '[{"code": "PIL-1", "price_kes": 600}]')$$,
  '42501', null,
  'a branch key cannot send products, which every branch shares');
select throws_ok(
  $$select public.rpc_catalogue_items_sync_api('sync-live-key-0000000000000000000000',
      '[{"code": "MAN-1", "name": "Mandazi", "price_kes": 50}]')$$,
  '42501', 'NexG confirms your connection before a live key can add products. Ask NexG to go live in your merchant portal: Settings, API and webhooks.',
  'a live key adds products only once NexG has confirmed the connection');
select is(
  public.rpc_catalogue_items_sync_api('sync-live-key-0000000000000000000000',
    '[{"code": "PIL-1", "price_kes": 600, "description": "Beef pilau"}]') #>> '{items,0,action}',
  'updated',
  'a known code changes what was sent, without waiting for NexG');
select is(
  (select price_kes || '|' || description from public.catalogue_item
    where id = 'c2940000-0000-4000-8000-0000000000c1'),
  '600|Beef pilau',
  'the change is saved, live for the next order');

insert into public.api_live_access (merchant_id, state) values ('c2940000-0000-4000-8000-00000000000a', 'confirmed');

select is(
  public.rpc_catalogue_items_sync_api('nexg_test_sync-key-000000000000000000',
    '[{"code": "MAN-1", "name": "Mandazi", "price_kes": 50}]') ->> 'applied',
  'false',
  'a test key answers without saving');
select is(
  (select count(*)::int from public.catalogue_item where code = 'MAN-1'),
  0,
  'and nothing was made');
select is(
  (select r ->> 'created' from (select public.rpc_catalogue_items_sync_api(
    'sync-live-key-0000000000000000000000',
    '[{"code": "MAN-1", "name": "Mandazi", "price_kes": 50, "section": "Snacks"},
      {"code": "PIL-1", "price_kes": 600}]') as r) x),
  '1',
  'once confirmed, a new code makes a product');
select is(
  (select s.name || '|' || i.price_kes || '|' || i.available from public.catalogue_item i
     join public.catalogue_section s on s.id = i.section_id where i.code = 'MAN-1'),
  'Snacks|50|true',
  'in the section it named, made for it, on sale');
select is(
  public.rpc_catalogue_items_sync_api('sync-live-key-0000000000000000000000',
    '[{"code": "MAN-1", "name": "Mandazi", "price_kes": 50, "section": "snacks"}]') ->> 'unchanged',
  '1',
  'sending the same again changes nothing');
select throws_ok(
  $$select public.rpc_catalogue_items_sync_api('sync-live-key-0000000000000000000000',
      '[{"code": "NEW-9", "name": "No price"}]')$$,
  '22023', 'Item 1 (NEW-9): a new product needs name and price_kes.',
  'a new product needs a price');
select is(
  (select count(*)::int from audit.audit_event e
    where e.action = 'api.catalogue_item_created'
      and e.target_id = (select id from public.catalogue_item where code = 'MAN-1')),
  1,
  'one audit entry for the new product');

-- ══════════════════════════════════════════════ stock per branch

select throws_ok(
  $$select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
      '[{"code": "PIL-1", "on_hand": 3}]')$$,
  '22023', 'Line 1 (PIL-1): your business has 2 branches: say which with branch_id.',
  'a business with two branches names the branch');
select is(
  public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
    '[{"code": "PIL-1", "on_hand": 0, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]') #>> '{lines,0,on_hand}',
  '0',
  'a count is saved for the branch');
select ok(
  (select sold_out from public.catalogue_item where id = 'c2940000-0000-4000-8000-0000000000c1'),
  'the only branch counting it at 0: the product shows as sold out');
select is(
  public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
    '[{"code": "pil-1", "on_hand": 2, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]') #>> '{lines,0,on_hand}',
  '2',
  'restocked');
select ok(
  not (select sold_out from public.catalogue_item where id = 'c2940000-0000-4000-8000-0000000000c1'),
  'and back on sale');
select throws_ok(
  $$select public.rpc_catalogue_stock_set_api('sync-branch-key-00000000000000000000',
      '[{"code": "PIL-1", "on_hand": 5, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]')$$,
  '42501', 'Line 1 (PIL-1): this key is for one branch and sends that branch''s stock only.',
  'a branch key cannot send another branch''s stock');
select is(
  public.rpc_catalogue_stock_set_api('sync-branch-key-00000000000000000000',
    '[{"code": "PIL-1", "on_hand": 7}]') #>> '{lines,0,branch_id}',
  'c2940000-0000-4000-8000-0000000000d2',
  'a branch key sends its own branch''s stock without naming it');
select throws_ok(
  $$select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
      '[{"code": "NOPE-1", "on_hand": 1, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]')$$,
  'P0002', null,
  'an unknown code saves nothing');
select is(
  (select jsonb_array_length(i -> 'stock')::text || '|' || (i #>> '{stock,0,branch_id}') || '|' || (i ->> 'code')
     from jsonb_array_elements(public.rpc_catalogue_items_api('sync-branch-key-00000000000000000000', true) -> 'items') i
    where i ->> 'id' = 'c2940000-0000-4000-8000-0000000000c1'),
  '1|c2940000-0000-4000-8000-0000000000d2|PIL-1',
  'include=stock shows a branch key its own branch''s count and the code');
select ok(
  not (select (i ? 'stock') from jsonb_array_elements(
         public.rpc_catalogue_items_api('sync-live-key-0000000000000000000000') -> 'items') i limit 1),
  'without include=stock the answer is unchanged');

-- ══════════════════════════════════════════════ orders go to the nearest branch with stock

-- Westlands (main) and CBD, about 2.5 km apart. Pilau: Westlands 2, CBD 7.
update public.merchant_branch set latitude = -1.2676, longitude = 36.8108 where id = 'c2940000-0000-4000-8000-0000000000d1';
update public.merchant_branch set latitude = -1.2864, longitude = 36.8219 where id = 'c2940000-0000-4000-8000-0000000000d2';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2940000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table t on commit drop as
select (public.rpc_order_place_web(jsonb_build_object(
    'merchant_id', 'c2940000-0000-4000-8000-00000000000a',
    'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
    'guest_phone', '+254700294001',
    'items', '[{"catalogue_item_id": "c2940000-0000-4000-8000-0000000000c1", "quantity": 2}]'::jsonb))
  ->> 'order_id')::uuid as id;
reset role;

select is(
  (select branch_id from public.order where id = (select id from t)),
  'c2940000-0000-4000-8000-0000000000d1'::uuid,
  'with no location the main branch gets the order');
select is(
  (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d1' and item_id = 'c2940000-0000-4000-8000-0000000000c1' and variant_id is null),
  0,
  'an order takes from its branch''s count');
select ok(
  not (select sold_out from public.catalogue_item where id = 'c2940000-0000-4000-8000-0000000000c1'),
  'CBD still has some: not sold out');

update public.order set stage = 'cancelled', cancelled_at = now(), cancel_reason_code = 'account_deleted'
 where id = (select id from t);
select is(
  (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d1' and item_id = 'c2940000-0000-4000-8000-0000000000c1' and variant_id is null),
  2,
  'a cancelled order puts it back at its branch');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2940000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table t2 on commit drop as
select (public.rpc_order_place_web(jsonb_build_object(
    'merchant_id', 'c2940000-0000-4000-8000-00000000000a',
    'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
    'guest_phone', '+254700294001',
    'lat', -1.2850, 'lng', 36.8230,
    'items', '[{"catalogue_item_id": "c2940000-0000-4000-8000-0000000000c1", "quantity": 1}]'::jsonb))
  ->> 'order_id')::uuid as id;
reset role;

select is(
  (select branch_id from public.order where id = (select id from t2)),
  'c2940000-0000-4000-8000-0000000000d2'::uuid,
  'a customer near CBD gets the CBD branch');
select is(
  (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d2' and item_id = 'c2940000-0000-4000-8000-0000000000c1' and variant_id is null),
  6,
  'and CBD''s count goes down');

select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
  '[{"code": "PIL-1", "on_hand": 1, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]');
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2940000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table t3 on commit drop as
select (public.rpc_order_place_web(jsonb_build_object(
    'merchant_id', 'c2940000-0000-4000-8000-00000000000a',
    'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
    'guest_phone', '+254700294001',
    'lat', -1.2670, 'lng', 36.8100,
    'items', '[{"catalogue_item_id": "c2940000-0000-4000-8000-0000000000c1", "quantity": 3}]'::jsonb))
  ->> 'order_id')::uuid as id;
reset role;

select is(
  (select branch_id from public.order where id = (select id from t3)),
  'c2940000-0000-4000-8000-0000000000d2'::uuid,
  'near Westlands, which has 1 of 3: the nearest branch with enough gets it');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2940000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_like(
  $$select public.rpc_order_place_web(jsonb_build_object(
      'merchant_id', 'c2940000-0000-4000-8000-00000000000a',
      'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
      'guest_phone', '+254700294001',
      'items', '[{"catalogue_item_id": "c2940000-0000-4000-8000-0000000000c1", "quantity": 9}]'::jsonb))$$,
  '%Only 3 left of Pilau%',
  'more than any branch has is refused');
reset role;

select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
  '[{"code": "PIL-1", "on_hand": 0, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}, {"code": "PIL-1", "on_hand": 0, "branch_id": "c2940000-0000-4000-8000-0000000000d2"}]');
select ok(
  (select sold_out from public.catalogue_item where id = 'c2940000-0000-4000-8000-0000000000c1'),
  'no branch has any: sold out');

-- ══════════════════════════════════════════════ versions: counted per branch too

insert into public.catalogue_item (id, section_id, merchant_id, name, price_kes, available)
values ('c2940000-0000-4000-8000-0000000000c3', 'c2940000-0000-4000-8000-0000000000b1',
        'c2940000-0000-4000-8000-00000000000a', 'Juice', 200, true);
insert into public.catalogue_attribute (id, item_id, name)
values ('c2940000-0000-4000-8000-0000000000f1', 'c2940000-0000-4000-8000-0000000000c3', 'Size');
insert into public.catalogue_attribute_value (id, attribute_id, name)
values ('c2940000-0000-4000-8000-0000000000f2', 'c2940000-0000-4000-8000-0000000000f1', 'Large');
insert into public.catalogue_variant (id, item_id, value_ids, price_kes, sku)
values ('c2940000-0000-4000-8000-0000000000f3', 'c2940000-0000-4000-8000-0000000000c3',
        array['c2940000-0000-4000-8000-0000000000f2']::uuid[], 250, 'JUICE-L');
select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
  '[{"code": "JUICE-L", "on_hand": 1, "branch_id": "c2940000-0000-4000-8000-0000000000d1"}]');
select public.rpc_catalogue_stock_set_api('sync-live-key-0000000000000000000000',
  '[{"code": "JUICE-L", "on_hand": 4, "branch_id": "c2940000-0000-4000-8000-0000000000d2"}]');
select is(
  (select stock_count from public.catalogue_variant where id = 'c2940000-0000-4000-8000-0000000000f3'),
  4,
  'a version shows the most any branch has');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"c2940000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table t4 on commit drop as
select (public.rpc_order_place_web(jsonb_build_object(
    'merchant_id', 'c2940000-0000-4000-8000-00000000000a',
    'payment_method', 'mpesa_stk', 'fulfilment', 'pickup',
    'guest_phone', '+254700294001',
    'lat', -1.2670, 'lng', 36.8100,
    'items', '[{"catalogue_item_id": "c2940000-0000-4000-8000-0000000000c3", "quantity": 3, "variant_id": "c2940000-0000-4000-8000-0000000000f3"}]'::jsonb))
  ->> 'order_id')::uuid as id;
reset role;

select is(
  (select (select branch_id from public.order where id = (select id from t4))::text || '|'
          || (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d2' and variant_id = 'c2940000-0000-4000-8000-0000000000f3') || '|'
          || (select stock_count from public.catalogue_variant where id = 'c2940000-0000-4000-8000-0000000000f3')),
  'c2940000-0000-4000-8000-0000000000d2|1|1',
  'a version is taken at the branch that got the order, and shows what is left');

update public.order set stage = 'cancelled', cancelled_at = now(), cancel_reason_code = 'account_deleted'
 where id = (select id from t4);
select is(
  (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d2' and variant_id = 'c2940000-0000-4000-8000-0000000000f3'),
  4,
  'a cancelled order puts a version back at its branch');

select is(
  (select on_hand from public.catalogue_stock
    where branch_id = 'c2940000-0000-4000-8000-0000000000d1' and variant_id = 'c2940000-0000-4000-8000-0000000000f3'),
  1,
  'and leaves the other branch alone');

-- ══════════════════════════════════════════════ keys for one branch

select is(
  (select count(*)::int from jsonb_array_elements(
     public.rpc_order_read_api('sync-branch-key-00000000000000000000') -> 'items') i
    where i ->> 'order_id' = (select id from t)::text),
  0,
  'a branch key does not see another branch''s orders');
select ok(
  exists (select 1 from jsonb_array_elements(
            public.rpc_order_read_api('sync-branch-key-00000000000000000000') -> 'items') i
           where i ->> 'order_id' = (select id from t2)::text),
  'it sees its own branch''s orders');
select ok(
  jsonb_array_length(public.rpc_order_read_api('sync-live-key-0000000000000000000000') -> 'items') >= 1,
  'a key for the whole business does');
select throws_ok(
  format($$select public.rpc_order_step_api('sync-branch-key-00000000000000000000', %L, 'start')$$,
         (select id from t)),
  'P0002', 'Order not found.',
  'nor can it step one');

select pg_temp.as_member('c2940000-0000-4000-8000-000000000002', 'c2940000-0000-4000-8000-0000000000e2');
set local role authenticated;
select throws_ok(
  $$select * from public.fn_api_key_issue('c2940000-0000-4000-8000-00000000000a',
      '{public_read,merchant_read}', 60, null, null,
      'c2940000-0000-4000-8000-000000000002', 'test', 'c2940000-0000-4000-8000-0000000000d9')$$,
  '22023', 'That branch is not one of this business''s branches.',
  'a key cannot be made for another business''s branch');
reset role;

update public.merchant_branch set deleted_at = now() where id = 'c2940000-0000-4000-8000-0000000000d2';
select is(
  (select count(*)::int from public.fn_api_key_lookup('sync-branch-key-00000000000000000000')),
  0,
  'a key for a deleted branch stops working');

select * from finish();
rollback;
