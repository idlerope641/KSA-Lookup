# Nationwide Infrastructure, Administration and Court Calendar — Setup & Status

> **CopHub update (2026-12-31):** user-facing branding is now **CopHub™** (Version 2.1.0 Beta). Cloudflare Pages project **`cophub-beta`**, R2 bucket **`cophub-legal-beta`**, Supabase project **`CopHub`**, beta domain **https://beta.cophub.app**. See **`COPHUB-DEPLOYMENT.md`** for the current authoritative runbook and manual actions. Where this older document mentions `cophub-beta` / `ksa-lookup-legal-*` / `cophub` project, those names are superseded by the CopHub names; internal IndexedDB/backup compatibility namespaces remain `ksa`.

**As of:** 2026-12-31 UTC  
**Status:** local implementation, packaging and tests completed. **Actual Cloudflare Pages / R2 and Supabase provisioning is NOT completed** because no Cloudflare or Supabase authenticated session, token or account access exists in this environment. Nothing in this document should be read as a claim that those services are live. This cycle made **no production changes**.

## 1. What is implemented and verified locally

| Area | Status | Evidence |
|---|---|---|
| Court Calendar (local IndexedDB, month/week, add/edit/delete, recurring series + per-occurrence override/cancel, completed tracking, searchable history, citation links, .ics export with privacy defaults, reminder metadata) | **Implemented and tested** | `lib/calendar.ts`, `app/court-calendar.tsx`, `app/globals.css`; `scripts/infra/test-core.cjs` 32/32; `selftest/embed/calendar-cloud-test.cjs` 64/64 (Android Chromium + iPhone WebKit emulation). |
| Court Calendar backup + origin migration | **Implemented and tested** | `lib/personal-backup.ts`, `lib/citations-backup.ts`; backup v2 envelope stays compatible, includes appointments, draft, department/fines/legal/news preferences; import merges records and never overwrites existing preferences. Tested in `calendar-cloud-test.cjs`. |
| Multi-state registry (50 states, only Kansas operational, no fabricated coverage) | **Implemented and tested** | `lib/states/registry.ts`; 50 configs, only `ks` active; calendar DB names include environment + state. `test-core.cjs`. |
| Supabase schema, RLS, atomic invitation redemption, admin RPCs, audit log, state activation guard | **SQL written; NOT applied to a live project** | `supabase/migrations/202612310001_ksa_lookup_init.sql`. Security logic requires live Supabase/Postgres verification. |
| Optional accounts, email-code sign-in, invitation redemption, membership display, signed offline entitlement verification | **Client/Edge Function written and mock-tested; NOT live** | `lib/cloud.ts`, `app/account-settings.tsx`, `supabase/functions/entitlement-token/index.ts`, `lib/entitlement.ts`; mock server UI test 19/19; ECDSA token tests in `test-core.cjs`. |
| Admin tab + dashboard (summary, invitations, users/access, states, health) | **UI/RPCs written and mock-tested; hidden unless server-verified admin** | `app/admin-panel.tsx`; mock-cloud test verifies admin tab only after `is_admin` RPC, invitation link generation, complimentary indefinite/revoke RPC payloads, state lock, health; unsigned local flags do not reveal Admin. |
| Cloudflare Pages config, security headers, redirects, GitHub workflow | **Configured; NOT deployed** | `wrangler.jsonc`, `public/_headers`, `public/_redirects`, `.github/workflows/cloudflare-beta.yml`; no `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID` secrets exist. |
| R2 legal package set, content-addressed manifest, atomic upload plan, rollback pointer | **Packaged and verified locally; NOT uploaded** | `scripts/infra/package-r2.mjs`, `scripts/infra/test-r2-package.mjs` 23/23; latest local release `2.0.0-20261231T164825Z`: **219 packages, 26.33 MiB compressed** from 39.22 MiB source. |
| GitHub Pages beta | **Preserved; unchanged by this cycle** | Still version `a329fbb0c7ef` (Version 2.0.0 Beta) at https://idlerope641.github.io/KSA-Lookup-Beta/ . New features are not deployed there. |
| Production KSA Lookup | **Not modified by this cycle** | Production serves the prior interface; previous independent scheduled bot movement is recorded in `STATEWIDE-PROGRESS.md`. |
| My 10-21 | **Not accessed or modified** | No credentials/config for it were present; separate Supabase project required. |

