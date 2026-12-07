-- NexG confirms each connection before it goes live (20270391000100): the
-- owner asks from the merchant portal, NexG staff confirm or refuse, and only
-- a confirmed business's owner issues a live key that can make changes. A
-- refusal revokes those keys. Managers, strangers and businesses that are not
-- live yet are refused.

begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

create function pg_temp.as_member(p_sub text, p_session text) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object(
    'sub', p_sub, 'role', 'authenticated', 'session_id', p_session, 'is_anonymous', false)::text, true)
$f$;
create function pg_temp.as_staff(p_sub text) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true)
$f$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  created_at, updated_at)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email, '',
       now(), now(), now()
from (values
  ('c2920000-0000-4000-8000-000000000001'::uuid, 'owner292@test.local'),
  ('c2920000-0000-4000-8000-000000000002'::uuid, 'manager292@test.local'),
  ('c2920000-0000-4000-8000-000000000003'::uuid, 'ops292@test.local'),
  ('c2920000-0000-4000-8000-000000000004'::uuid, 'stranger292@test.local')
) as u (id, email);

insert into public.staff_user (id, user_id, email, display_name) values
  ('c2920000-0000-4000-8000-0000000000b3', 'c2920000-0000-4000-8000-000000000003',
   'ops292@test.local', 'Ops 292');
insert into public.role_grant (staff_user_id, role_id, city_id, granted_by, approved_by)
select 'c2920000-0000-4000-8000-0000000000b3', r.id, null,
       '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-00000000000b'
from public.role r where r.key = 'merchant_ops';

insert into public.merchant (id, legal_name, trading_name, category, contact_name,
                             contact_phone, contact_email, city_id, status,
                             explore_visible, accepting_orders, went_live_at)
values
  ('c2920000-0000-4000-8000-00000000000a', '[Legal 292] Ltd', '[Shop 292]', 'restaurant',
   '[Contact]', '+254700029200', 'shop292@example.test',
   (select id from public.city where slug = 'nairobi'), 'live', true, true, now() - interval '60 days'),
  ('c2920000-0000-4000-8000-00000000000b', '[Legal 292b] Ltd', '[Shop 292b]', 'restaurant',
   '[Contact]', '+254700029201', 'shop292b@example.test',
   (select id from public.city where slug = 'nairobi'), 'under_review', false, false, null);
insert into public.merchant_user (merchant_id, user_id, role) values
  ('c2920000-0000-4000-8000-00000000000a', 'c2920000-0000-4000-8000-000000000001', 'owner'),
  ('c2920000-0000-4000-8000-00000000000a', 'c2920000-0000-4000-8000-000000000002', 'manager'),
  ('c2920000-0000-4000-8000-00000000000b', 'c2920000-0000-4000-8000-000000000001', 'owner');
insert into auth.sessions (id, user_id, created_at, updated_at) values
  ('c2920000-0000-4000-8000-0000000000e1', 'c2920000-0000-4000-8000-000000000001', now(), now()),
  ('c2920000-0000-4000-8000-0000000000e2', 'c2920000-0000-4000-8000-000000000002', now(), now()),
  ('c2920000-0000-4000-8000-0000000000e4', 'c2920000-0000-4000-8000-000000000004', now(), now());
insert into public.merchant_application_session_activity (session_id, user_id, last_activity_at) values
  ('c2920000-0000-4000-8000-0000000000e1', 'c2920000-0000-4000-8000-000000000001', now()),
  ('c2920000-0000-4000-8000-0000000000e2', 'c2920000-0000-4000-8000-000000000002', now()),
  ('c2920000-0000-4000-8000-0000000000e4', 'c2920000-0000-4000-8000-000000000004', now());

-- ══════════════════════════════════════════════ before anyone asks

select pg_temp.as_member('c2920000-0000-4000-8000-000000000001', 'c2920000-0000-4000-8000-0000000000e1');
set local role authenticated;

select is(
  public.rpc_api_live_access('c2920000-0000-4000-8000-00000000000a') #>> '{0,state}',
  'none',
  'nobody has asked yet');
select throws_ok(
  $$select * from public.fn_api_key_issue('c2920000-0000-4000-8000-00000000000a',
      '{public_read,merchant_read,merchant_write}', 60, null, null,
      'c2920000-0000-4000-8000-000000000001', 'live')$$,
  '42501',
  'NexG confirms your connection before a live key can make changes. Ask NexG to go live in your merchant portal: Settings, API and webhooks.',
  'an owner cannot issue a live key that makes changes before NexG confirms');
select ok(
  (select count(*) = 1 from public.fn_api_key_issue('c2920000-0000-4000-8000-00000000000a',
      '{public_read,merchant_read,merchant_write}', 60, null, null,
      'c2920000-0000-4000-8000-000000000001', 'test')),
  'a test key that makes changes needs no confirmation');
