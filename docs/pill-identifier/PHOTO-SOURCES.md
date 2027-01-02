# Online-only Pill Photographs — expansion, provenance, repackaging, licensing and coverage

Date: 2027-01-02
Status: **Implemented as a reversible, online-only, metadata-only feature in CopHub beta. Photograph files are never stored, proxied, rehosted or included in offline databases. Only photographs with an explicit compatible license and a strictly verified medication association are publicly available. DailyMed/SPL labeler photographs remain excluded pending written permission/provenance confirmation.**

## 1. Executive summary

| Metric | Prior strict audit | After this expansion |
|---|---:|---:|
| Searchable medication records | 48,103 | 48,103 |
| Unique approved actual photographs | 2,130 | **2,134** |
| Medication records with an approved photograph | 2,130 | **6,235** |
| Approved photograph associations / references | 2,130 | **6,235** |
| Verified repackaged/shared associations | 0 | **4,101** |
| Approved views (unique photographs) | 2,134 | **2,138** |
| Usable coverage of searchable records | 4.4280% | **12.9618%** |
| Records without an approved photograph | 45,973 | **41,868** |
| Approved providers | 2 | **2** (`wikimedia_nlm`, `github_nlm_pillbox`) |
| Photograph files stored by CopHub | 0 | **0** |
| Added recurring infrastructure cost | $0 | **$0** |

The 10,000-record target was **not reached**. The largest remaining blockers are image-level licensing for DailyMed/SPL labeler photographs (48,103 records with media metadata, 249,622 references/68,377 unique references), research-only terms for RxIMAGE/C3PI, commercial licensing for Medi-Span/FDB, and unverified US product equivalence/photo-rights scope for Taiwanese records. All independently verifiable public-domain NLM source-photo reuse was implemented; no association was fabricated or approved from name/appearance alone.

## 2. Existing baseline preserved

- Published dataset: **48,514** records / **48,103** searchable; **18,606** unique physical appearances.
- Strict matching from the prior audit remains: exact normalized imprint agreement only (case/punctuation/whitespace and front/reverse ordering), no typo/edit-distance/lookalike tolerance (`O/0`, `I/1`, `B/8`, `S/5` remain distinct), no duplicate-token collapsing or MG/MCG stripping; **±0.5 mm** size tolerance; NLM image-specific correction fields preferred; conflicting strength/ingredients/color/shape/scoring/dosage-form rejects with no fuzzy approval.
- Official NLM Pillbox archive integrity verification remains: hash manifest `data/pill-identifier/pillbox-archive-hashes.json` for all **8,693** JPEGs (size, CRC32, SHA-256, Git blob SHA-1); GitHub tree verifies 100% (0 CRC/SHA-1/missing mismatches); maintenance verifies remote tree and a rotating raw SHA-256 sample. Approved NLM-created archive photographs are `image_source=NLM` U.S. Government works (Public domain); SPL/labeler media permissions remain unresolved.

## 3. Repackaged / relabeled product photograph reuse (highest-yield expansion)

### 3.1 Legal/regulatory basis and evidence

FDA 21 CFR 207.53 requires repackagers/relabelers to identify source product NDC relationships: https://www.ecfr.gov/current/title-21/chapter-I/subchapter-C/part-207/subpart-D/section-207.53

Official DailyMed SPL XML documents the source product NDC in `manufacturedProduct/asEquivalentEntity/definingMaterialKind/code` (NDC code system `2.16.840.1.113883.6.69`), with labeler facility performance activities (`C73606` repack / `C73607` relabel) where present. Discovery fetches SPL XML via the official DailyMed API (`https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml`) with cached non-image relationship evidence, bounded concurrency, retries/backoff and resumable cache (`data/pill-identifier/photo-repackaging-evidence.json`).

**Approval rule:** target record must be strictly physically/ingredient/dosage-form matching to the canonical source photograph; target SPL must explicitly document the photographed source product NDC as an equivalent source NDC (direct or a verified multi-level chain); target must not already have a direct photograph; no duplicate target association. The approval reuses the exact canonical NLM public-domain photograph/URL/attribution with no new photograph file and no rehosting. This is not appearance-only matching.

### 3.2 Discovery funnel

Latest strict physical comparison: **45,973** uncovered searchable records; **5,965** physically matching candidates (1,375 distinct source photographs; 5,101 unique candidate DailyMed SET IDs; 906 candidates had multiple physical source photos).

