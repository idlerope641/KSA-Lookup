# Online-only Pill Photographs — source review, permissions, matching, discovery funnel and coverage

Date: 2027-01-01
Status: **Implemented as a reversible, online-only, metadata-only feature in CopHub beta. Photograph files are never stored, proxied, rehosted or included in offline databases. Only photographs with an explicit compatible license and a verified medication association are publicly available. DailyMed/SPL labeler photographs remain excluded because reuse/embedding permission is unresolved.**

## 1. Executive summary

| Metric | Before this expansion | After this expansion |
|---|---:|---:|
| Searchable medication records | 48,103 | 48,103 |
| Records with approved, verified photograph | 2 | **2,229** |
| Approved photo references | 2 | **2,229** |
| Approved views | 2 | **2,233** |
| Usable coverage of searchable records | 0.0042% | **4.6338%** |
| Records without an approved photo | 48,101 | **45,874** |
| Approved providers | 1 (`wikimedia_nlm`) | **2** (`wikimedia_nlm`, `github_nlm_pillbox`) |
| Photograph files stored by CopHub | 0 | **0** |
| Added recurring infrastructure cost | $0 | **$0** |

The expansion is possible because the original NLM Pillbox final archive separates image provenance at row level:

- `image_source=NLM` — **7,713 rows / 7,623 unique images**. These are NLM-created U.S. Government works. NLM Web Policies state that works produced by the U.S. government are not subject to copyright in the United States and may be freely used or reproduced with acknowledgment.
- `image_source=SPL` — **1,804 rows / 1,167 unique images**. Labeler/manufacturer-contributed photographs that may be copyrighted; no written reuse/embedding permission is on file. **Excluded and locked off.**
- `image_source=PKG` — **262 rows / 1 unique placeholder image** (`no_product_image.jpg`). **Excluded as not a pill photograph.**

The individual NLM archive JPEGs are served externally by the GitHub mirror `usarid/nlm-pillbox-images`, pinned to commit `e7e723f541bb967a85e056237907ca68151d5269`. Discovery verified all **8,693** mirror JPEG filenames and byte sizes are identical to the official NLM ZIP central directory (`pillbox_production_images_full_202008.zip`). CopHub stores only small JSON metadata (catalog 1,743,496 bytes minified, about 121 KB gzip) and loads images directly from the external host on explicit user action.

## 2. Why the original pipeline found only 2 records

The previous implementation did not enumerate the available public-domain Pillbox photography; it only inspected a narrow slice:

1. It fetched `Category:PD US NIH` (6,684 files) but filtered titles with a filename regex (`/^File:\d{6,}.*lg|lg\.jpg$|oral tablet|oral capsule|mg/i`) to 40 candidates. That dropped any Pillbox file whose title did not look like a dosage-form filename and missed files outside that category and category subpages.
2. Pillbox-related Commons searches were partial/rate-limited (CirrusSearch “too busy”); no complete paginated search or uploader/file-history/structured-data traversal was completed.
3. It treated the Pillbox **legacy image identifier** as if it were always a 9-digit NDC and matched naively by zero-padded string. Legacy Pillbox image ids are not all NDCs (many are 6-digit sequence ids or mixed package/image ids), so this produced very few matches.
4. It did not inspect the NLM Pillbox Socrata archive fields (`image_source`, `product_code`, `splimprint`, `splcolor_text`, `splshape_text`, `splsize`, `splscore`, `spl_strength`, `dosage_form`) or join the final archive's 7,713 NLM-created image rows to current CopHub records.
5. The runtime matcher required exact labeler name and exact untrimmed snapshot fields, so legitimate 2020 archive images whose labeler had since been acquired/renamed (for example Qualitest→Par Health USA; Eon Labs→Sandoz) or whose archived imprint had benign punctuation/repetition differences would be rejected even after an exact NDC match.

The 2-photo result was therefore a limitation of the narrow discovery/matching pipeline, not the maximum legitimate public-domain coverage. With exhaustive enumeration and documented normalization, **2,229 searchable records (4.6338%)** have a verified public-domain NLM Pillbox photograph.

## 3. Architecture and safeguards (updated)

