-- Administrator-only missing/broken/gap photograph reporting and queue.
-- Additive/idempotent. Direct table access is revoked; only is_admin()-gated
-- security-definer RPCs can read or write reports. No photograph files stored.
begin;

create table if not exists public.pill_photo_gap_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  product_ndc text not null check (product_ndc ~ '^[0-9]{4,5}-[0-9]{3,4}$'),
  appearance_key text not null default '' check (length(appearance_key) <= 500),
  medication_name text not null default '' check (length(medication_name) <= 300),
  labeler_name text not null default '' check (length(labeler_name) <= 300),
  imprint text not null default '' check (length(imprint) <= 120),
  colors text not null default '' check (length(colors) <= 200),
  shapes text not null default '' check (length(shapes) <= 200),
  size_mm numeric(8,2) null check (size_mm is null or (size_mm > 0 and size_mm < 200)),
  score_value integer null check (score_value is null or (score_value >= 0 and score_value <= 20)),
  dosage_form text not null default '' check (length(dosage_form) <= 160),
  reason_code text not null check (reason_code in ('missing_photograph','broken_link','disabled_provider','licensing_restriction','failed_association','other')),
  notes text not null default '' check (length(notes) <= 1200),
  status text not null default 'open' check (status in ('open','investigating','resolved','dismissed')),
  resolution_note text not null default '' check (length(resolution_note) <= 1200),
  resolved_photo_id text null check (resolved_photo_id is null or resolved_photo_id ~ '^[a-z0-9][a-z0-9._:-]{0,159}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.pill_photo_gap_reports enable row level security;
revoke all on table public.pill_photo_gap_reports from public, anon, authenticated;
create index if not exists pill_photo_gap_reports_status_idx on public.pill_photo_gap_reports(status, created_at desc);
create index if not exists pill_photo_gap_reports_ndc_idx on public.pill_photo_gap_reports(product_ndc);

create or replace function public.admin_report_pill_photo_gap(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_row public.pill_photo_gap_reports;
  v_ndc text;
  v_reason text;
  v_notes text;
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_payload';
  end if;
  v_ndc := btrim(coalesce(p_payload->>'productNdc', ''));
  if v_ndc !~ '^[0-9]{4,5}-[0-9]{3,4}$' then
    raise exception 'invalid_product_ndc';
  end if;
  v_reason := btrim(coalesce(p_payload->>'reasonCode', 'missing_photograph'));
  if v_reason not in ('missing_photograph','broken_link','disabled_provider','licensing_restriction','failed_association','other') then
    raise exception 'invalid_reason_code';
  end if;
  v_notes := btrim(coalesce(p_payload->>'notes', ''));
  if length(v_notes) > 1200 then
    raise exception 'notes_too_long';
  end if;
  insert into public.pill_photo_gap_reports(
    created_by, product_ndc, appearance_key, medication_name, labeler_name, imprint,
    colors, shapes, size_mm, score_value, dosage_form, reason_code, notes
  ) values (
    auth.uid(), v_ndc, left(btrim(coalesce(p_payload->>'appearanceKey','')), 500),
    left(btrim(coalesce(p_payload->>'medicationName','')), 300),
    left(btrim(coalesce(p_payload->>'labelerName','')), 300),
    left(btrim(coalesce(p_payload->>'imprint','')), 120),
    left(btrim(coalesce(p_payload->>'colors','')), 200),
    left(btrim(coalesce(p_payload->>'shapes','')), 200),
    nullif(p_payload->>'sizeMm','')::numeric,
    nullif(p_payload->>'scoreValue','')::integer,
    left(btrim(coalesce(p_payload->>'dosageForm','')), 160),
    v_reason, v_notes
  ) returning * into v_row;
  v_id := v_row.id;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'pill_photo.gap_report', 'pill_photo_gap', v_id::text,
    jsonb_build_object('productNdc', v_ndc, 'reasonCode', v_reason, 'hasNotes', length(v_notes) > 0)
  );
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.admin_report_pill_photo_gap(jsonb) from public, anon;
grant execute on function public.admin_report_pill_photo_gap(jsonb) to authenticated;

create or replace function public.admin_list_pill_photo_gaps(
  p_status text default null,
  p_search text default null,
  p_limit integer default 500
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 500), 2000));
  v_result jsonb;
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;
  if v_status is not null and v_status not in ('open','investigating','resolved','dismissed','all') then
    raise exception 'invalid_status';
  end if;
  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb) into v_result
  from (
    select * from public.pill_photo_gap_reports r
    where (v_status is null or v_status = 'all' or r.status = v_status)
      and (v_search is null or lower(concat_ws(' ', r.product_ndc, r.medication_name, r.labeler_name, r.imprint, r.reason_code, r.notes, r.appearance_key)) like '%' || v_search || '%')
    order by r.created_at desc
    limit v_limit
  ) t;
  return v_result;
end;
$$;
revoke all on function public.admin_list_pill_photo_gaps(text, text, integer) from public, anon;
grant execute on function public.admin_list_pill_photo_gaps(text, text, integer) to authenticated;

create or replace function public.admin_update_pill_photo_gap(
  p_id uuid,
  p_status text,
  p_resolution_note text default null,
  p_resolved_photo_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.pill_photo_gap_reports;
  v_status text := btrim(coalesce(p_status, ''));
  v_note text := btrim(coalesce(p_resolution_note, ''));
begin
  if not public.is_admin() then
    raise exception 'not_authorized';
  end if;
  if v_status not in ('open','investigating','resolved','dismissed') then
    raise exception 'invalid_status';
  end if;
  if length(v_note) > 1200 then
    raise exception 'resolution_note_too_long';
  end if;
  update public.pill_photo_gap_reports
  set status = v_status, resolution_note = v_note,
      resolved_photo_id = nullif(btrim(coalesce(p_resolved_photo_id, '')), ''),
      updated_at = now(), updated_by = auth.uid()
  where id = p_id
  returning * into v_row;
  if v_row.id is null then
    raise exception 'report_not_found';
  end if;
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'pill_photo.gap_update', 'pill_photo_gap', v_row.id::text,
    jsonb_build_object('status', v_status, 'resolvedPhotoId', v_row.resolved_photo_id)
  );
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.admin_update_pill_photo_gap(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_pill_photo_gap(uuid, text, text, text) to authenticated;

commit;
