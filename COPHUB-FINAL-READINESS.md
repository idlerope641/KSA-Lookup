# CopHub™ — Final Security, Infrastructure, Beta & Commercial Readiness

**Date:** 2026-12-31 UTC  
**Deployed build:** `569eaad095cd` (built `2026-12-31T21:45:59.042Z`) — https://beta.cophub.app · https://cophub-beta.pages.dev  
**Source commit:** current `statewide-expansion` HEAD after this commit (previous `7cb745d`)  
**Rollback checkpoint:** tag `pre-final-readiness-7cb745d` (commit `7cb745d`, build `a63762db4bf8`, approved redesigned build)  
**Database:** migration `202612310007_security_log_retention.sql` applied (pg_cron daily retention job `cophub-prune-security-logs`, 03:20 UTC; security events 90 days, audit log 365 days except bootstrap). All prior migrations preserved.

## 1. Initial audit findings & status

| Requirement | Status | Evidence / notes |
|---|---|---|
| Approved redesign preserved | **Verified** | Build keeps Apple-inspired design, shield logo, bottom tab bar; no redesign changes in this cycle. |
| Admin account preserved | **Verified** | `admin@cophub.app` untouched: `app_admins` 1 row, `complimentary`/`admin-indefinite`, `expires_at null`, 0 MFA factors, 2 owner sessions intact, 0 admin devices; no factors/sessions reset. |
| Email/SMTP | **Working (custom Resend SMTP)** | Resend SMTP configured, domain `auth.cophub.app` verified, 6-digit code + link email, rate limit 30/h; not built-in Supabase SMTP. |
| Free/Pro gating | **Implemented & verified** | Verified signed entitlement gates; live UI security suite 29/29 PASS; Free lookup works during simulated Supabase outage (6 cards). |
| Invitations | **Implemented & verified** | Email-bound required, hashed tokens, atomic/single-use, expiry/revocation, concurrent test, status list without hashes; backend 45/45. |
| Device limits/My Devices | **Implemented & verified** | Default 3, admin override, atomic registration; 6-way concurrency = 3 allowed; removal/replacement/revocation tested. |
| Offline entitlements | **Implemented & verified** | ES256 signed, device-bound `did`, 7-day cap, monotonic clock, forged token rejected; offline revocation eventual until token expiry. |
| Supabase security/RLS | **Implemented & verified** | RLS hardening, direct DML revoked, admin MFA-if-enrolled, RPC grants verified; live backend 45/45. |
| Admin dashboard | **Verified + improved** | Expanded stats, Devices/Security tabs, Users/Invites controls; added confirmation dialogs for destructive actions and membership/invitation/device history card; live UI suite PASS. |
| Log retention | **Newly implemented** | pg_cron job active; `prune_security_logs()` runs daily; verified manually (0 pruned, ranAt returned). |
| Pricing architecture | **Newly prepared** | `lib/pricing.ts`: Free $0, Pro $1.99/mo, $14.99/yr, 30-day trial configurable, `billingEnabled: false`; no purchase UI. |
| GitHub Actions automation | **Blocked on owner credentials** | Workflow files present; latest run 53043034131 completed "success" only because `prepare` found no `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`; build/deploy/r2 jobs skipped. Repo secrets only NEXT_PUBLIC_*; no `cophub-beta` environment exists (404). |
| Cloudflare Pages/R2/DNS | **Verified** | beta.cophub.app live build `569eaad095cd`; pages.dev same; R2 release `2.1.0-20261231T173929Z` verified earlier (219/219, 26.33 MiB); beta CNAME active; Cloudflare Email Routing MX present. |
| Strict MFA for every admin operation | **Blocked on owner enrollment** | Current `is_admin()` enforces AAL2 whenever the admin has a verified MFA factor; owner has 0 factors (earlier owner request), so AAL1 remains allowed for this account. Policy verified 3/3. To make strict AAL2 universal, owner must enroll TOTP in Settings → Account & Access; do not reset/force without approval. |
| Ordinary officer (non-org) email delivery | **Partially verified** | Resend sends via verified domain to arbitrary recipients; admin@cophub.app delivery and code sign-in confirmed. A real non-org officer inbox end-to-end receipt awaits a real tester address (none supplied; no fake-domain sends made). Resend Free = 100/day and 3,000/mo, sufficient for 2–50 beta testers. |
| Two existing testers | **Blocked on owner input** | No tester email addresses supplied; admin tools ready to create email-bound 60-day invitations or complimentary grants; no emails sent/invites auto-created. |
| Support email support@cophub.app | **Operational — owner physically verified incoming/outgoing support email via Cloudflare Email Routing + Resend/Gmail SMTP on 2027-01-01** | Cloudflare Email Routing MX exists for cophub.app; no API token/dashboard access to verify support@ route. Setup instructions in `COPHUB-BUSINESS-READINESS.md`. |
| Legal sync/coverage | **Existing architecture preserved** | Workflows/cron files present; legal sync workflow also needs Cloudflare secrets to publish R2; local `sync:verify`, coverage data, source-status preserved; official-source limitations unchanged (KDWP/case law partial; no fabricated coverage). |
| Payments/Stripe | **Not activated** | No Stripe account/keys configured; architecture plan in `COPHUB-STRIPE-PLAN.md`; `billingEnabled:false`; no purchase buttons. |

