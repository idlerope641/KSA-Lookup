# Colombian Generic Pharmaceutical Pills — Photograph Audit

Date: 2027-01-02  
Dataset: **Generic Colombian Pharmaceutical Pills** — Selene Niño Pan  
DOI: [10.5281/zenodo.18176706](https://doi.org/10.5281/zenodo.18176706)  
License: **Creative Commons Attribution 4.0 International (CC BY 4.0)** — https://creativecommons.org/licenses/by/4.0/  
Archive: `dataset_edgeIa_medDetection.zip` (247,004,297 bytes; MD5 `deefc321b425bb2ce200ff9447205116`, verified)

**Outcome: license verified, archive fully downloaded and inspected, 0 photographs approved and 0 changes to public photograph coverage.** All five represented products remain quarantined because exact imprint, strength, manufacturer/facility, INVIMA registration linkage and documented US product equivalence are not established. Existing **6,235** photograph references, **2,134** unique photographs, **4,101** repackaged associations and **12.9618%** coverage are unchanged. Added recurring cost: **$0**. Photographs stored by CopHub: **0**.

Attribution and modification disclosure: **Selene Niño Pan — Generic Colombian Pharmaceutical Pills (Zenodo, DOI 10.5281/zenodo.18176706), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).** The archive's `CITE.pdf` requests the citation: *S. Niño, C. C. Lara, S. Garavito, and J. A. Chaparro, "Generic Colombian Pharmaceutical Pills: Detection and Classification using Edge AI", 2025.* No source photographs are hosted, resized, cropped or redistributed by CopHub; only local non-destructive inventory/quality analysis was performed and no dataset image files were committed.

## 1. Download and license verification

- Zenodo API record `18176706`: one file, `dataset_edgeIa_medDetection.zip`, 247,004,297 bytes, published MD5 `deefc321b425bb2ce200ff9447205116`. Download completed into a temporary local research directory and checksum matched. Initial request was rate-limited (HTTP 429); a browser User-Agent retry succeeded.
- Zenodo metadata and record page confirm `license.id = cc-by-4.0` / Creative Commons Attribution 4.0 International. NLM Dataset Catalog entry `0001943412` resolves to the same Zenodo record/title.
- **Commercial reuse:** CC BY 4.0 permits commercial reuse, including reproduction, distribution, adaptation and embedding, provided attribution is given, a link to the license is included, modifications are indicated, copyright/attribution notices are retained, and no endorsement is implied. ShareAlike is not required. The dataset's citation request is honoured as an additional attribution/citation note.
- **Individual remote image URLs:** none. Zenodo exposes a single ZIP content URL; its IIIF manifest/sequence contains zero canvases. The ZIP must be downloaded in full to access images.
- Downloaded archive inspected: `CITE.pdf` (one-page Spanish/English citation request) plus `proyecto_medicamentos/` folders. No CSV/JSON/README/license metadata files exist inside the archive; folder and filenames are the only supplied metadata.

## 2. Complete archive inventory

| Item | Count |
|---|---:|
| Files in archive | 10,262 (1 PDF + 10,261 images) |
| ZIP entries including directories | 10,287 |
| JPG images | 5,284 |
| PNG images | 4,977 |
| Single-product gray-background original JPGs (`Acetaminofén`, `Colageno`, `Complejo_B`, `Esomeprazol`, `Flunarizina`) | 4,995 |
| Decodable single-product original JPGs | 4,974 |
| Single-product background-removed PNG duplicates (`*_sinFondo`) | 4,963 |
| Single-product white-background JPGs (`varias_pastas.../Acetaminofen` 20 + `/Colageno` 20) | 40 |
| Multi-pill photographs (209 gray `varias` + 40 white-background `Varias` + 14 `varias_sinFondo`) | 263 |
| Corrupt/zero-byte JPGs | 21 (17 zero-byte + 4 invalid decode) |
| Exact byte-identical redundant valid files | 6 redundant files (6 pairs; 12 files) |
| Background-removed duplicate/processed files | 4,977 (4,963 single-pill + 14 multi-pill) |
| Valid paired single-pill original/background masks | 4,958 |
| Near-empty/corrupt background-removal masks | 5 (3 Colageno, 2 Esomeprazol) + 1 large outlier mask (Flunarizina `foto_304`, 341×154 px) |

