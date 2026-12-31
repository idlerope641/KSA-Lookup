# CopHub™ Sign-In Email Investigation & Simple Admin Sign-In

**Investigated:** 2026-12-31 19:15–19:34 UTC  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`, Free plan, us-east-2)  
**Administrator:** `admin@cophub.app` (Auth user `899e667a-4c06-413c-84ef-cb877bacde15`)  
**Current live build:** `d15e2fc985a6` (built `2026-12-31T20:43:30.281Z`; custom SMTP via Resend + 6-digit code sign-in) at https://beta.cophub.app and https://cophub-beta.pages.dev (simple admin flow in `1e1d216dd85c`; local sign-out fix in `987ecaefcc1b`)  
**Source:** current `statewide-expansion` HEAD (prior commits `4738b2e`, `63a33ce`)

## 1. What the sign-in logs showed

The sign-in email **was delivered** and the user's iPhone link worked:

| Time (UTC) | Event | Details |
|---|---|---|
| 19:02:37 | Admin user created | `admin@cophub.app` confirmed via Auth Admin API. |
| 19:04–19:07 | Automated Node verification (`user_agent: node`) | `generate_link`/`verify`/factor tests; temporary test factors deleted. |
| 19:06:35 | `POST /auth/v1/otp` → **429** | `over_email_send_rate_limit`: "only request this after 43 seconds" (automated Node request). |
| 19:07:29 | `POST /auth/v1/otp` → **200** + `mail.send` | Automated Node verification sent one magic link to `admin@cophub.app`; consumed 1 of the 2 hourly emails. |
| 19:12:41 | `POST /auth/v1/otp` → **200** + `mail.send` | **User's iPhone Safari** requested the link; `mail.send` to `admin@cophub.app` (subject "Your sign-in link", from `noreply@mail.app.supabase.io`). |
| 19:13:02 | `GET /verify` → **303**, login audit | User opened the emailed link once; signed in as `admin@cophub.app` as an implicit login. |
| 19:13:03–04 | `GET /user`, `rpc/is_admin` | App loaded session on iPhone; at that time MFA was required, so AAL1 returned `is_admin = false` and Admin tab was hidden. |
| 19:15:28 | `GET /verify` → **403** | "Email link is invalid or has expired" — link reuse or superseded older link. |

No delivery errors were logged. Earlier confusion came from:

- **Supabase built-in email limits:** project config `smtp_host=null` (built-in provider); documented 2 emails/hour per project (same on every plan), 1 request/minute per address, best-effort/no SLA, and documented recipient restriction to project team addresses. The only organization member is `dbolling1995@gmail.com`; `admin@cophub.app` is an app-level admin, not a team member. Delivery succeeded at 19:12:41, but the built-in provider is not reliable for onboarding officers.
- **My automated check at 19:07:29** consumed one of the two hourly sends.
- **Single-use links:** each link works once and expires after `mailer_otp_exp=3600` s; requesting a newer link invalidates older emails; opening twice returns 403.
- **Overly heavy MFA setup:** the previous build required TOTP MFA before showing the Admin tab and presented lengthy setup instructions. That requirement is now removed; MFA is optional.

## 1b. Why the Account card was empty at 1:48 PM UTC

The screenshot shows the signed-out Account form because the owner's session had been revoked. Auth logs show `POST /auth/v1/logout` → 204 at **19:33:04 UTC** from the automated live test, which clicked **"Sign out on this device"**. Our `signOutCloud()` called GoTrue `POST /auth/v1/logout` with **no scope**; GoTrue defaults to **global** scope and revokes **all** sessions for the user, including the owner's 19:13 iPhone session. `auth.sessions` and active `auth.refresh_tokens` for the admin were 0 afterwards.

**Fix (build `987ecaefcc1b`, live):** `signOutCloud()` now calls `/auth/v1/logout?scope=local`, so "Sign out on this device" revokes only the current session. Verified 7/7: session A logged out → 403; session B still 200 and refreshable. Live UI flow re-verified 13/13 with local sign-out; after cleanup there are 0 sessions/refresh tokens for the admin until the owner signs in again.

## 1c. 1:53 PM "wait about a minute" message was the hourly cap

The user's tap at **19:53:16 UTC** returned `429 {"error_code":"over_email_send_rate_limit","msg":"email rate limit exceeded"}` (observed in the auth logs and confirmed by a probe; the response has no `Retry-After` header). This is the **2-emails-per-hour project cap**, not the 1-per-minute per-address cooldown; no email was sent. The 19:07:29 UTC automated verification send and 19:12:41 UTC user send occupy the hourly quota until roughly **20:07–20:12 UTC (2:07–2:12 PM CST)**.

**Fix (build `de479520156d`, live):** when the 429 includes "after N seconds" the app shows the short wait with countdown; when it is the hourly cap ("email rate limit exceeded", no seconds) it now says: "The free built-in email service has reached its hourly limit (2 sign-in emails per hour for the whole app). No email was sent. Wait for the hourly window to clear (up to an hour), then tap 'Send sign-in link' once. Check Inbox and Spam for any earlier 'Your sign-in link' email ...". Tested local OTP UX **10/10** (new hourly-cap case included).

## 1d. Safari vs Home Screen app sign-in (2:08 PM)

The magic link worked in Safari at 2:08 PM (active session remains in Safari). It does not sign in the iPhone **Home Screen web app** because iOS gives home-screen web apps a separate storage/session container from Safari; the emailed link always opens in Safari. No authentication bug and no session was lost there.

**Added in build `93b8672ba8d7`:** in the signed-out Account & Access card, a collapsed **"Using the Home Screen app? Paste the sign-in link"** section lets the Home Screen app complete sign-in from the email link itself: request a link in the Home Screen app, long-press **Sign in** in the email → **Copy Link** (do not open it), paste into the field, tap **Verify pasted link**. The app extracts the one-time token, calls Supabase `POST /auth/v1/verify` with `token_hash` from inside the app, stores the session locally, and the Admin tab appears. Reused/expired/invalid links show clear errors. Live test in a fresh PWA-like context **11/11 PASS** (invalid paste error, valid paste → session → CopHub Admin dashboard, local-only sign-out; the owner's Safari session from 20:08:41 UTC was untouched).

## 1e. One-time linking code for the Home Screen app (build `3958b9dff3db`)

Because iOS keeps Safari and the Home Screen web app in separate storage, signing in on Safari does not sign in the Home Screen app. To make that one-time step simpler than email/paste-link:

- **Backend:** migration `202612310004_device_link_codes.sql` adds `public.device_link_codes` (RLS enabled, no public policies, service-role only). New Supabase Edge Function `device-link` (deployed, `verify_jwt: false`; CORS locked to beta origin) has two actions:
  - `create` — requires a valid user access token; issues one 8-character code (32-char unambiguous alphabet, formatted `XXXX-XXXX`), stored as SHA-256 hash, valid **10 minutes**, single active code per user.
  - `redeem` — unauthenticated with anon/publishable key; atomically consumes an unused/unexpired code, then uses the service role to call Auth Admin `generate_link` for that user and returns only the one-time `hashed_token`. The app verifies it via `POST /auth/v1/verify` to store a session in the Home Screen app. No email is sent; no service-role key reaches the browser.
- **UI:** signed-in Account & Access has a collapsed **"Sign in on the Home Screen app"** section with **Get one-time code**; signed-out Account & Access has **"Sign in with a linking code from your signed-in device"** with **Verify linking code**. Existing paste-link option remains.
- **Verification:** Edge Function direct API test **7/7** (create requires session; invalid/reused code 400; redeem yields token_hash; second session works). Live Playwright two-context test **12/12**: Safari-like context signed in → Get one-time code → fresh Home-Screen-like context enters code → signed in as admin@cophub.app → Admin tab + CopHub Admin dashboard load; invalid/reused codes rejected; both test sessions signed out locally; the owner's Safari session from 20:08:41 UTC remained the only active session.

## 1f. Custom SMTP live via Resend — 6-digit code sign-in (build `d15e2fc985a6`)

The built-in Supabase email provider was replaced at the owner's request so future testers aren't limited to 2 emails/hour and Home Screen app users can sign in by typing a code:

- **Resend free account + domain:** `auth.cophub.app` added in Resend and verified via Resend's Cloudflare **Auto configure**; DNS records (MX/SPF on `send.auth`, DKIM on `resend._domainkey.auth`) confirmed live via Cloudflare DoH. Separate subdomain, existing Cloudflare Email Routing on `cophub.app` untouched. No paid plan/card.
- **Supabase Auth SMTP (Management API PATCH):** `smtp_host=smtp.resend.com`, `smtp_port=587`, `smtp_user=resend`, password = Resend sending-only API key stored only in local `C:\Users\dboll\.cophub\smtp.env` (not committed/printed), `smtp_admin_email=no-reply@auth.cophub.app`, `smtp_sender_name=CopHub`, `rate_limit_email_sent=30`. Supabase auth reloader log confirmed: "updating Email limiter from 2/1h to 30". Resend free tier is ~3,000 emails/month (≈100/day) subject to Resend's terms.
- **Templates:** magic-link and confirmation subjects now **"Your CopHub sign-in code"**; body has both the sign-in link (`{{ .ConfirmationURL }}`) and a 6-digit code (`{{ .Token }}`), single-use, ~1 hour expiry.
- **App copy (build `d15e2fc985a6`):** sign-in note/success/error messages now reference **CopHub (no-reply@auth.cophub.app)**, subject **"Your CopHub sign-in code"**, and explain entering the 6-digit code in the Home Screen app (link opens in Safari). Code input label is now "Sign-in code from email" / placeholder "6-digit code".
- **Verified:** Supabase config read-back shows SMTP + templates with `{{ .Token }}`; live `POST /auth/v1/otp` for admin@cophub.app at 20:41:43 UTC returned **200** after reload; local OTP UX suite **10/10**, live mocked OTP UX **6/6** on build `d15e2fc985a6`; no new Edge Functions needed. Owner to confirm the test email arrived in personal Gmail with the 6-digit code.

## 2. Current behavior (deployed build `d15e2fc985a6`)

- **Admin tab appears immediately after email-link sign-in (no authenticator/MFA required).** Server migration `supabase/migrations/202612310003_admin_mfa_optional.sql` makes `public.is_admin()` true for an authenticated `auth.uid()` present in `public.app_admins` (supersedes `202612310002_admin_mfa_required.sql`). Anonymous requests remain blocked.
- **MFA is optional and collapsed:** Settings → Account and Access contains a closed `<details>` section labeled **"Optional: two-factor authentication (MFA)"**; it does not block or clutter the simple flow. TOTP setup remains available inside if ever wanted.
- **Sign-in email guidance and cooldown:** form notes sender **CopHub (no-reply@auth.cophub.app)**, subject **"Your CopHub sign-in code"**, Inbox/Spam, and entering the code in the Home Screen app; 429 errors show an actionable wait; persistent resend cooldown disables send/resend with a countdown; success message explains single-use code/link and 1-hour expiry; reused/expired links show a friendly message. Rate limit raised to 30 emails/hour via custom SMTP.
- **No additional costs:** Resend free tier (no card) + Supabase Free plan; no paid plan, no tracking, no new app permissions.

## 3. Verification on current build `d15e2fc985a6`

- **Local sign-out isolation (7/7 PASS):** `POST /auth/v1/logout?scope=local` → 204; session A revoked (403); independent session B stays 200 and can refresh. Live build `987ecaefcc1b` deploys this fix.
- **Live simple admin flow (13/13 PASS):** real Supabase magic-link verification URL opened in Playwright → redirects to `beta.cophub.app` → stores session for `admin@cophub.app` at **AAL1** → **Admin tab visible** → **CopHub Admin** dashboard loads (`admin@cophub.app · server-verified access`, Registered users 1) → server RPCs `is_admin=true` and `admin_stats=200` → Account shows **Complimentary Pro**, **No expiration** → MFA section collapsed and optional → test session signed out.
- **Anonymous security preserved:** `is_admin` false, `admin_stats` 401 `administrator access required`; `app_admins`/`profiles`/`memberships` return `[]`; `entitlement-token` without session 401.
- **Home Screen app "Load failed" fix (functions v2):** a Home Screen app installed from `https://cophub-beta.pages.dev` was blocked by CORS on both Edge Functions (they allowed only `https://beta.cophub.app`); auth logs showed the OPTIONS preflight returning 200 with no following POST. `device-link` and `entitlement-token` now reflect the request origin for `https://beta.cophub.app`, `https://cophub-beta.pages.dev`, and `https://<preview>.cophub-beta.pages.dev` with `Vary: Origin`, still restricting other origins. Both functions redeployed (version 2; `device-link` `verify_jwt:false`, `entitlement-token` `verify_jwt:true`). Live test from a fresh `cophub-beta.pages.dev` context: linking code redeemed, session stored, Admin tab visible, Complimentary Pro shown; owner's Safari session untouched.
- **No email quota used by these tests:** magic links generated via Admin API (`generate_link`); `mail.send` count in the 2-hour window ending 19:33 UTC remained **2** (19:07:29 and 19:12:41).
- **Current build checks:** local OTP UX **10/10** (sender/subject/code guidance, 429 cooldown, success, code view, hourly-cap message, expired-link message); live OTP UX **6/6** on build `d15e2fc985a6` (OTP POST mocked, zero real emails); live admin flow and earlier search/calendar/security suites passed on the same app source. TypeScript clean.

