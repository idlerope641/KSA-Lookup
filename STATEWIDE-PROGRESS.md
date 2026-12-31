# Statewide expansion progress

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
