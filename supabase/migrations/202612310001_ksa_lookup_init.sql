-- KSA Lookup backend schema (separate Supabase project; never shared with My 10-21).
-- Anonymous legal reference use does not touch this schema. Supabase is used
-- only for optional accounts, invitations, memberships/entitlements, admin
-- audit logs, state preferences and application configuration.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  primary_state text not null default 'ks',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.memberships (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  tier text not null default 'free' check (tier in ('free', 'beta', 'pro', 'complimentary')),
  source text not null default 'default',
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  recipient_name text,
  recipient_email text,
  agency_name text,
  state_id text not null default 'ks',
  access_kind text not null default 'beta' check (access_kind in ('beta', 'complimentary')),
  access_days integer check (access_days is null or (access_days between 1 and 3650)),
  redemption_expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'redeemed', 'revoked', 'expired')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  redeemed_by uuid references auth.users(id),
  redeemed_at timestamptz,
  membership_expires_at timestamptz,
  revoked_at timestamptz,
  notes text,
  constraint invitation_duration_check check (
    (access_kind = 'beta' and access_days is not null)
    or (access_kind = 'complimentary' and access_days is null)
  )
);
create index if not exists invitations_status_idx on public.invitations(status, redemption_expires_at);
create index if not exists invitations_email_idx on public.invitations(lower(recipient_email));

create table if not exists public.audit_log (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on public.audit_log(created_at desc);

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

create table if not exists public.state_settings (
  state_id text primary key,
  availability text not null default 'coming-soon'
    check (availability in ('active', 'internal-development', 'private-beta', 'coming-soon', 'unavailable')),
  enabled boolean not null default false,
  legal_database_version text,
  notes text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);

insert into public.state_settings(state_id, availability, enabled, legal_database_version, notes)
values ('ks', 'active', true, '2.0.0', 'Only operational state: verified K.S.A., K.A.R., KDWP, case-law, federal references and legislative news.')
on conflict (state_id) do nothing;
insert into public.state_settings(state_id, availability, enabled, notes)
select s, 'coming-soon', false, 'No verified legal database module; not operational.'
from unnest(array['al','ak','az','ar','ca','co','ct','de','fl','ga','hi','id','il','in','ia','ky','la','me','md','ma','mi','mn','ms','mo','mt','ne','nv','nh','nj','nm','ny','nc','nd','oh','ok','or','pa','ri','sc','sd','tn','tx','ut','vt','va','wa','wv','wi','wy']) as s
on conflict (state_id) do nothing;

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at before update on public.profiles
for each row execute function public.set_updated_at();

-- New accounts get a Free profile. Administrator access is NEVER granted
-- automatically; it must be inserted into app_admins by an existing operator.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles(id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'display_name', split_part(coalesce(new.email, ''), '@', 1)))
  on conflict (id) do nothing;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at)
  values (new.id, 'free', 'default', now(), null)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- Prevent activating a state that has no verified/operational legal database.
-- Kansas is currently the only state allowed to be enabled.
create or replace function public.enforce_state_activation()
returns trigger language plpgsql as $$
begin
  if new.enabled and (new.state_id <> 'ks' or new.availability <> 'active') then
    raise exception 'State % cannot be enabled: no verified operational legal module exists.', new.state_id using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists state_settings_activation on public.state_settings;
create trigger state_settings_activation before insert or update on public.state_settings
for each row execute function public.enforce_state_activation();

