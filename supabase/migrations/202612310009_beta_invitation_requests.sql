-- Public beta invitation request system.
-- Anonymous users have no table access; public submission goes through the
-- secured beta-request Edge Function. Only administrators with the existing
-- is_admin()/MFA gate may list/review/approve/decline requests. Plaintext
-- invitation tokens are never stored; approval/reissue RPCs return a token
-- once to the trusted Edge Function for email delivery.

create table if not exists public.beta_invitation_requests (
  id uuid primary key default gen_random_uuid(),
  applicant_name text not null check (length(applicant_name) between 2 and 120),
  email text not null check (email = lower(btrim(email)) and length(email) between 5 and 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  agency text not null check (length(agency) between 2 and 160),
  state text not null check (state ~ '^[A-Z]{2}$'),
  position text check (position is null or length(position) <= 120),
  reason text check (reason is null or length(reason) <= 1000),
  submitted_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'invitation_sent', 'redeemed')),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  admin_notes text check (admin_notes is null or length(admin_notes) <= 2000),
  invitation_id uuid references public.invitations(id) on delete set null,
  email_delivery_status text not null default 'not_sent' check (email_delivery_status in ('not_sent', 'sending', 'provider_accepted', 'failed')),
  email_provider_id text check (email_provider_id is null or length(email_provider_id) <= 200),
  email_delivery_error text check (email_delivery_error is null or length(email_delivery_error) <= 500),
  email_attempted_at timestamptz,
  email_provider_accepted_at timestamptz,
  email_attempt_count integer not null default 0 check (email_attempt_count between 0 and 1000),
  email_delivery_confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint beta_invitation_requests_active_invitation_check check (status in ('pending', 'declined') or invitation_id is not null)
);

create unique index if not exists beta_invitation_requests_active_email_idx
  on public.beta_invitation_requests(email)
  where status in ('pending', 'approved', 'invitation_sent');
create unique index if not exists beta_invitation_requests_invitation_idx
  on public.beta_invitation_requests(invitation_id)
  where invitation_id is not null;
create index if not exists beta_invitation_requests_status_idx on public.beta_invitation_requests(status, submitted_at desc);
create index if not exists beta_invitation_requests_submitted_idx on public.beta_invitation_requests(submitted_at desc);

drop trigger if exists beta_invitation_requests_updated_at on public.beta_invitation_requests;
create trigger beta_invitation_requests_updated_at before update on public.beta_invitation_requests
for each row execute function public.set_updated_at();