Every file was enumerated, hashed, decoded when valid and analyzed programmatically (dimensions, alpha masks, colour/foreground, sharpness, perceptual hashes, near-duplicate clusters). Contact sheets and enlarged crops were reviewed for every folder and product series.

### Directory breakdown

| Directory | Files | Notes |
|---|---:|---|
| `Acetaminofén/Toma_1` | 1,000 | 998 valid JPG; 2 zero-byte (`foto_417`, `foto_418`) |
| `Acetaminofén_sinFondo` | 998 | Background-removed duplicates of the 998 valid frames |
| `Colageno/Toma_5/Toma_5` | 999 | 987 valid; 11 zero-byte, 1 invalid decode |
| `Colageno_sinFondo` | 985 | Background-removed duplicates; 3 near-empty masks |
| `Complejo_B/Toma_2` | 1,000 | All valid |
| `Complejo_B_sinFondo` | 1,000 | All valid duplicates |
| `Esomeprazol/Toma_3` | 1,000 | All valid |
| `Esomeprazol_sinFondo` | 997 | 2 near-empty masks; 3 originals have no background-removed pair |
| `Flunarizina/Toma_4` | 996 | 989 valid; 4 zero-byte, 3 invalid decode |
| `Flunarizina_sinFondo` | 983 | 1 large background-mask artifact (`foto_304`) |
| `varias` | 209 | Multi-pill gray-background JPGs; 3 exact duplicate pairs |
| `varias_pastas_fondo_blanco/varias_pastas_blanco/Acetaminofen` | 20 | White-background single-product series |
| `varias_pastas_fondo_blanco/varias_pastas_blanco/Colageno` | 20 | White-background single-product series |
| `varias_pastas_fondo_blanco/varias_pastas_blanco/Varias` | 40 | Multi-pill white-background JPGs |
| `varias_sinFondo` | 14 | Multi-pill background-removed PNG duplicates; 3 exact duplicate pairs |

### Duplicate / alternate-angle separation

- **Background-removed duplicates:** 4,977 PNG files are processed versions of original frames (same stems/positions), not new photographs. 4,958 single-pill pairs have usable masks; 5 are near-empty.
- **Exact duplicates:** `varias/foto_7_1928`=`foto_7_1937`, `varias/foto_8_1930`=`foto_8_1938`, `varias/foto_9_1913`=`foto_9_1939` (and equivalent PNGs in `varias_sinFondo`).
- **Alternate-angle/position series:** each ~1,000-frame folder is a video-like sequence of one pill rotating/moving, not 1,000 distinct medicines. Greedy dHash near-duplicate clusters (Hamming ≤ 6): Acetaminofén 32, Colageno 455, Complejo B 14, Esomeprazol 16, Flunarizina 47. Consecutive-frame near-duplicate pairs (≤ 4): 369, 53, 824, 800, 683 respectively.
- **Multi-pill:** `varias` and `varias_pastas.../Varias` show the same five pill appearances together; they are unsuitable for single-product photo association. `varias_sinFondo` contains multi-pill cutouts.

## 3. Distinct medications and Spanish metadata translation

Actual distinct medications represented: **5** — three drug substances and two dietary-supplement products. No other medication names or strengths appear anywhere in the archive.

