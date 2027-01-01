-- Admin deletion of revoked invitations.
-- Deletion hides the invitation from admin lists/statistics and permanently
-- invalidates its stored token hash; the row is retained as archived metadata
-- so linked public-request history and audit references remain intact.

alter table public.invitations add column if not exists deleted_at timestamptz;
create index if not exists invitations_active_status_idx on public.invitations(status, redemption_expires_at) where deleted_at is null;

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
  left join public.department_provisioning_payloads p on p.invitation_id = i.id
  where i.deleted_at is null;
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
  if v_row.deleted_at is not null then raise exception 'Deleted invitations cannot be replaced; issue a new invitation.' using errcode = '22023'; end if;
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
  if v_inv.deleted_at is not null then raise exception 'The associated invitation was deleted. Create a new invitation or decline this request.' using errcode = '22023'; end if;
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

create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v jsonb;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select jsonb_build_object(
    'registeredUsers', (select count(*) from public.profiles),
    'activeBetaTesters', (select count(*) from public.memberships where tier = 'beta' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'pendingInvitations', (select count(*) from public.invitations where deleted_at is null and status = 'pending' and redemption_expires_at > now()),
    'expiredBeta', (select count(*) from public.memberships where tier = 'beta' and expires_at is not null and expires_at <= now()),
    'temporaryComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is not null and expires_at > now() and revoked_at is null),
    'indefiniteComplimentary', (select count(*) from public.memberships where tier = 'complimentary' and expires_at is null and revoked_at is null),
    'freeRegisteredUsers', (select count(*) from public.memberships where tier = 'free' and (revoked_at is null)),
    'activePro', (select count(*) from public.memberships where tier = 'pro' and (expires_at is null or expires_at > now()) and revoked_at is null),
    'activeFree', (select count(*) from public.memberships where revoked_at is not null or tier = 'free' or (expires_at is not null and expires_at <= now())),
    'expiredMemberships', (select count(*) from public.memberships where expires_at is not null and expires_at <= now() and revoked_at is null),
    'revokedMemberships', (select count(*) from public.memberships where revoked_at is not null),
    'expiredInvitations', (select count(*) from public.invitations where deleted_at is null and (status = 'expired' or (status = 'pending' and redemption_expires_at <= now()))),
    'revokedInvitations', (select count(*) from public.invitations where deleted_at is null and status = 'revoked'),
    'totalDevices', (select count(*) from public.devices where revoked_at is null),
    'securityFlagCount', (select count(*) from public.security_events where created_at > now() - interval '7 days'),
    'usersByState', (select coalesce(jsonb_object_agg(primary_state, c), '{}'::jsonb) from (select primary_state, count(*) c from public.profiles group by primary_state) s),
    'operationalStates', (select coalesce(jsonb_agg(state_id order by state_id), '[]'::jsonb) from public.state_settings where enabled),
    'totalInvitations', (select count(*) from public.invitations where deleted_at is null),
    'redeemedInvitations', (select count(*) from public.invitations where deleted_at is null and status = 'redeemed'),
    'serverTime', now()
  ) into v;
  return v;
end; $$;
revoke all on function public.admin_stats() from public;
grant execute on function public.admin_stats() to authenticated;

create or replace function public.admin_delete_invitation(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_row public.invitations%rowtype;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  select * into v_row from public.invitations where id = p_id for update;
  if not found then raise exception 'Invitation not found.' using errcode = 'P0002'; end if;
  if v_row.status <> 'revoked' then raise exception 'Only revoked invitations can be deleted.' using errcode = '22023'; end if;
  if v_row.deleted_at is not null then return jsonb_build_object('id', p_id, 'deleted', false, 'alreadyDeleted', true); end if;
  update public.department_provisioning_payloads
     set status = 'revoked', profile_ciphertext = null, profile_iv = null,
         ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), payload_expires_at = now(), updated_at = now()
   where invitation_id = p_id;
  update public.invitations
     set deleted_at = now(), token_hash = encode(digest(gen_random_bytes(32), 'sha256'), 'hex')
   where id = p_id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'invitation.delete', 'invitation', p_id::text, jsonb_build_object('status', 'revoked'));
  return jsonb_build_object('id', p_id, 'deleted', true, 'alreadyDeleted', false);
end; $$;
revoke all on function public.admin_delete_invitation(uuid) from public, anon;
grant execute on function public.admin_delete_invitation(uuid) to authenticated;

create or replace function public.admin_delete_revoked_invitations()
returns jsonb language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_count integer := 0;
begin
  if not public.is_admin() then raise exception 'administrator access required' using errcode = '42501'; end if;
  with changed as (
    update public.invitations
       set deleted_at = now(), token_hash = encode(digest(gen_random_bytes(32), 'sha256'), 'hex')
     where status = 'revoked' and deleted_at is null
     returning id
  ), purged as (
    update public.department_provisioning_payloads p
       set status = 'revoked', profile_ciphertext = null, profile_iv = null,
           ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), payload_expires_at = now(), updated_at = now()
      where p.invitation_id in (select id from changed)
  )
  select count(*)::integer into v_count from changed;
  if v_count > 0 then
    insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
    values (auth.uid(), 'invitation.delete_all', 'invitation', 'bulk', jsonb_build_object('deletedCount', v_count, 'status', 'revoked'));
  end if;
  return jsonb_build_object('deletedCount', v_count);
end; $$;
revoke all on function public.admin_delete_revoked_invitations() from public, anon;
grant execute on function public.admin_delete_revoked_invitations() to authenticated;
