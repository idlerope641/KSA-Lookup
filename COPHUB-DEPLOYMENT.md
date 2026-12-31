# CopHub™ Deployment Runbook & Current Status

**Application version:** 2.1.0 (Version 2.1.0 Beta)  
**Brand:** CopHub™ — Your One-Stop Shop for Law Enforcement.  
**Primary domain (reserved):** https://cophub.app · **Beta target:** https://beta.cophub.app · **www (future redirect):** https://www.cophub.app  
**Rollback tag before rebranding:** `pre-cophub-rebrand-9e77420` (source commit `9e77420`)

## Current status (honest, as of 2026-12-31 UTC)

| Item | Status |
|---|---|
| CopHub rebranding (name, slogan, navy/gold identity, icon/favicon, manifest, metadata/social card, welcome/Settings/About/share/calendar/backup/emails-templates/admin/account docs) | **Completed in source and locally verified** |
| Version | **2.1.0 Beta** (`app-version.json`, `package.json`, `CHANGELOG.md`); build id generated at build time |
| R2 legal packaging (CopHub names, shared content-addressed objects, skip-unchanged upload support, atomic manifest) | **Built/verified locally** — latest local release `2.1.0-20261231171448Z`: 219 packages, 26.33 MiB compressed from 39.22 MiB source |
| Cloudflare Pages `cophub-beta` / beta.cophub.app | **LIVE (deployed 2026-12-31)** — Pages project `cophub-beta` created; deployment verified at **https://beta.cophub.app** and https://cophub-beta.pages.dev (`version.json`: CopHub™ 2.1.0 Beta, build `532e31da0d65`, builtAt 17:14:04Z); CSP/security headers verified live. Custom domain DNS CNAME added by owner; HTTPS returns 200 (Pages domain API still reports transitional pending/certificate status). Apex/www remain unconfigured/reserved. |
| R2 bucket `cophub-legal-beta` / public URL / upload | **LIVE (uploaded 2026-12-31)** — bucket created; public URL `https://pub-74b06fbc20e448548fc78c5a4009a096.r2.dev` enabled; release `2.1.0-20261231T173929Z` uploaded (221 objects: 219 content-addressed packages + release manifest + current manifest); live verification **219/219 packages downloaded with matching size and SHA-256 (26.33 MiB)**. CORS set for beta origins; `staging/` lifecycle cleanup set. GitHub variables `COPHUB_R2_PUBLIC_BASE_URL` / `COPHUB_R2_BUCKET` set. |
| Supabase project `CopHub` / migration / Edge Function / real auth / admin | **NOT provisioned** — no Supabase CLI session or project token exists; no admin email confirmed yet |
| Existing KSA Lookup production and GitHub Pages beta | **Untouched** — production `main` `f85e506...` / live `c50beb6e7a8e`, GitHub Pages beta `a329fbb0c7ef`; no production workflow was modified |
| My 10-21 | **Untouched / not accessed** |
| Public CopHub production launch at cophub.app | **Not launched** (available only as a minimal coming-soon page under `infra/coming-soon/` if you choose to deploy it later) |

**Updated live status:** Cloudflare OAuth login succeeded for `dbolling1995@gmail.com` (account `3b4cbf33cef987b33801db0c2a037454`). Pages project `cophub-beta`, `beta.cophub.app` custom domain/CNAME, R2 bucket `cophub-legal-beta`, public R2 URL, CORS, lifecycle and the verified legal package upload are now live. Live browser smoke against https://beta.cophub.app passed 7/7 (CopHub title/header, version 2.1.0 Beta build `532e31da0d65`, four tabs/no Admin, anonymous lookup, R2 manifest fetch through CSP/CORS, new icon, no errors). **Still blocked:** GitHub Actions Cloudflare API-token secret, Supabase account login/project/migration/Edge Function/admin (administrator email needed), real email delivery, live invitation/RLS tests and physical-device checks. Apex `cophub.app`/www remain reserved and unconfigured.

---

## Step-by-step actions requiring you (in order)

### 1. Cloudflare authentication (choose one; do not paste tokens in chat)

**Option A — OAuth login on this machine (easiest):** open a terminal in the repository and run:

```powershell
npx wrangler login
```

- A browser opens to the Cloudflare login page. Sign in, select the account that owns **cophub.app**, click **Allow/Authorize**, then return to the terminal.
- Verify: `npx wrangler whoami` should show your account and account ID.
- Then run: `npx wrangler pages project create cophub-beta --production-branch beta` (or run the setup script below using `npx wrangler` auth; the setup script uses API tokens, so Option B is preferred for automation).

**Option B — least-privilege API token (preferred for GitHub Actions and the setup script):**

