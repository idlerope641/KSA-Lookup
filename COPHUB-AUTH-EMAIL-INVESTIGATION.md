# CopHub™ Authentication Email Investigation & Resolution

**Investigated:** 2026-12-31 19:15–19:29 UTC  
**Supabase project:** CopHub (`mdbwcekjixwappvlyxau`, Free plan, us-east-2)  
**Administrator:** `admin@cophub.app` (Auth user `899e667a-4c06-413c-84ef-cb877bacde15`)  
**Deployed fix build:** `1ac9780f129c` (built `2026-12-31T19:27:08.723Z`) at https://beta.cophub.app and https://cophub-beta.pages.dev  
**Source commit:** see `git log` on `statewide-expansion` after this cycle (previous commit `63a33ce`; OTP UX fix adds `lib/cloud.ts`, `app/account-settings.tsx`, docs)

## 1. Summary

The account configuration was correct and the built-in Supabase email service **did deliver** the sign-in email: authentication logs show an iPhone Safari `/auth/v1/otp` request at **19:12:41 UTC**, a `mail.send` event to `admin@cophub.app` (`magic_link`), and the user opening the link at **19:13:02 UTC** (`GET /verify` → 303 login as `admin@cophub.app`) followed by `/auth/v1/user` calls from the app. A second open at **19:15:28 UTC** returned **403 "Email link is invalid or has expired"** because sign-in links are single-use (and a newer link invalidates earlier ones).

Why it felt like no email arrived / why earlier attempts failed:

