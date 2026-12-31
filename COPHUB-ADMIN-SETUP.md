# CopHub™ Administrator Account Setup

**Administrator email:** admin@cophub.app  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`) — Free plan, us-east-2  
**Auth user id:** `899e667a-4c06-413c-84ef-cb877bacde15` (email confirmed)  
**Live beta build:** `d15e2fc985a6` (built `2026-12-31T20:43:30.281Z`) at https://beta.cophub.app and https://cophub-beta.pages.dev  
**Source:** current `statewide-expansion` HEAD (see `git log`; previous commits `dabad95`, `921057e`, `3958b9df` app build)  
**Detailed email/auth history:** `COPHUB-AUTH-EMAIL-INVESTIGATION.md`

## How administrator access works

1. **Sign in with email** — no password, no authenticator app, no MFA steps.
2. The server identifies the account by `public.app_admins` (`auth.uid()` must match) through `public.is_admin()` (migration `supabase/migrations/202612310003_admin_mfa_optional.sql`). AAL1 sessions are authorized for admin; **MFA is optional** inside a collapsed **Optional: two-factor authentication (MFA)** section.
3. The **Admin** tab appears automatically after sign-in when `is_admin()` returns true. Anonymous users remain blocked.

## Exact sign-in steps

1. Open **https://beta.cophub.app** → **Settings** gear → **Account and Access**.
2. **If already signed in on Safari:** tap **Back** and open **Admin**.
3. **If signed out:** enter **admin@cophub.app** → tap **Send sign-in link** once → check Inbox/Spam for **"Your CopHub sign-in code"** from **CopHub (no-reply@auth.cophub.app)**. The email contains a **6-digit code** and a **Sign in to CopHub** link.
4. **Safari:** tap the link once (single use, ~1 hour) → signed in. **Home Screen app:** type the **6-digit code** under **Sign-in code from email** → **Verify & sign in** (the link opens Safari, so the code is the Home Screen path).
5. Tap **Back** → **Admin** tab (CopHub Admin, `admin@cophub.app · server-verified access`).

**Signing in the Home Screen app when already signed in on Safari:** Safari → Settings → Account and Access → **Sign in on the Home Screen app** → **Get one-time code** (8 chars, e.g. `ABCD-EFGH`, 10 minutes, single use) → Home Screen app → Settings → Account and Access → **Sign in with a linking code from your signed-in device** → enter code → **Verify linking code** → Back → Admin. The Home Screen app keeps its own local department/citations/preferences; signing in does not overwrite them.

## Current server-side configuration

- **Auth user:** `admin@cophub.app` created/email-confirmed. No password stored in CopHub.
- **Admin authorization:** `public.app_admins` row `(user_id=899e667a-…, email=admin@cophub.app)`; operator-managed; never derived from local storage, email domain, frontend flags or first-user registration.
- **Permanent complimentary Pro:** `public.memberships` `tier='complimentary'`, `source='admin-indefinite'`, `starts_at=2026-12-31T19:02:37Z`, `expires_at=NULL`, `revoked_at=NULL`. No payment method or expiration.
- **Profile:** `public.profiles` row with `primary_state='ks'`.
- **Admin gate:** `202612310003_admin_mfa_optional.sql` (supersedes `202612310002_admin_mfa_required.sql`). All admin RPCs/RLS call `is_admin()`.
- **MFA:** optional TOTP UI remains; 0 factors enrolled.
- **Auth URLs/OTP:** Site URL `https://beta.cophub.app`; redirect allow-list `https://beta.cophub.app,https://beta.cophub.app/**`; OTP length 6; OTP/link expiry 3600 s; anonymous sign-ins disabled.
- **Custom SMTP (configured 2026-12-31 20:41 UTC):** Resend free tier; sending domain **`auth.cophub.app`** verified via Resend Auto configure (Cloudflare DNS: MX/SPF on `send.auth`, DKIM on `resend._domainkey.auth`; existing Cloudflare Email Routing on `cophub.app` untouched). Supabase config: `smtp_host=smtp.resend.com`, `smtp_port=587`, `smtp_user=resend`, `smtp_admin_email=no-reply@auth.cophub.app`, `smtp_sender_name=CopHub`, `rate_limit_email_sent=30` (reloader log confirmed 2/1h → 30). API key lives only in local `C:\Users\dboll\.cophub\smtp.env` (not committed/printed; sending-access key).
- **Email templates:** magic-link and confirmation subjects **"Your CopHub sign-in code"**; body includes the link (`{{ .ConfirmationURL }}`) and a 6-digit code (`{{ .Token }}`), single use, ~1 hour expiry.
- **One-time device linking:** migration `202612310004_device_link_codes.sql` + Edge Function `device-link` (v2, `verify_jwt:false`, CORS allows beta + pages.dev origins). Codes are 8 chars, SHA-256 stored, 10-min TTL, one active per user, atomic single-use redemption; redeem returns only a one-time magic-link token hash via Admin `generate_link` (no email sent). `entitlement-token` v2 has matching CORS allowlist.
- **Audit:** `admin.bootstrap` entry in `public.audit_log`.
- **Frontend:** Account & Access shows **CopHub (no-reply@auth.cophub.app)** / **"Your CopHub sign-in code"** guidance, persistent resend cooldown, friendly expired/reused-link message, Home Screen linking-code sections, paste-link fallback, and collapsed optional MFA.

