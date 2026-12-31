# CopHub™ — Outstanding Sections 2–11 Live Verification Report

**Date:** 2026-12-31 UTC  
**Deployed beta build:** `7ff067605e23` (built `2026-12-31T23:32:44.521Z`) — https://beta.cophub.app and https://cophub-beta.pages.dev  
**Latest deployment preview:** https://3a2d02ff.cophub-beta.pages.dev  
**Rollback checkpoint:** tag `pre-outstanding-verification-d3a6123` (commit `d3a6123`, prior live beta build `4872b3d5afeb`)  
**Scope:** live functional/security verification of Free/Pro restrictions, invitations, membership expiry/revocation/reactivation, offline entitlements, device security, administrator protection, support@cophub.app state, and regression testing. No marketing site changes; no new costs; no commercial launch or payments.

## 1. Defect confirmed live and fixed

**Offline Pro entitlement was dropped when the Supabase access token could not be refreshed offline or during an account-service outage**, even though the signed device-bound entitlement token was still valid (up to 7 days or membership expiry).

- Reproduction (pre-fix build `4872b3d5afeb`): sign in as Pro, cache signed token/device id, go offline, advance stored Supabase session `expires_at` past, reload offline → app loaded from service worker but Account reverted to signed-out/Free and Pro features locked; cached signed entitlement remained in storage but was discarded by the session check.
- Fix (`app/page.tsx`, `app/account-settings.tsx`):
  - When no online session is available while offline, or when an entitlement refresh fails without an HTTP denial (network error or 5xx), the app now verifies and keeps using the cached ES256 signed, device-bound token (with monotonic clock guard and 3-device limit unaffected). Explicit 400/401/403 denials still clear authorization immediately.
  - Account & Access shows an **Offline access verified** card with account email, tier and cached authorization expiry when no online session exists, and shows the verified tier during transient Supabase outages. Sign-out still clears cached token/device id.
- Service worker cache bumped `cophub-beta-v11` → **`cophub-beta-v12`** (`public/sw.js`) so installed PWAs refresh precached shell/chunks on next online load. No storage identifiers, IndexedDB, localStorage namespaces, manifest identity/scope/id/start_url, auth, admin, or legal data changed.
- Stale local unit test fixture updated (`scripts/infra/test-core.cjs`): premium token fixture now includes required `did` device binding and adds wrong-device / missing-device-binding rejection tests (38/38).

## 2. Free vs Pro restrictions (live verified)

- **Live UI suite 29/29 PASS** on final build: Free user can run standard statute lookup; adding a charge to a citation is blocked with “CopHub Pro is required”; Citations/Court Calendar are read-only with existing records preserved; Department Profile is read-only locked; Share App Only enabled while Share App & Department Profile disabled; Account shows CopHub Free; forged local entitlement token/flags rejected; no Admin tab; Pro user gets signed device-bound token, editable Department Profile, full Citations UI, My Devices 1 of 3.
- **Extended live suite:** membership expiration returns the account to CopHub Free, locks Department Profile and switches Citations/Calendar to read-only while **preserving a locally created citation** (`QA-2026-001`, synthetic); reactivation restores Pro and the citation is editable/visible again.

## 3. Beta invitations & membership lifecycle (live verified)

- **Backend live suite 45/45 PASS:** email-bound invitations required; wrong-account redemption returns `invitation_email_mismatch` + security flag and leaves membership Free; only SHA-256 hash stored; single-use row-locked redemption; simultaneous redemption = 1 success/1 rejection; expired and revoked invitations rejected; permanent complimentary membership; 7-day duration begins at redemption (7.000 days); admin list excludes token hashes and shows effective statuses.
- **Extended live UI (invitation redemption):** invitation link detected in Account & Access for signed-in wrong account; wrong-email redemption rejected in UI and DB stays Free; correct recipient redeems in UI → notice “Invitation redeemed: Beta Tester”, membership `beta` for 7.000 days, signed entitlement token `beta` and device registered.
- **Admin confirmations/history:** canceling membership-change, revoke, invitation-revoke and device-removal confirmations makes no change; confirming applies each change with notices; Admin → Security → **Membership, invitation and device history** shows `membership.set`, `membership.revoke`, `device.register`, `device.remove`, `device.admin_remove`, `invitation.create`, `invitation.revoke`, `invitation.redeem` audit entries.

## 4. Offline entitlements (live verified)

**Extended live suite 41/41 PASS** and **Outage Pro test 6/6 PASS** on final build:

