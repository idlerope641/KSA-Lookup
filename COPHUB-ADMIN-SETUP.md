# CopHub™ Administrator Account Setup

**Administrator email:** admin@cophub.app  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`) — Free plan, us-east-2  
**Auth user id:** `899e667a-4c06-413c-84ef-cb877bacde15` (email confirmed)  
**Live beta build:** `4a8ea98a6669` at https://beta.cophub.app  
**Source commit:** current `statewide-expansion` HEAD after this cycle (see git log; previous perf commit `41effa0`)

## What was configured server-side

1. **Authentication account:** `admin@cophub.app` created via Supabase Auth Admin API with `email_confirm: true` (no password/hardcoded credential; sign-in is by emailed one-time link, plus MFA).
2. **Administrator authorization:** `public.app_admins` row `(user_id=899e667a-..., email=admin@cophub.app)` inserted via operator-run SQL. Administrator status is not derived from local storage, frontend flags, email domain or first-user registration.
3. **Permanent complimentary Pro:** `public.memberships` row `tier='complimentary'`, `source='admin-indefinite'`, `expires_at=NULL`, `revoked_at=NULL`. No payment method, subscription or expiration. `public.profiles` row exists with `primary_state='ks'`.
4. **Server-enforced MFA gate:** migration `supabase/migrations/202612310002_admin_mfa_required.sql` changes `public.is_admin()` to require both an `app_admins` row **and** a Supabase JWT with `aal='aal2'` (MFA-verified session). Every admin RPC/RLS policy uses `is_admin()`; AAL1 sessions cannot call admin functions even if the account is in `app_admins`.
5. **Auth settings:** `mfa_allow_low_aal=false`; TOTP enrollment/verification enabled (`mfa_totp_enroll_enabled=true`, `mfa_totp_verify_enabled=true`); phone/SMS MFA disabled; anonymous sign-ins disabled; Site URL `https://beta.cophub.app`, redirect allow-list `https://beta.cophub.app,https://beta.cophub.app/**`; OTP length 6, expiry 3600 s.
6. **Audit:** `admin.bootstrap` entry written to `public.audit_log` with method `operator-setup`.
7. **Frontend:** Settings → Account & Access now includes a **Two-factor authentication (MFA)** section (`app/account-settings.tsx`, `lib/cloud.ts`): enroll TOTP authenticator (QR or setup secret), verify 6-digit code, and verify an existing authenticator when a new sign-in session is AAL1. Admin tab is rendered only when `checkIsAdmin` (server RPC) returns true; the server gate enforces AAL2 regardless of the UI.

## First-time sign-in and MFA enrollment on iPhone

A sign-in link was requested for `admin@cophub.app` (Supabase accepted the request with HTTP 200). Check that inbox now; links are short-lived/single-use. If it expired, request another from the app (Supabase default email rate limit is **2 emails per hour**; wait if rate-limited).

1. On iPhone Safari, open **https://beta.cophub.app**.
2. Tap the **Settings** gear → **Account & Access**.
3. Enter **admin@cophub.app** and tap **Send sign-in link**.
4. Open the sign-in email on the iPhone (delivered to admin@cophub.app via Cloudflare Email Routing) and tap the sign-in link. It returns to beta.cophub.app; the app signs you in automatically. (No code entry is needed unless your email includes one.)
5. Return to **Settings → Account & Access**. You should see **admin@cophub.app**, **Complimentary Pro · Pro features**, and **Membership expires: No expiration**.
6. Under **Two-factor authentication (MFA)**, tap **Set up authenticator app**.
7. Scan the QR code with an authenticator app (e.g., any standard TOTP app) or copy the displayed setup secret into it.
8. Enter the current 6-digit code and tap **Verify & enable MFA**. The status changes to **Authenticator verified for this session (AAL2)**.
9. Tap Back to return to the main screen. The **Admin** tab now appears because the server confirms `is_admin()` = true for this AAL2 session. Open it to manage invitations, memberships and health.
10. **Future sign-ins:** opening an email sign-in link creates an AAL1 session. Go to **Settings → Account & Access → Two-factor authentication** and enter the authenticator code (**Verify authenticator code**) to elevate to AAL2; the Admin tab appears only after that verification. Ordinary legal lookup/citations/calendar remain available at AAL1 and anonymously.

