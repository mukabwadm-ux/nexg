-- The ledger entries made before the Aureus feed existed go to Aureus too.
--
-- 20270348000100 queued only ledger transactions created after it was
-- deployed. On 1 Dec 2026 that left one real transaction outside the books:
-- the stay payment of 27 Nov 2026. With the history queued, Aureus holds
-- every journal the ledger holds, so the two balance to the shilling.
-- Entries are queued oldest first, so an original always reaches Aureus
-- before its reversal. Order entries get the same document context the feed
-- trigger gives them; Aureus keeps test payments out of the books itself
-- (the feed's test flag).
--
-- Rollback: delete from ledger.aureus_delivery where received_at is null
--   and the transaction was recorded before this migration ran; entries
--   Aureus already received stay received.

do $$
declare
  t record;
  v_context jsonb;
begin
  for t in
    select x.id, x.order_id, x.kind, x.recorded_at
      from ledger.transaction x
     where not exists (select 1 from ledger.aureus_delivery d where d.transaction_id = x.id)
     order by x.recorded_at, x.id
  loop
    v_context := null;
    if t.order_id is not null then
      begin
        v_context := ledger.aureus_order_document_context(t.order_id, t.kind, t.recorded_at);
      exception when others then
        v_context := jsonb_build_object('document_context_error', SQLSTATE);
      end;
    end if;
    insert into ledger.aureus_delivery (transaction_id, document_context) values (t.id, v_context);
  end loop;
end;
$$;
