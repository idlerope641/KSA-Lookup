-- Security hardening: admin MFA-if-enrolled, tightened RLS, email-bound
-- invitations, device limits (3 default, configurable), security events and
-- expanded admin RPCs. Existing accounts/memberships are preserved.

-- ---------------------------------------------------------------------------
-- Config + membership device limit
-- ---------------------------------------------------------------------------
insert into public.app_config(key, value) values ('device_limit', '3'::jsonb)
on conflict (key) do nothing;

alter table public.memberships add column if not exists device_limit integer;
do $$ begin
  alter table public.memberships add constraint memberships_device_limit_check check (device_limit is null or (device_limit between 1 and 50));
exception when duplicate_object then null; end $$;

create or replace function public.default_device_limit()
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(nullif((select value #>> '{}' from public.app_config where key = 'device_limit'), '')::int, 3);
$$;
revoke all on function public.default_device_limit() from public;

create or replace function public.user_device_limit(p_user uuid)
returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select device_limit from public.memberships where user_id = p_user), public.default_device_limit(), 3);
$$;
revoke all on function public.user_device_limit(uuid) from public;

-- ---------------------------------------------------------------------------
-- Devices + security events (no direct client access; RPC/service role only)
-- ---------------------------------------------------------------------------
create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_key_hash text not null,
  label text not null default 'Device',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique(user_id, device_key_hash)
);
create index if not exists devices_user_active_idx on public.devices(user_id) where revoked_at is null;
create index if not exists devices_last_seen_idx on public.devices(last_seen_at desc);

create table if not exists public.security_events (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists security_events_created_idx on public.security_events(created_at desc);
create index if not exists security_events_user_idx on public.security_events(user_id, created_at desc);

alter table public.devices enable row level security;
alter table public.security_events enable row level security;
revoke all on table public.devices from anon, authenticated;
revoke all on table public.security_events from anon, authenticated;
grant all on table public.devices to service_role;
grant all on table public.security_events to service_role;

-- ---------------------------------------------------------------------------
-- Admin gate: admins with verified MFA factors must use AAL2; admins without
-- an enrolled factor retain email-link AAL1 access (owner-requested).
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid())
    and (
      coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      )
    );
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- ---------------------------------------------------------------------------
-- RLS hardening: remove direct admin write policies, admin invitation select
-- policy (token hashes must not be exposed), revoke direct DML on sensitive tables.
-- ---------------------------------------------------------------------------
drop policy if exists app_admins_admin_all on public.app_admins;
drop policy if exists profiles_admin_all on public.profiles;
drop policy if exists memberships_admin_all on public.memberships;
drop policy if exists invitations_admin_all on public.invitations;

revoke insert, update, delete on public.app_admins, public.memberships, public.invitations, public.audit_log from anon, authenticated;
revoke select on public.invitations from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Device registration / management RPCs
-- ---------------------------------------------------------------------------
create or replace function public.register_device(p_device_key text, p_label text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_row public.devices%rowtype;
  v_limit integer;
  v_active integer;
  v_m public.memberships%rowtype;
begin
  if v_uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if p_device_key is null or length(btrim(p_device_key)) < 16 or length(p_device_key) > 512 then
    raise exception 'invalid device identifier' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('device:' || v_uid::text));
  v_hash := encode(digest(btrim(p_device_key), 'sha256'), 'hex');
  select * into v_m from public.memberships where user_id = v_uid;
  if not found then
    insert into public.memberships(user_id, tier, source, starts_at, expires_at)
    values (v_uid, 'free', 'default', now(), null) returning * into v_m;
  end if;
  select * into v_row from public.devices where user_id = v_uid and device_key_hash = v_hash for update;
  if found then
    if v_row.revoked_at is not null then
      insert into public.security_events(user_id, kind, detail) values (v_uid, 'revoked_device_attempt', jsonb_build_object('device_id', v_row.id));
      return jsonb_build_object('allowed', false, 'reason', 'device_revoked');
    end if;
    update public.devices set last_seen_at = now(), label = coalesce(nullif(btrim(coalesce(p_label, '')), ''), label) where id = v_row.id returning * into v_row;
    select count(*) into v_active from public.devices where user_id = v_uid and revoked_at is null;
    return jsonb_build_object('allowed', true, 'deviceId', v_row.id, 'activeDevices', v_active, 'limit', public.user_device_limit(v_uid));
  end if;
  if v_m.revoked_at is not null or v_m.tier = 'free' or (v_m.expires_at is not null and v_m.expires_at <= now()) then
    return jsonb_build_object('allowed', false, 'reason', 'not_pro');
  end if;
  v_limit := public.user_device_limit(v_uid);
  select count(*) into v_active from public.devices where user_id = v_uid and revoked_at is null;
  if v_active >= v_limit then
    insert into public.security_events(user_id, kind, detail) values (v_uid, 'device_limit_exceeded', jsonb_build_object('limit', v_limit, 'active', v_active));
    return jsonb_build_object('allowed', false, 'reason', 'device_limit_reached', 'limit', v_limit, 'activeDevices', v_active);
  end if;
  insert into public.devices(user_id, device_key_hash, label)
  values (v_uid, v_hash, coalesce(nullif(btrim(coalesce(p_label, '')), ''), 'Device'))
  returning * into v_row;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'device.register', 'device', v_row.id::text, jsonb_build_object('label', v_row.label));
  return jsonb_build_object('allowed', true, 'deviceId', v_row.id, 'activeDevices', v_active + 1, 'limit', v_limit);
