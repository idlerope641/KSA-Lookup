# Photograph Gap Diagnosis — Imprint 851 / Metronidazole 500 mg

Date: 2027-01-02

## Specific case

Requested characteristics: imprint `851`, White, Oval, 17 mm, Metronidazole 500 mg, original manufacturer Zydus Lifesciences, source NDC `72578-008`, additional NDC `68382-851`, FDA application ANDA206560, DailyMed label `0f108035-d2ab-49c1-9f8d-daae11f0efe0`.

Findings from the published dataset and official DailyMed SPL:

- CopHub has **NDC 72578-008** (`Viona Pharmaceuticals Inc`, metronidazole 500 mg, TABLET, imprint `851`, WHITE, OVAL, 17 mm, scoreValue 1, ANDA, current).
- DailyMed set `0f108035-d2ab-49c1-9f8d-daae11f0efe0` contains **3 media images** (`e83cf454-b1cf-4695-8cf4-1d0a16c915a9-01/02/03.jpg`); SPL v8 observationMedia descriptions are `figure`. The SPL author/manufacturer hierarchy shows Viona Pharmaceuticals Inc (Zydus Lifesciences Limited); there is **no `asEquivalentEntity` source NDC relationship** to `68382-851`.
- **NDC 68382-851 is absent from the published 48,514-record dataset**, and the DailyMed SPL has no reference to `68382-851`.
- The NLM Pillbox 2020 archive has **0 rows** for `72578-008` or `68382-851`; the only archive row with imprint `851` is unrelated (`0228-2851`, orange oval 12 mm guanfacine).
- No approved repackager/Spl-equivalent association exists for `72578-008`, and the record has no approved provider photograph.
- A reference photograph exists at the restricted commercial drugs.com page cited in the request; it was **not copied**.

**Exact reason CopHub lacks this photograph:** `licensing_restriction` — an actual medication photograph exists in DailyMed label media, but CopHub's DailyMed provider is intentionally locked off because per-image provenance and written reuse/display permission are unresolved. The DailyMed/SPL image is not a verified NLM-created public-domain work and is not in the approved NLM Pillbox archive.

## Same underlying problem across the dataset

From `data/pill-identifier/photo-appearance-coverage.json`:

- 48,103 searchable records; **18,385 unique physical pill appearances** (imprint + colors + shapes + size + scoring + dosage form).
- Appearances with an approved photograph: **1,976 / 18,385 = 10.75%**.
- Records with approved photograph: 6,235 / 48,103 = 12.96% (2,134 unique approved photographs + 4,101 shared repackaged associations).
- Uncovered records by reason: **39,763 licensing_restriction**, **2,105 failed/unverified association**.
- Uncovered appearances: 16,409 total; 16,189 primary licensing-restriction, 220 primary failed-association (60 also have a failed-association reason).
- The 72578-008 appearance group contains 10 records sharing `851 / WHITE / OVAL / 17 mm / score 1 / TABLET`; all 10 are uncovered.

## Systematic solution implemented

1. `scripts/pill/photos/report-appearance-coverage.mjs` measures coverage by **unique physical appearance**, classifies gaps into `missing_photograph`, `broken_link`, `disabled_provider`, `licensing_restriction`, `failed_association`, and diagnoses case 851 (`data/pill-identifier/photo-appearance-coverage.json`, `docs/pill-identifier/PHOTO-APPEARANCE-COVERAGE.md`).
2. Generates a searchable **missing photograph queue** (`public/pill-identifier/photos/missing-queue.json`, 16,409 appearance entries, priority scores favoring controlled substances, DailyMed media, failed associations, and administrator-reported NDCs).
3. Admin-only **missing/broken/restricted photograph reporting** in the Pill Photographs admin section, backed by additive Supabase RPCs/table (`202701020017_pill_photo_missing_reports.sql`): `admin_report_pill_photo_gap`, `admin_list_pill_photo_gaps`, `admin_update_pill_photo_gap` (all `is_admin()` gated, direct table access revoked, audit logged). Admin UI supports reason categories, status workflow (open/investigating/resolved/dismissed), search, resolution notes, and export of report priorities (`photo-missing-report-priorities.json`).
4. Automated discovery (`discover-repackaged.mjs`) now sorts candidates using the missing queue priority scores and any exported admin report priorities so previously uncovered/controlled/reported appearances are processed first.
5. Regression test covers case 851, DailyMed media count 3, missing `68382-851`, licensing-restriction reason, queue grouping/priority, admin report UI/RPC/SQL gates and appearance coverage metrics.