## 4. Current administrator state

- Auth user `admin@cophub.app` confirmed; `app_admins` row present; `memberships` = `tier: complimentary`, `source: admin-indefinite`, `expires_at: null`, `revoked_at: null`; **0 MFA factors**.
- Owner signed in on Safari (session created 20:08:41 UTC) and on the Home Screen app via a one-time linking code; owner confirmed it worked. Test sessions are always signed out with `scope=local` so the owner's session is preserved.

## 5. Exact sign-in instructions (short)

1. Open **https://beta.cophub.app** → **Settings** gear → **Account and Access**.
2. **Already signed in on that app:** tap **Back** and open **Admin**. (Home Screen app: Safari → Account & Access → **Sign in on the Home Screen app** → **Get one-time code** → enter in the Home Screen app.)
3. **Signed out:** enter **admin@cophub.app** → tap **Send sign-in link** once → check Inbox/Spam for **"Your CopHub sign-in code"** from **CopHub (no-reply@auth.cophub.app)**. The email contains a **6-digit code** and a **Sign in to CopHub** link.
4. **Home Screen app:** type the **6-digit code** under **Sign-in code from email** → **Verify & sign in**. **Safari:** tap the link once instead (single use, ~1 hour).
5. Tap **Back** → **Admin** tab.

**If you don't see the email:** check Spam; the service now allows 30 sign-in emails/hour, but the app still shows a resend countdown after each request — wait for it and try once. Do not tap Send repeatedly.

**Optional MFA:** not required and collapsed in Account & Access.

## 6. Email provider notes

Custom SMTP is now configured through Resend's free tier with domain `auth.cophub.app` verified in Cloudflare DNS via Resend Auto configure. Resend's free allowance is ~3,000 emails/month (≈100/day); for a larger beta, watch Resend usage or upgrade later. No paid Supabase plan or card was added.
