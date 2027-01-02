# Online-only Pill Photographs — accuracy, licensing, mirror authenticity, admin controls and coverage

Date: 2027-01-02
Status: **Implemented as a reversible, online-only, metadata-only feature in CopHub beta. Photograph files are never stored, proxied, rehosted or included in offline databases. Only photographs with an explicit compatible license and a strictly verified association are publicly available. DailyMed/SPL labeler photographs remain excluded because reuse/embedding permission is unresolved.**

## 1. Executive summary

| Metric | Prior expansion | After strict audit |
|---|---:|---:|
| Searchable medication records | 48,103 | 48,103 |
| Records with approved, verified photograph | 2,229 | **2,130** |
| Approved photo references | 2,229 | **2,130** |
| Approved views | 2,233 | **2,134** |
| Usable coverage of searchable records | 4.6338% | **4.4280%** |
| Records without an approved photo | 45,874 | **45,973** |
| Approved providers | 2 | **2** (`wikimedia_nlm`, `github_nlm_pillbox`) |
| Photograph files stored by CopHub | 0 | **0** |
| Added recurring infrastructure cost | $0 | **$0** |

The strict audit reevaluated all 2,229 previously approved source entries against exact-normalized imprint matching and a ±0.5 mm size tolerance:

- **Retained from baseline: 2,127** (2,125 mirror entries + 2 Wikimedia entries).
- **Quarantined from baseline: 102** mirror entries (imprint 43, color 25, shape 10, score 10, size 10, and 4 entries with two conflicting fields). Full entry lists are in `data/pill-identifier/photo-strict-audit.json`.
- **Newly approved via NLM image-specific correction fields: 3** (`55111-159` and `55111-157` omeprazole color correction; `60505-0252` tizanidine score correction).
- **Net total: 2,127 + 3 = 2,130** unique approved searchable records; **4.4280%** coverage of 48,103 searchable records.

The NLM Pillbox final archive separates image provenance at row level (`https://datadiscovery.nlm.nih.gov/api/views/crzr-uvwg.json`):

- `image_source=NLM` — **7,713 rows / 7,623 unique images**. Treated as NLM-created U.S. Government works, supported by NLM Web Policies (`https://www.nlm.nih.gov/web_policies.html`).
- `image_source=SPL` — **1,804 rows / 1,167 unique images**. Labeler/manufacturer-contributed; no written reuse/embedding permission on file. **Excluded and locked off.**
- `image_source=PKG` — **262 rows / 1 unique placeholder image** (`no_product_image.jpg`). **Excluded as not a pill photograph.**

Individual NLM archive JPEGs are served externally by the GitHub mirror `usarid/nlm-pillbox-images`, pinned to commit `e7e723f541bb967a85e056237907ca68151d5269`. Cryptographic verification is anchored to the official NLM ZIP (`https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip`). CopHub stores only compact JSON metadata (catalog **1,998,528 bytes minified**) and loads images directly from the external host only on explicit user action.

## 2. Licensing and provenance evidence

Official evidence reviewed on 2027-01-02:

- **HHS Pillbox-Engine data dictionary** (`https://github.com/HHS/pillbox_docs/wiki/Pillbox-Engine-data-dictionary`): `image_source` is documented as “the agency/program which took the picture of the pill.” `pillbox_imprint`, `pillbox_color_text`, `pillbox_shape_text`, `pillbox_size` and `pillbox_score` are documented as NLM image corrections and are preferred over SPL label fields when present.
- **Archived Pillbox FAQ/statistics** (`https://web.archive.org/web/20200407074810/https://pillbox.nlm.nih.gov/statistics.html`): Pillbox images came either from pharmaceutical companies submitting to FDA or from NLM/VA pill photography programs, and Pillbox “may only contain images that may be downloaded and freely used.”
- **NLM Web Policies** (`https://www.nlm.nih.gov/web_policies.html`): works produced by the U.S. Government are not subject to copyright in the United States and may be freely used or reproduced with acknowledgment of NLM as the source. Attribution used: “NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work; PD US NIH). Source: National Library of Medicine.”
- **Socrata archived metadata** (`https://datadiscovery.nlm.nih.gov/api/views/crzr-uvwg.json`): `image_source` counts NLM 7,713, SPL 1,804, PKG 278, null 74,130 across all archived rows; image-specific fields are defined as NLM corrections.
- **Wikimedia Commons**: the 2 approved files have explicit `LicenseShortName=Public domain`, `License=pd`, `UsageTerms=Public domain`, `Copyrighted=False`, artist NLM and NLM Pillbox credit.

