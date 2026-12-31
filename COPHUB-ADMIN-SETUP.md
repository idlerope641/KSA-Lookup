# CopHub™ Administrator Account Setup

**Administrator email:** admin@cophub.app  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`) — Free plan, us-east-2  
**Auth user id:** `899e667a-4c06-413c-84ef-cb877bacde15` (email confirmed)  
**Live beta build:** `1ac9780f129c` at https://beta.cophub.app and https://cophub-beta.pages.dev  
**Source:** current `statewide-expansion` HEAD after this cycle (see git log; previous commits `63a33ce`, `41effa0`)  
**Email delivery investigation:** see `COPHUB-AUTH-EMAIL-INVESTIGATION.md` for log evidence, root causes and rate-limit details.

## Current status (as of 2026-12-31 19:29 UTC)

- Auth user `admin@cophub.app` is **created, email-confirmed and able to receive sign-in emails**.
- `public.app_admins` row exists; `public.memberships` row is `tier='complimentary'`, `source='admin-indefinite'`, `expires_at=NULL`, `revoked_at=NULL`; `public.profiles` row exists.
- **Sign-in email verified working:** the user's iPhone requested a link at **19:12:41 UTC**; Supabase logged `mail.send` to `admin@cophub.app`; the link was opened at **19:13:02 UTC** and logged in as `admin@cophub.app` (AAL1). A second open at 19:15:28 UTC returned 403 invalid/expired because links are single-use.
- **MFA is not yet enrolled:** current TOTP factor count is **0**. The account is intentionally ready for the owner to enroll their own authenticator; no owner secret is stored or shared. Until MFA is enrolled, the **Admin** tab stays hidden and admin RPCs reject AAL1 sessions.
- Temporary TOTP factors used for automated gate/UI verification were deleted; factor count is 0.
- Live end-to-end MFA UI enrollment flow was verified on build `1ac9780f129c` with a temporary test session and temporary factor (deleted after): AAL1 → Set up authenticator app → AAL2 → Back → Admin tab appears → CopHub Admin dashboard loads.

## Server-side configuration

1. **Authentication account:** `admin@cophub.app` confirmed via Supabase Auth Admin API. Sign-in uses emailed one-time magic links, then TOTP MFA. No password is stored/hardcoded in CopHub.
2. **Administrator authorization:** `public.app_admins(user_id, email)` row. Admin is never derived from local storage, frontend flags, email domain or first-user registration.
3. **Permanent complimentary Pro:** `public.memberships` (`complimentary`, `admin-indefinite`, no expiration/revocation). No payment method, subscription or expiration.
4. **Server-enforced MFA gate:** migration `supabase/migrations/202612310002_admin_mfa_required.sql` defines `public.is_admin()` to require an `app_admins` row **and** JWT `aal='aal2'`. All admin RPCs/RLS policies call `is_admin()`. AAL1 sessions are rejected even for this account.
5. **Auth settings:** `mfa_allow_low_aal=false`; TOTP enroll/verify enabled; phone/SMS and WebAuthn MFA disabled; anonymous sign-ins disabled; Site URL `https://beta.cophub.app`; redirect allow-list `https://beta.cophub.app,https://beta.cophub.app/**`; OTP length 6; OTP/link expiry 3600 s; built-in Supabase SMTP (`smtp_host=null`, `rate_limit_email_sent=2` per hour).
6. **Audit:** `admin.bootstrap` entry written to `public.audit_log` (`method: operator-setup`).
7. **Frontend:** Settings → Account and Access includes account sign-in with explicit sender/subject/limit guidance and persistent resend cooldown (build `1ac9780f129c`), plus **Two-factor authentication (MFA)**: set up authenticator app (QR or secret + 6-digit code), verify existing authenticator at AAL1, and show AAL2 verified state. Admin tab renders only when server `is_admin()` returns true.

## First-time sign-in: complete MFA now

A valid sign-in session from the 19:13:02 UTC email link exists on the owner's iPhone (last email-link login recorded). A new email is not required to finish MFA:

1. On the same iPhone/Safari, open **https://beta.cophub.app** (reload once if the newest build is not yet showing; the local session should persist).
2. Tap **Settings** gear → **Account and Access**.
3. Confirm **admin@cophub.app**, **Complimentary Pro · Pro features**, **Membership expires: No expiration**.
4. Under **Two-factor authentication (MFA)** tap **Set up authenticator app**.
5. Scan the QR code with a standard TOTP authenticator app, or copy the displayed setup secret into the app.
6. Enter the current 6-digit code and tap **Verify & enable MFA**.
7. Wait for **"Two-factor authentication enabled. Administrator access now requires verified MFA (AAL2)."** and **"Authenticator verified for this session (AAL2)."**
8. Tap **Back** (top-left). The **Admin** tab appears (server-verified AAL2). Open it to manage invitations, memberships, states and health.

