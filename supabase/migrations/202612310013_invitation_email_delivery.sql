-- Manual invitation email delivery, invitation email tracking, provider webhook processing,
-- and secure resend/token replacement. Reuses the existing Resend Edge Function.

alter table public.invitations add column if not exists email_delivery_status text not null default 'not_sent';
alter table public.invitations add column if not exists email_provider_id text;
alter table public.invitations add column if not exists email_last_attempt_at timestamptz;
alter table public.invitations add column if not exists email_provider_accepted_at timestamptz;
alter table public.invitations add column if not exists email_delivered_at timestamptz;
alter table public.invitations add column if not exists email_delivery_delayed_at timestamptz;
alter table public.invitations add column if not exists email_bounced_at timestamptz;
alter table public.invitations add column if not exists email_failed_at timestamptz;
alter table public.invitations add column if not exists email_last_event_at timestamptz;
alter table public.invitations add column if not exists email_last_event_type text;
alter table public.invitations add column if not exists email_delivery_error text;
alter table public.invitations add column if not exists email_attempt_count integer not null default 0;
alter table public.invitations add column if not exists email_delivery_confirmed boolean not null default false;
alter table public.invitations add column if not exists create_idempotency_key uuid;
alter table public.invitations drop constraint if exists invitations_email_delivery_status_check;
alter table public.invitations add constraint invitations_email_delivery_status_check check (email_delivery_status in ('not_sent','sending','provider_accepted','delivered','delivery_delayed','bounced','failed','unknown'));
alter table public.invitations drop constraint if exists invitations_email_provider_id_check;
alter table public.invitations add constraint invitations_email_provider_id_check check (email_provider_id is null or length(email_provider_id) <= 200);
alter table public.invitations drop constraint if exists invitations_email_delivery_error_check;
alter table public.invitations add constraint invitations_email_delivery_error_check check (email_delivery_error is null or length(email_delivery_error) <= 500);
alter table public.invitations drop constraint if exists invitations_email_attempt_count_check;
alter table public.invitations add constraint invitations_email_attempt_count_check check (email_attempt_count between 0 and 1000);
create unique index if not exists invitations_create_idempotency_key_idx on public.invitations(create_idempotency_key) where create_idempotency_key is not null;
create index if not exists invitations_email_provider_id_idx on public.invitations(email_provider_id) where email_provider_id is not null;

-- Backfill invitation delivery metadata for existing request-approved invitations (provider acceptance only; not confirmed delivery).
update public.invitations i
   set email_delivery_status = case r.email_delivery_status when 'provider_accepted' then 'provider_accepted' when 'failed' then 'failed' when 'sending' then 'sending' else 'not_sent' end,
       email_provider_id = r.email_provider_id,
       email_provider_accepted_at = r.email_provider_accepted_at,
       email_last_attempt_at = r.email_attempted_at,
       email_attempt_count = r.email_attempt_count,
       email_delivery_error = r.email_delivery_error,
       email_delivery_confirmed = false
  from public.beta_invitation_requests r
 where r.invitation_id = i.id and r.email_delivery_status in ('provider_accepted','failed','sending') and i.email_delivery_status = 'not_sent';

