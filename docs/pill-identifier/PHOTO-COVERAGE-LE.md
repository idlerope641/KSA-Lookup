# Pill Photograph Coverage — Law-Enforcement Medication Audit

Audit date: 2027-01-02

This report separates searchable oral tablet/capsule records (current Pill Identifier scope) from patches, liquids, injections and other dosage forms outside the feature scope. Counts come from `public/pill-identifier/search-index.json` and `public/pill-identifier/photos/catalog.json` (2,134 approved photographs).

## Overall

| Metric | Value |
|---|---:|
| Total medication records | 48,514 |
| Searchable records | 48,103 |
| Searchable oral tablet/capsule records (scope) | 47,278 |
| Searchable records outside Pill Identifier scope (other forms) | 825 |
| Approved photographs | 2,134 |
| Coverage of all searchable records | 12.96% |
| Coverage of searchable oral tablet/capsule records | 13.19% |
| Verified current product associations | 6,219 |
| Verified historical/discontinued product associations | 16 |
| Approved associations where archived labeler differs | NaN |
| Archive/source dates | 2010/2011, 2020-08 |
| Verification dates | 2027-01-02 |

## Controlled-substance and prescription category coverage (searchable oral tablets/capsules)

| Category | Records | Current | Historical | Approved | Coverage |
|---|---:|---:|---:|---:|---:|
| Federal Schedule II | 1,548 | 1,539 | 9 | 84 | 5.43% |
| Federal Schedule III | 407 | 398 | 9 | 63 | 15.48% |
| Federal Schedule IV | 1,578 | 1,578 | 0 | 172 | 10.90% |
| Federal Schedule V | 725 | 724 | 1 | 6 | 0.83% |
| Kansas-controlled substances (any Kansas schedule) | 4,551 | 4,532 | 19 | 334 | 7.34% |
| Kansas Schedule II | 1,548 | 1,539 | 9 | 84 | 5.43% |
| Kansas Schedule III | 404 | 395 | 9 | 63 | 15.59% |
| Kansas Schedule IV | 1,575 | 1,575 | 0 | 172 | 10.92% |
| Kansas Schedule V | 1,024 | 1,023 | 1 | 15 | 1.46% |
| Noncontrolled prescription medications (no verified federal or Kansas schedule) | 34,154 | 34,090 | 64 | 5,764 | 16.88% |
| Over-the-counter medications | 8,868 | 8,800 | 68 | 146 | 1.65% |

Categories overlap (for example, a federal Schedule II product is also counted in Kansas-controlled substances if Kansas schedule is verified). They are not additive. “Not verified/not scheduled” means no verified controlled-substance match in the published dataset, not a legal determination.

## Medication coverage

| Medication | Searchable oral tablet/capsule records | Current | Historical | Approved photos | Coverage | Current verified | Historical verified | Federal schedule (record count) | Kansas schedule (record count) | Source |
|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|
| Oxycodone | 269 | 269 | 0 | 15 | 5.58% | 15 | 0 | CII (269) | CII (269) | github_nlm_pillbox: 15 |
| Hydrocodone | 227 | 227 | 0 | 9 | 3.96% | 9 | 0 | CII (227) | CII (227) | github_nlm_pillbox: 9 |
| Alprazolam | 142 | 142 | 0 | 44 | 30.99% | 44 | 0 | CIV (142) | CIV (142) | github_nlm_pillbox: 44 |
| Clonazepam | 144 | 144 | 0 | 7 | 4.86% | 7 | 0 | CIV (144) | CIV (144) | github_nlm_pillbox: 7 |
| Diazepam | 79 | 79 | 0 | 21 | 26.58% | 21 | 0 | CIV (79) | CIV (79) | github_nlm_pillbox: 21 |
| Lorazepam | 122 | 122 | 0 | 19 | 15.57% | 19 | 0 | CIV (122) | CIV (122) | github_nlm_pillbox: 19 |
| Amphetamine / dextroamphetamine (including mixed salts) | 341 | 341 | 0 | 15 | 4.40% | 15 | 0 | CII (341) | CII (341) | github_nlm_pillbox: 15 |
| Lisdexamfetamine | 173 | 173 | 0 | 3 | 1.73% | 3 | 0 | CII (173) | CII (173) | github_nlm_pillbox: 3 |
| Methylphenidate (including dexmethylphenidate) | 309 | 301 | 8 | 13 | 4.21% | 12 | 1 | CII (309) | CII (309) | github_nlm_pillbox: 13 |
| Prescription methamphetamine products | 3 | 3 | 0 | 0 | 0.00% | 0 | 0 | CII (3) | CII (3) | — |
| Morphine | 85 | 84 | 1 | 19 | 22.35% | 19 | 0 | CII (85) | CII (85) | github_nlm_pillbox: 19 |
| Hydromorphone | 41 | 41 | 0 | 6 | 14.63% | 6 | 0 | CII (41) | CII (41) | github_nlm_pillbox: 6 |
| Codeine | 90 | 90 | 0 | 36 | 40.00% | 36 | 0 | CII (7); CIII (83) | CII (7); CIII (83) | github_nlm_pillbox: 36 |
| Tramadol | 137 | 137 | 0 | 4 | 2.92% | 4 | 0 | CIV (137) | CIV (137) | github_nlm_pillbox: 4 |
| Buprenorphine | 122 | 122 | 0 | 11 | 9.02% | 11 | 0 | CIII (122) | CIII (122) | github_nlm_pillbox: 11 |
| Methadone | 25 | 25 | 0 | 1 | 4.00% | 1 | 0 | CII (25) | CII (25) | github_nlm_pillbox: 1 |
| Pharmaceutical fentanyl products | 0 | 0 | 0 | 0 | 0.00% | 0 | 0 |  |  | — |
| Zolpidem | 140 | 140 | 0 | 0 | 0.00% | 0 | 0 | CIV (140) | CIV (140) | — |
| Carisoprodol | 54 | 54 | 0 | 2 | 3.70% | 2 | 0 | CIV (54) | CIV (54) | github_nlm_pillbox: 2 |
| Gabapentin | 548 | 546 | 2 | 99 | 18.07% | 99 | 0 | Not verified/not scheduled (548) | Not verified/not scheduled (548) | github_nlm_pillbox: 99 |
| Pregabalin | 527 | 526 | 1 | 0 | 0.00% | 0 | 0 | CV (527) | CV (527) | — |
| Phenobarbital | 145 | 145 | 0 | 12 | 8.28% | 12 | 0 | CIV (145) | CIV (145) | github_nlm_pillbox: 12 |
| Other relevant controlled substances not listed above | 1,382 | 1,373 | 9 | 97 | 7.02% | 97 | 0 | CII (68); CIII (202); CIV (615); CV (198); Not verified/not scheduled (299) | CII (68); CIII (199); CIV (612); CV (497); Not verified/not scheduled (6) | github_nlm_pillbox: 97 |

All forms outside the current Pill Identifier scope are counted separately per medication below; they are not reported as missing tablet photographs.

## Strengths, labelers, dosage forms and imprints

