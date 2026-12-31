-- Administrator access is granted to authenticated accounts listed in
-- public.app_admins. MFA/authenticator setup remains optional for
-- administrators and officers; it is no longer required for is_admin().
-- Anonymous requests have no auth.uid() and remain blocked server-side.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and exists (select 1 from public.app_admins a where a.user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
