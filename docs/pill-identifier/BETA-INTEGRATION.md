# Pill Identifier — CopHub beta integration

Status: **integrated on `integrate/pill-identifier-beta`, validated for the isolated CopHub beta deployment. Production (`main`) is unchanged.**

## What was integrated

- Native React screen at `app/pill-identifier.tsx` with styles in `app/pill-identifier.css` (no iframe).
- Entry under Lookup **Quick Tools**: visible `Quick Tools` label above the existing Favorites and Speeding shortcuts, plus a third **Pill Identifier** button. The bottom navigation still has the same four tabs; no new tab was added.
- Full verified 48,514-record compact dataset published to `public/pill-identifier/search-index.json` with `public/pill-identifier/manifest.json` (SHA-256 `fffda8e7caa511d21c372ad3f5b201832d78f7f0057510ba6b83928ac60bd0c6`, 20,720,112 bytes raw, 3,971,200 bytes gzip). This is the complete POC dataset, not a sample: 48,339 current, 175 historical, 48,103 searchable pills, 13,522 unique imprints, 18,606 unique physical appearances, 0 duplicate NDCs.
- Search engine `lib/pill/search.mjs` is deterministic and local. It covers complete/partial imprint, either side/reversed, color (including multicolor any-listed-color logic), shape, size range in mm, scoring, name, active ingredient, strength, product NDC, package NDC, RxCUI, current/historical, federal schedule and Kansas schedule, plus manufacturer and pagination.
- Result handling distinguishes unique exact database match, multiple shared exact matches, approximate (partial or transcription variants O/0, I/1, B/8, S/5), name/characteristic matches, unresolved conflicts, insufficient information and no matches. It never shows confirmed-identification or confidence percentages. Equivalent appearances are grouped visually while every distinct record stays visible.
- Detail view shows verified fields, unavailable versus verified-negative values, unresolved conflicts with both source values and official links, labeler-reported DEA schedule separately from independent federal (21 CFR 1308) and Kansas (K.S.A. 65-4105–65-4113) classifications, match bases, state-only matches, placeholders/official DailyMed links only (no redistributed or generated photos), copyable reference text and safeguards.
- Exact visible disclaimer on every applicable view:
  “Pill identification results are provided for preliminary reference only. Physical appearance and imprint information cannot establish the actual chemical composition of a substance. Counterfeit, altered, or illicitly manufactured pills may resemble legitimate medications. Verify results through appropriate official resources and agency-approved testing procedures.”
- External fallback card (DailyMed, DailyMed advanced search, FDA NDC Directory, NLM RxNav, Drugs.com Pill Identifier) is labelled official government resources versus third-party not affiliated, opens in a new tab with `noopener noreferrer`, and never appends query text or case data.
- Optional offline database is downloaded only on explicit action: exact bytes, estimated local storage, version, last updated, last successful sync, progress, cancel, update, re-download and remove are shown. Downloads use a new staging cache, verify byte length, SHA-256, JSON integrity and record count before an atomic pointer swap. The last valid offline database is kept on failed, corrupted or cancelled downloads. Storage is environment-scoped (`cophub-pill-${beta|prod}-v1-*` and `cophub.pill.offline.${beta|prod}`) and independent from legal databases, citations, favorites and settings. Service worker `cophub-${beta|prod}-v20` excludes `/pill-identifier/` from automatic caching; opening CopHub never downloads or caches the pill database.

## Data source reclassification and conflicts

- One retained legacy prior record (`ndc:75712-005`, DG Health Cough Drops Cherry Flavor, MENTHOL 5.8 mg/1) is reclassified by `scripts/pill/publish.mjs` to `both_not_listed` / `not_matched_in_official_source` using audited evidence; no `legacy_prior_record` classification remains.
- All 65 unresolved openFDA/DailyMed strength/ingredient conflicts are retained (0.13%); every one is displayed with both source values and no silent resolution.
- Federal verified: 4,274 records. Kansas verified: 4,568 records, including 300 state-only Schedule V precursor matches. Labeler agreement: 4,265 agree, 44,240 both not listed, 9 labeler missing (independently classified).
- Official sources and issue dates are recorded in `docs/pill-identifier/source-meta.json`, `controlled-sources.json` and the manifest; the standalone POC report is at `docs/pill-identifier/POC-FINAL-REPORT.md`.

## Automated validation, publication and sync

