# CopHub™ Performance, Battery & Resource Optimization Report

**Cycle date:** 2026-12-31 UTC  
**Baseline (physically verified by owner on iPhone):** build `8d3bf2b03e90`, source commit `d6c5f75`  
**Rollback checkpoint:** tag `pre-perf-opt-d6c5f75` (commit `d6c5f75`, build `8d3bf2b03e90`)  
**Optimized deployment:** build **`18bdc2ea861b`** (`builtAt 2026-12-31T18:40:40.965Z`) at https://beta.cophub.app and https://cophub-beta.pages.dev  
**Production / My 10-21 / old GitHub Pages beta:** untouched. No added services, costs, tracking or permissions.

## 1. Bottlenecks identified and root causes

1. **Hidden tabs were mounted at startup.** Lookup, Cheat Sheet, Citations, Court Calendar and News were all rendered in the DOM immediately (hidden only with CSS). Live startup DOM was **3,013 nodes**; hidden tabs mounted their effects/data at startup even when the officer only needed Lookup.
2. **News synchronization ran immediately and while hidden/backgrounded.** `news.json` and `last-sync.json` were fetched on mount, and a 15-minute `setInterval` kept running regardless of page visibility; there was no single-flight guard against overlapping pulls or an offline-state check for automatic pulls.
3. **Repeated auth/admin checks on visibility changes.** Every `visibilitychange` to visible ran session/admin checks; `is_admin` could issue a Supabase RPC repeatedly during ordinary navigation/resume. Opening Settings → Account re-fetched membership and a new signed entitlement token even when a still-valid signed token was already cached.
4. **Startup/UI weight:** everything imported/mounted at once; no lazy mounting of secondary tabs. CSS effects (one transient install-banner `backdrop-filter` + rise animation) were reviewed and left unchanged because they are not continuous; no continuous animations or idle worker loops exist.
5. **Already-optimized areas left alone:** search input isolation, 180 ms keyword debounce, persistent Smart worker, exact-citation immediate path, stale-result cancellation, progressive 25+30 rendering and the search index were preserved exactly as verified in build `8d3bf2b03e90`. Worker has no timers and performs no work while idle. Legal data packages remain lazy/on-demand; no duplicate downloads were observed.

## 2. Optimizations implemented

- **Lazy tab mounting:** only the active/visited tabs are mounted. Startup mounts Lookup only; Cheat Sheet, Citations/Court Calendar, News and Admin mount on first visit and then keep their state while hidden. Startup DOM dropped from **3,013 → 113 nodes** (~96% fewer).
- **Visibility-aware, deferred News sync:**
  - Bundled + locally cached News renders immediately with zero network wait.
  - First remote pull is deferred to `requestIdleCallback` (2 s timeout) or a 900 ms timeout fallback, so legal lookup becomes interactive first.
  - The 15-minute interval is created only while the page is visible and cleared on hidden; on returning visible it resumes only if 15 minutes have elapsed.
  - Single-flight `pulling` guard prevents overlapping pulls; automatic pulls skip when `document.hidden` or `navigator.onLine === false`; reconnect triggers a refresh; manual **Refresh News** still forces a pull. News freshness and failure-preserving behavior are unchanged.
- **Auth / membership request reduction:**
  - `checkIsAdmin` caches the server-verified admin result per access token for **5 minutes**, so visibility/tab changes do not repeatedly call `is_admin`; a new token or sign-out clears it. Server-side RLS/RPC authorization remains unchanged.
  - Settings → Account reuses a verified signed entitlement token when it is valid for more than 5 minutes, avoiding repeated membership/Edge-Function calls on every open; near expiry/missing token still refreshes. Expiry/revocation semantics and signed-token verification are unchanged.
  - Anonymous legal lookup makes no Supabase requests (verified).
- **Brand-color consistency:** inline theme bootstrap colors aligned to navy `#071426` / off-white `#f3f5f9` (removes flash mismatch).
- **Updated automated tests** to current CopHub branding/colors/version (see §5) without weakening functional assertions.

## 3. Before/after measurements (live build comparison, Chromium Pixel 7 emulation)

