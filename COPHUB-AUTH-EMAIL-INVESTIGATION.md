# CopHub™ Sign-In Email Investigation & Simple Admin Sign-In

**Investigated:** 2026-12-31 19:15–19:34 UTC  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`, Free plan, us-east-2)  
**Administrator:** `admin@cophub.app` (Auth user `899e667a-4c06-413c-84ef-cb877bacde15`)  
**Current live build:** `3958b9dff3db` (built `2026-12-31T20:18:57.175Z`; one-time linking code for Home Screen app) at https://beta.cophub.app and https://cophub-beta.pages.dev (simple admin flow in `1e1d216dd85c`; local sign-out fix in `987ecaefcc1b`)  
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

## 2. Current behavior (deployed build `3958b9dff3db`)

- **Admin tab appears immediately after email-link sign-in (no authenticator/MFA required).** Server migration `supabase/migrations/202612310003_admin_mfa_optional.sql` makes `public.is_admin()` true for an authenticated `auth.uid()` present in `public.app_admins` (supersedes `202612310002_admin_mfa_required.sql`). Anonymous requests remain blocked.
- **MFA is optional and collapsed:** Settings → Account and Access contains a closed `<details>` section labeled **"Optional: two-factor authentication (MFA)"**; it does not block or clutter the simple flow. TOTP setup remains available inside if ever wanted.
- **Sign-in email guidance and cooldown** (added in `1ac9780f129c`, still live): form notes sender `noreply@mail.app.supabase.io`, subject **"Your sign-in link"**, Inbox/Spam, 2 emails/hour app-wide and 1 request/minute per address; 429 errors show an actionable wait; persistent cooldown disables send/resend with a countdown; success message explains single-use/link expiry; reused/expired links show a friendly message.
- **No additional costs or services:** no paid email service, no paid Supabase plan, no extra permissions/tracking. No new third-party accounts created.

## 3. Verification on current build `987ecaefcc1b`

- **Local sign-out isolation (7/7 PASS):** `POST /auth/v1/logout?scope=local` → 204; session A revoked (403); independent session B stays 200 and can refresh. Live build `987ecaefcc1b` deploys this fix.
- **Live simple admin flow (13/13 PASS):** real Supabase magic-link verification URL opened in Playwright → redirects to `beta.cophub.app` → stores session for `admin@cophub.app` at **AAL1** → **Admin tab visible** → **CopHub Admin** dashboard loads (`admin@cophub.app · server-verified access`, Registered users 1) → server RPCs `is_admin=true` and `admin_stats=200` → Account shows **Complimentary Pro**, **No expiration** → MFA section collapsed and optional → test session signed out.
- **Anonymous security preserved:** `is_admin` false, `admin_stats` 401 `administrator access required`; `app_admins`/`profiles`/`memberships` return `[]`; `entitlement-token` without session 401.
- **Home Screen app "Load failed" fix (functions v2):** a Home Screen app installed from `https://cophub-beta.pages.dev` was blocked by CORS on both Edge Functions (they allowed only `https://beta.cophub.app`); auth logs showed the OPTIONS preflight returning 200 with no following POST. `device-link` and `entitlement-token` now reflect the request origin for `https://beta.cophub.app`, `https://cophub-beta.pages.dev`, and `https://<preview>.cophub-beta.pages.dev` with `Vary: Origin`, still restricting other origins. Both functions redeployed (version 2; `device-link` `verify_jwt:false`, `entitlement-token` `verify_jwt:true`). Live test from a fresh `cophub-beta.pages.dev` context: linking code redeemed, session stored, Admin tab visible, Complimentary Pro shown; owner's Safari session untouched.
- **No email quota used by these tests:** magic links generated via Admin API (`generate_link`); `mail.send` count in the 2-hour window ending 19:33 UTC remained **2** (19:07:29 and 19:12:41).
- **Regressions on final build:** local OTP UX 8/8; live OTP UX 6/6 (OTP POST mocked, zero emails); live search performance 18 checks 0 FAIL (Chromium + WebKit); calendar-cloud 64/64; department-import-fix 26/26; `security:audit` OK (277 files); TypeScript clean.

## 4. Current administrator state

- Auth user `admin@cophub.app` confirmed; `app_admins` row present; `memberships` = `tier: complimentary`, `source: admin-indefinite`, `expires_at: null`, `revoked_at: null`; **0 MFA factors**.
- Last real email-link login: **19:13:02 UTC** from iPhone Safari. The local session (`ksa.auth.session`) on that iPhone should still be active; the 19:20:49 UTC and later test sessions were Admin API/Node tests, not the user's phone.

## 5. Exact sign-in instructions (short)

1. Open **https://beta.cophub.app** on your iPhone → **Settings** gear → **Account and Access**.
2. **If already signed in:** pull-to-refresh once to load the new build, tap **Back**, and open the **Admin** tab. No new email is needed.
3. **If signed out:** enter **admin@cophub.app** → tap **Send sign-in link** **once** → check Inbox/Spam for **"Your sign-in link"** from **noreply@mail.app.supabase.io** → open the link **once** on the iPhone → you return to `beta.cophub.app` signed in.
4. Tap **Back**; the **Admin** tab is there. Open it.

**Only if sending says wait / no email arrives:** the free built-in service allows 2 emails per hour for the whole app (the two sends at 19:07 and 19:12 UTC may hold the quota until roughly 20:07–20:13 UTC). The app shows the wait countdown. Wait for it, then request **one** link and use only the newest email once. Do not tap Send repeatedly. If you are still signed in, skip email entirely.

**Optional MFA:** not required. If you ever want it, expand **Optional: two-factor authentication (MFA)** in Account and Access and set up an authenticator app; otherwise ignore it.

## 6. Recommended zero-cost email reliability follow-up (not applied; needs owner approval)

Before inviting beta officers, replace the built-in provider with either **custom SMTP** (free-tier provider account + domain verification) or a **Supabase Send Email Auth Hook** to a small free Cloudflare Worker using Email Routing `send_email`. Both are documented as Free-plan compatible, add **$0** in software cost, and require owner credentials/setup; no third-party account or credential was added in this cycle.
