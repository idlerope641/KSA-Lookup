-- Online-only Pill Photograph configuration and server-side administrator controls.
-- Additive, reversible and backwards compatible: production clients do not read
-- this row or these RPCs. No photograph files are stored in the database.
--
-- Permission model:
--   * public.pill_photo_public_config() is readable by anon + authenticated and
--     returns only the sanitized feature flags (no admin fields/secrets).
--   * admin_get_pill_photo_config / admin_set_pill_photo_config require the
--     existing server-verified public.is_admin() (including MFA requirement when
--     an admin has a verified MFA factor).
--   * Only the approved public-domain provider (wikimedia_nlm) can be enabled.
--     Providers with unresolved permissions (DailyMed, Pillbox archive, RxIMAGE,
--     manufacturer, commercial sources) are rejected server-side even if a client
--     attempts to enable them.

insert into public.app_config(key, value, updated_at)
values (
  'pill_photo_config',
  jsonb_build_object(
    'schema', 1,
    'enabled', true,
    'providers', jsonb_build_object('wikimedia_nlm', true),
    'disabledPhotoIds', '[]'::jsonb,
    'reason', 'Initial beta deployment: approved public-domain NLM Pillbox examples enabled; providers with unresolved permissions excluded.'
  ),
  now()
)
on conflict (key) do nothing;

create or replace function public.pill_photo_public_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v jsonb;
begin
  select value into v from public.app_config where key = 'pill_photo_config';
  if v is null then
    return jsonb_build_object(
      'schema', 1,
      'enabled', false,
      'providers', jsonb_build_object('wikimedia_nlm', false),
      'disabledPhotoIds', '[]'::jsonb,
      'updatedAt', null
    );
  end if;
  return jsonb_build_object(
    'schema', 1,
    'enabled', coalesce((v->>'enabled')::boolean, false),
    'providers', jsonb_build_object('wikimedia_nlm', coalesce((v->'providers'->>'wikimedia_nlm')::boolean, false)),
    'disabledPhotoIds', coalesce(v->'disabledPhotoIds', '[]'::jsonb),
    'updatedAt', nullif(v->>'updatedAt', '')
  );
exception when others then
  -- Fail closed if the stored configuration is malformed/unreadable.
  return jsonb_build_object(
    'schema', 1,
    'enabled', false,
    'providers', jsonb_build_object('wikimedia_nlm', false),
    'disabledPhotoIds', '[]'::jsonb,
    'updatedAt', null
  );
end;
$$;
revoke all on function public.pill_photo_public_config() from public;
grant execute on function public.pill_photo_public_config() to anon, authenticated;

create or replace function public.admin_get_pill_photo_config()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v jsonb;
  v_updated timestamptz;
  v_by uuid;
  v_excluded jsonb := jsonb_build_array('dailymed', 'nlm_pillbox_archive', 'fda_public_domain', 'dea_public_domain', 'rximage', 'manufacturer_permissioned', 'commercial_identifiers');
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  select value, updated_at, updated_by into v, v_updated, v_by from public.app_config where key = 'pill_photo_config';
  if v is null then
    return jsonb_build_object(
      'schema', 1, 'enabled', false, 'providers', jsonb_build_object('wikimedia_nlm', false),
      'disabledPhotoIds', '[]'::jsonb, 'updatedAt', null, 'updatedBy', null, 'reason', '',
      'approvedProviders', jsonb_build_array('wikimedia_nlm'), 'excludedProviders', v_excluded
    );
  end if;
  return jsonb_build_object(
    'schema', 1,
    'enabled', coalesce((v->>'enabled')::boolean, false),
    'providers', jsonb_build_object('wikimedia_nlm', coalesce((v->'providers'->>'wikimedia_nlm')::boolean, false)),
    'disabledPhotoIds', coalesce(v->'disabledPhotoIds', '[]'::jsonb),
    'updatedAt', v_updated,
    'updatedBy', v_by,
    'reason', coalesce(v->>'reason', ''),
    'approvedProviders', jsonb_build_array('wikimedia_nlm'),
    'excludedProviders', v_excluded
  );
end;
$$;
revoke all on function public.admin_get_pill_photo_config() from public, anon;
grant execute on function public.admin_get_pill_photo_config() to authenticated;

create or replace function public.admin_set_pill_photo_config(
  p_enabled boolean,
  p_providers jsonb,
  p_disabled_photo_ids jsonb default '[]'::jsonb,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prev jsonb;
  v_wikimedia boolean;
  v_disabled jsonb;
  v_reason text;
  v_val jsonb;
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'enabled flag is required' using errcode = '22023';
  end if;
  if p_providers is null or jsonb_typeof(p_providers) <> 'object' then
    raise exception 'providers must be an object' using errcode = '22023';
  end if;
  if p_providers ? 'wikimedia_nlm' and jsonb_typeof(p_providers->'wikimedia_nlm') <> 'boolean' then
    raise exception 'wikimedia_nlm provider flag must be boolean' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(p_providers) as e(key, val)
    where e.key <> 'wikimedia_nlm' and e.val <> 'false'::jsonb
  ) then
    raise exception 'Provider is excluded due to unresolved permissions and cannot be enabled' using errcode = '22023';
  end if;
  v_wikimedia := coalesce((p_providers->>'wikimedia_nlm')::boolean, false);
  if p_disabled_photo_ids is null or jsonb_typeof(p_disabled_photo_ids) <> 'array' then
    raise exception 'disabledPhotoIds must be an array' using errcode = '22023';
  end if;
  if jsonb_array_length(p_disabled_photo_ids) > 500 then
    raise exception 'Too many disabled photograph references' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_disabled_photo_ids) x
    where jsonb_typeof(x) <> 'string' or (x #>> '{}') !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,139}$'
  ) then
    raise exception 'Invalid disabled photograph reference id' using errcode = '22023';
  end if;
  select jsonb_agg(distinct x #>> '{}') into v_disabled from jsonb_array_elements(p_disabled_photo_ids) x;
  v_disabled := coalesce(v_disabled, '[]'::jsonb);
  v_reason := left(btrim(coalesce(p_reason, '')), 500);
  select value into v_prev from public.app_config where key = 'pill_photo_config';
  v_val := jsonb_build_object(
    'schema', 1,
    'enabled', p_enabled,
    'providers', jsonb_build_object('wikimedia_nlm', v_wikimedia),
    'disabledPhotoIds', v_disabled,
    'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'reason', v_reason
  );
  insert into public.app_config(key, value, updated_at, updated_by)
  values ('pill_photo_config', v_val, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'pill_photo.config_update', 'app_config', 'pill_photo_config',
    jsonb_build_object(
      'enabled', p_enabled,
      'wikimedia_nlm', v_wikimedia,
      'disabled_photo_count', jsonb_array_length(v_disabled),
      'disabled_photo_ids', v_disabled,
      'reason', v_reason,
      'previous_enabled', coalesce((v_prev->>'enabled')::boolean, false)
    )
  );
  return v_val;
end;
$$;
revoke all on function public.admin_set_pill_photo_config(boolean, jsonb, jsonb, text) from public, anon;
grant execute on function public.admin_set_pill_photo_config(boolean, jsonb, jsonb, text) to authenticated;
