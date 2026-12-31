-- Require aal2 (verified TOTP/WebAuthn MFA factor) for administrator
-- authorization. Administrator access is never granted by local storage,
-- frontend state or a first-user shortcut: it requires an app_admins row
-- (server-side, operator-managed) AND an MFA-elevated Supabase session.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from public.app_admins a where a.user_id = auth.uid())
    and coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
