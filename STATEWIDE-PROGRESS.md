# Statewide expansion progress

Baseline: 2026-12-30
Production SHA: 44acbe66451068c43d10552b37dd0119ecb37f27
Beta SHA at first audit: 11087eec2e9c1874dbb83e385431c318d50f8e13
Rollback: rollback/statewide-baseline-2026-12-30
Development: statewide-expansion

## Legal Database, enforcement profiles, selective search and final audit (2026-12-31 UTC)

**Status: all feasible requirements from the final audit/feature prompt were implemented and tested; genuine authoritative-data limitations remain documented below and in `STATEWIDE-COMPLIANCE-MATRIX.md`.**

### Legal Database settings
- Added a native iOS-style **Settings → Legal Database** screen (`app/legal-database.tsx`) with segmented **Kansas Statutes** / **Administrative Regulations** tabs, chapter/agency search, Select All, Clear All, Reset to Defaults, enabled counts, individual iOS-style switches, local persistence and selective/complete offline downloads.
- Verified metadata (`data/legal-database.json`, built by `scripts/sync/build-legal-database-meta.mjs`) contains all **89** official K.S.A. chapters with titles fetched from `ksrevisor.gov/statutes/ksa_chNN.html` and all **117** published K.A.R. agencies from the verified full KAR corpus. No hardcoded classifications were invented.
- Search preferences are environment-scoped (`ksa.legalprefs.<env>`), default to all laws for existing/new users until changed, never delete disabled datasets, and are included in encrypted settings backups.

### Enforcement profiles and onboarding
- Optional presets: **Patrol Officer, Sheriff’s Deputy, KDWP Officer, ABC Agent, Highway Patrol, Criminal Investigator, All Kansas Laws, Custom** (`lib/legal-database.ts`). Presets only set individual chapter/agency switches and every switch remains customizable; overlapping/cross-reference chapters and agencies are included.
- First-run welcome offers optional profile selection (plus All Kansas Laws) without requiring setup. Existing users keep prior all-laws search behavior until they explicitly change preferences.

### Selective search indexes and performance
- `lib/ksa-full/worker.mjs` and `lib/kar-full/worker.mjs` now lazily load and decompress **only enabled chapters/agencies**, reuse per-worker index state, expose restricted-coverage metadata, and keep a global compact metadata citation index so exact K.S.A./K.A.R. citations resolve regardless of enabled categories.
- Smart Lookup (`lib/smart/engine.mjs` / `lib/smart/worker.mjs`) is scoped at the search-engine level for non-exact queries, while exact citations bypass scope. Disabled datasets remain in the full synced database and Search All Kansas Laws override is prominent on the lookup page and inside restricted results; restricted counts are clearly shown.
- **Measured benchmarks** (`STATEWIDE-PERFORMANCE.md`, raw runs in `benchmarks/`, local Chromium, medians of 3 runs):
  - Before (all laws, commit `4d01987`): cold startup 349 ms; KSA exact 411 ms; KSA first full-text 1,443 ms; KAR exact 410 ms; KAR first full-text 2,040 ms; storage 55 MB; cached files 91 KSA / 119 KAR.
  - After (all laws): startup 241 ms; KSA exact 427 ms; KSA first full-text 1,437 ms; KAR exact 411 ms; KAR first full-text 2,047 ms; storage 56 MB; same cache counts (full corpus).
  - After (**Patrol Officer**): startup 256 ms; KSA exact 408 ms; KSA first full-text **923 ms (~36% faster)**; KAR exact 408 ms; KAR first full-text **1,043 ms (~49% faster)**; heap 47 MB; storage **38 MB**; cached files **14 KSA / 8 KAR**.
- All-laws latency remains at baseline while representative profiles show measurable loading, cache and storage improvements.

### Fine schedule integration and camera
- Imported active schedules now enrich legal cards, citation baskets, court-cost totals and speeding calculators (`lib/fine-schedule.ts`, `app/page.tsx`, `lib/citations.ts`). Extended model supports **tiers (row or wide First/Second Offense columns), flat/percentage surcharges, mandatory appearances, court-cost exceptions, court-cost overrides, speed bands, local ordinances and custom local cards**.
- Added explicit **Take Document Photo** button using a hidden `<input type="file" accept="image/*" capture="environment">`. Camera access is only through native user gesture; no `getUserMedia`, live media stream, automatic camera initialization, or `<video>`/`<audio>` exists.
- Fine integration test passed all **26** checks including tiers, percent surcharge, court-cost override, no-court-cost exception, mandatory appearance reference flag, local ordinance override/custom card, speeding bands without a department profile, and wide-tier parsing.

### News, cheat sheets, dates, warnings and data accuracy
- News tab now has category filters **All / New laws / Amended / Repealed / Effective dates / Legal references**. `scripts/sync/emit.mjs` emits tracked repealed sections and future effective/enforcement-date watch items from verified metadata.
- Cheat sheet additions: **Legal changes & effective-date watch** and **Imported local fine schedule**; historical/repealed sections remain searchable by exact citation in Full KSA with history and inactive labels.
- KDWP reference cards and cheat guide show explicit **seasonal/location validity warnings** and the need to verify current dates, area restrictions and emergency closures on ksoutdoors.gov.
- Reference notes normalized so all **1,529** records include reference-only / not-an-offense wording; `sync:verify` now also gates Legal Database metadata, offense title/elements/classification/fine integrity, and reference notes.
- Fixed tiered-fine accuracy bug: legacy sheet strings are parsed from actual data (e.g., Dog at large 2nd offense is $100.00, not the previously hardcoded $800.00; 40-3104 remains $400/$800).

### Offline resilience, storage and upgrades
- `lib/offline-datasets.ts` implements staging-cache downloads, storage-quota prechecks, preservation of previously downloaded chapters/agencies, safe swap and cleanup; interrupted downloads leave prior data intact. Legal Database exposes **Download Enabled**, **Download Complete Database**, **Remove Offline Legal Database Files**, chapter/agency offline indicators and device storage estimates.
- Persistent-browser PWA restart test passed all **10** checks: selective cache, simulated interrupted complete download preserving cache, retry complete download (89/89 chapters, 117/117 agencies), close browser, relaunch offline, saved Legal Database preferences, offline full-text search in enabled chapter/agency, offline exact citations including disabled chapter 21 and K.A.R. 68-1-1b, storage within quota.
- Safe upgrade test from prior production build passed **15/15** Chromium and **15/15** WebKit iPhone; citation redesign **74/74** both; auto-statute **10/10** both; expansion **27/27** both; regression **51/51** Chromium and **54/54** WebKit iPhone (updated to actual Dog-at-large tier fine).

### Beta-only automated synchronization
- Added `.github/workflows/beta-sync.yml` (canonical source copy and installed in the `KSA-Lookup-Beta` repository). The job is guarded by `if: github.repository == 'idlerope641/KSA-Lookup-Beta'`, clones `KSA-Lookup` source read-only over public HTTPS **without credentials**, syncs tracked/full KSA/KAR/KDWP/federal data, builds with `NEXT_PUBLIC_BASE_PATH=/KSA-Lookup-Beta`, and commits/pushes only `docs` to the Beta repository using the Beta repo's scoped token. Production cannot be modified by this workflow. Security audit statically checks the guard, permissions and credential-free source clone. The scheduled GitHub run was not manually dispatched in this session; all commands were executed locally and passed.

### Final verification (this revision)
- `npx tsc --noEmit`: passed.
- Production-path and isolated Beta builds: passed; Smart index **2,084** docs.
- `sync:verify`: **OK** — 512 tracked statutes, 220 KAR Agency 115 policies, 13 KDWP documents, 1,529 legal references, full KSA **30,981 active / 14,033 repealed**, all-agency KAR **18,934 policies / 117 agencies**, Legal Database **89 chapters / 117 agencies**.
- `security:audit`: **OK** — no camera/mic/AI/analytics code, no external parser endpoints, no unapproved model/assets, beta workflow isolation checks, environment isolation intact.
- Smart Lookup **226/226**, synthetic/date **12/12**.
- Legal Database probe: **26** checks passed (chapter/agency rows, official titles, search, individual toggles, presets, select/clear/reset, persistence, restricted search, Search All override, global exact citation, selective offline).
- Mobile WebKit Legal Database probe: **7** checks passed, 390 px no horizontal overflow.
- Fine integration probe: **26** checks passed; legacy fine CSV/PDF/XLSX import and OCR probes passed; OCR **94%** confidence.
- News/cheat sheet/KDWP warning probe: **12** checks passed.
- Settings encrypted backup with legal preferences probe: passed; department migration/encryption probe: **7/7**.
- Persistent PWA offline restart probe: **10/10**.
- Compact/actual full corpus probes, category probe, etc.: all passed.
- Live Beta smoke: **17/17** checks (version, welcome profiles, Legal Database rows/preset/selective offline, fine import/tier/basket/speeding integration, active camera input, News categories, KDWP warning, no external resources, no page errors).

### Beta deployment (isolated)
- Beta repo commit **a2a9f1b** (includes `.github/workflows/beta-sync.yml`); live Beta version **bbaf58219850** at https://idlerope641.github.io/KSA-Lookup-Beta/.
- Live Beta regression **51/51** Chromium and **54/54** WebKit iPhone.
- Development branch implementation commit **7c0593f**; docs commit follows.
- Production untouched: remote `main` remains **44acbe66451068c43d10552b37dd0119ecb37f27**; live production version **0722b393b1cd**.

### Remaining limitations
- **KDWP dynamic emergency closures/notices** are authoritative snapshot pages, not a real-time feed; verify ksoutdoors.gov before enforcement. Some KDWP routes return HTTP 403 to automation.
- **Case law** remains a verified 34-decision metadata index (no holdings); `kscourts.gov` Cloudflare blocks automated refresh.
- **Federal references** are a selected authoritative set (28 sources / 782 excerpts), not all federal law.
- **Legal classifications/elements** are validated for presence/consistency and sourced from the official sheet/statutes; they are not a substitute for legal review. Fine schedule entries remain sheet-based references until reviewed/activated by the user.
- **Push notifications** remain deferred (no backend).
- **Scheduled beta-only GitHub Actions run** was not dispatched from this session; workflow installed and statically audited, local equivalent commands verified.
- The literal original 24-section master-prompt text was not accessible in the workspace/context; the matrix maps every requirement preserved in the supplied audit/feature prompt and prior master-prompt summary.

## Final corpus expansion and compliance revision (2026-12-30/31 UTC)

**Status: substantial corpus and feature work completed; not every legal-data requirement is exhaustive.** See `STATEWIDE-COMPLIANCE-MATRIX.md` for the requirement-by-requirement status. The literal original 24-section prompt was not available in the repo/context, so the matrix maps the explicit preserved requirements and phase headings without inventing missing sections.

### Coverage and implementation added
- **Complete official K.S.A. corpus:** `scripts/sync/fetch-ksa-full.mjs` fetched and re-parsed **45,014** official Revisor pages across all **89** chapters: **45,009** chapter-index records plus all **2,725** XML-only pages. Independent page-level classification found **30,981 active** (including **5** XML-only sections verified active and merged) and **14,033 repealed/inactive** chapter-index records. **0** failures, **0** unverified active-index records, **2,725/2,725** XML-only pages independently verified. Client dataset `public/ksa-full/` is **16.01 MB** compressed with **52,800,006** active text characters. Exact citations (including trailing-letter and comma citations), titles, keywords and full text are searchable via `lib/ksa-full/worker.mjs` and `app/full-ksa.tsx`. Exact citations resolve from compact metadata; full-corpus search only loads when the user opens Full KSA (the All tab shows an explicit action instead of auto-downloading 16 MB).
- **All-agency K.A.R. corpus:** `scripts/sync/fetch-kar-full.mjs` crawled all **117** published agencies from rules.ks.gov: **18,934** policies (**9,989 effective**, **8,945 ineffective**), **0** failures, **26,833,532** characters, **8.43 MB** agency gzip data. Client dataset `public/kar-full/` is **9.08 MB** compressed. Citation, agency, title and full-text search plus offline download are integrated through `lib/kar-full/worker.mjs` and `app/full-kar.tsx`. Incremental metadata updates run on each sync; full wording refresh is forced weekly or with `--force`.
- **Fine-schedule import and review:** added **Fines** tab (`app/fine-schedule.tsx`, `lib/fine-import.ts`, `lib/fine-schedule.ts`) with local-only parsers for CSV/TSV/TXT, XLSX/XLS/ODS, PDF and photos (local Tesseract OCR), manual row editing/adding/removal, per-row matching against the official K.S.A. metadata, uncertainty flags, mandatory per-row review/rejection, final source-review confirmation, and environment-scoped local activation. No camera, upload, CDN, or external inference is used. Vendor assets are shipped under `public/vendor/{pdf,xlsx,tesseract}` and explicitly allowlisted by the security audit.
- **Optional/encrypted department profiles:** new users start with **no department profile or Atchison defaults**; a one-time migration marker prevents new users from later being migrated when they save settings/favorites, while legacy Atchison users are migrated once. Encrypted AES-GCM/PBKDF2 export/import, wrong-password/corruption rejection, explicit Atchison selection and profile removal persistence are verified. General Cheat sheet content (10-codes, phonetic alphabet, legal-reference guide, case-law index) remains visible without a department profile.
- **Categories:** generic Legal References filter replaced with **K.A.R.**, **KDWP**, **Case Law** and **Federal**, plus **Full KSA** and **Fines** surfaces.
- **KDWP snapshot:** **13** official documents, **833,822** characters, **515** searchable excerpts: 3 official summary PDFs + 10 current web pages including seasonal rules, licenses/fees, required boating equipment, fall 2026 FAQ, Newsroom notices and waterfowl reports with area conditions/closures.
- **Federal references:** **28** official sources (**19** U.S. Code sections from govinfo.gov + **9** C.F.R. parts from ecfr.gov), **782** searchable excerpts. Case law remains **34** verified metadata records with official kscourts.gov links; Cloudflare blocks automated Node sync, so refresh is manual/browser-assisted.
- **Legal-reference index / Smart index:** **1,529** legal references, **2,084** Smart index docs, **512** verified tracked statutes.
- **Automation and gates:** workflow now runs full KSA sync, full KAR sync, client builds, tracked syncs, reference/news builds, extended verify and security audit. Full-KSA sync detects chapter inventory changes by hash; full-KAR sync compares policy metadata and does a weekly full wording refresh. `sync:verify` now gates full KSA and all-agency KAR counts, files, bytes, statuses and checkpoints.
- **Offline/storage/mobile:** full KSA and KAR datasets have explicit download/remove controls, chapter/agency counts, compressed-size and device-usage estimates; caches are environment-scoped. A WebKit cache-replacement issue was fixed by recreating the dataset cache before full downloads. WebKit iPhone 390px metrics: first full-KSA full-text search **~2.3 s**, KAR exact **~0.5 s**, KAR first full-text **~1.0 s**, full KSA download **~3.8 s**, full KAR download **~4.9 s**, total device cache **~66 MB** (1,000 MB test quota), no horizontal overflow, offline exact citations for both corpora passed.

