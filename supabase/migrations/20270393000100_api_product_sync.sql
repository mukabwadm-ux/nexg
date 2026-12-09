-- Product sync through the NexG API: product codes, products sent in from a
-- merchant's own system, stock per branch, and keys for one branch (owner,
-- 8 Dec 2026: "build 1-4").
--
-- A shop's own till, ERP or stock system keeps NexG in step with what it
-- sells. What it sends lands in the same tables the merchant portal edits,
-- so it shows in the portal's own Menu page, beside the products typed in by
-- hand.
--
-- 1. Product codes. catalogue_item.code is the shop's own code for a product
--    with no versions (a variant already had catalogue_variant.sku). A code is
--    used once per business, across products and live versions, whatever the
--    case: fn_catalogue_code_taken, checked by triggers on both tables, under
--    a per-business lock. fn_catalogue_code_find turns a code into the
--    product, or the version, it names.
--
-- 2. Products sent in. rpc_catalogue_items_sync_api (PUT /v1/catalog/items):
--    up to 100 products by code, all or nothing. A new code makes a product
--    (name and price_kes needed), in the section it names (made when the
--    business has none by that name). A known code changes what is sent:
--    name, description, price_kes, section, available, age_restricted,
--    requires_buyer_id. A version's code changes its price_kes and available
--    only. A live key makes new products only once NexG has confirmed the
--    business's connection (api_live_access, 20270391000100), as merchant_write
--    already waits; changes to existing products do not wait, as PATCH never
--    did. A test key checks everything and saves nothing. Each new product is
--    audited as api.catalogue_item_created, each change as
--    api.catalogue_item_updated.
--
-- 3. Stock per branch. catalogue_stock holds how many of a product, or of a
--    version, a branch has, when the shop counts them. No row: not counted,
--    as before.
--      * Customers always get the nearest branch (owner, 9 Dec 2026):
--        checkout (fn_web_order_quote, redefined here from 20270130009000)
--        sends each order to the nearest open branch that has the whole
--        basket (fn_order_branch_pick), measured from where the customer is
--        (lat/lng, sent for delivery and pickup alike); with no location, the
--        primary branch first. A product counted at one open branch or more
--        is sold only by branches that count it and have enough; one counted
--        nowhere, any branch sells. No branch with it all: the quote says
--        what is short (fn_order_branch_short).
--      * What customers see follows every open branch (tg_catalogue_stock_mirror):
--        catalogue_item.sold_out once no counting branch has any, and
--        catalogue_variant.stock_count the most any branch has, so checkout's
--        own version checks still hold. A branch closed or reopened restates
--        its products (tg_merchant_branch_stock_restate).
--      * An order takes from its own branch's count and a cancellation puts
--        it back there: a product with no versions in tg_order_item_take_stock
--        and tg_order_item_stock_restock; a version when checkout lowers or
--        raises stock_count, carried to the order's branch through the
--        transaction setting nexg.stock_branch (tg_catalogue_variant_stock_back).
--        Not enough left at the branch refuses the order.
--      * rpc_catalogue_stock_set_api (PUT /v1/catalog/stock): up to 500 counts
--        by code for a branch, all or nothing; on_hand null stops counting.
--        One audit entry a call (api.stock_updated).
--      * rpc_merchant_stock_set: the portal's owner or manager sets a count.
--
-- 4. Keys for one branch. api_key.branch_id: a key may be issued for one of
--    the business's branches (fn_api_key_issue gains p_branch_id). Such a key
--    reads and steps only that branch's orders, books services from that
--    branch, and sends that branch's stock. It cannot change product details,
--    which every branch shares. fn_api_key_lookup answers branch_id, and
--    stops answering for a key whose branch was deleted. The functions that
--    change are their latest bodies with the branch added:
--    rpc_order_read_api, rpc_order_step_api (20270390000100),
--    rpc_order_cancel_api (20270302000100), rpc_order_place_api
--    (20270302000200), rpc_catalogue_item_update_api (20270105020300).
--
-- Not here: product photos and versions sent through the API (both stay in
-- the portal), webhooks filtered to one branch (every order event carries
-- branch.branch_id), bookings for a branch key (the booking engine has no
-- branches yet), and splitting one basket across branches.
--
-- Must run after 20270392000100 (PR #283) when both ship; it redefines none
-- of that migration's functions.
--
-- Rollback:
--   drop the functions and triggers added here; re-run the bodies of
--   fn_api_key_lookup (20261217000100), fn_api_key_issue (20270391000100,
--   after dropping the 8-argument one), rpc_catalogue_items_api (20270105020200,
--   after dropping the 2-argument one), rpc_catalogue_item_update_api
--   (20270105020300), rpc_order_read_api and rpc_order_step_api
--   (20270390000100), rpc_order_cancel_api (20270302000100),
--   rpc_order_place_api (20270302000200) and fn_web_order_quote
--   (20270130009000); then
--   drop table public.catalogue_stock;
--   alter table public.api_key drop column branch_id;
--   alter table public.catalogue_item drop column code;
--   delete from audit.action_registry where action in
--     ('api.catalogue_item_created', 'api.stock_updated', 'catalogue.stock_set');

-- ═══════════════════════════════════════════════════════════════ 1. product codes

alter table public.catalogue_item add column code text;
alter table public.catalogue_item add constraint catalogue_item_code_shape
  check (code is null or code ~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$');
comment on column public.catalogue_item.code is
  'The shop''s own code for this product (its till or ERP code), once per business across products and versions. A version''s code is catalogue_variant.sku.';

create unique index catalogue_item_code_once
  on public.catalogue_item (merchant_id, lower(code)) where code is not null;
create index catalogue_variant_sku_lower
  on public.catalogue_variant (lower(sku)) where sku is not null and archived_at is null;

/* Whether a code is already another product's, or another live version's, in this business. */
create function public.fn_catalogue_code_taken(
  p_merchant_id uuid, p_code text, p_item_id uuid default null, p_variant_id uuid default null
)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
      select 1 from public.catalogue_item i
       where i.merchant_id = p_merchant_id and lower(i.code) = lower(p_code)
         and i.id is distinct from p_item_id)
    or exists (
      select 1 from public.catalogue_variant v
        join public.catalogue_item i on i.id = v.item_id
       where i.merchant_id = p_merchant_id and v.archived_at is null
         and lower(v.sku) = lower(p_code) and v.id is distinct from p_variant_id)
$$;
revoke all on function public.fn_catalogue_code_taken(uuid, text, uuid, uuid) from public, anon, authenticated;

/* The product, or the live version, a code names in a business. */
create function public.fn_catalogue_code_find(p_merchant_id uuid, p_code text)
returns table (item_id uuid, variant_id uuid)
language sql stable security definer set search_path = ''
as $$
  (select i.id, null::uuid from public.catalogue_item i
    where i.merchant_id = p_merchant_id and lower(i.code) = lower(p_code)
    limit 1)
  union all
  (select v.item_id, v.id from public.catalogue_variant v
     join public.catalogue_item i on i.id = v.item_id
    where i.merchant_id = p_merchant_id and v.archived_at is null and lower(v.sku) = lower(p_code)
    order by v.created_at, v.id
    limit 1)
  limit 1
$$;
revoke all on function public.fn_catalogue_code_find(uuid, text) from public, anon, authenticated;

create function public.tg_catalogue_item_code_once()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.code is not null and (tg_op = 'INSERT' or new.code is distinct from old.code) then
    new.code := btrim(new.code);
    perform pg_advisory_xact_lock(hashtextextended('catalogue_code:' || new.merchant_id::text, 0));
    if public.fn_catalogue_code_taken(new.merchant_id, new.code, new.id, null) then
      raise exception 'The code % is already used by another product of this business.', new.code
        using errcode = '23505', hint = 'code_taken';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_catalogue_item_code_once() from public, anon, authenticated;

create trigger catalogue_item_code_once
before insert or update of code on public.catalogue_item
for each row execute function public.tg_catalogue_item_code_once();

create function public.tg_catalogue_variant_code_once()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_merchant uuid;
begin
  if new.sku is not null and new.archived_at is null
     and (tg_op = 'INSERT' or new.sku is distinct from old.sku or old.archived_at is not null) then
    select i.merchant_id into v_merchant from public.catalogue_item i where i.id = new.item_id;
    perform pg_advisory_xact_lock(hashtextextended('catalogue_code:' || v_merchant::text, 0));
    if public.fn_catalogue_code_taken(v_merchant, new.sku, null, new.id) then
      raise exception 'The code % is already used by another product of this business.', new.sku
        using errcode = '23505', hint = 'code_taken';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.tg_catalogue_variant_code_once() from public, anon, authenticated;

create trigger catalogue_variant_code_once
before insert or update of sku, archived_at on public.catalogue_variant
for each row execute function public.tg_catalogue_variant_code_once();

-- ═══════════════════════════════════════════════════════════════ 2. stock per branch

create table public.catalogue_stock (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchant (id) on delete cascade,
  branch_id uuid not null references public.merchant_branch (id) on delete cascade,
  item_id uuid not null references public.catalogue_item (id) on delete cascade,
  /* A version's count; null for a product with no versions. */
  variant_id uuid references public.catalogue_variant (id) on delete cascade,
  on_hand integer not null check (on_hand between 0 and 10000000),
  updated_at timestamptz not null default now(),
  /* Who set it last: 'API key <prefix>', 'portal' or 'order'. */
  updated_by text not null default 'portal' check (char_length(updated_by) <= 80)
);
comment on table public.catalogue_stock is
  'How many of a product (variant_id null) or of a version a branch has, when the shop counts them. No row: not counted. Orders go to the nearest open branch that has the basket (fn_order_branch_pick, 20270393000100).';

create unique index catalogue_stock_item_once
  on public.catalogue_stock (branch_id, item_id) where variant_id is null;
create unique index catalogue_stock_variant_once
  on public.catalogue_stock (branch_id, variant_id) where variant_id is not null;
create index catalogue_stock_item on public.catalogue_stock (item_id);
create index catalogue_stock_merchant on public.catalogue_stock (merchant_id);

alter table public.catalogue_stock enable row level security;
create policy catalogue_stock_read on public.catalogue_stock
  for select to authenticated
  using (authz.is_merchant_member(merchant_id) or (select authz.can_manage_merchants(null)));
revoke insert, update, delete on public.catalogue_stock from anon, authenticated;
grant select on public.catalogue_stock to authenticated;

/*
 * The branch an order goes to (owner, 9 Dec 2026: "customers always get the
 * nearest branch"): the nearest open branch that has everything in the
 * basket. A line counted at one open branch or more is sold only by a branch
 * that counts it and has enough; a line counted nowhere, any branch sells.
 * With no location, or branches with no position, the primary branch comes
 * first. Null when the business has open branches but none has it all (or
 * has no open branch at all).
 *
 * p_lines: [{catalogue_item_id, variant_id, quantity}], as fn_web_order_quote
 * prices them; the same product twice adds up.
 */
create function public.fn_order_branch_pick(
  p_merchant_id uuid,
  p_near extensions.geography,
  p_lines jsonb
)
returns uuid
language sql stable security definer set search_path = ''
as $$
  with want as (
    select (l ->> 'catalogue_item_id')::uuid as item_id,
           nullif(l ->> 'variant_id', '')::uuid as variant_id,
           sum((l ->> 'quantity')::integer) as quantity
      from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) l
     where nullif(l ->> 'catalogue_item_id', '') is not null
       and (l ->> 'quantity') ~ '^[0-9]+$'
     group by 1, 2
  ), counted as (
    select w.* from want w
     where exists (select 1 from public.catalogue_stock s
                     join public.merchant_branch sb on sb.id = s.branch_id and sb.deleted_at is null
                    where s.item_id = w.item_id and s.variant_id is not distinct from w.variant_id)
  )
  select b.id
    from public.merchant_branch b
   where b.merchant_id = p_merchant_id
     and b.deleted_at is null
     and not exists (
       select 1 from counted c
        where not exists (select 1 from public.catalogue_stock s
                           where s.branch_id = b.id and s.item_id = c.item_id
                             and s.variant_id is not distinct from c.variant_id
                             and s.on_hand >= c.quantity))
   order by case when p_near is null or b.location is null then null
                 else extensions.st_distance(b.location, p_near) end nulls last,
            b.is_primary desc, b.created_at, b.id
   limit 1
