-- Invitation department-profile provisioning.
-- Stores only an encrypted, server-validated department snapshot associated
-- with one invitation. No client table access; Edge Functions encrypt/decrypt
-- using a protected server-side key. Admin RPCs return only metadata/status.

create table if not exists public.department_provisioning_payloads (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null unique references public.invitations(id) on delete cascade,
  schema_version integer not null default 1 check (schema_version = 1),
  binding_id uuid not null unique,
  department_name text not null check (length(btrim(department_name)) between 1 and 120),
  profile_ciphertext text check (profile_ciphertext is null or length(profile_ciphertext) between 16 and 3000000),
  profile_iv text check (profile_iv is null or length(profile_iv) between 12 and 64),
  profile_hash text not null check (profile_hash ~ '^[0-9a-f]{64}$'),
  profile_size_bytes integer not null check (profile_size_bytes between 2 and 2000000),
  status text not null default 'awaiting_redemption' check (status in ('awaiting_redemption', 'awaiting_installation', 'installed', 'failed', 'skipped_existing', 'expired', 'revoked')),
  included_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  installed_at timestamptz,
  installed_by uuid references auth.users(id) on delete set null,
  failed_at timestamptz,
  last_error text check (last_error is null or length(last_error) <= 500),
  payload_expires_at timestamptz not null default (now() + interval '30 days'),
  ciphertext_purged_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint department_provisioning_cipher_pair_check check ((profile_ciphertext is null) = (profile_iv is null))
);
create index if not exists department_provisioning_payloads_status_idx on public.department_provisioning_payloads(status, payload_expires_at);
create index if not exists department_provisioning_payloads_invitation_idx on public.department_provisioning_payloads(invitation_id);

drop trigger if exists department_provisioning_payloads_updated_at on public.department_provisioning_payloads;
create trigger department_provisioning_payloads_updated_at before update on public.department_provisioning_payloads
for each row execute function public.set_updated_at();

alter table public.department_provisioning_payloads enable row level security;
revoke all on table public.department_provisioning_payloads from public, anon, authenticated;
grant all on table public.department_provisioning_payloads to service_role;

insert into public.app_config(key, value) values
  ('department_provisioning_retention', '{"installation_days":30,"recovery_days":7}'::jsonb)
on conflict (key) do nothing;

-- Helper view expression repeated below:
-- effective status considers invitation revocation/expiry and post-redemption state.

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
    'redeemed_by_email', coalesce(rp.email, ru.email), 'redeemed_by_name', rp.display_name,
    'department_profile_included', p.id is not null,
    'department_profile_name', p.department_name,
    'department_profile_status', case
      when p.id is null then null
      when i.status = 'revoked' then 'revoked'
      when i.status = 'expired' or (i.status = 'pending' and i.redemption_expires_at <= now()) then 'expired'
      when p.status = 'installed' then 'installed'
      when p.status = 'skipped_existing' then 'skipped_existing'
      when p.status = 'failed' then 'failed'
      when p.status in ('awaiting_redemption', 'awaiting_installation') and i.status = 'redeemed' then 'awaiting_installation'
      else p.status
    end,
    'department_profile_installed_at', p.installed_at
  ) order by i.created_at desc), '[]'::jsonb) into v
  from public.invitations i
  left join public.profiles rp on rp.id = i.redeemed_by
  left join auth.users ru on ru.id = i.redeemed_by
  left join public.department_provisioning_payloads p on p.invitation_id = i.id;
  return v;
end; $$;
revoke all on function public.admin_list_invitations() from public;
grant execute on function public.admin_list_invitations() to authenticated;