- **Provider policy**: `lib/pill/photos-registry.mjs` is the pure allowlist/policy module. Approved providers are `wikimedia_nlm` and `github_nlm_pillbox`. Unapproved providers (DailyMed, SPL/labeler Pillbox archive, RxIMAGE, FDA, DEA, manufacturer, commercial) remain server-side locked off.
- **Matching engine**: `lib/pill/photo-matching.mjs` is a deterministic, tested module shared by discovery, catalog maintenance and runtime resolution. See section 6.
- **Client metadata retrieval**: `lib/pill/photos.ts` fetches server policy via `pill_photo_public_config` (no-store, short timeout) and the same-origin metadata catalog only on click. No image request occurs before click.
- **Display**: approved images load directly from the external host in the existing in-app dialog with loading, fit/enlarge, multiple views, attribution, license/source link, historical-reference warning, privacy note and supplemental disclaimer. `<img referrerpolicy="no-referrer">`; no credentials, proxy or rehosting.
- **CSP**: `public/_headers` `img-src` allows only `'self'`, data, blob, `https://upload.wikimedia.org` and `https://raw.githubusercontent.com`. Neither Wikimedia nor GitHub hosts are added to `connect-src`. DailyMed is not in CSP.
- **Storage**: no photograph file is stored anywhere in CopHub (repository, `public/`, Cache Storage, IndexedDB, localStorage, service-worker caches, R2 or Supabase). The service worker is `cophub-${env}-v23` (bumped from v22 for the citation mobile fixes) and excludes `/pill-identifier/` from automatic caching. Only small metadata JSON and a tiny Supabase policy row/audit entries are persisted.
- **Offline**: Pill Identifier remains fully functional offline. Pressing View Pill Photograph offline shows “An internet connection is required to view medication photographs.”
- **Admin controls**: global kill switch, independent provider toggles for both approved providers, per-photo reference exclusion, coverage statistics, verification date and audit reason. Changes apply on the next request immediately, and open dialogs re-check policy about every 4 seconds.
- **Shared-database compatibility**: the existing `providers` object in `pill_photo_public_config()` remains exactly `{"wikimedia_nlm": boolean}` because production clients reject unknown keys inside `providers`. The new mirror flag is returned in an additive top-level `providersExt` object and stored in a separate `pill_photo_config_archive` row, so the older production admin setter cannot wipe it and production v2.4.0 ignores the extra field. SQL migration `202701010016_pill_photo_archive_provider.sql` adds this without changing production behavior.

## 4. Exhaustive discovery / verification results by provider

Machine-readable evidence: `data/pill-identifier/photo-discovery-report.json`, `data/pill-identifier/photo-rejections.json`, `data/pill-identifier/photo-commons-report.json`, `data/pill-identifier/photo-maintenance.json`, `public/pill-identifier/photos/catalog.json`.

### 4.1 NLM Pillbox 2020 archive via external GitHub mirror (`github_nlm_pillbox`)

Official sources:
- NLM Data Discovery archived Pillbox data (Socrata `crzr-uvwg`): all `has_image=True` rows fetched with pagination (5,000/page, 2 pages), retries/backoff.
- Official NLM ZIP `https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip`: only HEAD + HTTP Range requests for the 778,884-byte central directory; the 1.09 GB ZIP is never downloaded. 8,693 JPEG entries enumerated.
- Mirror `https://github.com/usarid/nlm-pillbox-images`: one recursive tree request at pinned commit `e7e723f541bb967a85e056237907ca68151d5269`. All 8,693 mirror JPEG names and byte sizes match the official ZIP exactly (0 mismatches, 0 missing, 0 extra). Only `images/` originals are used; background-removed PNGs are not used.

Funnel:

| Stage | Count |
|---|---:|
| Archived Pillbox rows with `has_image=True` | 9,779 |
| Unique archived images | 8,693 |
| NLM-created rows (`image_source=NLM`) | 7,713 |
| NLM-created unique images (all present in mirror) | 7,623 |
| NLM rows with no current NDC match in the published dataset | 5,408 |
| NLM rows whose archived product NDC joins a current record | **2,305 row↔record pairs** |
| Unique current records joined | **2,282** |
| Pairs evaluated by the matching engine | 2,305 |
| Approved pairs | **2,266** |
| Approved unique records (all) | 2,244 |
| Approved unique records that are searchable | **2,229** |
| Approved unique records not searchable by CopHub's rule (no imprint and no color+shape; excluded) | 15 |
| Rejected pairs due to characteristic conflict | **39** |
| Duplicate pass pairs collapsed (same image/record or same record multiple images) | 22 |
| Records with multiple distinct verified archive views | 4 |
| Already covered by existing Wikimedia provider (overlap; deduped) | 2 |
| New mirror source entries generated | **2,227** |
| Technical rejections (missing mirror file, bad URL, etc.) | 0 |
| Photograph files stored by CopHub | 0 |