1. Open https://dash.cloudflare.com → click your profile icon (top right) → **My Profile** → **API Tokens** → **Create Token** → **Create Custom Token**.
2. Name: `CopHub Beta Deploy`.
3. Permissions:
   - **Account → Cloudflare Pages → Edit**
   - **Account → Workers R2 Storage → Edit** (only when you approve enabling R2)
   - **Zone → Zone → Read** (optional, for DNS verification)
   - **Zone → DNS → Edit** (optional, only if you want the setup script to create the beta CNAME automatically)
4. Zone Resources: **Include → Specific zone → cophub.app** (if zone permissions are included).
5. Continue → Create Token → copy once. Never paste it into chat or commit it.
6. Add GitHub secrets (run locally; `gh` will prompt for the value without echoing it):

```powershell
gh secret set CLOUDFLARE_API_TOKEN -R idlerope641/KSA-Lookup
gh secret set CLOUDFLARE_ACCOUNT_ID -R idlerope641/KSA-Lookup
```

Optionally create a GitHub Environment named **cophub-beta** (Settings → Environments) and store the secrets there.

### 2. Approve R2 billing method (required before bucket creation)

Cloudflare R2 requires a **payment method on file** even when usage stays inside the free tier. **I will not enable R2 or add billing on your behalf.**

1. In https://dash.cloudflare.com → left sidebar **R2** → click **Enable R2 / Purchase R2** (or Billing → Payment Methods → add card).
2. Confirm the account's current R2 free tier and rates on the R2 page: as verified 2026-12-31, free tier is **10 GB-month storage, 1M Class A ops/month, 10M Class B ops/month, free egress**; Standard storage list price is **$0.0185/GB-month for new pay-as-you-go subscriptions on/after 2027-01-01** (existing PAYG kept $0.015 until 2027-03-15). Billing alerts are notifications, **not hard spending caps**.
3. Reply/confirm that you approve adding the payment method.

### 3. Create Cloudflare Pages project, R2 bucket and beta custom domain

With the token exported in your terminal (not in chat):

```powershell
$env:CLOUDFLARE_API_TOKEN = "<paste token locally>"
$env:CLOUDFLARE_ACCOUNT_ID = "<account id>"
node scripts/infra/setup-cloudflare.mjs --dry-run   # check planned actions
node scripts/infra/setup-cloudflare.mjs             # create Pages project cophub-beta, bucket cophub-legal-beta, attach beta.cophub.app + DNS if permitted
```

If the script reports a warning for domain/DNS (token lacks Zone permissions), finish in the dashboard:
- **Workers & Pages → cophub-beta → Custom domains → Set up a custom domain → `beta.cophub.app` → Activate domain**. Because cophub.app is in the same Cloudflare account, Cloudflare normally adds the required proxied CNAME automatically.
- **R2 → cophub-legal-beta → Settings → Public access → R2.dev subdomain → Allow** (or connect a future custom domain). Copy the public base URL, e.g. `https://pub-xxxxxxxx.r2.dev`.
- Set repository variables:

```powershell
gh variable set COPHUB_R2_PUBLIC_BASE_URL -R idlerope641/KSA-Lookup --body "https://pub-xxxxxxxx.r2.dev"
gh variable set COPHUB_R2_BUCKET -R idlerope641/KSA-Lookup --body "cophub-legal-beta"
```

- R2 CORS (bucket → Settings → CORS Policy): allow `GET`/`HEAD` from `https://beta.cophub.app` (and `https://cophub-beta.pages.dev` for preview testing) for public legal objects.
- Keep unpublished staging private. Only verified public legal packages are uploaded; no officer/citizen data is ever uploaded.

### 4. Separate Supabase project `CopHub` (Free plan)

1. Open https://supabase.com/dashboard → sign in to the existing account (the one hosting My 10-21) → check **Organization → Billing/Usage** to confirm the Free plan and that an active-project slot is available (official pricing checked 2026-12-31: Free includes **2 active projects**, 500 MB database, 50,000 MAU, 5 GB egress, 1 GB storage, 500k Edge Function invocations, projects pause after 1 week inactivity; Pro $25/month is not authorized).
2. **Do not open or edit My 10-21.** Click **New project** → Organization: existing org → Name: **CopHub** → Database password: generate/store in your password manager → Region near Kansas → Plan: **Free** → Create.
3. Terminal authentication (opens browser; log in; select the CopHub project when linking):

```powershell
npx supabase login
npx supabase link --project-ref <copHub-project-ref>
npx supabase db push              # applies supabase/migrations/202612310001_ksa_lookup_init.sql
```

4. Generate signing keys locally (private key stays out of the repo):

