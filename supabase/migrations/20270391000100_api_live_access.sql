-- NexG confirms each connection before it goes live (owner, 7 Dec 2026).
--
-- A business joins the NexG API from its merchant portal: its owner adds
-- their developer to the team, the developer builds with test keys, and the
-- owner asks NexG to go live. NexG staff confirm in Admin. Only then may the
-- owner's live keys carry merchant_write: start, ready and decline a
-- customer's order, accept, price and step a booking, book NexG services on
-- account. Reading orders and updating the catalogue need no confirmation,
-- as before.
--
--   * api_live_access: one row per merchant, requested, confirmed or refused,
--     with who asked and who decided. Read only through the functions below.
--   * rpc_api_live_access(p_merchant_id default null): the state for the
--     merchants the caller belongs to (any role), or one of them.
--   * rpc_api_live_access_request(p_merchant_id, p_note): the owner asks, in a
--     current session. The business must be live. Asking again while it waits
--     or once confirmed changes nothing.
--   * rpc_api_live_access_staff(): every request, for super_admin and
--     merchant_ops (their cities).
--   * rpc_api_live_access_decide(p_merchant_id, p_confirm, p_note): staff
--     confirm or refuse. A refusal needs a note, which the owner sees, and
--     revokes the merchant's active live keys that carry merchant_write.
--   * fn_api_key_issue: an owner's live key with merchant_write needs a
--     confirmed row (42501, hint live_access_required). Otherwise its latest
--     body (20270105020200) unchanged.
--
-- Rollback: drop the four functions and api_live_access; re-run
-- fn_api_key_issue from 20270105020200; delete the three
-- api.live_access_* registry rows.

create table public.api_live_access (
  merchant_id uuid primary key references public.merchant (id) on delete cascade,
  state text not null check (state in ('requested', 'confirmed', 'refused')),
  request_note text check (request_note is null or char_length(request_note) <= 500),
  requested_by uuid references auth.users (id) on delete set null,
  requested_at timestamptz not null default now(),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  decided_by uuid references public.staff_user (id) on delete set null,
  decided_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.api_live_access is
  'NexG confirming a merchant''s API connection before its live keys may make changes (20270391000100).';

alter table public.api_live_access enable row level security;
revoke all on public.api_live_access from public, anon, authenticated;
grant select, insert, update, delete on public.api_live_access to service_role;

-- Registered under 'settings', like api.key_issued (20261112000100): the console's
-- API section belongs to Settings. Events still log module 'api'.
insert into audit.action_registry
  (action, module, default_severity, needs_review, two_person, money, description)
values
  ('api.live_access_requested', 'settings', 'notice', false, false, false,
   'A merchant owner asked NexG to switch on live changes through the API'),
  ('api.live_access_confirmed', 'settings', 'notice', false, false, false,
   'NexG confirmed a merchant''s API connection: its live keys may make changes'),
  ('api.live_access_refused', 'settings', 'high', false, false, false,
   'NexG refused or withdrew a merchant''s live API changes; its live change keys were revoked');

-- ═══════════════════════════════════════════════════════════════ reading

/* The state as the merchant sees it. 'none' when nobody has asked yet. */
create function public.fn_api_live_access_object(p_merchant_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select jsonb_build_object(
       'merchant_id', a.merchant_id,
       'state', a.state,
       'request_note', a.request_note,
       'requested_at', a.requested_at,
       'decision_note', a.decision_note,
       'decided_at', a.decided_at)
       from public.api_live_access a where a.merchant_id = p_merchant_id),
    jsonb_build_object('merchant_id', p_merchant_id, 'state', 'none',
      'request_note', null, 'requested_at', null, 'decision_note', null, 'decided_at', null));
$$;

revoke all on function public.fn_api_live_access_object(uuid) from public, anon, authenticated;
grant execute on function public.fn_api_live_access_object(uuid) to service_role;

create function public.rpc_api_live_access(p_merchant_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.fn_api_live_access_object(mu.merchant_id) order by mu.created_at)
      from public.merchant_user mu
     where mu.user_id = v_user
       and (p_merchant_id is null or mu.merchant_id = p_merchant_id)), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_api_live_access(uuid) from public, anon;
grant execute on function public.rpc_api_live_access(uuid) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════ the owner asks

