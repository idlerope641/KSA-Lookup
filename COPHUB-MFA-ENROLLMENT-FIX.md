# CopHub™ — Administrator MFA Enrollment Flow Fix

**Date:** 2027-01-01 UTC  
**Live build:** `fda6ec44e6f6` (built `2027-01-01T00:31:48.400Z`) — https://beta.cophub.app and https://cophub-beta.pages.dev  
**Preview deployment:** https://eeded9be.cophub-beta.pages.dev  
**Source commit:** current `statewide-expansion` HEAD after this report  
**Rollback checkpoint:** tag `pre-mfa-enrollment-fix-1c28f6b` (commit `1c28f6b`, live build `947b7d63d23d`)  
**Scope:** beta.cophub.app only; no marketing changes, no new costs, no changes to the administrator account's membership/sessions/devices, citations or department settings.

## Root causes identified (live Supabase GoTrue probing)

1. **Factor listing endpoint was wrong.** The app called `GET /auth/v1/factors`, which GoTrue rejects with HTTP 405 (that route only accepts POST enrollment). `listMfaFactors()` swallowed the error and returned `[]`, so the UI never saw unverified or verified factors. It kept offering “Set up authenticator app” after failed/cancelled attempts, causing repeated enrollment with the same friendly name (`CopHub Admin`) and the error *“A factor with the friendly name ‘CopHub Admin’ for this user already exists.”* Enrolled/verified status could also not be displayed. GoTrue exposes enrolled factors on **`GET /auth/v1/user` → `factors[]`**; the app now reads that authoritative list.
2. **GoTrue returns `totp.qr_code` as raw SVG XML, not a data URL.** The app placed that XML directly in `<img src>`, producing a broken/blank QR code on the physical iPhone. The SVG is now converted to a `data:image/svg+xml;charset=utf-8,...` URL and displayed on a forced white background for Dark/Light contrast/scannability. Verified live: image decodes at 231×231 intrinsic size, rendered 200×200 with white background.
3. **Stale challenge ID handling.** The app created a challenge once when enrollment started, stored that ID in React state, and reused it for verification. Expired/replaced challenges produced *“MFA factor with the provided challenge ID not found.”* The app now creates a **fresh challenge for the exact factor ID on every verification** and, if GoTrue reports an expired/replaced challenge (`mfa_factor_not_found` mentioning challenge), requests one fresh challenge and retries the same code once. Invalid TOTP codes are not retried.
4. **No cleanup on cancel/restart/duplicate name.** Cancelling left the unverified factor behind, so the next setup conflicted by friendly name. Starting/restarting now lists factors, removes only **unverified** factors (never verified), refuses to auto-remove verified factors, and retries enrollment once after cleanup if a name conflict occurs.
5. **Error/UX gaps.** Raw GoTrue errors were shown; setup copy claimed admin access works without a code (false once MFA is verified because `is_admin()` enforces AAL2 for enrolled admins); copy-setup-key did not await/fallback; no Restart button/QR contrast. All corrected.

## Administrator cleanup performed safely

- Live admin `admin@cophub.app` (`899e667a-4c06-413c-84ef-cb877bacde15`) had one abandoned **unverified** TOTP factor `86d62195-92aa-4f04-8a0b-00f454866a3d` created by the physical iPhone attempt (`status=unverified`, challenge unverified, no verified factors).
- Removed only that unverified factor via Supabase admin API (`DELETE /auth/v1/admin/users/{uid}/factors/{fid}` → 200). No verified factors were removed automatically (there were none).
- Admin state preserved before/after: `admin@cophub.app` `complimentary` / `admin-indefinite`, no expiry/revocation, 3 active sessions, 2 registered devices, `app_admins` row intact; no citations or department settings touched.

## Implemented changes