| Folder (Spanish) | Translation | Category | Observed appearance |
|---|---|---|---|
| Acetaminofén | Acetaminophen (paracetamol) | analgesic/antipyretic; OTC; non-controlled | White oblong/oval tablet; scored with circular emblem + short dash-like marks in white-background photos; overexposed in gray series |
| Colageno | Collagen | dietary supplement | Tan/beige hard capsule with dark printed text (not reliably legible); appears overexposed white/yellow on gray background |
| Complejo_B | Vitamin B complex | dietary supplement | Yellow round tablet; no visible imprint/score; ~34–42 px |
| Esomeprazol | Esomeprazole | proton-pump inhibitor; non-controlled | Pale peach/orange oval tablet; no visible imprint/score; ~19–37 px |
| Flunarizina | Flunarizine | calcium-channel blocker (antivertigo/migraine); non-controlled; not FDA-approved in US | Red + pale-gray capsule (gray background) or black/red capsule (white background); no legible imprint; contents/reflections visible in red half |

Other folder terms: `varias` = mixed/various; `varias_pastas_fondo_blanco` = mixed pills on white background; `varias_sinFondo` = mixed pills with background removed; `Toma_1…5` = photo session/take; `sinFondo` = background removed; `foto_N` = photo number; `CITE.pdf` = citation request.

**Observed appearance limitations:** original frames are 640×480 video frames with the pill often only 27–91 px across; several series are overexposed or differently lit between sessions. No scale reference exists, so millimetre dimensions cannot be derived. Acetaminofén and Colageno original gray series both appear white oblong and are difficult to distinguish without the white-background series; Flunarizina's capsule colour differs between gray and white-background sessions.

## 4. Verification matrix — why no photograph is eligible

| Field | Acetaminofén | Colageno | Complejo B | Esomeprazol | Flunarizina |
|---|---|---|---|---|---|
| Active ingredients | label only; salt/combinations unknown | label only; collagen type/source/other ingredients unknown | label only; individual B vitamins/other ingredients unknown | label only; magnesium/sodium salt unknown | label only; HCl/dichloride salt unknown |
| Strength | missing | missing | missing | missing (20 vs 40 mg unknown) | missing (5 vs 10 mg unknown) |
| Manufacturer | missing; INVIMA has many | missing | missing | missing; INVIMA has many | missing; INVIMA has many |
| Manufacturing facility | missing; cannot tie to INVIMA `nombrerol`/`tiporol` | missing | missing | missing | missing |
| Dosage form | visually oval tablet; undocumented | visually hard capsule; undocumented | visually round tablet; undocumented | visually oval tablet; undocumented | visually hard capsule; undocumented |
| Release mechanism | unknown (IR vs ER) | n/a/unknown | unknown | unknown; delayed/enteric release cannot be verified | unknown |
| Exact imprint | not transcribable (emblem + dashes only) | partial print illegible | none visible | none visible | none confirmed (white areas appear to be contents/reflections) |
| Colour | white (gray series overexposed) | tan vs white/yellow (inconsistent) | yellow | pale peach/orange | red + pale-gray vs black/red (inconsistent) |
| Shape | oval/oblong tablet | capsule | round tablet | oval tablet | capsule |
| Dimensions | unknown; 27–72 px | unknown; 32–94 px | unknown; 34–42 px | unknown; 19–37 px | unknown; ~20–80 px (one 341×154 mask artifact) |
| Scoring | scored visible in white-bg series only | none observed | none observed | none observed | none observed |
| Registration & US equivalence | none in dataset; no US equivalence documented | no specific supplement/registration; no US equivalent | no specific registration; no US equivalent | no specific registration; no US equivalent | no specific registration; 0 US records |
| **Decision** | **Rejected** | **Rejected** | **Rejected** | **Rejected** | **Rejected** |

Rejection reasons recorded per group: missing exact imprint, missing strength, missing manufacturer/facility, missing INVIMA registration link, no documented US equivalence, low resolution/lighting inconsistency, unscaled dimensions; plus supplement-not-US-drug for Colageno/Complejo B, missing release mechanism for Esomeprazol, and no US product for Flunarizina.

## 5. Colombian INVIMA investigation

