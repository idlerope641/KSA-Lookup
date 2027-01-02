# Federal / NLM / FDA Pill Photograph Provenance Audit

Date: 2027-01-02
Evidence: `data/pill-identifier/photo-federal-provenance-audit.json`, `data/pill-identifier/photo-pillbox-spl-duplicates-report.json`, `data/pill-identifier/photo-federal-perceptual-audit.json`, `data/pill-identifier/photo-appearance-coverage.json`, `data/pill-identifier/photo-le-coverage-report.json`

## Outcome

Recalculated pre-audit baseline: 48,103 searchable records; **2,134** unique approved photographs; 4,101 repackaged associations; **6,235** records with photographs; **12.9618%** coverage; 41,868 uncovered; zero stored photograph files; $0 recurring cost.

Audit result: **+9 unique approved photographs**, **+17 verified exact-duplicate SPL associations**, **+26 newly covered medication records**, **2,143 unique photographs**, **4,118 shared verified associations**, **6,261 records with photographs**, **13.0158% coverage**, **41,842 remaining uncovered records**, **0 controlled-substance coverage gain**, **0 stored photo files**, **$0 added recurring cost**.

The new approvals come from a provenance bridge that previous filename-only audits did not use: **143 Pillbox archive SHA-256 duplicate groups pair an `image_source=NLM` file with a labeler SPL-submission file byte-for-byte identical in the same official NLM 2020 archive.** Only exact archive SHA-256 + byte-size duplicates were eligible; perceptual similarity was never used for approval. Of 143 groups, 13 groups contained 26 uncovered, strictly matching current searchable records after rejecting one canonical characteristic conflict (olanzapine NDC 68084-525). Nine groups had no canonical approved NLM photo and yielded 9 new direct photographs; four groups reused 4 existing NLM photographs for 4 associations; the remaining 13 associations joined the 9 new direct photos. Every one of the 24 candidate archive files was fetched transiently from the existing approved mirror and SHA-256 verified against the official archive manifest (0 mismatches).

## 1. Federal program findings

| Document | Key findings |
|---|---|
| **76 FR 29773–29775 (May 23, 2011), FR Doc. 2011-12629** | NLM, working with FDA, established a standardized pill photography laboratory at an **FDA facility in Rockville, Maryland**, DEA-registered, visible-spectrum only, no chemical/physical assays, samples destroyed. NLM imaged roughly 1,000 demonstration medications and supplied image files at no cost to manufacturers/repackagers who submitted product samples, for **voluntary inclusion in SPL submissions as SPLIMAGE**. The production Pillbox would contain only manufacturer-verified images; the demonstration/beta was for agency research/development. |
| **FR Doc. 2014-22308 (Sept. 19, 2014), C3PI call** | NLM reported **more than 2,000 validated images** and **more than 2,000 SPLIMAGE files** made available via the NLM `SPLimage.nlm.nih.gov` portal. NLM helped FDA develop the 2012 SPLIMAGE specification. C3PI was led by NLM's LHNCBC; participants submitted products to NLM. This notice superseded the 2011 instructions. |
| **NLM Web Policies** | U.S. Government works are not subject to U.S. copyright, but NLM sites include contributed/licensed photographs that may be copyrighted; use beyond fair use requires written permission and NLM cannot guarantee status for an item. |
| **NLM Terms and Conditions** | Data use requires NLM acknowledgement ("Courtesy of the U.S. National Library of Medicine"), no implication of endorsement, and NLM disclaims legal advice/responsibility for copyrighted material. |
| **FDA Website Policies** | Unless otherwise noted, FDA website contents are not copyrighted and are public domain; credit appreciated. This does not override third-party/contributed DailyMed SPLIMAGE ownership or provide a reuse license for labeler-submitted images. |
| **C3PI Data Discovery (rec `5jdf-gdqh`)** | Project sunset 2018. Description states: **"Images and metadata are for research and development purposes only."** |
| **17 U.S.C. §105** | Copyright protection is not available for U.S. Government works, but the Government may hold copyrights transferred by assignment or bequest. Contractor-created works may retain copyright absent assignment. |