create or replace function public.admin_regenerate_invitation(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_token text; v_row public.invitations%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select * into v_row from public.invitations where id = p_id for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'P0002'; end if;
  if v_row.status = 'redeemed' then raise exception 'Redeemed invitations cannot be replaced; issue a new invitation.' using errcode = '22023'; end if;
  if exists (select 1 from public.department_provisioning_payloads p where p.invitation_id = p_id and p.profile_ciphertext is null) then
    raise exception 'This invitation''s department profile payload was revoked or expired. Create a new invitation with the department profile.' using errcode = '22023';
  end if;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  update public.invitations
     set token_hash = encode(digest(v_token, 'sha256'), 'hex'), status = 'pending', revoked_at = null,
         redemption_expires_at = now() + interval '14 days'
   where id = p_id;
  update public.department_provisioning_payloads
     set payload_expires_at = now() + interval '14 days' + interval '7 days'
   where invitation_id = p_id and profile_ciphertext is not null and status not in ('installed', 'skipped_existing');
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.regenerate', 'invitation', p_id::text, '{}'::jsonb);
  return jsonb_build_object('id', p_id, 'token', v_token, 'redemptionExpiresAt', now() + interval '14 days');
end; $$;
revoke all on function public.admin_regenerate_invitation(uuid) from public, anon;
grant execute on function public.admin_regenerate_invitation(uuid) to authenticated;

-- Admin manual invitation creation with encrypted profile payload (called by Edge after encryption).
create or replace function public.admin_create_invitation_with_profile(
  p_recipient_name text, p_recipient_email text, p_agency_name text, p_state_id text default 'ks',
  p_access_kind text default 'beta', p_access_days integer default 60, p_redemption_days integer default 14,
  p_notes text default null, p_department_name text default null, p_profile_ciphertext text default null,
  p_profile_iv text default null, p_profile_hash text default null, p_profile_size integer default null,
  p_binding_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_token text; v_hash text; v_id uuid; v_inv jsonb; v_email text; v_redemption_expires timestamptz;
  v_days integer := p_access_days; v_red_days integer := coalesce(p_redemption_days, 14);
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_state_id is null or p_state_id <> 'ks' then raise exception 'Only Kansas is operational; invitations cannot assign another state.' using errcode = '22023'; end if;
  v_email := nullif(lower(btrim(coalesce(p_recipient_email, ''))), '');
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'A valid recipient email is required for beta and complimentary invitations.' using errcode = '22023';
  end if;
  if p_access_kind not in ('beta', 'complimentary') then raise exception 'Invalid access kind.' using errcode = '22023'; end if;
  if p_access_kind = 'beta' then
    if v_days is null then v_days := 60; end if;
    if v_days < 1 or v_days > 3650 then raise exception 'Beta access duration must be between 1 and 3650 days.' using errcode = '22023'; end if;
  else
    v_days := null;
  end if;
  if v_red_days < 1 or v_red_days > 365 then raise exception 'Invitation redemption window must be between 1 and 365 days.' using errcode = '22023'; end if;
  if p_department_name is null or length(btrim(p_department_name)) < 1 or length(btrim(p_department_name)) > 120 then raise exception 'A valid department name is required for profile provisioning.' using errcode = '22023'; end if;
  if p_profile_ciphertext is null or length(p_profile_ciphertext) < 16 or length(p_profile_ciphertext) > 3000000 then raise exception 'Department profile payload is missing or too large.' using errcode = '22023'; end if;
  if p_profile_iv is null or length(p_profile_iv) < 12 or length(p_profile_iv) > 64 then raise exception 'Department profile encryption IV is invalid.' using errcode = '22023'; end if;
  if p_profile_hash is null or p_profile_hash !~ '^[0-9a-f]{64}$' then raise exception 'Department profile integrity hash is invalid.' using errcode = '22023'; end if;
  if p_profile_size is null or p_profile_size < 2 or p_profile_size > 2000000 then raise exception 'Department profile size is invalid.' using errcode = '22023'; end if;
  if p_binding_id is null then raise exception 'Department profile binding is required.' using errcode = '22023'; end if;
  v_redemption_expires := now() + make_interval(days => v_red_days);
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes)
  values (v_hash, nullif(btrim(coalesce(p_recipient_name, '')), ''), v_email, nullif(btrim(coalesce(p_agency_name, '')), ''), 'ks', p_access_kind, v_days, v_redemption_expires, 'pending', auth.uid(), null, nullif(btrim(coalesce(p_notes, '')), ''))
  returning id into v_id;
  insert into public.department_provisioning_payloads(invitation_id, schema_version, binding_id, department_name, profile_ciphertext, profile_iv, profile_hash, profile_size_bytes, status, created_by, payload_expires_at)
  values (v_id, 1, p_binding_id, btrim(p_department_name), p_profile_ciphertext, p_profile_iv, p_profile_hash, p_profile_size, 'awaiting_redemption', auth.uid(), v_redemption_expires + interval '7 days');
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.create', 'invitation', v_id::text, jsonb_build_object('access_kind', p_access_kind, 'access_days', v_days, 'recipient_email', v_email, 'state_id', 'ks', 'department_profile_included', true, 'department_profile_name', btrim(p_department_name)));
  v_inv := jsonb_build_object('id', v_id, 'token', v_token, 'accessKind', p_access_kind, 'accessDays', v_days, 'redemptionExpiresAt', v_redemption_expires, 'recipientEmail', v_email, 'departmentProfileIncluded', true, 'departmentProfileName', btrim(p_department_name));
  return v_inv;
end; $$;
revoke all on function public.admin_create_invitation_with_profile(text, text, text, text, text, integer, integer, text, text, text, text, text, integer, uuid) from public, anon;
grant execute on function public.admin_create_invitation_with_profile(text, text, text, text, text, integer, integer, text, text, text, text, text, integer, uuid) to authenticated;

-- Beta request list/detail include department profile metadata (never payload contents).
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
    'email_delivery_confirmed', r.email_delivery_confirmed,
    'department_profile_included', p.id is not null,
    'department_profile_name', p.department_name,
    'department_profile_status', case
      when p.id is null then null
      when i.status = 'revoked' then 'revoked'
      when i.status = 'expired' or (i.status = 'pending' and i.redemption_expires_at <= now()) then 'expired'
      when p.status = 'installed' then 'installed'
      when p.status = 'skipped_existing' then 'skipped_existing'
      when p.status = 'failed' then 'failed'
      when p.status in ('awaiting_redemption', 'awaiting_installation') and i.status = 'redeemed' then 'awaiting_installation'
      else p.status
    end,
    'department_profile_installed_at', p.installed_at
  ) order by r.submitted_at desc), '[]'::jsonb) into v_rows
  from public.beta_invitation_requests r
  left join public.invitations i on i.id = r.invitation_id
  left join public.department_provisioning_payloads p on p.invitation_id = i.id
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
      'email_delivery_confirmed', r.email_delivery_confirmed,
      'department_profile_included', p.id is not null,
      'department_profile_name', p.department_name,
      'department_profile_status', case
        when p.id is null then null
        when i.status = 'revoked' then 'revoked'
        when i.status = 'expired' or (i.status = 'pending' and i.redemption_expires_at <= now()) then 'expired'
        when p.status = 'installed' then 'installed'
        when p.status = 'skipped_existing' then 'skipped_existing'
        when p.status = 'failed' then 'failed'
        when p.status in ('awaiting_redemption', 'awaiting_installation') and i.status = 'redeemed' then 'awaiting_installation'
        else p.status
      end,
      'department_profile_installed_at', p.installed_at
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
  left join public.department_provisioning_payloads p on p.invitation_id = i.id
  left join public.profiles rp on rp.id = r.reviewed_by
  left join auth.users ru on ru.id = r.reviewed_by
  where r.id = p_id;
  if v_out is null then raise exception 'Beta invitation request not found.' using errcode = 'P0002'; end if;
  return v_out;