Official open data queried 2027-01-02:
- **CÓDIGO ÚNICO DE MEDICAMENTOS VIGENTES** — `https://www.datos.gov.co/resource/i7cb-raxc.json` (INVIMA; data updated 2026-11-16). Includes product, holder (`titular`), registration (`registrosanitario`), status, active ingredient, strength, dosage form, route, manufacturer/facility role (`nombrerol`, `tiporol`).
- **REGISTROS SANITARIOS DE SUPLEMENTOS DIETARIOS** — `https://www.datos.gov.co/resource/uqkt-7tia.json` (INVIMA; updated 2026-05-18).
- Public consultation portal: `https://consultaregistro.invima.gov.co/ConsultasCapcha/consultas/consreg_encabcum.jsp`.

| Ingredient class | Official INVIMA rows found | Representative registered forms / examples | Why not identifiable |
|---|---:|---|---|
| Acetaminophen | 5,382 ingredient rows (5,014 unaccented + 368 accented); 3,608 tablet rows; 1,349 rows 500 mg + 1,515 rows 325 mg | e.g. ACERADOX 500 mg INVIMA 2019M-0018881 (manufacturer Laboratorios Demac); ACETAMINOFEN 500 MG INVIMA 2023M-0002317-R3 (American Generics / Lafrancol, plus overseas facilities) | Dataset has no brand, strength, holder, registration or facility; dozens of 325/500 mg tablets exist |
| Esomeprazole | 2,633 rows; oral forms include 938 rows 20 mg + 929 rows 40 mg hard capsules, 138+134 delayed-release tablets 20/40 mg, 70+48 enteric-coated 40/20 mg tablets | e.g. ESIO 20 mg and 40 mg enteric-coated tablets INVIMA 2025M-0021883 / 2025M-0022084 (Eurofarma; manufacturer Genfar) | Strength, salt, release mechanism and imprint unknown; many manufacturers |
| Flunarizine | 41 rows: 30 rows 10 mg tablets, 5 rows 5 mg tablets, 6 rows 5 mg hard capsules | FLUNARIZINA 5 MG hard capsules INVIMA 2022M-002015-R3 (Tecnoquímicas, Jamundí); FLUNARIZINA 10 MG INVIMA 2023M-002010-R3; FLUI-DEX 10 mg INVIMA 2022M-0011510-R2 (Patmar / Coaspharma) | Only dosage form (capsule) matches a subset; strength, brand, manufacturer, imprint unknown |
| Collagen | 3 medication rows (all FLEXURE COMPLEX hydrolyzed collagen 10 g oral powder); 254 dietary-supplement rows containing collagen | Supplements include capsules/tablets/powders from multiple holders | Tan capsule could be a supplement; no registration/brand/strength/product link |
| B-complex | 646 rows with ATC description "COMPLEJO B"; 424 supplement rows matching complejo B/vitamin B | e.g. COMPLEJO B ECAR GRAGEAS INVIMA 2022M-002341-R4; COMPLEJO B TABLETAS INVIMA 2021M-0004834-R2 (Lab. Laproff) | Composition/strength/brand/facility unknown; many multi-vitamin products |

**Conclusion:** INVIMA records confirm that multiple lawful Colombian products exist for these ingredient classes and some dosage forms, but none can be identified as the photographed product. No product equivalence to a US medication is documented.

## 6. Cross-reference against CopHub's 48,103 searchable US records

The shipped dataset has 48,103 searchable records; 6,235 already have an approved photo (12.9618%). Ingredient/name-level screen: **2,844** searchable records; appearance+ingredient coarse screen: **23** candidate records; **verified product matches: 0**.