1. **Supabase's built-in Free email service is very restricted.** Project config has `smtp_host = null` (built-in provider, sender `noreply@mail.app.supabase.io`, subject **"Your sign-in link"**). Supabase documents the default provider as best-effort, **2 emails per hour per project** (same limit on every plan), no SLA, and intended only for project team addresses. The only Supabase organization member is `dbolling1995@gmail.com`; `admin@cophub.app` is not a team member, so reliable delivery is not guaranteed by Supabase's documented policy (it happened to deliver at 19:12:41).
2. **Burst/cooldown rate limits.** The provider enforces a short per-address cooldown (the log shows `429 ... only request this after 43 seconds` at 19:06:35 UTC). Project-wide `rate_limit_email_sent = 2` per hour.
3. **My earlier automated verification consumed one of the two hourly sends.** At 19:07:29 UTC an automated Node test request (`user_agent: node`, not the user's browser) sent a magic link to `admin@cophub.app` (HTTP 200, `mail.send` logged). That consumed 1 of 2 hourly emails. No browser `/otp` request appears in the logs before the user's successful 19:12:41 request.
4. **Single-use links / newer link invalidates older ones.** The user's 19:12:41 email link was used at 19:13:02 and logged in successfully. The 19:15:28 open of a link produced 403 "invalid or has expired" (either the same link opened twice or the earlier 19:07:29 link superseded by the newer request). Each link expires after `mailer_otp_exp = 3600` seconds (about 1 hour).
5. **App UX gaps (fixed in build `1ac9780f129c`).** The Account form had no resend cooldown, so repeated taps could hit the 429 limit; the raw provider error was cryptic; and the UI did not tell users the sender, subject, spam folder, single-use rule, or hourly limit. It also showed a raw "Email link is invalid or has expired" message for reused/expired links.

## 2. Evidence from Supabase Auth logs (last 24 h, unified `logs` endpoint)

| Time (UTC) | Event | Details |
|---|---|---|
| 19:02:37 | `POST /admin/users`, audit `user_signedup` | Admin auth user created/confirmed via Admin API (`admin@cophub.app`, uid `899e667a-…`). |
| 19:04:41–19:07:54 | `POST /admin/generate_link`, `/verify`, `/factors` | Automated MFA gate verification by Node scripts (`user_agent: node`); temporary TOTP factors deleted immediately afterwards. |
| 19:06:35 | `POST /auth/v1/otp` → **429** | `over_email_send_rate_limit`: "For security purposes, you can only request this after 43 seconds." Logged request was from the automated Node verification (`user_agent: node`). |
| 19:07:29 | `POST /auth/v1/otp` → **200** + `mail.send` | Automated Node verification request sent one magic link to `admin@cophub.app` (`mail_from: noreply@mail.app.supabase.io`, `mail_type: magic_link`). Consumed 1 of 2 hourly emails. |
| 19:12:41 | `POST /auth/v1/otp` → **200** + `mail.send` | **User's iPhone Safari** (same public IP, `User-Agent: iPhone ... Safari/604.1`) requested the sign-in email; `mail.send` to `admin@cophub.app`. |
| 19:13:02 | `GET /verify` → **303**, audit `login` | User opened the emailed link once; signed in as `admin@cophub.app` (`login_method: implicit`). |
| 19:13:03–19:13:04 | `GET /user`, `rpc/is_admin` | App loaded the session on iPhone; AAL1 (no MFA yet) → `is_admin = false`, Admin tab hidden by design. |
| 19:15:28 | `GET /verify` → **403** | "Email link is invalid or has expired" — link reuse/superseded older link. |

No email delivery error events appear in the window; the only 429 was the Node verification request at 19:06:35. Subsequent automated test sessions at 19:20:49 UTC were Admin API `generate_link` sessions (UA `node`) used to verify the live MFA enrollment UI end-to-end; their temporary TOTP factor was deleted and no email was sent.

### Current Supabase Auth configuration (observed)

- `site_url = https://beta.cophub.app`; `uri_allow_list = https://beta.cophub.app,https://beta.cophub.app/**`
- `smtp_host = null` (built-in provider); `rate_limit_email_sent = 2`; `mailer_otp_exp = 3600`; `mailer_otp_length = 6`; `mailer_autoconfirm = false`; `external_email_enabled = true`; `disable_signup = false`
- Custom magic-link subject/template currently: **"Your sign-in link"** / "Follow the link below to sign in. This link expires shortly and can only be used once."
- `mfa_allow_low_aal = false`; TOTP enroll/verify enabled; phone MFA disabled.
- Organization members: `dbolling1995@gmail.com` (Owner) only. `admin@cophub.app` is an app-level administrator (`public.app_admins`), not a Supabase organization member.
- Admin state: `email_confirmed_at` set; `app_admins` row present; `memberships` = `tier: complimentary`, `source: admin-indefinite`, `expires_at: null`, `revoked_at: null`; **no MFA factors enrolled yet** (0). Last email-link login: 19:13:02 UTC. Last test-session login: 19:20:49 UTC (UA node).

## 3. Resolution implemented (zero additional cost)

### Product/UI fixes — `lib/cloud.ts`, `app/account-settings.tsx` (build `1ac9780f129c`)

- **429 handling:** parses `error_code: over_email_send_rate_limit` and the remaining seconds, and shows an actionable message: wait time, one-request-per-minute and 2-emails-per-hour limits, sender `noreply@mail.app.supabase.io`, subject "Your sign-in link", and Inbox/Spam guidance. Also maps "Email address not authorized" if the built-in provider rejects a non-team recipient.
- **Persistent resend cooldown:** after a successful send the app enforces a 60-second resend cooldown and persists it in localStorage (`ksa.auth.otpCooldownUntil`); after a 429 it uses the server's requested retry-after seconds. The send/resend buttons are disabled with a visible countdown (`Resend available in Ns` / `Resend in Ns`). Added a **Resend email** button in the code-entry view.
- **Clear guidance:** the sign-in form now names the sender and subject, mentions Spam, the 2/hour app-wide limit and 1/minute per address; the success message explains links are single-use, expire after about 1 hour, and must be opened once; the code-entry view repeats sender/subject/limits.
- **Reused/expired link message:** `consumeAuthRedirectFromUrl` maps `otp_expired` / "invalid or has expired" to: "This sign-in link was already used or has expired. Each link works once and expires after about 1 hour. If you are not signed in, request a new link from Settings > Account & Access."
- **No additional services, costs, paid plans, tracking or permissions.** No Supabase schema/auth-policy changes in this cycle.

### Live verification of build `1ac9780f129c`

- `otp-ux-test.cjs` (local, mocked `/auth/v1/otp` only — zero real emails): **8/8 PASS** (sender/limit note, 429 guidance, countdown, persisted cooldown, success message, disabled resend, no unhandled errors, friendly expired-link notice).
- Live mocked-POST check on `https://beta.cophub.app` (OTP POST intercepted so no quota used): **6/6 PASS** (build `1ac9780f129c`, actionable 429 message, countdown, note, no page errors).
- Live end-to-end MFA enrollment UI test on `beta.cophub.app` with a temporary Admin-API AAL1 session and temporary TOTP factor: **8/8 PASS** — login AAL1 → Set up authenticator app → QR + secret → 6-digit code → "Authenticator verified for this session (AAL2)" → Back → Admin tab appears dynamically → Admin dashboard loads (CopHub Admin, Registered users 1, KS operational) → local session is AAL2. Temporary factor deleted (HTTP 200); factor count back to 0. No owner TOTP secret was retained.
- Final-build search performance live (`cophub-beta.pages.dev`, Chromium + WebKit): **18 checks, 0 FAIL**; local `calendar-cloud-test.cjs` 64/64, `department-import-fix-test.cjs` 26/26, `statewide-v2`, `visual-audit`, `version-auto`, `offline-lookup` all passed on the beta-test build; `security:audit` OK (277 files), `smart:test` all suites, `test:news` passed, `tsc` clean.

## 4. Recommended zero-cost reliability follow-up (not yet applied)

Supabase's built-in email provider is not intended for production: 2 emails per hour project-wide, best-effort delivery, and documented recipient restriction to project team members. Both alternatives below are documented as working on the Supabase **Free plan**; neither adds a paid plan or changes CopHub's hosting cost, but both require creating/configuring an external email sender or Cloudflare Worker credentials:

1. **Custom SMTP** (e.g., a free-tier transactional email provider such as Resend/Brevo; exact free allowances depend on that provider and require the owner's account + domain verification). Configure in Supabase Auth → SMTP. Dashboard custom SMTP raises the built-in rate limit (30/hour by default; set `rate_limit_email_sent` explicitly if configuring via API). This is the recommended path before inviting beta officers.
2. **Send Email hook** (Supabase Auth hook) posting to a small free Cloudflare Worker using Cloudflare Email Routing's `send_email` binding to a verified destination address, with a shared secret. Keeps everything within Cloudflare's free tier but requires deploying a new Worker and verifying the destination address.

Deliberately **not** done now: no third-party account was created, no credentials requested/added, no paid plan/SMTP purchased. No new cost has been introduced. Feedback from the user is needed before adding any external email provider or Worker.

## 5. Exact administrator sign-in instructions

### Complete MFA now using the session from 19:13 UTC (no new email needed)

1. On the **same iPhone/Safari** where the email link was opened, return to **https://beta.cophub.app** (reload once if the new build has not loaded; your sign-in session is stored locally and should persist).
2. Tap the **Settings** gear (top-right) → **Account and Access**.
3. Confirm it shows **admin@cophub.app**, **Complimentary Pro · Pro features**, and **Membership expires: No expiration**.
4. Scroll to **Two-factor authentication (MFA)** and tap **Set up authenticator app**.
5. Scan the QR code with a standard TOTP authenticator app (or copy the displayed setup secret into it), then enter the current 6-digit code and tap **Verify & enable MFA**.
6. Wait for **"Two-factor authentication enabled. Administrator access now requires verified MFA (AAL2)."** and **"Authenticator verified for this session (AAL2)."**
7. Tap **Back** (top-left). The **Admin** tab now appears in the bottom navigation (server-verified through `is_admin()` with `aal2`). Open it to confirm **CopHub Admin**, **admin@cophub.app · server-verified access**, and **Registered users 1**.

If step 4 shows **Verify authenticator code** instead of **Set up authenticator app**, a verified authenticator already exists: enter its 6-digit code and tap **Verify authenticator code**.

### Future sign-ins (every new session starts at AAL1)

1. Open **https://beta.cophub.app** → **Settings** → **Account and Access**.
2. Enter **admin@cophub.app** → tap **Send sign-in link** **once**. Do not tap repeatedly. Limits: 1 request per minute for the same address and 2 sign-in emails per hour for the whole app; the button now shows a countdown.
3. Check **Inbox and Spam** for an email from **noreply@mail.app.supabase.io** with subject **"Your sign-in link"** (Cloudflare Email Routing forwards `admin@cophub.app` to your mailbox).
4. Open the link in the **most recent** email **once** on the iPhone. It returns to `beta.cophub.app` and signs you in automatically (AAL1). Links are single-use and expire after about 1 hour; requesting a newer link invalidates older emails, so do not use old links or open a link twice (doing so shows "Email link is invalid or has expired").
5. Return to **Settings** → **Account and Access** → **Two-factor authentication (MFA)** → enter the current 6-digit authenticator code → tap **Verify authenticator code**.
6. After **"Authenticator verified for this session (AAL2)"**, tap **Back**; the **Admin** tab appears. Administrator features remain server-blocked at AAL1 by design.

### If something goes wrong

- **429 / wait message:** the app shows the remaining wait and disables resend. Wait for the countdown, then try once. The app-wide 2/hour limit means extra test requests consume the same quota—avoid sending test emails.
- **No email after a successful "Sign-in link sent" message:** wait a few minutes and check Spam/Promotions and Cloudflare Email Routing forwarding; because Supabase's built-in provider is best-effort with a 2/hour cap, retry after the cooldown/rate window. If it persists, configure custom SMTP or the Send Email hook before onboarding other accounts.
- **"Email link is invalid or has expired":** the link was already used, superseded by a newer link, or older than ~1 hour. Request one new link and use only that email, once.
- **Lost authenticator:** an operator with Supabase dashboard access must remove the TOTP factor for `admin@cophub.app` (Auth → Users → Factors); the account then returns to "Set up authenticator app". Establish this recovery procedure before adding more administrators. Never share the authenticator secret or sign-in emails.