end; $$;
revoke all on function public.admin_get_beta_request(uuid) from public, anon;
grant execute on function public.admin_get_beta_request(uuid) to authenticated;

-- Atomic approval + optional profile payload.
drop function if exists public.admin_approve_beta_request(uuid, text, integer, integer, text);
create or replace function public.admin_approve_beta_request(
  p_request_id uuid, p_access_kind text default 'beta', p_access_days integer default 60,
  p_redemption_days integer default 14, p_notes text default null,
  p_include_department_profile boolean default false, p_department_name text default null,
  p_profile_ciphertext text default null, p_profile_iv text default null, p_profile_hash text default null,
  p_profile_size integer default null, p_binding_id uuid default null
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
  if p_include_department_profile then
    if p_department_name is null or length(btrim(p_department_name)) < 1 or length(btrim(p_department_name)) > 120 then raise exception 'A valid department name is required for profile provisioning.' using errcode = '22023'; end if;
    if p_profile_ciphertext is null or length(p_profile_ciphertext) < 16 or length(p_profile_ciphertext) > 3000000 then raise exception 'Department profile payload is missing or too large.' using errcode = '22023'; end if;
    if p_profile_iv is null or length(p_profile_iv) < 12 or length(p_profile_iv) > 64 then raise exception 'Department profile encryption IV is invalid.' using errcode = '22023'; end if;
    if p_profile_hash is null or p_profile_hash !~ '^[0-9a-f]{64}$' then raise exception 'Department profile integrity hash is invalid.' using errcode = '22023'; end if;
    if p_profile_size is null or p_profile_size < 2 or p_profile_size > 2000000 then raise exception 'Department profile size is invalid.' using errcode = '22023'; end if;
    if p_binding_id is null then raise exception 'Department profile binding is required.' using errcode = '22023'; end if;
  end if;
  v_redemption_expires := now() + make_interval(days => v_redemption_days);
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes)
  values (v_hash, v_req.applicant_name, v_req.email, v_req.agency, 'ks', v_kind, v_days, v_redemption_expires, 'pending', auth.uid(), null, 'Beta access request ' || v_req.id::text)
  returning id into v_inv_id;
  if p_include_department_profile then
    insert into public.department_provisioning_payloads(invitation_id, schema_version, binding_id, department_name, profile_ciphertext, profile_iv, profile_hash, profile_size_bytes, status, created_by, payload_expires_at)
    values (v_inv_id, 1, p_binding_id, btrim(p_department_name), p_profile_ciphertext, p_profile_iv, p_profile_hash, p_profile_size, 'awaiting_redemption', auth.uid(), v_redemption_expires + interval '7 days');
  end if;
  update public.beta_invitation_requests
     set status = 'approved', reviewed_at = now(), reviewed_by = auth.uid(), invitation_id = v_inv_id,
         admin_notes = coalesce(v_notes, admin_notes),
         email_delivery_status = 'sending', email_attempted_at = now(), email_attempt_count = email_attempt_count + 1,
         email_delivery_error = null, email_provider_id = null, email_provider_accepted_at = null
   where id = p_request_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.approved', 'beta_request', p_request_id::text,
    jsonb_build_object('invitation_id', v_inv_id, 'access_kind', v_kind, 'access_days', v_days, 'redemption_days', v_redemption_days,
      'department_profile_included', p_include_department_profile, 'department_profile_name', case when p_include_department_profile then btrim(p_department_name) else null end));
  return jsonb_build_object(
    'alreadyApproved', false, 'request_id', p_request_id, 'status', 'approved',
    'invitation', jsonb_build_object('id', v_inv_id, 'access_kind', v_kind, 'access_days', v_days, 'redemption_expires_at', v_redemption_expires, 'token', v_token, 'recipient_email', v_req.email, 'applicant_name', v_req.applicant_name,
      'department_profile_included', p_include_department_profile, 'department_profile_name', case when p_include_department_profile then btrim(p_department_name) else null end)
  );