-- Minimal-retention abuse-prevention tables (service-role/Edge Function only).
create table if not exists public.beta_request_rate_limits (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  count integer not null check (count >= 1),
  window_started_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table if not exists public.beta_request_anti_bot_nonces (
  nonce_hash text primary key check (nonce_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
create index if not exists beta_request_rate_limits_expires_idx on public.beta_request_rate_limits(expires_at);
create index if not exists beta_request_anti_bot_nonces_expires_idx on public.beta_request_anti_bot_nonces(expires_at);

alter table public.beta_invitation_requests enable row level security;
alter table public.beta_request_rate_limits enable row level security;
alter table public.beta_request_anti_bot_nonces enable row level security;
revoke all on table public.beta_invitation_requests from public, anon, authenticated;
revoke all on table public.beta_request_rate_limits from public, anon, authenticated;
revoke all on table public.beta_request_anti_bot_nonces from public, anon, authenticated;
grant all on table public.beta_invitation_requests to service_role;
grant all on table public.beta_request_rate_limits to service_role;
grant all on table public.beta_request_anti_bot_nonces to service_role;

-- Configurable retention defaults (owner can change via admin RPC).
insert into public.app_config(key, value) values
  ('beta_request_retention', '{"declined_days":90,"abandoned_pending_days":180}'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Abuse-prevention helpers (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.beta_request_rate_limit(p_key_hash text, p_limit integer, p_window_seconds integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_now timestamptz := now(); v_row public.beta_request_rate_limits%rowtype;
begin
  if p_key_hash is null or p_key_hash !~ '^[0-9a-f]{64}$' or p_limit is null or p_limit < 1 or p_limit > 10000 or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'invalid rate limit parameters' using errcode = '22023';
  end if;
  delete from public.beta_request_rate_limits where expires_at < v_now - interval '1 day';
  insert into public.beta_request_rate_limits(key_hash, count, window_started_at, expires_at)
  values (p_key_hash, 1, v_now, v_now + make_interval(secs => p_window_seconds))
  on conflict (key_hash) do update set
    count = case when public.beta_request_rate_limits.expires_at <= v_now then 1 else public.beta_request_rate_limits.count + 1 end,
    window_started_at = case when public.beta_request_rate_limits.expires_at <= v_now then v_now else public.beta_request_rate_limits.window_started_at end,
    expires_at = case when public.beta_request_rate_limits.expires_at <= v_now then v_now + make_interval(secs => p_window_seconds) else public.beta_request_rate_limits.expires_at end
  returning * into v_row;
  return jsonb_build_object('allowed', v_row.count <= p_limit, 'count', v_row.count, 'limit', p_limit, 'retryAfterSeconds', greatest(1, ceil(extract(epoch from (v_row.expires_at - v_now)))::int));
end; $$;
revoke all on function public.beta_request_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.beta_request_rate_limit(text, integer, integer) to service_role;

create or replace function public.beta_request_consume_nonce(p_nonce_hash text, p_expires_at timestamptz)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare v_rows integer := 0;
begin
  if p_nonce_hash is null or p_nonce_hash !~ '^[0-9a-f]{64}$' or p_expires_at is null then
    raise exception 'invalid nonce parameters' using errcode = '22023';
  end if;
  delete from public.beta_request_anti_bot_nonces where expires_at < now();
  insert into public.beta_request_anti_bot_nonces(nonce_hash, expires_at) values (p_nonce_hash, p_expires_at)
  on conflict (nonce_hash) do nothing;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end; $$;
revoke all on function public.beta_request_consume_nonce(text, timestamptz) from public, anon, authenticated;
grant execute on function public.beta_request_consume_nonce(text, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Retention maintenance (declined + abandoned pending requests, expired abuse data)
-- ---------------------------------------------------------------------------
create or replace function public.prune_beta_requests()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_cfg jsonb; v_declined integer := 90; v_pending integer := 180; v_d integer := 0; v_p integer := 0; v_n integer := 0; v_r integer := 0;
begin
  select value into v_cfg from public.app_config where key = 'beta_request_retention';
  if v_cfg is not null then
    v_declined := greatest(1, least(coalesce((v_cfg->>'declined_days')::int, 90), 3650));
    v_pending := greatest(1, least(coalesce((v_cfg->>'abandoned_pending_days')::int, 180), 3650));
  end if;
  delete from public.beta_invitation_requests where status = 'declined' and coalesce(reviewed_at, submitted_at) < now() - make_interval(days => v_declined);
  get diagnostics v_d = row_count;
  delete from public.beta_invitation_requests where status = 'pending' and submitted_at < now() - make_interval(days => v_pending);
  get diagnostics v_p = row_count;
  delete from public.beta_request_anti_bot_nonces where expires_at < now();
  get diagnostics v_n = row_count;
  delete from public.beta_request_rate_limits where expires_at < now() - interval '1 day';
  get diagnostics v_r = row_count;
  return jsonb_build_object('declinedRequestsPruned', v_d, 'abandonedPendingPruned', v_p, 'noncesPruned', v_n, 'rateLimitsPruned', v_r, 'declinedDays', v_declined, 'abandonedPendingDays', v_pending, 'ranAt', now());
end; $$;
revoke all on function public.prune_beta_requests() from public, anon, authenticated;
grant execute on function public.prune_beta_requests() to service_role;

select cron.schedule('cophub-prune-beta-requests', '40 3 * * *', $$select public.prune_beta_requests()$$)
where not exists (select 1 from cron.job where jobname = 'cophub-prune-beta-requests');

create or replace function public.admin_set_beta_request_retention(p_declined_days integer, p_abandoned_pending_days integer)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  if p_declined_days is null or p_abandoned_pending_days is null or p_declined_days < 1 or p_declined_days > 3650 or p_abandoned_pending_days < 1 or p_abandoned_pending_days > 3650 then
    raise exception 'Retention periods must be between 1 and 3650 days.' using errcode = '22023';
  end if;
  insert into public.app_config(key, value, updated_at, updated_by)
  values ('beta_request_retention', jsonb_build_object('declined_days', p_declined_days, 'abandoned_pending_days', p_abandoned_pending_days), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.retention_update', 'app_config', 'beta_request_retention', jsonb_build_object('declined_days', p_declined_days, 'abandoned_pending_days', p_abandoned_pending_days));
  return jsonb_build_object('declined_days', p_declined_days, 'abandoned_pending_days', p_abandoned_pending_days);
end; $$;
revoke all on function public.admin_set_beta_request_retention(integer, integer) from public, anon;
grant execute on function public.admin_set_beta_request_retention(integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Administrator request management RPCs (is_admin / MFA gated; no direct table access)
-- ---------------------------------------------------------------------------
create or replace function public.admin_beta_request_counts()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pending', (select count(*)::int from public.beta_invitation_requests where status = 'pending'),
    'approved', (select count(*)::int from public.beta_invitation_requests where status in ('approved', 'invitation_sent', 'redeemed')),
    'declined', (select count(*)::int from public.beta_invitation_requests where status = 'declined'),
    'invitationSent', (select count(*)::int from public.beta_invitation_requests where status in ('invitation_sent', 'redeemed')),
    'emailFailed', (select count(*)::int from public.beta_invitation_requests where email_delivery_status = 'failed'),
    'all', (select count(*)::int from public.beta_invitation_requests),
    'retention', coalesce((select value from public.app_config where key = 'beta_request_retention'), '{"declined_days":90,"abandoned_pending_days":180}'::jsonb)
  );
end; $$;
revoke all on function public.admin_beta_request_counts() from public, anon;
grant execute on function public.admin_beta_request_counts() to authenticated;

create or replace function public.admin_list_beta_requests(p_status text default null, p_search text default null)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_status text := lower(btrim(coalesce(p_status, ''))); v_q text := lower(btrim(coalesce(p_search, ''))); v_rows jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  if v_status in ('', 'all') then v_status := null; end if;
  if v_status is not null and v_status not in ('pending', 'approved', 'declined') then raise exception 'Invalid request filter.' using errcode = '22023'; end if;
  if length(v_q) > 120 then raise exception 'Search term is too long.' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'applicant_name', r.applicant_name, 'email', r.email, 'agency', r.agency, 'state', r.state,
    'position', r.position, 'reason', r.reason, 'submitted_at', r.submitted_at, 'status', r.status,
    'reviewed_at', r.reviewed_at, 'reviewed_by', r.reviewed_by, 'reviewed_by_email', coalesce(rp.email, ru.email),
    'admin_notes', r.admin_notes, 'invitation_id', r.invitation_id,
    'invitation_status', i.status, 'invitation_access_kind', i.access_kind, 'invitation_access_days', i.access_days,
    'invitation_redemption_expires_at', i.redemption_expires_at, 'invitation_redeemed_at', i.redeemed_at,
    'email_delivery_status', r.email_delivery_status, 'email_provider_id', r.email_provider_id,
    'email_delivery_error', r.email_delivery_error, 'email_attempted_at', r.email_attempted_at,
    'email_provider_accepted_at', r.email_provider_accepted_at, 'email_attempt_count', r.email_attempt_count,
    'email_delivery_confirmed', r.email_delivery_confirmed
  ) order by r.submitted_at desc), '[]'::jsonb) into v_rows
  from public.beta_invitation_requests r
  left join public.invitations i on i.id = r.invitation_id
  left join public.profiles rp on rp.id = r.reviewed_by
  left join auth.users ru on ru.id = r.reviewed_by
  where (v_status is null or (v_status = 'pending' and r.status = 'pending') or (v_status = 'approved' and r.status in ('approved', 'invitation_sent', 'redeemed')) or (v_status = 'declined' and r.status = 'declined'))
    and (v_q = '' or position(v_q in lower(coalesce(r.applicant_name, '') || ' ' || r.email || ' ' || r.agency || ' ' || r.state || ' ' || coalesce(r.position, ''))) > 0);
  return jsonb_build_object(
    'requests', v_rows,
    'pendingCount', (select count(*)::int from public.beta_invitation_requests where status = 'pending'),
    'approvedCount', (select count(*)::int from public.beta_invitation_requests where status in ('approved', 'invitation_sent', 'redeemed')),
    'declinedCount', (select count(*)::int from public.beta_invitation_requests where status = 'declined'),
    'allCount', (select count(*)::int from public.beta_invitation_requests),
    'retention', coalesce((select value from public.app_config where key = 'beta_request_retention'), '{"declined_days":90,"abandoned_pending_days":180}'::jsonb)
  );
end; $$;
revoke all on function public.admin_list_beta_requests(text, text) from public, anon;
grant execute on function public.admin_list_beta_requests(text, text) to authenticated;

create or replace function public.admin_get_beta_request(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_out jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'request', jsonb_build_object(
      'id', r.id, 'applicant_name', r.applicant_name, 'email', r.email, 'agency', r.agency, 'state', r.state,
      'position', r.position, 'reason', r.reason, 'submitted_at', r.submitted_at, 'status', r.status,
      'reviewed_at', r.reviewed_at, 'reviewed_by', r.reviewed_by, 'reviewed_by_email', coalesce(rp.email, ru.email),
      'admin_notes', r.admin_notes, 'invitation_id', r.invitation_id,
      'invitation_status', i.status, 'invitation_access_kind', i.access_kind, 'invitation_access_days', i.access_days,
      'invitation_redemption_expires_at', i.redemption_expires_at, 'invitation_redeemed_at', i.redeemed_at,
      'invitation_revoked_at', i.revoked_at, 'invitation_recipient_email', i.recipient_email,
      'email_delivery_status', r.email_delivery_status, 'email_provider_id', r.email_provider_id,
      'email_delivery_error', r.email_delivery_error, 'email_attempted_at', r.email_attempted_at,
      'email_provider_accepted_at', r.email_provider_accepted_at, 'email_attempt_count', r.email_attempt_count,
      'email_delivery_confirmed', r.email_delivery_confirmed
    ),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'action', a.action, 'actor_id', a.actor_id, 'actor_email', coalesce(ep.email, eu.email),
        'metadata', a.metadata, 'created_at', a.created_at
      ) order by a.created_at asc, a.id asc)
      from public.audit_log a
      left join public.profiles ep on ep.id = a.actor_id
      left join auth.users eu on eu.id = a.actor_id
      where a.target_type = 'beta_request' and a.target_id = r.id::text
    ), '[]'::jsonb),
    'retention', coalesce((select value from public.app_config where key = 'beta_request_retention'), '{"declined_days":90,"abandoned_pending_days":180}'::jsonb)
  ) into v_out
  from public.beta_invitation_requests r
  left join public.invitations i on i.id = r.invitation_id
  left join public.profiles rp on rp.id = r.reviewed_by
  left join auth.users ru on ru.id = r.reviewed_by
  where r.id = p_id;
  if v_out is null then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  return v_out;
end; $$;
revoke all on function public.admin_get_beta_request(uuid) from public, anon;
grant execute on function public.admin_get_beta_request(uuid) to authenticated;

create or replace function public.admin_update_beta_request_notes(p_id uuid, p_notes text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), ''); v_row public.beta_invitation_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  update public.beta_invitation_requests set admin_notes = v_notes where id = p_id returning * into v_row;
  if not found then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.notes_updated', 'beta_request', p_id::text, jsonb_build_object('has_notes', v_notes is not null));
  return jsonb_build_object('id', p_id, 'admin_notes', v_row.admin_notes);