| Medication | Strengths total / with photo | Labelers total / with photo | Dosage forms | Unique imprints / with photo | Photo archive/source date | Verification dates |
|---|---:|---:|---|---:|---|---|
| Oxycodone | 30 / 10 | 44 / 7 | TABLET (12/249); TABLET, FILM COATED, EXTENDED RELEASE (3/8); CAPSULE, EXTENDED RELEASE (0/5); TABLET, COATED (0/4); CAPSULE (0/3) | 124 / 12 | 2020-08 | 2027-01-02 |
| Hydrocodone | 25 / 4 | 39 / 4 | TABLET (9/207); TABLET, EXTENDED RELEASE (0/13); CAPSULE, EXTENDED RELEASE (0/6); TABLET, FILM COATED (0/1) | 88 / 4 | 2020-08 | 2027-01-02 |
| Alprazolam | 5 / 4 | 32 / 14 | TABLET (37/109); TABLET, EXTENDED RELEASE (3/24); TABLET, ORALLY DISINTEGRATING (4/9) | 51 / 16 | 2020-08 | 2027-01-02 |
| Clonazepam | 5 / 1 | 31 / 7 | TABLET (7/119); TABLET, ORALLY DISINTEGRATING (0/25) | 42 / 1 | 2020-08 | 2027-01-02 |
| Diazepam | 3 / 2 | 29 / 12 | TABLET (21/79) | 19 / 2 | 2020-08 | 2027-01-02 |
| Lorazepam | 5 / 3 | 32 / 7 | TABLET (19/117); CAPSULE, EXTENDED RELEASE (0/5) | 29 / 3 | 2020-08 | 2027-01-02 |
| Amphetamine / dextroamphetamine (including mixed salts) | 82 / 15 | 42 / 2 | TABLET (9/196); CAPSULE, EXTENDED RELEASE (6/117); TABLET, ORALLY DISINTEGRATING (0/18); CAPSULE (0/6); TABLET, EXTENDED RELEASE (0/4) | 248 / 15 | 2020-08 | 2027-01-02 |
| Lisdexamfetamine | 7 / 3 | 20 / 1 | CAPSULE (3/131); TABLET, CHEWABLE (0/42) | 153 / 3 | 2020-08 | 2027-01-02 |
| Methylphenidate (including dexmethylphenidate) | 33 / 11 | 42 / 4 | CAPSULE, EXTENDED RELEASE (7/139); TABLET (0/81); TABLET, EXTENDED RELEASE (6/55); TABLET, CHEWABLE (0/13); CAPSULE (0/8); TABLET, ORALLY DISINTEGRATING (0/6); TABLET, FILM COATED, EXTENDED RELEASE (0/4); TABLET, CHEWABLE, EXTENDED RELEASE (0/3) | 232 / 13 | 2020-08 | 2027-01-02 |
| Prescription methamphetamine products | 1 / 0 | 3 / 0 | TABLET (0/3) | 2 / 0 | — | — |
| Morphine | 14 / 5 | 15 / 6 | TABLET, FILM COATED, EXTENDED RELEASE (12/41); CAPSULE, EXTENDED RELEASE (0/26); TABLET (2/13); TABLET, EXTENDED RELEASE (5/5) | 53 / 11 | 2020-08 | 2027-01-02 |
| Hydromorphone | 6 / 3 | 13 / 3 | TABLET (6/25); TABLET, EXTENDED RELEASE (0/16) | 24 / 3 | 2020-08 | 2027-01-02 |
| Codeine | 11 / 8 | 29 / 18 | TABLET (30/77); CAPSULE (6/12); TABLET, EXTENDED RELEASE (0/1) | 30 / 9 | 2020-08 | 2027-01-02 |
| Tramadol | 8 / 1 | 44 / 4 | TABLET, EXTENDED RELEASE (0/50); TABLET, COATED (4/33); TABLET, FILM COATED (0/23); TABLET (0/21); TABLET, FILM COATED, EXTENDED RELEASE (0/4); CAPSULE (0/3); CAPSULE, EXTENDED RELEASE (0/3) | 30 / 1 | 2020-08 | 2027-01-02 |
| Buprenorphine | 16 / 3 | 27 / 9 | TABLET (11/110); TABLET, ORALLY DISINTEGRATING (0/12) | 44 / 4 | 2020-08 | 2027-01-02 |
| Methadone | 3 / 1 | 12 / 1 | TABLET (1/25) | 20 / 1 | 2020-08 | 2027-01-02 |
| Pharmaceutical fentanyl products | 0 / 0 | 0 / 0 | — | 0 / 0 | — | — |
| Zolpidem | 7 / 0 | 43 / 0 | TABLET (0/57); TABLET, FILM COATED (0/33); TABLET, EXTENDED RELEASE (0/23); TABLET, COATED (0/15); TABLET, FILM COATED, EXTENDED RELEASE (0/9); CAPSULE (0/3) | 33 / 0 | — | — |
| Carisoprodol | 2 / 1 | 26 / 2 | TABLET (2/54) | 14 / 2 | 2020-08 | 2027-01-02 |
| Gabapentin | 11 / 6 | 83 / 29 | CAPSULE (76/341); TABLET (11/119); TABLET, FILM COATED (11/63); TABLET, COATED (0/21); TABLET, EXTENDED RELEASE (1/4) | 121 / 18 | 2020-08 | 2027-01-02 |
| Pregabalin | 11 / 0 | 53 / 0 | CAPSULE (0/515); TABLET, FILM COATED, EXTENDED RELEASE (0/12) | 199 / 0 | — | — |
| Phenobarbital | 9 / 6 | 20 / 5 | TABLET (12/145) | 70 / 6 | 2020-08 | 2027-01-02 |
| Other relevant controlled substances not listed above | 188 / 42 | 263 / 41 | TABLET (40/471); TABLET, FILM COATED (12/329); CAPSULE (33/276); TABLET, FILM COATED, EXTENDED RELEASE (2/130); TABLET, EXTENDED RELEASE (4/94); TABLET, MULTILAYER, EXTENDED RELEASE (0/21); CAPSULE, EXTENDED RELEASE (0/19); CAPSULE, LIQUID FILLED (0/15); TABLET, COATED (0/14); CAPSULE, GELATIN COATED (6/10); TABLET, SUGAR COATED (0/3) | 560 / 45 | 2020-08 | 2027-01-02 |

## Detailed medication breakdown

### Oxycodone