-- ---------------------------------------------------------------------------
-- Invitation creation / redemption (token is stored only as SHA-256 hash)
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_invitation(
  p_recipient_name text default null,
  p_recipient_email text default null,
  p_agency_name text default null,
  p_state_id text default 'ks',
  p_access_kind text default 'beta',
  p_access_days integer default 60,
  p_redemption_days integer default 14,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_token text;
  v_hash text;
  v_id uuid;
  v_expires timestamptz;
  v_redemption_expires timestamptz := now() + make_interval(days => greatest(1, least(coalesce(p_redemption_days, 14), 365)));
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  if p_state_id is null or p_state_id <> 'ks' then
    raise exception 'Only Kansas is operational; invitations cannot assign another state.' using errcode = '22023';
  end if;
  if p_access_kind not in ('beta', 'complimentary') then
    raise exception 'Invalid access kind.' using errcode = '22023';
  end if;
  if p_access_kind = 'beta' then
    if p_access_days is null or p_access_days < 1 or p_access_days > 3650 then
      raise exception 'Beta access duration must be between 1 and 3650 days.' using errcode = '22023';
    end if;
    v_expires := null;
  else
    v_expires := null; -- complimentary invitation grants indefinite Pro access
  end if;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(
    token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days,
    redemption_expires_at, status, created_by, membership_expires_at, notes
  )
  values (
    v_hash, nullif(btrim(coalesce(p_recipient_name, '')), ''), nullif(lower(btrim(coalesce(p_recipient_email, ''))), ''),
    nullif(btrim(coalesce(p_agency_name, '')), ''), p_state_id, p_access_kind,
    case when p_access_kind = 'beta' then p_access_days else null end,
    v_redemption_expires, 'pending', auth.uid(), v_expires, nullif(btrim(coalesce(p_notes, '')), '')
  ) returning id into v_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.create', 'invitation', v_id::text,
    jsonb_build_object('access_kind', p_access_kind, 'access_days', p_access_days, 'recipient_email', lower(btrim(coalesce(p_recipient_email, ''))), 'state_id', p_state_id));
  return jsonb_build_object(
    'id', v_id,
    'token', v_token,
    'accessKind', p_access_kind,
    'accessDays', case when p_access_kind = 'beta' then p_access_days else null end,
    'redemptionExpiresAt', v_redemption_expires
  );
end;
$$;

create or replace function public.admin_regenerate_invitation(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare v_token text; v_row public.invitations%rowtype;
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  select * into v_row from public.invitations where id = p_id for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'P0002'; end if;
  if v_row.status = 'redeemed' then raise exception 'Redeemed invitations cannot be replaced; issue a new invitation.' using errcode = '22023'; end if;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  update public.invitations
     set token_hash = encode(digest(v_token, 'sha256'), 'hex'),
         status = 'pending', revoked_at = null,
         redemption_expires_at = now() + interval '14 days'
   where id = p_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.regenerate', 'invitation', p_id::text, '{}'::jsonb);
  return jsonb_build_object('id', p_id, 'token', v_token, 'redemptionExpiresAt', now() + interval '14 days');
end;
$$;

create or replace function public.admin_revoke_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  update public.invitations set status = 'revoked', revoked_at = now() where id = p_id and status = 'pending';
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.revoke', 'invitation', p_id::text, '{}'::jsonb);
end;
$$;

-- Atomic, single-use redemption. The beta period begins when the invitation is
-- redeemed (not when it was created); redemption expiry is separate from
-- membership expiry. Complimentary invitations have no membership expiration.
create or replace function public.redeem_invitation(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_hash text;
  v_inv public.invitations%rowtype;
  v_tier text;
  v_expires timestamptz;
begin
  if v_uid is null then
    raise exception 'Sign in is required to redeem an invitation.' using errcode = '42501';
  end if;
  if p_token is null or length(btrim(p_token)) < 20 then
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  v_hash := encode(digest(btrim(p_token), 'sha256'), 'hex');
  -- Single UPDATE is atomic: concurrent redemption attempts cannot both match.
  update public.invitations
     set status = 'redeemed',
         redeemed_by = v_uid,
         redeemed_at = now(),
         membership_expires_at = case when access_kind = 'beta' then now() + make_interval(days => access_days) else null end
   where token_hash = v_hash
     and status = 'pending'
     and redemption_expires_at > now()
  returning * into v_inv;
  if not found then
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  -- Invitations are currently only valid for operational states (Kansas).
  if v_inv.state_id <> 'ks' then
    raise exception 'Invitation state is not operational.' using errcode = '22023';
  end if;
  v_tier := case when v_inv.access_kind = 'complimentary' then 'complimentary' else 'beta' end;
  v_expires := v_inv.membership_expires_at;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at, revoked_at, updated_at)
  values (v_uid, v_tier, 'invitation:' || v_inv.id::text, now(), v_expires, null, now())
  on conflict (user_id) do update
    set tier = excluded.tier,
        source = excluded.source,
        starts_at = now(),
        expires_at = excluded.expires_at,
        revoked_at = null,
        updated_at = now();
  update public.profiles set primary_state = v_inv.state_id where id = v_uid;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object(
    'tier', v_tier,
    'stateId', v_inv.state_id,
    'expiresAt', v_expires,
    'indefinite', v_expires is null,
    'redeemedAt', now()
  );
end;
$$;

-- Administrator membership controls (audited; all server-side).
create or replace function public.admin_set_membership(p_user uuid, p_tier text, p_days integer default null)
returns public.memberships
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.memberships%rowtype; v_expires timestamptz;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_tier not in ('free', 'beta', 'pro', 'complimentary') then raise exception 'Invalid tier.' using errcode = '22023'; end if;
  if p_tier in ('free') then
    v_expires := null;
  elsif p_tier in ('beta', 'pro') and p_days is not null then
    if p_days < 1 or p_days > 3650 then raise exception 'Duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
    v_expires := now() + make_interval(days => p_days);
  elsif p_tier = 'complimentary' and p_days is not null then
    if p_days < 1 or p_days > 3650 then raise exception 'Duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
    v_expires := now() + make_interval(days => p_days);
  else
    v_expires := null; -- indefinite complimentary/pro or free
  end if;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at, revoked_at, updated_at)
  values (p_user, p_tier, case when p_days is null and p_tier in ('complimentary', 'pro') then 'admin-indefinite' else 'admin-grant' end, now(), v_expires, null, now())
  on conflict (user_id) do update
    set tier = excluded.tier, source = excluded.source, starts_at = now(), expires_at = excluded.expires_at, revoked_at = null, updated_at = now()
  returning * into v_row;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'membership.set', 'user', p_user::text, jsonb_build_object('tier', p_tier, 'days', p_days));
  return v_row;
