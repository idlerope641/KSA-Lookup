-- Security log retention: delete security_events older than 90 days and
-- audit_log entries older than 365 days. Runs daily at 03:20 UTC via pg_cron;
-- the bootstrap admin audit entry is preserved. No personal operational data
-- is stored in these tables (only account ids, action names and small details).
create extension if not exists pg_cron;

create or replace function public.prune_security_logs(p_security_days integer default 90, p_audit_days integer default 365)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sec integer := 0; v_audit integer := 0;
begin
  delete from public.security_events where created_at < now() - make_interval(days => greatest(1, p_security_days));
  get diagnostics v_sec = row_count;
  delete from public.audit_log where created_at < now() - make_interval(days => greatest(1, p_audit_days)) and action <> 'admin.bootstrap';
  get diagnostics v_audit = row_count;
  return jsonb_build_object('securityEventsPruned', v_sec, 'auditEntriesPruned', v_audit, 'ranAt', now());
end; $$;
revoke all on function public.prune_security_logs(integer, integer) from public;
grant execute on function public.prune_security_logs(integer, integer) to service_role;

select cron.schedule('cophub-prune-security-logs', '20 3 * * *', $$select public.prune_security_logs()$$)
where not exists (select 1 from cron.job where jobname = 'cophub-prune-security-logs');