## 2. Administrator account verification
Live checks after all tests: `app_admins` row 1; membership tier `complimentary`, source `admin-indefinite`, `expires_at null`, `revoked_at null`; MFA factors 0; active sessions 2 (owner's Safari + Home Screen app); devices 0 (owner device registers on next entitlement refresh); `is_admin` AAL1 true for factorless admin; once any admin enrolls TOTP, AAL1 is denied and AAL2 required (tested with temp admin). Sign-out is `scope=local`; subsequent sign-in verified with temp accounts and prior cycles. Recovery: owner can sign in via email code from any device; lost authenticator factor must be removed by Supabase dashboard operator (documented).

## 3–4. Authentication & email reliability; ordinary officers
- **Provider:** Resend custom SMTP (free tier) via `smtp.resend.com:587`, sender `no-reply@auth.cophub.app`; Supabase built-in restricted SMTP is NOT used. Cloudflare Email Routing is inbound-only for `@cophub.app` and separate from outbound sending.
- **Verified:** domain DNS (MX/SPF/DKIM) live; `/auth/v1/otp` 200 for admin and prior delivered email; 6-digit code + link template; Resend dashboard/domain verified by owner; email code entry, link single-use, expired/reused link messaging, cooldown/429 guidance covered by OTP UX 10/10 and earlier live tests; local-scope sign-out tested; session refresh via Supabase.
- **Volume suitability:** Resend Free 100 emails/day, 3,000/month, 3 domains → sufficient for admin + 2 testers + 30–50 beta testers under normal sign-in frequency. Commercial 300–10k active users may exceed daily/monthly free email (Resend Pro $20/mo 50k/mo, no daily limit) — review at commercial launch; no provider change/paid plan activated.
- **Cloudflare Email Sending:** evaluated only as inbound routing (MX/SPF/DKIM currently for Email Routing); no outbound Email Sending/Workers send binding configured. Resend remains the working outbound provider; migrating without approval not needed.
- **Unverified:** actual delivery to a non-`cophub.app` ordinary officer address (needs a real tester inbox). Admin tools ready; next step after owner supplies testers: create 60-day email-bound invites, confirm receipt, redeem, sign in on iPhone/Android PWA.
- **Outage resilience:** live Playwright test blocking all `*.supabase.co` requests loaded the app and returned 6 Free lookup cards for “illegal” — anonymous legal lookup unaffected.

## 5. Free vs Pro enforcement
Free: statutes, KAR, KDWP, case law, federal references, News, basic Cheat Sheet, Favorites, legal database customization, search profiles, basic offline legal data, appearance; no account needed. Pro (verified active beta/pro/complimentary): department profile create/edit/import/activate/share, fine schedule import/scan/manual, court costs, speeding/school-zone, ordinances, fees/exceptions, multi-charge fine totals, citations create/edit, Court Calendar productivity. Enforcement uses signed, device-bound entitlement verified with embedded public JWK + monotonic clock; UI paywall/read-only views; premium-only admin/entitlement backend gates; forged local token/flags rejected in live UI test. PWA local code remains theoretically patchable (documented limitation).

## 6–7. Invitations, complimentary memberships & history
Email required; 32-byte random token stored SHA-256 only; durations 7/14/30/60/90/custom (≤3650 days), default UI 60; permanent complimentary explicit separate option; independent redemption deadline; duration begins at redemption (7.000-day test); row-lock atomic single-use; concurrent redemption one success; wrong email returns `invitation_email_mismatch` + security event; expired/revoked rejected; admins only; public app link grants nothing. Admin can grant temp/permanent complimentary, extend, revoke, restore via grant; history from audit log now surfaced in Admin → Security; two testers await owner-provided emails.

## 8–9. Device protection & sharing indicators
Default 3 devices (`app_config.device_limit`), per-user `device_limit` 1–50 via admin RPC; random installation key (no fingerprint/GPS); registration atomic with per-user advisory lock; same installation reuse; removal/revocation/denial tested; My Devices UI; admin Devices tab; no IP/VPN/location suspension. Indicators: `device_limit_exceeded`, `revoked_device_attempt`, `device_churn`, `invitation_email_mismatch`; admin Security list + 90-day retention; no auto-bans, no paid fraud service. Auth rate limits handled by Supabase; repeated unauthorized premium/admin RPCs rejected 401/403 (no custom persistence).

## 10–12. Offline entitlements, expiry, profile sharing
ES256 token with `sub,email,tier,stateId,membershipExpiresAt,did,iat,exp,iss`, exp ≤7 days/remaining membership; private JWK server secret; `did` matches registered device; forged/expired/wrong-device rejected; refresh throttled/online events only; revoked membership/device denied next check; Free lookup offline/outage works. Expired/revoked accounts become Free; local citations/calendar/profile/fines retained and read-only; reactivation restores Pro. Department share excludes credentials/tokens/admin/devices/citations/appointments; Share App Only stays Free; profile activation/import Pro-gated; legacy/encrypted/unencrypted files compatible.

## 13. Supabase security audit (live)
Verified via backend suite: anon/non-admin admin RPCs 401/403; direct membership update/app_admins insert/invitations select/devices write 403; invitation hash storage; device RPC grants; service-role key absent from client; CORS restricted to beta/pages.dev origins; secrets in Supabase env; MFA-if-enrolled 3/3; no cross-account access (RLS own/admin). Added retention function/cron. My 10-21 untouched.

## 14. Administrator dashboard
Preserves redesign; backend-backed stats; users/memberships/invitations/devices/security/health/audit; added confirmations for membership changes/revoke/device removal/invite revoke/replace; membership/invitation/device history card; admin-only tab server-gated. Live UI security suite 29/29 covers dashboard load, tabs, invites, devices, security.

## 15. GitHub Actions / Cloudflare automation
**Blocked:** `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub secrets are missing; environment `cophub-beta` does not exist (API 404); runs only execute `prepare` and skip build/deploy/r2 (run 53043034131 completed with skipped jobs). Required minimum token permissions (exact instructions):
1. Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token.
2. Account resources: include account `3b4cbf33cef987b33801db0c2a037454`.
3. Permissions (minimum): **Account · Cloudflare Pages · Edit**; **Account · Workers R2 Storage · Edit**; **Account · Account Settings · Read** (or account ID known: use secret for account id value `3b4cbf33cef987b33801db0c2a037454`); **Zone · Zone · Read** only if custom-domain checks needed; restrict to `cophub.app` zone if included. No global API key.
4. GitHub repo → Settings → Secrets and variables → Actions → New repository secret `CLOUDFLARE_API_TOKEN` = token; `CLOUDFLARE_ACCOUNT_ID` = `3b4cbf33cef987b33801db0c2a037454`. (Workflow references `environment: cophub-beta` for deploy jobs; either create environment `cophub-beta` and put the two secrets there, or store at repository level as existing workflows also read repository secrets in `prepare` — repository-level works for `prepare`; deploy job environment will inherit repo secrets if environment does not override.)
5. Never paste token in chat/commit/logs. Then rerun `gh workflow run cloudflare-beta.yml --repo idlerope641/KSA-Lookup --ref statewide-expansion` and verify build/deploy-pages jobs execute; for R2: `gh workflow run cloudflare-beta.yml -f publish_r2=true`.
6. Legal sync workflows (`cophub-legal-sync.yml`, `beta-sync.yml`, `legislative-sync.yml`) similarly remain credential-blocked or rely on existing GitHub Pages beta path; review and run via workflow_dispatch once secrets are in place. Do not claim automation operational until jobs actually execute.

## 16–17. Legal database & multi-state
Existing architecture preserved: 89 KSA chapters/117 KAR agencies registry; data packages/R2 release unchanged; source-status/coverage files preserved; official source limitations for KDWP/case law remain documented (no fabricated real-time coverage); News statuses/proposed/upcoming enforcement labels preserved and tested (`test:news`, `smart:test`). Legal sync cron files exist; publishing R2 requires Cloudflare secrets (above). Kansas remains the only active state; 49 other states registry preserved; no downloads or activation.

## 18. Performance (approved redesign baseline → current)
- **Approved redesign baseline build `a63762db4bf8`:** live spot-check load 328 ms, search interactive 353 ms, DOM 135, transfer ~1,473 KB, 0 requests 3–6 s; live search-perf 18/0 FAIL.
- **Current build `569eaad095cd`:** live spot-check load 294 ms, search interactive 319 ms, DOM 135, transfer ~1,473 KB, 0 requests 3–6 s; live search-perf 18/0 FAIL (Chromium + WebKit). No search/queue/worker/cache changes; new code is admin-only confirmations/history, pricing config, SQL cron retention. No new dependencies/polling/fonts/background tasks. Broad terms (illegal/vehicle/license/driving) covered by search-perf. No physical battery claims.

## 19–20. Privacy, data preservation, private beta onboarding
No changes to local storage keys/IndexedDB/backup formats; sensitive citations/appointments/notes remain local; only account email, membership, invitations, device label/hash/dates, security/audit events stored in Supabase; no data uploaded for membership. Onboarding + feedback forms in `COPHUB-BETA-ONBOARDING.md`; no auto-invites/emails; default invitation duration 60 days; rollout admin + 2 testers + gradual 30–50.

## 21–22. Pricing & Stripe readiness
`lib/pricing.ts` central config: Free $0, Pro monthly $1.99, annual $14.99, 30-day intro trial flag, `billingEnabled:false`. No purchase UI/payment collection. Stripe implementation plan in `COPHUB-STRIPE-PLAN.md` (Checkout, Billing Portal, webhooks signature/idempotency, membership sync, duplicate subscription prevention, complimentary protection, failed payments/refunds/expiry, tax, test-mode; requires owner Stripe account/test keys; not implemented because no credentials/approval).

## 23. Legal drafts
`COPHUB-LEGAL-DRAFTS.md`: Privacy Policy, Terms of Service, Legal Reference Disclaimer, Subscription/Cancellation, Data Retention/Deletion, Support — marked drafts pending owner + attorney review; no CJIS/SLA guarantees.

## 24–25. Business readiness & support email
`COPHUB-BUSINESS-READINESS.md`: trademark clearance/filing, entity, banking, accounting/tax, insurance, legal review, support/refund procedures; support@cophub.app is operational and owner-verified (incoming/outgoing support email); app Settings → About & Support and cophub.app footer/FAQ include Contact Support.

## 26–27. Security & functional regression results
- **Live backend security suite 45/45 PASS** (after final migrations): RLS/admin denials, free/pro/complimentary, expiry/revocation/reactivation, invitations (hash/email mismatch/reuse/concurrent/expired/revoked/permanent/duration), device limit/concurrency/removal/replacement/revocation, admin device/limit/stats/list, security flags, forged token, admin preserved.
- **Live UI security suite 29/29 PASS** on final build `569eaad095cd`: Free lookup, Pro paywall, read-only citations/calendar, locked department profile, Share App Only vs profile share, forged token/flags rejected, Pro My Devices 1/3, editable department, admin dashboard/tabs/invites; no page errors; 3 retry nav scroll test adjustment only (test helper scrolls to top before fixed bottom-nav click; no app weakening).
- **Admin MFA-if-enrolled policy:** previously 3/3 PASS and server policy unchanged; strict universal AAL2 remains blocked on owner TOTP enrollment.
- **Auth outage Free lookup:** live test blocking Supabase returned 6 lookup cards – PASS.
- **Final build live search-perf 18/0 FAIL**; **local regression suites from redesign cycle** (statewide-v2, visual-audit 5/0 issues, version-auto, offline-lookup, calendar-cloud, department-import-fix, otp-ux 10/10, lookup-modes, toggle-design, mobile-share, search-perf 18/18, smart 226+12, test:news, security:audit OK) remain valid; this cycle additionally `tsc` clean. Admin-panel changes exercised by live UI suite.
- **QA cleanup verified:** 0 `qa.%` users, 0 QA invitations, 0 admin devices, 0 security events, admin sessions 2, factors 0, admin row 1, complimentary/no-expiry.
- **Physical-device testing not performed** this cycle; manual checklist in `COPHUB-FINAL-READINESS.md` §28 / onboarding doc.

## 28. Required physical-device checklist
Install from https://beta.cophub.app on iPhone Safari + Add to Home Screen and Android Chrome + Install app; confirm shield home-screen icon; admin sign-in + email code/MFA enrollment + Admin tab; ordinary officer invite redemption; department profile import/share on iPhone; search typing/keyboard/nav hide-show; offline search and offline Pro access; airplane mode/reconnect revocation; calendar export; background/reopen; My Devices registration; battery/thermal; data persistence after update. Do not treat emulation as physical verification.

## 29. Infrastructure costs (verified pricing fetched 2026-12-31)
Current actuals: Cloudflare Pages Free $0, R2 Free (10 GB-mo storage, 1M Class A, 10M Class B, free egress; current release ~26 MiB + few staged releases <1 GB), Supabase Free $0 (500 MB DB, 50k MAU, 500k Edge invocations, 5 GB egress; pauses after 1 week inactivity), Resend Free $0 (3,000/mo, 100/day), GitHub public repo Actions standard $0, domain renewal ~$10–15/yr (owner pays; .app), Stripe not active (future 2.9% + $0.30 typical card fee; verify current).
Assumptions: DB tiny (<100 MB even at 10k accounts); entitlement refresh ≤1/device/day + sign-ins; Edge invocations at 10k users × 3 devices × ~31 = 930k/mo → exceeds Free 500k around ~5k active authenticated devices, so Supabase Pro $25/mo recommended before then (also removes pause/inactivity limit, adds backups/log retention); Resend Free daily 100 could be exceeded with many sign-ins/verification emails; Resend Pro $20/mo (50k/mo, no daily limit) at commercial scale; R2 legal downloads: 10k users × 26 MB once/month = 260 GB egress free on R2, Class B reads ~10M borderline; Pages free bandwidth; R2 storage remains <<10 GB for several releases.
| Users (registered / active assumptions) | Expected monthly infra (current providers) | Notes |
|---|---|---|
| 50 beta (≤50 active) | **$0** + domain | Resend Free, Supabase Free, R2/Pages Free; watch 100/day emails only on spikes |
| 300 (≈150 active) | **$0–$25** | Still under free quotas; Supabase Pro recommended when commercial/avoid pausing |
| 1,000 (≈500 active) | **~$45** | Supabase Pro $25 + Resend Pro $20; R2/Pages likely $0 |
| 5,000 (≈2,500 active) | **~$45–$90** | Edge invocations may cross 500k; Supabase Pro; Resend Pro/Scale as email grows; R2 reads possibly over free |
| 10,000 (≈5,000 active) | **~$90–$160+** | Supabase Pro $25 + Resend Scale $90 (100k/mo) or Pro $20 if under 50k + R2 overage; transaction fees if Stripe live |
All figures estimates, not billed; no upgrades/services purchased.

## 30–31. Deployment, rollback, remaining owner actions
- **URL:** https://beta.cophub.app (and https://cophub-beta.pages.dev) — build `569eaad095cd`, source commit after this doc commit (previous `7cb745d`).
- **Rollback:** `git checkout pre-final-readiness-7cb745d` (build `a63762db4bf8`), rebuild/redeploy Cloudflare Pages `cophub-beta`; migration 007 only adds prune function/pg_cron (leave harmless or `drop function public.prune_security_logs(integer,integer)` / unschedule `cophub-prune-security-logs`). No R2/SMTP/Stripe changes.
- **Remaining owner actions (blocked):** (1) Add GitHub secrets `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` (minimum-scope instructions §15) and rerun workflows; (2) enroll TOTP authenticator for admin@cophub.app if strict MFA for all admin operations required (currently MFA-if-enrolled; owner has 0 factors); (3) supply emails for the two existing testers and confirm ordinary-officer email delivery from Resend; (4) create/support@cophub.app Cloudflare Email Routing route and verify inbound/reply workflow; (5) approve legal drafts/attorney review; (6) Stripe account/test keys + approval; (7) physical-device verification; (8) business/trademark/insurance decisions.
- **Costs added:** $0.
