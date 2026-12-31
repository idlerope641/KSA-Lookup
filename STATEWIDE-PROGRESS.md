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

## Phase 3 — KAR and KDWP — in progress
## Remaining phases
4. Automated synchronization — pending.
5. Search and legal cards — pending.
6. Department profiles and import — pending.
7. Welcome — pending.
8. News, cheat sheets, case law — pending.
9. Push feasibility — pending.
10. Offline, security, migration — pending.
11. Regression and beta deployment — pending.

## Release gates
No production merge or deployment without explicit approval. No claim of complete coverage until official chapter and XML inventories reconcile. Never replace verified data with failed or partial fetches. Do not label general legal references as offenses. Preserve citation snapshots and environment-specific IndexedDB/cache isolation. No paid services or automatic camera access. Execute baseline and expanded tests in a real checkout before deployment. Record actual results and unresolved gaps here.
