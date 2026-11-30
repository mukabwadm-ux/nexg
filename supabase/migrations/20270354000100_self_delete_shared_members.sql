-- A member of a host or a shop can delete their own account when someone else
-- still owns it (owner, 30 Nov 2026: "maybe it's owned by multiple").
--
-- Before this, any host_user or merchant_user row blocked self-deletion. Both
-- tables cascade when the login is deleted, so for a member who is not the
-- last owner the deletion only removes them: the host's listings, stays and
-- payouts, and the shop's orders, stay with the remaining owners.
--
-- Still blocked, with the same reason keys so the apps keep their support
-- links:
--   host_account      the last owner of a host;
--   business_account  the last owner of a shop, and every staff, rider, hotel,
--                     experience partner and merchant application sign-in, as
--                     before.

create or replace function public.fn_customer_deletion_blockers(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select g.id as guest_id from public.guest g where g.user_id = p_user_id and g.anonymised_at is null
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'active_order', case when exists (
        select 1 from public."order" o join me on o.guest_id = me.guest_id
         where o.stage in ('placed', 'confirmed', 'preparing', 'ready', 'picked_up', 'arriving', 'disputed')
           /* An order never paid for, still waiting at 'placed', is cancelled with the account. */
           and not (o.stage = 'placed' and o.payment_status in ('pending', 'failed'))
      ) then 'You have an order in progress. You can delete your account once it is delivered or cancelled.' end,
    'unsettled_payment', case when exists (
        select 1 from public."order" o join me on o.guest_id = me.guest_id
         where o.payment_status = 'authorised' and o.stage not in ('cancelled', 'refunded')
      ) or exists (
        select 1 from public.payment p join me on p.guest_id = me.guest_id
         where p.state in ('pending', 'authorised') and p.created_at > now() - interval '30 minutes'
      ) then 'A payment is still being processed. Try again in a few minutes.' end,
    'pending_refund', case when exists (
        select 1 from public.refund r join public."order" o on o.id = r.order_id join me on o.guest_id = me.guest_id
         where r.status in ('requested', 'awaiting_approval', 'approved')
      ) then 'A refund to you is still on its way. You can delete your account once it has been paid.' end,
    'upcoming_booking', case when exists (
        select 1 from public.booking b
         where b.guest_user_id = p_user_id and b.status in ('pending', 'confirmed') and b.ends_at > now()
      ) then 'You have an upcoming booking. Cancel it or wait until it has passed.' end,
    'upcoming_stay', case when exists (
        select 1 from public.stay st
         where st.guest_user_id = p_user_id and st.status in ('held', 'booked', 'in_stay') and st.check_out > now()
      ) then 'You have an upcoming stay. Cancel it or wait until you have checked out.' end,
    'open_dispute', case when exists (
        select 1 from public.dispute d
         where d.guest_user_id = p_user_id and d.status in ('open', 'awaiting_merchant')
      ) then 'An open dispute or refund must close first.' end,
    /* Only the last owner: managers, and owners with a co-owner, just leave. */
    'host_account', case when exists (
        select 1 from public.host_user h
         where h.user_id = p_user_id and h.role = 'owner'
           and not exists (select 1 from public.host_user o
                            where o.host_id = h.host_id and o.role = 'owner' and o.user_id <> p_user_id)
      ) then 'You are the only owner of a host account, so this sign-in can''t be deleted here: its listings, bookings and payouts need an owner. Make another member an owner first, or email derrick@nexgapp.com from your account''s email address and NexG support will close it.'
      end,
    /* Shops follow the same rule. The other ties own records with no delete rule. */
    'business_account', case when exists (
          select 1 from public.merchant_user mu
           where mu.user_id = p_user_id and mu.role = 'owner'
             and not exists (select 1 from public.merchant_user o
                              where o.merchant_id = mu.merchant_id and o.role = 'owner' and o.user_id <> p_user_id))
        or exists (select 1 from public.staff_user s where s.user_id = p_user_id)
        or exists (select 1 from public.rider r where r.user_id = p_user_id)
        or exists (select 1 from public.hotel_user h where h.user_id = p_user_id)
        or exists (select 1 from public.experience_partner e where e.portal_user_id = p_user_id)
        or exists (select 1 from public.merchant_application_submission a where a.submitted_by = p_user_id)
        or exists (select 1 from public.merchant_application_operation a where a.actor_id = p_user_id)
        or exists (select 1 from public.merchant_application_payout a where a.declared_by = p_user_id)
        or exists (select 1 from public.connector_connection_consent cc where cc.agreed_by = p_user_id)
        or exists (select 1 from public.feature_flag f where f.updated_by = p_user_id)
      then 'This sign-in owns a business on its own, or is used for a rider, staff or partner account. Contact NexG support to close it.' end
  ))
$$;
revoke execute on function public.fn_customer_deletion_blockers(uuid) from public, anon, authenticated;