Rejection reasons for the 39 NLM pairs (all are exact normalized-NDC candidates that conflict with the current record; none are published):

| Conflicting field | Count |
|---|---:|
| Color | 13 |
| Size | 17 |
| Imprint | 1 |
| Score | 4 |
| Shape | 1 |
| Strength/active ingredient | 3 |
| **Total** | **39** |

Examples (full detail in `photo-rejections.json`): NDC `0378-6325` archived orange vs current brown; `68180-758` archived purple vs current brown; `0054-4498` archived size 1 mm vs current 6 mm; `13668-136` archived imprint `11;36` vs current `11;36;10`; `39328-106` archived multivitamin ingredients differ from current labeling; `42858-301` archived score 1 vs current 2. These are quarantined rather than guessed.

All **7,623** NLM-created images are present in the external mirror. 15 passed characteristic verification but are excluded because the record is not searchable (typical: current record has no imprint and no colors/shapes). 9 historical records are in the approved searchable set (11 historical record-image pairs, collapsed to 9 unique records).

### 4.2 Wikimedia Commons (`wikimedia_nlm`)

- Enumerated all **6,684** files in `Category:PD US NIH` via `generator=categorymembers` (50/page, full continuation, 134 pages), metadata fetched for every file. Subcategories `PD US NCBI`, `PD US NIH NIAID` and `SEER Self Instructional Manuals for Cancer Registrars` are not traversed recursively, but namespace-6 CirrusSearch covers all Commons files.
- Seven Pillbox-related searches were queried with retry/backoff and full pagination; totals: `insource:"pillbox.nlm.nih.gov/assets/large"` 31, `insource:"pillbox.nlm.nih.gov"` 32, `insource:"NLM Pillbox"` 29, `insource:"Drug Name:" insource:"Imprint:"` 30, `insource:"Drug Name:"` 35, `insource:"Drug Label Author"` 29, `insource:"PD US NIH"` 2.
- **32** files have explicit NLM Pillbox credit/URL (27 inside `Category:PD US NIH`). All 32 are `Public domain` / `pd`.
- Narrow title-regex candidate set: 33 category files plus search union = 38 candidates; 6 were non-drug false positives (lab notebook/genetics images).
- Only **2 of 32** legacy Pillbox image ids map to a current product NDC (`006035339`→`0603-5339`; `001850277`→`0185-0277`). Both are approved, and both also have NLM-created archive equivalents that were deduplicated in favor of the existing Wikimedia records.
- Remaining **30** have no current NDC derivable from the legacy image id; they are rejected/no association and are never matched by name, ingredient or resemblance alone.
- Commons is therefore not a route to large coverage expansion.

### 4.3 SPL / labeler-contributed images inside Pillbox archive (excluded, pending permission)

- **1,804 rows / 1,167 unique images** with `image_source=SPL`.
- 562 rows join 558 current records; if permission were obtained, 556 pairs / 552 unique records / 546 searchable records would pass the same characteristic matcher. Of those, **542 searchable records are not already covered by an NLM-created approved photo**.
- Why excluded: SPL images are contributed by labelers/manufacturers and may be copyrighted; NLM Web Policies say contributed/licensed photographs require written permission for reproduction beyond fair use. No written permission is on file. Provider/archive remains locked off server-side. Full pending list (556 image rows) is in `photo-rejections.json`.

### 4.4 DailyMed / SPLIMAGE / label media (excluded, permissions unresolved)

- Published dataset media audit: 48,103 records with DailyMed label-media metadata (33,651 unique SET IDs); 249,622 label-media references; 68,377 unique references; 181,245 duplicate references.
- A filename keyword heuristic flags 6,104 records / 24,268 references as potentially pill-like, but this is unverified and includes packaging/other label images. It is not counted as usable coverage.
- DailyMed SPL `observationMedia`/SPLIMAGE photographs are labeler-submitted; permissions/embedding rights remain unresolved. No DailyMed URLs are in CSP or allowed hosts and no DailyMed image is counted as approved.

### 4.5 RxIMAGE / C3PI (retired; bulk-only, excluded)