Residual legal question: the public documentation says Pillbox “may only contain images that may be downloaded and freely used,” but it does not explicitly state whether any `image_source=NLM` photographs were taken by federal contractors rather than federal employees. We therefore document this as a residual clarification request and quarantine anything without sufficient provenance evidence. A draft request to NLM is in `docs/pill-identifier/NLM-CLARIFICATION-REQUEST-DRAFT.md`; it has **not been sent**. SPL and DailyMed images remain locked off until written permission exists.

Historical caveat: Pillbox was retired January 29, 2021 and its photographs are frozen at the August 2020 final archive. Capture dates are not recorded in archive metadata. Every NLM Pillbox photograph is treated as historical and the UI displays verbatim:

> Historical reference photograph from the NLM Pillbox archive. Current product appearance may differ.

## 3. Mirror authenticity, ownership and availability risk

- **Ownership/stability**: `usarid/nlm-pillbox-images` is a public personal GitHub repository created 2026-05-15, last pushed 2026-05-16, approximately 5.8 GB, with no GitHub-detected license metadata; its README claims CC0. CopHub does **not** rely on that claim; the basis is the official NLM archive provenance.
- **Official authenticity manifest**: `data/pill-identifier/pillbox-archive-hashes.json` was generated from the official NLM ZIP central directory plus full ZIP entry verification for all **8,693** JPEGs. Each file records uncompressed size, CRC32, SHA-256 and Git blob SHA-1. Verification results: **CRC mismatches 0, GitHub tree blob SHA-1 mismatches 0, missing files 0**; all 8,693 GitHub tree blob SHA-1s and sizes match the official archive entries.
- **Discovery verification**: `discover-pillbox.mjs` compares every GitHub tree blob against the official manifest and downloads a small deterministic raw sample into memory only (never persisted) to compare SHA-256 and byte length. Any mismatch aborts discovery.
- **Incremental maintenance**: `maintain.mjs` fetches one pinned GitHub tree per maintenance run (at most every 168 hours, or with `--force-remote`), verifies every mirror file's size and Git blob SHA-1 against the manifest, and fetches only a small rotating raw sample (default 8 photos) into memory for SHA-256 verification. It avoids recurring bulk downloads. Missing or changed files are quarantined; temporary network outages preserve previous verified metadata and retry via normal backoff/schedule. No photograph bytes are cached or persisted.
- **GitHub policy/bandwidth risk**: GitHub Acceptable Use / excessive-bandwidth policies and repository lifecycle are outside CopHub control. A third-party mirror can be deleted, rate-limited or domain-blocked; GitHub cannot guarantee permanent archival. CopHub limits requests to explicit user clicks (no preloading), uses only the pinned raw path, displays attribution and fails closed/quarantines affected references. Alternative mirrors reviewed: official `ftp.nlm.nih.gov` ZIP is bulk-only and not suitable for per-image browser hotlinking; `pillbox.nlm.nih.gov` was retired; RxIMAGE/C3PI are bulk-only; Wikimedia Commons has only 2 NDC-mapped Pillbox files. Requesting an official per-image NLM URL/mirror is point 4 of the NLM draft request. If the mirror disappears, maintenance quarantines missing references and the UI shows “Photograph unavailable for this medication.”
- **CSP**: `public/_headers` `img-src` allows only `'self'`, data, blob, `https://upload.wikimedia.org` and `https://raw.githubusercontent.com`. No image host is in `connect-src`; DailyMed is not in CSP. Images use `<img referrerpolicy="no-referrer">` with no credentials.

## 4. Strict matching rules (`lib/pill/photo-matching.mjs`, version 2.0.0)

Product NDC (after documented normalization) remains the anchor. No association is made from name, ingredient or visual resemblance alone.