create table if not exists public.invitation_email_events (
  id bigint generated always as identity primary key,
  event_id text not null unique check (length(event_id) between 1 and 200),
  invitation_id uuid references public.invitations(id) on delete set null,
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  event_type text not null check (length(event_type) between 1 and 100),
  event_at timestamptz not null,
  status_applied text check (status_applied is null or status_applied in ('not_sent','sending','provider_accepted','delivered','delivery_delayed','bounced','failed','unknown')),
  outcome text not null check (outcome in ('applied','ignored_event_type','ignored_unknown_message','ignored_out_of_order')),
  error text check (error is null or length(error) <= 500),
  received_at timestamptz not null default now(),
  processed_at timestamptz not null default now()
);
create index if not exists invitation_email_events_invitation_idx on public.invitation_email_events(invitation_id, event_at desc);
alter table public.invitation_email_events enable row level security;
revoke all on table public.invitation_email_events from public, anon, authenticated;
grant all on table public.invitation_email_events to service_role;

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
    'email_delivery_status', i.email_delivery_status, 'email_provider_id', i.email_provider_id,
    'email_last_attempt_at', i.email_last_attempt_at, 'email_provider_accepted_at', i.email_provider_accepted_at,
    'email_delivered_at', i.email_delivered_at, 'email_delivery_delayed_at', i.email_delivery_delayed_at,
    'email_bounced_at', i.email_bounced_at, 'email_failed_at', i.email_failed_at,
    'email_last_event_at', i.email_last_event_at, 'email_last_event_type', i.email_last_event_type,
    'email_delivery_error', i.email_delivery_error, 'email_attempt_count', i.email_attempt_count,
    'email_delivery_confirmed', i.email_delivery_confirmed,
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
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes, email_delivery_status, email_attempt_count, email_last_attempt_at)
  values (v_hash, v_req.applicant_name, v_req.email, v_req.agency, 'ks', v_kind, v_days, v_redemption_expires, 'pending', auth.uid(), null, 'Beta access request ' || v_req.id::text, 'sending', 1, now())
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
         membership_expires_at = null, redeemed_by = null, redeemed_at = null,
         email_delivery_status = 'sending', email_last_attempt_at = now(), email_attempt_count = email_attempt_count + 1,
         email_provider_id = null, email_provider_accepted_at = null, email_delivered_at = null,
         email_delivery_delayed_at = null, email_bounced_at = null, email_failed_at = null,
         email_last_event_at = null, email_last_event_type = null, email_delivery_error = null, email_delivery_confirmed = false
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