- RxIMAGE API ceased 2021-12-31; DailyMed removed RxIMAGE images in 2021.
- Remaining NLM data: `rximage.zip` (about 6.8 GB, >4,000 controlled reference images) and C3PI consumer-grade archive (133,000+ images, plus sampleData.zip) are bulk downloads only. No stable individual per-image external URLs suitable for direct browser loading were found; rehosting/proxying is prohibited by project requirements. Excluded.
- The C3PI data are marked for research/development and identifiers are not updated; bulk-only files cannot be used without CopHub hosting or new infrastructure.

### 4.6 Other sources reviewed

| Source | Finding | Decision |
|---|---|---|
| FDA public-domain imagery | Consumer/regulatory photos are not product-NDC-level pill photograph records; no mapped catalog found. | Excluded (no reliable NDC map). |
| DEA imagery | Seizure/counterfeit/enforcement images, not verified product-NDC pill photos. | Excluded (not product-specific). |
| NIH/NLM consumer imagery | No separate current per-image pill catalog with stable individual URLs beyond Pillbox archive/RxIMAGE bulk files. | No additional approved records. |
| University/open research datasets | Example: University of Michigan “Images of pills inside medication bottles” (13,955 images, 20 distinct NDCs, CC-BY-4.0 on Hugging Face) photographs pills inside bottles, not individual pill reference photos, and covers only 20 NDCs; other research datasets are bulk model-training sets with limited NDCs. | Reviewed; not suitable for product-level visual pill reference and/or not individually addressable; excluded. |
| Manufacturer-authorized collections | No written reuse permission on file. | Excluded until written permission is documented. |
| Commercial pill identifiers | Terms restrict scraping/reuse. | Never scraped; external fallback links only. |
| AI-generated/synthetic images | Would misrepresent physical evidence. | Prohibited. |

## 5. Image-level authorship and licensing conclusion

1. **NLM-created Pillbox images (`image_source=NLM`)** are U.S. Government works produced by NLM. NLM Web Policies (Copyright → Attribution and Rights for Government Works) state that works produced by the U.S. government are not subject to copyright protection in the United States and may be freely used or reproduced without permission in the U.S., with acknowledgment of NLM as the source. Attribution used: “NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work; PD US NIH). Source: National Library of Medicine.”
2. **SPL images (`image_source=SPL`)** are contributed by private labelers/manufacturers and may be copyrighted; NLM Web Policies require written permission for reproduction beyond fair use. **Not approved.**
3. **PKG** is the placeholder `no_product_image.jpg`; **not a pill photograph**.
4. **Mirror provenance**: every one of the 8,693 mirror JPEG filenames and byte sizes equals the official NLM ZIP entry; only the original `images/` directory is used, pinned to an immutable commit. The mirror README also labels the archive public domain/CC0, but CopHub's basis is the NLM Government-work provenance, not the mirror's own claim.
5. **Wikimedia Commons** files used through `wikimedia_nlm` have explicit `LicenseShortName=Public domain`, `License=pd`, `UsageTerms=Public domain`, `Copyrighted=False`, artist NLM, credit NLM Pillbox.
6. **Historical caveat**: Pillbox was retired January 29, 2021; its images are historical reference photographs frozen at the August 2020 archive. NLM says the archive should not be used for pill identification and is not updated. The UI labels all NLM Pillbox images as historical reference images and requires current record agreement at runtime.

## 6. Matching improvements (no name/ingredient/resemblance-only matches)

Product NDC (after documented normalization) is the anchor; no association is made from name, ingredient or visual resemblance alone. Matching rules live in `lib/pill/photo-matching.mjs` (version 2.0.0) and are tested.

