-- Keep linked public beta-request email delivery state in sync when resending an invitation
-- from the Invitations history (same invitation row; no duplicate invitation).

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
  update public.beta_invitation_requests
     set email_delivery_status = 'sending', email_attempted_at = now(), email_attempt_count = email_attempt_count + 1,
         email_delivery_error = null, email_provider_id = null, email_provider_accepted_at = null
   where invitation_id = v_inv.id and status in ('approved', 'invitation_sent');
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