- `.github/workflows/pill-identifier-validation.yml` runs on pushes/PRs touching pill or integration paths: TypeScript, `scripts/pill/test.mjs`, the 1,200-record benchmark with untouched 600 holdout, security audit and existing search reliability gates. No deploy is possible if these fail.
- `.github/workflows/cloudflare-beta.yml` now runs the Pill Identifier tests and benchmark before building/deploying beta, and triggers on pill data/docs changes; it deploys only through the existing `cophub-beta` Cloudflare environment.
- `.github/workflows/pill-identifier-sync.yml` runs daily at 09:50 UTC after the standalone POC sync. It clones the public POC repo read-only, runs `scripts/pill/publish.mjs --source .pill-upstream --max-decline-pct 2` (schema/count/coverage/classification/conflict/benchmark validation, atomic writes, corrected legacy record, versioned manifest, unchanged-record timestamp preservation), runs all Pill and CopHub gates including fresh official-source verification in the benchmark, and commits only when data, manifest, docs or sync status materially change. It dispatches `cloudflare-beta.yml` on `statewide-expansion` only when published data changes (or on manual `force_deploy`), never production. Failures create an issue and leave the previous validated manifest/data and live deployment untouched. Raw archives remain cloud-only; no paid services are used.
- `scripts/pill/publish.mjs` writes `public/pill-identifier/{search-index.json,manifest.json}`, `data/pill-identifier/status.json` and copies provenance reports to `docs/pill-identifier/`. A semantic no-op produces identical bytes for index, manifest and status.

## Local verification evidence (pre-deploy)

- `node scripts/pill/test.mjs`: **55 passed, 0 failed** (dataset/manifest integrity, coverage, classifications, 65 conflicts retained, legacy fix, synthetic and published search tests, ambiguity/no false-exact, grouping, codec, benchmark baseline comparison, static disclaimer/links/storage/SW/privacy checks).
- `BENCHMARK_VERIFY_SOURCE=0 node scripts/pill/benchmark.mjs`: **identical metrics to the POC baseline** — 1,200 records / 600 untouched holdout; exact-match designation 958/958 = 100% (holdout 479/479 = 100%); false-positive exact 0 (holdout 0); unique-exact top-1 125/125 = 100% (holdout 64/64 = 100%); strict target top-1 28.0% (holdout 28.5%); top-5 recall 62.75% (holdout 62.33%); target in 50-result page 91.6% (holdout 91.3%); partial/transcription/missing/ambiguous/discontinued/incomplete challenge sets unchanged from the POC.
- POC fresh-source verification (last POC cloud run): openFDA 1,195/1,200 verified (5 live/export representation differences), DailyMed 1,106 verified, 0 mismatches, 8 archived labels unavailable, 0 fetch failures; 1,089 raw temp XML files written and deleted.
- Existing CopHub gates all pass: security audit (298 build files scanned), `smart/test.mjs` (36/36 synthetic/date; full suites pass), `smart/eval.mjs` (critical K.S.A. 8-1703 10/10; incremental typing 106/106), `smart/prefix-regression.mjs`, news fixtures, `infra/test-core.cjs` (49/49), `legal/test-legal.mjs` (18/18), `sync:verify`, `tsc --noEmit`, and beta static export build.
- Local emulated UI harness against the beta static export: **72/72 passed** across Pixel 7 Chromium (dark), iPhone 13 WebKit (light) and Desktop Chromium, plus desktop large-text and 320 px dark layout checks. Covers Quick Tools entry, no new bottom nav tab, existing Lookup searches (`inter`, `interl`, `interlock`, `no insur`, `failed to use headlights`), disclaimer, offline card metadata, unique exact controlled record, detail federal/Kansas/labeler separation and bases, copy text, photo placeholder, shared-exact ambiguity/grouping/fallback, partial/transcription approximate-only, missing record, Kansas-only CV, source-conflict display and detail, NDC/package/RxCUI/ingredient/name filters, historical/current, physical/schedule filters, search-as-you-type concurrency, pagination and clear filters; same-origin requests only; no camera APIs; no overflow; no page errors.
- Local offline/PWA harness (Chromium persistent profile with service worker): **22/22 passed** — SW shell active, no auto pill cache, explicit download progress/cancel, versioned pointer + cache activation, offline airplane-mode reopen and search, update offer + atomic migration, corrupted update rejected with last good DB preserved, cancelled update preserves last good DB, tampered cached data rejected with recovery control, removal clears only pill caches/pointer and preserves legal cache marker, low-storage preflight, and lower-performance emulation (4x CPU slowdown, 1.6 Mbps, 360 px: load 22.9 s, search 576 ms, no overflow).
- Note: local emulation on `127.0.0.1` uses the production-name SW cache because the SW chooses beta only on `beta.cophub.app` / `*.pages.dev` / beta scope path. Deployed beta selects `cophub-beta-v20`.