- **NDC normalization**: product NDCs in 4-4 / 5-3 / 5-4 formats, package forms in 4-4-2 / 5-3-2 / 5-4-1 formats, and separator-free 8/9/10/11-digit forms. Leading zeros normalized per segment; package segment ignored for product matching; candidates generated for ambiguous 10-digit forms. Historical/legacy labeler formats join current records through the normalized product key.
- **Imprint normalization**: case, punctuation and whitespace ignored; repeated tokens collapsed; standalone `MG`/`MCG` ignored; tokens split at letter/digit boundaries; token order ignored; one single-character typo allowed only in a token of length ≥ 5 when token counts match and every other token is identical. Missing token (for example `11;36` vs `11;36;10`) is rejected.
- **Colors**: case/punctuation/order ignored; duplicates collapsed; `GRAY=GREY`; `OTHER`/`NONE` treated as unspecified rather than a conflicting color; otherwise known color sets must match exactly.
- **Shapes**: case/punctuation/order ignored; duplicates collapsed; `CAPSULE` and `OVAL`/oblong treated as equivalent; parenthetical side counts (PENTAGON/HEXAGON/OCTAGON) ignored; `SEMI-CIRCLE=SEMICIRCLE`; `OTHER`/`NONE` unspecified; otherwise exact set match.
- **Size**: absolute tolerance **±1.0 mm** (covers integer rounding; one pair differed by 1 mm and was accepted, larger differences rejected).
- **Scoring**: exact numeric match when both records publish a score; null/missing is not treated as 0.
- **Strength/active ingredients**: upper-case/hyphen/whitespace normalization; hydrate/solvate forms stripped; known synonyms (`HYDROXYUREA=HYDROXYCARBAMIDE`, `HYDROXYZINE HYDROCHLORIDE=DIHYDROCHLORIDE`, `THYROID PORCINE=SUS SCROFA THYROID`); MG/MCG/G converted to mg. Every current active ingredient must appear in the archived active list with the same normalized ingredient and strength. Extra archived segments are tolerated because some Pillbox rows include inactive ingredients in the strength column; real active mismatches reject.
- **Dosage form**: base form (TABLET/CAPSULE) must match. SPL code mapping C42998 etc. to base + release + functional modifiers; archived code may be less specific (C42998 TABLET vs current TABLET, FILM COATED accepted; C25158 CAPSULE vs CAPSULE, GELATIN COATED accepted). If both sides specify conflicting release/functional modifiers (for example archived ER vs current immediate-release, or DR vs ER), reject.
- **Manufacturer/labeler**: no longer a runtime hard equality requirement; acquisitions/renames are expected (Qualitest→Par Health USA, Eon Labs→Sandoz, West-ward→West-Ward, etc.). Labeler appears only as provenance, never as the sole association.
- **Missing optional fields**: missing field does not by itself reject a reliable NDC-anchored match. Two or more matched fields (including NDC) are required; if fewer than 2 are comparable the result is `ambiguous_requiring_review` and is not published.
- **Confidence categories**:
  - `verified_product_association` — normalized NDC exact, no conflicts, ≥2 characteristics matched, current record.
  - `verified_historical_product_association` — same criteria for a record marked historical in the published dataset.
  - `ambiguous_requiring_review` — NDC matches but fewer than 2 characteristics comparable; excluded.
  - `rejected` — NDC mismatch or any conflicting characteristic; excluded/quarantined.

Runtime re-verifies the current published record against the catalog snapshot; if the record changes or disappears, the photo is hidden/quarantined by maintenance.

## 7. Remaining candidates and specific permission requests

### Remaining candidates
- **542 searchable records** have SPL/labeler Pillbox archive images that would pass characteristic matching and are not already covered by an NLM-created approved image. They are the largest identified legitimate expansion pool, but require permission.
- DailyMed label media exists for 48,103 records (6,104 heuristic pill-like), but image-level pill-photo associations are unverified and permissions are unresolved.
- RxIMAGE/C3PI archives contain 4,000+ controlled reference images and 133,000+ consumer images; bulk-only, no individual stable external URLs and no permission/hosting solution currently.
- NLM-created Pillbox images with no current dataset record: 5,408 rows (products discontinued/not in the 48,514-record dataset) cannot be linked to a current CopHub record and are not counted.
- 39 NLM exact-NDC candidates with real characteristic conflicts remain rejected for accuracy; 30 Commons legacy photos lack current NDC derivation; 15 passed but non-searchable records are excluded.