- **Imprint**: exact agreement after normalizing only case, punctuation/whitespace and front/reverse ordering. Matching uses strict punctuation-preserving / compact exact token-multiset comparison. **No edit distance, no single-character typo tolerance, no duplicate-token collapsing, no MG/MCG stripping.** `O/0`, `I/1`, `B/8`, `S/5` remain distinct; missing or extra characters reject.
- **Size**: absolute tolerance tightened from ±1.0 mm to **±0.5 mm** because SPL measurements are published in whole millimeters and justify rounding tolerance only, not a visible 1 mm shift.
- **Colors/shapes/scoring**: known color/shape sets must match; `OTHER`/`NONE` are unspecified; score must match when both sides publish a score; null is not treated as 0.
- **Strength/active ingredients/dosage form**: normalized strength and active-ingredient agreement; conflicting release/functional dosage-form modifiers reject.
- **NLM image corrections**: when present, `pillbox_imprint`, `pillbox_color_text`, `pillbox_shape_text`, `pillbox_size`, `pillbox_score` take precedence over SPL fallback fields.
- **Labeler**: not a hard equality requirement because acquisitions/renames occur; archived vs current labeler difference is recorded (`labelerChanged`) for transparency. Runtime still re-verifies NDC + characteristics against the current published record.

Runtime resolution re-verifies the published record against the compact expected snapshot; if characteristics change or the record disappears, the reference is hidden/quarantined by maintenance.

## 5. Continuity classification and historical disclosure

Each approved reference records:

- `continuityStatus=verified_current_product`: the current published record still matches the archived NDC and characteristics.
- `continuityStatus=verified_historical_product`: the record is marked historical/discontinued in the published dataset.
- `archiveDate` (`2020-08` for NLM Pillbox final archive; `2010/2011` for Wikimedia uploads), verification date, provider, archived labeler and labeler-change flag.

Current approved catalog: **2,123 current-product associations**, **7 historical-product associations**, **302 associations with archived/current labeler differences**. The viewer displays the exact historical archive wording and checks the association against the current published record. Discontinued products outside the published 48,514-record dataset cannot be linked.

## 6. Discovery funnel (strict rules)

| Stage | Count |
|---|---:|
| Archived Pillbox rows with `has_image=True` | 9,779 |
| Unique archived images | 8,693 |
| NLM-created rows (`image_source=NLM`) | 7,713 |
| NLM-created unique images | 7,623 |
| NLM rows with no current NDC match in published dataset | 5,408 |
| NLM rows joined to current records (evaluated pairs) | 2,305 |
| Unique current records joined | 2,282 |
| Approved pairs | 2,167 |
| Approved unique records (all) | 2,145 |
| Approved unique searchable records | 2,130 |
| Approved non-searchable records excluded | 15 |
| Rejected pairs due to characteristic conflict | 138 |
| Duplicate pass pairs collapsed | 22 |
| Records with multiple distinct verified archive views | 4 |
| Overlap with existing Wikimedia provider (deduped) | 2 |
| New mirror source entries generated | 2,128 |
| Technical rejections | 0 |
| Photograph files stored by CopHub | 0 |

NLM rejection counts by conflicting field (overlaps counted): imprint 49, colors 40, size 29, shapes 13, score 13, strength 3. Detailed per-record evidence is in `data/pill-identifier/photo-rejections.json` (138 NLM rejections, 530 SPL pending-permission rows, 0 technical rejections).

SPL pending-permission funnel: 1,804 rows / 1,167 unique images; 562 joined rows / 558 unique records; under the strict matcher 530 pairs / 529 records / 523 searchable would pass if permission existed, of which 519 searchable records are not otherwise covered. PKG placeholder: 262 rows / 1 image, excluded. Wikimedia Commons: 6,684 `Category:PD US NIH` files enumerated; 32 Pillbox-credit files; only 2 map to current NDCs and both are approved (also deduplicated against mirror equivalents). Other sources reviewed (RxIMAGE/C3PI bulk-only, FDA/DEA/NIH non-NDC imagery, research datasets, manufacturer/commercial/AI) remain excluded as documented in the discovery report.

## 7. Law-enforcement coverage report

Generated by `scripts/pill/photos/report-le-coverage.mjs` into:

- `data/pill-identifier/photo-le-coverage-report.json`
- `docs/pill-identifier/PHOTO-COVERAGE-LE.md`

Scope and separation:

- The published 48,514-record dataset contains only oral dosage forms (tablets, capsules, pills and **825 searchable lozenges**). **Searchable oral tablet/capsule records = 47,278** (coverage 4.51%); 825 searchable lozenges are separated as outside the Pill Identifier tablet/capsule scope. Patches, liquids, injections and other non-oral-solid forms are outside this published dataset and are not counted as missing tablet photos. Fentanyl has **0** matching records in this oral-solid dataset and is explicitly marked not present.
- Controlled-substance categories are separated and non-additive (a federal CII product may also be Kansas-controlled): Federal CII 1,548 records / 64 photos / 4.13%; Federal CIII 407 / 21 / 5.16%; Federal CIV 1,578 / 61 / 3.87%; Federal CV 725 / 5 / 0.69%; Kansas-controlled any schedule 4,551 / 156 / 3.43% (Kansas CII 1,548 / 64, CIII 404 / 21, CIV 1,575 / 61, CV 1,024 / 10); noncontrolled prescription (no verified federal or Kansas schedule) 34,154 / 1,927 / 5.64%; OTC 8,868 / 52 / 0.59%. “Not verified/not scheduled” means no verified dataset match, not a legal determination.
- For each requested medication (oxycodone, hydrocodone, alprazolam, clonazepam, diazepam, lorazepam, amphetamine/dextroamphetamine, lisdexamfetamine, methylphenidate, methamphetamine, morphine, hydromorphone, codeine, tramadol, buprenorphine, methadone, fentanyl, zolpidem, carisoprodol, gabapentin, pregabalin, phenobarbital, plus other controlled substances) the report lists total/current/historical record counts, approved photo counts, coverage %, strengths available vs with coverage, labeler coverage, dosage forms, unique imprints vs covered, federal/Kansas schedule breakdowns, photo source counts, archive/source date, verification date and historical age note.
- No law-enforcement encounter-frequency claims are made; no official Kansas-specific encounter-frequency dataset is bundled.

## 8. Admin usability and safeguards

- `app/admin-panel.tsx` and `lib/pill/photo-admin.mjs` add admin search by medication, NDC, imprint (including compact form), labeler/manufacturer, provider, schedule and verification status; filters for provider, federal/Kansas schedule category and continuity/labeler-change status; and 50-row pagination.
- Existing controls are preserved: global kill switch, independent approved-provider toggles, per-photo exclusion (`disabledPhotoIds`), audit logging, server-side admin authorization and fail-closed behavior. Filtering/pagination is client-side over metadata only; disabled selections persist while paging/filtering.
- No officer/case/citation/search/account data is sent to image providers; no camera, microphone, location, AI or analytics; no photo preloading, caching, offline photo storage, proxying or rehosting. Service worker is `cophub-${env}-v24` and excludes `/pill-identifier/`.

## 9. Published coverage audit

| Metric | Value |
|---|---:|
| Total medication records | 48,514 |
| Searchable pill records | 48,103 |
| Searchable oral tablet/capsule records | 47,278 |
| Searchable records outside tablet/capsule scope (lozenges) | 825 |
| Records with approved verified photograph | **2,130** |
| Approved references / views | **2,130 / 2,134** |
| Records with multiple approved views | 4 |
| Provider references: Wikimedia / GitHub mirror | 2 / 2,128 |
| Current-product associations | 2,123 |
| Historical/discontinued associations | 7 |
| Associations where archived/current labeler differs | 302 |
| Records without approved photograph | 45,973 |
| Unresolved DailyMed permissions | 48,103 |
| Unresolved SPL Pillbox images (joined) | 558 (519 matching searchable records not otherwise covered under strict rules) |
| Quarantined/rejected catalog associations | 0 |
| Duplicate approved photo references | 0 |
| **Usable coverage** | **4.4280%** (2,130 / 48,103) |
| Coverage of oral tablet/capsule records | 4.51% (2,130 / 47,278) |
| Average photo transfer per request | ~159,628 bytes |
| Catalog metadata | 1,998,528 bytes minified |
| Photograph files stored by CopHub | 0 |
| Added recurring cost | $0 |

Honesty note: DailyMed label-media metadata (48,103 records; 249,622 references) and the 6,104-record filename heuristic are not usable photographs and are not counted. Only 2,130 records have an explicit compatible license and a strictly verified NDC-anchored association. SPL images remain locked off until written permission exists. The 2020 archive is historical and not updated.

## 10. Scripts, tests and limitations

