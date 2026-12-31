-- One-time device linking codes: a signed-in device can create a short-lived
-- code, and another browser/Home Screen app can redeem it to receive a
-- Supabase Auth magic-link token for the same account (no email sent).
create table if not exists public.device_link_codes (
  code_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);

create index if not exists device_link_codes_user_idx on public.device_link_codes(user_id);
create index if not exists device_link_codes_expires_idx on public.device_link_codes(expires_at);

alter table public.device_link_codes enable row level security;
revoke all on table public.device_link_codes from anon, authenticated;
grant all on table public.device_link_codes to service_role;