### Explicitly not done / blocked

- No Cloudflare account login, API token, account ID, Pages project, R2 bucket, public R2 URL, CORS/lifecycle rule or billing configuration exists in this environment.
- No Supabase CLI/session/token exists; the separate `cophub` project was **not created**; the migration and Edge Function were **not applied/deployed**; no administrator account was created or confirmed.
- No live authentication emails were sent; Supabase email delivery limits/reliability were **not verified**.
- No real Apple Calendar, Google Calendar or Outlook import was tested on a physical platform; only `.ics` file generation/validation and emulated downloads/share were tested.
- No legal package was uploaded to R2; `data/r2-package-report.json` records `upload.performed=false`.

---

## 2. Required manual actions (in order)

### Step A — Cloudflare account and credentials

1. Sign in to (or create) one Cloudflare account for the future multi-state app. **Cloudflare R2 requires a payment method on file even when usage stays inside the free tier.** Enabling R2 therefore needs your explicit approval; do not add a card or enable R2 until you approve that step. Cloudflare Pages itself is on the free plan.
2. Create a narrowly scoped API token (My Profile → API Tokens) with **Cloudflare Pages: Edit** for the account and **R2: Edit** only if/when you approve R2 publication. Copy the Account ID from the dashboard.
3. Add GitHub Actions secrets to `idlerope641/KSA-Lookup` (Settings → Secrets and variables → Actions):
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `NEXT_PUBLIC_SUPABASE_URL` (after Step B)
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public anon key only)
   - `NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK` (public JWK JSON only)
4. Create the Pages project (one time) with Direct Upload or Git integration:
   `wrangler pages project create cophub-beta --production-branch beta`
5. Run the **Cloudflare Beta (Pages + R2)** workflow manually (`workflow_dispatch`) or push to `statewide-expansion` after secrets are present. The workflow builds with `NEXT_PUBLIC_BASE_PATH=""`, `NEXT_PUBLIC_APP_ENV=beta`, `NEXT_PUBLIC_DEPLOY_TARGET=cloudflare-beta`, checks `out/version.json` beta metadata, runs `security:audit` + `sync:verify`, packages R2, deploys Pages, and verifies `<deployment-url>/version.json`.
6. The actual beta URL will be printed by the workflow (`https://<deployment>.<project>.pages.dev`); the stable project URL is expected to be `https://beta.cophub.app` — **confirm from the Cloudflare dashboard/workflow output rather than assuming it**.

### Step B — Separate Supabase project (existing account)

1. In the existing Supabase account/organization (currently hosting My 10-21), inspect the plan and active-project allowance. Official Free pricing checked 2026-12-31: **$0/month, 500 MB database, 50,000 MAU, 5 GB egress, 1 GB storage, 500,000 Edge Function invocations, limit of 2 active projects, paused after 1 week of inactivity**. With My 10-21 as one active project, a second `cophub` project should fit on Free; do not upgrade the plan or modify My 10-21.
2. Create a **new, separate project named `cophub` (display name CopHub)** in the same organization. Do not reuse My 10-21's project/keys/database.
3. Install/link Supabase CLI locally (`supabase login`, `supabase link --project-ref <cophub-ref>`), then apply the migration:
   `supabase db push` (applies `supabase/migrations/202612310001_ksa_lookup_init.sql`).