| Metric | Before: build `8d3bf2b03e90` | After: build `18bdc2ea861b` |
|---|---:|---:|
| Time to interactive search input (live, after `load`) | 3,579 ms | **953 ms** |
| `domInteractive` / `load` (live) | 3,125 / 3,455 ms | **575 / 900 ms** |
| Startup DOM nodes | 3,013 | **113** (-96%) |
| Hidden News / Citations / Calendar / Cheat Sheet mounted at startup | all **true** | all **false** |
| Startup long tasks (Chromium) | 2, max 117 ms | **1, max 55 ms** |
| Requests in 3–6 s window after load | 7 | **0** |
| Requests after 6 s idle | 0 | **0** |
| JS heap after initial load (Chromium) | 48 MB | **45 MB** |
| Heap delta after repeated tab switching + 27 search cycles | 0 MB | **0 MB** |
| Tab switch: Cheat Sheet / Citations / News / Lookup | 23.6 / 19.6 / 59.7 / 14.2 ms | **29.8 / 20.1 / 54.0 / 16.6 ms** (all <150 ms) |
| Search: "illegal" input latency max (live Chromium warm) | 13.3 ms (prior cycle baseline; physical verified) | **14.6 ms** (no regression) |
| Search: warm max across all 8 terms (live Chromium / WebKit) | 15.6 / 15 ms | **17.6 / 15 ms** |
| Warm input→next frame (local Chromium, "illegal") | 13.3 ms | **14 ms** (preserved) |
| Cold input→next frame (live) | 25.6 ms Chromium / 22 ms WebKit | **13.3 ms / 15 ms** |
| Search results settle (illegal, live) | 203 ms Chromium / 258 ms WebKit | **188 ms / 256 ms** |
| Long tasks during search interactions | 0 | **0** |
| Exact citation 8-1567 settle (live) | 1 ms Chromium / 31 ms WebKit | **0 ms / 31 ms** |
| Startup resources / transfer (live, at input visible) | 18 / 1,490 KB | 19 / 1,505 KB (same legal/search payload; news sync deferred) |

Local server measurements (no network): input interactive at ~228 ms; startup long task max 62 ms; DOM 113; startup resources 19. Local server is uncompressed, so transfer bytes are not comparable to the live CDN. Cold/warm timings vary with cellular/CDN conditions; live numbers above are from the same deployment origin (cophub-beta.pages.dev) before and after.

**Physical-device distinction:** the baseline build `8d3bf2b03e90` was physically verified on the owner's iPhone for search responsiveness; all new performance numbers in this cycle are Chromium/WebKit browser emulation and live-site measurements, not physical iPhone battery/CPU measurements. Physical iPhone confirmation of build `18bdc2ea861b` (typing, idle, background/resume) is still requested.

## 4. Resource, battery, network, storage and infrastructure behavior

- **Idle/background:** News interval is cleared while hidden; no polling on hidden; no worker processing while idle; no continuous animations added. iOS/Android PWA suspension limits remain platform-controlled (browsers may freeze/thaw workers/timers; exact background limits cannot be overridden from a PWA).
- **Network:** initial deferred News sync makes zero startup-blocking requests; automatic News pulls skip when offline/hidden, single-flight; manual refresh preserved; `last-sync.json`, `news.json`, source-status and R2 behavior unchanged. Search cycles made **0 fetch requests** after initial index load. No duplicate legal package loops observed; Full KSA/KAR packages remain on-demand; R2 content-addressed package/atomic release design unchanged. No Supabase requests during anonymous lookup; auth/admin requests reduced by caching; no repeated entitlement verification during ordinary navigation. Cloudflare headers, service-worker cache names and legal data unchanged; no storage data deleted. R2/Pages request/usage profile should remain effectively unchanged or lower (fewer auth/news calls); no new Cloudflare/Supabase resources created.
- **Memory:** lazy mounting reduces startup DOM/effects; no sustained heap growth across repeated tab switching/search cycles (0 MB delta in both builds); worker index remains one persistent copy; no duplicate indexes introduced. Calendar/citation IndexedDB data preserved.
- **Storage:** no new caches or duplicate legal packages; existing service-worker caches/data retention unchanged; backups untouched. Repeated update/storage behavior still covered by existing offline/calendar/department suites.
- **CSS/interface:** only a single transient install-banner blur/animation exists; no continuous animation loop; no redesign. Navy/gold light/dark/Auto and accessibility preserved.
- **Supabase / R2 costs:** no new cost categories; reduced redundant auth/entitlement calls; no paid plan, SMTP, Stripe or analytics introduced. Existing R2 verified release `2.1.0-20261231T173929Z` remains live; no new R2 upload needed for this app-only optimization.