| Stage | Count |
|---|---:|
| Physical candidates | 5,965 |
| Unique candidate DailyMed SET IDs | 5,101 |
| SPL XML sets successfully parsed | 5,061 |
| SPL fetch error sets (quarantined, retryable) | 40 / 41 candidate entries |
| Candidates with documented source NDC relationship | 4,864 |
| Approved direct equivalence associations | **3,932** |
| Approved multi-level equivalence associations | **169** |
| **Total approved repackaged associations** | **4,101** |
| Unique target records approved | **4,101** |
| Distinct source photographs reused | **1,081** |
| Rejected: no documented source NDC | 1,060 |
| Rejected: documented source does not include photographed source NDC | 763 |
| Quarantined: SPL fetch errors | 41 |
| Records covered after repackaging (direct + shared) | **6,231** (before archive-source expansion) |
| Photograph files stored / added cost | **0 / $0** |

Major repackager labelers with approved associations include Bryant Ranch Prepack, A-S Medication Solutions, Proficient Rx, RemedyRepack, PD-Rx, NuCare, Aphena, American Health Packaging, Northwind, Cardinal Health, Major Pharmaceuticals, AvPAK, Golden State Medical Supply, Coupler, Preferred Pharmaceuticals and others. Detailed per-candidate rejections/quarantines are in `data/pill-identifier/photo-repackaging-report.json` and `data/pill-identifier/photo-repackaged-associations.json`.

### 3.3 Unified registry and shared-photo references

The published catalog keeps schema 1 compatibility for production clients while adding an optional `associations` array (beta clients validate it and fail closed on malformed entries):
- `photos` remains unique canonical photographs (2,134 entries) with provider, views, source attribution, expected physical snapshot, archive date, verification date and continuity status.
- `associations` contains the 4,101 verified repackaged/relabeled product references: `id`, `photoId`, target `productNdc`, `sourceProductNdc`, labeler/name, continuity status, federal/Kansas schedule, compact SPL relationship evidence (type, source NDC list, SPL SET ID/version/effective date, multi-level chain when applicable, repack activities), matched field names and verification date. Legal-basis/source strings are stored once at catalog top level to avoid 4,101 repetitions.
- Runtime re-verifies target NDC, source NDC, strict physical/ingredient/dosage-form agreement against the canonical source photograph, relationship chain/SPL evidence, provider allowlist, global/provider/association/source-photo kill switches and per-photo disabling. The viewer displays source-product NDC, SPL evidence and preserved original source attribution.

## 4. Additional verified NLM archive source-NDC associations

The 5,408 NLM rows without a direct current NDC join were audited using the cached SPL source-NDC graph and strict physical matching:
- 5,408 unmatched rows / 5,316 unique archived product NDCs; **1,411** rows produce **5,609** strict physical old-NDC→current-target pairs covering **4,074** current records.
- Only **4** current targets had a documented SPL source-NDC relationship to the archived old NDC and strict physical match; all 4 were previously uncovered:
  - `50090-6769` ← archived `16714-439` (Nitrofurantoin)
  - `71335-0682` ← archived `0591-5694` (Minocycline)
  - `71610-702` ← archived `42291-698` (Quetiapine)
  - `43353-083` ← archived `59762-1061` (Diphenoxylate/Atropine)
- These four use the official public-domain NLM archive photographs (no new files), preserve `sourceProductNdc`, archived labeler/NDC and SPL evidence; they bring unique approved actual photographs to **2,134**, associations to **6,235** and coverage to **12.9618%**.
- Remaining unmatched archived photos are quarantined/not approved because current SPL source NDC direction usually points from current manufacturer labels to historical repackager NDCs or lacks a documented equivalent relationship; archived historical DailyMed labels are not exposed for all old SET IDs. Evidence: `data/pill-identifier/photo-archive-gap-report.json` and `data/pill-identifier/photo-archive-source.json`.

## 5. Comprehensive DailyMed media audit (implemented discovery, licensing blocked)