4. Set project secrets:
   - Generate an ECDSA P-256 key pair locally; put the **private JWK** in Supabase Edge Function secret `ENTITLEMENT_SIGNING_JWK` (never in the repo or frontend).
   - Put the **public JWK** JSON in GitHub secret `NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK` and, if needed, a local `.env.local` for builds.
   - Configure `ALLOWED_ORIGIN` (the exact Cloudflare beta origin) for the Edge Function.
5. Deploy the Edge Function: `supabase functions deploy entitlement-token`.
6. Configure Auth: Site URL = the actual Cloudflare beta URL; add redirect URLs; verify email delivery limits. Built-in Supabase email is rate-limited; before recruiting testers, configure custom SMTP (may require a separate email provider/plan; get approval before any cost) and verify delivery.
7. Create the initial administrator account **manually**:
   - Sign in once with the intended admin email (email-code/OAuth) through Supabase Auth (or create the user in the dashboard) and confirm the email.
   - Copy the auth user UUID and run: `insert into public.app_admins(user_id, email) values ('<uuid>', '<admin email>');`
   - Never grant admin to the first registered user automatically; no hardcoded admin credentials exist.
8. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in GitHub secrets and re-run the Cloudflare Beta build. The anon key is public by design; the service-role key must never be added to frontend/build variables.

### Step C — R2 bucket (only after billing-method approval)

1. Create bucket `cophub-legal-beta` (future production: separate `ksa-lookup-legal-production`, not now). Keep staging/unpublished objects private; enable public access only for verified public legal objects (or serve through a scoped Worker/custom domain later).
2. Run `node scripts/infra/package-r2.mjs --env beta --upload --bucket cophub-legal-beta` with `wrangler` authenticated, or use the workflow's `publish_r2` input. Packages upload first, then the release manifest, then `manifests/current.json` last. A failed upload never activates a partial release; old content-addressed objects are immutable for rollback.
3. Add lifecycle/cleanup for abandoned `staging/` prefixes and configure R2 usage/billing alerts in the Cloudflare dashboard. **These dashboard rules are not yet configured** (no bucket exists); billing alerts are notifications, not hard spending caps.
4. Set `NEXT_PUBLIC_R2_PUBLIC_BASE_URL` (or a future custom domain) so System Health can read `manifests/current.json`. Do not expose R2 write credentials to the frontend.
5. CORS: only the Cloudflare beta origin (and later the approved custom domain) needs read access to the public package/manifest paths.

---

## 3. Architecture implemented

### Frontend
- `lib/calendar.ts`: environment+state-scoped IndexedDB (`ksa-lookup-calendar-<env>-<state>`), strict appointment validation, recurrence expansion (weekly/biweekly/monthly, monthly day clamping, leap years), override/split logic, iCalendar generator (CRLF, folded lines, VTIMEZONE, RRULE, EXDATE, RECURRENCE-ID, VALARM, escaping against property injection). Calendar data is never sent to R2/Supabase.
- `app/court-calendar.tsx`: accessible month/week UI, appointment create/edit/delete/reschedule/cancel/complete, linked citations (multi-select, missing-citation chip), searchable history, export dialog with privacy defaults + one-way sync acknowledgment, local-only storage note.
- Calendar is under the existing **Citations** tab as a compact `Citations | Court Calendar` segmented control, so the four ordinary main tabs stay `Lookup | Cheat sheet | Citations | News`; an `Admin` tab is appended only after server-verified admin status.
- `lib/states/registry.ts`: all 50 states; Kansas active; every other state placeholder with empty official sources, no fabricated coverage and `canActivateState() === false`. `lib/app-env.ts` environment isolation remains.
- `lib/cloud.ts` + `lib/entitlement.ts`: optional Supabase REST/Auth client; anonymous legal reference never calls it. Offline premium display requires an ES256-signed entitlement token verified with the embedded public JWK; unsigned localStorage flags are never accepted. Verified token is cached; remote revocation/extension applies on reconnect/refresh (documented limitation).
- `app/account-settings.tsx`: optional email sign-in code, invitation redemption, membership status, offline token state; no mandatory registration prompts during lookup/onboarding.
- `app/admin-panel.tsx`: compact iOS-style admin tabs Summary / Invites / Users / States / Health; invitation one-time link with Share/Copy, grouped pending/redeemed/expired/revoked, replace/reissue/revoke, user tier/deadline actions, state lock, audit log.
- `lib/personal-backup.ts`: encrypted migration extras (appointments, citation draft, department/fines/legal/news/preferences/onboarding). Import validates appointments before writing, merges citations/appointments, preserves existing preferences, and restores missing preferences; page state updates without reload via `ksa-personal-restored`.