### Final verification results (executed)
- `npx tsc --noEmit`: passed.
- Builds: production-path build and isolated `NEXT_PUBLIC_BASE_PATH=/KSA-Lookup-Beta` build passed; prebuild generated Smart index **2,084** docs and both full-corpus client datasets.
- `node scripts/sync/verify.mjs`: **OK** — 512 tracked statutes, 512 tracked, 5 unresolved, 14 discovered, 385 statewide reference statutes, 220 KAR Agency 115 policies, 13 KDWP documents, 1,529 legal references, KSA inventory reconciled, full KSA **30,981 active / 14,033 repealed**, all-agency KAR **18,934 policies / 117 agencies**.
- `node scripts/audit-security.mjs`: **OK** — 2,084 Smart docs, 512 statutes, 1,529 legal references, 269 built files scanned; no camera/mic/AI/analytics code, no external parser endpoints, no unapproved model assets, environment isolation intact.
- Smart Lookup: **226/226**; synthetic/date: **12/12**.
- Local Beta build regression (legacy Atchison-user harness): **51/51** Chromium; **54/54** WebKit iPhone.
- Citation redesign: **74/74** Chromium; **74/74** WebKit iPhone.
- Auto-statute: **10/10** Chromium; **10/10** WebKit iPhone.
- Expansion suite: **27/27** Chromium; **27/27** WebKit iPhone.
- Full KSA probe: 12 checks passed (exact citations, XML-only active section, no auto 16 MB load in All, title/body search, 89/89 offline download, offline full-text/exact, storage, no CDN).
- Full KAR probe: 12 checks passed (all-agency summary, exact citations 115-25-9/68-1-1b/5-1-1, revoked 115-2-7 inactive label, full-text, 117/117 offline download, offline exact/full-text, no CDN).
- Fine-schedule probes: CSV/PDF/XLSX all checks passed; local image OCR **3/3** checks passed at **94%** confidence; parser assets local.
- Department migration/encryption probe: **7/7** passed.
- WebKit iPhone full-corpus mobile performance probe: all checks passed (metrics above).

### Beta deployment (isolated)
- Beta repo: `KSA-Lookup-Beta` commit **297872b** (`Deploy full KSA/KAR corpus, fine-schedule import and compliance revision to beta`).
- Live Beta version: **2503b545fcb4** at https://idlerope641.github.io/KSA-Lookup-Beta/.
- Live Beta checks passed: version; regression **51/51** Chromium and **54/54** WebKit iPhone; live final smoke **12/12** (Full KSA counts/exact/full-text, KAR all-agency exact/full-text, fine-schedule CSV import/match/review gate/activation, no external resources, no page errors).
- Development branch commit with implementation: **4d01987**.
- Production untouched: remote `main` remains **44acbe66451068c43d10552b37dd0119ecb37f27**; live production version remains **0722b393b1cd**.

### Remaining limitations / not claimed complete
- **KDWP live emergency closures/notices are a snapshot, not real-time/exhaustive:** 13 official documents include notices and waterfowl reports, but dynamic alerts/location closures must be verified on ksoutdoors.gov; some KDWP routes returned HTTP 403 to automated fetch.
- **Case law is metadata-only** (34 decisions), not full opinions/holdings; kscourts.gov Cloudflare blocks automated refresh.
- **Federal coverage is a selected set** (28 sources / 782 excerpts), not all federal law.
- **Scheduled GitHub Actions workflow was not dispatched** because it could update production; all workflow commands were executed locally and passed.
- **Push notifications remain deferred** (see `STATEWIDE-PUSH-FEASIBILITY.md`); in-app News/What’s New are retained.
- Original literal 24-section prompt unavailable; matrix covers all recoverable explicit requirements and phase headings.

---

## Earlier phase record (preserved from previous revision; superseded where noted above)

Baseline: 2026-12-30
Production SHA: 44acbe66451068c43d10552b37dd0119ecb37f27
Beta SHA at audit: 11087eec2e9c1874dbb83e385431c318d50f8e13
Rollback: rollback/statewide-baseline-2026-12-30
Development: statewide-expansion

## Phase 1 — completed
- Created rollback and development branches from exact production SHA.
- Inspected package manifest, main UI, citation UI, environment isolation, service worker, search, sync discovery, parser, verification, coverage policy and index builder.
- Baseline counts: 512 statute records, 512 tracked sections, 156 original offense rows, 385 statewide cards, 15 discovered rows. Counts are not additive.
- Executed fresh baseline checks in the checkout: Smart Lookup 223/223, synthetic/date 12/12, sync verify OK, coverage audit OK, production build OK, local Chromium regression 51/51.
- Identified baseline gaps: coverage audit only chapters 8/21/22/41; discovery quarantines outside selected enforcement chapters; purchase/repeal parser could mark active text mentioning "repealed" as repealed; Atchison court costs and speeding bands hardcoded; KAR/KDWP absent.

## Phase 2 — completed
- Added `scripts/sync/inventory.mjs`; built `data/ksa-inventory.json` and `data/ksa-inventory-status.json` from the official Revisor XML and all 89 chapter indexes.
- Reconciled all 47,734 official XML sections: 45,009 active chapter-index entries + 2,725 inactive XML-only pages; 0 chapter failures; 0 index-only entries.
- Reconciled all 512 tracked sections: 512 active/official, 0 missing from XML, 0 URL or caption mismatches after fixes. Three subsection codes (`41-2702(d)(2)`, `65-4160(a)`, `21-3764(d)`) map to their official base sections.
- Added `scripts/sync/reconcile-tracked.mjs` and fixed four authoritative mismatches: `8-1102` (abandoned vehicle section URL), `21-5407a` (Encouraging suicide), `21-6205a` (Criminal desecration URL), `21-5705a` (official repealed; stale discovered card retired).
- Hardened `parseStatute` in `scripts/sync/lib.mjs` and `scripts/sync/fetch.mjs` to parse history-only repealed pages and ignore repeal references in active body text.
- Fresh `sync:fetch` verified 512/512 with 0 errors; `sync:verify` OK; Smart Lookup 223/223 and synthetic 12/12 after reconciliation.

## Phase 3 — completed
- Added `scripts/sync/fetch-kar.mjs`: fetches all Agency 115 (Kansas Department of Wildlife and Parks) policies from the official Kansas Secretary of State `rules.ks.gov` policy-library API, including citations, titles, effective status, article, source URLs and accessible HTML text.
- `data/kar.json` / `data/kar-status.json`: 220 policies across 33 articles (198 effective, 22 ineffective); complete fetch, 0 failures; data left untouched on partial failure.
- Added `scripts/sync/fetch-kdwp.mjs`: discovers the official Hunting & Furharvesting, Fishing, and Boating Regulations Summary PDFs linked from the KDWP Regulations & Statutes page, extracts full text, and records SHA-256 hashes and source URLs.
- `data/kdwp.json` / `data/kdwp-status.json`: 3 official KDWP regulation summaries, 680,807 characters extracted, 0 failures.
- Both datasets are labeled as legal references, not offenses; no fines or elements are invented.

## Phase 4 — completed
- Added npm scripts `sync:inventory`, `sync:reconcile`, `sync:kar`, `sync:kdwp`, and `sync:references`.
- Extended `.github/workflows/legislative-sync.yml` to run inventory reconciliation, tracked URL/caption reconciliation, KAR sync and KDWP sync before validation, with build-change detection for the new datasets.
- Extended `scripts/sync/verify.mjs` to gate on inventory reconciliation, tracked URL/caption mismatches, KAR policy integrity/counts, and KDWP document integrity/hashes; fresh verify passes.
- All sync scripts only write after complete success, preventing partial or failed fetches from replacing committed legal data.
## Phase 5 — completed
- Added `scripts/sync/build-references.mjs` and `data/references.json` / `data/references-status.json`: 626 legal reference records (198 effective KAR Agency 115 policies + 428 KDWP searchable chunks from 3 official summaries).
- Added `lib/references.ts`, local Smart index support (reference text indexing, exact `K.A.R.` citation lookup, reference-intent gate so generic no-match queries are not answered by reference text), and conventional fallback search support.
- Added a **Legal References** filter and distinct reference cards showing K.A.R./KDWP badges, citation, issuing authority, “Reference only · not an offense”, expandable text and official source link; reference cards are never added to the citation basket.
- Updated Settings counts to distinguish offense cards from legal references.
- Smart Lookup eval: 226/226 (including 3 reference cases); synthetic 12/12; sync verify OK; local Chromium regression 51/51; Smart index build 562 ms from cache.

## Phase 6 — completed
- Added bundled default profile `data/departments/atchison.json` and `lib/departments.ts` with strict profile validation, environment-scoped `localStorage` persistence (`ksa.department.<env>`), default fallback and export/import helpers.
- Added the Settings **Department profile** section (`app/department-settings.tsx`): shows active profile, court cost, school-zone add, speeding bands and ordinances; supports Export Profile, Import Profile validation and restoring Atchison PD defaults without resetting citations/settings.
- Removed hardcoded Atchison court cost/speeding/ordinance values from active UI: Speeding calculator, Cheat sheet, lookup cards and citation-basket totals now use the active department profile.
- Browser probe passed export/import/persistence/invalid-rejection/reset checks and profile-driven Speeding/Cheat sheet behavior.

## Phase 7 — completed
- Added `app/welcome.tsx` first-launch welcome dialog covering official law search, legal-reference labeling, department profiles, and private/offline storage.
- Added first-run gating (`ksa.welcome.v1`), suppresses What’s New while welcome is open, provides “Get Started” and “Department Settings” actions, and adds “Show Welcome” in Settings for reopening.
- Browser probe passed first-launch display, settings handoff, persistence after reload, reopen from Settings, and dismissal.

## Phase 8 — completed
- **Case law:** added `data/case-law.json` with 34 published Kansas Supreme Court/Court of Appeals decision metadata records (17 Supreme Court, 17 Court of Appeals) from the official Kansas Judicial Branch Decisions page; each links to the official decision PDF/source. No holdings are summarized; metadata only. Integrated into Legal References filter/search (including docket-number exact lookup) and reference cards.
- **News:** added `scripts/sync/build-news.mjs` and `data/reference-news.json` / `lib/reference-news.ts` generating KAR, KDWP, case-law and reference-index update items; merged into the News tab offline; News cards now link to official sources.
- **Cheat sheets:** added collapsible **Legal reference quick guide** and **Published case law index** cards with counts and official links.
- Browser probe passed case-law search by name/docket, Legal References filter, Cheat sheet guides and reference News items.
- Documented limitation: `kscourts.gov` blocks automated Node sync via Cloudflare, so case-law metadata is a verified snapshot; full opinions are not stored or summarized.

## Phase 9 — completed
- Documented push feasibility in `STATEWIDE-PUSH-FEASIBILITY.md`: remote Web Push is not feasible on static GitHub Pages without a backend/subscription store and secrets; iOS has no background polling; in-app What’s New/News update notices are retained. No push, camera, microphone, analytics or external inference code was added.

## Phase 10 — completed
- Added `scripts/audit-security.mjs` and `npm run security:audit`: scans source and built files for camera/mic APIs, media elements, model/WASM assets, analytics/AI/cloud SDKs and external client fetch targets; verifies beta/prod service-worker cache isolation, citation IndexedDB isolation and environment-scoped department storage.
- Audit result: `SECURITY AUDIT OK` (1,215 index docs, 512 statutes, 660 legal references, 45 built files scanned).
- Migration compatibility preserved: citation IndexedDB schema/names untouched; new localStorage keys are additive and environment-scoped; existing profile/citation data remain intact; welcome/What’s New gating is non-destructive. Workflow includes the security audit step.
- Reference datasets are bundled into the Smart index/News/Cheat sheet so legal references, case-law metadata and update notices work offline.

