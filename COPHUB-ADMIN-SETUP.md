# CopHub™ Administrator Account Setup

**Administrator email:** admin@cophub.app  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`) — Free plan, us-east-2  
**Auth user id:** `899e667a-4c06-413c-84ef-cb877bacde15` (email confirmed)  
**Live beta build:** `3958b9dff3db` (built `2026-12-31T20:18:57.175Z`; one-time linking code for Home Screen app) at https://beta.cophub.app and https://cophub-beta.pages.dev (simple admin flow introduced in `1e1d216dd85c`; local-only sign-out fix in `987ecaefcc1b`)  
**Source:** current `statewide-expansion` HEAD after this cycle (see git log; prior commits `4738b2e`, `63a33ce`)  
**Email investigation log evidence:** `COPHUB-AUTH-EMAIL-INVESTIGATION.md`

## How administrator access works now (simple flow)

1. **Sign in with an email link only** — no password, no authenticator app, no MFA steps.
2. The server identifies the account by `public.app_admins` (`auth.uid()` must match) through `public.is_admin()` (migration `supabase/migrations/202612310003_admin_mfa_optional.sql`). AAL1 email-link sessions are authorized for admin; **MFA is optional**, available inside a collapsed **Optional: two-factor authentication (MFA)** section in Account settings.
3. The **Admin** tab appears automatically after sign-in when `is_admin()` returns true. Anonymous users remain blocked (`is_admin` false, admin RPCs 401).

## Exact sign-in steps

1. Open **https://beta.cophub.app** → **Settings** gear → **Account and Access**.
2. **If you are already signed in** (your iPhone session from 19:13 UTC may still be active): you do not need another email — tap **Back** and open the **Admin** tab. If the new build has not loaded, pull-to-refresh once.
3. **If signed out:** enter **admin@cophub.app** → tap **Send sign-in link** once. The button counts down; do not tap repeatedly. Limits: 1 request per minute for the address and 2 sign-in emails per hour for the whole app.
4. Check **Inbox and Spam** for **"Your sign-in link"** from **noreply@mail.app.supabase.io** (Cloudflare Email Routing forwards `admin@cophub.app` to your mailbox).
5. Open the link in the **newest** email **once** on the iPhone. It returns to `beta.cophub.app` signed in automatically. Links are single-use and expire after about 1 hour; newer links invalidate older ones.
6. Tap **Back**; the **Admin** tab is visible. Open it to manage invitations, memberships, users, states and health. Settings → Account and Access shows **admin@cophub.app**, **Complimentary Pro · Pro features**, **Membership expires: No expiration**.

No authenticator setup is required. If you ever want extra security, expand **Optional: two-factor authentication (MFA)** in Account and Access and follow **Set up authenticator app**.

## Current server-side configuration

- **Auth user:** `admin@cophub.app` created and email-confirmed (Auth Admin API). No password stored in CopHub.
- **Admin authorization:** `public.app_admins` row `(user_id=899e667a-…, email=admin@cophub.app)`, operator-managed; never derived from local storage, email domain, frontend flags or first-user registration.
- **Permanent complimentary Pro:** `public.memberships` `tier='complimentary'`, `source='admin-indefinite'`, `starts_at=2026-12-31T19:02:37Z`, `expires_at=NULL`, `revoked_at=NULL`. No payment method, subscription or expiration.
- **Profile:** `public.profiles` row with `primary_state='ks'`.
- **Admin gate:** migration `202612310003_admin_mfa_optional.sql` replaces the earlier AAL2-required `is_admin()` with: authenticated `auth.uid()` present in `app_admins`. Earlier migration `202612310002_admin_mfa_required.sql` remains in history but is superseded. All admin RPCs/RLS call `is_admin()`.
- **MFA:** TOTP enrollment/verification code remains available as an optional feature; no MFA factor is enrolled on the admin account (factor count 0).
- **Auth URLs/OTP:** Site URL `https://beta.cophub.app`; redirect allow-list `https://beta.cophub.app,https://beta.cophub.app/**`; OTP length 6; OTP/link expiry 3600 s; anonymous sign-ins disabled; email signups enabled.
- **Email:** Supabase built-in provider (`smtp_host=null`, sender `noreply@mail.app.supabase.io`, subject "Your sign-in link", `rate_limit_email_sent=2` per hour). See limitations below.
- **Audit:** `admin.bootstrap` entry in `public.audit_log`.
- **Frontend:** Account & Access shows sender/subject/limit guidance, persistent resend cooldown, friendly expired/reused-link message, and a collapsed optional MFA section. Admin tab mounts only after the server `is_admin()` RPC returns true.