end; $$;
revoke all on function public.admin_update_beta_request_notes(uuid, text) from public, anon;
grant execute on function public.admin_update_beta_request_notes(uuid, text) to authenticated;

create or replace function public.admin_decline_beta_request(p_id uuid, p_notes text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_row public.beta_invitation_requests%rowtype; v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  select * into v_row from public.beta_invitation_requests where id = p_id for update;
  if not found then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  if v_row.status = 'declined' then return jsonb_build_object('id', p_id, 'status', 'declined', 'alreadyDeclined', true); end if;
  if v_row.status <> 'pending' then raise exception 'Only pending requests can be declined.' using errcode = '22023'; end if;
  update public.beta_invitation_requests
     set status = 'declined', reviewed_at = now(), reviewed_by = auth.uid(),
         admin_notes = coalesce(v_notes, admin_notes)
   where id = p_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.declined', 'beta_request', p_id::text, jsonb_build_object('status', 'declined'));
  return jsonb_build_object('id', p_id, 'status', 'declined', 'alreadyDeclined', false);
end; $$;
revoke all on function public.admin_decline_beta_request(uuid, text) from public, anon;
grant execute on function public.admin_decline_beta_request(uuid, text) to authenticated;

-- Atomic/idempotent approval + secure invitation creation using existing invitations schema.
-- Returns plaintext token ONCE to the trusted server-side Edge Function; browser never receives it.
create or replace function public.admin_approve_beta_request(
  p_request_id uuid, p_access_kind text default 'beta', p_access_days integer default 60,
  p_redemption_days integer default 14, p_notes text default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_req public.beta_invitation_requests%rowtype;
  v_kind text := lower(btrim(coalesce(p_access_kind, 'beta')));
  v_days integer := p_access_days;
  v_redemption_days integer := coalesce(p_redemption_days, 14);
  v_token text; v_hash text; v_inv_id uuid; v_redemption_expires timestamptz;
  v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  select * into v_req from public.beta_invitation_requests where id = p_request_id for update;
  if not found then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  if v_req.status in ('approved', 'invitation_sent', 'redeemed') or v_req.invitation_id is not null then
    return jsonb_build_object('alreadyApproved', true, 'request_id', v_req.id, 'status', v_req.status, 'invitation_id', v_req.invitation_id, 'email_delivery_status', v_req.email_delivery_status);
  end if;
  if v_req.status <> 'pending' then raise exception 'Only pending requests can be approved.' using errcode = '22023'; end if;
  if v_kind not in ('beta', 'complimentary') then raise exception 'Invalid access kind.' using errcode = '22023'; end if;
  if v_kind = 'beta' then
    if v_days is null then v_days := 60; end if;
    if v_days < 1 or v_days > 3650 then raise exception 'Beta access duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
  else
    v_days := null;
  end if;
  if v_redemption_days < 1 or v_redemption_days > 365 then raise exception 'Invitation redemption window must be between 1 and 365 days.' using errcode = '22023'; end if;
  v_redemption_expires := now() + make_interval(days => v_redemption_days);
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes)
  values (v_hash, v_req.applicant_name, v_req.email, v_req.agency, 'ks', v_kind, v_days, v_redemption_expires, 'pending', auth.uid(), null, 'Beta access request ' || v_req.id::text)
  returning id into v_inv_id;
  update public.beta_invitation_requests
     set status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(), invitation_id = v_inv_id,
         admin_notes = coalesce(v_notes, admin_notes),
         email_delivery_status = 'sending', email_attempted_at = now(), email_attempt_count = email_attempt_count + 1,
         email_delivery_error = null, email_provider_id = null, email_provider_accepted_at = null
   where id = p_request_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.approved', 'beta_request', p_request_id::text, jsonb_build_object('invitation_id', v_inv_id, 'access_kind', v_kind, 'access_days', v_days, 'redemption_days', v_redemption_days));
  return jsonb_build_object(
    'alreadyApproved', false, 'request_id', p_request_id, 'status', 'approved',
    'invitation', jsonb_build_object('id', v_inv_id, 'access_kind', v_kind, 'access_days', v_days, 'redemption_expires_at', v_redemption_expires, 'token', v_token, 'recipient_email', v_req.email, 'applicant_name', v_req.applicant_name)
  );
end; $$;
revoke all on function public.admin_approve_beta_request(uuid, text, integer, integer, text) from public, anon;
grant execute on function public.admin_approve_beta_request(uuid, text, integer, integer, text) to authenticated;

-- Reissue/resend: rotate token on the SAME invitation row (no duplicate invitation); plaintext token returned once.
create or replace function public.admin_reissue_beta_request_invitation(p_request_id uuid, p_redemption_days integer default 14)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_req public.beta_invitation_requests%rowtype;
  v_inv public.invitations%rowtype;
  v_days integer := coalesce(p_redemption_days, 14);
  v_token text; v_hash text; v_expires timestamptz;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  if v_days < 1 or v_days > 365 then raise exception 'Invitation redemption window must be between 1 and 365 days.' using errcode = '22023'; end if;
  select * into v_req from public.beta_invitation_requests where id = p_request_id for update;
  if not found then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  if v_req.status = 'redeemed' then raise exception 'Invitation already redeemed; no replacement is needed.' using errcode = '22023'; end if;
  if v_req.status not in ('approved', 'invitation_sent') or v_req.invitation_id is null then raise exception 'An approved invitation is required before resending.' using errcode = '22023'; end if;
  if v_req.email_delivery_status = 'sending' and v_req.email_attempted_at is not null and v_req.email_attempted_at > now() - interval '30 seconds' then
    raise exception 'An invitation email is already being processed. Wait a moment and refresh.' using errcode = '22023';
  end if;
  select * into v_inv from public.invitations where id = v_req.invitation_id for update;
  if not found then raise exception 'Associated invitation not found.' using errcode = 'P0002'; end if;
  if v_inv.status = 'redeemed' then raise exception 'Invitation already redeemed; no replacement is needed.' using errcode = '22023'; end if;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires := now() + make_interval(days => v_days);
  update public.invitations
     set token_hash = v_hash, status = 'pending', revoked_at = null, redemption_expires_at = v_expires,
         membership_expires_at = null, redeemed_by = null, redeemed_at = null
   where id = v_inv.id;
  update public.beta_invitation_requests
     set email_delivery_status = 'sending', email_attempted_at = now(), email_attempt_count = email_attempt_count + 1,
         email_delivery_error = null, email_provider_id = null, email_provider_accepted_at = null
   where id = p_request_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.invitation_reissued', 'beta_request', p_request_id::text, jsonb_build_object('invitation_id', v_inv.id, 'redemption_days', v_days));
  return jsonb_build_object(
    'request_id', p_request_id, 'status', v_req.status,
    'invitation', jsonb_build_object('id', v_inv.id, 'access_kind', v_inv.access_kind, 'access_days', v_inv.access_days, 'redemption_expires_at', v_expires, 'token', v_token, 'recipient_email', v_req.email, 'applicant_name', v_req.applicant_name)
  );
end; $$;
revoke all on function public.admin_reissue_beta_request_invitation(uuid, integer) from public, anon;
grant execute on function public.admin_reissue_beta_request_invitation(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Redemption updates linked request status to redeemed; preserves all legal beta gate logic.
-- ---------------------------------------------------------------------------
create or replace function public.redeem_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_hash text; v_inv public.invitations%rowtype; v_tier text; v_expires timestamptz;
  v_required public.legal_document_versions%rowtype;
  v_keys text[];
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
    return jsonb_build_object('error', 'invitation_email_mismatch', 'message', 'This invitation is restricted to a different email address.');
  end if;
  if v_inv.state_id <> 'ks' then raise exception 'Invitation state is not operational.' using errcode = '22023'; end if;

  v_keys := array['terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer', 'acceptable_use_policy'];
  if v_inv.access_kind = 'beta' then v_keys := array_append(v_keys, 'private_beta_testing_agreement'); end if;
  for v_required in
    select a.* from unnest(v_keys) as k(document_key)
    cross join lateral public.legal_active_version(k.document_key) a
    where a.id is not null and a.requires_acceptance
  loop
    if not exists (
      select 1 from public.legal_acceptances a
      where a.user_id = v_uid and a.document_key = v_required.document_key
        and a.document_version = v_required.version and a.document_hash = v_required.content_hash
    ) then
      return jsonb_build_object(
        'error', 'legal_acceptance_required',
        'message', case when v_required.document_key = 'private_beta_testing_agreement'
          then 'Accept the Private Beta Testing Agreement before redeeming this invitation.'
          else 'Review and accept the required legal agreements before redeeming this invitation.' end,
        'documentKey', v_required.document_key
      );
    end if;
  end loop;

  v_expires := case when v_inv.access_kind = 'beta' then now() + make_interval(days => v_inv.access_days) else null end;
  update public.invitations set status = 'redeemed', redeemed_by = v_uid, redeemed_at = now(), membership_expires_at = v_expires where id = v_inv.id and status = 'pending';
  v_tier := case when v_inv.access_kind = 'complimentary' then 'complimentary' else 'beta' end;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at, revoked_at, updated_at)
  values (v_uid, v_tier, 'invitation:' || v_inv.id::text, now(), v_expires, null, now())
  on conflict (user_id) do update set tier = excluded.tier, source = excluded.source, starts_at = now(), expires_at = excluded.expires_at, revoked_at = null, updated_at = now();
  update public.profiles set primary_state = v_inv.state_id where id = v_uid;
  update public.beta_invitation_requests set status = 'redeemed' where invitation_id = v_inv.id and status in ('approved', 'invitation_sent');
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object('tier', v_tier, 'stateId', v_inv.state_id, 'expiresAt', v_expires, 'indefinite', v_expires is null, 'redeemedAt', now());
end; $$;
revoke all on function public.redeem_invitation(text) from public, anon;
grant execute on function public.redeem_invitation(text) to authenticated, service_role;