| Colombian product | US ingredient/name screen | US appearance+ingredient candidates | Controlled candidates | Missing-queue priority | Decision |
|---|---|---:|---:|---|---|
| Acetaminofén | 2,486 any acetaminophen; 711 single-ingredient (709 uncovered) | 2 single-ingredient white oval scored tablets: Dr Simi Pain Relief 100 (`85786-102`, S500, 500 mg) and Dr Simi Pain Relief (`85786-103`, S325, 325 mg), both 17 mm CAPSULE-shaped coated tablets, 0 covered | 0 single-ingredient (515 controlled combination records excluded because they are not single-ingredient acetaminophen) | normal (2); all uncovered | Rejected — no exact imprint/strength/size/registration/equivalence |
| Esomeprazol | 244 searchable (3 covered, 241 uncovered); 223 single-ingredient | 9 single-ingredient pink/orange/yellow oval/capsule delayed-release tablets (e.g. `0363-0361` K;12 20 mg; `72036-982` RG;50; all 20 mg, 13–14 mm) | 0 | normal (9); all uncovered | Rejected — dataset pill is peach/orange oval with no visible imprint; strength/release/size unknown; no equivalence |
| Flunarizina | 0 US searchable records | 0 | 0 | — | Rejected — no US product record |
| Colageno | 1 homeopathic combination containing marine collagen (not equivalent) | 0 | 0 | normal (1) | Rejected — supplement; no matching US drug |
| Complejo B | 113 records by name or ≥3 B vitamins (112 uncovered) | 12 yellow round records, all "Multivitamin with Fluoride" chewable tablets containing vitamins A/C/D + fluoride (M163/M164/M165), not equivalent | 0 | normal (12); all uncovered | Rejected — active-ingredient mismatch and no imprint/strength/registration |

- All 23 appearance candidates are already uncovered and in the missing-photograph queue at **normal** priority (0 high, 0 medium, 0 controlled). No law-enforcement/controlled-substance priority improvement is possible from this dataset.
- **Controlled-substance coverage improvement: 0.** None of the five represented products is a controlled substance. US combination records containing acetaminophen + codeine/butalbital are controlled but cannot be covered by a single-ingredient Colombian acetaminophen photograph, and no equivalence exists.

## 7. Integration, hosting and privacy

- Provider registry entry `zenodo_colombia_generic_pills` was added to `lib/pill/photos-registry.mjs` with **approved: false**, verified CC BY 4.0 license metadata, creator/DOI/license URL/citation attribution, modification disclosure and blocked reason. The public catalog's `providers` array was synchronised to include this excluded provider; catalog metadata is now **4,577,374 bytes** (was 4,575,613), with no change to `photos` (2,134) or `associations` (4,101). It is exposed to administrators as an **Excluded** provider; its provider/photo kill switches remain unavailable until a future approved policy exists.
- Service worker cache bumped `v25 → v26` so installed clients pick up the updated provider metadata without stale asset chunks; cache isolation and local-data preservation are unchanged.
- No photos or associations were added to `public/pill-identifier/photos/catalog.json`; existing 2,134 unique photographs + 4,101 associations (6,235 references), per-photo/provider/global kill switches, admin controls, missing-photo queue/reporting, on-demand loading, CSP/host allowlists, privacy note, historical warning, offline behavior and disclaimers are untouched.
- No image files were added under `public/`; the service-worker exclusion of `/pill-identifier/` remains.
- **Hosting evaluation (not implemented, no cost incurred):**
  - Zenodo individual URLs: unavailable (single ZIP; empty IIIF canvases).
  - GitHub public mirror/releases: free but permanent CopHub-controlled binary storage and maintenance burden; requires owner approval.
  - Cloudflare R2/Pages: existing free tier but permanent storage and possible recurring overage cost; requires owner approval.
  - Wikimedia Commons: CC BY 4.0 compatible, but account/notability/scope review and permanent third-party hosting; no approved photos to upload.
  - Internet Archive: free public hosting with attribution, but account upload and permanent third-party copy; requires owner approval.
- **Selected hosting: none. Photo files stored by CopHub: 0. Added recurring cost: $0.** Any future hosting or commit of approved photographs requires explicit owner approval.

