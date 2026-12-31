# CopHub™ Security Hardening Report — Premium, Invitations, Devices, Offline Entitlements

**Cycle date:** 2026-12-31 UTC  
**Deployed build:** `9405e7b02d9b` (built `2026-12-31T21:00:30.834Z`) at https://beta.cophub.app and https://cophub-beta.pages.dev  
**Source:** current `statewide-expansion` HEAD after this commit (previous commit `ad17933`)  
**Rollback tag:** `pre-security-hardening-ad17933` (commit `ad17933`, deployed build `d15e2fc985a6`)  
**Supabase:** migration `202612310005_security_hardening.sql` + `202612310006_invitation_mismatch_return.sql`; Edge Function `entitlement-token` v3 (`verify_jwt: true`), `device-link` v2 (`verify_jwt: false`)  
**Admin account untouched:** `admin@cophub.app` preserved (`app_admins` row, `complimentary` / `admin-indefinite`, no expiration, 0 MFA factors, 2 active owner sessions). No synthetic QA users/data remain.

## 1. Vulnerabilities / missing safeguards discovered and fixed

1. **No Free/Pro enforcement in the app.** All premium tools (department profiles/fines, citations, calendar) were reachable anonymously; entitlement tokens existed but were not used to gate features. → Added app-level verified entitlement gating with Pro paywall notices and read-only record views when Free/expired/revoked.
2. **Invitations were not email-enforced.** `recipient_email` was optional and redemption never checked it. → Invitations now require a valid recipient email; redemption compares against the authenticated account's verified email; mismatches logged as security events and rejected. Token issuance/hash, single-use and expiry preserved; redemption now row-locks (`for update`) for atomic single-use; expired pending invitations are marked `expired`.
3. **Invitation hashes were selectable by admins directly via RLS.** Admin `ALL` policies allowed direct writes/reads (including `token_hash`). → Removed direct admin write policies and invitation select; added `admin_list_invitations()` security-definer RPC returning only safe columns/effective status; revoked direct DML on sensitive tables (`app_admins`, `memberships`, `invitations`, `audit_log`).
4. **No device management or account-sharing limits.** Entitlement tokens were not device-bound. → Added `public.devices` (random installation key hash, label, registered/last-active timestamps, revoked_at), `register_device`, `list_my_devices`, `rename_my_device`, `remove_my_device`; default limit 3 via `app_config.device_limit`, per-user override `memberships.device_limit`; atomic per-user advisory lock; removed device gets `device_revoked` and cannot re-register.
5. **No security event logging for abuse indicators.** → Added `public.security_events` (service-role/RPC only) recording `device_limit_exceeded`, `revoked_device_attempt`, `device_churn` (≥3 removals/24h), `invitation_email_mismatch`; admin-only `admin_security_events()` for manual review; no auto-bans.
6. **Admin MFA gap:** `is_admin()` allowed AAL1 even for admins with an enrolled authenticator. → `is_admin()` now requires `aal=aal2` **when the admin has a verified MFA factor**; admins with no enrolled factor retain AAL1 email-link access (preserves owner's earlier request and current account). MFA remains optional and enrollable in Account & Access.
7. **Admin dashboard gaps.** Added `activeFree`, `expiredMemberships`, `revokedMemberships`, `expiredInvitations`, `revokedInvitations`, `totalDevices`, `securityFlagCount` to `admin_stats`; added Devices and Security tabs; per-user device counts and device-limit controls; redemption history email; invitation form enforces email; `admin_remove_device`, `admin_set_device_limit` RPCs.
8. **Offline entitlement not device-bound or clock-hardened.** Added `did` claim; client requires premium tokens to have a matching registered device id; added monotonic high-water clock (`ksa.entitlement.monotonic`) to resist clock rollback; signature verification unchanged (ES256, embedded public JWK only); token expiry capped at 7 days or membership expiry.

## 2. Features already implemented vs newly implemented

- **Already present:** Supabase auth/email-link + 6-digit code sign-in (Resend SMTP), `profiles`/`memberships`/`invitations`/`audit_log`/`app_config`/`state_settings`, basic admin RPCs and dashboard, signed offline entitlement tokens (ES256), single-use hashed invitation tokens with durations 7/14/30/60/90/custom/permanent, local-only citations/calendar/department data, signed `device-link` code, sign-out `scope=local`.
- **Newly implemented:** all items in §1; My Devices UI; Free/Pro gating and Pro notice; read-only Free citations/calendar view; department profile read-only lock; Share App & Department Profile Pro block; admin Devices/Security tabs and expanded stats/controls; invitation email binding + RPC listing; device table/limit/atomic RPCs; security events; device-bound entitlements + monotonic clock; MFA-if-enrolled admin gate.

## 3. Free versus Pro restrictions (exact)

**Free (anonymous or registered; no account required for legal lookup):** K.S.A., K.A.R., KDWP, case law, federal references, legislative/regulatory News, standard statute search and Smart Lookup, Cheat Sheet and Favorites (base offenses; imported department fines not applied), legal database customization, offline legal databases, Light/Dark/Auto appearance, sharing the app (Share App Only), viewing/exporting existing citations & court appointments read-only, Citation Backup.

**Requires valid Pro (`beta`/`pro`/`complimentary`, active & non-revoked via signed entitlement):** department profile creation/customization/import/share/activation; court costs; fine schedule import/scan/manual entry; speeding fines and school-zone penalties; local ordinances; department-specific fine calculations and multi-charge totals; citation creation/management; Court Calendar creation/management. Free taps show a "CopHub Pro is required" notice and change nothing. Expired/revoked users keep all local data; department profile becomes read-only summary; citations/calendar become read-only lists; existing data returns when Pro is restored.

## 4. Invitation security

- 32-byte cryptographically random token (base64url, ≥40 chars), stored only as SHA-256 hash; plaintext shown once.
- **Email-bound by default/required** for beta and complimentary; redemption compares against verified `auth.users.email`; wrong account gets `invitation_email_mismatch` (JSON error; no membership change) and a security flag.
- Single-use via row-level lock + status update; concurrent redemptions tested (1 success, 1 rejection); expired/revoked invitations rejected; pending expired links marked expired.
- Separate `redemption_expires_at` (default 14 days, 1–365) and membership expiry; duration starts at redemption (verified 7.000 days for 7-day invite). Durations 7/14/30/60/90/custom (≤3650 days) and permanent complimentary (`expires_at null`).
- Admin create/regenerate/revoke require `is_admin()`; admin list RPC never returns `token_hash`, includes redeemer email/name.

## 5. Device registration & account-sharing protections

- Installation key: random 24-byte hex in localStorage (`ksa.device.key`) — no hardware fingerprint, no GPS, no IP/location stored. Label derived from platform/browser or user-renameable via RPC.
- Atomic registration in Postgres security-definer function with per-user `pg_advisory_xact_lock`; same key refreshes `last_seen_at` and reuses the same row (reloads/updates/re-auth do not consume slots).
- Default limit 3 active devices (`app_config.device_limit`), per-user `memberships.device_limit` configurable 1–50 by admin (`admin_set_device_limit`).
- Fourth device gets HTTP 403 `device_limit_reached` and no token; concurrent burst (6 parallel) yielded exactly 3 allowed / 3 denied.
- Removal (`remove_my_device` / `admin_remove_device`) sets `revoked_at`; next entitlement request returns 403 `device_revoked`; old device can't auto re-register; removing an active device frees a slot for a replacement; `device_churn` flag after ≥3 removals/24h.
- Sign-in sessions are not auto-suspended for IP/network changes; only active device limit is enforced for Pro.

## 6. Offline entitlement implementation & limitations

- Edge Function `entitlement-token` verifies Supabase session, computes effective membership server-side, registers/checks device, and signs JWT (ES256) with claims `sub,email,tier,stateId,membershipExpiresAt,did,iat,exp,iss`; exp = min(now+7d, membership expiry) for Pro; free token 1h with `did:null`.
- Client verifies signature with embedded public JWK only; requires `did` matching this installation's registered device id (`ksa.device.id`); rejects forged payloads (tested), wrong device, expired tokens/membership; monotonic high-water clock resists local clock rollback; token cached in localStorage and verified offline without network.
- Refresh is throttled (≥5 minutes or forced on sign-in/online/entitlement event), not continuous polling. On 403 device/entitlement denial, cached premium token + device id are removed and app returns to Free immediately.
- **Limitation:** a device that stays completely offline with a valid signed entitlement can retain Pro until token expiry (max 7 days) even if membership is revoked; revocation applies on next backend verification. PWA JavaScript/local features can be reverse-engineered; determined users can clear storage to appear as a new device (consuming a slot) or bypass local UI; server-side backend data/RPCs remain protected. Native app/attestation would be required for stronger guarantees.

## 7. Administrator controls & authorization

- Dashboard: expanded summary (registered, active beta, temp/permanent complimentary, active Pro, active Free, expired/revoked memberships/invitations, registered devices, security flags); Invites (email-bound, 7/14/30/60/90/custom, permanent, revoke/replace, history); Users (grant/extend/revoke, permanent complimentary, per-user device limit); Devices (list/remove); Security (flags for manual review); States; Health; audit log.
- All admin RPCs verify `is_admin()` server-side; RLS blocks direct modification; Admin tab requires server `is_admin` check; non-admin/anon attempts 401/403 tested; MFA-if-enrolled gate tested (AAL1 denied after admin enrolls factor; AAL2 allowed).

## 8. Supabase RLS / RPC / backend verification (live tests)

- Anonymous/non-admin `admin_stats`, `admin_create_invitation`: 401/403.
- Free user PATCH own membership, insert `app_admins`, select `invitations`, write `devices`: all 403.
- `redeem_invitation` email mismatch: JSON `invitation_email_mismatch`, membership remains Free; security event persisted.
- Invitation hash matches SHA-256 of token; no plaintext stored; admin list excludes hashes.
- Device RPCs: create/list/remove/rename grants restricted to authenticated; tables `device_link_codes`, `devices`, `security_events` service-role/RPC only.
- `redeem_invitation` return type still jsonb; frontend throws on `{error}`.

## 9. Live test results

- **Backend security suite (live Supabase): 45/45 PASS** — admin auth/RLS, free vs pro entitlement, device binding, same-device re-auth, 3-device limit, 4th denied, 6-parallel burst = 3 allowed, removal/replacement, revoked device denied, admin device removal, admin limit change, security flags (limit/revoked/churn/mismatch), invitation validation/hash/email-binding/wrong-user/reuse/concurrent/expired/revoked/permanent/duration-at-redemption/admin list, expiry/revocation/reactivation/extend, forged token signature rejection, admin account preserved.
- **Live UI security suite (Playwright Chromium, live beta build): 29/29 PASS** — Free lookup works; add-to-citation blocked with Pro notice; Citations/Calendar read-only view; Account shows CopHub Free; Department Profile locked read-only; Share App Only enabled / profile share disabled; forged local entitlement + local flags rejected; no Admin tab; Pro QA user signed in, cached signed token, Account Pro, My Devices 1 of 3 with current device/dates, Department Profile editable, Share sheet unblocked, full Citations UI; QA admin dashboard loads expanded stats, Devices/Security tabs, invitation form email-required, creates 7-day email-bound invitation link; no page errors.
- **Admin MFA-if-enrolled policy: 3/3 PASS** — admin with no factor has AAL1 access; after TOTP enrollment AAL1 is denied (`is_admin=false`, `admin_stats=403`), AAL2 allowed (`is_admin=true`, stats 200).
- **Synthetic QA cleanup:** temp users/invitations/security events/audit rows deleted; DB checks: 0 QA users, 0 QA invites, 0 security events, 0 admin devices, admin sessions 2 (owner's), factors 0, app_admins 1, complimentary/no expiry.

## 10. Regression & performance tests

- Local regression suites on test builds (test-only `NEXT_PUBLIC_TEST_PRO_ACCESS=1` for premium feature suites; not present in deployed build): statewide-v2 ALL PASS; visual-audit PASSED (5 profiles); version-auto PASSED; offline-lookup PASSED; calendar-cloud ALL PASSED (updated stale label expectation); department-import-fix ALL PASSED; otp-ux 10/10; lookup-modes PASSED; toggle-design PASSED; mobile-share PASSED; search-perf local 18/18; smart:test 226/226 + 12/12; test:news PASSED; security:audit OK (277 files).
- Live search performance on deployed build `9405e7b02d9b` (Chromium + WebKit, cophub-beta.pages.dev): **PERF CHECKS PASS 18 FAIL 0**; lazy tabs/search worker/debounce unchanged.
- No physical-device testing in this cycle; all live browser tests are Playwright emulation. Owner's existing Safari/Home Screen sessions remain active; Authorization refresh on next app load registers owner's device (complimentary).

## 11. Remaining vulnerabilities / limitations & required approvals

- Client-side premium restrictions are convenience/UX gates; determined users can modify JS/local data; backend data/invitations/devices/admin remain server-protected. Full anti-piracy would require native app attestation/DRM or server-hosted premium features.
- Offline revocation is eventual (until token expiry, max 7 days) while completely offline.
- Admin MFA is enforced only for admins who enroll a factor (owner chose optional MFA earlier); recommend enrolling TOTP for admin@cophub.app later. (Existing MFA UI remains.)
- Supabase Free project pause after 7 days inactivity; Resend free tier limits; no Stripe/billing; no automated bans.
- Physical device verification (iPhone PWA/Safari, Android PWA/Chrome) still recommended for new My Devices/Pro gating UI.

## 12. Additional operating costs

None. Supabase Free, Cloudflare Pages/R2 Free, Resend Free, existing SMTP; no new paid service/analytics/fraud API. No additional costs introduced.

## 13. Deployment, rollback, invitation instructions

- **Deployment:** https://beta.cophub.app / https://cophub-beta.pages.dev build `9405e7b02d9b`; source commit after this doc commit (`git log`, prior `ad17933`).
- **Rollback:** `git checkout pre-security-hardening-ad17933` (build `d15e2fc985a6`); redeploy `out` to Cloudflare Pages `cophub-beta`; revert Edge Function `entitlement-token` to prior version via Supabase dashboard/CLI and revert migration 005/006 effects by deploying previous schema (DB backup recommended before rollback; owner admin data/memberships were not altered). No R2/SMTP change in this cycle.
- **Create beta invitation:** Admin tab → Invites → enter recipient email (required), optional name/agency/notes, access type Beta Tester (7/14/30/60/90/custom days) or Complimentary Pro (indefinite), link expiry days → Generate invitation link → share once. Invitee must sign in with that exact email → Account & Access → redeem invitation; membership starts at redemption.
- **Manage:** Replace link or Revoke under Invites; Users tab grant/extend/revoke membership/device limit; Devices tab remove registered device; Security tab review flags.
