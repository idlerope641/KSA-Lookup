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