**Who created the photographs:** Pillbox rows with `image_source=NLM` are NLM-created government photographs. SPL rows are labeler/manufacturer-submitted images. Public documentation does not identify individual photographers or state whether any were federal employees vs contractors, and no contractor copyright assignment register was located. Existing policy treats `image_source=NLM` photographs as NLM-created U.S. Government works; this audit extends that same evidence only to files whose bytes are exactly identical to those NLM-created files. The NLM clarification inquiry already sent by the owner was not duplicated.

**Government vs manufacturer distinction:** Pillbox archived Socrata data (`crzr-uvwg`, 9,779 `has_image=True` rows) preserves `image_source`: **NLM 7,713 rows / 7,623 unique images**, **SPL 1,804 rows / 1,167 unique images**, **PKG 262 rows / 1 placeholder image**, **VA 0 rows**. SPL rows are not categorically government works, but 143 cross-source SHA-256 groups prove that manufacturers/labelers submitted byte-identical copies of NLM-created images in SPL submissions. Other SPL/DailyMed images remain unresolved and excluded.

## 2. Archives inspected and provenance index

| Archive / source | Acquisition / inspection | Counts and disposition |
|---|---|---|
| **NLM Pillbox archived Socrata** (`datadiscovery.nlm.nih.gov/resource/crzr-uvwg`) | All 9,779 `has_image=True` rows cached outside repo | NLM 7,713 / SPL 1,804 / PKG 262 rows; provides NDC, `splimage`, SET ID, author, source, effective time |
| **NLM Pillbox final archive ZIP** (`pillbox_production_images_full_202008.zip`, 1,086,480,436 bytes) | Full central directory/hash manifest verified; raw mirror re-verification for all 24 new candidate files | 8,693 JPEGs; 251 SHA-256 duplicate groups / 320 redundant files → 8,373 distinct binary contents; hash manifest SHA-256/CRC32/Git blob SHA-1 verified |
| **Existing approved mirror** (`usarid/nlm-pillbox-images @ e7e723f...`) | Existing provider; 24 files fetched transiently in memory | All SHA-256 + byte-size matches; no files stored |
| **DailyMed media API / SPL** | Prior audit fetched 3,790 filename-candidate SET IDs (3,737 OK); this audit fetched current media for 22 candidate sets and hashed 120 media files transiently | Dataset has 48,103 records with label-media metadata, 249,622 references, 68,377 unique filenames, 33,651 SET IDs; 13 current media files matched the candidate NLM archive SHA-256; DailyMed provider remains locked |
| **C3PI / RxIMAGE archive** (`rximage.zip`, 7,344,200,543 bytes; `sampleData.zip`, 517,235,426 bytes) | Central-directory inspection via HTTP range; full archives not downloaded (research-only terms, huge) | 48,328 ZIP entries, 48,312 JPGs: 8,784 originals + 39,528 resized gallery copies (1024/800/600/300/120 px); 8,784 unique original basenames; 871 basename overlaps / 769 CRC32 overlaps with Pillbox; **research-only, excluded** |
| **SPLimage.nlm.nih.gov portal** | Retired; old DailyMed image names return empty/non-image responses | Historical NLM-created SPLIMAGE copies surviving in final Pillbox archive are recovered; no standalone portal index located |
| **VA pill photography** | Archived Pillbox FAQ mentions NLM/VA programs; archive `image_source` has 0 VA rows | No separate public VA pill image collection located |
| **FDA website imagery** | Policy reviewed | General FDA images are not product-level pill records; DailyMed labeler SPLIMAGE rights unresolved |

## 3. Fingerprint matching and DailyMed results

Methods implemented/used: exact SHA-256 archive manifest matching, byte-size matching, CRC32/Git blob SHA-1 verification, raw mirror byte SHA-256 verification, current DailyMed media SHA-256 hashing, metadata/filename correlation, and average/difference/DCT perceptual hashes for investigation candidates only.

