-- Office expenses reach the books when they are recorded, not only when paid.
--
-- Office Finance registers an expense as spend the moment it is recorded
-- (status 'approved', shown as Recorded, 20270321000100): it counts at once
-- in the Expenses list, budgets and reports. The ledger only posted it on the
-- Pay action (20270360000100), so on 1 Dec 2026 the 53 recorded expenses
-- (KES 737,767) were in Finance's reports and absent from the ledger, and so
-- from Aureus, which is fed from the ledger (owner, 1 Dec 2026: "finance
-- still doesnt feed the accounting").
--
-- Accrual, matching what Finance already reports:
--   1. Recorded: Dr expense.office.<category> / Cr accrued.office, dated the
--      day it was spent (office_expense_recorded).
--   2. Edited while recorded (amount, category or day spent): the recorded
--      journal is reversed and a new one posted; a description, payee or
--      note change posts nothing.
--   3. Cancelled or rejected while recorded: the recorded journal is reversed.
--   4. Paid: Dr accrued.office / Cr the funding account (office_expense_paid,
--      same idempotency key and funding accounts as before). An expense paid
--      with no recorded journal (none on 1 Dec 2026) keeps the cash-basis
--      posting: Dr expense / Cr funding.
--   5. Every expense recorded today gets its recorded journal now.
--   6. A journalled expense cannot be deleted; cancel it instead.
-- Each posting is a ledger.transaction, so the Aureus feed trigger queues it.
--
-- Rollback (nothing posted is removed; the ledger is append-only):
--   re-run ledger.tg_office_expense_paid() from 20270360000100;
--   alter table public.fin_office_expense drop column recorded_txn_id;
--   journals already posted stay, and are undone with ledger.reverse().

insert into ledger.account (code, base, name, kind, party_type, normal_side)
values ('accrued.office', 'accrued.office', 'Office expenses payable', 'liability', 'nexg', 'C')
on conflict (code) do nothing;

alter table public.fin_office_expense
  add column recorded_txn_id uuid unique references ledger.transaction (id) on delete restrict;

comment on column public.fin_office_expense.recorded_txn_id is
  'Journal recognising the expense (Dr expense.office.<category> / Cr accrued.office), set by the ledger trigger when it is recorded. Reversed and replaced when the amount, category or day spent changes; reversed and cleared on cancel or reject.';
comment on table public.fin_office_expense is
  'Office spending recorded by staff. Recording posts the expense against Office expenses payable; paying clears it from the funding account. Every posting is a balanced KES journal.';

create or replace function ledger.tg_office_expense_paid()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_funding_account text;
  v_actor uuid := authz.staff_id();
  v_was_recorded boolean;
  v_keep boolean;
  v_version integer;
begin
  if tg_op = 'DELETE' then
    if old.paid_txn_id is not null or old.recorded_txn_id is not null then
      raise exception 'A journalled office expense must be retained. Cancel it instead.' using errcode = '23514';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.paid_txn_id is not null or new.recorded_txn_id is not null then
      raise exception 'Office expense journals are assigned by the ledger.' using errcode = '23514';
    end if;
  else
    if new.paid_txn_id is distinct from old.paid_txn_id
       or new.recorded_txn_id is distinct from old.recorded_txn_id then
      raise exception 'Office expense journals are assigned by the ledger.' using errcode = '23514';
    end if;
    if old.paid_txn_id is not null and
      (new.number, new.spent_on, new.amount_cents, new.category, new.status,
       new.payment_method, new.payment_reference, new.paid_on) is distinct from
      (old.number, old.spent_on, old.amount_cents, old.category, old.status,
       old.payment_method, old.payment_reference, old.paid_on) then
      raise exception 'Correct a posted office payment with a ledger reversal.' using errcode = '23514';
    end if;
    -- Paid before any posting existed: history stays as it was.
    if old.status = 'paid' then
      return new;
    end if;

    -- 2 and 3: the recorded journal no longer describes the expense.
    v_was_recorded := old.recorded_txn_id is not null;
    v_keep := new.status in ('approved', 'paid')
      and (new.amount_cents, new.category, new.spent_on)
          is not distinct from (old.amount_cents, old.category, old.spent_on);
    if v_was_recorded and not v_keep then
      perform ledger.reverse(
        old.recorded_txn_id,
        case when new.status in ('approved', 'paid') then 'office_expense_changed'
             else 'office_expense_withdrawn' end,
        case when new.status in ('approved', 'paid')
             then 'Office expense ' || new.number || ' changed after it was recorded.'
             else 'Office expense ' || new.number || ' was ' || new.status || '.' end,
        case when v_actor is null then 'system' else 'staff' end::public.actor_type,
        v_actor);
      new.recorded_txn_id := null;
    end if;
  end if;

  -- 1: recorded (or still recorded after a change) and not yet journalled.
  if new.recorded_txn_id is null
     and (new.status = 'approved'
          or (tg_op = 'UPDATE' and old.status = 'approved' and new.status = 'paid')) then
    select count(*) + 1 into v_version
      from ledger.transaction
     where kind = 'office_expense_recorded' and related->>'office_expense_id' = new.id::text;
    new.recorded_txn_id := ledger.post(
      p_kind => 'office_expense_recorded',
      p_idempotency_key => 'office_expense_recorded:' || new.id::text || ':' || v_version,
      p_entries => jsonb_build_array(
        jsonb_build_object('account', 'expense.office.' || new.category, 'debit', new.amount_cents,
                           'memo', new.number || ' · ' || new.payee),
        jsonb_build_object('account', 'accrued.office', 'credit', new.amount_cents,
                           'memo', new.number || ' · ' || new.payee)),
      p_effective_at => (new.spent_on + time '12:00') at time zone 'Africa/Nairobi',
      p_actor_kind => case when v_actor is null then 'system' else 'staff' end::public.actor_type,
      p_actor_id => v_actor,
      p_reason_code => 'office_expense_recorded',
      p_related => jsonb_strip_nulls(jsonb_build_object(
        'office_expense_id', new.id, 'number', new.number, 'category', new.category,
        'payee', new.payee, 'vendor_id', new.vendor_id, 'description', new.description)));
  end if;

  -- 4: paid.
  if tg_op = 'UPDATE' and old.status = 'approved' and new.status = 'paid' then
    case new.payment_method
      when 'bank_transfer', 'cheque' then v_funding_account := 'cash.bank';
      when 'cash' then v_funding_account := 'cash.office_on_hand';
      when 'mpesa' then v_funding_account := 'clearing.office_mpesa';
      when 'card' then v_funding_account := 'clearing.office_card';
      when 'other' then v_funding_account := 'clearing.office_other';
      else raise exception 'Choose how the office expense was paid.' using errcode = '22023';
    end case;

    new.paid_txn_id := ledger.post(
      p_kind => 'office_expense_paid',
      p_idempotency_key => 'office_expense_paid:' || new.id::text,
      p_entries => jsonb_build_array(
        jsonb_build_object('account',
                           case when new.recorded_txn_id is not null then 'accrued.office'
                                else 'expense.office.' || new.category end,
                           'debit', new.amount_cents),
        jsonb_build_object('account', v_funding_account, 'credit', new.amount_cents)),
      p_effective_at => (new.paid_on + time '12:00') at time zone 'Africa/Nairobi',
      p_actor_kind => 'staff', p_actor_id => new.paid_by,
      p_reason_code => 'office_expense_paid',
      p_related => jsonb_strip_nulls(jsonb_build_object(
        'office_expense_id', new.id, 'number', new.number, 'reference', new.payment_reference,
        'category', new.category, 'payment_method', new.payment_method,
        'recorded_txn_id', new.recorded_txn_id)));
  end if;

  return new;
end;
$$;

revoke all on function ledger.tg_office_expense_paid() from public, anon, authenticated, service_role;

-- 5: every expense recorded today. Touching the row runs the trigger above,
-- which posts its recorded journal dated the day it was spent.
update public.fin_office_expense
   set status = status
 where status = 'approved' and recorded_txn_id is null;

notify pgrst, 'reload schema';
