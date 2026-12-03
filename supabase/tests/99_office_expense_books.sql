-- Office expenses reach the books when they are recorded.
--
--   1. Recording posts Dr expense / Cr Office expenses payable, dated the
--      day it was spent, and queues it for Aureus.
--   2. A wording change posts nothing; an amount change reverses and reposts.
--   3. Paying clears the payable from the funding account, so the payable
--      for that expense nets to nothing.
--   4. Cancelling reverses the recorded journal.
--   5. Nobody sets the journals by hand, and a journalled expense stays.
--   6. Every ledger transaction is queued for Aureus.

begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

create temporary table t (k text primary key, v text) on commit drop;
grant all on t to authenticated;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '99e20000-0000-4000-8000-0000000000a1', 'authenticated',
        'authenticated', 'office.books99@test.local', '', now(), now(), now());

insert into public.staff_user (id, user_id, email, display_name) values
  ('99e20000-0000-4000-8000-0000000000b1', '99e20000-0000-4000-8000-0000000000a1',
   'office.books99@test.local', 'Office Books 99');

insert into public.role_grant (staff_user_id, role_id, city_id, granted_by)
select '99e20000-0000-4000-8000-0000000000b1', r.id, null, '00000000-0000-4000-8000-00000000000a'
  from public.role r where r.key = 'office_finance';

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"99e20000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);

insert into t values ('kit', public.rpc_office_expense_save(
  current_date - 3, 'Laptop charger 99', 'it_systems', 120000, 'Test Computers 99')::text);
insert into t values ('taxi', public.rpc_office_expense_save(
  current_date, 'Taxi to the bank 99', 'transport_travel', 45000, 'Test Cabs 99')::text);

reset role;
insert into t
select 'kit_txn_1', recorded_txn_id::text from public.fin_office_expense
 where id = (select v::uuid from t where k = 'kit');

-- ───────────────────────────────────────────────────────────── 1. recorded
select is(
  (select string_agg(e.account_code || ' ' || e.debit || '/' || e.credit, ', ' order by e.debit desc)
     from ledger.entry e where e.transaction_id = (select v::uuid from t where k = 'kit_txn_1')),
  'expense.office.it_systems 120000/0, accrued.office 0/120000',
  'Recording an expense posts it against Office expenses payable');

select is(
  (select (effective_at at time zone 'Africa/Nairobi')::date from ledger.transaction
    where id = (select v::uuid from t where k = 'kit_txn_1')),
  current_date - 3,
  'dated the day it was spent');

select ok(
  exists (select 1 from ledger.aureus_delivery
           where transaction_id = (select v::uuid from t where k = 'kit_txn_1')),
  'and queued for Aureus');

-- ───────────────────────────────────────────────────────────── 2. edited
set local role authenticated;
select lives_ok(
  $$select public.rpc_office_expense_save(current_date - 3, 'USB-C laptop charger 99', 'it_systems', 120000,
      'Test Computers 99', p_id => (select v::uuid from t where k = 'kit'))$$,
  'Staff change the wording');
reset role;

select is(
  (select recorded_txn_id::text from public.fin_office_expense where id = (select v::uuid from t where k = 'kit')),
  (select v from t where k = 'kit_txn_1'),
  'A wording change posts nothing');

set local role authenticated;
select lives_ok(
  $$select public.rpc_office_expense_save(current_date - 3, 'USB-C laptop charger 99', 'it_systems', 150000,
      'Test Computers 99', p_id => (select v::uuid from t where k = 'kit'))$$,
  'then the amount');
reset role;

select ok(
  exists (select 1 from ledger.transaction where reversal_of = (select v::uuid from t where k = 'kit_txn_1')),
  'An amount change reverses the recorded journal');

select is(
  (select e.debit::bigint from public.fin_office_expense x
     join ledger.entry e on e.transaction_id = x.recorded_txn_id and e.account_code = 'expense.office.it_systems'
    where x.id = (select v::uuid from t where k = 'kit')),
  150000::bigint,
  'and records the new amount');

-- ───────────────────────────────────────────────────────────── 3. paid
set local role authenticated;
select lives_ok(
  $$select public.rpc_office_expense_pay((select v::uuid from t where k = 'kit'), 'mpesa', 'TEST99REF')$$,
  'and pay it');
reset role;

select is(
  (select string_agg(e.account_code || ' ' || e.debit || '/' || e.credit, ', ' order by e.debit desc)
     from public.fin_office_expense x join ledger.entry e on e.transaction_id = x.paid_txn_id
    where x.id = (select v::uuid from t where k = 'kit')),
  'accrued.office 150000/0, clearing.office_mpesa 0/150000',
  'Paying clears the payable from the account it was paid from');

select is(
  (select sum(e.credit - e.debit)::bigint from ledger.entry e join ledger.transaction x on x.id = e.transaction_id
    where e.account_code = 'accrued.office'
      and x.related->>'office_expense_id' = (select v from t where k = 'kit')),
  0::bigint,
  'so nothing is left owed for it');

-- ───────────────────────────────────────────────────────────── 4. cancelled
insert into t
select 'taxi_txn', recorded_txn_id::text from public.fin_office_expense
 where id = (select v::uuid from t where k = 'taxi');

set local role authenticated;
select lives_ok(
  $$select public.rpc_office_expense_cancel((select v::uuid from t where k = 'taxi'), 'Recorded twice')$$,
  'Staff cancel an expense');
reset role;

select ok(
  exists (select 1 from ledger.transaction where reversal_of = (select v::uuid from t where k = 'taxi_txn')),
  'Cancelling reverses the recorded journal');

select is(
  (select recorded_txn_id from public.fin_office_expense where id = (select v::uuid from t where k = 'taxi')),
  null::uuid,
  'and leaves it with none');

-- ───────────────────────────────────────────────────────────── 5. guarded
select throws_ok(
  $$update public.fin_office_expense set recorded_txn_id = null
     where id = (select v::uuid from t where k = 'kit')$$,
  '23514', null,
  'Nobody sets the journals by hand');

select throws_ok(
  $$delete from public.fin_office_expense where id = (select v::uuid from t where k = 'kit')$$,
  '23514', null,
  'A journalled expense cannot be deleted');

-- ───────────────────────────────────────────────────────────── 6. everything queued
select is(
  (select count(*) from ledger.transaction x
    where not exists (select 1 from ledger.aureus_delivery d where d.transaction_id = x.id)),
  0::bigint,
  'Every ledger transaction is queued for Aureus');

select * from finish();
rollback;