- `lib/cloud.ts`: corrected `listMfaFactors()` to `GET /auth/v1/user`; `MfaError` with actionable messages; `normalizeMfaQrCode()` SVG→data URL; fresh-challenge verification (`verifyMfaWithFreshChallenge`); unverified-factor deletion/protection (`removeUnverifiedMfaFactor`, `cleanupUnverifiedMfaFactors`); safe enrollment orchestration (`beginTotpEnrollment`) refusing verified-factor duplicates, cleaning unfinished factors, and retrying name conflicts after cleanup.
- `app/account-settings.tsx`: new MFA state/logic/UI:
  - Detect unfinished unverified setup on load and offer **Restart MFA Setup** (also available during enrollment).
  - Clear/actionable errors for invalid code, expired/replaced challenge, duplicate name, missing factor, session expiry, rate limit.
  - Cancel awaits removal of the unfinished factor; keeps setup open with error if cleanup fails so it can be retried.
  - QR code image with white background, copyable manual setup key with awaited clipboard + fallback, Apple Passwords and standard TOTP app guidance.
  - Successful enrollment confirms **AAL2** session elevation and dispatches `ksa-auth-changed` so administrator checks refresh; future sign-ins show the existing verified-factor code form and elevate to AAL2.
  - Never deletes verified factors automatically; existing authenticated sessions/devices/membership untouched.
- `app/brand.css`: QR white card/background and selectable/copyable setup key styling.
- `public/sw.js`: cache bumped `cophub-beta-v13` → **`cophub-beta-v14`**.

## Tests (synthetic accounts only)

**MFA flow suite (`mfa-flow-test.cjs`) on preview build and live beta build `fda6ec44e6f6`: 22/22 PASS**
- AAL1 synthetic admin session; pre-created abandoned unverified factor detected from `/auth/v1/user` and Restart offered.
- Restart removes abandoned factor, creates one fresh factor (different ID), raw SVG QR renders (data URL, naturalWidth 231, white background).
- Manual setup key displayed (32 chars); Copy setup key copies exact key and shows “Copied”.
- Wrong code `000000` → actionable message, factor remains unverified, no extra factor.
- Cancel removes unfinished factor (0 factors remain) and returns to setup.
- Start → Restart replaces factor without duplicate-name conflict (new factor ID and secret).
- Simulated stale/expired challenge response on first verify (`mfa_factor_not_found` challenge not found) → app requested a fresh challenge, retried, and succeeded on second verify (`verifyHits=2`); factor becomes verified.
- Enrollment success message confirms AAL2; access token `aal=aal2`; `is_admin=true`, `admin_stats` 200; Admin tab appears after returning to main without reload.
- Subsequent sign-in starts AAL1; Admin tab hidden; `is_admin=false`; verified factor shown with code form (no setup/restart buttons; verified factor not auto-removed).
- Wrong code on subsequent sign-in rejected with actionable message, stays AAL1; correct current TOTP code creates fresh challenge, elevates to AAL2, `admin_stats` 200, Admin tab visible.
- Repeated attempts leave exactly one verified factor; no page errors; synthetic QA account/rows deleted afterwards.
- Admin `admin@cophub.app` rechecked after tests: 0 MFA factors, complimentary/admin-indefinite, 3 sessions, 2 devices.

Screenshots: `C:\Users\dboll\AppData\Local\Temp\opencode\selftest\mfa-fix\` (`mfa-enroll-qr-light.png`, `mfa-enroll-ready-light.png`, `mfa-verified-status-light.png`, `mfa-verified-admin-light.png`).

## Regression verification on final live build `fda6ec44e6f6`
- Live UI security suite **29/29 PASS** (including My Devices 1 of 3; a missing device-list effect discovered during regression was restored before this build).
- Live admin MFA-if-enrolled policy **3/3 PASS**; backend security suite **45/45 PASS** earlier on the MFA build.

## Remaining limitations / notes
- Physical iPhone scanning of the QR code in Apple Passwords was **not** performed in this environment; browser emulation verified the QR is a decodable data-URL image with white background and the manual key copies correctly. Owner should re-test enrollment on the iPhone PWA.
- Strict universal AAL2 remains enforced once a verified factor exists (`is_admin()` returns false at AAL1 and true at AAL2); owner `admin@cophub.app` currently has no MFA factor and can enroll using the fixed flow.
- `support@cophub.app`, GitHub Actions Cloudflare secrets, tester emails and legal/Stripe approvals remain outstanding from prior reports.