end;
$$;

create or replace function public.admin_extend_membership(p_user uuid, p_days integer)
returns public.memberships
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.memberships%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 3650 then raise exception 'Duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
  update public.memberships
     set expires_at = greatest(coalesce(expires_at, now()), now()) + make_interval(days => p_days),
         revoked_at = null, updated_at = now()
   where user_id = p_user
  returning * into v_row;
  if not found then raise exception 'Membership not found.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'membership.extend', 'user', p_user::text, jsonb_build_object('days', p_days));
  return v_row;
end;
$$;

create or replace function public.admin_revoke_membership(p_user uuid)
returns public.memberships
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.memberships%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  update public.memberships
     set tier = 'free', source = 'revoked', expires_at = null, revoked_at = now(), updated_at = now()
   where user_id = p_user
  returning * into v_row;
  if not found then raise exception 'Membership not found.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'membership.revoke', 'user', p_user::text, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function public.admin_set_state(
  p_state_id text, p_enabled boolean, p_availability text default null, p_legal_database_version text default null, p_notes text default null
)
returns public.state_settings
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_row public.state_settings%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  update public.state_settings
     set enabled = p_enabled,
         availability = coalesce(p_availability, availability),
         legal_database_version = coalesce(p_legal_database_version, legal_database_version),
         notes = coalesce(p_notes, notes),
         updated_at = now(), updated_by = auth.uid()
   where state_id = p_state_id
  returning * into v_row;
  if not found then raise exception 'State not found.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'state.update', 'state', p_state_id, jsonb_build_object('enabled', p_enabled, 'availability', v_row.availability));
  return v_row;
end;
$$;

