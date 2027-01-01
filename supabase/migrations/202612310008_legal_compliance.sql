-- Legal & Compliance infrastructure (CopHub LLC).
-- Drafts are private: direct table access is disabled for anon/authenticated.
-- Published/effective documents are exposed only through legal_public_documents().
-- Acceptance records are immutable to clients and written only through the
-- server-validating record_legal_acceptances() RPC.
-- No legal document is approved, published, or assigned an effective date here.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.legal_document_versions (
  id uuid primary key default gen_random_uuid(),
  document_key text not null check (document_key ~ '^[a-z0-9_]{3,64}$'),
  version text not null check (version ~ '^[0-9]+(\.[0-9]+){1,3}$'),
  title text not null check (length(title) between 3 and 200),
  short_title text not null check (length(short_title) between 2 and 120),
  slug text not null check (slug ~ '^[a-z0-9-]{2,80}$'),
  content_md text not null check (length(content_md) between 20 and 250000),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft' check (status in ('draft', 'approved', 'scheduled', 'published', 'superseded')),
  approval_status text not null default 'pending_owner_and_attorney_review'
    check (approval_status in ('pending_owner_and_attorney_review', 'approved_for_publication', 'rejected', 'superseded')),
  effective_date date,
  requires_acceptance boolean not null default true,
  acceptance_type text not null default 'acceptance'
    check (acceptance_type in ('acceptance', 'acknowledgment', 'separate_checkout_consent_future')),
  required_contexts text[] not null default '{}'::text[],
  audience text[] not null default '{}'::text[],
  public_page boolean not null default false,
  footer_order integer,
  change_summary text,
  source_file text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references auth.users(id) on delete set null,
  published_at timestamptz,
  published_by uuid references auth.users(id) on delete set null,
  superseded_at timestamptz,
  superseded_by uuid references auth.users(id) on delete set null,
  constraint legal_document_versions_key_version_unique unique (document_key, version),
  constraint legal_document_versions_date_state_check check (
    (status in ('draft', 'approved') and effective_date is null)
    or (status in ('scheduled', 'published', 'superseded') and effective_date is not null)
  ),
  constraint legal_document_versions_public_approval_check check (
    status in ('draft', 'approved') or approval_status in ('approved_for_publication', 'superseded')
  )
);
alter table public.legal_document_versions drop constraint if exists legal_document_versions_public_approval_check;
alter table public.legal_document_versions add constraint legal_document_versions_public_approval_check check (
  status in ('draft', 'approved') or approval_status in ('approved_for_publication', 'superseded')
);
create index if not exists legal_document_versions_key_idx on public.legal_document_versions(document_key, effective_date desc, published_at desc);
create index if not exists legal_document_versions_status_idx on public.legal_document_versions(status, effective_date);

drop trigger if exists legal_document_versions_updated_at on public.legal_document_versions;
create trigger legal_document_versions_updated_at before update on public.legal_document_versions
for each row execute function public.set_updated_at();

create table if not exists public.legal_acceptances (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  document_key text not null,
  document_version text not null,
  document_hash text not null check (document_hash ~ '^[0-9a-f]{64}$'),
  acceptance_type text not null check (acceptance_type in ('acceptance', 'acknowledgment', 'separate_checkout_consent_future')),
  app_environment text not null check (app_environment in ('beta', 'production')),
  interface_version text not null check (length(interface_version) between 1 and 64),
  accepted_at timestamptz not null default now(),
  constraint legal_acceptances_document_fk foreign key (document_key, document_version)
    references public.legal_document_versions(document_key, version) on delete restrict,
  constraint legal_acceptances_user_doc_version_unique unique (user_id, document_key, document_version)
);
create index if not exists legal_acceptances_user_idx on public.legal_acceptances(user_id, accepted_at desc);
create index if not exists legal_acceptances_document_idx on public.legal_acceptances(document_key, document_version, user_id);