```powershell
node scripts/infra/generate-entitlement-keys.mjs --private-out "$env:TEMP\cophub-private.jwk"
```

Copy the printed **public JWK JSON** for the GitHub secret below. Set the **private JWK** (read from the temp file) and allowed origin as Edge Function secrets in Supabase Dashboard → Project Settings → Edge Functions → Secrets (or `npx supabase secrets set --project-ref <ref> ENTITLEMENT_SIGNING_JWK="<private-jwk-json>" ALLOWED_ORIGIN="https://beta.cophub.app"`). Never commit or chat the private key. Delete the temp file after setting it.

5. Deploy the Edge Function: `npx supabase functions deploy entitlement-token --project-ref <ref>`.
6. Auth configuration in Supabase Dashboard → **Authentication**:
   - URL Configuration: Site URL `https://beta.cophub.app`; Redirect URLs include `https://beta.cophub.app/**`.
   - Providers → Email: enabled; OTP length 6, expiry 3600 (see `supabase/config.toml`).
   - Email Templates → Magic Link: paste `supabase/templates/magic_link.html` (includes `{{ .Token }}` code and CopHub navy/gold branding); Confirm signup/Change Email: paste `supabase/templates/confirm_signup.html`.
   - Email delivery: verify built-in email rate limits; before inviting testers configure custom SMTP and test delivery (any third-party SMTP cost requires your approval).
7. Add public build values as GitHub secrets:

```powershell
gh secret set NEXT_PUBLIC_SUPABASE_URL -R idlerope641/KSA-Lookup
gh secret set NEXT_PUBLIC_SUPABASE_ANON_KEY -R idlerope641/KSA-Lookup
gh secret set NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK -R idlerope641/KSA-Lookup
```

Use the **Project URL** and **anon/publishable key** only. Never add a `service_role` key to frontend/build variables.

### 5. Create and verify your administrator account

1. **Tell me the administrator email address you want** (or confirm the one already created). It must be an email you control.
2. Sign in once with that email using a build connected to Supabase (after step 6) or Dashboard → Authentication → Users → **Add user** → create/confirm the email.
3. In Supabase Dashboard → **SQL Editor**, run (replace email):

```sql
insert into public.app_admins(user_id, email)
select id, email from auth.users where lower(email) = lower('<your-admin-email>')
on conflict (user_id) do nothing;
select * from public.app_admins;
```

Never automatically promote the first registered user. Enable **MFA** for your Supabase account and, if available on your plan/project, enforce MFA for admin users in Authentication settings; use an authenticator app for the dashboard. (Advanced MFA add-ons that cost money are not authorized.) Administrator authorization is enforced server-side by `is_admin()` and RLS/RPC checks, not just by hiding the Admin tab.

### 6. Deploy the CopHub beta

```powershell
gh workflow run "CopHub Beta (Cloudflare Pages + R2)" -R idlerope641/KSA-Lookup --ref statewide-expansion -f deploy_pages=true -f publish_r2=true
gh run list -R idlerope641/KSA-Lookup --limit 5
```

The workflow builds with root `basePath`, stamps version metadata, runs security/coverage checks, deploys to `cophub-beta`, verifies the deployment URL and `beta.cophub.app/version.json`, packages R2, uploads changed content-addressed objects, updates `manifests/current.json` last, and runs `scripts/infra/verify-r2-live.mjs` to download and SHA-256 verify every published package.

Verify manually:
- https://beta.cophub.app/version.json → `appVersion` 2.1.0, `beta: true`, CopHub build id.
- https://beta.cophub.app works over HTTPS with security headers; `https://cophub.app` does **not** serve the beta.
- Sign in as admin → Admin tab appears; non-admin account sees only Lookup / Cheat sheet / Citations / News; direct anon REST/RPC admin calls fail.
- Admin → Invites → generate a 60-day beta link and an indefinite complimentary link; links use `https://beta.cophub.app/?invite=...`; redeem with a test account; verify single-use, expiry, extension, revocation, expiry back to CopHub Free.

### 7. Optional minimal apex coming-soon page (not public CopHub launch)

Only after the beta is verified, you may deploy `infra/coming-soon/` to a **separate** Pages project `cophub` and attach `cophub.app` (no beta link, no payments, no login). For `www.cophub.app`, configure a Cloudflare Redirect Rule from `https://www.cophub.app/*` to `https://cophub.app/$1` (or attach a small redirect project). Do not attach the beta project to the apex. Do not publicly launch CopHub without explicit approval.

### 8. Your two existing testers

After the real backend is live: Admin → Invites → create either a **Complimentary Pro (indefinite)** invitation or a **Beta Tester** invitation (7/14/30/60 default/90/custom days) for each tester. No emails are sent automatically; share the one-time link yourself. Testers sign in with their email code and redeem; they keep anonymous lookup regardless. Local citations/appointments never upload.