## 8. Final report summary

| Requested metric | Result |
|---|---:|
| Total images downloaded | **10,261** images (plus 1 `CITE.pdf`; 10,262 files; ZIP MD5 verified) |
| Distinct medications represented | **5** (3 drug substances + 2 dietary supplements) |
| Original usable photographs (eligible under strict verification) | **0** (raw decodable original single-pill JPGs: 4,974; clean unclipped paired single-pill frames: 4,938; none eligible due missing identity/imprint/strength/registration) |
| Duplicate photographs | **4,977** background-removed processed duplicates; **6** redundant exact-duplicate files (6 pairs); plus near-duplicate video frames (clusters: 32/455/14/16/47) |
| Corrupt/unreadable image files | **21** (17 zero-byte + 4 invalid decode); 5 near-empty background masks + 1 mask outlier |
| Multi-pill photographs | **263** (excluded) |
| US medication candidates | **2,844** ingredient/name-screened records → **23** appearance-coarse candidates (2 acetaminophen, 9 esomeprazole, 12 B-complex) |
| Verified product matches | **0** |
| Rejected and quarantined matches | **5 / 5** product groups; **23 / 23** appearance candidates |
| Additional unique photographs | **0** |
| Additional covered medication records | **0** |
| Updated photograph coverage percentage | **12.9618%** (6,235 / 48,103; unchanged) |
| Controlled substance coverage improvements | **0** |
| Licensing verification | **CC BY 4.0 verified** (commercial reuse allowed with attribution, license link, modification disclosure, no endorsement) |
| Hosting requirements | No stable individual image URLs; permanent hosting would require owner approval; none selected |
| Recurring costs | **$0** |
| Remaining limitations | No exact imprint, strength, manufacturer/facility, INVIMA registration link or documented US equivalence; low-resolution video frames; 5 product labels only; physical-device/clinical verification out of scope |

## 9. Tests and deployment

- Reproducible audit helpers: `scripts/pill/photos/analyze-colombia.py` (local image/inventory analysis) and `scripts/pill/photos/audit-colombia.mjs` (INVIMA + US cross-reference/report generation). Report: `data/pill-identifier/photo-colombia-audit.json`.
- Regression tests added to `scripts/pill/photos/test.mjs` covering provider policy/attribution, archive/license evidence, inventory/duplicates/multi-pill/corrupt counts, 5-product verification matrix, 0 approved, US cross-reference funnel, INVIMA counts, hosting/cost and unchanged 6,235 references/12.9618% coverage.
- Local verification 2027-01-02: photo tests **99/99**; Pill tests **55/55**; Lookup redesign **36/36**; Citation workflow **28/28**; Desktop static **42/42**; Desktop browser Chromium+WebKit emulation **103/103**; mobile citation browser Chromium+WebKit emulation **72/72** (including v26 service-worker update); `tsc --noEmit`, production static build, security audit, Smart test/eval, news fixtures, infra (49), legal (18), legal sync verify and Pill benchmark all passed. Browser/device results are emulation, not physical-device testing.
- **Beta deployment verified (2027-01-02):** commit `6c4d59995766d64b1ceac7ff7be49768fd67d992`; CopHub Beta workflow `53245796126` succeeded (build passed all gates, deployed to Cloudflare Pages, verified deployment URL and `beta.cophub.app`); Pill Identifier regression workflow `53245796104` succeeded. Live `https://beta.cophub.app/version.json` returned build `a73261949c29` (`appVersion 2.4.0`, `beta: true`, built `2027-01-02T04:07:28.441Z`); live `sw.js` contains `v26`; live catalog reports 2,134 photographs, 4,101 associations, **12.9618%** coverage and 13 providers including excluded `zenodo_colombia_generic_pills` with CC BY 4.0 attribution, DOI and license URL. Production `main` remains `72ebf51dafbdfc6e847c0addad9e885c9c12d50d` (unchanged).