### Backend (SQL prepared, pending deployment)
- `supabase/migrations/202612310001_ksa_lookup_init.sql`: `app_admins`, `profiles`, `memberships`, `invitations`, `audit_log`, `app_config`, `state_settings`; RLS on all tables; admin-only invitation access; security-definer functions `admin_create_invitation`, `admin_regenerate_invitation`, `admin_revoke_invitation`, `redeem_invitation` (single atomic UPDATE, SHA-256 token hash only), `admin_set_membership`, `admin_extend_membership`, `admin_revoke_membership`, `admin_set_state`, `admin_stats`; trigger `handle_new_user` creates Free profile/membership only; trigger blocks enabling any non-KS state or non-active state; `is_admin()` checks `auth.uid()` server-side.
- Membership tiers: `free`, `beta`, `pro`, `complimentary`. Beta/complimentary durations: 7/14/30/60(default)/90/custom days; complimentary indefinite = `access_days`/`expires_at` null; revocation returns account to Free without touching local data. Membership architecture is Stripe-ready (separate payment from entitlement) but no Stripe/billing is implemented or activated.
- Invitation tokens: 32 random bytes, base64url, only SHA-256 hash stored; returned once from RPC; replacement-link workflow regenerates hash; no plaintext recovery.

### Cloudflare / R2
- `wrangler.jsonc`: project `cophub-beta`, output `./out`, env beta, bucket `cophub-legal-beta`; production name not configured here.
- `public/_headers`: security headers/CSP for Pages (allows self + Supabase connect; no third-party scripts/analytics; camera self only for explicit fine-schedule photo capture, microphone/geolocation/payment disabled) and cache rules.
- `public/_redirects`: `/invite/*` and `/admin/*` fall back to app shell; invitation UX uses `?invite=<token>` which works on both origins. Tokens are not sent to analytics/referrers (`Referrer-Policy: strict-origin-when-cross-origin`); no query logging is done by the app.
- `scripts/infra/package-r2.mjs`: packages only public legal data into content-addressed gzip objects, verifies every staged object's SHA-256, writes release manifest + previous/current pointers, keeps local manifests (retention default 3), produces `dist-r2/upload-plan.json` with `manifests/current.json` last. Upload is not performed without Wrangler auth.
- R2 conceptual layout implemented: `states/ks/statutes/chapters/`, `states/ks/regulations/agencies/`, `states/ks/wildlife/`, `states/ks/case-law/`, `states/ks/news/`, `states/ks/references/`, `states/ks/search-indexes/`, `states/ks/manifests/`, `shared/federal/`; release objects live under `releases/<releaseId>/`.

### Nationwide content notes
- Kansas remains the only state with legal data. No statutes/regulations/case law/wildlife/coverage were created for any other state.
- Existing Kansas data is unchanged: 89 K.S.A. chapters / 45,013 unique records, 117 K.A.R. agencies / 18,934 policies, 19 KDWP docs, 70 case-law decisions, 28 federal references, 1,610 legal references; audit OK.
- `lib/states/registry.ts` search index path is `states/ks/search-indexes/` and `lib/search` still uses the active Kansas module; future state adapters must supply their own module, index and sync. No new state ingestion was added.
- Kansas state-specific assumptions remaining: UI branding "KSA Lookup", "Kansas" labels in some legal-source text, local sync scripts under `scripts/sync`, and legal DB file layout. The reusable framework pieces (calendar, registry, accounts, admin, backup, theme) are separated; a full state-module extraction for a second state is future work and was not implemented.