- `scripts/pill/photos/discover-pillbox.mjs` — deterministic discovery: Socrata pagination, official ZIP range verification, full hash-manifest/tree Git blob verification, raw SHA-256 sample, strict matching, dedupe, source generation, transition audit, funnel/rejection reports.
- `scripts/pill/photos/maintain.mjs` — rebuilds catalog; verifies remote metadata and hashes incrementally; quarantines missing/changed/duplicate/characteristic-changed entries; preserves metadata on temporary outages.
- `scripts/pill/photos/report-le-coverage.mjs` — generates law-enforcement JSON/Markdown coverage report.
- `scripts/pill/photos/test.mjs` — 77 permanent tests: strict imprint lookalikes/typos, ±0.5 mm size, NLM image corrections, confidence categories, provider/license/URL policy, hash manifest, mirror verification, strict audit counts, continuity wording, admin search/filter/pagination, LE report, catalog/quarantine/outage, CSP/SW/privacy and SQL gates.
- Limitations: physical iPhone/Android devices, real software keyboards, installed PWAs and screen readers are not available; Chromium/WebKit emulation is used. Real owner-authenticated admin write/kill-switch toggle remains unverified live because owner credentials are unavailable; mocked admin RPC tests and live server-side denial/gates are verified. The GitHub mirror is third-party and static; long-term retention is outside CopHub control (pinned commit, manifest hash verification and maintenance quarantine mitigation). NLM contractor/employee clarification is pending and has not been sent.

## 11. Beta deployment and verification

- **Code/data commit**: `044dcb2ebb0786898f34f3b7c629cca4b9623561` — `fix(pill): strict photo accuracy, hash-verified mirror, LE coverage and admin filters`, pushed to `statewide-expansion` only. Production `main` remained `72ebf51dafbdfc6e847c0addad9e885c9c12d50d` and was not modified.
- **Workflow runs**: `CopHub Beta (Cloudflare Pages + R2)` run `53227706749` succeeded (deployed to Cloudflare Pages `cophub-beta`); `Pill Identifier regression gates` run `53227706791` succeeded; `Search prefix regression` run `53227706731` succeeded.
- **Live beta build verified**: `https://beta.cophub.app/version.json` returned build `80452f363a96`, appVersion `2.4.0`, `beta: true`, builtAt `2027-01-02T01:13:57.953Z`.
- **Live beta catalog verified**: `https://beta.cophub.app/pill-identifier/photos/catalog.json` SHA-256 equals the committed local catalog; 1,998,528 bytes; 2,130 photos / 2,134 views; coverage 4.428%; 2,123 current-product associations; 7 historical/discontinued associations; 302 labeler-change associations; providers `{wikimedia_nlm: 2, github_nlm_pillbox: 2128}`; sample historical entry `0078-0431` retains `archiveDate: 2020-08` and `verified_historical_product`.
- **Live beta SW/CSP/bundle verified**: `/sw.js` serves cache `v24` and excludes `pill-identifier`; CSP `img-src` allows only `'self'`, data, blob, `https://upload.wikimedia.org`, `https://raw.githubusercontent.com`; live JS chunks contain the exact historical archive wording and admin search/schedule/status/pagination controls.
- **Local gates passed**: `node scripts/pill/photos/test.mjs` **77/77**; `node scripts/pill/test.mjs` **55/55**; `scripts/ui/test-citation-workflow.mjs` **28/28**; `scripts/ui/test-lookup-redesign.mjs` **36/36**; Playwright citation browser emulation **72/72** (Chromium Pixel 7 + WebKit iPhone 13, including service-worker v23→v24 update, offline, rollover, keyboard/viewport and PWA resume); `tsc --noEmit` clean; `next build` succeeded; security audit OK; legal 18/18; infra 49/49 + R2 23/23; news fixtures pass; Smart tests 36/36, headlight 10/10, incremental prefix 106/106, prefix regression pass; sync verify OK; 1,200-record benchmark pass.
- **Verification scope**: Chromium/WebKit emulation only; physical iPhone/Android devices, real software keyboards, installed PWAs and screen readers remain manual QA. Real owner-authenticated admin write/kill-switch toggle remains unverified live because owner credentials are unavailable; mocked admin RPC tests and live server-side denial/gates are verified. A documentation-only follow-up commit may produce a newer beta build with identical application code and catalog data.