---

## What is implemented in this cycle (verified locally)

- **Central branding** `lib/branding.ts`: CopHub™, slogan, domains, CopHub Free / CopHub Pro, colors, PWA settings, legal disclaimer/no-affiliation note. `app/brand.css` overrides semantic tokens to navy/gold while keeping light/dark/Auto and large-text layout.
- **Icons/assets:** new abstract hub-mark SVG + PNGs (180/192/512/maskable-512), `favicon.ico`, `social-card.png` (1200×630), `app/layout.tsx` title/description/OG/Twitter metadata, manifest name/short_name/colors.
- **User-facing pages:** header lockup + wordmark, Welcome with brand mark/slogan, Settings/About branded (version 2.1.0, What's New, disclaimers, privacy), Share sheet/title/message, Court Calendar `.ics` PRODID/calendar name/UID `@cophub.app`/export filename, admin dashboard/invite share titles, account/membership labels (`CopHub Free`, `CopHub Pro`, `Complimentary Pro`, `Beta Tester`), backup filenames `cophub-backup-…` / `cophub-department-…` and encrypted backup `app: "CopHub"` while accepting legacy KSA Lookup backups.
- **Compatibility:** internal IndexedDB/localStorage/backup-kind names retain the `ksa` namespace so existing GitHub Pages user data and older backups still load. No user data loss.
- **Supabase:** `supabase/config.toml` project id `cophub`, site URL `https://beta.cophub.app`; migration branded comments and same secure schema; Edge Function issuer `cophub`, default CORS origin `https://beta.cophub.app`; CopHub HTML email templates.
- **Cloudflare/R2:** `wrangler.jsonc` project `cophub-beta`, bucket `cophub-legal-beta`; workflow names/secrets/verification; `scripts/infra/setup-cloudflare.mjs`; R2 package builder now uses shared content-addressed object keys (unchanged packages keep the same key and are skipped when present at the public base URL), manifests at `manifests/releases/<id>.json` + `manifests/current.json` last, previous pointer for rollback; `scripts/infra/verify-r2-live.mjs`; admin System Health can download and SHA-256 verify published packages via `lib/r2-client.ts`; separate `cophub-legal-sync.yml` for scheduled R2 legal updates without app rebuilds; `infra/coming-soon/`.
- **Branded data text:** generated News/case-law/reference notes and default department notes updated to CopHub; K.S.A./K.A.R. legal terminology preserved.

## Verification evidence (this cycle, local)

- `npx tsc --noEmit`: clean.
- Static export builds: GitHub Pages beta-path build and **Cloudflare root-path beta build** both succeeded; `stamp-cloudflare.mjs` produced `version.json` 2.1.0 Beta `2966b40b59ce` (local root build).
- `npm run security:audit`: **OK** (277 built files).
- `sync:verify`: OK; `audit:coverage`: **COVERAGE AUDIT OK** (89 chapters/45,013 unique KSA records, 117 KAR agencies/18,934 policies, 19 KDWP docs, 70 case-law decisions, 1,610 references).
- `scripts/infra/test-core.cjs`: **36/36** (calendar/recurrence/ICS CopHub branding + UID, registry, entitlement ECDSA/expiry, backup extras/legacy `KSA Lookup` compatibility, share URL mapping for beta/primary/legacy, branding constants).
- `scripts/infra/test-r2-package.mjs`: **23/23** (CopHub manifest/bucket, 219 packages, 26.33 MiB, SHA-256, shared content-addressed keys, atomic current-last upload plan).
- `selftest/embed/cophub-rebrand-test.cjs`: **46/46** across Android Chromium and iPhone WebKit emulation (PWA manifest/icons/favicon/social card, metadata, header lockup, no KSA Lookup user-facing text, four tabs/no Admin, navy/gold dark + off-white/white light themes, anonymous lookup, Share CopHub payload, Account optional/unconfigured, About 2.1.0 Beta/slogan/What's New/six status rows/disclaimer/no-affiliation/privacy, encrypted `cophub-backup` file, Court Calendar `.ics` CopHub branding/privacy, no overflow, no page errors).
- `selftest/embed/calendar-cloud-test.cjs`: **64/64** re-run on the CopHub root build (Chromium + WebKit: calendar CRUD/persistence, recurrence, `.ics` CopHub branding/privacy, citation link, encrypted `cophub-backup` migration into fresh origin with preference preservation).
- `selftest/embed/cloud-admin-mock-test.cjs`: **19/19** re-run with CopHub branding/issuer against the local mock Supabase server (not live).
- Visual screenshots captured and inspected: `selftest/visual-reports/cophub-home-dark.png`, `cophub-home-light.png`, `cophub-settings-dark.png`, `cophub-settings-light.png`, `cophub-about-light.png`.
- Regressions: the existing external test harnesses that hard-code the old `KSA Lookup`/version/backup-filename strings were **not** all updated yet in this pass; the active CopHub branding suite and the infrastructure tests above are the current pass evidence. Prior cycle suites passed before rebranding; update obsolete external selectors/strings to the current CopHub UI before treating them as regression gates (see "Outstanding" below).
- Live infrastructure tests (Cloudflare/Supabase/R2/DNS/email/RLS): **not performed — blocked on auth/approval**; the mock-cloud suite from the previous cycle remains the only admin/account flow evidence, and must be re-run/updated with CopHub names after live credentials exist.

## Pricing/cost snapshot (verified 2026-12-31; no new charges incurred)

- **Cloudflare Pages Free:** $0; 500 builds/month, 20,000 files, 25 MiB per asset, 100 custom domains/project. Current app export ~277 files, largest asset ~7 MiB (within limits). No Pages build minutes are used by direct upload.
- **Cloudflare R2:** requires payment method; free tier 10 GB-month storage, 1M Class A, 10M Class B, free egress. Current measured Kansas release **219 packages / 26.33 MiB**; with shared content-addressed objects, unchanged packages are not duplicated or re-uploaded. Storage beyond 10 GB at 2027 PAYG rate $0.0185/GB-month: 20 GB ≈ $0.19, 50 GB ≈ $0.74, 100 GB ≈ $1.67, 500 GB ≈ $9.07/month (storage only; request charges separate, billing rounds up). 100,000 full Kansas downloads/month ≈ 21.9M Class B reads → ≈ $4.28/month beyond free. **No upload has occurred and no R2 cost has been incurred.**
- **Supabase Free:** $0; 2 active projects, 500 MB DB, 50,000 MAU, 5 GB egress, 1 GB file storage, 500k Edge Function invocations; pauses after 1 week inactivity. CopHub account tables are tiny; paid Pro ($25/month) not authorized.
- **GitHub Actions:** existing public repo; workflow minutes within standard allowances; no paid runners.
- **Domains:** cophub.app already purchased by you; no additional domain purchased by this work. Stripe/payments not activated; no AI/API/analytics/ads costs.
- **Billing alerts/free allowances are not guaranteed hard spending caps.** Configure Cloudflare billing notifications and usage monitoring in the dashboard; review R2 usage after publishing.

## Remaining limitations / outstanding

1. Cloudflare account authentication, R2 billing approval, Pages project/R2 bucket creation, custom-domain DNS/HTTPS activation, and R2 upload **not done** (blocked).
2. Supabase project creation, migration apply, Edge Function deployment, SMTP/email delivery verification, admin account creation/MFA and real auth/RLS/invitation tests **not done** (blocked; admin email needed).
3. Live end-to-end tests on beta.cophub.app, R2 live package downloads, automatic legal sync run, real Cloudflare headers/caching, PWA install over HTTPS, and physical iPhone/Android/Apple Calendar/Google Calendar/Outlook imports are **not done**.
4. Existing external regression scripts still reference old KSA Lookup strings/version/backup filenames; update them to CopHub before using them as final gates (not silently excluded—tracked here).
5. Routine legal sync updates R2 manifest/objects but does not rebuild the app; the app currently serves bundled legal data for its search/offline UI. Wiring search workers/offline downloads to prefer R2 packages is a future enhancement; do not claim the live app is reading R2 packages until verified.
6. R2 automatic cleanup/lifecycle for abandoned staging prefixes, usage alerts, and public-access hardening are dashboard actions still to configure after bucket creation.
7. Kansas-specific code remaining for future states: UI/labels (KSA/Kansas wording and court terminology), `scripts/sync/*`, `lib/search`/`lib/references` and bundled `public/ksa-full`, `public/kar-full`, `lib/legal-database` assumptions; reusable framework (calendar, registry, accounts, admin, backup, branding) is separated. Do not activate another state until a verified state module exists.
8. Production KSA Lookup and My 10-21 remain untouched by this cycle; the existing GitHub Pages beta remains at `a329fbb0c7ef` until you approve retiring it.

## Rollback

- **Rebranding rollback:** `git checkout pre-cophub-rebrand-9e77420` (tag points to commit `9e77420`, pre-CopHub state). Keep in mind this reverts to KSA Lookup branding; no data migration is needed because storage keys/backup kinds remain compatible.
- **Cloudflare:** no live deployment exists yet; once deployed, roll back via Cloudflare Pages dashboard → Deployments → prior deployment, or R2 rollback by pointing `manifests/current.json` at the prior `manifests/releases/<id>.json` / local `dist-r2/manifests/previous.json` (objects are immutable/content-addressed). Do not delete prior objects until rollback window passes.
- **Supabase:** migration is additive; restore from Supabase backup/PITR if available (Free has no automatic backups — export schema/data before changes) or drop the CopHub project; never modify My 10-21. Removing the CopHub project does not affect local citations/appointments.
- **Production:** untouched; its own history/workflows remain the rollback path.


## Department profile import fix, live custom-domain verification and Supabase backend provisioning (2026-12-31 UTC)

### Department profile import bug fix (deployed to CopHub Beta only)
- **Root cause:** the hidden department-profile input used `accept=".ksa-dept-profile,.ksa-dept-backup,.json,application/json"`. iOS Safari's Files picker grays out custom-extension files when their reported MIME type is missing/generic and does not match the accept list. The full encrypted backup input also had an `accept` list (`.ksa-backup,.json,application/json,application/octet-stream,*/*`).
- **Fix:** removed restrictive `accept` filtering from the department profile file input (`app/department-settings.tsx`) and the full encrypted backup file input (`app/citation-ui.tsx`) so custom-extension files can always be selected on iOS Safari/installed PWA/Android Chrome. All security validation remains content-based after selection: strict JSON/shape/range checks in `parseDepartmentShareFile`/`parseDepartmentProfile`/`parseSharedFineSchedule`, PBKDF2/AES-GCM envelope checks, 2 MB department limit, new 25 MB backup limit, empty-file and BOM (`\uFEFF`) handling. Invalid/corrupted files show a clear error and never replace the active department profile.
- **Compatibility:** supports legacy KSA Lookup and new CopHub department profile payloads (`app: "KSA Lookup"` or `"CopHub"`, kinds `ksa-lookup-department-profile`, `ksa-lookup-department`, `ksa-lookup-department-encrypted`, versions 1 and 2), encrypted and unencrypted, regardless of filename/extension/MIME. All profile fields and fine-schedule rows (court costs, school-zone add, speeding bands, traffic/criminal ordinances, notes, fines/surcharges/overrides/exceptions) are preserved via the existing validated import path.
- **Premium entitlement:** no new gate was introduced or bypassed. The current codebase has no premium gate on department profile activation (anonymous Free lookup and local department import remain available); when a future entitlement gate is added, this import path must call the verified entitlement check before activation. Fake/stale local flags are not accepted as entitlement.
- **Tests:** `selftest/embed/department-import-fix-test.cjs` **26/26** (Android Chromium + iPhone 13 WebKit emulation): no `accept` attribute on both inputs, generic-MIME legacy `.ksa-dept-profile`, empty-MIME CopHub `.ksa-dept-profile`, all department/fine fields preserved, corrupted file rejected with existing profile preserved, encrypted legacy `.ksa-dept-backup` password prompt, wrong password rejected, correct password unlocks, encrypted import preserves fields/fines. `calendar-cloud-test.cjs` **64/64** re-run on the new build confirms full encrypted `.ksa-backup` export/import and migration still work. `live-dept-fix.cjs` **12/12** against the deployed https://beta.cophub.app (Chromium + WebKit with host-resolver mapping): live build `72d6c2b9b062`, no accept filter, legacy KSA file previews and activates on the live beta, optional account form configured, no runtime errors.
- **Deployed exclusively to CopHub Beta:** Cloudflare Pages `cophub-beta` / `beta.cophub.app`, build `72d6c2b9b062` (`builtAt 2026-12-31T18:08:27.553Z`), with Supabase config baked in. KSA Lookup production and GitHub Pages beta were not touched.
- **Emulated vs physical:** automated/emulated Chromium Pixel 7 and WebKit iPhone 13 confirm DOM/input behavior and content validation. They do **not** prove the native iOS Files picker UI; a physical iPhone must confirm the previously grayed-out `.ksa-dept-profile` is now selectable (installed PWA too) after refreshing the app. Android Chrome emulated and physical checks are similarly distinguished.

### Custom-domain diagnosis (`beta.cophub.app`)
- Root cause of the user's "server cannot be found" on iPhone: transient DNS negative cache / slow resolver propagation after adding the CNAME. Cloudflare Pages domain API now reports `status: active`; authoritative NS (`emely.ns.cloudflare.com`), Cloudflare DoH, Google DoH, 1.1.1.1 and 8.8.8.8 return Cloudflare anycast A records; HTTPS to `beta.cophub.app` returns **200** with valid certificate and CopHub `version.json` via both anycast IPs. Local Windows resolver still had an old NXDOMAIN entry despite `Clear-DnsClientCache`; user should toggle Airplane Mode / Wi-Fi or use cellular (or wait for resolver cache expiry) to clear iPhone DNS cache. `https://cophub-beta.pages.dev` remains available as fallback. Apex/www are still reserved/unconfigured.

### Supabase live provisioning (separate project; My 10-21 untouched)
- **Project created:** `CopHub`, ref `mdbwcekjixwappvlyxau`, org `ystfyfdurddekynqglcy` (existing org), region `us-east-2`, status ACTIVE_HEALTHY, Free plan org (no upgrade purchased). My 10-21 (`cprwydkuyyozsyhltoyp`) untouched.
- **Migration applied** via Supabase Management API SQL: all public tables/functions present (`state_settings` has 50 rows; KS enabled, others disabled; RLS active).
- **Auth config:** site_url `https://beta.cophub.app`; redirect allow-list `https://beta.cophub.app,https://beta.cophub.app/**`; OTP length 6; email provider enabled; anonymous sign-ins disabled. Supabase Free default email provider **does not allow custom email templates** (API returns 400 requiring paid plan or custom SMTP); templates remain prepared in `supabase/templates/` for when SMTP/paid plan is approved. Default template sends a sign-in **link**, so the app was updated to consume Supabase magic-link hash tokens (`consumeAuthRedirectFromUrl`) and sign in automatically after opening the link; code entry remains available if a project/SMTP template includes a code.
- **Edge Function:** `entitlement-token` deployed via `--use-api`; secrets `ENTITLEMENT_SIGNING_JWK` (private ECDSA P-256 JWK generated locally) and `ALLOWED_ORIGIN=https://beta.cophub.app` set. Public JWK stored as GitHub secret.
- **GitHub secrets set:** `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key), `NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK`. `CLOUDFLARE_API_TOKEN` still awaiting user-created API token for automated workflows.
- **Live Supabase security checks with publishable key (no session):** `state_settings` returns 200 public rows; `profiles` and `app_admins` return empty arrays (RLS); `admin_stats` RPC returns 401 "administrator access required"; `redeem_invitation` RPC returns 401 "Sign in is required"; `entitlement-token` Edge Function returns 401 "invalid session"; auth settings 200.
- **Still pending:** administrator email confirmation/creation and insertion into `public.app_admins` (user must confirm email); real magic-link inbox delivery test; live admin/invitation/complimentary/expiry/revocation tests; GitHub Cloudflare API token and credential-backed workflow run; physical-device retests.


## Critical search performance regression fix (typing "illegal") — 2026-12-31 UTC

**Deployed to CopHub Beta only:** build **`8d3bf2b03e90`** (`builtAt 2026-12-31T18:29:44.156Z`) at https://beta.cophub.app and https://cophub-beta.pages.dev. Source changes committed after this note (see latest git log).

### Root cause
- The search input and the searched query shared one `q` state. Every keystroke synchronously ran the conventional `search()` on the main thread (via `useMemo`), before the Smart worker result could arrive.
- For "illegal", the conventional search expands synonyms/stems (illegal/improper/unlawful/prohibited etc.), repeatedly rebuilt per-document haystacks across 2,165 docs (including 1,610 legal references with long text) and ran multiple Fuse searches; this produced long main-thread tasks up to ~1.15 s and input-to-frame latency up to ~1.18 s (Chromium emulation) / ~2.7 s (WebKit emulation).
- Every keystroke re-rendered the whole page (including hidden tabs and all result cards with inline callbacks) and the Smart worker results were then rendered in full at once without progressive limiting.

### Fix implemented
- **Isolated `SearchBar` component** (`app/search-bar.tsx`): local input state updates immediately without re-rendering the page; ordinary keyword searches debounce **180 ms**; exact statute/regulation/docket citations commit immediately (fast exact-citation path preserved). Pending indicator drives a lightweight "Searching..." status.
- **Worker-owned search**: once the Smart worker is ready, the expensive conventional main-thread search is not run at all for normal filters; queries are dispatched immediately to the persistent worker (index built/cached once). Cold startup waits for the worker with a lightweight searching indicator instead of blocking the keyboard. Exact citations still use the cheap deterministic fast path while the worker initializes. The debounced conventional search is retained only as a fallback if the worker is unavailable.
- **Cancellation/superseding**: request ids increment per committed query; worker checks `job.id === latestRequest` both before and after `engine.search`, and the page ignores any response whose id/key is stale. Previous results remain visible (never replaced by an outdated response) until the current result arrives.
- **Progressive rendering**: initial **25** result cards, "Showing 25 of N results" plus **Show more results** (+30 per click); counters/headers use the full result set. Prevents rendering thousands of cards at once.
- **Avoided extra work**: "Did you mean" loose-Fuse suggestions are skipped while a worker search is pending/active; no repeated index loading/parsing; exact citation and offline fallback preserved.
- Updated `lib/smart/worker.mjs` / `public/smart/worker.mjs` stale-result guard.

### Before / after measurements (emulated browsers; not physical iPhone)
| Scenario (typing "illegal" character by character) | Before (build 72d6c2b9b062) | After (build 8d3bf2b03e90) |
|---|---|---|
| Chromium Pixel 7 input→next frame latency | 307, 532, 469, 622, 205, 320, **1187 ms max** | **13.3 ms max** warm (avg 4.3 ms); cold max 14.5–25.6 ms |
| WebKit iPhone 13 input→next frame latency | 644, 1033, 2216, 2703, 351, 557, 1999 → **2703 ms max** | **14 ms max** warm; cold 22–31 ms |
| Long main-thread tasks (Chromium) | 11 tasks, **1157 ms max** | **0** |
| JS heap (Chromium, after typing illegal) | **98 MB** | **54 MB** (~45% lower) |
| Results available after last keystroke | delayed by main-thread blocking (settle ~not measurable under lag) | **~187–268 ms** including 180 ms debounce (illegal: 204 ms Chromium, 258 ms WebKit; live: 203 ms / 258 ms) |
| Exact citation 8-1567 | — | **1–3 ms local**, 31 ms WebKit live (2 matching results, first card 8-1567) |
| Broad terms vehicle/license/driving | all results rendered at once | 25 initial cards, "Showing 25 of 40/40/29", Show more 25 → 40; all 7 target terms pass |
| Offline after worker init | — | results return fast with worker already loaded (max input 14–16 ms) |

- **Previous KSA Lookup Beta live comparison:** Chromium max **1179.7 ms** input latency, 11 long tasks max 1153 ms, heap 98 MB; WebKit max **2750 ms** — same regression class as CopHub before the fix.
- **KSA Lookup Production live comparison:** older interface/placeholder; Chromium max **117.7 ms**, max long task 102 ms, heap 23 MB, 25 rendered results — production was not modified; not the same search implementation.
- **Local test (`selftest/embed/search-perf-test.cjs`):** 18/18 checks passed (cold, warm, offline, exact, broad, progressive show-more, both Chromium + WebKit emulation). **Live test on beta.cophub.app/pages.dev build `8d3bf2b03e90`:** Chromium **9/9**, WebKit **9/9** (host-resolver mapping for local DNS cache) passed; warm max input 15.6 ms Chromium / 15 ms WebKit, long max 0, illegal settle 203 ms / 258 ms, heap 54 MB Chromium, exact 8-1567 settle 1 ms Chromium / 31 ms WebKit.
- **Search accuracy:** top-10 result comparison vs previous KSA Lookup Beta was identical **9/9** for `illegal`, `vehicle`, `possession`, `weapon`, `license`, `traffic`, `driving`, `8-1567`, `115-25-9`. `npm run smart:test` passed all suites (including 226 core + 12 synthetic/date checks); `lookup-modes-test.cjs` passed (My Profile/All Laws, exact citations, Favorites, Speeding, department fines, no overflow/errors); `offline-lookup-test.cjs` passed; `calendar-cloud-test.cjs` and `department-import-fix-test.cjs` re-ran and passed on the final build; `mobile-share-test.cjs`, `toggle-design-test.cjs` passed; `security:audit` OK (277 files).
- **Regression harness caveat:** older external suites `statewide-v2-test.cjs` and `visual-audit.cjs` still contain pre-CopHub branding/color assertions (e.g., "Welcome to KSA Lookup", old light off-white hex values); their failures are stale test expectations, not search regressions. They need updating to CopHub branding before being used as final gates. `version-auto-test.cjs` similarly expects old version 2.0.0 metadata.

### Deployment and constraints
- Deployed exclusively to Cloudflare Pages project `cophub-beta` / custom domain beta.cophub.app using Wrangler OAuth (GitHub Actions automation still awaits the user-created `CLOUDFLARE_API_TOKEN` secret).
- No production KSA Lookup or My 10-21 changes. No added costs, dependencies or data changes. All 89 KSA chapters, 117 KAR agencies and existing reference databases preserved; bundle/search index unchanged (dataVersion unchanged); department fines/court costs/offline behavior preserved and verified by lookup-modes/calendar/department tests.
- **Physical-device distinction:** all measurements above are Chromium/WebKit browser emulation (plus local/remote server); a physical iPhone keyboard/typing feel and actual iOS Safari PWA performance still need the user's visual confirmation after reloading to build `8d3bf2b03e90`. Service-worker/PWA may require close/reopen to pick up the new build.