---

## 4. R2 cost and size measurements (verified official pricing 2026-12-31)

Sources checked: https://developers.cloudflare.com/r2/pricing/ (page updated 2026-12-30), https://developers.cloudflare.com/pages/platform/limits/ (updated 2026-11-28), https://supabase.com/pricing.

**R2 standard free tier:** 10 GB-month storage, 1M Class A ops/month, 10M Class B ops/month, egress free. Standard storage list price changes to **$0.0185/GB-month for new PAYG subscriptions on/after 2027-01-01** (existing PAYG keeps $0.015 until 2027-03-15). Class A $4.50/million; Class B $0.36/million; billing rounds usage up to the next billing unit. Infrequent Access is not used (has retrieval fees and no free tier).

### Measured Kansas data (local, verified)
| Metric | Value |
|---|---|
| R2 package set | **219 packages**, 11 groups |
| Compressed package bytes | **27,608,299 bytes = 26.33 MiB** |
| Source bytes packaged | 41,122,691 bytes = 39.22 MiB |
| Largest package | `smart-index.json.gz` ≈ 1.14 MiB (compressed from 6.71 MiB) |
| K.S.A. chapter packages | 89 packages, 15.10 MiB |
| K.A.R. agency packages | 117 packages, 8.43 MiB |
| Full-repository app/build artifacts | `out/` 275 files; Pages free limit is 20,000 files and 25 MiB per asset; largest runtime asset ≈ 7.0 MiB raw `smart-index.json` (within 25 MiB). `public+data+out` ≈ 164 MiB includes source data, duplicated caches and tests — not all deployed. |
| Typical full Kansas legal download | ≈ 26.3 MiB (219 gzip objects) |
| Search index only | ≈ 1.14 MiB gzip |
| Legal update (all packages re-uploaded) | ≈ 26.3 MiB / 219 Class A puts; changed-only updates would be smaller but the current upload script uploads the full release set |

### Estimated R2 monthly cost at 26.3 MiB/state-release (linear estimate; actual compression varies)
Assume one current release and one retained rollback release (~52.7 MiB per state); more releases increase storage linearly. Estimate excludes other Cloudflare services and taxes; rounded billing units may add up to one unit.

| Scenario | Est. storage (2 releases) | Storage beyond 10 GB free | Storage $/month | Notes |
|---|---:|---:|---:|---|
| Kansas only | 0.05 GiB | 0 | $0.00 | Well within free tier |
| 5 states | 0.26 GiB | 0 | $0.00 | Linear estimate |
| 10 states | 0.51 GiB | 0 | $0.00 | |
| 25 states | 1.29 GiB | 0 | $0.00 | |
| 50 states | 2.57 GiB | 0 | $0.00 | Also below 10 GB with ~19 retained releases |

Request-cost scenarios for Kansas full downloads (219 Class B GETs per full download; CDN caching not assumed):
| Monthly downloads | Class B GETs | Over 10M free | Class B $/month |
|---|---:|---:|---:|
| 1,000 | 219,000 | 0 | $0.00 |
| 10,000 | 2.19M | 0 | $0.00 |
| 50,000 | 10.95M | 0.95M | ≈$0.34 |
| 100,000 | 21.9M | 11.9M | ≈$4.28 |

Class A: a full daily re-upload is 219 puts × 30 ≈ 6,570/month, far below 1M free. Incremental updates and caching are recommended to stay in free allowances. **Do not assume unlimited free operation.**