## Performance, storage and cost

- Node benchmark: mean 51.75 ms, p50 55.38 ms, p95 72.59 ms, p99 77.67 ms, max 112.84 ms; index load 1.41 s (JSON parse 173 ms, decode 439 ms, prepare 796 ms), heap ~325 MB, RSS ~442 MB.
- Browser local load of full dataset + first search in emulation: ~0.5–1.1 s on fast desktop-class CPU; lower-performance mobile emulation loaded within 23 s at 1.6 Mbps with local search 576 ms after load.
- Offline download size: 20,720,112 bytes exact (19.76 MiB; compressed transfer ~3.79 MiB); estimated local storage ~19.78 MB plus manifest/cache overhead; low-storage preflight reserves 15% headroom.
- Added recurring cost: **$0** — static files on existing CopHub beta hosting, existing GitHub Actions minutes, free public government endpoints, no paid APIs/AI/subscriptions/photo licenses/hosting. No R2/Supabase dependency for Pill Identifier runtime.

## Privacy, security, licensing

- No account required; no search history, cloud search storage, analytics, ads, tracking, external AI, camera, microphone or location APIs; searches run locally and Pill data requests are same-origin only. CSP remains self-only for connections (existing Supabase/R2 exceptions unchanged).
- `scripts/audit-security.mjs` now asserts environment-scoped Pill offline storage, service-worker exclusion, absence of camera APIs in Pill code, exact disclaimer presence, no query appended to external links and presence of published manifest/index.
- Photo redistribution rights remain unresolved; 0 photographs are redistributed. Placeholders and official DailyMed links only; the data model retains label media metadata for a future licensed-photo architecture.

## Deployment and rollback

- Beta deployment: merge to `statewide-expansion`, push, and let/trigger `.github/workflows/cloudflare-beta.yml` on `statewide-expansion`; it builds with `NEXT_PUBLIC_APP_ENV=beta`, `NEXT_PUBLIC_DEPLOY_TARGET=cloudflare-beta`, deploys the `out/` export to Cloudflare Pages project `cophub-beta` and verifies `https://beta.cophub.app/version.json` matches the stamped build id. Production (`main`, existing production workflow/deployment) is not touched.
- Rollback: revert the integration merge commit on `statewide-expansion` (or reset the branch to the prior validated commit) and re-run `cloudflare-beta.yml`; for data-only issues, revert the pill data commit or run `pill-identifier-sync.yml` manually against a prior validated POC commit. Clients keep the last verified online database; users can remove the isolated offline pill cache at any time.

## Limitations and physical-device checklist

- Not a complete historical archive (175 historical records; openFDA removes older discontinued listings; retired Pillbox archive not ingested).
- Photographs are not redistributed; official DailyMed links/placeholders only.
- Automated official-source classification is not legal advice; 65 unresolved strength/ingredient conflicts remain displayed with both values; human legal/pharmacy review is recommended before enforcement reliance.
- Automated benchmark and source checks are not independent human pharmacy/clinical review.
- **Emulation only:** iPhone 13 WebKit and Pixel 7 Chromium emulation plus Chromium PWA emulation were used. Physical devices were not available.
- Physical-device checklist before production approval:
  1. Real iPhone Safari and Home-Screen installed PWA: open Quick Tools → Pill Identifier, verify safe areas/notch/home indicator, one-handed keyboard behavior, no layout shift, large Dynamic Type, dark mode, copy feedback, external links open in browser, offline download/progress/cancel/update/remove and airplane-mode relaunch.
  2. Real Android Chrome and installed PWA: same flows on a mid/low-end device, back gesture/button behavior, storage-quota prompts, background/kill/relaunch offline, SW update behavior.
  3. VoiceOver and TalkBack pass over search fields, color/shape chips, ambiguity warnings, conflict panels, offline progress/status and fallback links; keyboard-only desktop navigation; contrast check.
  4. Verify beta/prod isolation on real devices (storage/caches, legal database unaffected by pill removal, no automatic pill download on CopHub launch).
  5. Confirm legal/owner sign-off on controlled-substance caveats and photo licensing path (or keep placeholders) before any production merge.