## 5. Verification and updated automated tests

- **Stale tests updated (not weakened):**
  - `statewide-v2-test.cjs` — updated to CopHub branding/current version/interface; **ALL CHECKS PASSED** (Welcome, Settings order, Share App sheet, onboarding/department import, sharing, backups, etc.).
  - `visual-audit.cjs` — updated light/dark CopHub surface colors, About CopHub label, Version 2.1.0; **5 profiles, 0 issues** (Android Chromium light/dark, desktop Chromium light/dark, Android large text light).
  - `version-auto-test.cjs` — updated version 2.1.0/CopHub/mock prod metadata and dark surface expectation; **VERSION + AUTO + EXPANDED SETTINGS CHECKS PASSED**.
  - `calendar-cloud-test.cjs` — fixed stale lookup assertion that relied on hidden News `<article>` nodes (now asserts actual Lookup offense cards); **64/64 passed** on the optimized root build.
- **Optimized build regressions:** `lookup-modes-test.cjs` passed; `toggle-design-test.cjs` passed; `mobile-share-test.cjs` passed; `offline-lookup-test.cjs` passed; `department-import-fix-test.cjs` **26/26** passed; `calendar-cloud-test.cjs` **64/64** passed; `search-perf-test.cjs` **18/18** local and **9/9 Chromium + 9/9 WebKit live** on build `18bdc2ea861b`; `npm run smart:test` passed all suites; `npm run test:news` passed; `security:audit` **OK** (277 files); `sync:verify` unchanged/OK previously; coverage data unchanged.
- **Search accuracy preserved:** previous comparison vs KSA beta 9/9 top-10 identical for target terms; worker/index unchanged; progressive rendering preserved (vehicle 25 of 40 → Show more 40; license 25 of 40; driving 25 of 29); exact citation 8-1567 settle 0–31 ms live.
- **Live verification:** build `18bdc2ea861b` live at https://beta.cophub.app / https://cophub-beta.pages.dev; resource audit live passed (DOM 113, hidden panels not mounted, 0 requests after idle, 0 heap delta); live search-perf 9/9 Chromium + 9/9 WebKit; errors 0. Previous DNS/HTTPS status remains active. Note: cophub-beta.pages.dev/CDN may need a few seconds to propagate the new deployment hash.

## 6. Rollback

- **Performance optimization rollback:** `git checkout pre-perf-opt-d6c5f75` (tag points to commit `d6c5f75`, deployed build `8d3bf2b03e90`, physically verified search baseline).
- **Cloudflare Pages rollback:** redeploy the prior deployment from Cloudflare dashboard/deployments, or checkout tag and deploy `out` to `cophub-beta`.
- **No database migration or R2 release change was made in this cycle**, so no Supabase/R2 rollback is required. Production KSA Lookup and My 10-21 rollback paths are unchanged.

## 7. Remaining limitations / follow-up

- Physical battery drain, thermal behavior, iOS PWA background throttling and real cellular network timings were not measured on physical hardware; browser emulation + live site numbers are reported instead.
- One transient install-banner `backdrop-filter` remains (only shown before install dismissal; not continuous). If desired, it can be removed in a future visual tweak.
- GitHub Actions workflow automation still awaits a user-created `CLOUDFLARE_API_TOKEN` secret (local Wrangler OAuth deployed this build); Supabase administrator email/account and live invitation tests remain pending from the prior cycle.
- Cloudflare/Supabase admin dashboard usage metrics are not fetched by the app; verify actual usage in dashboards.