select throws_ok(
  $$select public.rpc_api_live_access_request('c2920000-0000-4000-8000-00000000000b')$$,
  '22023', 'Your business goes live on NexG first. Then ask to go live with the API.',
  'a business still onboarding cannot ask yet');

-- ══════════════════════════════════════════════ the owner asks

select is(
  public.rpc_api_live_access_request('c2920000-0000-4000-8000-00000000000a',
    '  Our till is ready: start, ready and decline tested.  ') ->> 'state',
  'requested',
  'the owner asks NexG to go live');
select is(
  public.rpc_api_live_access_request('c2920000-0000-4000-8000-00000000000a') ->> 'request_note',
  'Our till is ready: start, ready and decline tested.',
  'asking again while it waits changes nothing, and the note is trimmed');
reset role;

select is(
  (select count(*)::int from audit.audit_event e
    where e.action = 'api.live_access_requested'
      and e.target_id = 'c2920000-0000-4000-8000-00000000000a'),
  1,
  'one audit entry for the request');

select pg_temp.as_member('c2920000-0000-4000-8000-000000000002', 'c2920000-0000-4000-8000-0000000000e2');
set local role authenticated;
select throws_ok(
  $$select public.rpc_api_live_access_request('c2920000-0000-4000-8000-00000000000a')$$,
  '42501', 'Only the owner of the business can ask NexG to go live.',
  'a manager cannot ask');
select is(
  public.rpc_api_live_access('c2920000-0000-4000-8000-00000000000a') #>> '{0,state}',
  'requested',
  'but a manager sees where it stands');
reset role;

select pg_temp.as_member('c2920000-0000-4000-8000-000000000004', 'c2920000-0000-4000-8000-0000000000e4');
set local role authenticated;
select is(
  public.rpc_api_live_access('c2920000-0000-4000-8000-00000000000a'),
  '[]'::jsonb,
  'a stranger sees nothing');
select throws_ok(
  $$select public.rpc_api_live_access_staff()$$,
  '42501', 'Not allowed.',
  'and cannot read NexG''s list');
reset role;

-- ══════════════════════════════════════════════ NexG decides

select pg_temp.as_staff('c2920000-0000-4000-8000-000000000003');
set local role authenticated;
select ok(
  exists (select 1 from jsonb_array_elements(public.rpc_api_live_access_staff()) r
           where r ->> 'merchant_id' = 'c2920000-0000-4000-8000-00000000000a'
             and r ->> 'state' = 'requested' and (r ->> 'test_keys')::int = 1),
  'NexG sees the request, with the business''s test keys');
select throws_ok(
  $$select public.rpc_api_live_access_decide('c2920000-0000-4000-8000-00000000000a', false)$$,
  '22023', 'Say why, so the business knows what to fix.',
  'a refusal says why');
select is(
  public.rpc_api_live_access_decide('c2920000-0000-4000-8000-00000000000a', true) ->> 'state',
  'confirmed',
  'NexG confirms');
reset role;

select pg_temp.as_member('c2920000-0000-4000-8000-000000000001', 'c2920000-0000-4000-8000-0000000000e1');
set local role authenticated;
select ok(
  (select count(*) = 1 from public.fn_api_key_issue('c2920000-0000-4000-8000-00000000000a',
      '{public_read,merchant_read,merchant_write}', 60, null, null,
      'c2920000-0000-4000-8000-000000000001', 'live')),
  'once confirmed, the owner issues a live key that makes changes');
reset role;

select pg_temp.as_staff('c2920000-0000-4000-8000-000000000003');
set local role authenticated;
select is(
  public.rpc_api_live_access_decide('c2920000-0000-4000-8000-00000000000a', false,
    'Declines were sent without a reason.') ->> 'state',
  'refused',
  'NexG can withdraw it');
reset role;

select is(
  (select string_agg(k.environment || ':' || k.state, ',' order by k.environment)
     from public.api_key k
    where k.merchant_id = 'c2920000-0000-4000-8000-00000000000a'
      and 'merchant_write' = any (k.scopes)),
  'live:revoked,test:active',
  'withdrawing revokes the live keys that make changes, and leaves test keys alone');

select pg_temp.as_member('c2920000-0000-4000-8000-000000000001', 'c2920000-0000-4000-8000-0000000000e1');
set local role authenticated;
select is(
  public.rpc_api_live_access_request('c2920000-0000-4000-8000-00000000000a', 'Fixed.') ->> 'state',
  'requested',
  'the owner reads why, fixes it and asks again');
reset role;

select * from finish();
rollback;