end; $$;
revoke all on function public.register_device(text, text) from public;
grant execute on function public.register_device(text, text) to authenticated, service_role;

create or replace function public.list_my_devices()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_limit integer; v_devices jsonb;
begin
  if v_uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  v_limit := public.user_device_limit(v_uid);
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'label', label, 'created_at', created_at, 'last_seen_at', last_seen_at
  ) order by created_at desc), '[]'::jsonb) into v_devices
  from public.devices where user_id = v_uid and revoked_at is null;
  return jsonb_build_object('devices', v_devices, 'limit', v_limit, 'activeDevices', jsonb_array_length(v_devices));
end; $$;
revoke all on function public.list_my_devices() from public;
grant execute on function public.list_my_devices() to authenticated;

create or replace function public.rename_my_device(p_device_id uuid, p_label text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_label text := nullif(btrim(coalesce(p_label, '')), ''); v_row public.devices%rowtype;
begin
  if v_uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  if v_label is null or length(v_label) > 60 then raise exception 'Device name must be 1-60 characters.' using errcode = '22023'; end if;
  update public.devices set label = v_label where id = p_device_id and user_id = v_uid and revoked_at is null returning * into v_row;
  if not found then raise exception 'Device not found.' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', v_row.id, 'label', v_row.label);
end; $$;
revoke all on function public.rename_my_device(uuid, text) from public;
grant execute on function public.rename_my_device(uuid, text) to authenticated;

create or replace function public.remove_my_device(p_device_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); v_row public.devices%rowtype; v_active integer; v_recent integer;
begin
  if v_uid is null then raise exception 'sign in required' using errcode = '42501'; end if;
  update public.devices set revoked_at = now() where id = p_device_id and user_id = v_uid and revoked_at is null returning * into v_row;
  if not found then raise exception 'Device not found or already removed.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'device.remove', 'device', v_row.id::text, jsonb_build_object('label', v_row.label));
  select count(*) into v_recent from public.devices where user_id = v_uid and revoked_at is not null and revoked_at > now() - interval '24 hours';
  if v_recent >= 3 then
    insert into public.security_events(user_id, kind, detail) values (v_uid, 'device_churn', jsonb_build_object('removed_last_24h', v_recent));
  end if;
  select count(*) into v_active from public.devices where user_id = v_uid and revoked_at is null;
  return jsonb_build_object('removed', true, 'activeDevices', v_active, 'limit', public.user_device_limit(v_uid));
end; $$;
revoke all on function public.remove_my_device(uuid) from public;
grant execute on function public.remove_my_device(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Invitations: email-bound, safer atomic redemption, admin-safe listing RPC
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_invitation(
  p_recipient_name text default null, p_recipient_email text default null, p_agency_name text default null,
  p_state_id text default 'ks', p_access_kind text default 'beta', p_access_days integer default 60,
  p_redemption_days integer default 14, p_notes text default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_token text; v_hash text; v_id uuid; v_email text; v_redemption_expires timestamptz;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_state_id is null or p_state_id <> 'ks' then raise exception 'Only Kansas is operational; invitations cannot assign another state.' using errcode = '22023'; end if;
  v_email := nullif(lower(btrim(coalesce(p_recipient_email, ''))), '');
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid recipient email is required for beta and complimentary invitations.' using errcode = '22023';
  end if;
  if p_access_kind not in ('beta', 'complimentary') then raise exception 'Invalid access kind.' using errcode = '22023'; end if;
  if p_access_kind = 'beta' then
    if p_access_days is null or p_access_days < 1 or p_access_days > 3650 then raise exception 'Beta access duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
  else
    p_access_days := null;
  end if;
  v_redemption_expires := now() + make_interval(days => greatest(1, least(coalesce(p_redemption_days, 14), 365)));
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes)
  values (v_hash, nullif(btrim(coalesce(p_recipient_name, '')), ''), v_email, nullif(btrim(coalesce(p_agency_name, '')), ''), p_state_id, p_access_kind,
    p_access_days, v_redemption_expires, 'pending', auth.uid(), null, nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.create', 'invitation', v_id::text, jsonb_build_object('access_kind', p_access_kind, 'access_days', p_access_days, 'recipient_email', v_email, 'state_id', p_state_id));
  return jsonb_build_object('id', v_id, 'token', v_token, 'accessKind', p_access_kind, 'accessDays', p_access_days, 'redemptionExpiresAt', v_redemption_expires, 'recipientEmail', v_email);
end; $$;

create or replace function public.redeem_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_hash text; v_inv public.invitations%rowtype; v_tier text; v_expires timestamptz;
begin
  if v_uid is null then raise exception 'Sign in is required to redeem an invitation.' using errcode = '42501'; end if;
  if p_token is null or length(btrim(p_token)) < 20 then
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  v_hash := encode(digest(btrim(p_token), 'sha256'), 'hex');
  select lower(coalesce((select email from auth.users where id = v_uid), auth.jwt() ->> 'email', '')) into v_email;
  select * into v_inv from public.invitations where token_hash = v_hash for update;
  if not found then raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023'; end if;
  if v_inv.status = 'pending' and v_inv.redemption_expires_at <= now() then
    update public.invitations set status = 'expired' where id = v_inv.id;
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  if v_inv.status <> 'pending' then
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  if v_inv.recipient_email is not null and lower(btrim(v_inv.recipient_email)) <> v_email then
    insert into public.security_events(user_id, kind, detail) values (v_uid, 'invitation_email_mismatch', jsonb_build_object('invitation_id', v_inv.id));
    raise exception 'This invitation is restricted to a different email address.' using errcode = '42501';
  end if;
  if v_inv.state_id <> 'ks' then raise exception 'Invitation state is not operational.' using errcode = '22023'; end if;
  v_expires := case when v_inv.access_kind = 'beta' then now() + make_interval(days => v_inv.access_days) else null end;
  update public.invitations
     set status = 'redeemed', redeemed_by = v_uid, redeemed_at = now(), membership_expires_at = v_expires
   where id = v_inv.id and status = 'pending';
  v_tier := case when v_inv.access_kind = 'complimentary' then 'complimentary' else 'beta' end;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at, revoked_at, updated_at)
  values (v_uid, v_tier, 'invitation:' || v_inv.id::text, now(), v_expires, null, now())
  on conflict (user_id) do update set tier = excluded.tier, source = excluded.source, starts_at = now(), expires_at = excluded.expires_at, revoked_at = null, updated_at = now();
  update public.profiles set primary_state = v_inv.state_id where id = v_uid;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object('tier', v_tier, 'stateId', v_inv.state_id, 'expiresAt', v_expires, 'indefinite', v_expires is null, 'redeemedAt', now());
end; $$;

create or replace function public.admin_list_invitations()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'recipient_name', i.recipient_name, 'recipient_email', i.recipient_email, 'agency_name', i.agency_name,
    'state_id', i.state_id, 'access_kind', i.access_kind, 'access_days', i.access_days,
    'redemption_expires_at', i.redemption_expires_at,
    'status', case when i.status = 'pending' and i.redemption_expires_at <= now() then 'expired' else i.status end,
    'created_by', i.created_by, 'created_at', i.created_at, 'redeemed_by', i.redeemed_by, 'redeemed_at', i.redeemed_at,
    'membership_expires_at', i.membership_expires_at, 'revoked_at', i.revoked_at, 'notes', i.notes,
    'redeemed_by_email', coalesce(rp.email, ru.email), 'redeemed_by_name', rp.display_name
  ) order by i.created_at desc), '[]'::jsonb) into v
  from public.invitations i
  left join public.profiles rp on rp.id = i.redeemed_by
  left join auth.users ru on ru.id = i.redeemed_by;
  return v;