create function public.rpc_api_live_access_request(p_merchant_id uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_status text;
  a public.api_live_access;
begin
  perform authz.require_merchant_application_session();
  if not exists (
    select 1 from public.merchant_user mu
     where mu.merchant_id = p_merchant_id and mu.user_id = v_user and mu.role = 'owner') then
    raise exception 'Only the owner of the business can ask NexG to go live.' using errcode = '42501';
  end if;
  select m.status::text into v_status from public.merchant m where m.id = p_merchant_id;
  if v_status is distinct from 'live' then
    raise exception 'Your business goes live on NexG first. Then ask to go live with the API.'
      using errcode = '22023', hint = 'merchant_not_live';
  end if;

  select * into a from public.api_live_access where merchant_id = p_merchant_id for update;
  if found and a.state in ('requested', 'confirmed') then
    return public.fn_api_live_access_object(p_merchant_id);
  end if;

  insert into public.api_live_access (merchant_id, state, request_note, requested_by, requested_at,
                                      decision_note, decided_by, decided_at, updated_at)
  values (p_merchant_id, 'requested', v_note, v_user, now(), null, null, null, now())
  on conflict (merchant_id) do update
    set state = 'requested', request_note = excluded.request_note,
        requested_by = excluded.requested_by, requested_at = now(),
        decision_note = null, decided_by = null, decided_at = null, updated_at = now();

  perform audit.log(p_actor_type => 'merchant_user'::public.actor_type, p_actor_id => v_user,
    p_module => 'api', p_action => 'api.live_access_requested',
    p_target_type => 'merchant', p_target_id => p_merchant_id,
    p_after => jsonb_build_object('note', v_note));

  return public.fn_api_live_access_object(p_merchant_id);
end;
$$;

revoke all on function public.rpc_api_live_access_request(uuid, text) from public, anon;
grant execute on function public.rpc_api_live_access_request(uuid, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════ NexG decides

create function public.rpc_api_live_access_staff()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if authz.staff_id() is null
     or not (authz.has_role('super_admin') or authz.has_role('merchant_ops')) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'merchant_id', a.merchant_id,
             'trading_name', m.trading_name,
             'city', c.name,
             'state', a.state,
             'request_note', a.request_note,
             'requested_at', a.requested_at,
             'decision_note', a.decision_note,
             'decided_at', a.decided_at,
             'decided_by', su.display_name,
             'test_keys', (select count(*) from public.api_key k
                            where k.merchant_id = a.merchant_id and k.environment = 'test'
                              and k.state = 'active'),
             'last_test_call', (select max(k.last_used_at) from public.api_key k
                                 where k.merchant_id = a.merchant_id and k.environment = 'test'),
             'live_change_keys', (select count(*) from public.api_key k
                                   where k.merchant_id = a.merchant_id and k.environment = 'live'
                                     and k.state = 'active' and 'merchant_write' = any (k.scopes)))
           order by (a.state = 'requested') desc, a.requested_at desc)
      from public.api_live_access a
      join public.merchant m on m.id = a.merchant_id
      left join public.city c on c.id = m.city_id
      left join public.staff_user su on su.id = a.decided_by
     where authz.has_role('super_admin') or authz.has_role('merchant_ops', m.city_id)), '[]'::jsonb);
end;
$$;

revoke all on function public.rpc_api_live_access_staff() from public, anon;
grant execute on function public.rpc_api_live_access_staff() to authenticated, service_role;

create function public.rpc_api_live_access_decide(
  p_merchant_id uuid,
  p_confirm boolean,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff uuid := authz.staff_id();
  v_city uuid;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  a public.api_live_access;
  v_revoked integer := 0;
begin
  select m.city_id into v_city from public.merchant m where m.id = p_merchant_id;
  if v_staff is null
     or not (authz.has_role('super_admin') or authz.has_role('merchant_ops', v_city)) then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  if p_confirm is null then
    raise exception 'Confirm or refuse.' using errcode = '22023';
  end if;
  select * into a from public.api_live_access where merchant_id = p_merchant_id for update;
  if not found then
    raise exception 'This business has not asked to go live.' using errcode = 'P0002';
  end if;
  if not p_confirm and v_note is null then
    raise exception 'Say why, so the business knows what to fix.' using errcode = '22023',
      hint = 'note_needed';
  end if;

  if p_confirm then
    if a.state = 'confirmed' then
      return public.fn_api_live_access_object(p_merchant_id);
    end if;
    update public.api_live_access
       set state = 'confirmed', decision_note = v_note, decided_by = v_staff,
           decided_at = now(), updated_at = now()
     where merchant_id = p_merchant_id;
  else
    update public.api_live_access
       set state = 'refused', decision_note = v_note, decided_by = v_staff,
           decided_at = now(), updated_at = now()
     where merchant_id = p_merchant_id;
    -- Withdrawn: the live keys that change things stop at once.
    update public.api_key
       set state = 'revoked', revoked_at = now(),
           revoke_reason = 'NexG withdrew live changes: ' || v_note
     where merchant_id = p_merchant_id and environment = 'live' and state = 'active'
       and 'merchant_write' = any (scopes);
    get diagnostics v_revoked = row_count;
  end if;

  perform audit.log(p_actor_type => 'staff'::public.actor_type, p_actor_id => v_staff,
    p_module => 'api',
    p_action => case when p_confirm then 'api.live_access_confirmed' else 'api.live_access_refused' end,
    p_target_type => 'merchant', p_target_id => p_merchant_id, p_city_id => v_city,
    p_before => jsonb_build_object('state', a.state),
    p_after => jsonb_build_object('note', v_note, 'revoked_keys', v_revoked));

  return public.fn_api_live_access_object(p_merchant_id);
end;
$$;

revoke all on function public.rpc_api_live_access_decide(uuid, boolean, text) from public, anon;
grant execute on function public.rpc_api_live_access_decide(uuid, boolean, text) to authenticated, service_role;

-- ═══════════════════════════════════════════════════════════════ issuing keys

create or replace function public.fn_api_key_issue(
  p_merchant_id uuid default null,
  p_scopes public.api_credential_scope[] default '{public_read}',
  p_rate_limit integer default 60,
  p_expires_at timestamptz default null,
  p_created_by uuid default null,
  p_created_by_user uuid default null,
  p_environment text default 'live'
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
    expires_at, created_by, created_by_user, environment
  ) values (
    p_merchant_id, encode(sha256(convert_to(v_raw, 'UTF8')), 'hex'), v_prefix,
    p_scopes, p_rate_limit, p_expires_at, v_staff, v_user, p_environment
  ) returning id into v_id;
  perform audit.log(
    p_actor_type => case when v_staff is null then 'merchant_user'::public.actor_type else 'staff'::public.actor_type end,
    p_actor_id => coalesce(v_staff, v_user), p_module => 'api', p_action => 'api.key_issued',
    p_target_type => 'api_key', p_target_id => v_id,
    p_after => jsonb_build_object('merchant_id', p_merchant_id, 'scopes', p_scopes,
      'rate_limit', p_rate_limit, 'environment', p_environment)
  );
  return query select v_raw, v_id, v_prefix;
end;
$$;
