-- Finance can see whether its entries have reached the books.
--
-- Every ledger transaction is queued for Aureus (ledger.aureus_delivery) and
-- marked received when the Aureus server confirms it. Admin shows this next
-- to Accounting so a stopped feed is visible the minute it stops, instead of
-- the two drifting apart unseen. Read-only; anyone who reaches Finance.
--
-- Rollback: drop function public.rpc_fin_books_status();

create function public.rpc_fin_books_status()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not authz.reaches_module('finance') then
    raise exception 'Finance access is required.' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'waiting', count(*) filter (where d.received_at is null),
      'oldest_waiting_at', min(d.queued_at) filter (where d.received_at is null),
      'delivered', count(*) filter (where d.received_at is not null),
      'last_delivered_at', max(d.received_at))
    from ledger.aureus_delivery d);
end;
$$;

comment on function public.rpc_fin_books_status() is
  'How many ledger entries are waiting for Aureus, the oldest waiting, how many it has received and when it last did. Finance only.';
revoke all on function public.rpc_fin_books_status() from public, anon;
grant execute on function public.rpc_fin_books_status() to authenticated, service_role;

notify pgrst, 'reload schema';