-- Unified manual invitation creation (standard or with encrypted department profile) with idempotency.
create or replace function public.admin_create_invitation_v2(
  p_recipient_name text, p_recipient_email text, p_agency_name text, p_state_id text default 'ks',
  p_access_kind text default 'beta', p_access_days integer default 60, p_redemption_days integer default 14,
  p_notes text default null, p_idempotency_key uuid default null,
  p_include_department_profile boolean default false, p_department_name text default null,
  p_profile_ciphertext text default null, p_profile_iv text default null, p_profile_hash text default null,
  p_profile_size integer default null, p_binding_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_token text; v_hash text; v_id uuid; v_email text; v_redemption_expires timestamptz;
  v_days integer := p_access_days; v_red_days integer := coalesce(p_redemption_days, 14);
  v_notes text := nullif(left(btrim(coalesce(p_notes, '')), 2000), '');
  v_existing public.invitations%rowtype;
  v_payload public.department_provisioning_payloads%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if p_idempotency_key is null then raise exception 'An idempotency key is required.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_idempotency_key::text, 0));
  select * into v_existing from public.invitations where create_idempotency_key = p_idempotency_key;
  if found then
    select * into v_payload from public.department_provisioning_payloads where invitation_id = v_existing.id;
    return jsonb_build_object(
      'alreadyExists', true, 'id', v_existing.id, 'recipientName', v_existing.recipient_name, 'recipientEmail', v_existing.recipient_email,
      'agencyName', v_existing.agency_name, 'accessKind', v_existing.access_kind, 'accessDays', v_existing.access_days,
      'redemptionExpiresAt', v_existing.redemption_expires_at, 'notes', v_existing.notes,
      'departmentProfileIncluded', v_payload.id is not null, 'departmentProfileName', v_payload.department_name,
      'emailDeliveryStatus', v_existing.email_delivery_status, 'emailAttemptCount', v_existing.email_attempt_count
    );
  end if;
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
  if p_include_department_profile then
    if p_department_name is null or length(btrim(p_department_name)) < 1 or length(btrim(p_department_name)) > 120 then raise exception 'A valid department name is required for profile provisioning.' using errcode = '22023'; end if;
    if p_profile_ciphertext is null or length(p_profile_ciphertext) < 16 or length(p_profile_ciphertext) > 3000000 then raise exception 'Department profile payload is missing or too large.' using errcode = '22023'; end if;
    if p_profile_iv is null or length(p_profile_iv) < 12 or length(p_profile_iv) > 64 then raise exception 'Department profile encryption IV is invalid.' using errcode = '22023'; end if;
    if p_profile_hash is null or p_profile_hash !~ '^[0-9a-f]{64}$' then raise exception 'Department profile integrity hash is invalid.' using errcode = '22023'; end if;
    if p_profile_size is null or p_profile_size < 2 or p_profile_size > 2000000 then raise exception 'Department profile size is invalid.' using errcode = '22023'; end if;
    if p_binding_id is null then raise exception 'Department profile binding is required.' using errcode = '22023'; end if;
  end if;
  v_redemption_expires := now() + make_interval(days => v_red_days);
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  insert into public.invitations(token_hash, recipient_name, recipient_email, agency_name, state_id, access_kind, access_days, redemption_expires_at, status, created_by, membership_expires_at, notes, email_delivery_status, email_attempt_count, email_last_attempt_at, create_idempotency_key)
  values (v_hash, nullif(btrim(coalesce(p_recipient_name, '')), ''), v_email, nullif(btrim(coalesce(p_agency_name, '')), ''), 'ks', p_access_kind, v_days, v_redemption_expires, 'pending', auth.uid(), null, v_notes, 'sending', 1, now(), p_idempotency_key)
  returning id into v_id;
  if p_include_department_profile then
    insert into public.department_provisioning_payloads(invitation_id, schema_version, binding_id, department_name, profile_ciphertext, profile_iv, profile_hash, profile_size_bytes, status, created_by, payload_expires_at)
    values (v_id, 1, p_binding_id, btrim(p_department_name), p_profile_ciphertext, p_profile_iv, p_profile_hash, p_profile_size, 'awaiting_redemption', auth.uid(), v_redemption_expires + interval '7 days');
  end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.create', 'invitation', v_id::text, jsonb_build_object('access_kind', p_access_kind, 'access_days', v_days, 'recipient_email', v_email, 'state_id', 'ks', 'department_profile_included', p_include_department_profile, 'department_profile_name', case when p_include_department_profile then btrim(p_department_name) else null end, 'email_delivery_status', 'sending', 'redemption_days', v_red_days));
  return jsonb_build_object(
    'alreadyExists', false, 'id', v_id, 'token', v_token, 'recipientName', nullif(btrim(coalesce(p_recipient_name, '')), ''),
    'recipientEmail', v_email, 'agencyName', nullif(btrim(coalesce(p_agency_name, '')), ''), 'accessKind', p_access_kind,
    'accessDays', v_days, 'redemptionExpiresAt', v_redemption_expires, 'notes', v_notes,
    'departmentProfileIncluded', p_include_department_profile,
    'departmentProfileName', case when p_include_department_profile then btrim(p_department_name) else null end,
    'emailDeliveryStatus', 'sending', 'emailAttemptCount', 1
  );
end; $$;
revoke all on function public.admin_create_invitation_v2(text, text, text, text, text, integer, integer, text, uuid, boolean, text, text, text, text, integer, uuid) from public, anon;
grant execute on function public.admin_create_invitation_v2(text, text, text, text, text, integer, integer, text, uuid, boolean, text, text, text, text, integer, uuid) to authenticated;

-- Prepare an existing pending invitation for Send/Resend: rotate token on the same row, preserve recipient,
-- access duration, encrypted department profile and notes; set new redemption deadline and clear prior delivery result.
create or replace function public.admin_prepare_invitation_email_send(p_id uuid, p_redemption_days integer default 14)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_inv public.invitations%rowtype; v_payload public.department_provisioning_payloads%rowtype;
  v_has_payload boolean := false; v_days integer := coalesce(p_redemption_days, 14);
  v_token text; v_hash text; v_expires timestamptz; v_attempts integer;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  if v_days < 1 or v_days > 365 then raise exception 'Invitation redemption window must be between 1 and 365 days.' using errcode = '22023'; end if;
  select * into v_inv from public.invitations where id = p_id for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'P0002'; end if;
  if v_inv.deleted_at is not null then raise exception 'Deleted invitations cannot be sent.' using errcode = '22023'; end if;
  if v_inv.status = 'redeemed' then raise exception 'Redeemed invitations cannot be resent.' using errcode = '22023'; end if;
  if v_inv.status = 'revoked' then raise exception 'Revoked invitations cannot be resent.' using errcode = '22023'; end if;
  if v_inv.status <> 'pending' or v_inv.redemption_expires_at <= now() then raise exception 'Only unexpired pending invitations can be emailed. Issue a new invitation if this one expired.' using errcode = '22023'; end if;
  if v_inv.email_delivery_status = 'sending' and v_inv.email_last_attempt_at is not null and v_inv.email_last_attempt_at > now() - interval '30 seconds' then
    raise exception 'An invitation email is already being processed. Wait a moment and refresh.' using errcode = '22023';
  end if;
  select * into v_payload from public.department_provisioning_payloads where invitation_id = v_inv.id;
  if found then
    v_has_payload := true;
    if v_payload.profile_ciphertext is null or v_payload.status in ('expired', 'revoked') then
      raise exception 'The department profile for this invitation is no longer available. Create a new invitation with the department profile.' using errcode = '22023';
    end if;
  end if;
  v_attempts := coalesce(v_inv.email_attempt_count, 0) + 1;
  v_token := rtrim(replace(replace(encode(gen_random_bytes(32), 'base64'), '+', '-'), '/', '_'), '=');
  v_hash := encode(digest(v_token, 'sha256'), 'hex');
  v_expires := now() + make_interval(days => v_days);
  update public.invitations
     set token_hash = v_hash, status = 'pending', revoked_at = null, redemption_expires_at = v_expires,
         membership_expires_at = null, redeemed_by = null, redeemed_at = null,
         email_delivery_status = 'sending', email_last_attempt_at = now(), email_attempt_count = v_attempts,
         email_provider_id = null, email_provider_accepted_at = null, email_delivered_at = null,
         email_delivery_delayed_at = null, email_bounced_at = null, email_failed_at = null,
         email_last_event_at = null, email_last_event_type = null, email_delivery_error = null, email_delivery_confirmed = false
   where id = v_inv.id;
  if v_has_payload then
    update public.department_provisioning_payloads
       set payload_expires_at = v_expires + interval '7 days'
     where invitation_id = v_inv.id and profile_ciphertext is not null and status not in ('installed', 'skipped_existing');
  end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.email_prepare', 'invitation', v_inv.id::text, jsonb_build_object('redemption_days', v_days, 'redemption_expires_at', v_expires, 'attempt_count', v_attempts, 'token_replaced', true, 'department_profile_included', v_has_payload, 'department_profile_name', case when v_has_payload then v_payload.department_name else null end));
  return jsonb_build_object(
    'id', v_inv.id, 'token', v_token, 'recipientName', v_inv.recipient_name, 'recipientEmail', v_inv.recipient_email,
    'agencyName', v_inv.agency_name, 'accessKind', v_inv.access_kind, 'accessDays', v_inv.access_days,
    'redemptionExpiresAt', v_expires, 'notes', v_inv.notes, 'departmentProfileIncluded', v_has_payload,
    'departmentProfileName', case when v_has_payload then v_payload.department_name else null end,
    'emailDeliveryStatus', 'sending', 'emailAttemptCount', v_attempts
  );
end; $$;
revoke all on function public.admin_prepare_invitation_email_send(uuid, integer) from public, anon;
grant execute on function public.admin_prepare_invitation_email_send(uuid, integer) to authenticated;

-- Process a signature-verified Resend webhook event atomically and idempotently (service_role only).
create or replace function public.process_invitation_email_webhook(
  p_event_id text, p_event_type text, p_provider_message_id text, p_event_at timestamptz, p_error text default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_event_id bigint; v_inv public.invitations%rowtype; v_status text; v_rank_new integer := 0; v_rank_old integer := 0;
  v_event_time timestamptz := coalesce(p_event_at, now()); v_error text; v_clean_error text;
begin
  if p_event_id is null or length(p_event_id) < 1 or length(p_event_id) > 200 then raise exception 'Invalid webhook event id.' using errcode = '22023'; end if;
  if p_event_type is null or length(p_event_type) < 1 or length(p_event_type) > 100 then raise exception 'Invalid webhook event type.' using errcode = '22023'; end if;
  if p_provider_message_id is not null and length(p_provider_message_id) > 200 then raise exception 'Invalid provider message id.' using errcode = '22023'; end if;
  insert into public.invitation_email_events(event_id, provider_message_id, event_type, event_at, outcome)
  values (p_event_id, nullif(p_provider_message_id, ''), p_event_type, v_event_time, 'ignored_event_type')
  on conflict (event_id) do nothing returning id into v_event_id;
  if v_event_id is null then return jsonb_build_object('processed', false, 'duplicate', true); end if;
  v_status := case p_event_type
    when 'email.sent' then 'provider_accepted'
    when 'email.delivered' then 'delivered'
    when 'email.delivery_delayed' then 'delivery_delayed'
    when 'email.bounced' then 'bounced'
    when 'email.failed' then 'failed'
    when 'email.complained' then 'failed'
    else null end;
  if v_status is null then return jsonb_build_object('processed', false, 'ignored', true, 'reason', 'event_type'); end if;
  if p_provider_message_id is null or length(p_provider_message_id) < 1 then
    update public.invitation_email_events set outcome = 'ignored_unknown_message' where id = v_event_id;
    return jsonb_build_object('processed', false, 'ignored', true, 'reason', 'missing_message_id');
  end if;
  select * into v_inv from public.invitations where email_provider_id = p_provider_message_id for update;
  if not found then
    update public.invitation_email_events set outcome = 'ignored_unknown_message' where id = v_event_id;
    return jsonb_build_object('processed', false, 'ignored', true, 'reason', 'unknown_message');
  end if;
  v_rank_new := case v_status when 'provider_accepted' then 1 when 'delivery_delayed' then 2 when 'unknown' then 3 when 'delivered' then 4 when 'bounced' then 5 when 'failed' then 5 else 0 end;
  v_rank_old := case v_inv.email_delivery_status when 'provider_accepted' then 1 when 'delivery_delayed' then 2 when 'unknown' then 3 when 'delivered' then 4 when 'bounced' then 5 when 'failed' then 5 else 0 end;
  if v_inv.email_last_event_at is not null and (v_event_time < v_inv.email_last_event_at or (v_event_time = v_inv.email_last_event_at and v_rank_new < v_rank_old)) then
    update public.invitation_email_events set invitation_id = v_inv.id, status_applied = v_status, outcome = 'ignored_out_of_order' where id = v_event_id;
    return jsonb_build_object('processed', false, 'outOfOrder', true, 'invitation_id', v_inv.id, 'status', v_status);
  end if;
  v_error := null;
  if v_status = 'delivery_delayed' then v_error := 'Delivery delayed by recipient mail server.';
  elsif v_status = 'bounced' then v_error := 'Message bounced by recipient mail server.';
  elsif v_status = 'failed' then v_error := 'Email delivery failed.'; end if;
  if p_error is not null and length(btrim(p_error)) > 0 and v_status in ('bounced','failed','delivery_delayed','unknown') then
    v_clean_error := left(regexp_replace(btrim(p_error), '[[:cntrl:]]', ' ', 'g'), 440);
    if length(v_clean_error) > 0 then v_error := left(coalesce(v_error, '') || ' ' || v_clean_error, 500); end if;
  end if;
  update public.invitations
     set email_delivery_status = v_status,
         email_delivery_error = case when v_status in ('delivered','provider_accepted') then null else v_error end,
         email_delivery_confirmed = (v_status = 'delivered'),
         email_provider_accepted_at = case when v_status = 'provider_accepted' then coalesce(email_provider_accepted_at, v_event_time) else email_provider_accepted_at end,
         email_delivered_at = case when v_status = 'delivered' then coalesce(email_delivered_at, v_event_time) else email_delivered_at end,
         email_delivery_delayed_at = case when v_status = 'delivery_delayed' then coalesce(email_delivery_delayed_at, v_event_time) else email_delivery_delayed_at end,
         email_bounced_at = case when v_status = 'bounced' then coalesce(email_bounced_at, v_event_time) else email_bounced_at end,
         email_failed_at = case when v_status = 'failed' then coalesce(email_failed_at, v_event_time) else email_failed_at end,
         email_last_event_at = v_event_time, email_last_event_type = p_event_type
   where id = v_inv.id;
  update public.invitation_email_events set invitation_id = v_inv.id, status_applied = v_status, outcome = 'applied', error = case when v_status in ('delivered','provider_accepted') then null else v_error end where id = v_event_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (null, 'invitation.email_' || v_status, 'invitation', v_inv.id::text, jsonb_build_object('event_type', p_event_type, 'provider_message_id', p_provider_message_id, 'delivery_status', v_status, 'confirmed', v_status = 'delivered', 'event_at', v_event_time));
  return jsonb_build_object('processed', true, 'status', v_status, 'invitation_id', v_inv.id, 'confirmed', v_status = 'delivered');
end; $$;
revoke all on function public.process_invitation_email_webhook(text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.process_invitation_email_webhook(text, text, text, timestamptz, text) to service_role;