create table if not exists public.legal_publication_events (
  id bigserial primary key,
  version_id uuid not null references public.legal_document_versions(id) on delete restrict,
  document_key text not null,
  document_version text not null,
  content_hash text not null,
  action text not null check (action in ('approved', 'published', 'scheduled', 'superseded')),
  effective_date date,
  actor_id uuid references auth.users(id) on delete set null,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists legal_publication_events_created_idx on public.legal_publication_events(created_at desc);
create index if not exists legal_publication_events_doc_idx on public.legal_publication_events(document_key, version_id);

-- ---------------------------------------------------------------------------
-- RLS + permissions: no direct client access to drafts/events; own read-only
-- acceptance history. All mutations go through security-definer RPCs below.
-- ---------------------------------------------------------------------------
alter table public.legal_document_versions enable row level security;
alter table public.legal_acceptances enable row level security;
alter table public.legal_publication_events enable row level security;

revoke all on table public.legal_document_versions from public, anon, authenticated;
revoke all on table public.legal_acceptances from public, anon, authenticated;
revoke all on table public.legal_publication_events from public, anon, authenticated;
revoke all on sequence public.legal_acceptances_id_seq from public, anon, authenticated;
revoke all on sequence public.legal_publication_events_id_seq from public, anon, authenticated;
grant all on table public.legal_document_versions to service_role;
grant all on table public.legal_acceptances to service_role;
grant all on table public.legal_publication_events to service_role;
grant usage, select on sequence public.legal_acceptances_id_seq to service_role;
grant usage, select on sequence public.legal_publication_events_id_seq to service_role;
grant select on table public.legal_acceptances to authenticated;

drop policy if exists legal_acceptances_select_own on public.legal_acceptances;
create policy legal_acceptances_select_own on public.legal_acceptances
  for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Internal helper: currently effective published/scheduled version for a key.
-- Drafts, approved-but-unpublished, future-effective, and superseded rows are
-- never returned. If a future version is scheduled, the prior version remains
-- active until the future effective date arrives.
-- ---------------------------------------------------------------------------
create or replace function public.legal_active_version(p_key text)
returns public.legal_document_versions
language sql stable security definer set search_path = public, pg_temp as $$
  select v.*
  from public.legal_document_versions v
  where v.document_key = p_key
    and v.approval_status = 'approved_for_publication'
    and v.status in ('published', 'scheduled')
    and v.effective_date is not null
    and v.effective_date <= current_date
  order by v.effective_date desc, v.published_at desc nulls last, v.created_at desc
  limit 1;
$$;
revoke all on function public.legal_active_version(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public read RPC: active published/effective documents only.
-- No status/approval metadata beyond public-safe fields; no drafts ever.
-- ---------------------------------------------------------------------------
create or replace function public.legal_public_documents()
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  with active as (
    select v.*
    from unnest(array[
      'terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer',
      'acceptable_use_policy', 'subscription_refund_policy', 'private_beta_testing_agreement'
    ]::text[]) as k(document_key)
    cross join lateral public.legal_active_version(k.document_key) v
  )
  select jsonb_build_object(
    'documents', coalesce(jsonb_agg(jsonb_build_object(
      'document_key', a.document_key,
      'version', a.version,
      'title', a.title,
      'short_title', a.short_title,
      'slug', a.slug,
      'content_md', a.content_md,
      'content_hash', a.content_hash,
      'effective_date', a.effective_date,
      'requires_acceptance', a.requires_acceptance,
      'acceptance_type', a.acceptance_type,
      'required_contexts', a.required_contexts,
      'audience', a.audience,
      'public_page', a.public_page,
      'footer_order', a.footer_order
    ) order by a.footer_order nulls last, a.document_key), '[]'::jsonb),
    'server_time', now()
  )
  from active a
  where a.id is not null;
$$;
revoke all on function public.legal_public_documents() from public;
grant execute on function public.legal_public_documents() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Authenticated user acceptance history (own records only).
-- ---------------------------------------------------------------------------
create or replace function public.legal_my_acceptances()
returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'acceptances', coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id,
      'document_key', a.document_key,
      'document_version', a.document_version,
      'content_hash', a.document_hash,
      'acceptance_type', a.acceptance_type,
      'app_environment', a.app_environment,
      'interface_version', a.interface_version,
      'accepted_at', a.accepted_at
    ) order by a.accepted_at desc, a.id desc), '[]'::jsonb),
    'server_time', now()
  )
  from public.legal_acceptances a
  where a.user_id = auth.uid();
$$;
revoke all on function public.legal_my_acceptances() from public, anon;
grant execute on function public.legal_my_acceptances() to authenticated;

-- ---------------------------------------------------------------------------
-- Server-validated, idempotent acceptance recording.
-- Client supplies only expected document_key/version/content_hash. The server
-- resolves the currently active version itself, rejects stale/mismatched
-- expectations, stores the server's authoritative version/hash/type and uses
-- the server clock for accepted_at. Duplicate submissions return the existing
-- record without modifying it.
-- ---------------------------------------------------------------------------
create or replace function public.record_legal_acceptances(
  p_entries jsonb,
  p_interface_version text default 'legal-ui-v1',
  p_environment text default 'beta'
)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_entry jsonb;
  v_key text;
  v_version text;
  v_hash text;
  v_doc public.legal_document_versions%rowtype;
  v_acc public.legal_acceptances%rowtype;
  v_results jsonb := '[]'::jsonb;
  v_seen text[] := '{}'::text[];
  v_count integer := 0;
