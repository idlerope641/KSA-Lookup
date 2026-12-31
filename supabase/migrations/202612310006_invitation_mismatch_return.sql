-- Persist invitation email-mismatch security flag by returning a JSON error
-- (raising would roll back the security_events insert).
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
    return jsonb_build_object('error', 'invitation_email_mismatch', 'message', 'This invitation is restricted to a different email address.');
  end if;
  if v_inv.state_id <> 'ks' then raise exception 'Invitation state is not operational.' using errcode = '22023'; end if;
  v_expires := case when v_inv.access_kind = 'beta' then now() + make_interval(days => v_inv.access_days) else null end;
  update public.invitations set status = 'redeemed', redeemed_by = v_uid, redeemed_at = now(), membership_expires_at = v_expires where id = v_inv.id and status = 'pending';
  v_tier := case when v_inv.access_kind = 'complimentary' then 'complimentary' else 'beta' end;
  insert into public.memberships(user_id, tier, source, starts_at, expires_at, revoked_at, updated_at)
  values (v_uid, v_tier, 'invitation:' || v_inv.id::text, now(), v_expires, null, now())
  on conflict (user_id) do update set tier = excluded.tier, source = excluded.source, starts_at = now(), expires_at = excluded.expires_at, revoked_at = null, updated_at = now();
  update public.profiles set primary_state = v_inv.state_id where id = v_uid;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object('tier', v_tier, 'stateId', v_inv.state_id, 'expiresAt', v_expires, 'indefinite', v_expires is null, 'redeemedAt', now());
end; $$;