Script `scripts/pill/photos/audit-dailymed.mjs` audits all label-media metadata attached to the published searchable dataset and fetches official SPL XML `observationMedia` descriptions (not filenames alone) for candidate sets, caching only extracted non-image metadata. Results are in `data/pill-identifier/photo-dailymed-audit.json`:
- 48,103 searchable records audited; 48,103 with label-media metadata; **249,622** total references; **68,377** unique media filenames; **127,299** unique SET/media references; **33,651** unique DailyMed SET IDs.
- 3,790 candidate SET IDs fetched/processed with SPL observationMedia descriptions (3,737 parsed OK, 29 not found, 24 error/cache states). Classification by unique record-ref: pill photograph candidates **387 refs / 129 records**; chemical structure 10,469; package/label/container 78,476; logo/promo 132; chart/instruction 6,773; unknown requiring visual review 153,385 (by record: 40,602 unknown, 129 candidate). Of 129 candidate records, **62 are on multi-product/multi-strength labels** and are flagged separately; no photograph on a multi-strength label is assumed to represent every strength. Evidence classification source: 36,390 description-based, 10,469 description-or-filename, 66,386 filename fallback, 136,377 no-description/no-match.
- **Approved DailyMed associations: 0.** DailyMed media API and SPL XML expose no per-image author, NLM-created flag or reuse license. Federal Register 2014-22308 confirms NLM/C3PI produced >2,000 SPLIMAGE files for an NLM portal, but DailyMed does not identify which submitted images came from that program; NLM Web Policies distinguish public-domain government works from private contributed/licensed photographs requiring written permission. All DailyMed candidates remain quarantined pending written clarification; no DailyMed image is in CSP/allowed hosts/catalog.
- Draft request prepared and **not sent**: `docs/pill-identifier/SPLIMAGE-DAILYMED-PERMISSION-REQUEST-DRAFT.md` (contacts identified from official SPL Image Guidelines: `splimage@nlm.nih.gov`, `spl@fda.hhs.gov`; verify before use).

## 5a. Appearance-level coverage and missing-photograph queue (2027-01-02 gap investigation)

- Coverage is measured by unique physical pill appearance (`appearanceSignature`: imprint, colors, shapes, size, scoring, dosage form): **1,986 / 18,385 appearances = 10.80%** (records: 6,261 / 48,103 = 13.0158%) after the federal exact-duplicate provenance recovery below. Evidence: `data/pill-identifier/photo-appearance-coverage.json`, `docs/pill-identifier/PHOTO-APPEARANCE-COVERAGE.md`.
- The specific **imprint 851 / White / Oval / 17 mm / Metronidazole 500 mg / NDC 72578-008** gap is diagnosed in `docs/pill-identifier/PHOTO-GAP-851.md`: DailyMed set `0f108035-d2ab-49c1-9f8d-daae11f0efe0` has 3 media images, but DailyMed provider reuse/embedding permission and per-image provenance are unresolved (`licensing_restriction`); NDC `68382-851` is absent from the published dataset and SPL has no equivalent-entity source NDC to it; no NLM archive row exists. The restricted commercial reference photograph was not copied.
- Uncovered reasons across records: 39,763 `licensing_restriction`; 2,105 `failed_association` (60 appearances with both). A searchable admin queue (`public/pill-identifier/photos/missing-queue.json`, 16,399 appearance entries, 1,128 high-priority) prioritizes controlled substances, media-bearing gaps, failed associations and administrator reports. `discover-repackaged.mjs` consumes queue/report priorities.
- Administrator-only missing/broken/restricted photograph reporting is implemented in the Pill Photographs admin section with additive migration `202701020017_pill_photo_missing_reports.sql` (`admin_report_pill_photo_gap`, `admin_list_pill_photo_gaps`, `admin_update_pill_photo_gap`; `is_admin()` gated, direct table access revoked, audit logged, status workflow + search + priority export). Distinguishes missing photograph, broken link, disabled provider, licensing restriction and failed association.

## 6. Taiwan FDA and other sources reviewed