- **Exact archive SHA-256 duplicates:** 251 total duplicate groups in NLM archive: 143 NLM+SPL cross-source groups, 79 NLM-only duplicate groups, 29 SPL-only groups. The 79 NLM-only groups yielded 0 additional uncovered records. The 143 cross-source groups contained 250 SPL rows; 71 join current records strictly (70 searchable); 26 uncovered searchable records across 13 SHA groups were approved after canonical checks; one previously counted target (olanzapine 68084-525) was rejected/quarantined because its current record imprint `R;2;5;0163` conflicts with the canonical NLM photograph record imprint `0163`. Seven other cross-source candidate rows failed strict characteristics. Total duplicate-discovery failures: 8.
- **Current DailyMed media hash check:** for the 22 sets and 26 candidate records, 92 unique set-media references were listed and 120 media files fetched transiently; **13 records** had current DailyMed media byte-identical to the same NLM archive image (13 exact matches). Current DailyMed official URLs are recorded in the report as provenance evidence, but DailyMed provider remains locked pending permission; the already-approved external mirror is used.
- **Perceptual candidates only:** perceptual hashing flagged **2** non-exact lookalikes (lisinopril 10 mg vs 20 mg cross-strength DailyMed photos); both were rejected and never eligible for approval. Perceptual similarity never approves a photo.
- **Historical SPLIMAGE recovery:** exact NLM-created SPL copies lost from some current DailyMed media lists remain recoverable through the final Pillbox archive mirror; provenance is stored explicitly (NLM original file, SPL submitted file, SHA-256, SET ID/version/effective date). Current DailyMed exact-host copies are noted where they still exist.

## 4. Newly approved photographs and associations

Nine new direct photographs were added under the existing `github_nlm_pillbox` provider with explicit `provenance` metadata (origin `nlm_pillbox_exact_sha256_duplicate_in_spl`, SHA-256, NLM-created file, SPL-submitted file, archive manifest, raw mirror verification). Seventeen current records were added as exact-duplicate SPL associations referencing four existing and nine new canonical NLM photographs. All use strict NDC + imprint/active ingredients/strength/dosage form/release/color/shape/size/scoring verification through existing matching code.

Newly covered records (26; all non-controlled prescription products): clonidine 0.2 mg (60687-124); posaconazole 100 mg (60687-523); amoxicillin chewable 250 mg (66267-871, 66267-022, 50090-0455, 55289-182, 43063-341); venlafaxine ER 75 mg (42708-054, 0093-7385); venlafaxine ER 150 mg (63187-420, 0093-7386); baclofen 10 mg (63187-147, 0172-4096, 55289-757); baclofen 20 mg (0172-4097, 63187-274); sertraline 100 mg (60687-253); sertraline 25 mg (60687-231); fluoxetine 10 mg (71335-1048, 50111-647, 68071-4606); azithromycin 250 mg (50111-787, 70518-0784, 76420-006); lisinopril 10 mg (60687-325); lisinopril 20 mg (60687-333). Olanzapine 68084-525 remains uncovered/quarantined.

## 5. Measured coverage report

| Metric | Baseline | Final |
|---|---:|---:|
| Searchable medication records | 48,103 | 48,103 |
| Unique approved photographs | 2,134 | **2,143 (+9)** |
| Verified repackaged associations | 4,101 | 4,101 |
| Exact NLM duplicate SPL associations | 0 | **17** |
| Total shared associations | 4,101 | **4,118** |
| Medication records with approved photograph | 6,235 | **6,261 (+26)** |
| Medication record coverage | 12.9618% | **13.0158% (+0.0540 pp)** |
| Unique physical appearances covered | 1,976 / 18,385 (10.75%) | **1,986 / 18,385 (10.80%)** |
| Uncovered appearances / records | 16,409 / 40,098 | **16,399 / 40,041** |
| Remaining uncovered medication records | 41,868 | **41,842** |
| Photo files stored / added recurring cost | 0 / $0 | **0 / $0** |