- Token claims: ES256, tier `pro`, `did` matches registered device id, `exp − iat = 7.000 days`, capped at membership expiry.
- Online reload keeps Pro and local citation.
- Offline reload with valid session: app loads from service worker, Pro features and local citation work.
- Offline after Supabase token expiry (unrefreshable offline): signed entitlement retained; Account shows “Offline access verified · CopHub Pro”; Department Profile editable; Citations full UI with local citation preserved.
- Monotonic clock guard: setting high-water past token expiry rejects the token (Free) even though wall clock is earlier; restoring valid clock restores Pro.
- Device mismatch: changing stored registered device id rejects offline token (Department Profile locked); restoring matching id restores Pro.
- Forged token payload (tier/exp modified) rejected by signature verification; restoring valid token restores Pro.
- Reconnect refreshes expired session and Pro authorization online; offline card disappears.
- Online Supabase outage (all `*.supabase.co` blocked, browser still online): cached signed Pro retained (Account shows CopHub Pro/Pro features, Department Profile editable); Free lookup returns results; reconnect refreshes.

## 5. Device security (live verified)

- Backend 45/45: default limit 3; same installation re-auth reuses slot; 4th device denied `device_limit_reached`; 6 concurrent registrations = exactly 3 allowed/3 denied; user removal frees slot and removed key returns `device_revoked`; admin per-user limit change (4) allows 4th; admin device removal revokes future authorization; admin device list includes active/revoked; security events recorded (`device_limit_exceeded`, `revoked_device_attempt`, `device_churn`); Free user cannot register a premium device.
- Extended UI: API registers two extra devices → My Devices shows **3 of 3 devices used** with current device; removing a non-current device in UI frees slot (**2 of 3**); removed device key next entitlement request returns 403 `device_revoked`.

## 6. Administrator protection (live verified)