end; $$;
revoke all on function public.admin_list_invitations() from public;
grant execute on function public.admin_list_invitations() to authenticated;

-- ---------------------------------------------------------------------------
-- Admin device / security RPCs + expanded stats
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_devices()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'user_id', d.user_id, 'email', coalesce(p.email, u.email), 'label', d.label,
    'created_at', d.created_at, 'last_seen_at', d.last_seen_at, 'revoked_at', d.revoked_at,
    'device_limit', public.user_device_limit(d.user_id)
  ) order by d.last_seen_at desc), '[]'::jsonb) into v
  from public.devices d left join public.profiles p on p.id = d.user_id left join auth.users u on u.id = d.user_id;
  return v;
end; $$;
revoke all on function public.admin_list_devices() from public;
grant execute on function public.admin_list_devices() to authenticated;

create or replace function public.admin_remove_device(p_device_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.devices%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  update public.devices set revoked_at = now() where id = p_device_id and revoked_at is null returning * into v_row;
  if not found then raise exception 'Device not found or already removed.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'device.admin_remove', 'device', v_row.id::text, jsonb_build_object('user_id', v_row.user_id, 'label', v_row.label));
  return jsonb_build_object('removed', true, 'deviceId', v_row.id);
end; $$;
revoke all on function public.admin_remove_device(uuid) from public;
grant execute on function public.admin_remove_device(uuid) to authenticated;

create or replace function public.admin_set_device_limit(p_user uuid, p_limit integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.memberships%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_limit is not null and (p_limit < 1 or p_limit > 50) then raise exception 'Device limit must be between 1 and 50 (or null for default).' using errcode = '22023'; end if;
  update public.memberships set device_limit = p_limit, updated_at = now() where user_id = p_user returning * into v_row;
  if not found then raise exception 'Membership not found.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'membership.device_limit', 'user', p_user::text, jsonb_build_object('device_limit', p_limit));
  return jsonb_build_object('userId', p_user, 'deviceLimit', v_row.device_limit, 'effectiveLimit', public.user_device_limit(p_user));
end; $$;
revoke all on function public.admin_set_device_limit(uuid, integer) from public;
grant execute on function public.admin_set_device_limit(uuid, integer) to authenticated;

create or replace function public.admin_security_events(p_limit integer default 100)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(x.obj order by x.created_at desc), '[]'::jsonb) into v from (
    select se.created_at, jsonb_build_object(
      'id', se.id, 'user_id', se.user_id, 'email', coalesce(p.email, u.email), 'kind', se.kind,
      'detail', se.detail, 'created_at', se.created_at
    ) as obj
    from public.security_events se
    left join public.profiles p on p.id = se.user_id
    left join auth.users u on u.id = se.user_id
    order by se.created_at desc
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ) x;
  return v;
end; $$;
revoke all on function public.admin_security_events(integer) from public;
grant execute on function public.admin_security_events(integer) to authenticated;

create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'registeredUsers', (select count(*) from public.profiles),
    'activeBetaTesters', (select count(*) from public.memberships where tier = 'beta' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'pendingInvitations', (select count(*) from public.invitations where status = 'pending' and redemption_expires_at > now()),
    'expiredBeta', (select count(*) from public.memberships where tier = 'beta' and expires_at is not null and expires_at <= now()),
    'temporaryComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is not null and expires_at > now() and revoked_at is null),
    'indefiniteComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is null and revoked_at is null),
    'freeRegisteredUsers', (select count(*) from public.memberships where tier = 'free' and (revoked_at is null)),
    'activePro', (select count(*) from public.memberships where tier = 'pro' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'activeFree', (select count(*) from public.memberships where revoked_at is not null or tier = 'free' or (expires_at is not null and expires_at <= now())),
    'expiredMemberships', (select count(*) from public.memberships where expires_at is not null and expires_at <= now() and revoked_at is null),
    'revokedMemberships', (select count(*) from public.memberships where revoked_at is not null),
    'expiredInvitations', (select count(*) from public.invitations where status = 'expired' or (status = 'pending' and redemption_expires_at <= now())),
    'revokedInvitations', (select count(*) from public.invitations where status = 'revoked'),
    'totalDevices', (select count(*) from public.devices where revoked_at is null),
    'securityFlagCount', (select count(*) from public.security_events where created_at > now() - interval '7 days'),
    'usersByState', (select coalesce(jsonb_object_agg(primary_state, c), '{}'::jsonb) from (select primary_state, count(*) c from public.profiles group by primary_state) s),
    'operationalStates', (select coalesce(jsonb_agg(state_id order by state_id), '[]'::jsonb) from public.state_settings where enabled),
    'totalInvitations', (select count(*) from public.invitations),
    'redeemedInvitations', (select count(*) from public.invitations where status = 'redeemed'),
    'serverTime', now()
  ) into v;
  return v;
end; $$;