end; $$;
revoke all on function public.admin_approve_beta_request(uuid, text, integer, integer, text, boolean, text, text, text, text, integer, uuid) from public, anon;
grant execute on function public.admin_approve_beta_request(uuid, text, integer, integer, text, boolean, text, text, text, text, integer, uuid) to authenticated;

create or replace function public.admin_reissue_beta_request_invitation(p_request_id uuid, p_redemption_days integer default 14)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_req public.beta_invitation_requests%rowtype;
  v_inv public.invitations%rowtype;
  v_payload public.department_provisioning_payloads%rowtype;
  v_has_payload boolean := false;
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
  select * into v_payload from public.department_provisioning_payloads where invitation_id = v_inv.id;
  if found then
    v_has_payload := true;
    if v_payload.profile_ciphertext is null or v_payload.status in ('expired', 'revoked') then
      raise exception 'The department profile for this invitation is no longer available. Create a new invitation with the department profile.' using errcode = '22023';
    end if;
  end if;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires := now() + make_interval(days => v_days);
  update public.invitations
     set token_hash = v_hash, status = 'pending', revoked_at = null, redemption_expires_at = v_expires,
         membership_expires_at = null, redeemed_by = null, redeemed_at = null
   where id = v_inv.id;
  if v_has_payload then
    update public.department_provisioning_payloads
       set status = 'awaiting_redemption', payload_expires_at = v_expires + interval '7 days'
     where invitation_id = v_inv.id and profile_ciphertext is not null;
  end if;
  update public.beta_invitation_requests
     set email_delivery_status = 'sending', email_attempted_at = now(), email_attempt_count = email_attempt_count + 1,
         email_delivery_error = null, email_provider_id = null, email_provider_accepted_at = null
   where id = p_request_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'beta_request.invitation_reissued', 'beta_request', p_request_id::text,
    jsonb_build_object('invitation_id', v_inv.id, 'redemption_days', v_days, 'department_profile_included', v_has_payload, 'department_profile_name', case when v_has_payload then v_payload.department_name else null end));
  return jsonb_build_object(
    'request_id', p_request_id, 'status', v_req.status,
    'invitation', jsonb_build_object('id', v_inv.id, 'access_kind', v_inv.access_kind, 'access_days', v_inv.access_days, 'redemption_expires_at', v_expires, 'token', v_token, 'recipient_email', v_req.email, 'applicant_name', v_req.applicant_name,
      'department_profile_included', v_has_payload, 'department_profile_name', case when v_has_payload then v_payload.department_name else null end)
  );