## Phase 11 — completed
- Final verification in checkout against the isolated Beta build:
  - Smart Lookup 226/226; synthetic/date checks 12/12.
  - `sync:verify` OK: 512 statutes, 512 tracked, 5 unresolved, 14 discovered, 385 statewide reference statutes, 220 KAR policies, 3 KDWP documents, 660 legal references, KSA inventory reconciled.
  - `security:audit` OK: 1,215 Smart index docs (512 statutes, 660 references), 45 built files scanned; no camera/mic/AI/analytics/model assets; environment isolation intact.
  - Chromium local regression 51/51; WebKit iPhone regression 54/54.
  - Citation redesign regression: 74/74 Chromium and 74/74 WebKit iPhone (creation, drafts, search, filters, detail navigation/scroll, swipe/detail delete, export/import, fresh device, offline, light/dark/large text).
  - Auto-statute regression: 10/10 Chromium + 10/10 WebKit iPhone (including legacy citation migration).
  - Expansion regression: 22/22 Chromium + 22/22 WebKit iPhone (welcome, KAR/KDWP/case-law references, Legal References filter, News, Cheat sheet, department import/export, offline, isolation).
  - Production-build upgrade test: 15/15 Chromium + 15/15 WebKit iPhone (old prod citation/draft/settings/cache survived; legacy `Fail to Yield` auto-statute migration verified separately).
- Deployed **Beta only**: https://idlerope641.github.io/KSA-Lookup-Beta/
  - Beta live version: `1fc390dee9cd`
  - Beta repo commit: `3f5b0e1` (`KSA-Lookup-Beta`)
  - Live Beta smoke checks passed in Chromium and WebKit iPhone: version, first-run welcome, What’s New once, KAR/case-law/KDWP reference cards, offense search, Legal References filter, News, Cheat sheet, Settings/profile controls, offline reference search, no external requests/page errors.
- Production `KSA-Lookup` repo/main and `docs/` were not modified or deployed by this work.

## Known limitations
- KAR integration covers Agency 115 (Kansas Department of Wildlife and Parks) policies; other KAR agencies are not imported.
- Case law is a verified metadata index of published Kansas appellate decisions, not full opinions or holding summaries. `kscourts.gov` blocks automated Node sync via Cloudflare, so metadata refresh is manual/browser-assisted.
- Push notifications are not implemented (see `STATEWIDE-PUSH-FEASIBILITY.md`); in-app News/What’s New remain the update mechanism.
- KDWP content uses official regulation summary PDFs; season dates/notices should be checked on ksoutdoors.gov before enforcement.
- Physical iPhone hardware was not tested; iPhone checks used WebKit iPhone emulation.

## Rollback
Production rollback branch: `rollback/statewide-baseline-2026-12-30` (production baseline `44acbe66451068c43d10552b37dd0119ecb37f27`).
Beta rollback: `KSA-Lookup-Beta` commit `11087ee` before `3f5b0e1`.

## Revision — compliance audit follow-up (2026-12-30)
- Added `STATEWIDE-COMPLIANCE-MATRIX.md` with requirement-by-requirement status and gaps.
- New-user department profile is optional with **no Atchison defaults**; existing Atchison users are migrated from legacy local storage; encrypted AES-GCM/PBKDF2 department export/import verified (wrong password/corrupt rejected, no plaintext).
- Search categories split into **K.A.R.**, **KDWP**, **Case Law** and **Federal** (generic Legal References filter removed).
- KDWP expanded to **10 official documents** (3 PDFs + 7 current web pages; 778,712 characters) and **484 searchable excerpts**.
- Federal references expanded to **18 official U.S. Code/C.F.R. sources** (12 USC + 6 CFR) with **687 searchable excerpts**; legal references total **1,403**; Smart index **1,958 docs / 6,170 KB**.
- Beta revision deployed: live version **51866e52f93d**, beta repo commit **33b99f5**, development commit **24cffa6**; production remains untouched (live build from baseline main `44acbe6`).
- Outstanding gaps explicitly retained: **44,497 active-index KSA sections lack full-text import/search**; KAR platform-wide coverage is 117 agencies/~18,934 policies but only Agency 115 (220 policies) is integrated; KDWP emergency notices/location-specific sync incomplete; fine schedule import (OCR/PDF/CSV/Excel review queue) not implemented; case law remains metadata-only; push deferred.

## Release gates
No production merge or deployment without explicit approval. No claim of complete coverage until official chapter and XML inventories reconcile. Never replace verified data with failed or partial fetches. Do not label general legal references as offenses. Preserve citation snapshots and environment-specific IndexedDB/cache isolation. No paid services or automatic camera access. Execute baseline and expanded tests in a real checkout before deployment. Record actual results and unresolved gaps here.

## Master-prompt revision — compact Settings, department sharing, legislative News, Welcome Configure step (2026-12-31 UTC)

**Status: implemented, tested locally against the isolated Beta build, and deployed through the Beta-only GitHub workflow; exact live version/Beta commit are recorded in the final release note below. Production remains untouched.**

### Navigation and fine-schedule relocation
- Removed the standalone **Fines** tab from main navigation. Main nav is now exactly **Lookup / Cheat sheet / Citations / News**.
- The complete Fine Schedule interface (Photo Library, Take Photo, Choose File, Add Entry Manually, review queue, activation confirmation, active schedule management) is mounted once inside **Settings → Department Profile → Fine Schedule**. There is no duplicate fine UI or duplicate mounted fine panel.
- Imported fine schedules still enrich lookup cards, local-ordinance cards, citation baskets, court-cost totals and speeding calculations. Relocated-UI browser checks passed **19/19** import checks and **25/25** card/basket/speeding integration checks (CSV, PDF, XLSX, wide-tier CSV, camera capture input, mandatory appearance, exceptions/overrides).

### Settings redesign and Department Profile
- Rebuilt Settings as compact iOS-style grouped rows with icons, subtitles, chevrons and the exact required order: **Configuration** — Department Profile, Legal Database, News Preferences, Appearance, Offline Storage, Citation Backup; **About & Support** — Welcome Guide, Share App, About KSA Lookup.
- Department Profile main row is collapsed by default when Settings opens. Expanding it reveals ten individually collapsible, default-collapsed subsections: Department Name, Court Costs, Fine Schedule, Speeding Fines, School-Zone Penalties, Local Ordinances, Additional Fees & Exceptions, Share Department Profile, Import Department Profile, Remove Department Profile. Values save automatically and survive collapse/reopen.
- Court Costs remain manual, independent of fine schedules, and are never invented. UI distinguishes base fine, additional fees, court costs, total payable and mandatory appearance (M/A).
- Department profiles/fine rows remain environment-scoped and preserve existing Atchison/non-Atchison/custom profiles.

### Department sharing and onboarding
- Share Department Profile / Import Department Profile share the complete department configuration plus active fine-schedule rows in a validated v2 file; personal citations, drafts, citizen data, unrelated settings and legal-search preferences are excluded. Import validates malformed files, previews name/revision/configuration, confirms before replacing an existing department, supports encrypted, unencrypted and legacy v1 encrypted files, and explains independent local copies without automatic synchronization.
- Password protection is optional and off by default; password fields appear only when enabled. Export-password wording distinguishes it from an app login and states that a forgotten export password cannot be recovered.
- One-time onboarding prompt is persisted; new users default to the Welcome walkthrough, existing Atchison users migrate automatically, non-Atchison profiles are untouched, and existing users preserve all-laws behavior.
- **Welcome redesign:** radio choices General Law Enforcement (default/recommended), Specialized Enforcement (Patrol, Sheriff, KDWP, ABC, Highway Patrol, Criminal Investigations), All Kansas Laws and Customize My Database. Every preset remains fully customizable; exact citations and Search All still bypass restrictions; News, fine-schedule import and iPhone/Android installation are explained.
- **Configure Your Department step:** after Get Started, a user without a department sees the mockup-matched iOS step inside the Welcome walkthrough: “Welcome to KSA Lookup,” blue building icon, centered title/description, numbered 1–3 rows, primary **Set Up My Department**, outlined **Import Existing Department Profile**, **Skip for Now**, and footer “You can configure your department anytime in Settings.” Layout, ordering, 60 px touch targets, centered icon/title, light/dark styles and mobile fit are verified (**3/3** design checks; screenshots saved in the external selftest folder). Modal scroll resets to the top when advancing steps.

### Legal Database defaults and presets
- Added **General Law Enforcement** as the new-user default (14 chapters / 7 agencies: core motor vehicle, criminal/procedure, family/minors, wildlife, alcohol, protective proceedings, civil protection orders, public health and core agencies). Genuinely new users receive it; existing users with legacy data keep their previous all-laws (89/117) behavior.
- Presets include General Law Enforcement, Patrol Officer, Sheriff’s Deputy, KDWP Officer, ABC Agent, Highway Patrol, Criminal Investigator, All Kansas Laws and Custom. Manual edits become Custom while retaining `basePreset`; switching away from Custom requires confirmation; **Reset to Preset** restores the base. All 89 chapters and 117 agencies remain individually switchable.

### Share App (Settings → About & Support)
- Share App opens a clean **Share KSA Lookup** sheet with **Share App Only**, **Share App & Department Profile**, and **Cancel**.
- **Share App Only** uses native Web Share with the correct environment URL (Beta shares only the Beta URL) and concise Safari/Chrome installation instructions; clipboard/manual fallback is retained.
- **Share App & Department Profile** sends the app URL, install/import instructions and the complete department profile file in one native share payload when `navigator.canShare({ files, text })` is supported. Password protection is optional and off by default; personal citations/drafts/citizen data are excluded. If the browser cannot combine link+file, the app invitation/instructions are copied and the profile file is shared/downloaded separately with a clear explanation. The option is disabled with an explanation when no department profile exists.
- Standalone **Share Department Profile** remains inside Department Profile settings for officers who already have the app.
- Combined sharing was verified in **emulated Android Chrome (Pixel 7 / Chromium)** and **emulated iPhone Safari (iPhone 13 / WebKit)** for native payload correctness, fallback, layout/overflow and page errors (**16/16** checks). Physical iPhone/Android hardware was not available; the share sheet itself is implemented with the platform Web Share API and was verified via controlled browser stubs, not by sending real texts/emails.

### News and legislative/regulatory monitoring
- Added `scripts/sync/fetch-legislative-news.mjs` using the official Kansas Legislature REST API (`https://kslegislature.gov/api/v1/`): fetched **1,483 bills** and **305 governor actions** for biennium `b2025_26`, and bundled **25 verified items** with statuses: Proposed—Not Law (3), Under Consideration (2), Enacted—Not Yet Effective (1), Enacted—Effective Date Pending Verification (7), Currently Effective (1), Amended (1), Vetoed (4), Failed/Withdrawn (6).
- Official statuses are distinct; proposed/pending/failed/vetoed measures carry “not enforceable law” banners and never claim effective/enforceable status. Effective-date wording is preserved; only explicit calendar dates are normalized and future explicit dates appear in the **Upcoming** section. Status changes create new item IDs; dismissed items remain dismissed; read/unread and Mark All Read persist in environment-scoped storage.
- Added a real official introduced-vs-enrolled amendment diff for SB300 (word-level diff, 6 removed and 6 added passages, links to both official PDFs) and UI rendering for amendment diffs and repeal/replacement metadata.
- Added **News Preferences** with All News override, All Legislative News, My Legal Categories (prioritizes relevant enabled chapters/agencies without hiding statewide updates), Proposed, Enacted, Upcoming, Amendments, Repeals, Administrative Regulations, KDWP and Case Law toggles. News categories/filters now include Proposed, In Progress, Enacted, Upcoming, Amendments, Repeals, Administrative Regulations, KDWP and Case Law. Disabled categories are hidden, not discarded; All News override restores them.
- Active-session checks run at least daily, on reconnect and on return to the app. A failed source check preserves cached items and displays a stale/failure indicator with last success time. In-app badges/checks are implemented; background push notifications remain deferred (no server infrastructure, accounts, paid services or recurring costs).
- Reference News items now label official KAR and KDWP snapshots as Administrative Regulation / KDWP Update and case-law metadata as Case Law. **Limitation:** continuous official feeds for KAR proposed rulemaking/hearings/emergency notices and dynamic KDWP closures are not available through the official API used here; those remain verified snapshots with official-source links, not real-time notice monitoring. Case-law refresh remains limited by kscourts.gov Cloudflare controls. These limitations are not claimed complete.
- Controlled fixture regression `npm run test:news` passed **15/15** (all status labels plus real official examples and amendment diff). Browser checks in `statewide-v2-test.cjs` verified status banners, Upcoming section, real amendment diff, preferences/toggles, My Legal Categories ordering, unread/read/Mark All Read, dismiss persistence and source-failure preservation.