Controlled-substance coverage is unchanged: Federal CII 84 (5.43%), CIII 63 (15.48%), CIV 172 (10.90%), CV 6 (0.83%); Kansas-controlled any schedule 334 (7.34%), Kansas CII 84 (5.43%), CIII 63 (15.59%), CIV 172 (10.92%), CV 15 (1.46%). Noncontrolled prescription coverage improved 5,764 → **5,790** (16.88% → 16.95%); OTC unchanged 146 (1.65%). Medication families (oxycodone, hydrocodone, etc.) and case 851 are unchanged; case 851 metronidazole NDC 72578-008 remains unapproved with DailyMed licensing restriction and no NLM archive copy. No 7,500 / 10,000 / 15,000 / 20,000 milestone was reached; standards were not lowered.

## 6. Copyright / reuse classification and unresolved cases

- Verified U.S. Government public domain: existing `image_source=NLM` Pillbox photographs and the 26 new records anchored to exact byte/SHA-256 copies of NLM-created files.
- Explicit commercially reusable license: Colombian Zenodo CC BY 4.0 dataset (still 0 photos approved for identity/imprint reasons; see `PHOTO-COLOMBIA.md`).
- Unresolved authorship/contractor: general Pillbox/C3PI federal contractor question; C3PI/RxIMAGE research-only terms; NLM clarification already pending.
- Manufacturer/SPL unresolved rights: all non-exact SPL rows and DailyMed labeler photos remain excluded; DailyMed provider locked.
- Prohibited/research-only: C3PI/RxIMAGE, commercial identifier sites/collections, scratch research archives outside repo.

## 7. Integration, administrator reporting and privacy

- New association type `pillbox_exact_sha256_identical_spl_submission` validated at runtime against source photo provenance SHA-256, NLM file, SPL file and strict physical match; hardcoded SHA-256/byte-size evidence from official archive hash manifest; tampered hash/file/missing provenance fails closed.
- Viewer displays explicit government provenance note for direct exact copies and exact-duplicate SPL associations; existing repackaged SPL/21 CFR 207.53 note, historical warning, disclaimer and privacy note preserved.
- Admin Pill Photographs section now reports exact duplicate SPL associations and total shared associations; status filter `exact_archive_duplicate` plus searchable provenance fields (SHA-256, NLM file, SPL file, SET ID, labeler); global/provider/individual kill switches and server-side is_admin controls unchanged. Catalog reports 0 quarantined associations.
- No new hosts, no photo files in repo/deployment/service worker/offline cache, no preloading/proxy; existing external mirror provider used; service worker cache bumped to v27. Research archives remain in temporary directories only.

## 8. Tests and deployment

- Added/updated automated tests in `scripts/pill/photos/test.mjs` for exact duplicate discovery counts, provenance fields, SHA-256 manifest consistency, runtime verification, tamper fail-closed, DailyMed exact-hash evidence, perceptual-only rejection, admin provenance search/filter and viewer provenance notes; photo tests **108/108** passed. Baseline catalog tests updated to new accurate counts.
- Local gates: `tsc --noEmit`, production static build, security audit, Pill **55/55**, Pill benchmark, Lookup **36/36**, Citation workflow **28/28**, Desktop static **42/42**, Desktop browser Chromium+WebKit **103/103**, mobile citation browser Chromium+WebKit **72/72** (including v27 service-worker update), Smart test/eval, news, infra **49/49**, legal **18/18** and sync verify all passed. Browser results are emulation, not physical-device testing.
- **Beta deployment verified (2027-01-02):** commit `01c5a7324c6a325b8f3f25ff95167b089be5591c`; CopHub Beta workflow `53290151477` succeeded (build + all gates + Cloudflare Pages deploy + live verification). Live `https://beta.cophub.app/version.json` returned build `440051baffeb` (`appVersion 2.4.0`, `beta: true`, built `2027-01-02T11:23:50.324Z`); live `sw.js` contains `v27`; live catalog has 2,143 photographs, 4,118 associations (4,101 repackaged + 17 exact NLM duplicate SPL), 6,261 covered records, 13.0158% coverage, 9 direct exact-duplicate photos and 17 exact-duplicate associations; a live sample photo (`pillbox_exact_spl_0093_7385`) returned HTTP 200 from the existing mirror with SHA-256 matching its provenance. Production `main` remains `72ebf51dafbdfc6e847c0addad9e885c9c12d50d` (unchanged).