- **Taiwan FDA**: `scripts/pill/photos/audit-taiwan.mjs` and `data/pill-identifier/photo-taiwan-audit.json`. The official host `data.fda.gov.tw` did not complete TLS negotiation from the audit environment; analyzed the GitHub mirror of official opendata 42 (4,032-record subset; mirror metadata reports 6,439 source rows/5,852 with images) plus TFDA medication metadata (4,032 analyzed / 3,997 joined). Expanded Chinese shape/color/score translation maps conservatively quarantine unknown values (形狀/顏色/刻痕). Results: 18,449 imprint-matched pairs across 5,579 unique US records; 589 ingredient-matched pairs; 482 strict physical pairs; 170 physical+ingredient pairs; **163 US candidate records** (**136 uncovered**). **Approved: 0.** All 170 candidate pairs are quarantined because neither documented US product equivalence/manufacturer-facility identity nor license scope for manufacturer-supplied photos was established. Taiwan Open Government Data License v1.0 (CC-BY 4.0 compatible) is published for dataset 9120 (license id 1), but the GitHub mirror's LICENSE explicitly excludes `data/` and directs users to TFDA dataset terms; manufacturer photo rights remain unverified.
- **RxIMAGE / C3PI**: official dataset remains research/development-only, retired 2021, bulk `rximage.zip` 6.8 GB / 133k training images; no reuse permission for production display; per requirement not used beyond terms. No approved associations.
- **South Korea MFDS**: API requires service-key registration and does not establish US product equivalence or manufacturer photo reuse; excluded, 0 approved.
- **Wikimedia Commons**: existing 2 approved NLM PD-US-NIH files remain; no additional current-NDC mapping found in the prior exhaustive enumeration.
- **FDA/DEA public consumer/seizure imagery**: not product-NDC specific; excluded from pharmaceutical photographs. A separate DEA Counterfeit Pill Awareness educational feature may use only authorized official pages and must remain separate from pharmaceutical product photos; no counterfeit images were added to the medication catalog.
- **Medi-Span / FDB**: public product pages confirm commercial collections (Medi-Span advertises >20,800 unique images / >56,600 NDCs) with no advertised free public-safety/law-enforcement donation program; no purchase, subscription or scraping. Draft inquiry (not sent): `docs/pill-identifier/MEDISPAN-FDB-INQUIRY-DRAFT.md`.
- **Manufacturer direct / commercial identifier sites**: require written permission or restrict reuse; unchanged excluded status.

- **Generic Colombian Pharmaceutical Pills (Zenodo 18176706)**: `scripts/pill/photos/audit-colombia.mjs`, `scripts/pill/photos/analyze-colombia.py`, `data/pill-identifier/photo-colombia-audit.json`, `docs/pill-identifier/PHOTO-COLOMBIA.md`. Full 247,004,297-byte ZIP downloaded with matching MD5; CC BY 4.0 license verified (commercial reuse allowed with attribution). Archive contains 10,261 images + `CITE.pdf` across only **5** generic products (acetaminophen, collagen supplement, B-complex supplement, esomeprazole, flunarizine), with 21 corrupt files, 4,977 background-removed duplicates, 263 multi-pill frames and near-duplicate video redundancy. Exact imprint, strength, manufacturer/facility, INVIMA registration link and documented US equivalence are absent. 2,844 US records screened at ingredient/name level; 23 coarse appearance candidates (2 acetaminophen, 9 esomeprazole, 12 B-complex multivitamin-with-fluoride mismatches); **0 verified matches, 0 approved, 0 added coverage, 0 controlled-substance gain**. Provider `zenodo_colombia_generic_pills` added as **Excluded** with verified CC BY 4.0 attribution and modification disclosure; no individual remote image URLs exist (single ZIP, empty IIIF), no hosting selected, no photographs stored, recurring cost **$0**. Existing 6,235 references / 12.9618% coverage unchanged.

## 7. Law-enforcement coverage update

Generated by `scripts/pill/photos/report-le-coverage.mjs` to `data/pill-identifier/photo-le-coverage-report.json` and `docs/pill-identifier/PHOTO-COVERAGE-LE.md`:
- Scope: 48,514 total / 48,103 searchable; 47,278 searchable oral tablets/capsules (coverage **13.24%** = 6,261/47,278); 825 lozenges separated as outside tablet/capsule scope; fentanyl explicitly absent from this oral-solid dataset (0 records), not counted as missing tablet coverage.
- Controlled-substance coverage (searchable oral tablets/capsules; categories overlap and are not additive): federal CII 84/1,548 (5.43%); CIII 63/407 (15.48%); CIV 172/1,578 (10.90%); CV 6/725 (0.83%); Kansas-controlled any schedule 334/4,551 (7.34%) (Kansas CII 84, CIII 63, CIV 172, CV 15); noncontrolled prescription 5,790/34,154 (16.95%); OTC 146/8,868 (1.65%).
- Per-medication tables include totals/current/historical, approved photos, coverage %, shared verified photo associations, strengths available vs covered, labeler coverage, dosage forms, unique imprints vs covered, federal/Kansas schedules, photo source, archive/source date, verification date and historical age note.

## 8. Administrator controls, pipeline and privacy