begin
  if v_uid is null then raise exception 'Sign in is required to record legal acceptance.' using errcode = '42501'; end if;
  if p_entries is null or jsonb_typeof(p_entries) <> 'array' then
    raise exception 'Legal acceptance entries must be a JSON array.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_entries);
  if v_count < 1 or v_count > 12 then
    raise exception 'Legal acceptance entries are required and limited to 12 documents per request.' using errcode = '22023';
  end if;
  if p_interface_version is null or btrim(p_interface_version) = '' or length(btrim(p_interface_version)) > 64 then
    raise exception 'Invalid legal acceptance interface version.' using errcode = '22023';
  end if;
  if p_environment is null or p_environment not in ('beta', 'production') then
    raise exception 'Invalid application environment for legal acceptance.' using errcode = '22023';
  end if;

  for v_entry in select value from jsonb_array_elements(p_entries) loop
    if jsonb_typeof(v_entry) <> 'object' then
      raise exception 'Each legal acceptance entry must be an object.' using errcode = '22023';
    end if;
    v_key := v_entry ->> 'document_key';
    v_version := v_entry ->> 'document_version';
    v_hash := v_entry ->> 'content_hash';
    if v_key is null or v_key !~ '^[a-z0-9_]{3,64}$' or v_version is null or v_hash is null or v_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'Each legal acceptance entry requires document_key, document_version and content_hash.' using errcode = '22023';
    end if;
    if v_key = any(v_seen) then raise exception 'Duplicate legal document in acceptance request.' using errcode = '22023'; end if;
    v_seen := array_append(v_seen, v_key);

    select * into v_doc from public.legal_active_version(v_key);
    if v_doc.id is null then
      raise exception 'Legal document % is not currently published and effective.', v_key using errcode = 'P0002';
    end if;
    if v_doc.version <> v_version or v_doc.content_hash <> v_hash then
      raise exception 'The accepted version of % is no longer current. Review the updated document and accept it again.', v_doc.short_title using errcode = '40001';
    end if;
    if not v_doc.requires_acceptance then
      raise exception 'Legal document % does not require an acceptance record.', v_key using errcode = '22023';
    end if;

    insert into public.legal_acceptances(user_id, document_key, document_version, document_hash, acceptance_type, app_environment, interface_version)
    values (v_uid, v_doc.document_key, v_doc.version, v_doc.content_hash, v_doc.acceptance_type, p_environment, btrim(p_interface_version))
    on conflict (user_id, document_key, document_version) do nothing;

    select * into v_acc from public.legal_acceptances
     where user_id = v_uid and document_key = v_doc.document_key and document_version = v_doc.version;
    if v_acc.document_hash <> v_doc.content_hash then
      raise exception 'Stored acceptance integrity mismatch for %. Contact support.', v_doc.short_title using errcode = 'P0001';
    end if;
    v_results := v_results || jsonb_build_object(
      'document_key', v_acc.document_key,
      'document_version', v_acc.document_version,
      'content_hash', v_acc.document_hash,
      'acceptance_type', v_acc.acceptance_type,
      'app_environment', v_acc.app_environment,
      'interface_version', v_acc.interface_version,
      'accepted_at', v_acc.accepted_at,
      'server_verified', true
    );
  end loop;
  return jsonb_build_object('acceptances', v_results, 'server_time', now());