### Verification and benchmarks
- `npx tsc --noEmit`: passed. Next static Beta build: passed. `sync:verify`: passed. `security:audit`: passed (no camera/mic/AI/analytics code, no external parser endpoints, environment isolation intact). `smart:test`: **226/226** plus synthetic/date **12/12**. News fixtures: **15/15**.
- New end-to-end Beta suite `selftest/embed/statewide-v2-test.cjs`: **78/78** checks passed (new-user onboarding, Configure design/flow, General default, legacy all-laws/Atchison preservation, nav/no Fines tab, compact Settings order, Department Profile subsections, Fine Schedule relocation, presets/confirmation/reset, department auto-save/collapse preservation, Share App sheet options, combined native share payload, encrypted share/import round-trip, fallback, onboarding import, disabled option, News statuses/upcoming/amendments/preferences/unread/dismiss/stale, Welcome reopen).
- Relocated fine import/UI suite: **19/19**; relocated fine integration suite: **25/25**. Welcome Configure design light/dark checks: **3/3**. Emulated mobile combined share suite: **16/16**.
- Benchmarks (`STATEWIDE-PERFORMANCE.md`, raw `benchmarks/after-general-*.json`, `after-patrol-*.json`, `after-all-*.json`; Chromium local, median of 3): new-user General profile cold startup **226 ms**, exact KSA **408 ms**, first/subsequent KSA **923 / 567 ms**, exact KAR **409 ms**, first/subsequent KAR **1,035 / 83 ms**, natural Smart **1,903 ms**, heap **70 MB**, storage **39 MB**, cached KSA/KAR **17/10**; all-laws: cold **228 ms**, KSA **1,440 / 564 ms**, KAR **2,051 / 84 ms**, natural **1,998 ms**, heap **87 MB**, storage **56 MB**, cached **91/119**.

### Beta-only workflow execution
- The Beta-only workflow was executed on GitHub in `idlerope641/KSA-Lookup-Beta` (run `52982439000`). The first dispatch exposed an external official-source failure (rules.ks.gov HTTP 405 from the GitHub runner) in `sync:karfull`; because sync scripts preserve prior verified data, the workflow was hardened to keep previously verified committed data with warnings on failed remote refresh while still gating `sync:verify`, security audit, Beta build and Beta-only push. No production repository or production deployment was touched.
- Final workflow outcome, live Beta version, and Beta repo commit: see **Final Beta release note** below.

### Final Beta release note (2026-12-31 UTC)
- **Beta-only GitHub workflow:** run `52982439000` completed **success** on `idlerope641/KSA-Lookup-Beta`; all steps passed (read-only source clone, KSA sync, KAR/KDWP/federal/news sync with prior-data preservation on remote warnings, `sync:verify`, security audit, Beta build, stage/stamp, Beta-only guard, Beta push, Pages deployment). The first diagnostic run `52982075732` failed only at external `sync:karfull` HTTP 405 before workflow hardening; no deployment was produced by that run.
- **Live Beta URL:** https://idlerope641.github.io/KSA-Lookup-Beta/
- **Live Beta version:** `115e1e88239a`
- **Beta repo commit:** `ece480a` (`KSA-Lookup-Beta`, deploy commit); workflow hardening commit `602c3af`; source code commit `e7f46e1` on `statewide-expansion`; documentation commit is this note's commit.
- **Live Beta smoke:** Chromium **14/14** and WebKit iPhone **14/14** — version, fresh Welcome, mockup Configure step, four-tab nav/no Fines, compact Settings, collapsed Department Profile, Fine Schedule in Settings, Share App sheet/disabled combined option without department, real legislative News statuses/Upcoming/amendment diff, no page errors, and no external network origins.
- **Production untouched:** remote `main` remains `44acbe66451068c43d10552b37dd0119ecb37f27`; live production version remains `0722b393b1cd`.
- **Rollback:** revert source branch to prior docs commit `04fc11b` (code baseline `7c0593f`) and redeploy Beta from that commit; Beta deployment rollback commit is `a2a9f1b` before workflow hardening/deploy `602c3af` / `ece480a`.

## Final reliability, Lookup, versioning and visual-correction cycle — Version 2.0.0 (2026-12-31 UTC)

**Status: implemented and tested locally against the isolated Beta build, then synchronized and deployed through the Beta-only GitHub workflow. Production remains untouched.**

### Release/versioning and About
- Added centralized `app-version.json` (application version **2.0.0**, release date 2026-12-31, verified release history) and version-controlled `CHANGELOG.md`. Routine legal-database sync never changes the application version.
- `scripts/stamp.mjs` now writes `docs/version.json` with the automatically generated 12-character build identifier, semantic `appVersion`, release date, deployment `builtAt` timestamp and environment `beta` flag; `whatsnew.json` carries the version. Beta shows **Version 2.0.0** with a **Beta** badge; the same code with production metadata omits Beta while retaining version/build/date (tested via mocked production metadata).
- Reworked the existing **About KSA Lookup** expandable section (no duplicate About): hero with app name, version, Beta badge (Beta only), build ID and last application update date; expandable **What's New**, **Legal Database Status**, **Legal Reference Disclaimer**, and **Privacy and Data Storage**; preserved coverage counts, official source links and **Open Offline Storage**.
- Legal Database Status shows six separate rows — Kansas Statutes (actively synchronized), Administrative Regulations (actively synchronized: K.A.R. corpus + proposed/Register monitoring), KDWP (verified snapshot), Kansas Appellate Case Law (verified snapshot/mirror), Federal Legal References (verified snapshot), Legislative News (actively synchronized) — each with last successful timestamp, coverage, current/snapshot/issue pill and freshness notes. Failed attempts never replace last-success timestamps.
- Background push notifications are classified as **intentionally excluded** (not deferred) in the app, About, News Preferences, `STATEWIDE-PUSH-FEASIBILITY.md` and this matrix. No permission prompts, subscriptions or push servers exist. News checks on open, every 15 minutes during active sessions, on reconnect/return and via manual **Refresh News**, with last successful News check displayed.

