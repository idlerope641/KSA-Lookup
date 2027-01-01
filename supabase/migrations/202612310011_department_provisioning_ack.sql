-- Atomic, idempotent confirmation for department-profile installation.
-- Called only by the beta-request Edge Function via service_role after it has
-- authenticated the redeemed invitation recipient. Locks the payload row so
-- concurrent install/skip/fail requests cannot overwrite each other.

create or replace function public.department_provisioning_ack(
  p_invitation_id uuid, p_user_id uuid, p_outcome text, p_error text default null
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_inv public.invitations%rowtype;
  v_payload public.department_provisioning_payloads%rowtype;
  v_recovery integer := 7;
  v_status text := lower(btrim(coalesce(p_outcome, '')));
  v_error text;
begin
  if p_user_id is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if v_status not in ('installed', 'skipped_existing', 'failed') then
    raise exception 'Invalid provisioning outcome' using errcode = '22023';
  end if;
  select * into v_inv from public.invitations where id = p_invitation_id for update;
  if not found or v_inv.status <> 'redeemed' or v_inv.redeemed_by <> p_user_id then
    raise exception 'This department profile is not available for this account.' using errcode = '42501';
  end if;
  select * into v_payload from public.department_provisioning_payloads where invitation_id = p_invitation_id for update;
  if not found then raise exception 'No department profile is associated with this invitation.' using errcode = 'P0002'; end if;

  if v_payload.status = 'installed' then
    return jsonb_build_object('status', 'installed', 'already_installed', true);
  end if;
  if v_payload.status = 'revoked' then
    raise exception 'This department profile was revoked and is no longer available.' using errcode = 'P0002';
  end if;
  if v_payload.status = 'expired' or (v_payload.payload_expires_at is not null and v_payload.payload_expires_at <= now() and v_payload.profile_ciphertext is not null and v_payload.status not in ('installed', 'skipped_existing')) then
    update public.department_provisioning_payloads
       set status = 'expired', profile_ciphertext = null, profile_iv = null,
           ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), updated_at = now()
     where id = v_payload.id;
    raise exception 'This department profile has expired and is no longer available.' using errcode = 'P0002';
  end if;

  if v_status = 'installed' then
    if v_payload.status = 'skipped_existing' or v_payload.status = 'expired' or v_payload.profile_ciphertext is null then
      raise exception 'This department profile is no longer available.' using errcode = 'P0002';
    end if;
    select greatest(1, least(coalesce((value->>'recovery_days')::int, 7), 365)) into v_recovery
      from public.app_config where key = 'department_provisioning_retention';
    if v_recovery is null then v_recovery := 7; end if;
    update public.department_provisioning_payloads
       set status = 'installed', installed_at = now(), installed_by = p_user_id,
           failed_at = null, last_error = null,
           payload_expires_at = now() + make_interval(days => v_recovery), updated_at = now()
     where id = v_payload.id;
    return jsonb_build_object('status', 'installed', 'already_installed', false, 'department_name', v_payload.department_name);
  elsif v_status = 'skipped_existing' then
    if v_payload.profile_ciphertext is null and v_payload.status <> 'skipped_existing' then
      raise exception 'This department profile is no longer available.' using errcode = 'P0002';
    end if;
    update public.department_provisioning_payloads
       set status = 'skipped_existing', profile_ciphertext = null, profile_iv = null,
           ciphertext_purged_at = coalesce(ciphertext_purged_at, now()),
           payload_expires_at = now(), failed_at = null, last_error = null,
           installed_at = null, installed_by = null, updated_at = now()
     where id = v_payload.id;
    return jsonb_build_object('status', 'skipped_existing', 'already_installed', false, 'department_name', v_payload.department_name);
  else
    if v_payload.status = 'skipped_existing' then
      raise exception 'This department profile was declined and is no longer available.' using errcode = 'P0002';
    end if;
    v_error := left(regexp_replace(coalesce(p_error, 'Installation failed on this device.'), '[[:cntrl:]]', ' ', 'g'), 500);
    if length(btrim(v_error)) = 0 then v_error := 'Installation failed on this device.'; end if;
    update public.department_provisioning_payloads
       set status = 'failed', failed_at = now(), last_error = v_error, updated_at = now()
     where id = v_payload.id;
    return jsonb_build_object('status', 'failed', 'already_installed', false, 'department_name', v_payload.department_name);
  end if;
end; $$;
revoke all on function public.department_provisioning_ack(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.department_provisioning_ack(uuid, uuid, text, text) to service_role;

-- One-off cleanup helper used by profile_get when a payload is past retention.
create or replace function public.department_provisioning_expire_if_needed(p_invitation_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_payload public.department_provisioning_payloads%rowtype;
begin
  select * into v_payload from public.department_provisioning_payloads where invitation_id = p_invitation_id for update;
  if not found then return jsonb_build_object('found', false); end if;
  if v_payload.status in ('revoked', 'expired', 'skipped_existing') then
    return jsonb_build_object('found', true, 'status', v_payload.status, 'available', false);
  end if;
  if v_payload.status <> 'installed' and v_payload.payload_expires_at is not null and v_payload.payload_expires_at <= now() then
    update public.department_provisioning_payloads
       set status = 'expired', profile_ciphertext = null, profile_iv = null,
           ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), updated_at = now()
     where id = v_payload.id;
    insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
    values (null, 'department_provisioning.expired_on_access', 'invitation', p_invitation_id::text, jsonb_build_object('department_name', v_payload.department_name));
    return jsonb_build_object('found', true, 'status', 'expired', 'available', false);
  end if;
  if v_payload.status = 'installed' and v_payload.profile_ciphertext is not null and v_payload.payload_expires_at is not null and v_payload.payload_expires_at <= now() then
    update public.department_provisioning_payloads
       set profile_ciphertext = null, profile_iv = null,
           ciphertext_purged_at = coalesce(ciphertext_purged_at, now()), updated_at = now()
     where id = v_payload.id;
    return jsonb_build_object('found', true, 'status', 'installed', 'available', false, 'already_installed', true);
  end if;
  return jsonb_build_object('found', true, 'status', v_payload.status, 'available', v_payload.profile_ciphertext is not null);
end; $$;
revoke all on function public.department_provisioning_expire_if_needed(uuid) from public, anon, authenticated;
grant execute on function public.department_provisioning_expire_if_needed(uuid) to service_role;