end; $$;
revoke all on function public.record_legal_acceptances(jsonb, text, text) from public, anon;
grant execute on function public.record_legal_acceptances(jsonb, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin legal management RPCs (administrator + AAL2 when MFA is enrolled).
-- Admin review includes draft content; this RPC is the only path for drafts.
-- It returns aggregate acceptance data only, never local citations/calendar/
-- department records.
-- ---------------------------------------------------------------------------
create or replace function public.admin_legal_compliance()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_docs jsonb;
  v_active jsonb;
  v_counts jsonb;
  v_events jsonb;
  v_renewal jsonb;
  v_registered integer;
  v_authenticated integer;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'document_key', d.document_key, 'version', d.version, 'title', d.title,
    'short_title', d.short_title, 'slug', d.slug, 'content_md', d.content_md,
    'content_hash', d.content_hash, 'status', d.status, 'approval_status', d.approval_status,
    'effective_date', d.effective_date, 'requires_acceptance', d.requires_acceptance,
    'acceptance_type', d.acceptance_type, 'required_contexts', d.required_contexts,
    'audience', d.audience, 'public_page', d.public_page, 'footer_order', d.footer_order,
    'change_summary', d.change_summary, 'created_at', d.created_at, 'updated_at', d.updated_at,
    'approved_at', d.approved_at, 'approved_by', d.approved_by, 'published_at', d.published_at,
    'published_by', d.published_by, 'superseded_at', d.superseded_at,
    'effective_now', (d.approval_status = 'approved_for_publication' and d.status in ('published', 'scheduled') and d.effective_date is not null and d.effective_date <= current_date),
    'is_current_version', exists (select 1 from public.legal_active_version(d.document_key) a where a.id = d.id)
  ) order by d.document_key, d.created_at desc), '[]'::jsonb) into v_docs
  from public.legal_document_versions d;

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_key', a.document_key, 'version', a.version, 'short_title', a.short_title,
    'effective_date', a.effective_date, 'content_hash', a.content_hash,
    'requires_acceptance', a.requires_acceptance, 'acceptance_type', a.acceptance_type,
    'required_contexts', a.required_contexts
  ) order by a.footer_order nulls last, a.document_key), '[]'::jsonb) into v_active
  from unnest(array[
    'terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer',
    'acceptable_use_policy', 'subscription_refund_policy', 'private_beta_testing_agreement'
  ]::text[]) as k(document_key)
  cross join lateral public.legal_active_version(k.document_key) a
  where a.id is not null;

  select coalesce(jsonb_agg(jsonb_build_object(
    'document_key', c.document_key, 'document_version', c.document_version,
    'content_hash', c.content_hash, 'acceptance_type', c.acceptance_type,
    'accepted_users', c.accepted_users, 'last_accepted_at', c.last_accepted_at
  ) order by c.document_key, c.document_version), '[]'::jsonb) into v_counts
  from (
    select document_key, document_version, document_hash as content_hash, acceptance_type,
           count(distinct user_id)::int as accepted_users, max(accepted_at) as last_accepted_at
    from public.legal_acceptances
    group by document_key, document_version, document_hash, acceptance_type
  ) c;

  -- Users missing one or more currently effective core required documents.
  with core_active as (
    select a.*
    from unnest(array['terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer', 'acceptable_use_policy']::text[]) as k(document_key)
    cross join lateral public.legal_active_version(k.document_key) a
    where a.id is not null and a.requires_acceptance and 'core' = any(a.required_contexts)
  ), user_missing as (
    select p.id as user_id, coalesce(p.email, u.email) as email,
           array_agg(ca.document_key order by ca.document_key) as missing_keys
    from public.profiles p
    left join auth.users u on u.id = p.id
    cross join core_active ca
    where not exists (
      select 1 from public.legal_acceptances a
      where a.user_id = p.id and a.document_key = ca.document_key
        and a.document_version = ca.version and a.document_hash = ca.content_hash
    )
    group by p.id, coalesce(p.email, u.email)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', user_id, 'email', email, 'missing_document_keys', missing_keys
  ) order by email nulls last), '[]'::jsonb) into v_renewal from user_missing;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'document_key', e.document_key, 'document_version', e.document_version,
    'content_hash', e.content_hash, 'action', e.action, 'effective_date', e.effective_date,
    'actor_id', e.actor_id, 'note', e.note, 'created_at', e.created_at
  ) order by e.created_at desc, e.id desc), '[]'::jsonb) into v_events
  from (select * from public.legal_publication_events order by created_at desc, id desc limit 100) e;

  select count(*)::int into v_registered from public.profiles;
  select count(distinct user_id)::int into v_authenticated from public.legal_acceptances;

  return jsonb_build_object(
    'documents', v_docs,
    'active_documents', v_active,
    'acceptance_counts', v_counts,
    'users_requiring_renewal', v_renewal,
    'publication_events', v_events,
    'registered_users', v_registered,
    'users_with_any_acceptance', v_authenticated,
    'pending_owner_approvals', (select count(*)::int from public.legal_document_versions where status = 'draft' and approval_status = 'pending_owner_and_attorney_review'),
    'current_date', current_date,
    'server_time', now()
  );
end; $$;
revoke all on function public.admin_legal_compliance() from public, anon;
grant execute on function public.admin_legal_compliance() to authenticated;