### Storage-scenario R2 bill estimate (Standard, all data stored, new 2027 rate)
| Stored | Billable after 10 GB | Storage $/month (2027 PAYG rate) |
|---:|---:|---:|
| 10 GB | 0 | $0.00 |
| 20 GB | 10 GB | $0.19 (rounded from $0.185) |
| 50 GB | 40 GB | $0.74 |
| 100 GB | 90 GB | $1.67 (rounded from $1.665) |
| 500 GB | 490 GB | $9.07 (rounded from $9.065) |

These are storage-only estimates; request charges are separate and depend on usage. Existing pre-2027 PAYG accounts use $0.015/GB-month until 2027-03-15.

### Other provider limits / estimated costs (all currently $0; nothing activated)
- **Cloudflare Pages Free:** 500 builds/month, 1 concurrent build, 20,000 files, 25 MiB per asset, 100 custom domains, 100 projects/account, `_headers`/`_redirects` limits; no cost. Build/deploy is done by GitHub Actions direct upload rather than Pages Git builds, so Pages build quota is not consumed.
- **Cloudflare R2:** requires a payment method on file; free tier as above; user approval required before enabling.
- **Supabase Free:** $0/month, 500 MB DB, 50,000 MAU, 5 GB egress, 1 GB file storage, 500k Edge Function invocations, 2 active projects, paused after 1 week inactivity. Pro $25/month (100k MAU etc.) would be needed if any free limit is exceeded or pausing is unacceptable — not authorized. Built-in auth email delivery limits/reliability need verification; custom SMTP may have separate provider terms/costs (not configured).
- **GitHub:** existing repository/Actions; public repo standard runners expected within free allowance; no paid add-ons.
- **Stripe:** not created; no billing/payment collection. Future subscription architecture only.
- **External AI / paid OCR / paid APIs / analytics / ads / servers / Vercel:** none added.
- **Court Calendar:** local IndexedDB + standards-based `.ics` files; no server or per-export cost. Browser notifications are not scheduled by KSA Lookup; reminder alarms rely on the imported calendar app.

User-count scenarios: 100, 1,000, 10,000 and 50,000 registered accounts are expected to fit Supabase Free's 500 MB DB / 50k MAU (rows are tiny: profiles, memberships, invitations, audit log) and R2 free request allowances under typical usage; 100,000+ MAU would exceed Supabase Free MAU and require Pro ($25/month base) or another approved plan. Anonymous lookup users consume only static Pages/R2 bandwidth, are not tracked, and cannot be counted by the admin dashboard. These are estimates, not guarantees.

---

## 5. Migration procedure (GitHub Pages → Cloudflare Pages origin)

Browser storage is origin-scoped, so data does not move automatically. The existing encrypted backup is now the migration file:

1. On the old origin (GitHub Pages beta `https://idlerope641.github.io/KSA-Lookup-Beta/`): Settings → **Citation Backup** → **Export Citations** with a strong password. File `ksa-citations-beta-YYYY-MM-DD.ksa-backup` contains citations, court appointments, citation draft, department profile, fine schedule, legal/news preferences, appearance settings and onboarding marker, encrypted locally (AES-GCM/PBKDF2). Save it locally; do not upload it to R2 or any server.
2. On the Cloudflare beta origin: Settings → **Citation Backup** → **Import Citations**, choose the file, enter the password, **Decrypt & import**. Records and appointments merge by id/updatedAt (newer updates win); existing preferences on the new origin are preserved, missing preferences are restored; department/fine/news/appearance state updates without a reload.
3. Verify citation/draft/favorite/appointment counts, department/fine schedules, preferences, and onboarding. If a backup is corrupted/wrong-password, nothing is written. Legal database offline downloads are not transferred; download the needed packages again (or keep bundled packages).
4. Users with no existing personal data can skip migration and start fresh. Local sensitive files must not be placed in public R2 storage. The old deployment stays operational until you explicitly approve retirement.

---

## 6. Performance and testing evidence (this cycle)