If the MFA section shows **Verify authenticator code** instead of **Set up authenticator app**, a verified factor already exists; enter its code and verify.

## Future sign-ins

1. Open **https://beta.cophub.app** → **Settings** → **Account and Access**.
2. Enter **admin@cophub.app** → tap **Send sign-in link** once. Wait for the cooldown countdown; do not tap repeatedly. Limits: 1 request per minute per address and **2 sign-in emails per hour for the whole app**.
3. Check **Inbox and Spam** for **"Your sign-in link"** from **noreply@mail.app.supabase.io** (Cloudflare Email Routing forwards `admin@cophub.app`).
4. Open the link in the **newest** email **once** on the iPhone. It returns to `beta.cophub.app` signed in at AAL1. Links are single-use and expire after about 1 hour; a newer request invalidates older links.
5. Go to **Settings → Account and Access → Two-factor authentication (MFA)**, enter the current 6-digit authenticator code, and tap **Verify authenticator code**.
6. After **"Authenticator verified for this session (AAL2)"**, tap **Back**; the **Admin** tab appears.

Never share the authenticator secret or sign-in emails. For lost authenticator access, an operator with Supabase dashboard access must remove the TOTP factor; establish a recovery procedure before adding more administrators.

## Email delivery: built-in provider limitations

- The project uses Supabase's built-in email service (`smtp_host=null`): sender `noreply@mail.app.supabase.io`, best-effort delivery, no SLA, **2 emails/hour per project** (same on all plans), and Supabase documents recipient restriction to project team addresses. Only `dbolling1995@gmail.com` is an organization member; `admin@cophub.app` is an app-level admin, not a Supabase team member. Delivery to `admin@cophub.app` succeeded at 19:12:41 UTC, but this setup is not reliable for production or officer onboarding.
- On Free projects created after June 3, 2026, Supabase blocks custom email templates while the built-in email service is in use (`entitlement_required`); templates require custom SMTP, the Send Email hook, or a paid plan.
- **Recommended zero-cost follow-up before inviting beta users:** configure custom SMTP (free-tier provider account + domain verification) or a Send Email Auth Hook to a Cloudflare Worker using Email Routing `send_email`. Both are documented as Free-plan compatible but require owner-provided credentials/approval; none were added in this cycle. No new cost was introduced.

## Live security verification results

- **Anonymous / publishable key, no session:**
  - `GET /rest/v1/app_admins` → `[]`; `profiles` → `[]`; `memberships` → `[]`
  - `POST /rest/v1/rpc/admin_stats` → 401 `administrator access required`
  - `POST /rest/v1/rpc/admin_create_invitation` → 401 `administrator access required`
  - `POST /functions/v1/entitlement-token` (no session) → 401 `invalid session`
- **Signed-in admin at AAL1:** `is_admin` → `false`; `admin_stats` → 403; Admin tab hidden; Account offers authenticator setup. Live check confirmed the signed-in admin sees no Admin tab at AAL1.
- **Signed-in admin at AAL2:** `is_admin` → `true`; `admin_stats` → 200 (registered users 1, KS operational); Admin tab + CopHub Admin dashboard load; Account shows "Authenticator verified for this session (AAL2)".
- **End-to-end UI enrollment:** live Playwright test on `beta.cophub.app` build `1ac9780f129c` with a temporary factor: 8/8 checks passed; temporary factor deleted (HTTP 200); factor count 0 afterwards.
- **Signed entitlement token:** Edge Function returns a valid token for the admin; Account caches/displays Complimentary Pro with no expiration; CORS restricted to `https://beta.cophub.app`.
- **Frontend tampering:** Admin tab visibility depends only on server `is_admin()`; local-storage flags cannot grant admin; admin RPCs/RLS reject AAL1/non-admin server-side.

## Notes and remaining items

- Supabase Free projects pause after one week of inactivity; optional accounts would be unavailable during a pause while anonymous legal lookup remains unaffected.
- Additional administrators: create/confirm auth user, insert `app_admins` row, optionally grant complimentary membership, and have each enroll their own TOTP factor. Never hardcode admin emails/IDs in frontend code.
- GitHub Actions automation still awaits the user-created `CLOUDFLARE_API_TOKEN` secret; this deployment used the local Wrangler OAuth session.
- Existing KSA Lookup production, old GitHub Pages beta and My 10-21 were not modified; no payments/Stripe or public launch were activated; no additional costs were introduced.