end; $$;
revoke all on function public.admin_reissue_beta_request_invitation(uuid, integer) from public, anon;
grant execute on function public.admin_reissue_beta_request_invitation(uuid, integer) to authenticated;

-- Redemption: preserve legal beta gate + update request/payload state and return safe invitation metadata.
create or replace function public.redeem_invitation(p_token text)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := auth.uid(); v_email text; v_hash text; v_inv public.invitations%rowtype; v_tier text; v_expires timestamptz;
  v_required public.legal_document_versions%rowtype;
  v_keys text[];
  v_profile_name text;
  v_install_days integer := 30;
begin
  if v_uid is null then raise exception 'Sign in is required to redeem an invitation.' using errcode = '42501'; end if;
  if p_token is null or length(btrim(p_token)) < 20 then raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023'; end if;
  v_hash := encode(digest(btrim(p_token), 'sha256'), 'hex');
  select lower(coalesce((select email from auth.users where id = v_uid), auth.jwt() ->> 'email', '')) into v_email;
  select * into v_inv from public.invitations where token_hash = v_hash for update;
  if not found then raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023'; end if;
  if v_inv.status = 'pending' and v_inv.redemption_expires_at <= now() then
    update public.invitations set status = 'expired' where id = v_inv.id;
    raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023';
  end if;
  if v_inv.status <> 'pending' then raise exception 'Invitation is invalid, expired, revoked or already redeemed.' using errcode = '22023'; end if;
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
  select coalesce((value->>'installation_days')::int, 30) into v_install_days from public.app_config where key = 'department_provisioning_retention';
  if v_install_days is null then v_install_days := 30; end if;
  v_install_days := greatest(1, least(v_install_days, 3650));
  update public.department_provisioning_payloads
     set status = 'awaiting_installation', redeemed_at = coalesce(redeemed_at, now()),
         payload_expires_at = now() + make_interval(days => v_install_days)
   where invitation_id = v_inv.id and status = 'awaiting_redemption' and profile_ciphertext is not null;
  select department_name into v_profile_name from public.department_provisioning_payloads
   where invitation_id = v_inv.id and profile_ciphertext is not null and status in ('awaiting_installation', 'installed', 'failed') limit 1;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object('tier', v_tier, 'stateId', v_inv.state_id, 'expiresAt', v_expires, 'indefinite', v_expires is null, 'redeemedAt', now(),
    'invitationId', v_inv.id, 'departmentProfileIncluded', v_profile_name is not null, 'departmentProfileName', v_profile_name);