## Live verification

- **Custom SMTP config:** Supabase read-back shows SMTP host/port/user/from/sender name, rate limit 30, templates with `{{ .Token }}` and `{{ .ConfirmationURL }}`. Real `POST /auth/v1/otp` for admin@cophub.app at **20:41:43 UTC** returned **200** after config reload.
- **App build `d15e2fc985a6`:** local OTP UX **10/10**; live mocked OTP UX **6/6** (OTP POST intercepted, zero real emails). Email receipt/6-digit code rendering to be confirmed by owner in personal Gmail.
- **Home Screen linking code:** Edge Function API **7/7**; live two-context flow **12/12** (beta origin) and pages.dev-origin test passed after CORS v2; invalid/reused codes rejected; test sessions signed out locally.
- **Simple admin flow:** live magic-link flow **13/13** (prior build; same auth logic) — AAL1 admin sees Admin tab + CopHub Admin dashboard; anonymous blocked (`is_admin` false, admin_stats 401).
- **Sign-out isolation:** `scope=local` verified **7/7**; "Sign out on this device" revokes only the current session.
- **Other regressions:** live search performance 18 checks 0 FAIL (Chromium + WebKit); calendar-cloud 64/64; department-import-fix 26/26; `security:audit` OK (277 files); TypeScript clean.

## Email notes / limits

- Resend free tier: ~3,000 emails/month (≈100/day), subject to Resend terms; no card/paid plan added. Supabase rate limit set to 30 sign-in emails/hour; if Resend's daily cap is reached, delivery pauses until the next day.
- Owner's personal Gmail receives `admin@cophub.app` via Cloudflare Email Routing; the new sign-in emails go to the address the user enters and come from `no-reply@auth.cophub.app`.
- The app still enforces a short resend cooldown and shows clear messages for 429s; expired/reused links show a friendly message.
- No paid Supabase plan, Stripe, analytics, tracking or new permissions were added.

## Other notes

- Supabase Free projects pause after one week of inactivity; optional accounts would be unavailable during a pause while anonymous legal lookup remains unaffected.
- Additional administrators: create/confirm auth user, insert `app_admins` row, optionally grant complimentary membership. Never hardcode admin emails/IDs in frontend code.
- GitHub Actions automation still awaits a user-created `CLOUDFLARE_API_TOKEN` secret; this deployment used the local Wrangler OAuth session.
- Existing KSA Lookup production, old GitHub Pages beta and My 10-21 were not modified; no payments/Stripe or public launch were activated.