- `npx tsc --noEmit`: clean.
- `next build` static export: completed (beta GitHub Pages variant; cloud-enabled mock variant also built).
- `scripts/infra/test-core.cjs`: **32/32** — recurrence/leap/DST-safe date math, monthly clamp, cancellation exceptions, override move, split series, ICS syntax/injection escaping/stable UID/privacy, appointment validation, 50-state registry/only-Kansas operational/DB isolation, ECDSA entitlement sign/verify/tamper/wrong-key/expiry, backup extras + legacy compatibility.
- `scripts/infra/test-r2-package.mjs`: **23/23** — 219 packages, SHA-256 integrity, gzip, allowed public groups, no private sources, atomic current-last upload plan, current manifest pointer, measured size checks.
- `selftest/embed/calendar-cloud-test.cjs`: **64/64** (Android Chromium + iPhone WebKit emulation) — four ordinary tabs, Admin hidden for anonymous, anonymous lookup, calendar create/persist after reload, recurring series, week view, export privacy defaults + acknowledgment + ICS content, citation link prefill + chip back-navigation, history search, optional Account section, encrypted backup with counts, migration into fresh context restoring citations/appointments/preferences while preserving existing preference, no overflow, no page errors.
- `selftest/embed/cloud-admin-mock-test.cjs`: **19/19** against a local mock HTTP server — invitation link opens Account & Access, anonymous cannot redeem before sign-in, officer email-code sign-in + Beta tier + no Admin, redeem_invitation RPC payload, admin sign-in + Admin tab only after `is_admin`, dashboard counts/anonymous note, create invitation one-time link + RPC payload, groups, registered-user access actions (complimentary indefinite/revoke RPC payloads), State Management lock, System Health fields, cached signed token, unsigned local flags do not reveal Admin, no runtime errors. **This is a mock, not a live Supabase test.**
- Regression suites re-run on the normal beta build: `statewide-v2-test.cjs` passed; `lookup-modes-test.cjs` passed; `version-auto-test.cjs` passed; `toggle-design-test.cjs` 205/205; `mobile-share-test.cjs` passed; `visual-audit.cjs` 5 profiles 0 issues; `offline-lookup-test.cjs` passed; `kar-news-test.cjs` passed; `security:audit` OK (275 built files); `sync:verify` OK; `audit:coverage` **COVERAGE AUDIT OK**.
- Legacy `citation-v2-test.cjs` was not updated because it targets a pre-existing obsolete nav selector (`header + div button`); its coverage is superseded by the active citation/calendar/backup tests above. Recorded as a harness limitation, not a product failure.

### Court Calendar performance notes
- Rendering and recurrence expansion are local in-memory Date/UTC arithmetic; no network calls are made by calendar UI or exports. Visible lists are bounded (30 upcoming, 50 search results, 8 upcoming in panel). A deep multi-year recurrence guard caps expansion; benchmarks for calendar opening were not separately instrumented (functional timing in browser tests only). No performance regression to existing Lookup search was introduced: search code was unchanged this cycle; previous benchmarks remain in `benchmarks/` and `STATEWIDE-PERFORMANCE.md`.

---

## 7. Remaining limitations and manual verification

### Court Calendar / ICS
- `.ics` compatibility is verified at file-format level only. Actual imports into Apple Calendar, Google Calendar and Outlook must be tested on real devices/apps; import behavior varies by browser and OS.
- Reminder metadata uses standard `VALARM` DISPLAY triggers; KSA Lookup does not run background notifications or a push server. The calendar app decides whether/how to alert after import.
- Calendar dates are officer-entered; the app is not an official court scheduling system. Rescheduled/deleted events in KSA Lookup do not update already-imported external calendar events (one-way snapshot; warned in UI).
- Offline entitlement: signed tokens allow bounded offline verification; remote revocation cannot be instantaneous while fully disconnected, and fully client-side features cannot be made entirely tamper-proof. Existing citations/appointments stay accessible regardless of membership status.
- Existing appointments: none existed before this feature; future data is stored in a new environment+state IndexedDB and included in backups.