- Searchable all forms: 269 (current 269, historical 0); oral tablet/capsule: 269; approved all forms: 15; approved oral tablet/capsule: 15 (5.58%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: OXYCODONE HYDROCHLORIDE 10 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 5 mg/1; OXYCODONE HYDROCHLORIDE 7.5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 15 mg/1; OXYCODONE HYDROCHLORIDE 30 mg/1; OXYCODONE HYDROCHLORIDE 10 mg/1; OXYCODONE HYDROCHLORIDE 20 mg/1; OXYCODONE HYDROCHLORIDE 2.5 mg/1 + ACETAMINOPHEN 325 mg/1; ACETAMINOPHEN 325 mg/1 + OXYCODONE HYDROCHLORIDE 10 mg/1; OXYCODONE HYDROCHLORIDE 10 mg/1 + ACETAMINOPHEN 300 mg/1; OXYCODONE HYDROCHLORIDE 2.5 mg/1 + ACETAMINOPHEN 300 mg/1; OXYCODONE HYDROCHLORIDE 40 mg/1; OXYCODONE HYDROCHLORIDE 5 mg/1 + ACETAMINOPHEN 300 mg/1; OXYCODONE HYDROCHLORIDE 7.5 mg/1 + ACETAMINOPHEN 300 mg/1; ACETAMINOPHEN 325 mg/1 + OXYCODONE HYDROCHLORIDE 2.5 mg/1; ACETAMINOPHEN 325 mg/1 + OXYCODONE HYDROCHLORIDE 7.5 mg/1; OXYCODONE 10 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE 13.5 mg/1; OXYCODONE 18 mg/1; OXYCODONE 2.5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE 27 mg/1; OXYCODONE 36 mg/1; OXYCODONE 5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE 7.5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE 9 mg/1; OXYCODONE HYDROCHLORIDE 4.8355 mg/1 + ASPIRIN 325 mg/1; OXYCODONE HYDROCHLORIDE 60 mg/1; OXYCODONE HYDROCHLORIDE 7.5 mg/1; OXYCODONE HYDROCHLORIDE 80 mg/1.
- Strengths with photograph coverage: OXYCODONE HYDROCHLORIDE 10 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 5 mg/1; OXYCODONE HYDROCHLORIDE 7.5 mg/1 + ACETAMINOPHEN 325 mg/1; OXYCODONE HYDROCHLORIDE 15 mg/1; OXYCODONE HYDROCHLORIDE 30 mg/1; OXYCODONE HYDROCHLORIDE 10 mg/1; OXYCODONE HYDROCHLORIDE 20 mg/1; OXYCODONE HYDROCHLORIDE 40 mg/1; OXYCODONE HYDROCHLORIDE 60 mg/1.
- Labelers with coverage (top): SpecGx LLC (7/13); Knoa Pharma LLC (3/7); KVK-TECH,INC (1/5); Par Health USA, LLC (1/4); Redpharm Drug (1/4); Quality Care products LLC (1/1); RedPharm Drug, Inc. (1/1).
- Dosage forms: TABLET (12 photos / 249 records); TABLET, FILM COATED, EXTENDED RELEASE (3 photos / 8 records); CAPSULE, EXTENDED RELEASE (0 photos / 5 records); TABLET, COATED (0 photos / 4 records); CAPSULE (0 photos / 3 records).
- Unique imprints: 124; with photograph coverage: 12 (9.68%).
- Federal schedule: CII (269). Kansas schedule: CII (269).
- Photograph source: github_nlm_pillbox: 15; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Hydrocodone

- Searchable all forms: 227 (current 227, historical 0); oral tablet/capsule: 227; approved all forms: 9; approved oral tablet/capsule: 9 (3.96%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: HYDROCODONE BITARTRATE 5 mg/1 + ACETAMINOPHEN 325 mg/1; HYDROCODONE BITARTRATE 10 mg/1 + ACETAMINOPHEN 325 mg/1; HYDROCODONE BITARTRATE 7.5 mg/1 + ACETAMINOPHEN 325 mg/1; HYDROCODONE BITARTRATE 10 mg/1 + ACETAMINOPHEN 300 mg/1; HYDROCODONE BITARTRATE 5 mg/1 + ACETAMINOPHEN 300 mg/1; HYDROCODONE BITARTRATE 7.5 mg/1 + ACETAMINOPHEN 300 mg/1; HYDROCODONE BITARTRATE 5 mg/1 + HOMATROPINE METHYLBROMIDE 1.5 mg/1; HYDROCODONE BITARTRATE 2.5 mg/1 + ACETAMINOPHEN 325 mg/1; ACETAMINOPHEN 325 mg/1 + HYDROCODONE BITARTRATE 10 mg/1; HYDROCODONE BITARTRATE 20 mg/1; HYDROCODONE BITARTRATE 30 mg/1; HYDROCODONE BITARTRATE 40 mg/1; ACETAMINOPHEN 325 mg/1 + HYDROCODONE BITARTRATE 5 mg/1; HYDROCODONE BITARTRATE 100 mg/1; HYDROCODONE BITARTRATE 60 mg/1; HYDROCODONE BITARTRATE 7.5 mg/1 + IBUPROFEN 200 mg/1; HYDROCODONE BITARTRATE 80 mg/1; ACETAMINOPHEN 325 mg/1 + HYDROCODONE BITARTRATE 7.5 mg/1; HYDROCODONE BITARTRATE 10 mg/1; HYDROCODONE BITARTRATE 10 mg/1 + IBUPROFEN 200 mg/1; HYDROCODONE BITARTRATE 120 mg/1; HYDROCODONE BITARTRATE 15 mg/1; HYDROCODONE BITARTRATE 2.5 mg/1 + IBUPROFEN 200 mg/1; HYDROCODONE BITARTRATE 5 mg/1 + IBUPROFEN 200 mg/1; HYDROCODONE BITARTRATE 50 mg/1.
- Strengths with photograph coverage: HYDROCODONE BITARTRATE 5 mg/1 + ACETAMINOPHEN 325 mg/1; HYDROCODONE BITARTRATE 10 mg/1 + ACETAMINOPHEN 325 mg/1; HYDROCODONE BITARTRATE 10 mg/1 + IBUPROFEN 200 mg/1; HYDROCODONE BITARTRATE 2.5 mg/1 + IBUPROFEN 200 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (1/73); Proficient Rx LP (2/9); Amneal Pharmaceuticals of New York LLC (4/6); AvPAK (2/3).
- Dosage forms: TABLET (9 photos / 207 records); TABLET, EXTENDED RELEASE (0 photos / 13 records); CAPSULE, EXTENDED RELEASE (0 photos / 6 records); TABLET, FILM COATED (0 photos / 1 records).
- Unique imprints: 88; with photograph coverage: 4 (4.55%).
- Federal schedule: CII (227). Kansas schedule: CII (227).
- Photograph source: github_nlm_pillbox: 9; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Alprazolam

- Searchable all forms: 142 (current 142, historical 0); oral tablet/capsule: 142; approved all forms: 44; approved oral tablet/capsule: 44 (30.99%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: ALPRAZOLAM .5 mg/1; ALPRAZOLAM 1 mg/1; ALPRAZOLAM .25 mg/1; ALPRAZOLAM 2 mg/1; ALPRAZOLAM 3 mg/1.
- Strengths with photograph coverage: ALPRAZOLAM .5 mg/1; ALPRAZOLAM 1 mg/1; ALPRAZOLAM .25 mg/1; ALPRAZOLAM 2 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (2/11); Proficient Rx LP (6/11); Actavis Pharma, Inc. (6/8); Asclemed USA, Inc. (3/8); Mylan Pharmaceuticals Inc. (5/8); Aphena Pharma Solutions - Tennessee, LLC (5/7); NuCare Pharmaceuticals,Inc. (1/5); PD-Rx Pharmaceuticals, Inc. (3/5); A-S Medication Solutions (4/4); Advanced Rx of Tennessee, LLC (2/4); Amneal Pharmaceuticals LLC (1/4); Sandoz Inc (4/4).
- Dosage forms: TABLET (37 photos / 109 records); TABLET, EXTENDED RELEASE (3 photos / 24 records); TABLET, ORALLY DISINTEGRATING (4 photos / 9 records).
- Unique imprints: 51; with photograph coverage: 16 (31.37%).
- Federal schedule: CIV (142). Kansas schedule: CIV (142).
- Photograph source: github_nlm_pillbox: 44; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Clonazepam

- Searchable all forms: 144 (current 144, historical 0); oral tablet/capsule: 144; approved all forms: 7; approved oral tablet/capsule: 7 (4.86%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: CLONAZEPAM .5 mg/1; CLONAZEPAM 1 mg/1; CLONAZEPAM 2 mg/1; CLONAZEPAM .25 mg/1; CLONAZEPAM .125 mg/1.
- Strengths with photograph coverage: CLONAZEPAM .5 mg/1.
- Labelers with coverage (top): REMEDYREPACK INC. (1/12); Aphena Pharma Solutions - Tennessee, LLC (1/11); Teva Pharmaceuticals USA, Inc. (1/8); Proficient Rx LP (1/6); Clinical Solutions Wholesale, LLC (1/4); A-S Medication Solutions (1/3); Unit Dose Solutions, Inc. (1/3).
- Dosage forms: TABLET (7 photos / 119 records); TABLET, ORALLY DISINTEGRATING (0 photos / 25 records).
- Unique imprints: 42; with photograph coverage: 1 (2.38%).
- Federal schedule: CIV (144). Kansas schedule: CIV (144).
- Photograph source: github_nlm_pillbox: 7; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Diazepam

- Searchable all forms: 79 (current 79, historical 0); oral tablet/capsule: 79; approved all forms: 21; approved oral tablet/capsule: 21 (26.58%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: DIAZEPAM 5 mg/1; DIAZEPAM 10 mg/1; DIAZEPAM 2 mg/1.
- Strengths with photograph coverage: DIAZEPAM 5 mg/1; DIAZEPAM 2 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (3/7); A-S Medication Solutions (2/4); PD-Rx Pharmaceuticals, Inc. (2/4); Aphena Pharma Solutions - Tennessee, LLC (2/3); Asclemed USA, Inc. (2/3); Clinical Solutions Wholesale, LLC (2/3); Direct_Rx (1/3); NuCare Pharmaceuticals,Inc. (2/3); Proficient Rx LP (1/3); REMEDYREPACK INC. (1/3); Teva Pharmaceuticals USA, Inc. (2/3); Coupler LLC (1/2).
- Dosage forms: TABLET (21 photos / 79 records).
- Unique imprints: 19; with photograph coverage: 2 (10.53%).
- Federal schedule: CIV (79). Kansas schedule: CIV (79).
- Photograph source: github_nlm_pillbox: 21; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Lorazepam

- Searchable all forms: 122 (current 122, historical 0); oral tablet/capsule: 122; approved all forms: 19; approved oral tablet/capsule: 19 (15.57%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: LORAZEPAM 1 mg/1; LORAZEPAM .5 mg/1; LORAZEPAM 2 mg/1; LORAZEPAM 1.5 mg/1; LORAZEPAM 3 mg/1.
- Strengths with photograph coverage: LORAZEPAM 1 mg/1; LORAZEPAM .5 mg/1; LORAZEPAM 2 mg/1.
- Labelers with coverage (top): Aphena Pharma Solutions - Tennessee, LLC (5/14); REMEDYREPACK INC. (1/11); PD-Rx Pharmaceuticals, Inc. (4/8); NuCare Pharmaceuticals, Inc. (1/6); Clinical Solutions Wholesale, LLC (2/5); Asclemed USA, Inc. (3/4); SUN PHARMACEUTICAL INDUSTRIES INC (3/3).
- Dosage forms: TABLET (19 photos / 117 records); CAPSULE, EXTENDED RELEASE (0 photos / 5 records).
- Unique imprints: 29; with photograph coverage: 3 (10.34%).
- Federal schedule: CIV (122). Kansas schedule: CIV (122).
- Photograph source: github_nlm_pillbox: 19; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Amphetamine / dextroamphetamine (including mixed salts)

- Searchable all forms: 341 (current 341, historical 0); oral tablet/capsule: 341; approved all forms: 15; approved oral tablet/capsule: 15 (4.40%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; AMPHETAMINE SULFATE 10 mg/1; AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SULFATE 10 mg/1; DEXTROAMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.875 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.875 mg/1 + DEXTROAMPHETAMINE SULFATE 1.875 mg/1 + AMPHETAMINE SULFATE 1.875 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.125 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.125 mg/1 + DEXTROAMPHETAMINE SULFATE 3.125 mg/1 + AMPHETAMINE SULFATE 3.125 mg/1; DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1 + DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + AMPHETAMINE SULFATE 6.25 mg/1; DEXTROAMPHETAMINE SULFATE 15 mg/1; DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1 + AMPHETAMINE SULFATE 6.25 mg/1; DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SULFATE 20 mg/1; DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; DEXTROAMPHETAMINE SULFATE 30 mg/1; DEXTROAMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1; AMPHETAMINE 12.5 mg/1; AMPHETAMINE 15.7 mg/1; AMPHETAMINE 18.8 mg/1; AMPHETAMINE 3.1 mg/1; AMPHETAMINE 6.3 mg/1; AMPHETAMINE 9.4 mg/1; DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + AMPHETAMINE ASPARTATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; AMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1; AMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1; AMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1; AMPHETAMINE SULFATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1 + DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1; AMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + AMPHETAMINE ASPARTATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.875 mg/1 + AMPHETAMINE ASPARTATE 1.875 mg/1 + DEXTROAMPHETAMINE SULFATE 1.875 mg/1 + AMPHETAMINE SULFATE 1.875 mg/1; DEXTROAMPHETAMINE SACCHARATE 12.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 12.5 mg/1 + DEXTROAMPHETAMINE SULFATE 12.5 mg/1 + AMPHETAMINE SULFATE 12.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.125 mg/1 + AMPHETAMINE ASPARTATE 3.125 mg/1 + DEXTROAMPHETAMINE SULFATE 3.125 mg/1 + AMPHETAMINE SULFATE 3.125 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + AMPHETAMINE ASPARTATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE ASPARTATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1 + DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1 + AMPHETAMINE SULFATE 6.25 mg/1; DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + AMPHETAMINE ASPARTATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 9.375 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 9.375 mg/1 + DEXTROAMPHETAMINE SULFATE 9.375 mg/1 + AMPHETAMINE SULFATE 9.375 mg/1; DEXTROAMPHETAMINE SULFATE 12.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 12.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 12.5 mg/1 + AMPHETAMINE SULFATE 12.5 mg/1; DEXTROAMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SULFATE 3.125 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.125 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.125 mg/1 + AMPHETAMINE SULFATE 3.125 mg/1; DEXTROAMPHETAMINE SULFATE 7.5 mg/1; DEXTROAMPHETAMINE SULFATE 9.375 mg/1 + DEXTROAMPHETAMINE SACCHARATE 9.375 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 9.375 mg/1 + AMPHETAMINE SULFATE 9.375 mg/1; AMPHETAMINE 10 mg/1; AMPHETAMINE 15 mg/1; AMPHETAMINE 20 mg/1; AMPHETAMINE 5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 1.875 mg/1 + AMPHETAMINE SULFATE 1.875 mg/1 + DEXTROAMPHETAMINE SULFATE 1.875 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.875 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 3.125 mg/1 + AMPHETAMINE SULFATE 3.125 mg/1 + DEXTROAMPHETAMINE SULFATE 3.125 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.125 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1; AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1; AMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1; AMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1; AMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1; AMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE DL-ASPARTATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1; AMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1; AMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1; AMPHETAMINE SULFATE 6.25 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 6.25 mg/1 + DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1; AMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1; AMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE DL-ASPARTATE MONOHYDRATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE DL-ASPARTATE 2.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE DL-ASPARTATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE DL-ASPARTATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1; DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE DL-ASPARTATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1.
- Strengths with photograph coverage: DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + DEXTROAMPHETAMINE SULFATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; DEXTROAMPHETAMINE SULFATE 10 mg/1; DEXTROAMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SACCHARATE 1.875 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.875 mg/1 + DEXTROAMPHETAMINE SULFATE 1.875 mg/1 + AMPHETAMINE SULFATE 1.875 mg/1; DEXTROAMPHETAMINE SACCHARATE 3.125 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.125 mg/1 + DEXTROAMPHETAMINE SULFATE 3.125 mg/1 + AMPHETAMINE SULFATE 3.125 mg/1; DEXTROAMPHETAMINE SULFATE 6.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 6.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 6.25 mg/1 + AMPHETAMINE SULFATE 6.25 mg/1; DEXTROAMPHETAMINE SULFATE 1.25 mg/1 + DEXTROAMPHETAMINE SACCHARATE 1.25 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 1.25 mg/1 + AMPHETAMINE SULFATE 1.25 mg/1; DEXTROAMPHETAMINE SULFATE 2.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 2.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 2.5 mg/1 + AMPHETAMINE SULFATE 2.5 mg/1; DEXTROAMPHETAMINE SULFATE 3.75 mg/1 + DEXTROAMPHETAMINE SACCHARATE 3.75 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 3.75 mg/1 + AMPHETAMINE SULFATE 3.75 mg/1; DEXTROAMPHETAMINE SULFATE 5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 5 mg/1 + AMPHETAMINE SULFATE 5 mg/1; DEXTROAMPHETAMINE SULFATE 7.5 mg/1 + DEXTROAMPHETAMINE SACCHARATE 7.5 mg/1 + AMPHETAMINE ASPARTATE MONOHYDRATE 7.5 mg/1 + AMPHETAMINE SULFATE 7.5 mg/1.
- Labelers with coverage (top): Teva Pharmaceuticals USA, Inc. (9/16); Takeda Pharmaceuticals America, Inc. (6/10).
- Dosage forms: TABLET (9 photos / 196 records); CAPSULE, EXTENDED RELEASE (6 photos / 117 records); TABLET, ORALLY DISINTEGRATING (0 photos / 18 records); CAPSULE (0 photos / 6 records); TABLET, EXTENDED RELEASE (0 photos / 4 records).
- Unique imprints: 248; with photograph coverage: 15 (6.05%).
- Federal schedule: CII (341). Kansas schedule: CII (341).
- Photograph source: github_nlm_pillbox: 15; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Lisdexamfetamine

- Searchable all forms: 173 (current 173, historical 0); oral tablet/capsule: 173; approved all forms: 3; approved oral tablet/capsule: 3 (1.73%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: LISDEXAMFETAMINE DIMESYLATE 30 mg/1; LISDEXAMFETAMINE DIMESYLATE 20 mg/1; LISDEXAMFETAMINE DIMESYLATE 40 mg/1; LISDEXAMFETAMINE DIMESYLATE 50 mg/1; LISDEXAMFETAMINE DIMESYLATE 60 mg/1; LISDEXAMFETAMINE DIMESYLATE 10 mg/1; LISDEXAMFETAMINE DIMESYLATE 70 mg/1.
- Strengths with photograph coverage: LISDEXAMFETAMINE DIMESYLATE 30 mg/1; LISDEXAMFETAMINE DIMESYLATE 50 mg/1; LISDEXAMFETAMINE DIMESYLATE 70 mg/1.
- Labelers with coverage (top): Takeda Pharmaceuticals America, Inc. (3/13).
- Dosage forms: CAPSULE (3 photos / 131 records); TABLET, CHEWABLE (0 photos / 42 records).
- Unique imprints: 153; with photograph coverage: 3 (1.96%).
- Federal schedule: CII (173). Kansas schedule: CII (173).
- Photograph source: github_nlm_pillbox: 3; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Methylphenidate (including dexmethylphenidate)

- Searchable all forms: 309 (current 301, historical 8); oral tablet/capsule: 309; approved all forms: 13; approved oral tablet/capsule: 13 (4.21%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: METHYLPHENIDATE HYDROCHLORIDE 10 mg/1; METHYLPHENIDATE HYDROCHLORIDE 20 mg/1; METHYLPHENIDATE HYDROCHLORIDE 5 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 10 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 5 mg/1; METHYLPHENIDATE HYDROCHLORIDE 27 mg/1; METHYLPHENIDATE HYDROCHLORIDE 36 mg/1; METHYLPHENIDATE HYDROCHLORIDE 40 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 15 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 25 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 30 mg/1; METHYLPHENIDATE HYDROCHLORIDE 30 mg/1; METHYLPHENIDATE HYDROCHLORIDE 54 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 20 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 35 mg/1; METHYLPHENIDATE HYDROCHLORIDE 18 mg/1; METHYLPHENIDATE HYDROCHLORIDE 60 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 2.5 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 40 mg/1; METHYLPHENIDATE HYDROCHLORIDE 50 mg/1; METHYLPHENIDATE HYDROCHLORIDE 2.5 mg/1; METHYLPHENIDATE HYDROCHLORIDE 72 mg/1; METHYLPHENIDATE 17.3 mg/1; METHYLPHENIDATE 25.9 mg/1; METHYLPHENIDATE 8.6 mg/1; METHYLPHENIDATE HYDROCHLORIDE 15 mg/1; METHYLPHENIDATE HYDROCHLORIDE 45 mg/1; METHYLPHENIDATE HYDROCHLORIDE 63 mg/1; METHYLPHENIDATE HYDROCHLORIDE 100 mg/1; METHYLPHENIDATE HYDROCHLORIDE 80 mg/1; SERDEXMETHYLPHENIDATE CHLORIDE 26.1 mg/1 + DEXMETHYLPHENIDATE HYDROCHLORIDE 5.2 mg/1; SERDEXMETHYLPHENIDATE CHLORIDE 39.2 mg/1 + DEXMETHYLPHENIDATE HYDROCHLORIDE 7.8 mg/1; SERDEXMETHYLPHENIDATE CHLORIDE 52.3 mg/1 + DEXMETHYLPHENIDATE HYDROCHLORIDE 10.4 mg/1.
- Strengths with photograph coverage: METHYLPHENIDATE HYDROCHLORIDE 20 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 10 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 5 mg/1; METHYLPHENIDATE HYDROCHLORIDE 27 mg/1; METHYLPHENIDATE HYDROCHLORIDE 36 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 15 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 30 mg/1; METHYLPHENIDATE HYDROCHLORIDE 54 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 20 mg/1; METHYLPHENIDATE HYDROCHLORIDE 18 mg/1; DEXMETHYLPHENIDATE HYDROCHLORIDE 40 mg/1.
- Labelers with coverage (top): SpecGx LLC (3/14); Novartis Pharmaceuticals Corporation (1/8); Teva Pharmaceuticals USA, Inc. (6/8); Janssen Pharmaceuticals, Inc. (3/4).
- Dosage forms: CAPSULE, EXTENDED RELEASE (7 photos / 139 records); TABLET (0 photos / 81 records); TABLET, EXTENDED RELEASE (6 photos / 55 records); TABLET, CHEWABLE (0 photos / 13 records); CAPSULE (0 photos / 8 records); TABLET, ORALLY DISINTEGRATING (0 photos / 6 records); TABLET, FILM COATED, EXTENDED RELEASE (0 photos / 4 records); TABLET, CHEWABLE, EXTENDED RELEASE (0 photos / 3 records).
- Unique imprints: 232; with photograph coverage: 13 (5.60%).
- Federal schedule: CII (309). Kansas schedule: CII (309).
- Photograph source: github_nlm_pillbox: 13; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Prescription methamphetamine products

- Searchable all forms: 3 (current 3, historical 0); oral tablet/capsule: 3; approved all forms: 0; approved oral tablet/capsule: 0 (0.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: METHAMPHETAMINE HYDROCHLORIDE 5 mg/1.
- Strengths with photograph coverage: —.
- Labelers with coverage (top): —.
- Dosage forms: TABLET (0 photos / 3 records).
- Unique imprints: 2; with photograph coverage: 0 (0.00%).
- Federal schedule: CII (3). Kansas schedule: CII (3).
- Photograph source: —; archive/source date: —; No approved historical photograph; verified: —.

### Morphine

- Searchable all forms: 85 (current 84, historical 1); oral tablet/capsule: 85; approved all forms: 19; approved oral tablet/capsule: 19 (22.35%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: MORPHINE SULFATE 30 mg/1; MORPHINE SULFATE 15 mg/1; MORPHINE SULFATE 60 mg/1; MORPHINE SULFATE 100 mg/1; MORPHINE SULFATE 200 mg/1; MORPHINE SULFATE 20 mg/1; MORPHINE SULFATE 50 mg/1; MORPHINE SULFATE 80 mg/1; MORPHINE SULFATE 10 mg/1; MORPHINE SULFATE 120 mg/1; MORPHINE SULFATE 40 mg/1; MORPHINE SULFATE 45 mg/1; MORPHINE SULFATE 75 mg/1; MORPHINE SULFATE 90 mg/1.
- Strengths with photograph coverage: MORPHINE SULFATE 30 mg/1; MORPHINE SULFATE 15 mg/1; MORPHINE SULFATE 60 mg/1; MORPHINE SULFATE 100 mg/1; MORPHINE SULFATE 200 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (2/19); Rhodes Pharmaceuticals LLC (4/8); SpecGx LLC (5/7); Major Pharmaceuticals (4/4); American Health Packaging (2/3); Hikma Pharmaceuticals USA Inc. (2/2).
- Dosage forms: TABLET, FILM COATED, EXTENDED RELEASE (12 photos / 41 records); CAPSULE, EXTENDED RELEASE (0 photos / 26 records); TABLET (2 photos / 13 records); TABLET, EXTENDED RELEASE (5 photos / 5 records).
- Unique imprints: 53; with photograph coverage: 11 (20.75%).
- Federal schedule: CII (85). Kansas schedule: CII (85).
- Photograph source: github_nlm_pillbox: 19; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Hydromorphone

- Searchable all forms: 41 (current 41, historical 0); oral tablet/capsule: 41; approved all forms: 6; approved oral tablet/capsule: 6 (14.63%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: HYDROMORPHONE HYDROCHLORIDE 4 mg/1; HYDROMORPHONE HYDROCHLORIDE 8 mg/1; HYDROMORPHONE HYDROCHLORIDE 2 mg/1; HYDROMORPHONE HYDROCHLORIDE 12 mg/1; HYDROMORPHONE HYDROCHLORIDE 16 mg/1; HYDROMORPHONE HYDROCHLORIDE 32 mg/1.
- Strengths with photograph coverage: HYDROMORPHONE HYDROCHLORIDE 4 mg/1; HYDROMORPHONE HYDROCHLORIDE 8 mg/1; HYDROMORPHONE HYDROCHLORIDE 2 mg/1.
- Labelers with coverage (top): SpecGx LLC (3/3); American Health Packaging (2/2); Redpharm Drug (1/1).
- Dosage forms: TABLET (6 photos / 25 records); TABLET, EXTENDED RELEASE (0 photos / 16 records).
- Unique imprints: 24; with photograph coverage: 3 (12.50%).
- Federal schedule: CII (41). Kansas schedule: CII (41).
- Photograph source: github_nlm_pillbox: 6; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Codeine

- Searchable all forms: 90 (current 90, historical 0); oral tablet/capsule: 90; approved all forms: 36; approved oral tablet/capsule: 36 (40.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 30 mg/1; ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 60 mg/1; ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 15 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1 + CAFFEINE 40 mg/1 + CODEINE PHOSPHATE 30 mg/1; BUTALBITAL 50 mg/1 + ASPIRIN 325 mg/1 + CAFFEINE 40 mg/1 + CODEINE PHOSPHATE 30 mg/1; CODEINE SULFATE 30 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 300 mg/1 + CAFFEINE 40 mg/1 + CODEINE PHOSPHATE 30 mg/1; CODEINE SULFATE 15 mg/1; CODEINE SULFATE 60 mg/1; CODEINE PHOSPHATE 30 mg/1 + BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1 + ACETAMINOPHEN 325 mg/1; CODEINE PHOSPHATE 54.3 mg/1 + CHLORPHENIRAMINE MALEATE 8 mg/1.
- Strengths with photograph coverage: ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 30 mg/1; ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 60 mg/1; ACETAMINOPHEN 300 mg/1 + CODEINE PHOSPHATE 15 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1 + CAFFEINE 40 mg/1 + CODEINE PHOSPHATE 30 mg/1; BUTALBITAL 50 mg/1 + ASPIRIN 325 mg/1 + CAFFEINE 40 mg/1 + CODEINE PHOSPHATE 30 mg/1; CODEINE SULFATE 30 mg/1; CODEINE SULFATE 60 mg/1; CODEINE PHOSPHATE 30 mg/1 + BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1 + ACETAMINOPHEN 325 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (7/16); Hikma Pharmaceuticals USA Inc. (2/5); NuCare Pharmaceuticals,Inc. (2/5); Proficient Rx LP (2/5); Preferred Pharmaceuticals Inc. (2/4); REMEDYREPACK INC. (1/4); A-S Medication Solutions (3/3); SpecGx LLC (3/3); Actavis Pharma, Inc. (1/2); Aphena Pharma Solutions - Tennessee, LLC (2/2); Asclemed USA, Inc. (1/2); Breckenridge Pharmaceutical, Inc. (2/2).
- Dosage forms: TABLET (30 photos / 77 records); CAPSULE (6 photos / 12 records); TABLET, EXTENDED RELEASE (0 photos / 1 records).
- Unique imprints: 30; with photograph coverage: 9 (30.00%).
- Federal schedule: CII (7); CIII (83). Kansas schedule: CII (7); CIII (83).
- Photograph source: github_nlm_pillbox: 36; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Tramadol

- Searchable all forms: 137 (current 137, historical 0); oral tablet/capsule: 137; approved all forms: 4; approved oral tablet/capsule: 4 (2.92%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: TRAMADOL HYDROCHLORIDE 50 mg/1; TRAMADOL HYDROCHLORIDE 100 mg/1; TRAMADOL HYDROCHLORIDE 200 mg/1; TRAMADOL HYDROCHLORIDE 300 mg/1; TRAMADOL HYDROCHLORIDE 37.5 mg/1 + ACETAMINOPHEN 325 mg/1; TRAMADOL HYDROCHLORIDE 25 mg/1; ACETAMINOPHEN 325 mg/1 + TRAMADOL HYDROCHLORIDE 37.5 mg/1; TRAMADOL HYDROCHLORIDE 75 mg/1.
- Strengths with photograph coverage: TRAMADOL HYDROCHLORIDE 50 mg/1.
- Labelers with coverage (top): Proficient Rx LP (1/13); Advanced Rx of Tennessee, LLC (1/4); NuCare Pharmaceuticals,Inc. (1/4); Amneal Pharmaceuticals LLC (1/1).
- Dosage forms: TABLET, EXTENDED RELEASE (0 photos / 50 records); TABLET, COATED (4 photos / 33 records); TABLET, FILM COATED (0 photos / 23 records); TABLET (0 photos / 21 records); TABLET, FILM COATED, EXTENDED RELEASE (0 photos / 4 records); CAPSULE (0 photos / 3 records); CAPSULE, EXTENDED RELEASE (0 photos / 3 records).
- Unique imprints: 30; with photograph coverage: 1 (3.33%).
- Federal schedule: CIV (137). Kansas schedule: CIV (137).
- Photograph source: github_nlm_pillbox: 4; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Buprenorphine

- Searchable all forms: 122 (current 122, historical 0); oral tablet/capsule: 122; approved all forms: 11; approved oral tablet/capsule: 11 (9.02%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: BUPRENORPHINE HYDROCHLORIDE 8 mg/1 + NALOXONE HYDROCHLORIDE DIHYDRATE 2 mg/1; BUPRENORPHINE HYDROCHLORIDE 8 mg/1; BUPRENORPHINE HYDROCHLORIDE 2 mg/1; BUPRENORPHINE HYDROCHLORIDE 2 mg/1 + NALOXONE HYDROCHLORIDE DIHYDRATE .5 mg/1; BUPRENORPHINE 2 mg/1 + NALOXONE .5 mg/1; BUPRENORPHINE 8 mg/1 + NALOXONE 2 mg/1; BUPRENORPHINE HYDROCHLORIDE .7 mg/1 + NALOXONE HYDROCHLORIDE .18 mg/1; BUPRENORPHINE HYDROCHLORIDE 1.4 mg/1 + NALOXONE HYDROCHLORIDE .36 mg/1; BUPRENORPHINE HYDROCHLORIDE 11.4 mg/1 + NALOXONE HYDROCHLORIDE 2.9 mg/1; BUPRENORPHINE HYDROCHLORIDE 2 mg/1 + NALOXONE HYDROCHLORIDE .5 mg/1; BUPRENORPHINE HYDROCHLORIDE 2.9 mg/1 + NALOXONE HYDROCHLORIDE .71 mg/1; BUPRENORPHINE HYDROCHLORIDE 5.7 mg/1 + NALOXONE HYDROCHLORIDE 1.4 mg/1; BUPRENORPHINE HYDROCHLORIDE 8 mg/1 + NALOXONE HYDROCHLORIDE 2 mg/1; BUPRENORPHINE HYDROCHLORIDE 8.6 mg/1 + NALOXONE HYDROCHLORIDE 2.1 mg/1; BUPRENORPHINE HYDROCHLORIDE 12 mg/1; BUPRENORPHINE HYDROCHLORIDE 4 mg/1.
- Strengths with photograph coverage: BUPRENORPHINE HYDROCHLORIDE 8 mg/1 + NALOXONE HYDROCHLORIDE DIHYDRATE 2 mg/1; BUPRENORPHINE HYDROCHLORIDE 8 mg/1; BUPRENORPHINE HYDROCHLORIDE 2 mg/1 + NALOXONE HYDROCHLORIDE DIHYDRATE .5 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (2/22); Clinical Solutions Wholesale, LLC (1/11); REMEDYREPACK INC. (1/8); Actavis Pharma, Inc. (2/4); AvPAK (1/4); Hikma Pharmaceuticals USA Inc. (1/4); Major Pharmaceuticals (1/4); Amneal Pharmaceuticals LLC (1/2); Direct_Rx (1/2).
- Dosage forms: TABLET (11 photos / 110 records); TABLET, ORALLY DISINTEGRATING (0 photos / 12 records).
- Unique imprints: 44; with photograph coverage: 4 (9.09%).
- Federal schedule: CIII (122). Kansas schedule: CIII (122).
- Photograph source: github_nlm_pillbox: 11; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Methadone

- Searchable all forms: 25 (current 25, historical 0); oral tablet/capsule: 25; approved all forms: 1; approved oral tablet/capsule: 1 (4.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: METHADONE HYDROCHLORIDE 10 mg/1; METHADONE HYDROCHLORIDE 5 mg/1; METHADONE HYDROCHLORIDE 40 mg/1.
- Strengths with photograph coverage: METHADONE HYDROCHLORIDE 5 mg/1.
- Labelers with coverage (top): SpecGx LLC (1/4).
- Dosage forms: TABLET (1 photos / 25 records).
- Unique imprints: 20; with photograph coverage: 1 (5.00%).
- Federal schedule: CII (25). Kansas schedule: CII (25).
- Photograph source: github_nlm_pillbox: 1; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Pharmaceutical fentanyl products

- Searchable all forms: 0 (current 0, historical 0); oral tablet/capsule: 0; approved all forms: 0; approved oral tablet/capsule: 0 (0.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0. No matching records exist in the published 48,514-record oral solid dosage-form Pill Identifier dataset. Patches, injections, liquids and other non-oral-solid dosage forms are outside this dataset and are not reported as missing tablet photographs.
- Strengths available: —.
- Strengths with photograph coverage: —.
- Labelers with coverage (top): —.
- Dosage forms: —.
- Unique imprints: 0; with photograph coverage: 0 (0.00%).
- Federal schedule: . Kansas schedule: .
- Photograph source: —; archive/source date: —; No approved historical photograph; verified: —.

### Zolpidem

- Searchable all forms: 140 (current 140, historical 0); oral tablet/capsule: 140; approved all forms: 0; approved oral tablet/capsule: 0 (0.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: ZOLPIDEM TARTRATE 10 mg/1; ZOLPIDEM TARTRATE 5 mg/1; ZOLPIDEM TARTRATE 12.5 mg/1; ZOLPIDEM TARTRATE 6.25 mg/1; ZOLPIDEM TARTRATE 7.5 mg/1; ZOLPIDEM TARTRATE 1.75 mg/1; ZOLPIDEM TARTRATE 3.5 mg/1.
- Strengths with photograph coverage: —.
- Labelers with coverage (top): —.
- Dosage forms: TABLET (0 photos / 57 records); TABLET, FILM COATED (0 photos / 33 records); TABLET, EXTENDED RELEASE (0 photos / 23 records); TABLET, COATED (0 photos / 15 records); TABLET, FILM COATED, EXTENDED RELEASE (0 photos / 9 records); CAPSULE (0 photos / 3 records).
- Unique imprints: 33; with photograph coverage: 0 (0.00%).
- Federal schedule: CIV (140). Kansas schedule: CIV (140).
- Photograph source: —; archive/source date: —; No approved historical photograph; verified: —.

### Carisoprodol

- Searchable all forms: 54 (current 54, historical 0); oral tablet/capsule: 54; approved all forms: 2; approved oral tablet/capsule: 2 (3.70%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: CARISOPRODOL 350 mg/1; CARISOPRODOL 250 mg/1.
- Strengths with photograph coverage: CARISOPRODOL 250 mg/1.
- Labelers with coverage (top): Viatris Specialty LLC (1/2); Mylan Pharmaceuticals Inc. (1/1).
- Dosage forms: TABLET (2 photos / 54 records).
- Unique imprints: 14; with photograph coverage: 2 (14.29%).
- Federal schedule: CIV (54). Kansas schedule: CIV (54).
- Photograph source: github_nlm_pillbox: 2; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Gabapentin

- Searchable all forms: 548 (current 546, historical 2); oral tablet/capsule: 548; approved all forms: 99; approved oral tablet/capsule: 99 (18.07%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: GABAPENTIN 300 mg/1; GABAPENTIN 100 mg/1; GABAPENTIN 600 mg/1; GABAPENTIN 800 mg/1; GABAPENTIN 400 mg/1; GABAPENTIN 200 mg/1; GABAPENTIN 450 mg/1; GABAPENTIN 750 mg/1; GABAPENTIN 900 mg/1; GABAPENTIN ENACARBIL 300 mg/1; GABAPENTIN ENACARBIL 600 mg/1.
- Strengths with photograph coverage: GABAPENTIN 300 mg/1; GABAPENTIN 100 mg/1; GABAPENTIN 600 mg/1; GABAPENTIN 800 mg/1; GABAPENTIN 400 mg/1; GABAPENTIN ENACARBIL 600 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (14/78); Proficient Rx LP (7/40); Aphena Pharma Solutions - Tennessee, LLC (3/27); REMEDYREPACK INC. (10/26); A-S Medication Solutions (7/24); Asclemed USA, Inc. (4/16); NuCare Pharmaceuticals,Inc. (1/13); Cardinal Health 107, LLC (6/12); Advanced Rx of Tennessee, LLC (3/11); Clinical Solutions Wholesale, LLC (3/8); HAWAII REPACK, INC. (3/8); Major Pharmaceuticals (4/8).
- Dosage forms: CAPSULE (76 photos / 341 records); TABLET (11 photos / 119 records); TABLET, FILM COATED (11 photos / 63 records); TABLET, COATED (0 photos / 21 records); TABLET, EXTENDED RELEASE (1 photos / 4 records).
- Unique imprints: 121; with photograph coverage: 18 (14.88%).
- Federal schedule: Not verified/not scheduled (548). Kansas schedule: Not verified/not scheduled (548).
- Photograph source: github_nlm_pillbox: 99; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Pregabalin

- Searchable all forms: 527 (current 526, historical 1); oral tablet/capsule: 527; approved all forms: 0; approved oral tablet/capsule: 0 (0.00%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: PREGABALIN 75 mg/1; PREGABALIN 100 mg/1; PREGABALIN 50 mg/1; PREGABALIN 150 mg/1; PREGABALIN 25 mg/1; PREGABALIN 200 mg/1; PREGABALIN 300 mg/1; PREGABALIN 225 mg/1; PREGABALIN 165 mg/1; PREGABALIN 330 mg/1; PREGABALIN 82.5 mg/1.
- Strengths with photograph coverage: —.
- Labelers with coverage (top): —.
- Dosage forms: CAPSULE (0 photos / 515 records); TABLET, FILM COATED, EXTENDED RELEASE (0 photos / 12 records).
- Unique imprints: 199; with photograph coverage: 0 (0.00%).
- Federal schedule: CV (527). Kansas schedule: CV (527).
- Photograph source: —; archive/source date: —; No approved historical photograph; verified: —.

### Phenobarbital

- Searchable all forms: 145 (current 145, historical 0); oral tablet/capsule: 145; approved all forms: 12; approved oral tablet/capsule: 12 (8.28%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: PHENOBARBITAL 64.8 mg/1; PHENOBARBITAL 32.4 mg/1; PHENOBARBITAL 97.2 mg/1; PHENOBARBITAL 16.2 mg/1; PHENOBARBITAL 15 mg/1; PHENOBARBITAL 30 mg/1; PHENOBARBITAL 100 mg/1; PHENOBARBITAL 60 mg/1; PHENOBARBITAL 16.2 mg/1 + HYOSCYAMINE SULFATE .1037 mg/1 + ATROPINE SULFATE .0194 mg/1 + SCOPOLAMINE HYDROBROMIDE .0065 mg/1.
- Strengths with photograph coverage: PHENOBARBITAL 64.8 mg/1; PHENOBARBITAL 32.4 mg/1; PHENOBARBITAL 97.2 mg/1; PHENOBARBITAL 16.2 mg/1; PHENOBARBITAL 100 mg/1; PHENOBARBITAL 60 mg/1.
- Labelers with coverage (top): Proficient Rx LP (1/21); Bryant Ranch Prepack (4/12); Hikma Pharmaceuticals USA Inc. (2/4); Par Health USA, LLC (4/4); Major Pharmaceuticals (1/1).
- Dosage forms: TABLET (12 photos / 145 records).
- Unique imprints: 70; with photograph coverage: 6 (8.57%).
- Federal schedule: CIV (145). Kansas schedule: CIV (145).
- Photograph source: github_nlm_pillbox: 12; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

### Other relevant controlled substances not listed above

- Searchable all forms: 1,382 (current 1,373, historical 9); oral tablet/capsule: 1,382; approved all forms: 97; approved oral tablet/capsule: 97 (7.02%).
- Out-of-scope forms: 0 searchable records; approved photographs in those forms: 0.
- Strengths available: PHENTERMINE HYDROCHLORIDE 37.5 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1 + CAFFEINE 40 mg/1; PHENTERMINE HYDROCHLORIDE 30 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; GUAIFENESIN 600 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; FEXOFENADINE HYDROCHLORIDE 60 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; MODAFINIL 200 mg/1; ESZOPICLONE 3 mg/1; TEMAZEPAM 30 mg/1; LACOSAMIDE 100 mg/1; TEMAZEPAM 15 mg/1; LACOSAMIDE 50 mg/1; LORATADINE 10 mg/1 + PSEUDOEPHEDRINE SULFATE 240 mg/1; CETIRIZINE HYDROCHLORIDE 5 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; ESZOPICLONE 2 mg/1; LACOSAMIDE 200 mg/1; ESZOPICLONE 1 mg/1; LACOSAMIDE 150 mg/1; DIPHENOXYLATE HYDROCHLORIDE 2.5 mg/1 + ATROPINE SULFATE .025 mg/1; MODAFINIL 100 mg/1; PHENTERMINE HYDROCHLORIDE 15 mg/1; GUAIFENESIN 1200 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; PHENDIMETRAZINE TARTRATE 35 mg/1; CHLORDIAZEPOXIDE HYDROCHLORIDE 5 mg/1 + CLIDINIUM BROMIDE 2.5 mg/1; LORATADINE 5 mg/1 + PSEUDOEPHEDRINE SULFATE 120 mg/1; CHLORDIAZEPOXIDE HYDROCHLORIDE 25 mg/1; DIETHYLPROPION HYDROCHLORIDE 25 mg/1; IBUPROFEN 200 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; TEMAZEPAM 7.5 mg/1; ZALEPLON 10 mg/1; ARMODAFINIL 250 mg/1; ESTROGENS, ESTERIFIED .625 mg/1 + METHYLTESTOSTERONE 1.25 mg/1; ESTROGENS, ESTERIFIED 1.25 mg/1 + METHYLTESTOSTERONE 2.5 mg/1; ARMODAFINIL 150 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 300 mg/1 + CAFFEINE 40 mg/1; CLOBAZAM 10 mg/1; CLOBAZAM 20 mg/1; DIETHYLPROPION HYDROCHLORIDE 75 mg/1; NAPROXEN SODIUM 220 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; TEMAZEPAM 22.5 mg/1; BRIVARACETAM 100 mg/1; BRIVARACETAM 25 mg/1; BRIVARACETAM 50 mg/1; BRIVARACETAM 75 mg/1; CLORAZEPATE DIPOTASSIUM 15 mg/1; TRIAZOLAM .25 mg/1; BRIVARACETAM 10 mg/1; OXYMORPHONE HYDROCHLORIDE 5 mg/1; ARMODAFINIL 200 mg/1; ARMODAFINIL 50 mg/1; LEVORPHANOL TARTRATE 2 mg/1; OXYMORPHONE HYDROCHLORIDE 10 mg/1; CHLORDIAZEPOXIDE HYDROCHLORIDE 10 mg/1; CLORAZEPATE DIPOTASSIUM 7.5 mg/1; TAPENTADOL HYDROCHLORIDE 100 mg/1; TAPENTADOL HYDROCHLORIDE 50 mg/1; ZALEPLON 5 mg/1; BENZPHETAMINE HYDROCHLORIDE 50 mg/1; CLORAZEPATE DIPOTASSIUM 3.75 mg/1; OXAZEPAM 15 mg/1; PERAMPANEL 10 mg/1; PERAMPANEL 12 mg/1; PERAMPANEL 2 mg/1; PERAMPANEL 4 mg/1; PERAMPANEL 6 mg/1; PERAMPANEL 8 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 300 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1; OXAZEPAM 10 mg/1; OXAZEPAM 30 mg/1; TAPENTADOL HYDROCHLORIDE 75 mg/1; BUTALBITAL 50 mg/1 + ASPIRIN 325 mg/1 + CAFFEINE 40 mg/1; CHLORDIAZEPOXIDE HYDROCHLORIDE 5 mg/1; DRONABINOL 2.5 mg/1; DRONABINOL 5 mg/1; FEXOFENADINE HYDROCHLORIDE 180 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 240 mg/1; PHENTERMINE HYDROCHLORIDE 11.25 mg/1 + TOPIRAMATE 69 mg/1; PHENTERMINE HYDROCHLORIDE 15 mg/1 + TOPIRAMATE 92 mg/1; PHENTERMINE HYDROCHLORIDE 3.75 mg/1 + TOPIRAMATE 23 mg/1; PHENTERMINE HYDROCHLORIDE 7.5 mg/1 + TOPIRAMATE 46 mg/1; PHENTERMINE HYDROCHLORIDE 8 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; TRIAZOLAM .125 mg/1; ACETAMINOPHEN 300 mg/1 + CAFFEINE 40 mg/1 + BUTALBITAL 50 mg/1; DRONABINOL 10 mg/1; EPHEDRINE SULFATE 25 mg/1; ESTAZOLAM 1 mg/1; ESTAZOLAM 2 mg/1; MEPROBAMATE 200 mg/1; MEPROBAMATE 400 mg/1; METHYLTESTOSTERONE 10 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1 + TRIPROLIDINE HYDROCHLORIDE 2.5 mg/1; ACETAMINOPHEN 300 mg/1 + BUTALBITAL 50 mg/1; BUTALBITAL 25 mg/1 + ACETAMINOPHEN 325 mg/1; CHLORPHENIRAMINE MALEATE 4 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; DIFENOXIN HYDROCHLORIDE 1 mg/1 + ATROPINE SULFATE .025 mg/1; EPHEDRINE HYDROCHLORIDE 12.5 mg/1; LEMBOREXANT 5 mg/1; LEVORPHANOL TARTRATE 3 mg/1; MEPERIDINE HYDROCHLORIDE 50 mg/1; OXYMORPHONE HYDROCHLORIDE 15 mg/1; OXYMORPHONE HYDROCHLORIDE 20 mg/1; OXYMORPHONE HYDROCHLORIDE 30 mg/1; OXYMORPHONE HYDROCHLORIDE 40 mg/1; OXYMORPHONE HYDROCHLORIDE 7.5 mg/1; PENTAZOCINE HYDROCHLORIDE 50 mg/1 + NALOXONE HYDROCHLORIDE .5 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 240 mg/1; TAPENTADOL HYDROCHLORIDE 150 mg/1; TAPENTADOL HYDROCHLORIDE 200 mg/1; TAPENTADOL HYDROCHLORIDE 250 mg/1; ACETAMINOPHEN 320.5 mg/1 + CAFFEINE 30 mg/1 + DIHYDROCODEINE BITARTRATE 16 mg/1; ACETAMINOPHEN 325 mg/1 + BUTALBITAL 25 mg/1; ACETAMINOPHEN 325 mg/1 + BUTALBITAL 50 mg/1; ACETAMINOPHEN 325 mg/1 + BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1; ACETAMINOPHEN 325 mg/1 + DEXTROMETHORPHAN HYDROBROMIDE 10 mg/1 + GUAIFENESIN 200 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; BENZHYDROCODONE HYDROCHLORIDE 4.08 mg/1 + ACETAMINOPHEN 325 mg/1; BENZHYDROCODONE HYDROCHLORIDE 6.12 mg/1 + ACETAMINOPHEN 325 mg/1; BENZHYDROCODONE HYDROCHLORIDE 8.16 mg/1 + ACETAMINOPHEN 325 mg/1; BUTALBITAL 50 mg/1 + ASPIRIN 500 mg/1 + CAFFEINE 40 mg/1; BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1 + ACETAMINOPHEN 325 mg/1; CENOBAMATE 100 mg/1; CENOBAMATE 12.5 mg/1; CENOBAMATE 150 mg/1; CENOBAMATE 200 mg/1; CENOBAMATE 25 mg/1; CENOBAMATE 50 mg/1; CENTANAFADINE HYDROCHLORIDE 140 mg/1; CENTANAFADINE HYDROCHLORIDE 210 mg/1; CENTANAFADINE HYDROCHLORIDE 280 mg/1; CHASTE TREE FRUIT 6 [hp_X]/1 + AMBERGRIS 6 [hp_X]/1 + ESTRADIOL 6 [hp_X]/1 + LEVODOPA 6 [hp_X]/1 + MELATONIN 6 [hp_X]/1 + PETROSELINUM CRISPUM WHOLE 6 [hp_X]/1 + ADENOSINE TRIPHOSPHATE DISODIUM 8 [hp_X]/1 + ALPHA LIPOIC ACID 8 [hp_X]/1 + NADIDE 8 [hp_X]/1 + PANTOTHENIC ACID 8 [hp_X]/1 + LACTIC ACID, L- 8 [hp_X]/1 + UBIDECARENONE 8 [hp_X]/1 + BARIUM CARBONATE 8 [hp_X]/1 + CONIUM MACULATUM FLOWERING TOP 8 [hp_X]/1 + SELENIUM 8 [hp_X]/1 + ESTRONE 8 [hp_X]/1 + TESTOSTERONE 8 [hp_X]/1 + SUS SCROFA UMBILICAL CORD 30 [hp_X]/1 + SUS SCROFA ADRENAL GLAND 30 [hp_X]/1 + PORK LIVER 30 [hp_X]/1 + SUS SCROFA HYPOTHALAMUS 30 [hp_X]/1 + SUS SCROFA LYMPH 30 [hp_X]/1 + SUS SCROFA BONE MARROW 30 [hp_X]/1 + SUS SCROFA OVARY 30 [hp_X]/1 + SUS SCROFA TESTICLE 30 [hp_X]/1 + SUS SCROFA PANCREAS 30 [hp_X]/1 + SUS SCROFA SPLEEN 30 [hp_X]/1 + PROTEUS MORGANII 30 [hp_C]/1; CHASTE TREE FRUIT 6 [hp_X]/1 + AMBERGRIS 6 [hp_X]/1 + ESTRADIOL 6 [hp_X]/1 + LEVODOPA 6 [hp_X]/1 + MELATONIN 6 [hp_X]/1 + PETROSELINUM CRISPUM WHOLE 6 [hp_X]/1 + ADENOSINE TRIPHOSPHATE DISODIUM 8 [hp_X]/1 + ALPHA LIPOIC ACID 8 [hp_X]/1 + NADIDE 8 [hp_X]/1 + PANTOTHENIC ACID 8 [hp_X]/1 + LACTIC ACID, L- 8 [hp_X]/1 + UBIDECARENONE 8 [hp_X]/1 + BARIUM CARBONATE 8 [hp_X]/1 + CONIUM MACULATUM FLOWERING TOP 8 [hp_X]/1 + SELENIUM 8 [hp_X]/1 + ESTRONE 8 [hp_X]/1 + TESTOSTERONE 8 [hp_X]/1 + SUS SCROFA UMBILICAL CORD 30 [hp_X]/1 + SUS SCROFA ADRENAL GLAND 30 [hp_X]/1 + PORK LIVER 30 [hp_X]/1 + SUS SCROFA HYPOTHALAMUS 30 [hp_X]/1 + SUS SCROFA LYMPH 30 [hp_X]/1 + SUS SCROFA BONE MARROW 30 [hp_X]/1 + SUS SCROFA OVARY 30 [hp_X]/1 + SUS SCROFA TESTICLE 30 [hp_X]/1 + SUS SCROFA PANCREAS 30 [hp_X]/1 + SUS SCROFA SPLEEN 30 [hp_X]/1 + SOMATROPIN 30 [hp_X]/1 + PROTEUS MORGANII 30 [hp_C]/1; CHLORCYCLIZINE HYDROCHLORIDE 25 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; CHLORDIAZEPOXIDE 10 mg/1 + AMITRIPTYLINE HYDROCHLORIDE 27.98 mg/1; CHLORDIAZEPOXIDE 5 mg/1 + AMITRIPTYLINE HYDROCHLORIDE 14 mg/1; CHLORPHENIRAMINE MALEATE 2 mg/1 + IBUPROFEN 200 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; CLOBAZAM 5 mg/1; CLORAZEPATE DIPOTASSIUM 15 mg/mg; CLORAZEPATE DIPOTASSIUM 3.75 mg/mg; CLORAZEPATE DIPOTASSIUM 7.5 mg/mg; DARIDOREXANT 25 mg/1; DARIDOREXANT 50 mg/1; DESLORATADINE 2.5 mg/1 + PSEUDOEPHEDRINE SULFATE 120 mg/1; DEXBROMPHENIRAMINE MALEATE 2 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; DEXTROMETHORPHAN HYDROBROMIDE 15 mg/1 + ACETAMINOPHEN 500 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; DEXTROMETHORPHAN HYDROBROMIDE 15 mg/1 + GUAIFENESIN 400 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; DOXYLAMINE SUCCINATE 6.25 mg/1 + ACETAMINOPHEN 500 mg/1 + DEXTROMETHORPHAN HYDROBROMIDE 15 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; ELUXADOLINE 100 mg/1; ELUXADOLINE 75 mg/1; FLURAZEPAM HYDROCHLORIDE 15 mg/1; FLURAZEPAM HYDROCHLORIDE 30 mg/1; GUAIFENESIN 380 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; GUAIFENESIN 400 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 40 mg/1; LASMIDITAN 100 mg/1; LASMIDITAN 50 mg/1; LEMBOREXANT 10 mg/1; MEPERIDINE HYDROCHLORIDE 100 mg/1; METHYLTESTOSTERONE 1.25 mg/1 + ESTROGENS, ESTERIFIED .625 mg/1; OVEPOREXTON .5 mg/1; OVEPOREXTON 1 mg/1; OVEPOREXTON 2 mg/1; PENTAZOCINE 50 mg/1 + NALOXONE HYDROCHLORIDE .5 mg/1; PHENDIMETRAZINE TARTRATE 105 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1 + NAPROXEN SODIUM 220 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1 + ACETAMINOPHEN 500 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1 + ACETAMINOPHEN 325 mg/1 + DEXTROMETHORPHAN HYDROBROMIDE 20 mg/1 + GUAIFENESIN 200 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1 + DEXBROMPHENIRAMINE MALEATE 2 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1 + GUAIFENESIN 380 mg/1 + DEXTROMETHORPHAN HYDROBROMIDE 20 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1 + PYRILAMINE MALEATE 30 mg/1; PSEUDOEPHEDRINE SULFATE 240 mg/1 + LORATADINE 10 mg/1; QUAZEPAM 15 mg/1; SOLRIAMFETOL 150 mg/1; SOLRIAMFETOL 75 mg/1; SUVOREXANT 10 mg/1; SUVOREXANT 15 mg/1; SUVOREXANT 20 mg/1; SUVOREXANT 5 mg/1; TESTOSTERONE 30 [hp_X]/1; TESTOSTERONE UNDECANOATE 112.5 mg/1; TESTOSTERONE UNDECANOATE 150 mg/1; TESTOSTERONE UNDECANOATE 158 mg/1; TESTOSTERONE UNDECANOATE 198 mg/1; TESTOSTERONE UNDECANOATE 200 mg/1; TESTOSTERONE UNDECANOATE 237 mg/1; TESTOSTERONE UNDECANOATE 50 mg/1; ZURANOLONE 20 mg/1; ZURANOLONE 25 mg/1; ZURANOLONE 30 mg/1.
- Strengths with photograph coverage: BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1 + CAFFEINE 40 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 30 mg/1; PSEUDOEPHEDRINE HYDROCHLORIDE 120 mg/1; GUAIFENESIN 600 mg/1 + PSEUDOEPHEDRINE HYDROCHLORIDE 60 mg/1; MODAFINIL 200 mg/1; ESZOPICLONE 3 mg/1; TEMAZEPAM 30 mg/1; LACOSAMIDE 100 mg/1; TEMAZEPAM 15 mg/1; LACOSAMIDE 50 mg/1; LORATADINE 10 mg/1 + PSEUDOEPHEDRINE SULFATE 240 mg/1; LACOSAMIDE 200 mg/1; ESZOPICLONE 1 mg/1; LACOSAMIDE 150 mg/1; DIPHENOXYLATE HYDROCHLORIDE 2.5 mg/1 + ATROPINE SULFATE .025 mg/1; MODAFINIL 100 mg/1; TEMAZEPAM 7.5 mg/1; ZALEPLON 10 mg/1; ESTROGENS, ESTERIFIED 1.25 mg/1 + METHYLTESTOSTERONE 2.5 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 300 mg/1 + CAFFEINE 40 mg/1; CLOBAZAM 10 mg/1; CLOBAZAM 20 mg/1; TEMAZEPAM 22.5 mg/1; CLORAZEPATE DIPOTASSIUM 15 mg/1; TRIAZOLAM .25 mg/1; CLORAZEPATE DIPOTASSIUM 7.5 mg/1; ZALEPLON 5 mg/1; CLORAZEPATE DIPOTASSIUM 3.75 mg/1; OXAZEPAM 15 mg/1; BUTALBITAL 50 mg/1 + ACETAMINOPHEN 325 mg/1; OXAZEPAM 10 mg/1; OXAZEPAM 30 mg/1; BUTALBITAL 50 mg/1 + ASPIRIN 325 mg/1 + CAFFEINE 40 mg/1; TRIAZOLAM .125 mg/1; ESTAZOLAM 1 mg/1; ESTAZOLAM 2 mg/1; METHYLTESTOSTERONE 10 mg/1; PENTAZOCINE HYDROCHLORIDE 50 mg/1 + NALOXONE HYDROCHLORIDE .5 mg/1; ACETAMINOPHEN 325 mg/1 + BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1; BUTALBITAL 50 mg/1 + CAFFEINE 40 mg/1 + ACETAMINOPHEN 325 mg/1; CHLORDIAZEPOXIDE 10 mg/1 + AMITRIPTYLINE HYDROCHLORIDE 27.98 mg/1; CHLORDIAZEPOXIDE 5 mg/1 + AMITRIPTYLINE HYDROCHLORIDE 14 mg/1.
- Labelers with coverage (top): Bryant Ranch Prepack (12/124); Proficient Rx LP (4/41); A-S Medication Solutions (4/39); PD-Rx Pharmaceuticals, Inc. (2/29); Major Pharmaceuticals (3/22); Aphena Pharma Solutions - Tennessee, LLC (6/20); Preferred Pharmaceuticals Inc. (1/20); REMEDYREPACK INC. (2/20); Sun Pharmaceutical Industries, Inc. (3/19); Amneal Pharmaceuticals of New York LLC (1/17); NuCare Pharmaceuticals,Inc. (2/16); Ascend Laboratories, LLC (1/15).
- Dosage forms: TABLET (40 photos / 471 records); TABLET, FILM COATED (12 photos / 329 records); CAPSULE (33 photos / 276 records); TABLET, FILM COATED, EXTENDED RELEASE (2 photos / 130 records); TABLET, EXTENDED RELEASE (4 photos / 94 records); TABLET, MULTILAYER, EXTENDED RELEASE (0 photos / 21 records); CAPSULE, EXTENDED RELEASE (0 photos / 19 records); CAPSULE, LIQUID FILLED (0 photos / 15 records); TABLET, COATED (0 photos / 14 records); CAPSULE, GELATIN COATED (6 photos / 10 records); TABLET, SUGAR COATED (0 photos / 3 records).
- Unique imprints: 560; with photograph coverage: 45 (8.04%).
- Federal schedule: CII (68); CIII (202); CIV (615); CV (198); Not verified/not scheduled (299). Kansas schedule: CII (68); CIII (199); CIV (612); CV (497); Not verified/not scheduled (6).
- Photograph source: github_nlm_pillbox: 97; archive/source date: 2020-08; NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02; verified: 2027-01-02.

## Notes and limits

- Coverage percentages in medication rows use searchable oral tablet/capsule records as the denominator; all-form counts are retained so patches, liquids, injections and other out-of-scope forms are not presented as missing tablet photographs.
- Federal schedule and Kansas schedule are reported separately from the dataset fields federalSchedule/federalScheduleStatus and kansasSchedule/kansasScheduleStatus. “Not verified/not scheduled” means no verified match in the published dataset, not a legal determination.
- The published 48,514-record Pill Identifier dataset contains only oral dosage forms (tablets, capsules, pills and 825 searchable lozenges). Patches, liquids, injections, transdermal systems and other non-oral-solid forms are not present in this dataset and are not counted as missing tablet photographs. Fentanyl has zero matching records in this oral-solid dataset.
- Individual medication rows with zero records mean the medication class is absent from the published oral-solid dataset (for example pharmaceutical fentanyl products); they are not evidence of a missing tablet coverage gap.
- Kansas-controlled substances include federal scheduled products because Kansas adopts federal schedules plus state additions; schedule categories overlap and are therefore not additive.
- No law-enforcement encounter-frequency claims are made. No official Kansas-specific encounter-frequency dataset is bundled with CopHub; prioritization here follows the requested medication list and verified controlled-substance schedules only.
- All approved NLM photographs are historical reference images from the NLM Pillbox 2020-08 final archive (capture dates not recorded); current appearance may differ. Verified_current_product means the current published record still matches the archived NDC and characteristics; verified_historical_product means the record is historical/discontinued. It does not prove the historical photo shows medication currently in circulation.