### Specific permission requests to pursue
1. **NLM (Pillbox/DailyMed support, NLM Customer Support)** — written confirmation whether labeler-submitted `image_source=SPL` Pillbox images and DailyMed SPL media may be externally embedded/displayed by third-party applications, and whether NLM can identify which SPL images carry a public-domain/CC0 license. Without this, 542 searchable matching records (and potentially more DailyMed images) remain locked off.
2. **Top labelers with pending SPL images** — request written permission/license metadata for their submitted product images. The largest pending pools are American Health Packaging (260 image rows), Teva Pharmaceuticals USA (93), Bryant Ranch Prepack (23), Proficient Rx (21), REMEDYREPACK (20), PD-Rx Pharmaceuticals (15), Cardinal Health (13), NuCare Pharmaceuticals (13), Reliable 1 Laboratories (10), CVS Pharmacy (7). A standard written permission should cover display, external embedding/hotlinking, attribution, no modification, and takedown.
3. **NLM / NLM Data Distribution Program** — request either (a) individual stable external URLs for the 4,000+ RxIMAGE reference images (currently `rximage.zip` 6.8 GB) and C3PI consumer images, or (b) explicit permission to use a public hosting/CDN arrangement without CopHub storing files. Individual URLs would unlock substantial additional high-quality coverage.
4. **NLM Pillbox mirror maintainer (`usarid/nlm-pillbox-images`)** — already public domain/CC0 and pinned to commit `e7e723f541bb967a85e056237907ca68151d5269`; request long-term retention/tagging of that commit and notification before repository deletion. (Not a permission blocker; resilience ask.)
5. **Manufacturers generally** — seek permission for product-specific pill photographs for current products absent from the 2020 archive, especially controlled substances and high-volume prescriptions.

## 8. Operations and maintenance

- `scripts/pill/photos/discover-pillbox.mjs` — reusable deterministic pipeline: Socrata pagination, retries/backoff, cache, official ZIP central-directory range verification, GitHub mirror tree verification, matching, dedupe, source generation (`--apply`), funnel report and rejection report. Optional `--limit`, `--refresh`, `--cache-dir`, `--skip-mirror-verify`.
- `scripts/pill/photos/discover-commons.mjs` — exhaustive category/search enumeration with pagination/retries/backoff; writes `photo-commons-report.json`.
- `scripts/pill/photos/maintain.mjs` — rebuilds catalog against current dataset; verifies all 2,229 remote references incrementally (Commons metadata for 2 files + single pinned GitHub tree request for 2,227 mirror photos) at most once per 168 hours or `--force-remote`; quarantines missing/changed/duplicate/characteristic-changed entries; preserves previous verified metadata on temporary outages; writes maintenance report.
- `scripts/pill/photos/test.mjs` — regression tests for provider policy, URL allowlists, config compatibility, NDC/characteristic normalization, tolerances, confidence categories, catalog/quarantine, discovery funnel, CSP/SW/privacy/admin/SQL.
- GitHub workflow `pill-identifier-sync.yml` runs `maintain.mjs --check-remote` and dispatches beta when published catalog/search data changes. Source discovery is a controlled manual/maintenance step, not a client request.

## 9. Coverage audit (published dataset)

Source: `public/pill-identifier/photos/catalog.json` and `data/pill-identifier/photo-maintenance.json`.

| Metric | Value |
|---|---:|
| Total medication records | 48,514 |
| Searchable pill records | 48,103 |
| Records with DailyMed SET ID | 48,144 |
| Unique DailyMed SET IDs | 33,678 |
| Records with DailyMed label media metadata | 48,103 |
| DailyMed media references (total / unique / duplicate) | 249,622 / 68,377 / 181,245 |
| DailyMed pill-like filename heuristic records (unverified, excluded) | 6,104 |
| Records with approved verified photograph | **2,229** |
| Approved references / views | **2,229 / 2,233** |
| Records with multiple approved views | 4 |
| Provider references: Wikimedia / GitHub mirror | 2 / 2,227 |
| Records with verified historical product association | 9 |
| Records with unresolved DailyMed permissions | 48,103 |
| Records with unresolved SPL Pillbox images (joined) | 558 (542 not otherwise covered) |
| Records without approved photograph | 45,874 |
| Quarantined/rejected catalog associations | 0 |
| Duplicate approved photo references | 0 |
| **Usable coverage** | **4.6338%** (2,229 / 48,103) |
| Average photo transfer per request | ~157,587 bytes |
| Catalog metadata | 1,743,496 bytes minified (~121 KB gzip) |
| Photograph files stored by CopHub | 0 |
| Added recurring cost | $0 |

Honesty note: DailyMed label-media metadata and the 6,104 heuristic count are not usable photographs and are not counted in coverage. Only 2,229 records have an explicit compatible license and a verified NDC-anchored association. SPL images (including 542 matching searchable records) stay locked off until written permission exists. The 2020 archive is historical and not updated.

## 10. Verification and limitations