- **Admin MFA-if-enrolled policy 3/3 PASS:** factorless admin retains AAL1 access (owner access preserved); once an admin enrolls TOTP, AAL1 is denied (`is_admin=false`, `admin_stats` 403) and AAL2 is allowed (`is_admin=true`, stats 200).
- Backend 45/45: anonymous/non-admin `admin_stats` 401/403; non-admin invitation creation 403; user cannot modify own membership tier (403), insert `app_admins` (403), select invitations/hashes (403), write devices (403); admin expanded stats/devices/invitations RPCs work.
- Live UI 29/29 + extended 41/41: QA admin dashboard loads expanded stats/tabs (Summary, Invites, Users, Devices, Security, States, Health); invite form requires email; devices/security/history sections work; destructive actions require confirmation; invitation link is shown once and stored hashed; non-admin Free UI has no Admin tab.
- **Strict universal AAL2 for every admin operation remains blocked on owner action:** owner `admin@cophub.app` has 0 MFA factors; current policy enforces AAL2 whenever any factor is enrolled (by owner's earlier request not to force enrollment).

## 7. support@cophub.app configuration (live checks; owner action required)

- **DNS (Cloudflare DoH, live):** `cophub.app` MX = `18 route1.mx.cloudflare.net`, `50 route3.mx.cloudflare.net`, `98 route2.mx.cloudflare.net`; apex TXT SPF `v=spf1 include:_spf.mx.cloudflare.net ~all`; Cloudflare Email Routing DKIM `cf2024-1._domainkey.cophub.app` present; `cf2024-2` absent; no `_dmarc.cophub.app` TXT record. Resend auth subdomain records present (`send.auth.cophub.app` SPF via `send.forge.rmta.net`, `resend._domainkey.auth.cophub.app` DKIM).
- **Cloudflare API:** local Wrangler OAuth token receives **403 Authentication error** for Email Routing settings/rules/destination addresses and DNS records, so routing rules/destination verification cannot be inspected or changed with current credentials.
- **SMTP probe:** outbound connection to `route1.mx.cloudflare.net:25` timed out from this environment (port 25 egress blocked), so RCPT acceptance could not be live-probed here.
- **Advertising:** `support@cophub.app` is not advertised as operational in the app or on the marketing site; marketing footer states pending verification.
- **Required owner actions:** in Cloudflare dashboard → `cophub.app` → Email → Email Routing: verify an owner-controlled support destination address, create/enable a route `support@cophub.app → destination`, send an external test email and confirm receipt, and configure a reply-from-support workflow (Email Routing is inbound-only; Resend auth SMTP cannot act as support mailbox). Optionally add a DMARC record. Advertise support@cophub.app only after inbound delivery + reply workflow are verified.

## 8. Regression & performance results (final build `7ff067605e23`)

| Test | Result |
|---|---|
| Live backend security suite (current DB/Edge) | **45/45 PASS** |
| Live UI security suite (Chromium, beta.cophub.app) | **29/29 PASS** |
| Extended live suite (offline/expiry/UI invite/admin confirmations/history/devices) | **41/41 PASS** |
| Admin MFA-if-enrolled policy | **3/3 PASS** |
| Online Supabase outage with cached Pro + Free lookup | **6/6 PASS** |
| Auth outage Free lookup (6 cards) | **PASS** |
| Live search performance — Chromium on beta.cophub.app | **9/9 PASS** (max input 12–16 ms; 0 long tasks; settle ≤191 ms; offline search 6 results) |
| Live search performance — WebKit on cophub-beta.pages.dev (same deployment; WebKit local SSL connect to beta failed) | **9/9 PASS** (max input 15 ms; 0 long tasks; settle ≤265 ms; offline search 6 results) |
| Final live smoke (build/headers/PWA/manifest/icon hashes/SW v12/desktop+mobile light+dark/offline anonymous lookup) | **25/25 PASS** |
| Local `tsc --noEmit` | clean (exit 0) |
| `scripts/audit-security.mjs` | SECURITY AUDIT OK (292 built files) |
| `scripts/smart/test.mjs` | 226/226 + synthetic/date 12/12 |
| `scripts/test-news-fixtures.mjs` | PASS |
| `scripts/infra/test-core.cjs` | **38/38 PASS** (stale fixture updated + device-binding tests added) |
| `scripts/infra/test-r2-package.mjs` | 23/23 PASS (219 packages, 26.33 MiB) |
| `scripts/sync/verify.mjs` | VERIFY OK (512 statutes, 1610 references, KAR/KDWP inventory reconciled) |
| `scripts/sync/audit-legal-coverage.mjs` | COVERAGE AUDIT OK |
| Icons/favicon/manifest live hashes | all 5 manifest icons (180/192/512 + maskable 192/512) and `/favicon.ico` match local approved shield artwork; manifest id/start_url/scope `./`, standalone preserved |
| Security headers | CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy present |
| Offline anonymous Free lookup / PWA cache | SW cache upgraded to `cophub-beta-v12`; offline lookup returns 6 cards on desktop/mobile light/dark |

**Note:** WebKit live performance run used `https://cophub-beta.pages.dev` (same Cloudflare deployment/build) because local WebKit reported an SSL connect error resolving `beta.cophub.app`; Chromium ran directly against `beta.cophub.app`.

## 9. Data preservation & synthetic QA cleanup

- Real accounts before and after: **only `admin@cophub.app`**; `app_admins` row unchanged; membership `complimentary` / `admin-indefinite`, `expires_at null`, `revoked_at null`; MFA factors 0; owner sessions **3 before / 3 after**; owner's 2 registered devices unchanged; no real memberships or invitations altered.
- QA cleanup verified: 0 `qa.%` or `qa.ext.%` users remain; 0 `@example.test` invitations; 0 QA devices; 0 QA memberships; security events 0.
- Synthetic QA audit rows (from this and earlier security test cycles, actor UUIDs only) were removed; audit log now retains **admin.bootstrap (1)** and the owner's **2 device.register** rows only.
- Cron job `cophub-prune-security-logs` (`20 3 * * *`) remains active.
- No changes to Supabase RLS/Edge Functions/SMTP/DNS/email routing, marketing site, Cloudflare Pages settings, real user data, or costs.

## 10. Remaining owner actions / blockers

1. **Admin MFA strictness:** enroll TOTP for `admin@cophub.app` in Settings → Account & Access if strict AAL2 for all admin operations is required (current policy: enforced once a factor is enrolled).
2. **support@cophub.app:** complete Cloudflare Email Routing destination verification + route creation + external receipt test + reply workflow; optionally add DMARC. (Current token cannot manage Email Routing/DNS; see §7.)
3. **GitHub Actions secrets:** `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (and environment `cophub-beta` as needed) are still required for automated beta/R2/legal workflows. This cycle deployed via local Wrangler OAuth as before.
4. **Physical-device verification:** real iPhone Safari/PWA + Android Chrome manual checklist (safe areas, standalone offline Pro, My Devices, OTP code sign-in, invitation redemption) still recommended; all live tests above are Playwright emulation.
5. **Ordinary-officer email / testers:** real non-org inbox delivery test and two tester email addresses remain pending owner input; no invites or emails were sent to real testers.
6. **Legal/Stripe/business:** drafts, attorney review, Stripe test keys, and commercial launch approvals remain untouched.

**Additional costs introduced:** $0. No commercial launch, payments, or marketing design changes were made.