### Cloudflare/Supabase (blocked until credentials)
- No live R2 upload, Pages deployment, Supabase migration/Edge Function deploy, admin account, real email delivery, RLS bypass testing against a real project, or Cloudflare WAF/security-header verification has been performed.
- R2 billing method approval, bucket creation, CORS, lifecycle/cleanup rules, public-access configuration and billing/usage alerts are outstanding.
- The dedicated Supabase project may hit the Free-plan 2-active-project limit if the existing account already has two active projects; inspect the account before creating. Free projects pause after 1 week of inactivity, which would interrupt optional accounts (anonymous legal lookup remains unaffected).
- No live billing or Stripe integration exists; no production paywall exists.

### Physical-device checklist (required)
1. Open the actual Cloudflare beta URL on physical iPhone Safari and Android Chrome; verify Version 2.0.0 + Beta badge, build/date, Auto light/dark with system changes, no overflow, 15px/600 single-line nav, News badge spacing.
2. Court Calendar: create/edit/delete/reschedule standalone and recurring appointments, cancel one occurrence, mark completed, reload/airplane mode, verify searchable history and linked citations; **import an exported `.ics` into real Apple Calendar, Google Calendar and Outlook** and confirm event times/time zone (America/Chicago) and alarm behavior.
3. Export from GitHub Pages beta and import into Cloudflare beta on physical devices; verify citation/draft/favorite/appointment/department/fine/preference/onboarding preservation; confirm corrupted/wrong-password backups change nothing.
4. Optional accounts: request email code, verify delivery (and rate limits), redeem 60-day beta + complimentary indefinite invitation links, confirm temporary expiry moves to Free, admin extends/revokes, and premium lifetime is retained across reinstall/sign-out appropriately; confirm anonymous lookup and local records still work when Supabase is unreachable.
5. Admin: sign in with the confirmed admin account, verify Admin tab appears only there; confirm a normal account and tampered localStorage cannot access admin views; test direct Supabase REST/RPC calls with the anon key are rejected by RLS/security-definer checks.
6. Cloudflare: verify HTTPS/security headers/CSP, PWA installability, Pages deployment URLs, R2 manifest/package access controls, interrupted download behavior and rollback pointer.

---

## 8. Rollback

- Source baseline before this cycle: `a399ec5` on `statewide-expansion` (this cycle's feature/docs commit follows it).
- GitHub Pages beta remains at `a329fbb0c7ef` / deploy `fbddbc0`; no new GitHub Pages beta deployment was made this cycle.
- Cloudflare: no live deployment exists yet. When deployed, rollback = redeploy the prior Pages deployment from the Cloudflare dashboard or `wrangler pages deployments`; R2 rollback = repoint `manifests/current.json` to the prior release manifest (objects are content-addressed and never overwritten) or re-run upload with an older release; local package prior pointer is `dist-r2/manifests/previous.json`.
- Supabase: migration is additive (`create table if not exists`), so rollback requires restoring the database backup/point-in-time if available or dropping only the new KSA Lookup project objects; never touch My 10-21.
- Production: untouched by this cycle; production rollback remains the prior production workflow/history in `STATEWIDE-PROGRESS.md`.

## 9. Future custom domain strategy

All backend/config values are centralized in `next.config.ts` env (`NEXT_PUBLIC_*`), `wrangler.jsonc`, `.github/workflows/cloudflare-beta.yml`, `public/_headers`/`_redirects`, and the encrypted backup/migration flow. Invitation links are generated from `document.baseURI`, so they automatically use the origin where the admin is signed in. To move from `*.pages.dev` to a custom domain: attach the domain in Cloudflare Pages (domain purchase/registration requires user approval and cost), update `site_url`/redirect URLs in Supabase Auth, update `ALLOWED_ORIGIN` for the Edge Function and R2 CORS, and have users run the same encrypted export/import migration again because browser storage is origin-scoped. **Recommendation:** establish the permanent domain before distributing invitations broadly.