- Automated local tests: `node scripts/pill/photos/test.mjs` covers matching normalization/tolerances/confidence, provider/permission policy, URL allowlists, config compatibility, catalog/quarantine/outage/removal/changed-file cases, discovery funnel/rejections, CSP/service worker/privacy, admin UI and SQL gates.
- Live beta verification, build/lint/typecheck and deployment evidence are recorded below in section 11.
- Physical iPhone/Android devices, screen readers/keyboards and real owner admin login/kill-switch toggle are not available in this environment; platform tests use Chromium/WebKit emulation and mocked admin RPCs (anon denial and server SQL gates are verified live).
- The external GitHub mirror is a third-party static repository pinned by commit; although every filename/byte size is verified against the official NLM ZIP and maintenance checks availability, long-term retention is outside CopHub's control. If it disappears, maintenance quarantines missing files and the UI shows Photograph unavailable; no files are hosted by CopHub.
- Pillbox images are historical (2020). Appearance changes after 2020 are not reflected; the current record must still agree at runtime, and historical warning is shown.
- NLM-created archive images with no current NDC record (5,408 rows) cannot be associated to current records; discontinued products outside the dataset are not reachable.
- Coverage remains below the 5,000/10,000 milestones because 45,874 searchable records have no approved public-domain NLM-created image; the only large identified pool is permission-blocked SPL/DailyMed imagery.

## 11. Beta deployment, commits and tests

- **Feature commit**: `d005343d3c4aac3659147a87b8c536cd6e017aec` — `feat(pill): expand verified NLM public-domain pill photographs`, pushed to `statewide-expansion` only. Production `main` was not modified.
- **Beta deployment**: GitHub Actions `CopHub Beta (Cloudflare Pages + R2)` run `53217566337` succeeded; `Pill Identifier regression gates` run `53217566326` succeeded; `Search prefix regression` run `53217566331` succeeded.
- **Live build verified**: `https://beta.cophub.app/version.json` returned build `3296107bcc7d`, appVersion `2.4.0`, `beta: true`, builtAt `2027-01-01T23:42:42.344Z`.
- **Live catalog verified**: `https://beta.cophub.app/pill-identifier/photos/catalog.json` served 2,229 photos, 2,233 views, 4.6338% coverage, provider counts `{wikimedia_nlm: 2, github_nlm_pillbox: 2227}`, pinned mirror URLs, 1,743,496 bytes minified (~121 KB brotli/gzip).
- **Live CSP verified**: `img-src` includes `https://upload.wikimedia.org` and `https://raw.githubusercontent.com` only; no DailyMed host; no Wikimedia/GitHub in `connect-src`.
- **Live server config verified**: `pill_photo_public_config()` returns legacy `providers: {"wikimedia_nlm": true}` plus additive `providersExt: {"github_nlm_pillbox": true}`; anonymous `admin_get_pill_photo_config` call was denied with PostgreSQL `42501`.
- **Live browser verification**: Playwright Chromium/Android emulation against `https://beta.cophub.app` passed 20/20 checks, including both Wikimedia photos and a real pinned GitHub mirror photo loading natively (naturalWidth > 0), attribution/historical warning/disclaimer, no pre-click requests, no CopHub referrer/cookie on image requests, only approved image hosts, offline exact message, missing-photo unavailable state, no photos/catalog in SW `cophub-beta-v23` caches, no photo URLs in local/session storage, admin coverage stats 2,229 / 4.6338%, both approved provider toggles enabled, DailyMed toggle disabled, 2,229 photo references rendered, and mocked admin kill-switch save sending both provider flags.
- **Local automated gates passed**: `node scripts/pill/photos/test.mjs` 70/70; `node scripts/pill/test.mjs` 55/55; `node scripts/pill/benchmark.mjs` 1,200-record benchmark; `npx tsc --noEmit`; `npm run build`; security audit; Lookup redesign 36/36; Smart tests/eval/prefix regression; news fixtures; infra 49/49; legal 18/18; sync verify.
- **Follow-up commit**: this documentation section was updated in a documentation-only commit after the live verification above; code/data artifacts are unchanged from `d005343`.
- **Limitations**: physical iPhone/Android devices, screen readers/keyboards and real-owner authenticated admin write/kill-switch toggle were not available; those remain required manual QA. The GitHub mirror is third-party and static; long-term retention is outside CopHub control (pinned commit plus maintenance quarantine mitigation). SPL/DailyMed permissions remain unresolved and locked off.