## Live verification (build `987ecaefcc1b`, simple flow from `1e1d216dd85c`)

- **Sign-out bug fixed (build `987ecaefcc1b`):** "Sign out on this device" called GoTrue `POST /auth/v1/logout` without a scope; GoTrue defaults to **global** scope, revoking every session for the account (an automated test sign-out at 19:33:04 UTC wiped the owner's 19:13 session, so the Account card appeared empty/signed-out at 1:48 PM). `signOutCloud()` now calls `/auth/v1/logout?scope=local`, revoking only the current device. Verified 7/7: signed-out session returns 403, other session stays 200 and can refresh; live UI simple flow 13/13 with local sign-out.
- **Simple admin flow end-to-end (live, 13/13 PASS):** real Supabase magic-link verification redirect → `beta.cophub.app` stored session for `admin@cophub.app` at **AAL1** → **Admin tab appears without MFA setup** → **CopHub Admin** dashboard loads (`admin@cophub.app · server-verified access`, Registered users 1) → server RPCs `is_admin=true`, `admin_stats=200` → Account shows Complimentary Pro / No expiration → MFA collapsed optional, not required → test session signed out.
- **Anonymous:** `is_admin` false, `admin_stats` 401 `administrator access required`; `app_admins`/`profiles`/`memberships` return `[]`; `entitlement-token` without a session 401.
- **AAL1 admin direct API check:** `is_admin` 200 `true`; `admin_stats` 200 (`registeredUsers: 1`, operationalStates `["ks"]`).
- **Regressions:** local OTP UX 8/8; live OTP UX (mocked POST, zero emails) 6/6; live search performance 18 checks 0 FAIL (Chromium + WebKit); calendar-cloud 64/64; department-import-fix 26/26; `security:audit` OK (277 files); TypeScript clean.
- **No real sign-in emails were consumed by these tests:** magic links were generated server-side via Admin API (`generate_link`) and the test session was signed out. Total `mail.send` events in the last 2 hours at 19:33 UTC remained the two from 19:07:29 and 19:12:41.

## Email delivery limitations (unchanged, no added cost)

- Built-in Supabase email is best-effort, no SLA, **2 emails/hour per project** (same on all plans), 1 request/minute per address; Supabase documents recipient restriction to project team addresses (only `dbolling1995@gmail.com` is an organization member; `admin@cophub.app` is an app-level admin, not a Supabase team member—delivery succeeded at 19:12:41 UTC but is not guaranteed long-term).
- The app now explains the rate limit/wait and cooldown: if sending says wait, wait for the countdown. The two recent sends (19:07 my automated check, 19:12 your link) may occupy the hourly cap until roughly 20:07–20:13 UTC; your existing signed-in session avoids needing a new email.
- Free projects created after June 3, 2026 cannot customize email templates while using the built-in provider (`entitlement_required`), unless custom SMTP or Send Email hook is configured.
- **Recommended before inviting beta users:** custom SMTP (free-tier provider + domain verification) or Send Email Auth Hook to a free Cloudflare Worker. Both are documented as Free-plan compatible, require owner credentials/approval, and were not added here. No new costs were introduced.

## Other notes

- Supabase Free projects pause after one week of inactivity; optional accounts would be unavailable during a pause while anonymous legal lookup remains unaffected.
- Additional administrators: create/confirm auth user, insert `app_admins` row, optionally grant complimentary membership. Never hardcode admin emails/IDs in frontend code.
- GitHub Actions automation still awaits a user-created `CLOUDFLARE_API_TOKEN` secret; this deployment used the local Wrangler OAuth session.
- Existing KSA Lookup production, old GitHub Pages beta and My 10-21 were not modified; no payments/Stripe or public launch were activated; no additional costs were introduced.