- Admin `app/admin-panel.tsx` + `lib/pill/photo-admin.mjs`: flattened unified registry of direct photos (2,134) and shared associations (4,101); search by name/NDC/source NDC/imprint/labeler/provider/schedule/SPL evidence; provider/schedule/verification-status filters (current, historical, labeler changed, repackaged/shared, direct); 50-row pagination; licensing status, matching fields/evidence, source product NDC, shared flag; read-only quarantined/rejected candidate review with search/pagination (from `public/pill-identifier/photos/quarantine.json`); per-reference disable and “Report broken / disable” action prefills audit reason. Existing global kill switch, provider toggles, disabled-ID persistence, server-side `is_admin` authorization, audit logging and fail-closed behavior are preserved.
- Scripts added/extended: `discover-pillbox-spl-duplicates.mjs`, `report-federal-provenance.mjs`, `discover-repackaged.mjs` (resumable SPL evidence cache, strict approval), `discover-archive-source.mjs`, `audit-dailymed.mjs` (resumable metadata audit), `audit-taiwan.mjs`, `maintain.mjs` (rebuilds catalog with shared associations and archive source entries, verifies remote hashes incrementally, writes quarantine metadata), `report-le-coverage.mjs`, `discover-pillbox.mjs`, `test.mjs`.
- Privacy/security unchanged: no photo files stored/proxied/cached/offline; explicit click-only loading; no preloading; no AI/analytics/officer-data/camera/mic/location; strict CSP `img-src` only `'self'`, data, blob, `https://upload.wikimedia.org`, `https://raw.githubusercontent.com`; no image host in `connect-src`; service worker `cophub-${env}-v27` excludes `/pill-identifier/`.
- Metadata size: catalog **4,613,456 bytes minified** (~347,520 bytes gzip / ~225,875 bytes brotli) for 2,134 canonical photos + 4,101 shared associations (deduplicated photograph metadata; top-level evidence constants), zero photo files in `public/`. Added recurring cost $0.

## 9. Tests and deployment

- Local automated gates: photo tests **86/86** (see run output; includes strict matching, repackaging direct/multi-level, archive source, DailyMed/Taiwan audits, unified registry, admin filters/quarantine/broken action, catalog/quarantine/outage, hashes, CSP/SW/privacy/SQL); Pill tests **55/55**; citation workflow **28/28**; Lookup redesign **36/36**; Playwright citation browser/WebKit/Chromium emulation; tsc; build; security audit; legal; infra; news; Smart; sync verify; benchmark.
- **Beta deployment**: pending final push/verification record appended after deployment. Production `main` must remain `72ebf51dafbdfc6e847c0addad9e885c9c12d50d`.
- Limitations: physical devices not tested (Chromium/WebKit emulation only); real owner-authenticated admin write/kill-switch toggle not verified live due unavailable owner credentials (mocked admin RPC and server denial gates verified); DailyMed/SPL permissions and NLM contractor/SPLIMAGE provenance clarification remain unsent drafts; GitHub mirror third-party retention risk mitigated by pinned commit, full manifest verification and fail-closed quarantine.

## 10. Federal / NLM / FDA provenance audit (2027-01-02)

- Full report: `docs/pill-identifier/PHOTO-FEDERAL-PROVENANCE.md`; evidence `data/pill-identifier/photo-federal-provenance-audit.json`, `data/pill-identifier/photo-pillbox-spl-duplicates-report.json`, `data/pill-identifier/photo-federal-perceptual-audit.json`.
- NLM Pillbox archive: 9,779 image rows (NLM 7,713 / SPL 1,804 / PKG 262), 8,693 files, 251 SHA-256 duplicate groups (320 redundant files). **143 NLM+SPL cross-source exact duplicate groups** prove that labelers submitted byte-identical copies of NLM-created images; **9 new direct photographs + 17 exact-duplicate SPL associations = 26 newly covered records**. One olanzapine candidate was rejected for canonical imprint conflict; 7 other candidates failed strict characteristics; 0 perceptual approvals (2 perceptual lookalikes rejected).
- Current DailyMed media hash check for 22 sets / 26 candidates: 120 media files fetched transiently, **13 exact current-host archive matches**; DailyMed provider remains locked. C3PI/RxIMAGE archive (48,312 gallery images / 8,784 originals; 769 CRC overlaps with Pillbox) is **research and development purposes only** and excluded; central-directory inspected via HTTP range, not downloaded.
- Final: **2,143 unique approved photographs, 4,118 shared associations (4,101 repackaged + 17 exact-duplicate SPL), 6,261/48,103 records = 13.0158% coverage, 1,986/18,385 unique physical appearances = 10.80%, 41,842 uncovered, 0 controlled-substance gain, 0 stored photo files, $0 recurring cost**. Service worker v27.