end; $$;
revoke all on function public.redeem_invitation(text) from public, anon;
grant execute on function public.redeem_invitation(text) to authenticated, service_role;

-- Payload retention/pruning.
create or replace function public.prune_department_provisioning()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_cfg jsonb; v_install integer := 30; v_recovery integer := 7; v_revoked integer := 0; v_expired integer := 0; v_purged integer := 0; v_tmp integer := 0;
begin
  select value into v_cfg from public.app_config where key = 'department_provisioning_retention';
  if v_cfg is not null then
    v_install := greatest(1, least(coalesce((v_cfg->>'installation_days')::int, 30), 3650));
    v_recovery := greatest(1, least(coalesce((v_cfg->>'recovery_days')::int, 7), 365));
  end if;
  update public.department_provisioning_payloads p
     set status = 'revoked', profile_ciphertext = null, profile_iv = null, ciphertext_purged_at = coalesce(p.ciphertext_purged_at, now()), updated_at = now()
    from public.invitations i
   where p.invitation_id = i.id and i.status = 'revoked' and p.profile_ciphertext is not null;
  get diagnostics v_revoked = row_count;
  update public.department_provisioning_payloads p
     set status = 'expired', profile_ciphertext = null, profile_iv = null, ciphertext_purged_at = coalesce(p.ciphertext_purged_at, now()), updated_at = now()
    from public.invitations i
   where p.invitation_id = i.id and p.profile_ciphertext is not null and p.status not in ('installed', 'skipped_existing')
     and (i.status = 'expired' or (i.status = 'pending' and i.redemption_expires_at <= now()) or p.payload_expires_at <= now());
  get diagnostics v_expired = row_count;
  update public.department_provisioning_payloads
     set profile_ciphertext = null, profile_iv = null, ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), updated_at = now()
   where status = 'installed' and profile_ciphertext is not null and payload_expires_at <= now();
  get diagnostics v_tmp = row_count; v_purged := v_purged + v_tmp;
  update public.department_provisioning_payloads
     set profile_ciphertext = null, profile_iv = null, ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), updated_at = now()
   where status = 'skipped_existing' and profile_ciphertext is not null;
  get diagnostics v_tmp = row_count; v_purged := v_purged + v_tmp;
  if (v_revoked + v_expired + v_purged) > 0 then
    insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
    values (null, 'department_provisioning.pruned', 'department_provisioning', 'retention', jsonb_build_object('revoked', v_revoked, 'expired', v_expired, 'purged_installed_or_skipped', v_purged, 'installation_days', v_install, 'recovery_days', v_recovery));
  end if;
  return jsonb_build_object('revokedPurged', v_revoked, 'expiredPurged', v_expired, 'installedRecoveryPurged', v_purged, 'installationDays', v_install, 'recoveryDays', v_recovery, 'ranAt', now());
end; $$;
revoke all on function public.prune_department_provisioning() from public, anon, authenticated;
grant execute on function public.prune_department_provisioning() to service_role;

select cron.schedule('cophub-prune-department-provisioning', '50 3 * * *', $$select public.prune_department_provisioning()$$)
where not exists (select 1 from cron.job where jobname = 'cophub-prune-department-provisioning');