$$;
revoke all on function public.fn_order_branch_pick(uuid, extensions.geography, jsonb) from public, anon, authenticated;
comment on function public.fn_order_branch_pick(uuid, extensions.geography, jsonb) is
  'The nearest open branch that has every counted line of the basket; primary first without a location. Null when none has it all.';

/* Why no branch has the basket: the first line no branch has enough of, or the basket split across branches. */
create function public.fn_order_branch_short(p_merchant_id uuid, p_lines jsonb)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select case when x.most = 0 then x.label || ' is sold out.'
                 else 'Only ' || x.most || ' left of ' || x.label || '.' end
       from (select l.n,
                    (l.line ->> 'name') || coalesce(' (' || nullif(l.line ->> 'variant_label', '') || ')', '') as label,
                    (select max(s.on_hand)
                       from public.catalogue_stock s
                       join public.merchant_branch b on b.id = s.branch_id and b.deleted_at is null
                      where b.merchant_id = p_merchant_id
                        and s.item_id = (l.line ->> 'catalogue_item_id')::uuid
                        and s.variant_id is not distinct from nullif(l.line ->> 'variant_id', '')::uuid) as most,
                    (select sum((o ->> 'quantity')::integer)
                       from jsonb_array_elements(p_lines) o
                      where o ->> 'catalogue_item_id' = l.line ->> 'catalogue_item_id'
                        and coalesce(o ->> 'variant_id', '') = coalesce(l.line ->> 'variant_id', '')) as wanted
               from jsonb_array_elements(p_lines) with ordinality as l(line, n)) x
      where x.most is not null and x.most < x.wanted
      order by x.n limit 1),
    'No one branch has everything in this basket. Order part of it now and the rest after.')
$$;
revoke all on function public.fn_order_branch_short(uuid, jsonb) from public, anon, authenticated;