### KAR monitoring (free official sources)
- Added `scripts/sync/fetch-kar-monitor.mjs` using:
  - Kansas Secretary of State proposed permanent K.A.R. open for comment: `https://sos.ks.gov/publications/pubs_kar_inprocess.aspx` (agency, hearing date, notice file and proposed regulation entries).
  - Kansas Register through the official rules.ks.gov policy-library API collection `29b1a920-facc-44b1-89b2-a5ef675bf1bc` (current volume, every issue's Regulations folder; accessible HTML or official PDF fallback). Investigated the SOS future-effective HTML page and found its entries commented/empty; the Register **Index to Administrative Regulations** and adopted/temporary documents are used instead.
- Current verified dataset (`data/kar-monitor.json`): **162 documents**, complete=true, sources ok: **3 SOS proposed bundles**, **54 Register issues scanned**, **159 Register documents** — 3 proposed, 42 public-hearing notices, 48 adopted/permanent, 15 temporary/emergency and 54 future-effective index documents (plus 3 SOS proposed = 162). Hearing/proposed documents are always `proposed:true, enforceable:false`; future-effective adopted regulations are `enforceable:false` and shown in Upcoming only with explicit effective dates from official text. Real example: Kansas Department of Wildlife and Parks permanent regulations 115-2-1 / 115-25-14 / 115-18-12 (Register Issue 51, Doc. 054778) effective **2027-01-01** are labeled **Adopted K.A.R.—Not Yet Effective**; KDWP proposed fishing regulation hearing notices are labeled proposed/not in effect.
- **Limitations:** monitoring covers the SOS proposed page and the current Register volume; historical Register volumes are not re-scanned every run (immutable older scanned issues are reused incrementally). Official Register notices are not a guarantee of current enforceability; every item links to rules.ks.gov and instructs verification. Some policy documents expose only Word/PDF variants; official PDF text extraction is used when accessible HTML is absent.
- Added KAR monitoring fixtures in News pipeline and browser checks: proposed/failed/future items are never marked enforceable; Administrative Regulations, Proposed and Upcoming News filters surface the regulatory status.

### KDWP wildlife-officer coverage and monitoring
- Expanded `scripts/sync/fetch-kdwp-web.mjs` and refreshed `data/kdwp.json`: **19 official KDWP documents** (3 regulation-summary PDFs + 16 web pages): regulations/statutes, fishing regulations, when-to-fish, when-to-hunt, hunting/furharvester licenses & fees, fishing licenses & fees, required boating equipment, fall-2026 FAQ, newsroom, waterfowl reports, fishing forecast by species, fishing reports by reservoir, boating in Kansas, where-to-hunt/WMAs, wildlife-areas directory, special licenses/permits and hunting forecasts (previous snapshot preserved if a page fails; page whose content was too short is skipped and prior copy is preserved when available).
- Added per-document freshness metadata: contentUpdatedAt parsed from official page text (waterfowl reports **2026-12-17**, fishing reports **2026-09-16**), fetchedAt, seasonal/notice flags and explicit freshness notes; failed page refreshes preserve prior verified snapshots and mark them stale with warnings. KDWP News cards display “Official snapshot, not a confirmed live closure feed” with page-updated/fetched dates and instructions to verify current seasons/closures/area restrictions on ksoutdoors.gov.
- **Limitations:** the Kansas Migratory Bird Reports page returned HTTP 403 to automation and is not ingested (link remains in official-source guidance); WMA-specific dynamic closures/area pages are not exhaustively crawled; current notices are verified snapshots, not a real-time emergency-closure API. The app never presents outdated seasonal restrictions as confirmed current; stale/limits are shown on every KDWP News card and guide.

### Kansas case law
- Added `scripts/sync/fetch-case-law.mjs`. Official kscourts.gov decisions page still returns **HTTP 403** to Node (Cloudflare), so existing **34 official metadata records are preserved** and recent law-enforcement-relevant published opinions are discovered from the Free Law Project **CourtListener Published opinion search feed** (queries: latest, search and seizure, traffic stop, probable cause, reasonable suspicion, criminal, law enforcement, arrest, evidence across Kansas Supreme Court and Court of Appeals).
- Current verified dataset: **70 decisions** (40 Supreme, 30 Appeals; 34 preserved official metadata, 36 mirror-added; 55 law-enforcement-relevant); official excerpt (caption/syllabus/opening text) stored where the feed exposes it, statutes mentioned extracted, direct source links, CourtListener opinion IDs and explicit subsequent-history/controlling-status warning. No holdings are generated by KSA Lookup; excerpts are labeled official opinion excerpts. Duplicate prevention by opinion ID/docket/title+date; failure preserves prior metadata and marks status stale.
- **Limitation:** CourtListener is a reputable legal-archive mirror, not an official Kansas government endpoint; no reporter citation is fabricated (neutral citation uses No. docket when available, otherwise CourtListener opinion ID). Official source remains blocked for automated refresh; subsequent history must be verified on official Kansas appellate records.

### Synchronization hardening, integrity and coverage audit
- `scripts/sync/lib.mjs` now uses exponential backoff with jitter and longer waits for HTTP 403/405/429; all sync scripts rely on fetchWithTimeout retries.
- Beta workflow hardened: each remote source refreshes independently with warnings; `scripts/sync/record-sync-failure.mjs` records failed attempts per source key in `data/sync-attempts.json`; `scripts/sync/build-source-status.mjs` merges attempts only when newer than last success, writes `data/source-status.json` + `public/source-status.json` and honest `last-sync.json`, and reports `overall.failedSources` plus per-source `ok/lastAttemptAt/lastSuccessAt/error`. A failed refresh can never appear as a successful sync timestamp; deployment build time is separate from source synchronization.
- `scripts/sync/last-sync.mjs` was also corrected to use the verified KSA `status.lastSyncedAt` instead of report-generation time. `sync:verify` validates source-status shape and last-sync timestamp consistency; `audit:coverage` is part of the workflow validation gate.
- Updated `fetch-kar-full.mjs`/new scripts already implement incremental/scanned-issue reuse, atomic writes, complete-success validation, duplicate prevention and stale-data preservation. KDWP failed pages preserve prior snapshots; KAR/legislative/case-law scripts preserve prior verified files on failure; workflow retries via backoff next run for automatic recovery.
- Failure/recovery test (`sync-recovery-test.cjs`): simulated HTTP 405 KAR Register failure and failed KSA sync attempt; verified failed sources keep old `lastSuccessAt`, `overall.ok=false`, last-sync remains old timestamp with warnings, News feed surfaces source failures with items preserved, verify accepts preserved valid data, and restored runs return to all-current state. **7/7 passed**.
- Inventory-level coverage audit `scripts/sync/audit-legal-coverage.mjs` scans every compressed KSA chapter and KAR agency file (not just summary counts). Findings and fixes:
  - **K.S.A.:** 89/89 chapters, **45,013 unique official records** from **45,014 official inventory entries**; 30,981 active, 14,032 repealed/inactive. Upstream chapter index contains one duplicate link for repealed **16-102** (deduplicated in dataset and recorded as `duplicateIndexEntries:1`); one duplicate inactive link **19-2628** likewise deduplicated. Repealed **48-103** had empty parsed text; fixed to a preserved repealed marker with official history. No missing core fields, no duplicate codes, no unverified active-index records. 1610 references (198 KAR effective, 560 KDWP chunks, 70 case law, 782 federal).
  - **K.A.R.:** 117/117 agency files scanned, 18,934 policies (9,989 effective, 8,945 inactive), no missing/extra agency files, Legal Database 117 IDs/names match the official corpus, all KAR records have core fields.
  - **KDWP:** 19 documents, all official ksoutdoors.gov hosts, all have freshness/verification notes; 2 stale-preservation path supported. **Federal:** 28 official sources (19 U.S.C./9 C.F.R.). **Case law:** 70 unique IDs, 70 excerpts, 70 subsequent-history warnings. **KAR monitor:** 162 docs, 0 proposed marked enforceable, 0 future marked enforceable. **Legislative News:** 25 items, 0 proposed marked enforceable. Report: `data/coverage-audit.json` — **COVERAGE AUDIT OK**.

### Simplified Lookup and Legal Database organization
- Removed the horizontal category filter bar. Lookup now has exactly two compact segmented modes: **My Profile** (default on open) and **All Laws**. All Laws temporarily searches all 89 chapters/117 agencies (and all reference types) without modifying saved Legal Database preferences; switching back immediately restores coverage and refreshes existing results without retyping. Reopening always returns to My Profile.
- Compact coverage indicator: **My Profile** shows active profile name + enabled counts (for example `General Law Enforcement / 14 chapters · 7 regulatory agencies`); **All Laws** shows `All Kansas Laws / 89 chapters · 117 regulatory agencies` with temporary-search note. Removed the previous oversized Search All Kansas Laws banner/button.
- Exact statute citations remain globally searchable in My Profile with a clear “Exact citation outside My Profile coverage” notice and no preference change. Exact K.A.R. citations are resolved through the full K.A.R. global citation index and similarly flagged when the agency is disabled. Full KSA and all-agency K.A.R. actions remain available below a query with Back to Lookup; Favorites and Speeding are compact shortcut cards below the coverage indicator and stay accessible in both modes.
- Fixed the underlying search fallback bug where a category/favorites pool could fall back to all offenses; Favorites matches both base and department-enriched keys so saved favorites stay visible when an imported fine schedule overrides a local ordinance. Department fine integration now displays the imported local ordinance/section and totals in My Profile and All Laws; multi-charge basket totals remain accurate.
- Legal Database now groups **Enabled Chapters** and **Disabled Chapters** (or Enabled/Disabled Agencies) with counts in headings, each independently sorted in natural numerical order (22, 22a, 23; 26, 26a); grouping updates on presets/individual toggles, scroll position is preserved, all chapters/agencies remain visible and searchable with existing Select All/Clear All/Reset to Preset/Reset to Defaults.

### Global UI, toggle, navigation and Settings appearance correction
- Added reusable `app/toggle-switch.tsx` + centralized CSS: visible 51×31 pill track, 27×27 white thumb with exact 2px inset on both sides, 20px travel, green enabled/neutral gray disabled, smooth transitions, 51×44px touch target, no flex shrink/overflow; applied to Legal Database, News Preferences, Department Profile password, Share App password and Appearance rows.
- Added centralized theme tokens for light/dark surfaces, text, borders, dividers, accents, status colors and shadows. Auto mode follows live system appearance changes while open; light surfaces are white/off-white with dark readable text; dark mode uses dark surfaces. Expanded Settings containers: Department, Offline Storage, Citation Backup and About use white (light) / dark surface (dark); Appearance uses the reference off-white grouped panel with white inset cards. Removed dark divider leakage and duplicate/contradictory overrides.
- Redesigned Appearance into compact segmented controls for Theme (Auto/Light/Dark) and Text Size (Normal/Large), Settings toggle rows for Show Street Aliases/Compact Cards, compact action rows for Star 8 Common Offenses/Clear Starred Offenses and Reset Appearance Settings; preserved reset behavior.
- Main nav tabs are consistently **15px / weight 600**, single-line, evenly spaced, compact height, with a non-crowding News badge; visual checks confirm no overflow in normal or Large text mode on Pixel 7 and iPhone 13 emulations.
- Corrected literal/dead labels: Background push wording, About duplicate structure, Search filters text and Lookup help copy updated to match the simplified modes.

### Verification and visual evidence
- `npx tsc --noEmit`: clean. Beta static build: passed. `sync:verify`: passed. `audit:coverage`: **COVERAGE AUDIT OK**. `security:audit`: **OK** (272 built files scanned; no camera/mic/AI/analytics, no external parser endpoints, environment isolation intact). `smart:test`: **226/226** + synthetic/date **12/12**. News fixtures: **15/15**.
- End-to-end Beta suites: `statewide-v2-test.cjs` **78/78**; `lookup-modes-test.cjs` **42/42** (Android Chromium + iPhone WebKit); `version-auto-test.cjs` **24/24** (Auto live light/dark, version/Beta/prod metadata, all six status rows, expanded surfaces); `toggle-design-test.cjs` **205/205** (51×31/27×27/2px geometry, colors, touch targets, light/dark, Chromium/WebKit, large text 320px); `kar-news-test.cjs` **22/22**; `fine-settings-test.cjs` **19/19**; `fine-settings-integration-test.cjs` **25/25**; `mobile-share-test.cjs` **16/16**; `welcome-design-test.cjs` **3/3**; `offline-lookup-test.cjs` **6/6**; `sync-recovery-test.cjs` **7/7**.
- `visual-audit.cjs`: automated checks passed in 5 profiles (Android Chromium light/dark, desktop Chromium light/dark, Android Chromium Large text light) with 0 issues across Lookup, results, News, Cheat sheet, Citations, Settings, Appearance, Department/Court Costs/Fine Schedule, Share App, Legal Database + Agencies, News Preferences, Offline Storage, Citation Backup and About — including toggle geometry, group ordering/counts, scroll preservation, segmented compactness, expanded surface colors and overflow.
- Visual inspection of actual screenshots: before/after saved in external `selftest/visual-reports/`: `before-appearance-light.png`, `before-appearance-dark.png`, `before-coverage-light.png`, `before-coverage-dark.png`, `after-appearance-light.png`, `after-appearance-dark.png`, `after-coverage-light.png`, `after-coverage-dark.png`, `after-about-top-light.png` / `-dark.png`, plus full-screen captures for News, Legal Database, Department/Fine Schedule, Share App, News Preferences, Cheat sheet, Citations, Offline Storage and Citation Backup. (Before captures are the prior live Beta version `115e1e88239a`; after captures are this build.)
- Legacy regression harnesses were audited: selectors/navigation for the removed horizontal filter bar, relocated Fine Schedule, redesigned Welcome and appearance copy were updated in the active suites above (e.g. fine integration now uses shortcut/segmented controls); obsolete legacy scripts that assert removed UI wording were superseded by equivalent/new coverage rather than weakened. Preserved functional coverage: exact/global citations, Smart Lookup, profiles/presets, toggles, Search All/All Laws, Department migration, sharing/import (encrypted + unencrypted), fine photo/PDF/Excel/CSV/manual import, court-cost calculations, citations/drafts/backups (existing suites untouched), News categories/read state, offline restart, source failure/recovery, existing data, light/dark/Auto/large text, Chromium/WebKit, privacy/security and Beta/prod isolation.

### Physical-device testing checklist (not executable in this environment)
1. **iPhone Safari (physical):** Open Beta URL in Safari; verify light/dark/Auto switching including Control Center appearance change; check nav 15px labels on one line + News badge; open/close every Settings subsection and verify white/off-white surfaces and contrast; verify toggle thumb never clips; test Share App Only and Share App & Department Profile with a real profile file via Messages/Mail/AirDrop; verify fallback copy/download when a share target rejects files; import the shared file via first-run onboarding and Settings; verify Add to Home Screen/offline reopen and Local Storage persistence.
2. **Android Chrome (physical):** Repeat the same checks; verify Auto follows system dark/light; verify Web Share with files/text opens Android share sheet, fallback clipboard + Downloads works, and the downloaded profile imports correctly; verify News Refresh News, unread/Mark All Read and offline reopen after airplane mode; rotate/landscape or small-width phone check for overflow.
3. **Actual share targets:** Confirm real SMS, email and AirDrop/file apps accept the combined share or follow the fallback; mocked Web Share tests cannot claim real app compatibility.
4. **Accessibility:** Enable large system text / VoiceOver / TalkBack; confirm switches expose role switch and labels, segmented controls announce selected state, About/details are navigable, and all text meets readable contrast.

### Limitations (explicit in this cycle)
- KAR monitoring uses the official SOS proposed page and current Register volume; older Register volumes are not re-fetched every run. It does not replace legal review of effective dates or enforceability.
- KDWP dynamic locations/WMA emergency closures and the 403-blocked Kansas Migratory Bird Reports page are not comprehensively automated; snapshots carry updated/fetched dates and verification warnings. Never treat them as a confirmed live closure feed.
- Official Kansas courts decisions page remains inaccessible to automated Node sync; CourtListener mirror updates preserve official metadata but are not official government endpoints and do not supply full reporter citations/holdings for every decision. Subsequent history must be verified manually.
- Physical iPhone/Android hardware and real SMS/email/AirDrop share targets were not available; tests used Playwright WebKit iPhone 13 and Chromium Pixel 7 emulation plus controlled Web Share stubs. This limitation is not claimed complete.
- Background push notifications are intentionally excluded, not an outstanding feature gap.

### Beta release record
- Source code commit: `1d5d47d`; documentation commit: `this documentation commit (after source code commit `1d5d47d`)`.
- Beta-only workflow run: `52996804926` — outcome: `success (with honest source warnings: KAR full/Agency 115 HTTP 405/403, SOS proposed HTTP 403, Register API HTTP 405; previous verified data preserved; 8/12 sources current at deploy)`.
- **Live Beta URL:** https://idlerope641.github.io/KSA-Lookup-Beta/ · **live version:** `a329fbb0c7ef` · **Beta deploy commit:** `fbddbc0`.
- **Production not modified by this cycle:** no production repository, workflow or deployment was changed by this work. The pre-existing scheduled production `Legislative sync` workflow ran independently at 15:17 UTC (run `52988923316`) and moved production `main` from `44acbe66451068c43d10552b37dd0119ecb37f27` (its parent) to `f85e506246f09e80c34d78c87fe7e91d3e626a96` (legislative-sync[bot] data update only); live production version changed from `0722b393b1cd` to `c50beb6e7a8e`. Live production HTML still serves the pre-2.0 interface, confirming this cycle was not deployed to production.
- **Rollback:** source branch prior commit `a423df1` (or pre-cycle chain `e7f46e1`/`a423df1`); Beta deployment rollback target `ece480a` before workflow-hardening commit `b6b612f`.

- **Actual Beta deployment evidence:** workflow run `52996804926` completed success in 2m40s; Beta deploy commit `fbddbc0`; live version `a329fbb0c7ef`; `version.json` reports appVersion 2.0.0, beta true, build a329fbb0c7ef, builtAt 2026-12-31T16:12:01.587Z. The run exercised failure preservation for real: KAR full and Agency 115 refreshes failed with official-source access errors and were recorded as failed attempts; `source-status.json` reported `overall.ok=false`, `sourcesOk=8/12`, failed sources `karFull, karAgency115, karMonitorSosProposed, karMonitorRegister`, and preserved previous verified timestamps; News carried four source warnings and 69 items; KDWP (19 docs), federal (28), legislative News (25 items) and case-law (70) refreshed successfully; references and legal metadata reconciled. The app deployed with visible stale/source warnings instead of presenting failed refreshes as successful.
- **Live Beta smoke:** `live-beta-final-test.cjs` **32/32** (16 checks in Chromium live + 16 in iPhone WebKit live): Version 2.0.0 Beta/build/date metadata, Welcome Configure step, four 15px/600 single-line tabs, My Profile default + 14/7 compact coverage, All Laws 89/117 without changing saved prefs, compact Settings, About version/build/six status rows with real source-failure warnings, push intentionally excluded, compact segmented Appearance + corrected toggles, Share App sheet/disabled combined option, News KAR/KDWP/source warnings/Refresh News, no page errors, GitHub Pages-only requests. Before/after Appearance and coverage screenshots were captured from prior live Beta `115e1e88239a` and the new `a329fbb0c7ef` build.
- **Production check:** no production changes were made by this cycle. Remote production `main` is `f85e506246f09e80c34d78c87fe7e91d3e626a96` (legislative-sync[bot], parent `44acbe66451068c43d10552b37dd0119ecb37f27`) and live production version is `c50beb6e7a8e` because the repository's existing scheduled `Legislative sync` production workflow ran at 15:17 UTC; its deployed HTML remains the prior interface and contains none of this cycle's UI/monitoring changes.

## Nationwide infrastructure, administration and Court Calendar cycle (2026-12-31 UTC)

**Outcome:** local feature implementation, security/regression testing and R2 packaging are complete; **actual Cloudflare Pages/R2 and Supabase provisioning is blocked on missing credentials/user approvals**, so no live Cloudflare beta URL or live Supabase backend exists yet. Full setup instructions, measured sizes and cost tables are in `STATEWIDE-INFRASTRUCTURE.md`. This cycle made **no production or My 10-21 changes**.

### What was implemented
- **Court Calendar** (`lib/calendar.ts`, `app/court-calendar.tsx`, CSS): local-only, environment+state-scoped IndexedDB, month/week views, appointment CRUD, recurring weekly/biweekly/monthly series with per-occurrence exceptions/override/split, status tracking (scheduled/completed/cancelled/rescheduled), rescheduling, searchable history, multi-citation associations with missing-link chips, reminder selection, and standards-based `.ics` export (VTIMEZONE, RRULE, EXDATE, RECURRENCE-ID, VALARM, CRLF/folding/injection escaping, stable UID). Export dialog excludes case number, citation ids, contact and private notes by default, requires one-way sync acknowledgment, and states external calendars may sync exported data; reminders rely on the imported calendar app. Integrated under the existing **Citations** tab as `Citations | Court Calendar`; citation detail has a **Court date** action that opens the calendar form pre-linked; citation chips navigate back to citation detail.
- **Backup/migration extras** (`lib/personal-backup.ts`, backup v2 envelope kept): encrypted export now includes court appointments, citation draft, department profile, fine schedule, legal/news/appearance preferences and onboarding. Import validates before writing, merges citations/appointments, keeps existing preferences, restores missing ones, updates UI without reload. Existing old backups (no extras) remain compatible; filename/envelope version unchanged.
- **Multi-state architecture**: `lib/states/registry.ts` with all 50 states and required config fields; only Kansas is active/operational. Placeholders have empty sources, no coverage, no databases and cannot be activated. Calendar DB names include env + state. No other state data fabricated. Kansas users retain existing state/preferences/onboarding; no unnecessary selector added.
- **Optional accounts/invitations/memberships** (written, mock-tested, not live): `lib/cloud.ts`, `lib/entitlement.ts`, `app/account-settings.tsx`, admin panel `app/admin-panel.tsx`. Anonymous legal lookup never calls cloud and remains fully available offline. Optional email-code sign-in in Settings → Account & Access; invitation links (`?invite=` or `/invite/<token>`) open that section; single-use redemption via RPC; Free/Beta/Pro/Complimentary tiers; 7/14/30/60(default)/90/custom-day beta + indefinite complimentary; admin dashboard sections Summary/Invites/Users/States/Health; Admin tab only after server-verified `is_admin`; no admin credentials hardcoded; unsigned local flags never authorize. Signed offline entitlement token (ES256) verified with embedded public JWK; tokens cached, membership expiry enforced; remote revocation/extension applies on reconnect (documented limitation).
- **Supabase backend SQL** (`supabase/migrations/202612310001_ksa_lookup_init.sql`, `supabase/functions/entitlement-token/index.ts`, `supabase/config.toml`): tables, RLS policies, security-definer admin RPCs, atomic hashed-token invitation redemption, audit log, new-user Free profile trigger, state activation guard, dashboard stats. **Not applied to a live project.**
- **Cloudflare/R2** (`wrangler.jsonc`, `public/_headers`, `public/_redirects`, `.github/workflows/cloudflare-beta.yml`, `scripts/infra/package-r2.mjs`, `scripts/infra/test-r2-package.mjs`): isolated Cloudflare beta Pages config (root basePath, beta env, security headers/CSP, cache rules), workflow gated on missing secrets with clear notice, and local R2 legal package builder. Measured local package: **219 content-addressed gzip objects, 26.33 MiB compressed from 39.22 MiB source**, SHA-256 verified, release manifest + previous/current pointers, atomic upload plan with `manifests/current.json` last. Public legal data only; no appointments/citations/department data. **No upload performed (`data/r2-package-report.json` upload.performed=false); no bucket exists.**
- **Setup/cost documentation**: `STATEWIDE-INFRASTRUCTURE.md` documents architecture, exact required manual actions, verified current Cloudflare/Supabase pricing (fetched 2026-12-31), measured Kansas sizes, R2/Pages/Supabase cost and scale scenarios, migration procedure, rollback, custom-domain strategy, physical-device checklist and limitations. R2 free tier (10 GB-month, 1M Class A, 10M Class B, free egress) covers estimated Kansas/50-state two-release storage scenarios (~2.57 GiB for 50 states at current per-state size); 100k monthly full Kansas downloads would incur ~$4.28/month Class B at 2027 rates; storage at 20/50/100/500 GB is estimated at ~$0.19/$0.74/$1.67/$9.07 per month beyond the free tier. R2 enabling still requires a payment method on file (user approval required).

### Verification evidence (this cycle)
- `npx tsc --noEmit` clean; static export build completed for GitHub Pages beta variant and a mock-cloud variant; `security:audit` OK (275 files; no camera/mic/AI/analytics/external parser endpoints), `sync:verify` OK, `audit:coverage` **COVERAGE AUDIT OK**.
- `scripts/infra/test-core.cjs` **32/32**: recurrence/leap/monthly clamp, exceptions/override/split, ICS escaping/UID/privacy/VTIMEZONE/RRULE/VALARM, appointment validation, registry 50 states/only-KS/DB isolation, ECDSA entitlement valid/tampered/expired/wrong-key/malformed, backup extras + legacy compatibility.
- `scripts/infra/test-r2-package.mjs` **23/23**: 219 packages, hash/size integrity, gzip, allowed public groups, no private sources, atomic current-last upload plan, pointer consistency, compressed < source size.
- `selftest/embed/calendar-cloud-test.cjs` **64/64** (Android Chromium + iPhone WebKit emulation): four ordinary tabs, Admin hidden for anonymous, anonymous lookup, calendar CRUD/persistence after reload, recurring series/week view, ICS privacy defaults + warning acknowledgment + content, citation prefill/chip navigation, history search, optional Account & Access section, encrypted backup export with counts, migration into fresh context restoring citations/appointments/department/preferences while preserving existing preferences, no horizontal overflow, no page errors.
- `selftest/embed/cloud-admin-mock-test.cjs` **19/19** against a local mock Supabase HTTP server (not live): invitation link opens Account & Access, anonymous redemption blocked until sign-in, officer sign-in/Beta/no Admin, redeem RPC payload, server-verified Admin tab, dashboard, invitation link/RPC/group UI, registered users, complimentary indefinite + revoke RPC payloads, state lock, health panel, signed token cached, unsigned local flags do not reveal Admin, no runtime errors.
- Regression suites on the normal beta build: `statewide-v2-test.cjs` passed; `lookup-modes-test.cjs` passed; `version-auto-test.cjs` passed; `toggle-design-test.cjs` passed (205/205); `mobile-share-test.cjs` passed; `visual-audit.cjs` 5 profiles 0 issues; `offline-lookup-test.cjs` passed; `kar-news-test.cjs` passed. Legacy `citation-v2-test.cjs` was not run as a pass because it targets an obsolete pre-existing nav selector (`header + div button`); current citation/calendar/backup suites cover the feature. Current legal data unchanged: 89 chapters/45,013 unique KSA records, 117 KAR agencies/18,934 policies, 19 KDWP docs, 70 case-law, 1,610 references.

### Blocked / outstanding (honest status)
- **Cloudflare:** no account session/API token/account ID in environment; Pages project was not created; no `*.pages.dev` URL exists; workflow has never deployed with credentials; `_headers`/CSP not verified live. R2 bucket not created/uploaded; billing method approval, public access/CORS, lifecycle cleanup and usage alerts outstanding. Existing GitHub Pages beta remains unchanged at `a329fbb0c7ef` and production was not modified.
- **Supabase:** no CLI/session/token; separate `ksa-lookup` project not created; migration/Edge Function not applied/deployed; admin account/MFA not created; live auth email delivery not verified; RLS/RPC behavior tested only in SQL review/static code and client mock. My 10-21 was not inspected or modified.
- **Physical devices/calendar apps:** physical iPhone/Android and actual Apple Calendar/Google Calendar/Outlook imports, real email delivery and real share targets were not available; automated emulation and file-format tests are not physical-device verification. Real devices checklist is in `STATEWIDE-INFRASTRUCTURE.md` §7.
- **State modules:** only Kansas exists; full extraction of Kansas-specific UI/sync code into a state module and adding another state were intentionally not done.
- **R2 dashboard controls:** abandoned staging cleanup, lifecycle rules, billing/usage alerts, and actual usage/request readings are not configured/available without the account.
- **Per-state performance benchmarks:** calendar opening timing was not separately instrumented; functional browser timings only; Lookup benchmark files remain unchanged.

### Required next actions (see `STATEWIDE-INFRASTRUCTURE.md` §2 for exact commands)
1. Cloudflare: sign in/create account; add `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` GitHub secrets; approve R2 billing method before enabling R2; create Pages project/R2 bucket and run the Cloudflare Beta workflow; confirm real beta URL.
2. Supabase: in the existing account create a separate `ksa-lookup` project on Free if within the 2-active-project allowance (verified 2026-12-31), apply migration, deploy Edge Function, generate ECDSA key pair (private JWK only in Supabase secret, public JWK in GitHub secret), configure SMTP/email delivery, create/confirm admin user and insert UUID into `app_admins`; add public Supabase env vars to GitHub secrets and rebuild.
3. Physical devices: run the checklist for calendar imports, migration, email sign-in/invites, admin security and offline/PWA behavior.

### Rollback / commit record
- Source baseline before this cycle: `a399ec5`; current cycle commit is the commit containing this documentation (source changes included in the same commit).
- GitHub Pages beta unchanged (`a329fbb0c7ef` / deploy `fbddbc0`). No Cloudflare or Supabase deployment exists to roll back yet; local R2 prior manifest is `dist-r2/manifests/previous.json`.


## CopHub™ rebranding and live infrastructure cycle (2026-12-31 UTC)

**Outcome:** CopHub rebranding, icons, metadata, CopHub-named Cloudflare/R2/Supabase configuration and local verification are complete (Version 2.1.0 Beta). **Live Cloudflare Pages/R2/DNS and Supabase provisioning are blocked** on missing authentication, R2 billing-method approval and administrator email confirmation; no live beta.cophub.app exists yet. Rollback tag pushed: `pre-cophub-rebrand-9e77420`. No production KSA Lookup or My 10-21 changes were made.

### Implemented this cycle
- **Central branding:** `lib/branding.ts` (CopHub™, slogan “Your One-Stop Shop for Law Enforcement.”, beta/primary domains, CopHub Free/CopHub Pro labels, colors, issuer/audience, compatibility names). `app/brand.css` navy/gold token layer imported after `globals.css`; existing native iOS layout, light/dark/Auto and large text preserved.
- **New assets:** abstract gold hub mark on navy (no shield/badge/government or police insignia); SVG + 180/192/512/maskable PNGs; regenerated RGBA favicon.ico for `app/` and `public/`; 1200×630 social card; PWA manifest name/short_name/theme/background/icons updated.
- **Metadata/social:** root layout title/description/OpenGraph/Twitter metadata, theme color, apple web app title, canonical beta metadataBase `https://beta.cophub.app`.
- **UI copy:** header lockup/wordmark; Welcome brand mark + slogan; Settings/About CopHub branding (Version 2.1.0, slogan, What’s New, disclaimer/no-affiliation, privacy copy noting Court Calendar and optional accounts); Share CopHub sheet/payload; Admin dashboard/invite share titles; account/membership labels (CopHub Free, CopHub Pro, Complimentary Pro, Beta Tester); backup UI copy; install banner; department setup text; News Preferences push-exclusion text.
- **Calendar & backups:** `.ics` PRODID `-//CopHub//Court Calendar//EN`, X-WR-CALNAME `CopHub Court Calendar`, UIDs `@cophub.app`, export filenames `cophub-*`; encrypted backup filename `cophub-backup-<env>-<date>.ksa-backup` with `app: CopHub`; department share files `cophub-department-*`; parser keeps accepting legacy KSA Lookup backups; internal IndexedDB/localStorage namespaces remain `ksa` for data preservation.
- **Data notes:** generated News/case-law/reference/default-department app notes updated from KSA Lookup to CopHub; legal data and K.S.A. terminology unchanged. Coverage audit OK; sync verify OK.
- **Cloudflare:** `wrangler.jsonc` project `cophub-beta`, bucket `cophub-legal-beta`; `cloudflare-beta.yml` (CopHub names, root basePath, stamp, security/verify gates, Pages deploy, custom-domain check warning, R2 publish with public base requirement + live verification); `cophub-legal-sync.yml` scheduled R2-only legal updates; `setup-cloudflare.mjs` idempotent project/bucket/domain bootstrap; `stamp-cloudflare.mjs`; `verify-r2-live.mjs`; `infra/coming-soon/` apex page (no beta link/payments).
- **R2 packaging:** content-addressed shared object keys across releases (no per-release duplication); upload skips objects already present at `R2_PUBLIC_BASE_URL`; manifests at `manifests/releases/<id>.json` + `manifests/current.json` last; previous pointer kept; 5-manifest retention. Local release `2.1.0-20261231171448Z`: **219 packages, 26.33 MiB compressed from 39.22 MiB source**.
- **Supabase:** `config.toml` project_id `cophub`, site_url `https://beta.cophub.app`; migration comments branded; Edge Function issuer `cophub`, default CORS `https://beta.cophub.app`; `generate-entitlement-keys.mjs`; branded HTML email templates; admin/RPC/RLS schema unchanged functionally.
- **Docs:** new `COPHUB-DEPLOYMENT.md` runbook with exact user steps, pricing, verification and rollback; README, CHANGELOG, matrix/progress, push-feasibility and infrastructure notes updated.

### Verification evidence (local)
- `npx tsc --noEmit` clean.
- GitHub Pages beta-path build and Cloudflare root-path build both completed; `stamp-cloudflare.mjs` generated `version.json` 2.1.0 Beta (local root build id `2966b40b59ce`).
- `security:audit` **OK** (277 files); `sync:verify` **OK**; `audit:coverage` **COVERAGE AUDIT OK**.
- `scripts/infra/test-core.cjs` **36/36**; `scripts/infra/test-r2-package.mjs` **23/23**.
- `selftest/embed/cophub-rebrand-test.cjs` **46/46** (Android Chromium + iPhone WebKit emulation): manifest/icons/favicon/social card/version assets, title/OG metadata, header lockup, no user-facing KSA Lookup, 4 tabs/none Admin, navy/gold dark and off-white/white light computed themes, anonymous lookup, Share CopHub payload, Account optional/unconfigured, About 2.1.0 Beta/slogan/What’s New/six status rows/Disclaimer/no-affiliation/privacy, `cophub-backup` file, Court Calendar `.ics` CopHub metadata/privacy, no overflow/page errors.
- `selftest/embed/calendar-cloud-test.cjs` **64/64** re-run on the CopHub root build (Chromium + WebKit: calendar persistence, recurrence, `.ics` CopHub UID/branding, citation link, encrypted `cophub-backup` migration into a fresh origin, existing-preference preservation, no overflow/errors).
- `selftest/embed/cloud-admin-mock-test.cjs` **19/19** re-run against CopHub branding/issuer on the mock Supabase server (invitation link/redemption, officer vs admin gating, complimentary indefinite/revoke, states, health, signed token, local-flag tampering; mock only, not live Supabase).
- Visual screenshots inspected: `selftest/visual-reports/cophub-home-dark.png`, `cophub-home-light.png`, `cophub-settings-dark.png`, `cophub-settings-light.png`, `cophub-about-light.png`.
- Live infrastructure tests (Cloudflare Pages/DNS/HTTPS, R2 live downloads, Supabase auth/RLS/invites, real emails, physical calendar imports): **not performed** (blocked).

### Blocked / required user actions (also in `COPHUB-DEPLOYMENT.md`)
1. Cloudflare: OAuth `npx wrangler login` or least-privilege API token; add secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; **approve R2 payment-method requirement**; run `node scripts/infra/setup-cloudflare.mjs`; enable R2 public access, set variable `COPHUB_R2_PUBLIC_BASE_URL` (and optional `COPHUB_R2_BUCKET`), configure CORS/lifecycle/alerts.
2. Supabase: create separate Free project named **CopHub** (confirm 2-active-project allowance; never touch My 10-21); `npx supabase login`, link, `db push`, deploy `entitlement-token`; run `generate-entitlement-keys.mjs`; set `ENTITLEMENT_SIGNING_JWK` + `ALLOWED_ORIGIN`; paste email templates/configure SMTP/verify email; add GitHub secrets `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK`.
3. Provide/confirm administrator email; create/confirm user and insert UUID into `public.app_admins`; enable MFA.
4. Run `gh workflow run "CopHub Beta (Cloudflare Pages + R2)" -R idlerope641/KSA-Lookup --ref statewide-expansion -f deploy_pages=true -f publish_r2=true`; verify `https://beta.cophub.app/version.json`, R2 live verify, Admin tab/MFA, invitations/memberships, migration, offline/PWA and physical devices.
5. Update remaining obsolete external regression harnesses (old KSA Lookup strings, version 2.0.0, ksa-* backup filenames) before treating them as final gates.
6. Optional apex coming-soon deployment after beta verification; do not publicly launch CopHub or attach beta to apex.

### Pricing snapshot (official pages fetched 2026-12-31; no charges incurred)
- Cloudflare Pages Free $0 (500 builds/mo, 20k files, 25 MiB asset); R2 free 10 GB-month + 1M Class A + 10M Class B + free egress; R2 Standard $0.0185/GB-month for new PAYG from 2027-01-01 (existing PAYG $0.015 until 2027-03-15); requires payment method on file.
- Supabase Free $0 (2 active projects, 500 MB DB, 50k MAU, 5 GB egress, 1 GB storage, 500k edge invocations, pauses after 1 week inactivity); Pro not authorized.
- No domains purchased, no paid services, no Stripe/payments, no AI/analytics/ads.


### Live Cloudflare/R2 deployment update (2026-12-31 ~17:40 UTC)
- Cloudflare OAuth login succeeded (account `3b4cbf33cef987b33801db0c2a037454`, `dbolling1995@gmail.com`) after extending the local Wrangler callback timeout; `wrangler whoami` confirmed OAuth with user/account/workers/pages/zone-read scopes.
- Cloudflare Pages project `cophub-beta` created via Cloudflare API; Pages deployment succeeded: **https://cophub-beta.pages.dev** and custom domain **https://beta.cophub.app** (CNAME added by owner; DNS via public resolvers and HTTPS verified HTTP 200). Live build: CopHub™ 2.1.0 Beta, build `532e31da0d65`, builtAt 2026-12-31T17:14:04.861Z. Security headers (CSP, COOP, Permissions-Policy, Referrer-Policy, X-Content-Type-Options, X-Frame-Options) verified on the live response. Pages domain API still showed transitional pending status while verification_data active.
- R2 bucket `cophub-legal-beta` created; public r2.dev URL enabled: `https://pub-74b06fbc20e448548fc78c5a4009a096.r2.dev`. CORS set for `https://beta.cophub.app` and `https://cophub-beta.pages.dev` (GET/HEAD); lifecycle rule `cleanup-staging` expires `staging/` and aborts multipart uploads after 1 day.
- R2 release `2.1.0-20261231T173929Z`: 221 objects uploaded (219 packages + `manifests/releases/...json` + `manifests/current.json` last); `verify-r2-live.mjs` **PASS 6 FAIL 0 — 219/219 packages downloaded and SHA-256 verified (26.33 MiB)**. GitHub variables `COPHUB_R2_PUBLIC_BASE_URL` and `COPHUB_R2_BUCKET` set.
- Live browser smoke `live-beta-cophub.cjs` **7/7** on https://beta.cophub.app (Chromium with host-resolver mapping for local stale DNS): title/header CopHub, version 2.1.0 Beta, four ordinary tabs/no Admin, anonymous lookup, browser fetch of R2 manifest allowed by CSP/CORS, icon 200, no runtime errors.
- **Still pending:** GitHub `CLOUDFLARE_API_TOKEN` secret (automated workflow runs still skip), Supabase login/project/migration/Edge Function/admin (interactive login required; administrator email not yet provided), GitHub Supabase secrets, live invitation/RLS/email tests, apex/www coming-soon (optional), final docs/commit for this live update.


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


## Comprehensive performance, battery and resource optimization cycle (2026-12-31 UTC)

**Baseline:** physically verified build `8d3bf2b03e90` / source `d6c5f75`; rollback tag `pre-perf-opt-d6c5f75` created. **Deployed optimized build:** `18bdc2ea861b` (builtAt 2026-12-31T18:40:40.965Z) at https://beta.cophub.app. Full report: `COPHUB-OPTIMIZATION.md`.

- **Optimizations:** lazy mount of non-Lookup tabs (startup DOM 3,013 → 113 nodes; News/Citations/Calendar/Cheat not mounted at startup); deferred cached/bundled News display + requestIdleCallback network pull; visibility-aware 15-min News interval cleared while hidden, single-flight guard, offline skip, reconnect/manual refresh preserved; 5-minute per-token `is_admin` RPC cache; Settings→Account reuses valid signed entitlement token until near expiry; theme background colors aligned to brand. Search input/worker/debounce/exact path/cancellation/progressive rendering/index untouched.
- **Measured (live Chromium Pixel 7 emulation, before → after):** input interactive 3,579 → 953 ms; domInteractive 3,125 → 575 ms; startup DOM 3,013 → 113; hidden panels all mounted → false; startup long task max 117 → 55 ms; requests 3–6 s after load 7 → 0; heap 48 → 45 MB; heap delta after repeated tabs/searches 0 → 0 MB; tab switches all <60 ms (Cheat 29.8, Citations 20.1, News 54.0, Lookup 16.6 ms vs 23.6/19.6/59.7/14.2). Search preserved live: Chromium warm max 17.6 ms / WebKit 15 ms; “illegal” 14.6 ms input max, settle 188 ms Chromium / 256 ms WebKit, long tasks 0, exact 8-1567 0–31 ms; local search-perf 18/18, live 9/9 + 9/9.
- **Tests updated/passing:** statewide-v2 updated to CopHub branding → ALL CHECKS PASSED; visual-audit updated colors/version/About → 5 profiles 0 issues; version-auto updated 2.1.0/CopHub/mock prod → passed; calendar-cloud 64/64 (stale article assertion fixed); department-import-fix 26/26; lookup-modes, toggle-design, mobile-share, offline-lookup passed; smart:test and test:news passed; security:audit OK (277 files). Physical iPhone battery/performance for new build not measured; user requested to retest.
- **Preserved:** all legal data/chapters/agencies, search accuracy/ranking, department fines/court costs, offline, backups, calendar/citations/news; no production/My 10-21 changes; no added costs/dependencies; R2 release unchanged. GitHub Actions still awaits user-created CLOUDFLARE_API_TOKEN; Supabase admin email pending from previous cycle.


## Permanent administrator account setup (2026-12-31 UTC)

- Created/confirmed Supabase Auth user **admin@cophub.app** (id `899e667a-4c06-413c-84ef-cb877bacde15`) in CopHub project; inserted server-side `app_admins` row, permanent complimentary Pro membership (no expiration/payment), KS profile, audit entry.
- Added migration `202612310002_admin_mfa_required.sql`: `is_admin()` now requires `app_admins` row **and** JWT `aal='aal2'`; applied live. Auth config `mfa_allow_low_aal=false`, TOTP enroll/verify enabled. Added MFA enrollment/verification UI in Settings → Account & Access; Admin tab only shows after server `is_admin` true.
- Live verification: anonymous app_admins/profiles/memberships `[]`, admin RPCs 401; admin AAL1 `is_admin=false` / admin_stats 403 and Admin tab hidden; admin AAL2 (temporary TOTP, deleted after test) `is_admin=true` / admin_stats 200, Admin tab/dashboard live, Account shows AAL2 verified; entitlement token cached on beta.cophub.app. Sign-in email request accepted HTTP 200 (actual inbox receipt owner confirmation pending); default provider custom templates unavailable/rate limit 2/hour documented in `COPHUB-ADMIN-SETUP.md`.
- Deployed build `4a8ea98a6669` to beta.cophub.app; search perf preserved (local Chromium 9/9, calendar 64/64). Rollback tags unchanged (`pre-perf-opt-d6c5f75`; prior deploy build 18bdc2ea861b). Production/My 10-21 untouched; no added cost.


## Sign-in email delivery investigation and OTP UX fix (2026-12-31 UTC)

- **Investigation (Supabase Management API unified auth logs):** user's iPhone Safari requested `POST /auth/v1/otp` at **19:12:41 UTC** → 200 + `mail.send` to admin@cophub.app (magic_link, from noreply@mail.app.supabase.io, subject "Your sign-in link") → `GET /verify` 303 + audit login at **19:13:02 UTC** → app `/user` calls. A second `GET /verify` at 19:15:28 got 403 "Email link is invalid or has expired" (single-use/superseded link). Earlier Node verification sent a link at 19:07:29 UTC (UA node; consumed 1 of the 2/hour built-in quota); a Node request at 19:06:35 got 429 "after 43 seconds". Built-in SMTP: `smtp_host=null`, `rate_limit_email_sent=2`, documented best-effort/no SLA/2 per hour/project-team recipient restriction; org member list is only dbolling1995@gmail.com. Admin state: auth user confirmed, app_admins row, complimentary indefinite membership, **0 MFA factors**; owner still needs to enroll authenticator.
- **Fix (deployed build `1ac9780f129c`):** actionable 429 guidance (wait seconds, 1/min + 2/hour, sender/subject, Inbox/Spam), persistent 60 s resend cooldown after success / server retry-after after 429, disabled countdown buttons, Resend email button, single-use/1-hour guidance, friendly expired/reused-link message. No new services/costs. Docs: `COPHUB-AUTH-EMAIL-INVESTIGATION.md`, updated `COPHUB-ADMIN-SETUP.md`.
- **Verification:** live end-to-end MFA enrollment UI test (temporary Admin-API session + temporary TOTP factor, cleaned up): 8/8 PASS (AAL1 → Set up authenticator app → AAL2 → Back → Admin tab appears → dashboard loads). Local `otp-ux-test.cjs` 8/8; live mocked-POST OTP UX check 6/6 (zero real emails sent); final-build live search-perf 18 checks 0 FAIL (Chromium + WebKit); calendar-cloud 64/64; department-import-fix 26/26; statewide-v2, visual-audit, version-auto, offline-lookup pass on beta-test build; security:audit OK (277 files); smart:test + test:news passed; tsc clean.


## Simplified administrator sign-in (2026-12-31 UTC)

- **User request:** simple email-link sign-in without authenticator/MFA setup.
- **Change:** applied migration `202612310003_admin_mfa_optional.sql` — `is_admin()` now requires only an authenticated `auth.uid()` in `app_admins` (MFA no longer required; anonymous still blocked). Moved optional MFA UI into a collapsed `<details>` labeled "Optional: two-factor authentication (MFA)" with non-mandatory copy; email-link sign-in remains the primary flow. Removed "required for administrator access" messaging.
- **Deployed build:** `1e1d216dd85c` (built 2026-12-31T19:32:31.655Z) at beta.cophub.app / cophub-beta.pages.dev.
- **Live verification (13/13 PASS):** real magic-link verification URL → beta.cophub.app stores AAL1 session for admin@cophub.app → Admin tab visible without MFA → CopHub Admin dashboard loads (Registered users 1, server-verified access) → is_admin true / admin_stats 200 → Account shows Complimentary Pro / No expiration → MFA section closed/optional → test session signed out. Anonymous is_admin false / admin_stats 401. Zero real emails sent by tests (mail.send count in 2h remained 2: 19:07:29 and 19:12:41).
- **Regressions:** OTP UX 8/8 local; live search-perf 18 checks 0 FAIL (Chromium + WebKit); calendar-cloud 64/64; department-import-fix 26/26; security:audit OK (277 files); tsc clean. Docs updated: `COPHUB-ADMIN-SETUP.md`, `COPHUB-AUTH-EMAIL-INVESTIGATION.md`.


## Local-only sign-out fix (2026-12-31 UTC)

- **Root cause of empty Account card at 1:48 PM:** `signOutCloud()` called GoTrue `POST /auth/v1/logout` without scope; GoTrue defaults to global scope, revoking all sessions for the account. The automated live test's "Sign out on this device" at 19:33:04 UTC revoked the owner's 19:13 iPhone session (auth.sessions/refresh tokens became 0).
- **Fix:** `signOutCloud()` now calls `/auth/v1/logout?scope=local` (revokes current session only). Deployed build **`987ecaefcc1b`** (built 2026-12-31T19:49:53.417Z) at beta.cophub.app. Verified: direct logout-scope test 7/7 (A revoked 403, B survives 200 and can refresh); live simple-admin flow 13/13 (magic link → AAL1 admin tab/dashboard → optional collapsed MFA → local sign-out). After cleanup: 0 active sessions/refresh tokens for admin; owner must request one new sign-in link. Docs updated: `COPHUB-ADMIN-SETUP.md`, `COPHUB-AUTH-EMAIL-INVESTIGATION.md`.


## Hourly-cap message clarification (2026-12-31 UTC)

- User tap at 19:53:16 UTC returned the hourly project cap `429 email rate limit exceeded` (no Retry-After header; no email sent). Root cause: built-in email cap of 2/hour consumed by 19:07:29 UTC automated send and 19:12:41 UTC user link; next slot frees ~20:07–20:12 UTC (2:07–2:12 PM CST).
- **Fix deployed build `de479520156d`** (built 2026-12-31T19:54:33.856Z): distinguishes per-address cooldown 429 ("after N seconds" + countdown) from hourly cap 429 ("email rate limit exceeded" → hourly-limit explanation, no email sent). OTP UX suite 10/10 local. Docs updated.


## Home Screen app paste-link sign-in (2026-12-31 UTC)

- **Issue:** magic link signed in Safari at 20:08 UTC but not the existing iPhone Home Screen web app. Cause: iOS separates Home Screen web-app storage/session from Safari; email links open in Safari.
- **Fix deployed build `93b8672ba8d7`** (built 2026-12-31T20:10:42.246Z): collapsed "Using the Home Screen app? Paste the sign-in link" section in Account & Access; `verifyPastedSignInLink()` parses the email verify link's one-time token and completes `POST /auth/v1/verify` (`token_hash`) inside the app, storing the session there. Invalid/reused links show friendly errors. Live PWA-like test 11/11 PASS; local OTP UX 10/10. Owner's Safari session from 20:08:41 UTC remains active (not touched). No new costs.


## One-time device linking code for Home Screen app (2026-12-31 UTC)

- **Issue:** iPhone Safari and Home Screen web app have separate sessions; user wanted the Home Screen app signed in without email/paste-link steps.
- **Added:** migration `202612310004_device_link_codes.sql` (`device_link_codes` table, RLS/service-role only) + Edge Function `device-link` (`create` authenticated → 8-char code, SHA-256 stored, 10-min TTL, single active code/user; `redeem` atomic consume → Admin generate_link token_hash → client `/auth/v1/verify`). UI: "Sign in on the Home Screen app" → **Get one-time code** in signed-in Account & Access; "Sign in with a linking code from your signed-in device" in signed-out Account & Access. No email sent; no new costs.
- **Deployed build `3958b9dff3db`** (built 2026-12-31T20:18:57.175Z) at beta.cophub.app. Verified: Edge Function API 7/7; live two-context Playwright flow 12/12 (code → session → Admin tab/dashboard; invalid/reused rejected; test sessions signed out locally; owner's 20:08:41 Safari session untouched); OTP UX 10/10; live simple-admin flow 13/13.


## Home Screen app CORS fix for device linking (2026-12-31 UTC)

- **Symptom:** user's Home Screen app showed "Load failed" when verifying the linking code; function edge logs showed OPTIONS preflight 200 followed by no POST from the Home Screen user agent. Cause: CORS allowed only `https://beta.cophub.app`, while a Home Screen app installed from `https://cophub-beta.pages.dev` sends Origin `https://cophub-beta.pages.dev`.
- **Fix:** both Edge Functions (`device-link`, `entitlement-token`) now allow `beta.cophub.app`, `cophub-beta.pages.dev`, and Cloudflare Pages preview subdomains (`*.cophub-beta.pages.dev`) via origin reflection with `Vary: Origin`; other origins still fall back to configured ALLOWED_ORIGIN. Deployed function version 2 (`device-link` verify_jwt false; `entitlement-token` verify_jwt true). App build unchanged (`3958b9dff3db`).
- **Verified:** CORS preflight checks pass for both origins on both functions; live test in fresh `cophub-beta.pages.dev` context: code from beta.cophub.app redeemed → signed in as admin@cophub.app → Complimentary Pro shown → Admin tab visible. Cleanup local-only; owner's 20:08:41 Safari session remains the only active session.


## Custom SMTP live via Resend + 6-digit code sign-in (2026-12-31 UTC)

- **Provider/domain:** Resend free account; sending domain `auth.cophub.app` verified via Resend Auto configure in Cloudflare DNS (MX/SPF on send.auth, DKIM on resend._domainkey.auth confirmed via DoH); existing cophub.app Email Routing MX untouched. Resend sending-only API key saved only in local `C:\Users\dboll\.cophub\smtp.env`.
- **Supabase config:** PATCH auth config with smtp.resend.com:587, user resend, from no-reply@auth.cophub.app, sender CopHub, rate_limit_email_sent=30 (auth reloader log confirmed 2/1h→30). Magic-link and confirmation subjects/content updated to **"Your CopHub sign-in code"** with both link (`{{ .ConfirmationURL }}`) and 6-digit code (`{{ .Token }}`). Real `POST /auth/v1/otp` for admin@cophub.app at 20:41:43 UTC returned 200 after reload.
- **App build `d15e2fc985a6`** (built 2026-12-31T20:43:30.281Z): copy updated to new sender/subject and Home Screen code entry; code input retitled "Sign-in code from email" (6-digit code); 429/hourly messages updated. Local OTP UX 10/10; live mocked OTP UX 6/6 (zero emails). Docs updated. Owner asked to confirm receipt + 6-digit code in personal Gmail.


## Comprehensive security hardening cycle (2026-12-31 UTC)

**Rollback checkpoint:** tag `pre-security-hardening-ad17933` (commit `ad17933`, build `d15e2fc985a6`). **Deployed build:** `9405e7b02d9b` (built 2026-12-31T21:00:30.834Z) at beta.cophub.app; source commit after this doc commit. **Report:** `COPHUB-SECURITY-HARDENING.md`.

- **Backend:** migrations 005/006 applied live — email-bound invitations (required valid email, verified-email redemption, atomic row-lock single-use, expired/revoked rejection, admin list RPC without hashes), RLS hardening (removed admin write/all policies; revoked direct DML/select on sensitive tables), devices + atomic per-user lock registration (default limit 3, per-user admin override, remove/revoke, no re-register), security_events flags, expanded admin_stats + admin device/security/limit RPCs, MFA-if-enrolled admin gate. Edge Function entitlement-token v3 binds premium tokens to device id and enforces device limit/revocation.
- **Frontend build 9405e7b02d9b:** verified entitlement gate (Free/Pro) with paywall notices; Free lookup unaffected; Free users get read-only citations/calendar and locked Department Profile; Share App Only preserved while profile share blocked for Free; My Devices UI under Account & Access; admin dashboard Devices/Security tabs, expanded stats, device limit controls; device-bound offline verification with monotonic clock and forged-token rejection.
- **Tests:** live backend security suite **45/45 PASS**; live UI security suite **29/29 PASS** (real temporary Free/Pro/Admin QA accounts; cleaned up); admin MFA-if-enrolled policy **3/3 PASS**; live search-perf **18/0 FAIL** (Chromium+WebKit); local regressions (test-only TEST_PRO flag for premium suites): statewide-v2, visual-audit, version-auto, offline-lookup, calendar-cloud, department-import-fix, otp-ux 10/10, lookup-modes, toggle-design, mobile-share, search-perf 18/18, smart:test 226+12, test:news, security:audit OK. Admin account untouched (admin@cophub.app, complimentary indefinite, factors 0, 2 owner sessions); 0 QA users/invites/events/devices remain. No added cost; no physical-device testing this cycle.


## Apple-inspired redesign cycle (2026-12-31 UTC)

- **Rollback checkpoint:** tag `pre-redesign-e34fac5` (commit `e34fac5`, build `9405e7b02d9b`). **Deployed build:** `a63762db4bf8` (built 2026-12-31T2122:57 UTC) at beta.cophub.app; source commit after this doc commit. **Report:** `COPHUB-REDESIGN.md`.
- **Implemented:** new approved navy/silver shield + star + open book + blue/gold emblem replacing old target logo everywhere; generated SVG/PNG icon set (1024/512/192/180/maskable 192+512/favicons/ICO/1200x630 OG social card), updated manifest (id/start_url/scope preserved), layout metadata, SW cache v10, immutable icon headers; centralized design system in brand.css (system fonts, neutral dark/light/Auto tokens, grouped settings, restrained blue accents, typography/spacing/radii); new brand header with emblem + CopGold wordmark + slogan; Lookup screen title/search/compact shortcuts; bottom fixed iOS tab bar with outline icons/labels, auto-hide on downward scroll, show on upward/top/bottom, hide on real keyboard viewport shrink, reduced-motion + safe-area support; Account summary header/tier pill, MFA copy setup key, My Devices/admin/citations/calendar/cheat sheet/news/department restyled via shared tokens.
- **Verification:** live search-perf 18/0 FAIL (Chromium+WebKit); live startup spot-check load 328ms, interactive 353ms, DOM 135, transfer ~1473KB, 0 requests 3-6s; local regressions pass (statewide-v2, visual-audit 5 profiles 0 issues, version-auto, offline-lookup, calendar-cloud, department-import-fix, otp-ux 10/10, lookup-modes, toggle-design, mobile-share, search-perf 18/18, smart 226+12, news, security audit OK). Tests updated only for intentional redesign token/label changes. 23 actual live screenshots in selftest/redesign-screens/final. No auth/security/data changes; QA accounts cleaned; admin untouched; no added cost. Physical iPhone/Android verification not performed this cycle.


## Final security, infrastructure, beta and commercial readiness (2026-12-31 UTC)

- **Rollback:** tag `pre-final-readiness-7cb745d` (commit `7cb745d`, build `a63762db4bf8`). **Deployed build:** `569eaad095cd` (built 2026-12-31T21:45:59Z) at beta.cophub.app; source commit after this doc commit. **Report:** `COPHUB-FINAL-READINESS.md` + onboarding/legal/Stripe/business docs.
- **Added:** migration 007 pg_cron log retention (security events 90d, audit 365d; job cophub-prune-security-logs active); admin destructive-action confirmations and membership/invitation/device history card; centralized pricing config `lib/pricing.ts` (Free $0, Pro $1.99/mo, $14.99/yr, 30-day trial flag, billingEnabled false); legal drafts, beta onboarding/feedback, Stripe plan, business/trademark/support-email checklist, cost/scalability estimates with current Cloudflare R2/Supabase/Resend pricing.
- **Verified:** live backend security suite 45/45 PASS; live UI security suite 29/29 PASS on build 569eaad095cd; auth-outage Free lookup 6 cards PASS; live search-perf 18/0 FAIL (Chromium+WebKit); live startup load 294ms, interactive 319ms, DOM 135, transfer ~1473KB, 0 requests 3-6s (approved redesign baseline a637: 328/353ms); QA cleaned (0 qa users/invites/events; admin keys intact: 2 sessions, 0 factors, 1 admin row, complimentary/no expiry).
- **Blocked/owner actions:** GitHub CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID secrets missing (workflow prepare only; latest run 53043034131 skipped build/deploy/r2); strict universal admin MFA blocked on owner TOTP enrollment (currently MFA-if-enrolled verified 3/3); two tester emails not supplied; ordinary-officer inbox delivery awaits real tester; support@cophub.app not verified/advertised; Stripe not configured/active; physical-device testing not performed.
