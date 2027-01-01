-- Add the verified NLM Pillbox GitHub mirror provider without breaking
-- production clients.
--
-- Compatibility design:
--   * The existing `providers` object in pill_photo_public_config() remains
--     exactly {wikimedia_nlm: boolean}. Production clients reject unknown keys
--     inside `providers`, so adding github_nlm_pillbox there would make them
--     fail closed.
--   * The new approved provider flag is returned as an additive top-level
--     `providersExt` object. Production clients ignore unknown top-level keys.
--   * Its flag lives in a separate app_config row so production's older
--     admin_set_pill_photo_config (which rebuilds the main row) cannot wipe it.
--   * Unresolved providers (DailyMed, SPL/labeler images, RxIMAGE,
--     manufacturers, commercial sources) remain rejected server-side.
--
-- Additive and reversible; no photograph files are stored in the database.

insert into public.app_config(key, value, updated_at)
values (
  'pill_photo_config_archive',
  jsonb_build_object(
    'schema', 1,
    'providers', jsonb_build_object('github_nlm_pillbox', true),
    'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'reason', 'Enable verified NLM-created (image_source=NLM) public-domain Pillbox photographs via external GitHub mirror; SPL/labeler images remain excluded.'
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
declare
  v jsonb;
  a jsonb;
  v_github boolean := false;
begin
  select value into v from public.app_config where key = 'pill_photo_config';
  select value into a from public.app_config where key = 'pill_photo_config_archive';
  v_github := coalesce((a->'providers'->>'github_nlm_pillbox')::boolean, false);
  if v is null then
    return jsonb_build_object(
      'schema', 1,
      'enabled', false,
      'providers', jsonb_build_object('wikimedia_nlm', false),
      'providersExt', jsonb_build_object('github_nlm_pillbox', false),
      'disabledPhotoIds', '[]'::jsonb,
      'updatedAt', null
    );
  end if;
  return jsonb_build_object(
    'schema', 1,
    'enabled', coalesce((v->>'enabled')::boolean, false),
    'providers', jsonb_build_object('wikimedia_nlm', coalesce((v->'providers'->>'wikimedia_nlm')::boolean, false)),
    'providersExt', jsonb_build_object('github_nlm_pillbox', v_github),
    'disabledPhotoIds', coalesce(v->'disabledPhotoIds', '[]'::jsonb),
    'updatedAt', nullif(v->>'updatedAt', '')
  );
exception when others then
  -- Fail closed if the stored configuration is malformed/unreadable.
  return jsonb_build_object(
    'schema', 1,
    'enabled', false,
    'providers', jsonb_build_object('wikimedia_nlm', false),
    'providersExt', jsonb_build_object('github_nlm_pillbox', false),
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
  a jsonb;
  v_github boolean := false;
  v_updated timestamptz;
  v_by uuid;
  v_excluded jsonb := jsonb_build_array('dailymed', 'nlm_pillbox_archive', 'fda_public_domain', 'dea_public_domain', 'rximage', 'manufacturer_permissioned', 'commercial_identifiers');
begin
  if not public.is_admin() then
    raise exception 'administrator access required' using errcode = '42501';
  end if;
  select value, updated_at, updated_by into v, v_updated, v_by from public.app_config where key = 'pill_photo_config';
  select value into a from public.app_config where key = 'pill_photo_config_archive';
  v_github := coalesce((a->'providers'->>'github_nlm_pillbox')::boolean, false);
  if v is null then
    return jsonb_build_object(
      'schema', 1, 'enabled', false, 'providers', jsonb_build_object('wikimedia_nlm', false),
      'providersExt', jsonb_build_object('github_nlm_pillbox', v_github),
      'disabledPhotoIds', '[]'::jsonb, 'updatedAt', null, 'updatedBy', null, 'reason', '',
      'approvedProviders', jsonb_build_array('wikimedia_nlm', 'github_nlm_pillbox'), 'excludedProviders', v_excluded
    );
  end if;
  return jsonb_build_object(
    'schema', 1,
    'enabled', coalesce((v->>'enabled')::boolean, false),
    'providers', jsonb_build_object('wikimedia_nlm', coalesce((v->'providers'->>'wikimedia_nlm')::boolean, false)),
    'providersExt', jsonb_build_object('github_nlm_pillbox', v_github),
    'disabledPhotoIds', coalesce(v->'disabledPhotoIds', '[]'::jsonb),
    'updatedAt', v_updated,
    'updatedBy', v_by,
    'reason', coalesce(v->>'reason', ''),
    'approvedProviders', jsonb_build_array('wikimedia_nlm', 'github_nlm_pillbox'),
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
  v_archive_prev jsonb;
  v_wikimedia boolean;
  v_github boolean;
  v_disabled jsonb;
  v_reason text;
  v_val jsonb;
  v_archive_val jsonb;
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
  if p_providers ? 'github_nlm_pillbox' and jsonb_typeof(p_providers->'github_nlm_pillbox') <> 'boolean' then
    raise exception 'github_nlm_pillbox provider flag must be boolean' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(p_providers) as e(key, val)
    where e.key not in ('wikimedia_nlm', 'github_nlm_pillbox') and e.val <> 'false'::jsonb
  ) then
    raise exception 'Provider is excluded due to unresolved permissions and cannot be enabled' using errcode = '22023';
  end if;
  v_wikimedia := coalesce((p_providers->>'wikimedia_nlm')::boolean, false);
  select value into v_archive_prev from public.app_config where key = 'pill_photo_config_archive';
  v_github := coalesce((v_archive_prev->'providers'->>'github_nlm_pillbox')::boolean, false);
  if p_providers ? 'github_nlm_pillbox' then
    v_github := (p_providers->>'github_nlm_pillbox')::boolean;
  end if;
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
  v_archive_val := jsonb_build_object(
    'schema', 1,
    'providers', jsonb_build_object('github_nlm_pillbox', v_github),
    'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'reason', v_reason
  );
  insert into public.app_config(key, value, updated_at, updated_by)
  values ('pill_photo_config', v_val, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  insert into public.app_config(key, value, updated_at, updated_by)
  values ('pill_photo_config_archive', v_archive_val, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'pill_photo.config_update', 'app_config', 'pill_photo_config',
    jsonb_build_object(
      'enabled', p_enabled,
      'wikimedia_nlm', v_wikimedia,
      'github_nlm_pillbox', v_github,
      'disabled_photo_count', jsonb_array_length(v_disabled),
      'disabled_photo_ids', v_disabled,
      'reason', v_reason,
      'previous_enabled', coalesce((v_prev->>'enabled')::boolean, false)
    )
  );
  return v_val || jsonb_build_object('providersExt', jsonb_build_object('github_nlm_pillbox', v_github));
end;
$$;
revoke all on function public.admin_set_pill_photo_config(boolean, jsonb, jsonb, text) from public, anon;
grant execute on function public.admin_set_pill_photo_config(boolean, jsonb, jsonb, text) to authenticated;