**Never share your authenticator secret or sign-in email.** No password is stored in CopHub. For lost authenticator access, an operator with Supabase dashboard access can remove the factor; a recovery procedure should be established before adding more administrators.

## Live security verification results (project CopHub)

- **Anonymous / publishable key, no session:**
  - `GET /rest/v1/app_admins` → `[]`
  - `GET /rest/v1/profiles` → `[]`
  - `GET /rest/v1/memberships` → `[]`
  - `POST /rest/v1/rpc/admin_stats` → 401 `administrator access required`
  - `POST /rest/v1/rpc/admin_create_invitation` → 401 `administrator access required`
  - `POST /functions/v1/entitlement-token` (no session) → 401 `invalid session`
- **Signed-in admin at AAL1 (no MFA verified):**
  - `is_admin` → `false`
  - `admin_stats` → 403 `administrator access required`
  - Admin tab not rendered (live Playwright check); Account shows **Set up authenticator app**.
- **Same admin after TOTP verification (AAL2):**
  - `is_admin` → `true`
  - `admin_stats` → 200 (`registeredUsers: 1`, operational states `["ks"]`)
  - Live Admin tab appears; dashboard title **CopHub Admin**, registered users 1, KS operational; Account shows **Authenticator verified for this session (AAL2)**.
  - A temporary TOTP factor used for this gate test was deleted (`DELETE /auth/v1/factors/{id}` → 200). The owner must enroll their own authenticator as above; no TOTP secret was retained.
- **Signed entitlement token:** Edge Function returned a valid signed token for the admin; Account cached it and showed Complimentary Pro with no expiration; local Playwright verified token caching on the official beta origin. CORS on the Edge Function is restricted to `https://beta.cophub.app`, so preview `*.pages.dev` origins do not receive tokens (intended).
- **Frontend tampering:** Admin tab visibility is driven only by the server `is_admin` RPC result; local-storage flags do not grant admin (also covered by mock-cloud test). Even if someone manipulates the UI, admin RPCs/RLS reject non-admin/AAL1 requests server-side.

## Email delivery status and limitation

- Supabase default email provider accepted the sign-in email request for `admin@cophub.app` (**HTTP 200**). Actual inbox receipt/forwarding to your destination mailbox cannot be verified from the server side; **confirm you received the sign-in link on your iPhone/email**.
- **Supabase Free with default email provider does not allow custom email templates or custom sender branding** (API returns 400 requiring paid plan or custom SMTP). Emails use Supabase's default template/sender. The default email rate limit is **2 emails per hour** and delivery is not guaranteed for production volumes.
- Custom SMTP would require a separate email provider/credentials and your approval before incurring any cost; no such service was added. Templates remain prepared in `supabase/templates/` for future SMTP configuration.
- If the email does not arrive, check Cloudflare Email Routing forwarding for `admin@cophub.app`, Supabase Auth logs, spam/quarantine, and rate limits; request a new link after the rate-limit window. Do not introduce a paid email service without approval.

## Remaining configuration/security notes

- The account is intentionally left **without an enrolled MFA factor** after the temporary gate test was cleaned up; MFA enrollment is required on first sign-in as above.
- Supabase Free projects pause after one week of inactivity; optional accounts would be unavailable during a pause while anonymous legal lookup remains unaffected.
- For additional administrators, repeat: create/confirm auth user, insert `app_admins` row, set complimentary membership if desired; each admin must enroll their own TOTP factor. Never hardcode admin emails/IDs in frontend code.
- GitHub Actions automation still awaits the user-created `CLOUDFLARE_API_TOKEN` secret; this deployment used the local Wrangler OAuth session.
- Existing KSA Lookup production and My 10-21 were not modified; no payments/Stripe or public launch were activated.