create or replace function public.admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'registeredUsers', (select count(*) from public.profiles),
    'activeBetaTesters', (select count(*) from public.memberships where tier = 'beta' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'pendingInvitations', (select count(*) from public.invitations where status = 'pending' and redemption_expires_at > now()),
    'expiredBeta', (select count(*) from public.memberships where tier = 'beta' and expires_at is not null and expires_at <= now()),
    'temporaryComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is not null and expires_at > now()),
    'indefiniteComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is null and revoked_at is null),
    'freeRegisteredUsers', (select count(*) from public.memberships where tier = 'free'),
    'activePro', (select count(*) from public.memberships where tier = 'pro' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'usersByState', (select coalesce(jsonb_object_agg(primary_state, c), '{}'::jsonb) from (select primary_state, count(*) c from public.profiles group by primary_state) s),
    'operationalStates', (select coalesce(jsonb_agg(state_id order by state_id), '[]'::jsonb) from public.state_settings where enabled),
    'totalInvitations', (select count(*) from public.invitations),
    'redeemedInvitations', (select count(*) from public.invitations where status = 'redeemed'),
    'serverTime', now()
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.app_admins enable row level security;
alter table public.profiles enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_log enable row level security;
alter table public.app_config enable row level security;
alter table public.state_settings enable row level security;

-- app_admins: an authenticated user may only check whether they are an admin.
drop policy if exists app_admins_select_self on public.app_admins;
create policy app_admins_select_self on public.app_admins for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists app_admins_admin_all on public.app_admins;
create policy app_admins_admin_all on public.app_admins for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- profiles
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
drop policy if exists profiles_admin_all on public.profiles;
create policy profiles_admin_all on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- memberships: users read their own; only admins (or security-definer RPCs) write.
drop policy if exists memberships_select_own on public.memberships;
create policy memberships_select_own on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists memberships_admin_all on public.memberships;
create policy memberships_admin_all on public.memberships for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- invitations: admin-only direct access; redemption happens through the
-- security-definer redeem_invitation() function without exposing token hashes.
drop policy if exists invitations_admin_all on public.invitations;
create policy invitations_admin_all on public.invitations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- audit log: append-only through security-definer RPCs; admins may read.
drop policy if exists audit_log_admin_select on public.audit_log;
create policy audit_log_admin_select on public.audit_log for select to authenticated
  using (public.is_admin());

-- app config: readable by authenticated users (never contains secrets); admins write.
drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select to authenticated using (true);
drop policy if exists app_config_admin_write on public.app_config;
create policy app_config_admin_write on public.app_config for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- state settings: readable by everyone (anonymous public config); admins write
-- through admin_set_state(), and the trigger blocks unverified activation.
drop policy if exists state_settings_read on public.state_settings;
create policy state_settings_read on public.state_settings for select to anon, authenticated using (true);
drop policy if exists state_settings_admin_write on public.state_settings;
create policy state_settings_admin_write on public.state_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Function execution grants: only the RPCs intended for clients.
revoke all on function public.admin_create_invitation(text, text, text, text, text, integer, integer, text) from public;
revoke all on function public.admin_regenerate_invitation(uuid) from public;
revoke all on function public.admin_revoke_invitation(uuid) from public;
revoke all on function public.redeem_invitation(text) from public;
revoke all on function public.admin_set_membership(uuid, text, integer) from public;
revoke all on function public.admin_extend_membership(uuid, integer) from public;
revoke all on function public.admin_revoke_membership(uuid) from public;
revoke all on function public.admin_set_state(text, boolean, text, text, text) from public;
revoke all on function public.admin_stats() from public;
grant execute on function public.admin_create_invitation(text, text, text, text, text, integer, integer, text) to authenticated;
grant execute on function public.admin_regenerate_invitation(uuid) to authenticated;
grant execute on function public.admin_revoke_invitation(uuid) to authenticated;
grant execute on function public.redeem_invitation(text) to authenticated;
grant execute on function public.admin_set_membership(uuid, text, integer) to authenticated;
grant execute on function public.admin_extend_membership(uuid, integer) to authenticated;
grant execute on function public.admin_revoke_membership(uuid) to authenticated;
grant execute on function public.admin_set_state(text, boolean, text, text, text) to authenticated;
grant execute on function public.admin_stats() to authenticated;

-- Service role bypasses RLS for maintenance/Edge Functions; never expose its key
-- in the frontend. No anon write policies exist anywhere.