/* A product's sold_out from its counts: sold out when every open branch that counts it has none. */
create function public.fn_catalogue_item_restate(p_item_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_sold boolean;
begin
  select coalesce(bool_and(s.on_hand = 0), false) into v_sold
    from public.catalogue_stock s
    join public.merchant_branch b on b.id = s.branch_id and b.deleted_at is null
   where s.item_id = p_item_id and s.variant_id is null;
  update public.catalogue_item
     set sold_out = v_sold, updated_at = now()
   where id = p_item_id and sold_out is distinct from v_sold;
end;
$$;
revoke all on function public.fn_catalogue_item_restate(uuid) from public, anon, authenticated;

/*
 * A version's stock_count from its counts: the most any open branch has, so
 * checkout's own checks (fn_line_variant, rpc_order_place_web) still hold;
 * the branch that gets the order is checked by fn_order_branch_pick. Null
 * when no open branch counts it. Under nexg.stock_quiet, so
 * tg_catalogue_variant_stock_back leaves the change alone.
 */
create function public.fn_catalogue_variant_restate(p_variant_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_prev text := coalesce(current_setting('nexg.stock_quiet', true), '');
  v_most integer;
begin
  select max(s.on_hand) into v_most
    from public.catalogue_stock s
    join public.merchant_branch b on b.id = s.branch_id and b.deleted_at is null
   where s.variant_id = p_variant_id;
  perform set_config('nexg.stock_quiet', 'on', true);
  update public.catalogue_variant
     set stock_count = v_most, updated_at = now()
   where id = p_variant_id and stock_count is distinct from v_most;
  perform set_config('nexg.stock_quiet', v_prev, true);
end;
$$;
revoke all on function public.fn_catalogue_variant_restate(uuid) from public, anon, authenticated;

/* A count belongs to one business: its branch, its product, and the product's own version. */
create function public.tg_catalogue_stock_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  /* A count moving (an order, a cancellation, a new figure) is checked when the row was made. */
  if tg_op = 'UPDATE'
     and (new.merchant_id, new.branch_id, new.item_id, new.variant_id)
         is not distinct from (old.merchant_id, old.branch_id, old.item_id, old.variant_id) then
    new.updated_at := now();
    return new;
  end if;
  if not exists (select 1 from public.merchant_branch b
                  where b.id = new.branch_id and b.merchant_id = new.merchant_id and b.deleted_at is null) then
    raise exception 'That branch is not one of this business''s branches.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.catalogue_item i
                  where i.id = new.item_id and i.merchant_id = new.merchant_id) then
    raise exception 'That product is not in this business''s catalogue.' using errcode = '22023';
  end if;
  if new.variant_id is not null then
    if not exists (select 1 from public.catalogue_variant v
                    where v.id = new.variant_id and v.item_id = new.item_id) then
      raise exception 'That version is not one of this product''s versions.' using errcode = '22023';
    end if;
  elsif exists (select 1 from public.catalogue_variant v
                 where v.item_id = new.item_id and v.archived_at is null) then
    raise exception 'This product has versions (sizes, colours and so on): count each version by its own code.'
      using errcode = '22023', hint = 'count_versions';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.tg_catalogue_stock_check() from public, anon, authenticated;

create trigger catalogue_stock_check
before insert or update on public.catalogue_stock
for each row execute function public.tg_catalogue_stock_check();

/*
 * What customers see follows every open branch's count: a product is sold out
 * (listed, greyed) once no branch that counts it has any, and a version's
 * stock_count is the most any branch has. Stopping every count gives the
 * switch back to the shop.
 */
create function public.tg_catalogue_stock_mirror()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    if old.variant_id is null then
      perform public.fn_catalogue_item_restate(old.item_id);
    else
      perform public.fn_catalogue_variant_restate(old.variant_id);
    end if;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    if new.variant_id is null then
      perform public.fn_catalogue_item_restate(new.item_id);
    else
      perform public.fn_catalogue_variant_restate(new.variant_id);
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.tg_catalogue_stock_mirror() from public, anon, authenticated;

create trigger catalogue_stock_mirror
after insert or update or delete on public.catalogue_stock
for each row execute function public.tg_catalogue_stock_mirror();

/* A branch closed (or opened again): its counts stop (or start) counting. */
create function public.tg_merchant_branch_stock_restate()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  x record;
begin
  for x in select distinct s.item_id, s.variant_id from public.catalogue_stock s where s.branch_id = new.id loop
    if x.variant_id is null then
      perform public.fn_catalogue_item_restate(x.item_id);
    else
      perform public.fn_catalogue_variant_restate(x.variant_id);
    end if;
  end loop;
  return null;
end;
$$;
revoke all on function public.tg_merchant_branch_stock_restate() from public, anon, authenticated;

create trigger merchant_branch_stock_restate
after update of deleted_at on public.merchant_branch
for each row
when (new.deleted_at is distinct from old.deleted_at)
execute function public.tg_merchant_branch_stock_restate();

/*
 * Something else changed a counted version's stock_count:
 *   * checkout taking an order, or a cancellation putting it back
 *     (rpc_order_place_web, tg_order_variant_restock): the change lands on
 *     the branch the order went to, which tg_order_item_take_stock or
 *     tg_order_item_stock_restock has just named in nexg.stock_branch;
 *   * the shop's versions editor: the main branch's count (or the only one);
 *     clearing it stops counting the version everywhere.
 * Then stock_count goes back to the most any branch has.
 */
create function public.tg_catalogue_variant_stock_back()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_branch uuid := nullif(current_setting('nexg.stock_branch', true), '')::uuid;
  v_row uuid;
begin
  if coalesce(current_setting('nexg.stock_quiet', true), '') = 'on' then
    return null;
  end if;
  if not exists (select 1 from public.catalogue_stock s where s.variant_id = new.id) then
    return null;
  end if;

  if v_branch is not null and new.stock_count is not null and old.stock_count is not null then
    update public.catalogue_stock s
       set on_hand = least(s.on_hand + (new.stock_count - old.stock_count), 10000000), updated_by = 'order'
     where s.branch_id = v_branch and s.variant_id = new.id
       and s.on_hand + (new.stock_count - old.stock_count) >= 0;
    if not found and exists (select 1 from public.catalogue_stock s
                              where s.branch_id = v_branch and s.variant_id = new.id) then
      raise exception 'Not enough of this version left at this branch. Lower the amount.'
        using hint = 'variant_sold_out';
    end if;
  elsif new.stock_count is null then
    delete from public.catalogue_stock s where s.variant_id = new.id;
    return null;
  else
    select s.id into v_row
      from public.catalogue_stock s
      join public.merchant_branch b on b.id = s.branch_id and b.deleted_at is null
     where s.variant_id = new.id
     order by b.is_primary desc, b.created_at
     limit 1;
    update public.catalogue_stock s
       set on_hand = least(new.stock_count, 10000000), updated_by = 'portal'
     where s.id = v_row and s.on_hand is distinct from least(new.stock_count, 10000000);
  end if;
  perform public.fn_catalogue_variant_restate(new.id);
  return null;
end;
$$;
revoke all on function public.tg_catalogue_variant_stock_back() from public, anon, authenticated;

create trigger catalogue_variant_stock_back
after update of stock_count on public.catalogue_variant
for each row
when (new.stock_count is distinct from old.stock_count)
execute function public.tg_catalogue_variant_stock_back();

/*
 * An order line takes from the count of the branch the order went to; the
 * last one can't be sold twice. A product with no versions is taken here. A
 * version is checked here and taken when checkout lowers its stock_count
 * (tg_catalogue_variant_stock_back, told the branch through nexg.stock_branch).
 */
create function public.tg_order_item_take_stock()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_branch uuid;
  v_counted boolean;
begin
  if new.catalogue_item_id is null or new.quantity is null then
    return null;
  end if;
  select o.branch_id into v_branch from public.order o where o.id = new.order_id;
  if v_branch is null then
    return null;
  end if;

  v_counted := exists (
    select 1 from public.catalogue_stock s
      join public.merchant_branch b on b.id = s.branch_id and b.deleted_at is null
     where s.item_id = new.catalogue_item_id and s.variant_id is not distinct from new.variant_id);

  if new.variant_id is not null then
    perform set_config('nexg.stock_branch', v_branch::text, true);
    if v_counted and not exists (
         select 1 from public.catalogue_stock s
          where s.branch_id = v_branch and s.variant_id = new.variant_id and s.on_hand >= new.quantity) then
      raise exception 'Not enough % (%) left. Lower the amount.', new.name, new.variant_label
        using hint = 'variant_sold_out';
    end if;
    return null;
  end if;

  update public.catalogue_stock s
     set on_hand = s.on_hand - new.quantity, updated_by = 'order'
   where s.branch_id = v_branch and s.item_id = new.catalogue_item_id and s.variant_id is null
     and s.on_hand >= new.quantity;
  if not found and v_counted then
    raise exception 'Not enough % left. Lower the amount.', new.name using hint = 'item_sold_out';
  end if;
  return null;
end;
$$;
revoke all on function public.tg_order_item_take_stock() from public, anon, authenticated;

create trigger order_item_take_stock
after insert on public.order_item
for each row execute function public.tg_order_item_take_stock();

/*
 * A cancelled order puts back what it took, at its own branch: a product with
 * no versions here; a version through tg_order_variant_restock (20270116000800),
 * which fires after this trigger (by name) and lands on the branch named here.
 */
create function public.tg_order_item_stock_restock()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.branch_id is null then
    return new;
  end if;
  perform set_config('nexg.stock_branch', new.branch_id::text, true);
  update public.catalogue_stock s
     set on_hand = least(s.on_hand + x.quantity, 10000000), updated_by = 'order'
    from (select oi.catalogue_item_id, sum(oi.quantity)::integer as quantity
            from public.order_item oi
           where oi.order_id = new.id and oi.variant_id is null and oi.catalogue_item_id is not null
           group by oi.catalogue_item_id) x
   where s.branch_id = new.branch_id and s.item_id = x.catalogue_item_id and s.variant_id is null;
  return new;
end;
$$;
revoke all on function public.tg_order_item_stock_restock() from public, anon, authenticated;

create trigger order_item_stock_restock
after update of stage on public.order
for each row
when (new.stage = 'cancelled' and old.stage is distinct from 'cancelled')
execute function public.tg_order_item_stock_restock();

/* Checkout: fn_web_order_quote from 20270130009000 (its latest), the branch now
   the nearest that has the whole basket (fn_order_branch_pick). */
create or replace function public.fn_web_order_quote(p_payload jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_merchant uuid := nullif(p_payload ->> 'merchant_id', '')::uuid;
  v_method text := coalesce(nullif(p_payload ->> 'payment_method', ''), 'card');
  m public.merchant;
  v_branch uuid;
  v_from extensions.geography;
  v_point extensions.geography;
  v_zone jsonb := null;
  v_distance jsonb;
  v_band smallint := 1;
  v_located boolean := false;
  v_wanted integer;
  v_found integer;
  v_lines jsonb;
  v_subtotal bigint;
  v_price jsonb;
  v_cash bigint;
  v_total bigint;
  v_problem text;
  v_digital boolean := false;
  v_delivery bigint;
  v_needs_id boolean := false;
  v_fulfilment text := coalesce(nullif(p_payload ->> 'fulfilment', ''), 'delivery');
  v_when timestamptz;
  v_refusal text;
  v_near extensions.geography;
begin
  if v_merchant is null then
    return jsonb_build_object('ok', false, 'message', 'Which merchant is this basket for?');
  end if;

  select * into m from public.merchant where id = v_merchant;
  if not found or m.status <> 'live' then
    return jsonb_build_object('ok', false, 'message', 'This merchant is not taking orders.');
  end if;
  if m.accepting_orders is false then
    return jsonb_build_object('ok', false, 'message', m.trading_name || ' is not taking orders right now.');
  end if;

  if v_fulfilment not in ('delivery', 'pickup') then
    return jsonb_build_object('ok', false, 'message', 'Choose delivery or pickup.');
  end if;

  begin
    v_when := nullif(p_payload ->> 'scheduled_for', '')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then
    return jsonb_build_object('ok', false, 'message', 'Choose a time for the order.');
  end;

  /* Open now, or open at the time it is wanted. */
  if v_when is null then
    if not public.fn_merchant_open_for_orders(m.id, now()) then
      return jsonb_build_object('ok', false, 'message', m.trading_name || ' is closed right now.');
    end if;
  else
    v_refusal := public.fn_order_schedule_refusal(m.id, v_when);
    if v_refusal is not null then
      return jsonb_build_object('ok', false, 'message', v_refusal);
    end if;
  end if;

  if v_method not in ('card', 'mpesa_stk', 'bank_transfer', 'cash_on_delivery') then
    return jsonb_build_object('ok', false, 'message', 'Choose how you would like to pay.');
  end if;

  v_wanted := coalesce(jsonb_array_length(p_payload -> 'items'), 0);
  if v_wanted = 0 then
    return jsonb_build_object('ok', false, 'message', 'Your basket is empty.');
  end if;
  if v_wanted > 60 then
    return jsonb_build_object('ok', false, 'message', 'That is a lot for one order. Split it in two.');
  end if;

  if exists (
       select 1
         from jsonb_to_recordset(p_payload -> 'items') as q(catalogue_item_id uuid)
         join public.catalogue_item i
           on i.id = q.catalogue_item_id and i.merchant_id = v_merchant
        where coalesce(i.age_restricted, false))
     and not public.fn_merchant_liquor_licensed(v_merchant) then
    return jsonb_build_object('ok', false,
      'message', m.trading_name || ' cannot sell age-restricted items on NexG yet. Remove them to continue.');
  end if;

  /* Bookable items are booked, not put in a basket. */
  if exists (
       select 1
         from jsonb_to_recordset(p_payload -> 'items') as q(catalogue_item_id uuid)
         join public.catalogue_item i
           on i.id = q.catalogue_item_id and i.merchant_id = v_merchant
        where i.kind <> 'buy') then
    return jsonb_build_object('ok', false,
      'message', 'Something in your basket is booked rather than bought. Book it on its own page.');
  end if;

  /* Choices and amounts, line by line, with a message for the first that is wrong. */
  select coalesce(
           (select i.name || ' is sold out.'
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
             where i.available and i.sold_out
             order by l.n limit 1),
           (select case when i.message_label is null then i.name || ' does not take a message.'
                        else 'Keep the message for ' || i.name || ' to ' || i.message_max_length || ' characters.' end
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
             where nullif(trim(l.line ->> 'message'), '') is not null
               and (i.message_label is null
                    or char_length(trim(l.line ->> 'message')) > i.message_max_length)
             order by l.n limit 1),
           (select lv.v ->> 'message'
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
              cross join lateral (select public.fn_line_variant(i.id, l.line ->> 'variant_id') as v) lv
             where not (lv.v ->> 'ok')::boolean
             order by l.n limit 1),
           (select 'Only ' || (lv.v ->> 'stock_count') || ' left of ' || i.name || ' (' || (lv.v ->> 'label') || ').'
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
              cross join lateral (select public.fn_line_variant(i.id, l.line ->> 'variant_id') as v) lv
             where (lv.v ->> 'stock_count') is not null
               and (l.line ->> 'quantity') ~ '^[0-9]+$'
               and (l.line ->> 'quantity')::integer > (lv.v ->> 'stock_count')::integer
             order by l.n limit 1),
           (select ln.opts ->> 'message'
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
              cross join lateral (select public.fn_line_options(i.id, l.line -> 'options') as opts) ln
             where not (ln.opts ->> 'ok')::boolean
             order by l.n limit 1),
           (select 'You can buy ' || i.name || ' from ' || i.unit_min || ' to '
                   || coalesce(i.unit_max::text, 'any amount') || ' ' || coalesce(i.unit_label, '') || '.'
              from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
              join public.catalogue_item i
                on i.id = nullif(l.line ->> 'catalogue_item_id', '')::uuid and i.merchant_id = v_merchant
             where (l.line ->> 'quantity') ~ '^[0-9]+$'
               and ((i.unit_min is not null and (l.line ->> 'quantity')::numeric * i.unit_step < i.unit_min)
                 or (i.unit_max is not null and (l.line ->> 'quantity')::numeric * i.unit_step > i.unit_max))
             order by l.n limit 1))
    into v_problem;
  if v_problem is not null then
    return jsonb_build_object('ok', false, 'message', v_problem);
  end if;

  /* Each line is priced from the catalogue row, at the running promotion's
     price when there is one, for one step of its unit, plus the options
     chosen. A line that is not this merchant's, not on sale, or not priced
     is refused rather than quietly dropped. */
  select
    jsonb_agg(jsonb_build_object(
      'catalogue_item_id', i.id,
      'name', i.name,
      'quantity', q.quantity,
      'unit_price_cents', round(pp.price_kes::numeric * 100 * i.unit_step)::bigint
                          + (ln.opts ->> 'extra_cents')::bigint,
      'list_price_cents', round(coalesce((lv.v ->> 'price_kes')::numeric, i.price_kes::numeric) * 100 * i.unit_step)::bigint
                          + (ln.opts ->> 'extra_cents')::bigint,
      'promotion_id', pp.promotion_id,
      'line_total_cents', (round(pp.price_kes::numeric * 100 * i.unit_step)::bigint
                           + (ln.opts ->> 'extra_cents')::bigint) * q.quantity,
      'options', ln.opts -> 'chosen',
      'variant_id', lv.v ->> 'variant_id',
      'variant_label', lv.v ->> 'label',
      'sold_by', i.sold_by,
      'unit_label', i.unit_label,
      'unit_step', i.unit_step,
      'price_is_estimate', i.price_is_estimate,
      'note', nullif(trim(q.note), ''),
      'message', nullif(trim(q.message), ''),
      'age_restricted', i.age_restricted) order by q.n),
    coalesce(sum((round(pp.price_kes::numeric * 100 * i.unit_step)::bigint
                  + (ln.opts ->> 'extra_cents')::bigint) * q.quantity), 0),
    count(*)
  into v_lines, v_subtotal, v_found
  from jsonb_array_elements(p_payload -> 'items') with ordinality as l(line, n)
  cross join lateral (select nullif(l.line ->> 'catalogue_item_id', '')::uuid as catalogue_item_id,
                             case when (l.line ->> 'quantity') ~ '^[0-9]+$'
                                  then (l.line ->> 'quantity')::integer end as quantity,
                             l.line ->> 'note' as note, l.line ->> 'message' as message, l.n) q
  join public.catalogue_item i
    on i.id = q.catalogue_item_id
   and i.merchant_id = v_merchant
   and i.available
   and not i.sold_out
  cross join lateral (select public.fn_line_variant(i.id, l.line ->> 'variant_id') as v) lv
  cross join lateral public.fn_item_promo_price(
    i.id, i.merchant_id, coalesce((lv.v ->> 'price_kes')::integer, i.price_kes)) pp
  cross join lateral (select public.fn_line_options(i.id, l.line -> 'options') as opts) ln
  where q.quantity between 1 and 50
    and (lv.v ->> 'ok')::boolean
    and coalesce((lv.v ->> 'price_kes')::integer, i.price_kes) is not null;

  if v_found is distinct from v_wanted then
    return jsonb_build_object('ok', false,
      'message', 'Something in your basket is no longer available. Review it and try again.');
  end if;

  /* The shop's minimum, on the items after offers, before fees. */
  if m.min_order_kes is not null and v_subtotal < m.min_order_kes::bigint * 100 then
    return jsonb_build_object('ok', false,
      'message', m.trading_name || ' takes orders from KES ' || to_char(m.min_order_kes, 'FM999,999,999')
                 || '. Add KES ' || to_char(ceil((m.min_order_kes::bigint * 100 - v_subtotal) / 100.0), 'FM999,999,999')
                 || ' more.',
      'min_order_kes', m.min_order_kes);
  end if;

  /* An item that needs the buyer's ID (an eSIM): a passport or national ID. */
  v_needs_id := exists (
    select 1 from jsonb_array_elements(p_payload -> 'items') l
      join public.catalogue_item i on i.id = nullif(l ->> 'catalogue_item_id', '')::uuid
     where i.requires_buyer_id);
  if v_needs_id and not public.fn_buyer_id_ok(p_payload -> 'buyer_id') then
    return jsonb_build_object('ok', false, 'needs_buyer_id', true,
      'message', 'This order needs the buyer''s passport (with its country) or national ID, and their full name.');
  end if;

  /* Every line delivered as a code: no location, no rider, no delivery fee. */
  v_digital := not exists (
    select 1 from jsonb_array_elements(p_payload -> 'items') l
      join public.catalogue_item i on i.id = nullif(l ->> 'catalogue_item_id', '')::uuid
     where not i.digital);
  /* A basket of codes is delivered in the app, whatever was asked for. */
  if v_digital then
    v_fulfilment := 'digital';
  end if;

  /* The nearest open branch that has the whole basket, from where the
     customer is (delivery or pickup); the primary branch first without one. */
  if nullif(p_payload ->> 'lat', '') is not null and nullif(p_payload ->> 'lng', '') is not null then
    begin
      v_near := extensions.st_setsrid(extensions.st_makepoint(
        (p_payload ->> 'lng')::float, (p_payload ->> 'lat')::float), 4326)::extensions.geography;
    exception when invalid_text_representation then
      v_near := null;
    end;
  end if;
  v_branch := public.fn_order_branch_pick(v_merchant, v_near, v_lines);
  if v_branch is null and exists (
       select 1 from public.merchant_branch b where b.merchant_id = v_merchant and b.deleted_at is null) then
    return jsonb_build_object('ok', false, 'message', public.fn_order_branch_short(v_merchant, v_lines));
  end if;
  select b.location into v_from from public.merchant_branch b where b.id = v_branch;

  /* Collected at the shop, or delivered as codes: nowhere to deliver to, so no zone and no band. */
  if v_fulfilment = 'delivery' and p_payload ? 'lat' and p_payload ? 'lng'
     and nullif(p_payload ->> 'lat', '') is not null
     and nullif(p_payload ->> 'lng', '') is not null then
    v_point := extensions.st_setsrid(extensions.st_makepoint(
      (p_payload ->> 'lng')::float, (p_payload ->> 'lat')::float), 4326)::extensions.geography;
    v_zone := public.fn_zone_serviceable(v_point);
    if not coalesce((v_zone ->> 'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'message', v_zone ->> 'reason');
    end if;
    v_located := true;

    if v_from is not null then
      v_distance := public.fn_delivery_band(m.city_id, v_from, v_point);
      if not (v_distance ->> 'ok')::boolean then
        return jsonb_build_object('ok', false, 'message', v_distance ->> 'message');
      end if;
      v_band := (v_distance ->> 'band')::smallint;
    else
      select coalesce(z.delivery_band, 1::smallint) into v_band
        from public.zone z where z.id = nullif(v_zone ->> 'zone_id', '')::uuid;
      v_band := coalesce(v_band, 1::smallint);
    end if;
  end if;

  v_price := public.fn_price_order(m.city_id, m.category::text, v_subtotal, v_band, now(), m.id);
  if not (v_price ->> 'ok')::boolean then
    return jsonb_build_object('ok', false, 'message', v_price ->> 'message');
  end if;

  v_cash := case when v_method = 'cash_on_delivery'
                 then (v_price ->> 'cash_handling_cents')::bigint else 0 end;
  v_delivery := case when v_fulfilment = 'delivery' then (v_price ->> 'delivery_fee_cents')::bigint else 0 end;

  v_total := (v_price ->> 'subtotal_cents')::bigint
           + v_delivery
           + (v_price ->> 'service_fee_cents')::bigint
           + (v_price ->> 'small_basket_fee_cents')::bigint
           + v_cash;

  if v_method = 'cash_on_delivery' then
    if not m.pay_on_delivery then
      return jsonb_build_object('ok', false,
        'message', m.trading_name || ' does not take payment on delivery. Pay online instead.');
    end if;
    if m.pay_on_delivery_cap_kes is not null and v_total > m.pay_on_delivery_cap_kes::bigint * 100 then
      return jsonb_build_object('ok', false,
        'message', 'Payment on delivery is limited to KES ' || m.pay_on_delivery_cap_kes
          || ' for this merchant. Pay online for a larger order.');
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'merchant_id', m.id,
    'merchant_name', m.trading_name,
    'city_id', m.city_id,
    'branch_id', v_branch,
    'zone_id', case when v_zone is null then null else nullif(v_zone ->> 'zone_id', '') end,
    'located', v_located,
    'payment_method', v_method,
    'lines', v_lines,
    'subtotal_cents', (v_price ->> 'subtotal_cents')::bigint,
    'list_subtotal_cents', (select coalesce(sum((l ->> 'list_price_cents')::bigint * (l ->> 'quantity')::bigint), 0)
                              from jsonb_array_elements(v_lines) l),
    'delivery_fee_cents', v_delivery,
    'fulfilment', v_fulfilment,
    'scheduled_for', v_when,
    'needs_buyer_id', v_needs_id,
    'service_fee_cents', (v_price ->> 'service_fee_cents')::bigint,
    'small_basket_fee_cents', (v_price ->> 'small_basket_fee_cents')::bigint,
    'cash_handling_cents', v_cash,
    'total_cents', v_total,
    'commission_pct', (v_price ->> 'commission_pct')::numeric,
    'commission_cents', (v_price ->> 'commission_cents')::bigint,
    'pricing_version_ids', v_price -> 'pricing_version_ids',
    'has_age_restricted', exists (
      select 1 from jsonb_array_elements(v_lines) l where (l ->> 'age_restricted')::boolean),
    'has_estimated_prices', exists (
      select 1 from jsonb_array_elements(v_lines) l where (l ->> 'price_is_estimate')::boolean),
    'currency', 'KES');
end;
$$;

/* The portal: an owner or manager sets a branch's count, or stops counting (p_on_hand null). */
create function public.rpc_merchant_stock_set(
  p_branch_id uuid,
  p_item_id uuid,
  p_variant_id uuid default null,
  p_on_hand integer default null
)
returns jsonb
language plpgsql security definer set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_merchant uuid;
  v_before integer;
begin
  select i.merchant_id into v_merchant from public.catalogue_item i where i.id = p_item_id;
  if v_merchant is null or not exists (
       select 1 from public.merchant_user mu
        where mu.merchant_id = v_merchant and mu.user_id = (select auth.uid())
          and mu.role in ('owner', 'manager')) then
    raise exception 'Only the business''s owner or a manager can change stock.' using errcode = '42501';
  end if;
  if p_on_hand is not null and p_on_hand not between 0 and 10000000 then
    raise exception 'Stock is a whole number from 0.' using errcode = '22023';
  end if;

  select s.on_hand into v_before from public.catalogue_stock s
   where s.branch_id = p_branch_id and s.item_id = p_item_id
     and s.variant_id is not distinct from p_variant_id
   for update;

  if p_on_hand is null then
    delete from public.catalogue_stock s
     where s.branch_id = p_branch_id and s.item_id = p_item_id
       and s.variant_id is not distinct from p_variant_id;
  elsif v_before is null then
    insert into public.catalogue_stock (merchant_id, branch_id, item_id, variant_id, on_hand, updated_by)
    values (v_merchant, p_branch_id, p_item_id, p_variant_id, p_on_hand, 'portal');
  else
    update public.catalogue_stock s set on_hand = p_on_hand, updated_by = 'portal'
     where s.branch_id = p_branch_id and s.item_id = p_item_id
       and s.variant_id is not distinct from p_variant_id;
  end if;

  perform audit.log(
    p_actor_type => 'merchant_user', p_actor_id => (select auth.uid()),
    p_module => 'settings', p_action => 'catalogue.stock_set',
    p_target_type => 'catalogue_item', p_target_id => p_item_id,
    p_before => jsonb_build_object('on_hand', v_before),
    p_after => jsonb_build_object('on_hand', p_on_hand, 'branch_id', p_branch_id,
      'variant_id', p_variant_id, 'merchant_id', v_merchant));

  return jsonb_build_object('ok', true, 'on_hand', p_on_hand);
end;
$$;
revoke all on function public.rpc_merchant_stock_set(uuid, uuid, uuid, integer) from public, anon;
grant execute on function public.rpc_merchant_stock_set(uuid, uuid, uuid, integer) to authenticated;

-- ═══════════════════════════════════════════════════════════════ 3. keys for one branch

alter table public.api_key
  add column branch_id uuid references public.merchant_branch (id) on delete cascade;
alter table public.api_key add constraint api_key_branch_needs_merchant
  check (branch_id is null or merchant_id is not null);
comment on column public.api_key.branch_id is
  'A key for one branch: it reads and steps that branch''s orders and sends that branch''s stock only. Null: the whole business.';
create index api_key_branch on public.api_key (branch_id) where branch_id is not null;

create function public.tg_api_key_branch_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.branch_id is not null and not exists (
       select 1 from public.merchant_branch b
        where b.id = new.branch_id and b.merchant_id = new.merchant_id) then
    raise exception 'That branch is not one of this business''s branches.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.tg_api_key_branch_check() from public, anon, authenticated;

create trigger api_key_branch_check
before insert or update of branch_id, merchant_id on public.api_key
for each row execute function public.tg_api_key_branch_check();

-- The answer gains a column, which Postgres treats as a new function.
drop function public.fn_api_key_lookup(text);

create function public.fn_api_key_lookup(p_raw_key text)
returns table (
  key_id uuid,
  merchant_id uuid,
  scopes public.api_credential_scope[],
  rate_limit integer,
  environment text,
  branch_id uuid
)
language sql stable security definer set search_path = ''
set statement_timeout = '5s'
as $$
  select k.id, k.merchant_id, k.scopes, least(k.rate_limit, 600), k.environment, k.branch_id
  from public.api_key k
  where k.key_hash = case when octet_length(p_raw_key) between 1 and 256
      then encode(sha256(convert_to(p_raw_key, 'UTF8')), 'hex') else null end
    and k.state = 'active' and (k.expires_at is null or k.expires_at > now())
    and (k.merchant_id is null or authz.merchant_workspace_operations_allowed(k.merchant_id))
    -- A key for a branch that has since been deleted answers like a revoked one.
    and (k.branch_id is null or exists (
      select 1 from public.merchant_branch b where b.id = k.branch_id and b.deleted_at is null))
    and (
      not (k.scopes && array['internal_read','internal_write']::public.api_credential_scope[])
      or exists (
        select 1 from public.staff_user su
        join public.role_grant rg on rg.staff_user_id = su.id
        join public.role r on r.id = rg.role_id
        where su.id = k.created_by and su.status = 'active'
          and r.key = 'super_admin' and rg.city_id is null and rg.revoked_at is null
          and (rg.expires_at is null or rg.expires_at > now())
      )
    )
$$;
revoke all on function public.fn_api_key_lookup(text) from public;
grant execute on function public.fn_api_key_lookup(text) to anon, authenticated, service_role;

-- A new argument is a new signature: the 7-argument function goes, so a named call cannot be ambiguous.
drop function public.fn_api_key_issue(uuid, public.api_credential_scope[], integer, timestamptz, uuid, uuid, text);

create function public.fn_api_key_issue(
  p_merchant_id uuid default null,
  p_scopes public.api_credential_scope[] default '{public_read}',
  p_rate_limit integer default 60,
  p_expires_at timestamptz default null,
  p_created_by uuid default null,
  p_created_by_user uuid default null,
  p_environment text default 'live',
  p_branch_id uuid default null
)
returns table (raw_key text, key_id uuid, key_prefix text)
language plpgsql security definer set search_path = ''
set statement_timeout = '5s'
as $$
declare
  v_user uuid := auth.uid();
  v_staff uuid := authz.staff_id();
  v_city uuid;
  v_owner boolean := false;
  v_manager boolean := false;
  v_internal boolean := false;
  v_raw text;
  v_prefix text;
  v_id uuid;
begin
  perform authz.require_merchant_application_session();
  if v_user is null
    or (p_created_by_user is not null and p_created_by_user is distinct from v_user)
    or (p_created_by is not null and p_created_by is distinct from v_staff) then
    raise exception 'Not allowed to issue this credential.' using errcode = '42501';
  end if;
  if p_scopes is null or cardinality(p_scopes) not between 1 and 5
    or array_position(p_scopes, null) is not null
    or p_rate_limit is null or p_rate_limit not between 10 and 600
    or (p_expires_at is not null and (p_expires_at <= now() or p_expires_at > now() + interval '366 days'))
    or p_environment is null or p_environment not in ('live', 'test') then
    raise exception 'Invalid credential policy.' using errcode = '22023';
  end if;

  -- Internal issuance requires a current global super-admin grant. A city
  -- grant or caller-supplied staff id cannot widen authority.
  select exists (
    select 1 from public.role_grant rg join public.role r on r.id = rg.role_id
    where rg.staff_user_id = v_staff and r.key = 'super_admin'
      and rg.city_id is null and rg.revoked_at is null
      and (rg.expires_at is null or rg.expires_at > now())
  ) into v_internal;
  if p_scopes && array['internal_read','internal_write']::public.api_credential_scope[]
    and not v_internal then
    raise exception 'Internal credentials require global administration.' using errcode = '42501';
  end if;
  -- A test key is for building against the API, never for NexG's own systems.
  if p_environment = 'test'
    and p_scopes && array['internal_read','internal_write']::public.api_credential_scope[] then
    raise exception 'A test key cannot carry internal scopes.' using errcode = '22023';
  end if;

  if p_merchant_id is not null then
    select m.city_id into v_city from public.merchant m where m.id = p_merchant_id;
    if not found then
      raise exception 'Not allowed to issue this credential.' using errcode = '42501';
    end if;
    select exists (
      select 1 from public.merchant_user mu where mu.merchant_id = p_merchant_id
        and mu.user_id = v_user and mu.role = 'owner'
    ) into v_owner;
    select exists (
      select 1 from public.role_grant rg join public.role r on r.id = rg.role_id
      where rg.staff_user_id = v_staff and r.key in ('super_admin','merchant_ops')
        and (rg.city_id is null or rg.city_id = v_city)
        and rg.revoked_at is null and (rg.expires_at is null or rg.expires_at > now())
    ) into v_manager;
    if not (v_owner or v_manager) then
      raise exception 'Not allowed to issue this credential.' using errcode = '42501';
    end if;
    -- NexG confirms each connection before a live key may change anything
    -- (owner, 7 Dec 2026): an owner's live key carries merchant_write only once
    -- api_live_access says confirmed. NexG staff issuing a key is NexG confirming.
    if p_environment = 'live' and 'merchant_write' = any (p_scopes) and not v_manager
       and not exists (select 1 from public.api_live_access a
                        where a.merchant_id = p_merchant_id and a.state = 'confirmed') then
      raise exception 'NexG confirms your connection before a live key can make changes. Ask NexG to go live in your merchant portal: Settings, API and webhooks.'
        using errcode = '42501', hint = 'live_access_required';
    end if;
    -- A key for one branch: one of this business's branches that is still open.
    if p_branch_id is not null and not exists (
         select 1 from public.merchant_branch b
          where b.id = p_branch_id and b.merchant_id = p_merchant_id and b.deleted_at is null) then
      raise exception 'That branch is not one of this business''s branches.' using errcode = '22023';
    end if;
  elsif p_branch_id is not null then
    raise exception 'A branch key needs its business.' using errcode = '22023';
  elsif p_scopes && array['merchant_read','merchant_write','catalogue_write']::public.api_credential_scope[] then
    raise exception 'Merchant scopes require a merchant.' using errcode = '22023';
  end if;

  -- Two built-in cryptographic UUIDs provide 244 random bits without relying
  -- on the installation schema of the optional pgcrypto extension. A test
  -- key says so in its first characters, and in the prefix people see.
  v_raw := case when p_environment = 'test' then 'nexg_test_' else '' end
    || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  v_prefix := left(v_raw, case when p_environment = 'test' then 14 else 8 end);
  insert into public.api_key (
    merchant_id, key_hash, key_prefix, scopes, rate_limit,
    expires_at, created_by, created_by_user, environment, branch_id
  ) values (
    p_merchant_id, encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'), v_prefix,
    p_scopes, p_rate_limit, p_expires_at, v_staff, v_user, p_environment, p_branch_id
  ) returning id into v_id;
  perform audit.log(
    p_actor_type => case when v_staff is null then 'merchant_user'::public.actor_type else 'staff'::public.actor_type end,
    p_actor_id => coalesce(v_staff, v_user), p_module => 'api', p_action => 'api.key_issued',
    p_target_type => 'api_key', p_target_id => v_id,
    p_after => jsonb_build_object('merchant_id', p_merchant_id, 'scopes', p_scopes,
      'rate_limit', p_rate_limit, 'environment', p_environment, 'branch_id', p_branch_id)
  );
  return query select v_raw, v_id, v_prefix;
end;
$$;

revoke all on function public.fn_api_key_issue(uuid, public.api_credential_scope[], integer, timestamptz, uuid, uuid, text, uuid) from public, anon;
grant execute on function public.fn_api_key_issue(uuid, public.api_credential_scope[], integer, timestamptz, uuid, uuid, text, uuid) to authenticated, service_role;

-- As in 20270390000100, with a branch key reading its own branch's orders only.
create or replace function public.rpc_order_read_api(
  p_api_key text,
  p_order_id uuid default null,
  p_limit integer default 25,
  p_cursor_created_at timestamptz default null,
  p_cursor_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
  v_limit integer := least(greatest(coalesce(p_limit, 25), 1), 100);
  v_has_cursor boolean := p_cursor_created_at is not null and p_cursor_id is not null;
  v_items jsonb;
  v_found integer;
  v_last jsonb;
begin
  -- The credential: the key decides the merchant, and only merchant_read reads.
  select k.* into v_key
  from public.api_key k
  where k.key_hash = encode(sha256(convert_to(p_api_key, 'UTF8')), 'hex')
    and k.state = 'active'
    and (k.expires_at is null or k.expires_at > now());

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if v_key.environment <> 'live' then
    raise exception 'A test key reads test bookings, never real orders.' using errcode = '42501';
  end if;

  if not ('merchant_read'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot read a merchant''s orders.' using errcode = '42501';
  end if;

  if v_key.merchant_id is null
     or not exists (select 1 from public.merchant m where m.id = v_key.merchant_id) then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  /*
   * One order, or a page of them, through the same shape builder, so a
   * single order and a list item are the same object. A page fetches one
   * row more than it returns; that row only says there is a next page.
   */
  with page as (
    select
      o.id,
      o.reference,
      o.stage,
      o.payment_method,
      o.payment_status,
      o.currency,
      o.total_cents,
      o.scheduled_for,
      o.dropoff_label,
      o.created_at,
      o.delivery_context,
      -- An API booking answers the quantity it was booked with; its line
      -- may say 1 for a flat service. Other orders count their lines.
      coalesce(
        case when o.channel = 'api' then (o.delivery_context ->> 'quantity')::integer end,
        i.quantity, 1
      ) as quantity,
      row_number() over (order by o.created_at desc, o.id desc) as n
    from public.order o
    left join lateral (
      select sum(oi.quantity) as quantity
      from public.order_item oi
      where oi.order_id = o.id and oi.removed_at is null
    ) i on true
    where o.merchant_id = v_key.merchant_id
      and (v_key.branch_id is null or o.branch_id = v_key.branch_id)
      and (
        (p_order_id is not null and o.id = p_order_id)
        or (
          p_order_id is null
          and (not v_has_cursor or (o.created_at, o.id) < (p_cursor_created_at, p_cursor_id))
        )
      )
    order by o.created_at desc, o.id desc
    limit case when p_order_id is not null then 1 else v_limit + 1 end
  )
  select
    coalesce(
      jsonb_agg(
        public.fn_api_order_object(p.id) order by p.n
      ) filter (where p.n <= v_limit),
      '[]'::jsonb
    ),
    count(*)
  into v_items, v_found
  from page p;

  if p_order_id is not null then
    if v_found = 0 then
      raise exception 'That order does not exist.' using errcode = '22023';
    end if;
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  if v_found <= v_limit then
    return jsonb_build_object('ok', true, 'items', v_items, 'next_cursor', null);
  end if;

  -- The next page starts after the last order kept on this one.
  v_last := v_items -> (v_limit - 1);
  return jsonb_build_object(
    'ok', true,
    'items', v_items,
    'next_cursor', jsonb_build_object(
      'created_at', v_last -> 'created_at',
      'id', v_last -> 'order_id'
    )
  );
end;
$$;

-- As in 20270390000100, with a branch key stepping its own branch's orders only.
create or replace function public.rpc_order_step_api(
  p_api_key text,
  p_order_id uuid,
  p_step text,
  p_reason text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
set lock_timeout = '2s'
as $$
declare
  v_key public.api_key;
  o public.order;
  v_from text;
  v_label text;
  v_audit jsonb;
  v_result jsonb;
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;
  if not ('merchant_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot change orders: it needs merchant_write.' using errcode = '42501';
  end if;
  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;
  if v_key.environment <> 'live' then
    raise exception 'Test keys have no customer orders yet. Start, ready and decline work with a live key.'
      using errcode = '42501';
  end if;
  if p_step not in ('start', 'ready', 'decline') then
    raise exception 'The step is start, ready or decline.' using errcode = '22023';
  end if;

  /* Only this merchant's customer orders: its own API bookings are NexG's to carry. */
  select * into o from public.order
   where id = p_order_id and merchant_id = v_key.merchant_id and channel <> 'api'
     and (v_key.branch_id is null or branch_id = v_key.branch_id);
  if not found then
    raise exception 'Order not found.' using errcode = 'P0002';
  end if;
  v_from := public.fn_api_booking_status(o.stage::text);

  v_label := 'API key ' || v_key.key_prefix;
  v_audit := jsonb_build_object('channel', 'api', 'api_key_id', v_key.id,
                                'key_prefix', v_key.key_prefix);

  if p_step = 'decline' then
    v_result := public.fn_order_merchant_decline(
      o.id, p_reason, p_note, 'system', null, v_label, v_audit);
  else
    v_result := public.fn_order_merchant_step(o.id, p_step, 'system', null, v_label, v_audit);
  end if;

  return jsonb_build_object(
    'ok', true,
    'changed', coalesce((v_result ->> 'already')::boolean, false) = false,
    'order', public.fn_api_order_object(o.id),
    'previous_status', v_from,
    'refund_cents', coalesce((v_result ->> 'refund_cents')::bigint, 0),
    'rider_search', (v_result ->> 'rider_search')::boolean);
end;
$$;

-- As in 20270302000100, with a branch key cancelling its own branch's bookings only.
create or replace function public.rpc_order_cancel_api(
  p_api_key text,
  p_order_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '5s'
set lock_timeout = '2s'
as $$
declare
  v_key public.api_key;
  o public.order;
  t public.api_test_order;
  v_from text;
  v_note text := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;
  if not ('merchant_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot cancel bookings: it needs merchant_write.' using errcode = '42501';
  end if;
  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  /* A test key: the sandbox booking, never a real order. */
  if v_key.environment = 'test' then
    select * into t from public.api_test_order
     where id = p_order_id and merchant_id = v_key.merchant_id
       for update;
    if not found then
      raise exception 'That order does not exist.' using errcode = 'P0002';
    end if;

    v_from := public.fn_api_booking_status(t.stage);
    if v_from = 'cancelled' then
      return jsonb_build_object('ok', true, 'cancelled', false,
        'order', public.fn_api_test_order_object(t.id), 'previous_status', v_from);
    end if;
    if t.rider_assigned_at is not null or v_from in ('in_progress', 'completed') then
      raise exception 'A test rider has this booking, so it can no longer be cancelled through the API. In the sandbox, move it on instead.'
        using errcode = 'P0004';
    end if;

    return jsonb_build_object('ok', true, 'cancelled', true)
      || public.fn_api_test_order_move(t.id, v_key.merchant_id, 'cancelled');
  end if;

  /* A live key: the real order, booked through the API by this merchant. */
  select * into o from public.order
   where id = p_order_id and merchant_id = v_key.merchant_id and channel = 'api'
     and (v_key.branch_id is null or branch_id = v_key.branch_id)
     for update;
  if not found then
    raise exception 'That order does not exist.' using errcode = 'P0002';
  end if;

  v_from := public.fn_api_booking_status(o.stage::text);
  if o.stage = 'cancelled' then
    return jsonb_build_object('ok', true, 'cancelled', false,
      'order', public.fn_api_order_object(o.id), 'previous_status', v_from);
  end if;
  if v_from in ('in_progress', 'completed') then
    raise exception 'This booking is already %, so it can no longer be cancelled.', replace(v_from, '_', ' ')
      using errcode = 'P0004';
  end if;
  if exists (select 1 from dispatch.job j
              where j.order_id = o.id and j.assigned_rider_id is not null
                and j.state not in ('cancelled')) then
    raise exception 'A rider has taken this booking, so it can no longer be cancelled through the API. Contact NexG support.'
      using errcode = 'P0004';
  end if;
  if o.payment_status in ('paid', 'collected', 'partially_refunded', 'refunded')
     or exists (select 1 from public.payment p where p.order_id = o.id and p.state = 'paid') then
    raise exception 'This booking has been paid, so NexG support cancels it and refunds you.'
      using errcode = 'P0004';
  end if;

  update public.payment
     set state = 'abandoned', updated_at = now(),
         failure_reason = coalesce(failure_reason, 'cancelled by the merchant through the API')
   where order_id = o.id and state in ('pending', 'authorised', 'failed');

  update public.order
     set stage = 'cancelled', cancelled_at = now(), cancel_reason_code = 'merchant_api',
         cancel_note = coalesce(v_note, 'Cancelled by the merchant through the API before a rider was assigned.')
   where id = o.id;

  update dispatch.job
     set state = 'cancelled', ended_at = now(), end_reason = 'merchant_cancelled'
   where order_id = o.id and state not in ('completed', 'cancelled');
  update dispatch.offer set outcome = 'withdrawn', responded_at = now()
   where outcome = 'pending'
     and job_id in (select id from dispatch.job where order_id = o.id);

  insert into public.order_event (order_id, kind, title, detail, actor_type, actor_label, payload)
  values (o.id, 'api_cancelled', 'Cancelled through the API',
          coalesce(v_note, 'The merchant cancelled before a rider was assigned. Nothing is charged.'),
          'system', 'API key ' || v_key.key_prefix,
          jsonb_build_object('channel', 'api', 'api_key_id', v_key.id));

  perform audit.log(
    p_actor_type => 'system', p_module => 'orders',
    p_action => 'order.api_cancelled',
    p_target_type => 'order', p_target_id => o.id, p_target_label => o.reference,
    p_city_id => o.city_id, p_reason => v_note,
    p_after => jsonb_build_object('merchant_id', o.merchant_id, 'api_key_id', v_key.id,
      'key_prefix', v_key.key_prefix, 'previous_status', v_from));

  return jsonb_build_object('ok', true, 'cancelled', true,
    'order', public.fn_api_order_object(o.id), 'previous_status', v_from);
end;
$$;

-- As in 20270302000200, with a branch key's bookings made from its branch.
create or replace function public.rpc_order_place_api(
  p_api_key text,
  p_idempotency_key text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
  v_service public.api_service;
  v_merchant public.merchant;
  v_branch uuid;
  v_quantity integer;
  v_pickup_label text;
  v_dropoff_label text;
  v_pickup_point extensions.geography;
  v_dropoff_point extensions.geography;
  v_when timestamptz;
  v_pax jsonb;
  v_price jsonb;
  v_order uuid;
  v_ref text;
  v_total bigint;
  v_earlier public.api_idempotency;
  v_access public.api_booking_access;
  v_used bigint;
begin
  -- the caller
  select k.* into v_key
  from public.api_key k
  where k.key_hash = encode(sha256(convert_to(p_api_key, 'UTF8')), 'hex')
    and k.state = 'active'
    and (k.expires_at is null or k.expires_at > now());

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if v_key.environment <> 'live' then
    raise exception 'A test key books in the sandbox, never for real.' using errcode = '42501';
  end if;

  if not ('merchant_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot book services.' using errcode = '42501';
  end if;

  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  -- the retry: a key that has already been used returns its first answer
  select i.* into v_earlier
  from public.api_idempotency i
  where i.merchant_id = v_key.merchant_id
    and i.idempotency_key = p_idempotency_key
    and i.endpoint = 'order.place';

  if found then
    return v_earlier.response;
  end if;

  -- the request
  if length(coalesce(p_idempotency_key, '')) < 16
     or length(coalesce(p_idempotency_key, '')) > 128 then
    raise exception 'An idempotency key is required.' using errcode = '22023';
  end if;

  select s.* into v_service
  from public.api_service s
  where s.code = nullif(p_payload ->> 'service', '')
    and s.active;

  if not found then
    raise exception 'That service is not one we offer.' using errcode = '22023';
  end if;

  select m.* into v_merchant
  from public.merchant m
  where m.id = v_key.merchant_id;

  if not found or v_merchant.status <> 'live' then
    raise exception 'This merchant is not live.' using errcode = '42501';
  end if;

  v_quantity := coalesce(nullif(p_payload ->> 'quantity', '')::integer, 1);
  v_pickup_label := nullif(trim(p_payload ->> 'pickup_label'), '');
  v_dropoff_label := nullif(trim(p_payload ->> 'dropoff_label'), '');
  v_pax := p_payload -> 'passengers';

  if v_quantity < 1 or v_quantity > 60 then
    raise exception 'How many are we moving?' using errcode = '22023';
  end if;

  -- A ride or a courier needs somewhere to collect from and somewhere to go.
  if v_service.kind in ('ride', 'courier') then
    if v_pickup_label is null then
      raise exception 'Where are we collecting from?' using errcode = '22023';
    end if;
    if v_dropoff_label is null then
      raise exception 'Where are we taking them?' using errcode = '22023';
    end if;
    if nullif(p_payload ->> 'pickup_lat', '') is null
       or nullif(p_payload ->> 'pickup_lng', '') is null then
      raise exception 'Give the pickup point as a latitude and longitude.' using errcode = '22023';
    end if;
    if nullif(p_payload ->> 'dropoff_lat', '') is null
       or nullif(p_payload ->> 'dropoff_lng', '') is null then
      raise exception 'Give the dropoff point as a latitude and longitude.' using errcode = '22023';
    end if;

    v_pickup_point := extensions.st_setsrid(extensions.st_makepoint(
      (p_payload ->> 'pickup_lng')::float, (p_payload ->> 'pickup_lat')::float), 4326)::extensions.geography;
    v_dropoff_point := extensions.st_setsrid(extensions.st_makepoint(
      (p_payload ->> 'dropoff_lng')::float, (p_payload ->> 'dropoff_lat')::float), 4326)::extensions.geography;
  end if;

  v_when := nullif(p_payload ->> 'scheduled_for', '')::timestamptz;
  if v_when is not null and v_when < now() - interval '1 hour' then
    raise exception 'That time has already passed.' using errcode = '22023';
  end if;

  /* Live bookings are charged to the merchant's account, so only a merchant
     NexG has approved books them, within its monthly limit (owner, 23 Nov).
     The row is locked, so two bookings at once cannot both pass the limit. */
  select a.* into v_access from public.api_booking_access a
   where a.merchant_id = v_merchant.id
     for update;
  if not found or not v_access.enabled then
    raise exception 'Live bookings through the API are not switched on for this merchant yet. Ask NexG to approve the account; meanwhile a test key books in the sandbox.'
      using errcode = '42501';
  end if;

  -- the price comes from the settings and the trip, never from the payload's figures
  v_price := public.fn_price_api_booking(v_merchant.city_id, v_service, v_quantity, p_payload, now());

  if not (v_price ->> 'ok')::boolean then
    raise exception '%', v_price ->> 'message' using errcode = '22023';
  end if;

  v_total := (v_price ->> 'total_cents')::bigint;

  -- this calendar month's live API bookings, Nairobi time, cancelled ones aside
  select coalesce(sum(o.total_cents), 0) into v_used
    from public.order o
   where o.merchant_id = v_merchant.id and o.channel = 'api' and o.stage <> 'cancelled'
     and o.created_at >= (date_trunc('month', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi');

  if v_used + v_total > v_access.monthly_limit_cents then
    raise exception 'This booking (KES %) would take this month''s API bookings to KES %, over the monthly limit of KES %. Ask NexG to raise the limit.',
      to_char(v_total / 100.0, 'FM999,999,990'), to_char((v_used + v_total) / 100.0, 'FM999,999,990'),
      to_char(v_access.monthly_limit_cents / 100.0, 'FM999,999,990')
      using errcode = 'P0004';
  end if;

  -- the order
  if v_key.branch_id is not null then
    v_branch := v_key.branch_id;
  else
    select b.id into v_branch
    from public.merchant_branch b
    where b.merchant_id = v_merchant.id
    order by b.is_primary desc
    limit 1;
  end if;

  v_ref := public.fn_order_reference();

  insert into public.order (
    reference, guest_id, merchant_id, branch_id, city_id, zone_id, channel,
    dropoff_label, dropoff_point, dropoff_note, delivery_context,
    stage, payment_method, payment_status,
    subtotal_cents, delivery_fee_cents, service_fee_cents, total_cents,
    commission_cents, commission_pct, currency, pricing_version_ids,
    scheduled_for, promised_delivery_at
  ) values (
    v_ref, null, v_merchant.id, v_branch, v_merchant.city_id, null, 'api',
    coalesce(v_dropoff_label, v_service.label), v_dropoff_point,
    nullif(trim(p_payload ->> 'note'), ''),
    jsonb_build_object(
      'service', v_service.code,
      'service_label', v_service.label,
      -- What the caller asked for. A flat service is charged once, so the
      -- order line may say 1 where the booking said more.
      'quantity', v_quantity,
      'pickup_label', v_pickup_label,
      'pickup_point', case when v_pickup_point is null then null else
        jsonb_build_object('lat', (p_payload ->> 'pickup_lat')::float,
                           'lng', (p_payload ->> 'pickup_lng')::float) end,
      'passengers', v_pax
    ),
    'placed',
    coalesce(nullif(p_payload ->> 'payment_method', ''), 'on_account')::public.order_payment_method,
    'pending',
    (v_price ->> 'subtotal_cents')::bigint,
    (v_price ->> 'delivery_fee_cents')::bigint,
    (v_price ->> 'service_fee_cents')::bigint,
    v_total,
    (v_price ->> 'commission_cents')::bigint,
    (v_price ->> 'commission_pct')::numeric,
    'KES', v_price -> 'pricing_version_ids',
    v_when, v_when
  ) returning id into v_order;

  insert into public.order_item (
    order_id, name, quantity, unit_price_cents, line_total_cents, note
  ) values (
    -- The units charged (1 for a flat service) at the unit price, in cents,
    -- so the line's quantity times its price is its total.
    v_order, v_service.label, (v_price ->> 'units')::integer,
    (v_price ->> 'unit_price_cents')::bigint,
    (v_price ->> 'subtotal_cents')::bigint,
    v_service.unit_label
  );

  insert into public.order_event (
    order_id, kind, title, detail, actor_type, actor_id, payload
  ) values (
    v_order, 'placed', 'Booked through the API',
    v_service.label || ' x' || v_quantity::text,
    'system', null,
    jsonb_build_object('channel', 'api', 'service', v_service.code)
  );

  perform audit.log(
    p_actor_type => 'system',
    p_module => 'api',
    p_action => 'api.order_placed',
    p_target_type => 'order',
    p_target_id => v_order,
    p_after => jsonb_build_object(
      'reference', v_ref,
      'service', v_service.code,
      'quantity', v_quantity,
      'total_cents', v_total,
      'merchant_id', v_merchant.id,
      'payment_method', coalesce(nullif(p_payload ->> 'payment_method', ''), 'on_account')
    )
  );

  -- the key is recorded with its answer, in the same transaction as the order
  insert into public.api_idempotency (
    merchant_id, idempotency_key, endpoint, response, order_id
  ) values (
    v_key.merchant_id, p_idempotency_key, 'order.place',
    jsonb_build_object(
      'ok', true,
      'order_id', v_order,
      'reference', v_ref,
      'service', v_service.code,
      'quantity', v_quantity,
      'total_cents', v_total,
      'currency', 'KES',
      'payment_method', coalesce(nullif(p_payload ->> 'payment_method', ''), 'on_account'),
      'scheduled_for', v_when
    ),
    v_order
  );

  return jsonb_build_object(
    'ok', true,
    'order_id', v_order,
    'reference', v_ref,
    'service', v_service.code,
    'quantity', v_quantity,
    'total_cents', v_total,
    'currency', 'KES',
    'payment_method', coalesce(nullif(p_payload ->> 'payment_method', ''), 'on_account'),
    'scheduled_for', v_when
  );
end;
$$;

-- As in 20270105020300, with a branch key refused: price and availability are every branch's.
create or replace function public.rpc_catalogue_item_update_api(
  p_api_key text,
  p_item_id uuid,
  p_changes jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
  i public.catalogue_item;
  v_unknown text;
  v_price integer;
  v_available boolean;
  v_after public.catalogue_item;
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if not ('catalogue_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot update the catalogue: it needs catalogue_write.'
      using errcode = '42501';
  end if;

  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  if v_key.branch_id is not null then
    raise exception 'A branch key sends its branch''s stock only (PUT /v1/catalog/stock). Price and availability are every branch''s: change them with a key for the whole business.'
      using errcode = '42501', hint = 'branch_key';
  end if;

  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}'::jsonb then
    raise exception 'Send price_kes, available, or both.' using errcode = '22023';
  end if;

  select string_agg(k, ', ' order by k) into v_unknown
  from jsonb_object_keys(p_changes) k
  where k not in ('price_kes', 'available');

  if v_unknown is not null then
    raise exception 'Only price_kes and available can be changed here, not %.', v_unknown
      using errcode = '22023';
  end if;

  if p_changes ? 'price_kes' then
    if jsonb_typeof(p_changes -> 'price_kes') <> 'number' then
      raise exception 'price_kes is whole shillings, from 1 to 1,000,000.' using errcode = '22023';
    end if;
    if (p_changes ->> 'price_kes')::numeric <> trunc((p_changes ->> 'price_kes')::numeric)
       or (p_changes ->> 'price_kes')::numeric < 1
       or (p_changes ->> 'price_kes')::numeric > 1000000 then
      raise exception 'price_kes is whole shillings, from 1 to 1,000,000.' using errcode = '22023';
    end if;
    v_price := (p_changes ->> 'price_kes')::integer;
  end if;

  if p_changes ? 'available' then
    if jsonb_typeof(p_changes -> 'available') <> 'boolean' then
      raise exception 'available is true or false.' using errcode = '22023';
    end if;
    v_available := (p_changes ->> 'available')::boolean;
  end if;

  select * into i
  from public.catalogue_item
  where id = p_item_id and merchant_id = v_key.merchant_id
  for update;

  if not found then
    raise exception 'No such item.' using errcode = 'P0002';
  end if;

  v_after := i;
  v_after.price_kes := coalesce(v_price, i.price_kes);
  v_after.available := coalesce(v_available, i.available);

  if v_key.environment = 'test' then
    return jsonb_build_object('ok', true, 'applied', false,
      'item', public.fn_api_catalogue_item(to_jsonb(v_after)));
  end if;

  if v_after.price_kes is distinct from i.price_kes
     or v_after.available is distinct from i.available then
    update public.catalogue_item
       set price_kes = v_after.price_kes,
           available = v_after.available
     where id = i.id
    returning * into v_after;

    perform audit.log(
      p_actor_type => 'system',
      p_module => 'settings',
      p_action => 'api.catalogue_item_updated',
      p_target_type => 'catalogue_item',
      p_target_id => i.id,
      p_before => jsonb_build_object('price_kes', i.price_kes, 'available', i.available),
      p_after => jsonb_build_object('price_kes', v_after.price_kes, 'available', v_after.available,
        'merchant_id', i.merchant_id, 'api_key_id', v_key.id, 'key_prefix', v_key.key_prefix));
  end if;

  return jsonb_build_object('ok', true, 'applied', true,
    'item', public.fn_api_catalogue_item(to_jsonb(v_after)));
end;
$$;

-- ═══════════════════════════════════════════════════════════════ the catalogue through the API

/* A product's counts and versions for GET /v1/catalog/items: a branch key sees its own branch's counts only. */
create function public.fn_api_catalogue_item_stock(p_item_id uuid, p_branch_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'code', i.code,
    'sold_out', i.sold_out,
    'requires_buyer_id', i.requires_buyer_id,
    'section', s.name,
    'stock', coalesce((
      select jsonb_agg(jsonb_build_object(
               'branch_id', st.branch_id, 'on_hand', st.on_hand, 'updated_at', st.updated_at)
             order by st.branch_id)
        from public.catalogue_stock st
       where st.item_id = i.id and st.variant_id is null
         and (p_branch_id is null or st.branch_id = p_branch_id)), '[]'::jsonb),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
               'variant_id', v.id, 'code', v.sku, 'price_kes', v.price_kes, 'available', v.available,
               'stock', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'branch_id', st.branch_id, 'on_hand', st.on_hand, 'updated_at', st.updated_at)
                        order by st.branch_id)
                   from public.catalogue_stock st
                  where st.variant_id = v.id
                    and (p_branch_id is null or st.branch_id = p_branch_id)), '[]'::jsonb))
             order by v.created_at, v.id)
        from public.catalogue_variant v
       where v.item_id = i.id and v.archived_at is null), '[]'::jsonb))
  from public.catalogue_item i
  join public.catalogue_section s on s.id = i.section_id
  where i.id = p_item_id
$$;
revoke all on function public.fn_api_catalogue_item_stock(uuid, uuid) from public, anon, authenticated;

-- As in 20270105020200; with p_include_stock (GET /v1/catalog/items?include=stock) each
-- product also carries its code, section, counts and versions. Without it the answer is unchanged.
drop function public.rpc_catalogue_items_api(text);
create function public.rpc_catalogue_items_api(p_api_key text, p_include_stock boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_key public.api_key;
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;

  if not (v_key.scopes && array['merchant_read', 'catalogue_write']::public.api_credential_scope[]) then
    raise exception 'This key cannot read the merchant''s catalogue: it needs merchant_read or catalogue_write.'
      using errcode = '42501';
  end if;

  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'ok', true,
    'items', coalesce((
      select jsonb_agg(
               case when coalesce(p_include_stock, false)
                    then public.fn_api_catalogue_item(to_jsonb(i))
                           || public.fn_api_catalogue_item_stock(i.id, v_key.branch_id)
                    else public.fn_api_catalogue_item(to_jsonb(i)) end
               order by s.sort, s.name, i.sort, i.name, i.id)
      from public.catalogue_item i
      join public.catalogue_section s on s.id = i.section_id
      where i.merchant_id = v_key.merchant_id
    ), '[]'::jsonb));
end;
$$;

/*
 * PUT /v1/catalog/items: products sent in from the shop's own system, by code.
 * All or nothing; see the header, part 2.
 */
create function public.rpc_catalogue_items_sync_api(p_api_key text, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '15s'
set lock_timeout = '3s'
as $$
declare
  v_key public.api_key;
  v_line jsonb;
  v_n integer := 0;
  v_unknown text;
  v_code text;
  v_found record;
  v_item public.catalogue_item;
  v_after public.catalogue_item;
  v_variant public.catalogue_variant;
  v_section uuid;
  v_section_name text;
  v_name text;
  v_description text;
  v_price integer;
  v_available boolean;
  v_age boolean;
  v_buyer_id boolean;
  v_test boolean;
  v_confirmed boolean;
  v_action text;
  v_results jsonb := '[]'::jsonb;
  v_created integer := 0;
  v_updated integer := 0;
  v_codes text[] := '{}';
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;
  if not ('catalogue_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot update the catalogue: it needs catalogue_write.' using errcode = '42501';
  end if;
  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;
  if v_key.branch_id is not null then
    raise exception 'A branch key sends its branch''s stock only (PUT /v1/catalog/stock). Products are shared by every branch: send them with a key for the whole business.'
      using errcode = '42501', hint = 'branch_key';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'Send items: a list of 1 to 100 products.' using errcode = '22023';
  end if;

  v_test := v_key.environment = 'test';
  v_confirmed := v_key.environment = 'test' or exists (
    select 1 from public.api_live_access a
     where a.merchant_id = v_key.merchant_id and a.state = 'confirmed');

  for v_line in select l from jsonb_array_elements(p_items) l loop
    v_n := v_n + 1;
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Item % is not an object.', v_n using errcode = '22023';
    end if;
    select string_agg(k, ', ' order by k) into v_unknown
      from jsonb_object_keys(v_line) k
     where k not in ('code', 'name', 'description', 'price_kes', 'section', 'available',
                     'age_restricted', 'requires_buyer_id');
    if v_unknown is not null then
      raise exception 'Item %: unknown field %. Send code, name, description, price_kes, section, available, age_restricted or requires_buyer_id.', v_n, v_unknown
        using errcode = '22023';
    end if;

    v_code := btrim(coalesce(v_line ->> 'code', ''));
    if jsonb_typeof(v_line -> 'code') is distinct from 'string'
       or v_code !~ '^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$' then
      raise exception 'Item %: code is your own product code: letters, digits and . _ / -, up to 64, starting with a letter or digit.', v_n
        using errcode = '22023';
    end if;
    if lower(v_code) = any (v_codes) then
      raise exception 'Item %: the code % is sent twice.', v_n, v_code using errcode = '22023';
    end if;
    v_codes := v_codes || lower(v_code);

    -- Each field, when sent, checked as the portal and the tables check it.
    v_name := null; v_description := null; v_price := null; v_section_name := null;
    v_available := null; v_age := null; v_buyer_id := null;
    if v_line ? 'name' then
      v_name := btrim(coalesce(v_line ->> 'name', ''));
      if jsonb_typeof(v_line -> 'name') <> 'string' or v_name = '' or char_length(v_name) > 120 then
        raise exception 'Item % (%): name is 1 to 120 characters.', v_n, v_code using errcode = '22023';
      end if;
    end if;
    if v_line ? 'description' then
      if jsonb_typeof(v_line -> 'description') not in ('string', 'null')
         or char_length(coalesce(v_line ->> 'description', '')) > 400 then
        raise exception 'Item % (%): description is up to 400 characters, or null.', v_n, v_code using errcode = '22023';
      end if;
      v_description := nullif(btrim(coalesce(v_line ->> 'description', '')), '');
    end if;
    if v_line ? 'price_kes' then
      if jsonb_typeof(v_line -> 'price_kes') <> 'number'
         or (v_line ->> 'price_kes')::numeric <> trunc((v_line ->> 'price_kes')::numeric)
         or (v_line ->> 'price_kes')::numeric not between 1 and 1000000 then
        raise exception 'Item % (%): price_kes is whole shillings, from 1 to 1,000,000.', v_n, v_code using errcode = '22023';
      end if;
      v_price := (v_line ->> 'price_kes')::integer;
    end if;
    if v_line ? 'section' then
      v_section_name := btrim(coalesce(v_line ->> 'section', ''));
      if jsonb_typeof(v_line -> 'section') <> 'string' or v_section_name = '' or char_length(v_section_name) > 60 then
        raise exception 'Item % (%): section is the name of a section of your menu, 1 to 60 characters.', v_n, v_code using errcode = '22023';
      end if;
    end if;
    if v_line ? 'available' then
      if jsonb_typeof(v_line -> 'available') <> 'boolean' then
        raise exception 'Item % (%): available is true or false.', v_n, v_code using errcode = '22023';
      end if;
      v_available := (v_line ->> 'available')::boolean;
    end if;
    if v_line ? 'age_restricted' then
      if jsonb_typeof(v_line -> 'age_restricted') <> 'boolean' then
        raise exception 'Item % (%): age_restricted is true or false.', v_n, v_code using errcode = '22023';
      end if;
      v_age := (v_line ->> 'age_restricted')::boolean;
    end if;
    if v_line ? 'requires_buyer_id' then
      if jsonb_typeof(v_line -> 'requires_buyer_id') <> 'boolean' then
        raise exception 'Item % (%): requires_buyer_id is true or false.', v_n, v_code using errcode = '22023';
      end if;
      v_buyer_id := (v_line ->> 'requires_buyer_id')::boolean;
    end if;

    perform pg_advisory_xact_lock(hashtextextended('catalogue_code:' || v_key.merchant_id::text, 0));
    select f.item_id, f.variant_id into v_found from public.fn_catalogue_code_find(v_key.merchant_id, v_code) f;

    if v_found.item_id is null then
      -- A new product.
      if not v_confirmed then
        raise exception 'NexG confirms your connection before a live key can add products. Ask NexG to go live in your merchant portal: Settings, API and webhooks.'
          using errcode = '42501', hint = 'live_access_required';
      end if;
      if v_name is null or v_price is null then
        raise exception 'Item % (%): a new product needs name and price_kes.', v_n, v_code using errcode = '22023';
      end if;
      v_section_name := coalesce(v_section_name, 'Products');
      select s.id into v_section from public.catalogue_section s
       where s.merchant_id = v_key.merchant_id and lower(s.name) = lower(v_section_name)
       order by s.sort, s.created_at limit 1;
      v_action := 'created';
      v_after := null;
      if not v_test then
        if v_section is null then
          insert into public.catalogue_section (merchant_id, name, sort)
          values (v_key.merchant_id, v_section_name,
                  coalesce((select max(s.sort) + 1 from public.catalogue_section s
                             where s.merchant_id = v_key.merchant_id), 0))
          returning id into v_section;
        end if;
        insert into public.catalogue_item (
          section_id, merchant_id, code, name, description, price_kes, available,
          age_restricted, requires_buyer_id, sort)
        values (
          v_section, v_key.merchant_id, v_code, v_name, v_description, v_price,
          coalesce(v_available, true), coalesce(v_age, false), coalesce(v_buyer_id, false),
          coalesce((select max(i.sort) + 1 from public.catalogue_item i where i.section_id = v_section), 0))
        returning * into v_after;
        perform audit.log(
          p_actor_type => 'system', p_module => 'settings',
          p_action => 'api.catalogue_item_created',
          p_target_type => 'catalogue_item', p_target_id => v_after.id, p_target_label => v_after.name,
          p_after => jsonb_build_object('code', v_code, 'name', v_after.name, 'price_kes', v_after.price_kes,
            'section', v_section_name, 'merchant_id', v_key.merchant_id,
            'api_key_id', v_key.id, 'key_prefix', v_key.key_prefix));
      end if;
      v_created := v_created + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'code', v_code, 'action', v_action, 'item_id', v_after.id, 'variant_id', null));

    elsif v_found.variant_id is not null then
      -- A version: its price and whether it is on sale.
      if v_name is not null or v_line ? 'description' or v_section_name is not null
         or v_age is not null or v_buyer_id is not null then
        raise exception 'Item % (%): this code is a version of a product. A version takes price_kes and available only.', v_n, v_code
          using errcode = '22023';
      end if;
      select * into v_variant from public.catalogue_variant where id = v_found.variant_id for update;
      v_action := case when coalesce(v_price, v_variant.price_kes) is distinct from v_variant.price_kes
                         or coalesce(v_available, v_variant.available) is distinct from v_variant.available
                       then 'updated' else 'unchanged' end;
      if v_action = 'updated' and not v_test then
        update public.catalogue_variant
           set price_kes = coalesce(v_price, price_kes), available = coalesce(v_available, available),
               updated_at = now()
         where id = v_variant.id;
        perform audit.log(
          p_actor_type => 'system', p_module => 'settings',
          p_action => 'api.catalogue_item_updated',
          p_target_type => 'catalogue_item', p_target_id => v_variant.item_id,
          p_before => jsonb_build_object('variant_id', v_variant.id, 'price_kes', v_variant.price_kes,
            'available', v_variant.available),
          p_after => jsonb_build_object('variant_id', v_variant.id, 'code', v_code,
            'price_kes', coalesce(v_price, v_variant.price_kes),
            'available', coalesce(v_available, v_variant.available),
            'merchant_id', v_key.merchant_id, 'api_key_id', v_key.id, 'key_prefix', v_key.key_prefix));
      end if;
      if v_action = 'updated' then v_updated := v_updated + 1; end if;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'code', v_code, 'action', v_action, 'item_id', v_variant.item_id, 'variant_id', v_variant.id));

    else
      -- A product the business already has: what was sent changes.
      select * into v_item from public.catalogue_item where id = v_found.item_id for update;
      v_after := v_item;
      if v_section_name is not null then
        select s.id into v_section from public.catalogue_section s
         where s.merchant_id = v_key.merchant_id and lower(s.name) = lower(v_section_name)
         order by s.sort, s.created_at limit 1;
        if v_section is null and not v_test then
          insert into public.catalogue_section (merchant_id, name, sort)
          values (v_key.merchant_id, v_section_name,
                  coalesce((select max(s.sort) + 1 from public.catalogue_section s
                             where s.merchant_id = v_key.merchant_id), 0))
          returning id into v_section;
        end if;
        v_after.section_id := coalesce(v_section, v_item.section_id);
      end if;
      v_after.name := coalesce(v_name, v_item.name);
      if v_line ? 'description' then v_after.description := v_description; end if;
      v_after.price_kes := coalesce(v_price, v_item.price_kes);
      v_after.available := coalesce(v_available, v_item.available);
      v_after.age_restricted := coalesce(v_age, v_item.age_restricted);
      v_after.requires_buyer_id := coalesce(v_buyer_id, v_item.requires_buyer_id);
      v_action := case when (v_after.section_id, v_after.name, v_after.description, v_after.price_kes,
                             v_after.available, v_after.age_restricted, v_after.requires_buyer_id)
                            is distinct from
                            (v_item.section_id, v_item.name, v_item.description, v_item.price_kes,
                             v_item.available, v_item.age_restricted, v_item.requires_buyer_id)
                         or (v_section_name is not null and v_section is null)
                       then 'updated' else 'unchanged' end;
      if v_action = 'updated' and not v_test then
        update public.catalogue_item
           set section_id = v_after.section_id, name = v_after.name, description = v_after.description,
               price_kes = v_after.price_kes, available = v_after.available,
               age_restricted = v_after.age_restricted, requires_buyer_id = v_after.requires_buyer_id,
               updated_at = now()
         where id = v_item.id;
        perform audit.log(
          p_actor_type => 'system', p_module => 'settings',
          p_action => 'api.catalogue_item_updated',
          p_target_type => 'catalogue_item', p_target_id => v_item.id, p_target_label => v_after.name,
          p_before => jsonb_build_object('name', v_item.name, 'price_kes', v_item.price_kes,
            'available', v_item.available, 'section_id', v_item.section_id,
            'age_restricted', v_item.age_restricted, 'requires_buyer_id', v_item.requires_buyer_id),
          p_after => jsonb_build_object('code', v_code, 'name', v_after.name, 'price_kes', v_after.price_kes,
            'available', v_after.available, 'section_id', v_after.section_id,
            'age_restricted', v_after.age_restricted, 'requires_buyer_id', v_after.requires_buyer_id,
            'merchant_id', v_key.merchant_id, 'api_key_id', v_key.id, 'key_prefix', v_key.key_prefix));
      end if;
      if v_action = 'updated' then v_updated := v_updated + 1; end if;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'code', v_code, 'action', v_action, 'item_id', v_item.id, 'variant_id', null));
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'applied', not v_test,
    'created', v_created, 'updated', v_updated,
    'unchanged', jsonb_array_length(v_results) - v_created - v_updated,
    'items', v_results);
end;
$$;
comment on function public.rpc_catalogue_items_sync_api(text, jsonb) is
  'PUT /v1/catalog/items: up to 100 products by the shop''s own code, all or nothing. A new code makes a product (live keys once NexG has confirmed the connection); a known code changes what is sent. A test key saves nothing.';

/*
 * PUT /v1/catalog/stock: a branch's counts by code. All or nothing; see the
 * header, part 3.
 */
create function public.rpc_catalogue_stock_set_api(p_api_key text, p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
set statement_timeout = '15s'
set lock_timeout = '3s'
as $$
declare
  v_key public.api_key;
  v_line jsonb;
  v_n integer := 0;
  v_unknown text;
  v_code text;
  v_branch uuid;
  v_branches integer;
  v_on_hand integer;
  v_found record;
  v_seen text[] := '{}';
  v_missing text[] := '{}';
  v_results jsonb := '[]'::jsonb;
  v_test boolean;
  v_label text;
begin
  select k.* into v_key
  from public.api_key k
  join public.fn_api_key_lookup(p_api_key) usable on usable.key_id = k.id;

  if not found then
    raise exception 'That API key is not valid.' using errcode = '42501';
  end if;
  if not ('catalogue_write'::public.api_credential_scope = any (v_key.scopes)) then
    raise exception 'This key cannot send stock: it needs catalogue_write.' using errcode = '42501';
  end if;
  if v_key.merchant_id is null then
    raise exception 'This key is not bound to a merchant.' using errcode = '42501';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
     or jsonb_array_length(p_lines) not between 1 and 500 then
    raise exception 'Send stock: a list of 1 to 500 counts.' using errcode = '22023';
  end if;

  v_test := v_key.environment = 'test';
  v_label := 'API key ' || v_key.key_prefix;
  select count(*) into v_branches from public.merchant_branch b
   where b.merchant_id = v_key.merchant_id and b.deleted_at is null;

  perform pg_advisory_xact_lock(hashtextextended('catalogue_code:' || v_key.merchant_id::text, 0));

  for v_line in select l from jsonb_array_elements(p_lines) l loop
    v_n := v_n + 1;
    if jsonb_typeof(v_line) <> 'object' then
      raise exception 'Line % is not an object.', v_n using errcode = '22023';
    end if;
    select string_agg(k, ', ' order by k) into v_unknown
      from jsonb_object_keys(v_line) k where k not in ('code', 'on_hand', 'branch_id');
    if v_unknown is not null then
      raise exception 'Line %: unknown field %. Send code, on_hand and branch_id.', v_n, v_unknown
        using errcode = '22023';
    end if;

    v_code := btrim(coalesce(v_line ->> 'code', ''));
    if jsonb_typeof(v_line -> 'code') is distinct from 'string' or v_code = '' or char_length(v_code) > 64 then
      raise exception 'Line %: code is your product or version code.', v_n using errcode = '22023';
    end if;
    if not (v_line ? 'on_hand') or jsonb_typeof(v_line -> 'on_hand') not in ('number', 'null')
       or (jsonb_typeof(v_line -> 'on_hand') = 'number' and (
             (v_line ->> 'on_hand')::numeric <> trunc((v_line ->> 'on_hand')::numeric)
             or (v_line ->> 'on_hand')::numeric not between 0 and 10000000)) then
      raise exception 'Line % (%): on_hand is how many the branch has, a whole number from 0, or null to stop counting.', v_n, v_code
        using errcode = '22023';
    end if;
    v_on_hand := (v_line ->> 'on_hand')::integer;

    -- Which branch: a branch key's own; otherwise the one named, or the only one.
    if v_line ? 'branch_id' and jsonb_typeof(v_line -> 'branch_id') <> 'null' then
      if jsonb_typeof(v_line -> 'branch_id') <> 'string'
         or (v_line ->> 'branch_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Line % (%): branch_id is one of your branches'' ids.', v_n, v_code using errcode = '22023';
      end if;
      v_branch := (v_line ->> 'branch_id')::uuid;
    else
      v_branch := null;
    end if;
    if v_key.branch_id is not null then
      if v_branch is not null and v_branch <> v_key.branch_id then
        raise exception 'Line % (%): this key is for one branch and sends that branch''s stock only.', v_n, v_code
          using errcode = '42501', hint = 'branch_key';
      end if;
      v_branch := v_key.branch_id;
    elsif v_branch is null then
      if v_branches <> 1 then
        raise exception 'Line % (%): your business has % branches: say which with branch_id.', v_n, v_code, v_branches
          using errcode = '22023';
      end if;
      select b.id into v_branch from public.merchant_branch b
       where b.merchant_id = v_key.merchant_id and b.deleted_at is null;
    end if;
    if not exists (select 1 from public.merchant_branch b
                    where b.id = v_branch and b.merchant_id = v_key.merchant_id and b.deleted_at is null) then
      raise exception 'Line % (%): that branch is not one of your branches.', v_n, v_code using errcode = '22023';
    end if;

    if (lower(v_code) || '@' || v_branch::text) = any (v_seen) then
      raise exception 'Line % (%): this code is sent twice for the same branch.', v_n, v_code using errcode = '22023';
    end if;
    v_seen := v_seen || (lower(v_code) || '@' || v_branch::text);

    select f.item_id, f.variant_id into v_found from public.fn_catalogue_code_find(v_key.merchant_id, v_code) f;
    if v_found.item_id is null then
      v_missing := v_missing || v_code;
      continue;
    end if;
    if v_found.variant_id is null and exists (
         select 1 from public.catalogue_variant v where v.item_id = v_found.item_id and v.archived_at is null) then
      raise exception 'Line % (%): this product has versions (sizes, colours and so on). Count each version by its own code.', v_n, v_code
        using errcode = '22023', hint = 'count_versions';
    end if;

    if not v_test then
      if v_on_hand is null then
        delete from public.catalogue_stock s
         where s.branch_id = v_branch and s.item_id = v_found.item_id
           and s.variant_id is not distinct from v_found.variant_id;
      else
        update public.catalogue_stock s set on_hand = v_on_hand, updated_by = v_label
         where s.branch_id = v_branch and s.item_id = v_found.item_id
           and s.variant_id is not distinct from v_found.variant_id;
        if not found then
          insert into public.catalogue_stock (merchant_id, branch_id, item_id, variant_id, on_hand, updated_by)
          values (v_key.merchant_id, v_branch, v_found.item_id, v_found.variant_id, v_on_hand, v_label);
        end if;
      end if;
    end if;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'code', v_code, 'branch_id', v_branch, 'on_hand', v_on_hand,
      'item_id', v_found.item_id, 'variant_id', v_found.variant_id));
  end loop;

  if cardinality(v_missing) > 0 then
    raise exception 'No product or version has the code %. Nothing was saved: send them with PUT /v1/catalog/items first, or set the codes in your merchant portal.',
      array_to_string(v_missing[1:10], ', ') || case when cardinality(v_missing) > 10
        then ' and ' || (cardinality(v_missing) - 10) || ' more' else '' end
      using errcode = 'P0002', hint = 'unknown_codes';
  end if;

  if not v_test then
    perform audit.log(
      p_actor_type => 'system', p_module => 'settings', p_action => 'api.stock_updated',
      p_target_type => 'merchant', p_target_id => v_key.merchant_id,
      p_after => jsonb_build_object('lines', jsonb_array_length(v_results),
        'branch_ids', (select jsonb_agg(distinct r ->> 'branch_id') from jsonb_array_elements(v_results) r),
        'api_key_id', v_key.id, 'key_prefix', v_key.key_prefix));
  end if;

  return jsonb_build_object('ok', true, 'applied', not v_test, 'lines', v_results);
end;
$$;
comment on function public.rpc_catalogue_stock_set_api(text, jsonb) is
  'PUT /v1/catalog/stock: up to 500 branch counts by the shop''s own code, all or nothing; on_hand null stops counting. A branch key sends its own branch''s. A test key saves nothing.';

revoke all on function
  public.rpc_catalogue_items_api(text, boolean),
  public.rpc_catalogue_items_sync_api(text, jsonb),
  public.rpc_catalogue_stock_set_api(text, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.rpc_catalogue_items_api(text, boolean),
  public.rpc_catalogue_items_sync_api(text, jsonb),
  public.rpc_catalogue_stock_set_api(text, jsonb)
  to service_role;

-- ═══════════════════════════════════════════════════════════════ audit

-- Registered under 'settings', like the other API actions (20261112000100).
insert into audit.action_registry
  (action, module, default_severity, needs_review, two_person, money, description)
values
  ('api.catalogue_item_created', 'settings', 'notice', false, false, false,
   'A merchant''s own system added a product through the API'),
  ('api.stock_updated', 'settings', 'notice', false, false, false,
   'A merchant''s own system sent branch stock counts through the API'),
  ('catalogue.stock_set', 'settings', 'notice', false, false, false,
   'A merchant owner or manager set a branch''s stock count in the portal')
on conflict (action) do nothing;