create or replace function public.admin_approve_legal_document(p_version_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_doc public.legal_document_versions%rowtype; v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  select * into v_doc from public.legal_document_versions where id = p_version_id for update;
  if not found then raise exception 'Legal document version not found.' using errcode = 'P0002'; end if;
  if v_doc.status <> 'draft' then raise exception 'Only draft documents can be approved.' using errcode = '22023'; end if;
  update public.legal_document_versions
     set status = 'approved', approval_status = 'approved_for_publication', approved_at = now(), approved_by = auth.uid()
   where id = p_version_id;
  insert into public.legal_publication_events(version_id, document_key, document_version, content_hash, action, actor_id, note)
  values (v_doc.id, v_doc.document_key, v_doc.version, v_doc.content_hash, 'approved', auth.uid(), v_note);
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'legal.approve', 'legal_document', v_doc.id::text, jsonb_build_object('document_key', v_doc.document_key, 'version', v_doc.version, 'content_hash', v_doc.content_hash));
  return jsonb_build_object('id', v_doc.id, 'document_key', v_doc.document_key, 'version', v_doc.version, 'status', 'approved', 'approval_status', 'approved_for_publication');
end; $$;
revoke all on function public.admin_approve_legal_document(uuid, text) from public, anon;
grant execute on function public.admin_approve_legal_document(uuid, text) to authenticated;

create or replace function public.admin_publish_legal_document(p_version_id uuid, p_effective_date date, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_doc public.legal_document_versions%rowtype;
  v_old public.legal_document_versions%rowtype;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 500), '');
  v_new_status text;
begin
  if not public.is_admin() then raise exception 'administrator access with verified MFA required' using errcode = '42501'; end if;
  if p_effective_date is null then raise exception 'An explicit effective date is required to publish a legal document.' using errcode = '22023'; end if;
  if p_effective_date < current_date then raise exception 'Effective date must be today or a future date; retroactive publication is not permitted.' using errcode = '22023'; end if;
  select * into v_doc from public.legal_document_versions where id = p_version_id for update;
  if not found then raise exception 'Legal document version not found.' using errcode = 'P0002'; end if;
  if v_doc.approval_status <> 'approved_for_publication' or v_doc.status not in ('approved', 'scheduled') then
    raise exception 'The document must be explicitly approved before publication.' using errcode = '22023';
  end if;

  if p_effective_date <= current_date then
    v_new_status := 'published';
    update public.legal_document_versions
       set status = 'published', effective_date = p_effective_date, published_at = now(), published_by = auth.uid()
     where id = v_doc.id;
    for v_old in
      select * from public.legal_document_versions
      where document_key = v_doc.document_key and id <> v_doc.id and status in ('published', 'scheduled')
      for update
    loop
      update public.legal_document_versions
         set status = 'superseded', approval_status = 'superseded', superseded_at = now(), superseded_by = auth.uid()
       where id = v_old.id;
      insert into public.legal_publication_events(version_id, document_key, document_version, content_hash, action, effective_date, actor_id, note)
      values (v_old.id, v_old.document_key, v_old.version, v_old.content_hash, 'superseded', p_effective_date, auth.uid(), v_note);
    end loop;
  else
    v_new_status := 'scheduled';
    update public.legal_document_versions
       set status = 'scheduled', effective_date = p_effective_date, published_at = now(), published_by = auth.uid()
     where id = v_doc.id;
  end if;

  insert into public.legal_publication_events(version_id, document_key, document_version, content_hash, action, effective_date, actor_id, note)
  values (v_doc.id, v_doc.document_key, v_doc.version, v_doc.content_hash, v_new_status, p_effective_date, auth.uid(), v_note);
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'legal.publish', 'legal_document', v_doc.id::text, jsonb_build_object('document_key', v_doc.document_key, 'version', v_doc.version, 'content_hash', v_doc.content_hash, 'status', v_new_status, 'effective_date', p_effective_date));
  return jsonb_build_object('id', v_doc.id, 'document_key', v_doc.document_key, 'version', v_doc.version, 'status', v_new_status, 'effective_date', p_effective_date);
end; $$;
revoke all on function public.admin_publish_legal_document(uuid, date, text) from public, anon;
grant execute on function public.admin_publish_legal_document(uuid, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Invitation redemption: preserve existing atomic, email-bound, single-use
-- behavior; when approved legal documents are published/effective, require
-- server-verified acceptance before consuming the invitation. Opening the
-- agreement screen never consumes an invitation. Drafts impose no gate.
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
  insert into public.audit_log(actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'invitation.redeem', 'invitation', v_inv.id::text, jsonb_build_object('tier', v_tier));
  return jsonb_build_object('tier', v_tier, 'stateId', v_inv.state_id, 'expiresAt', v_expires, 'indefinite', v_expires is null, 'redeemedAt', now());
end; $$;
revoke all on function public.redeem_invitation(text) from public, anon;
grant execute on function public.redeem_invitation(text) to authenticated, service_role;
