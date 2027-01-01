# CopHub Smart Lookup Accuracy, Guidance & Focus Styling — Completion Report

Date: 2027-01-01
Branch: `statewide-expansion`
Rollback tag: `pre-smart-lookup-6f98193` (baseline `6f98193`)
Implementation commit: `eff3bb046cf487c96ab7e4b6fd0b00f32b034e7d` (`feat(smart-lookup): improve deterministic legal search accuracy and statute guidance`)
Report commit: follow-up docs commit (see `git log`)

## 1. Confirmed root causes

1. **“fail to use headlights” missed K.S.A. 8-1703.** The old engine matched only `headlight` for 8-1703, dropped `use` as a stopword, and had no concept aligning failure-to-use/driving-without-lights/wiper/visibility language with 8-1703. Because 8-1703 matched one of three query concepts, it failed `minCoverage`; 8-1725 matched both `fail` and `headlight`. The official statute caption was also excluded from document concept matching, and exact reference citations/captions were not indexed or fast-pathed consistently.
2. **Duplicate blue search border.** `app/brand.css` had a global `:focus-visible { outline: 2px solid var(--accent) }` applying to `.search-input` while `.search-bar:focus-within` added a rounded border and focus ring to the parent. Both rendered at once (confirmed on the pre-deploy beta: input `outline: 2px solid`, parent border + 3px ring). Dark mode also kept the default dark border because of a higher-specificity dark rule.
3. **Generic Required Elements placeholders.** Offense cards rendered `elements` values such as “Establish: driving without lights when required” and generic report advice, which read like statutory elements but were not source-derived. Official text existed only in a collapsed source panel for cards that had statutes, and one statute (`21-5705a`) had no searchable card at all.
4. **Additional accuracy gaps.** Exact title queries could rank a shorter caption ahead; controlled terminology did not cover several conduct/intent distinctions (license versus limits/season/safety, open container versus public drinking, phone use versus school-zone provisions, shoplifting/theft wording); reference citations were not exact-match-prioritized; relevant laws outside a restricted My Profile scope had no suggestion path.
5. **Offline precache gap.** The new deterministic runtime module `smart/terminology.mjs` needed to be listed in the service-worker precache so a first online visit is fully self-contained offline.

## 2. Changes implemented

### Deterministic Smart Lookup engine (local/offline, no external AI/LLM/paid search)
- `lib/smart/terminology.mjs` (new): structured legal terminology dictionary across traffic, wildlife, boating, alcohol, procedure, criminal, parks, and search/seizure categories; concept definitions, query/doc phrases, regexes, concept exclusions, and controlled synonym aliases. No external services or models were added.
- `lib/smart/lexicon.mjs`: added/refined headlight/high-beam/defect, DUI/BUI, no-license/suspended-license, phone driving, assault/battery/vandalism/trespass/theft, expired tag, open-container, disorderly, and non-legal informativeness patterns; version bumped to 11.
- `lib/smart/engine.mjs`:
  - Merges structured terminology concepts/synonyms and applies `CONCEPT_EXCLUSIONS`/curated exclusions for conduct distinctions.
  - Indexes official statute captions and reference citations; adds exact reference-citation fast path (K.A.R., KDWP, federal, unique citations).
  - Exact official title/caption qualification and ranking; exact citations retain highest priority.
  - Adds per-concept document boosts for authoritative topic headings and scoped exclusions (school-zone phone provisions only in zone context; public-drinking provisions not outranking vehicle open-container when driving context is present).
  - Adds `outsideScope` results when a scoped My Profile search has relevant hits outside the saved profile; never mutates scope.
  - Corrected space-separated KSA citation parsing (`KSA 8 1556a`, `KSA 21 3764(d)`, etc.).
- `scripts/smart/build-index.mjs`: indexes official-only statutes not represented by curated cards (`21-5705a` currently; `officialOnlyCount: 1`), adds terminology/lexicon metadata, verifies unique document IDs, every official statute has a searchable doc, every reference has a doc, and no active statute entry is empty before atomic replacement.
- `lib/search.ts`: maps official-only statute docs to fallback `Offense` cards so UI result IDs resolve; curated cards are not duplicated.
- `public/smart-index.json` rebuilt: 2,166 docs (2,165 previously), 512 statutes, 1,610 references, 6,867 KB, dataVersion `4a3f7fd51959a913`, terminology version 4. Deterministic runtime copied to `public/smart/` and the new module was added to `public/sw.js` precache.

### Required Elements / statute guidance
- `data/statute-guides.json` (new): 17 source-supported statute guides (`8-1703`, `8-1725`, `8-1705`, `8-1567`, `8-262`, `8-235`, `40-3104`, `8-1528`, `8-1508`, `8-1558`, `8-2503`, `21-5801`, `21-5413`, `21-5412`, `21-5415`, `21-5808`, `21-5813`) with official captions aligned to `data/statutes.json`, requirements, exceptions/limitations, documentation considerations, and related laws (related codes are verified as present in local statute data or cited in the official statute text).
- `app/page.tsx`: replaced “Required elements” with **Statutory Requirements**, **Exceptions and Limitations**, **Documentation Considerations**, and **Related Laws**, shown with a source/limitations note (“Source-supported summary derived from the official Kansas statute text… not independent legal advice”). If no guide exists, the card shows a “reviewed statutory summary is unavailable” note and keeps the official statute text in the expandable source panel. No claim of independent human legal review is made.
- K.S.A. 8-1703 guide explicitly distinguishes warning-only enforcement under subsection (c) for continuous wiper-use violations under subsection (a)(3).

### Search focus styling and form audit
- `app/brand.css`: scoped single focus indicator to `.search-bar:focus-within` (including dark-theme specificity); removed inner `.search-input` outline/box shadow on focus and focus-visible without disabling the global `:focus-visible` rule; preserved input font size/appearance/keyboard behavior. Removed duplicate outline handling for `.admin-input`/`.account-input`/account forms while keeping their single ring.
- `app/globals.css`: added explicit single focus styles for `.cit-field`, `.cit-search-input`, `.cal-input`, and `.cal-search`, plus `.cal-search-wrap:focus-within` ring for the composite calendar search (so the inner input can remain outline-free while retaining visible focus).

### Scoped-profile suggestion UI
- `app/page.tsx`: carries engine `outsideScope` results into smart context and shows a “Possibly relevant law outside My Profile (your saved profile was not changed)” status block with up to 3 cards and a **Search All Laws for this query** button. Clicking applies the one-search All Laws override only; the saved Legal Database profile in localStorage is unchanged.

### Evaluation, regression, CI
- `scripts/smart/eval-dataset.mjs`: source-validated evaluation generator.
- `scripts/smart/eval.mjs`: main + held-out evaluation runner with category breakdown, critical 10/10 8-1703 gate, exact-citation gate, false-positive/duplicate checks, latency, and CI exit gate (`top1 >= 95%`, `top5 >= 98%`, exact citation `100%`, critical headlights `10/10`).
- `scripts/smart/eval-heldout-final.mjs`: post-tuning cold held-out generator/runner retained for transparent reporting (not tuned into CI gate).
- `scripts/smart/test.mjs`: permanent headlight regression (8-1703/8-1725/8-1705), conduct distinction checks, index integrity (512 statutes, every reference indexed, no duplicate IDs), structured terminology/guide checks, statute-guide source checks, focus-styling regression, and outside-profile suggestion check.
- `package.json`: added `smart:eval`; `.github/workflows/cloudflare-beta.yml`: runs `node scripts/smart/eval.mjs` in the build regression step and includes guide/search metadata in path triggers.

## 3. Evaluation dataset and results

### Dataset composition and validation status
- Main source-validated set: **2,848 scenarios** (2,817 unambiguous/scorable; 26 no-match; 5 ambiguous): 24 exact, 5 subsection, 21 natural, 19 abbreviation, 16 misspelling, 29 paraphrase, 45 distinct, 40 statewide, 3 references, 17 no-match, 5 negated, 29 headlights, 8 license, 4 impaired, 4 insurance, 26 traffic, 3 seatbelt, 5 theft, 10 violent, 7 property, 18 wildlife, 7 boating, 5 alcohol, 13 criminal, 1 procedure, 2 negative, 5 ambiguous, 510 exact-citation-all, 465 exact-title-all, 1,474 exact-reference-citation, 28 exact-federal-citation.
- Separate held-out set: **233 scenarios** (171 alternate citations, 11 headlights, 10 traffic, 6 license, 3 impaired, 2 seatbelt, 13 criminal, 4 wildlife, 4 boating, 4 negative, 5 ambiguous; 224 unambiguous/scorable).
- Post-tuning cold held-out suite: **305 new scenarios** (171 alternate citations, 50 reference citation variants, 20 plain-language, 60 partial captions, 4 non-legal negatives), created after tuning and run once for reporting; 301 scorable.
- Expectations are **source-validated against the bundled official data** (citation/title/reference existence and mapping) and generated/authorship-checked; they are **not** a substitute for independent human/attorney legal review. During baseline correction we fixed factual expectation errors identified in the test authoring (e.g., `8-1557` for unsafe speed for conditions, `8-1523` for following too closely, `21-6203` disorderly conduct, `21-5229` resisting/obstructing, `21-5915` failure to appear, `32-1131` boating under the influence, and acceptable official/local equivalents where both legally answer the question). Authoritative docs such as KDWP topic pages remain accepted alternatives only where justified by the source; the 8-1703 target is never accepted as “any related doc”.

### Baseline vs after (main 2,848-scenario set)

| Metric | Baseline (`6f98193`) | After (`eff3bb0`) |
|---|---:|---:|
| Top-1 unambiguous | 1,445/2,816 (51.3%) | **2,817/2,817 (100.0%)** |
| Top-3 | 1,473/2,816 (52.3%) | **2,817/2,817 (100.0%)** |
| Top-5 recall | 1,490/2,816 (52.9%) | **2,817/2,817 (100.0%)** |
| MRR | 0.5203 | **1.0000** |
| Exact citation | 749/2,039 (36.7%) | **2,039/2,039 (100.0%)** |
| Headlights category | 18/29 (62.1%) | **29/29 (100.0%)** |
| No-match false positives | 0/26 | **0/26** |
| No-match false negatives | 1,294 | **0** |
| Duplicate-result queries | 0 | **0** |
| Mean latency | 5.81 ms | **2.05 ms** |
| p95 latency | 21.41 ms | **9.54 ms** |
| Critical 8-1703 gate | 4/10 | **10/10** |

### Held-out results
- Original held-out 233 scenarios: baseline 199/224 (88.8%) Top-1; after **224/224 (100.0%) Top-1, 224/224 (100.0%) Top-5, MRR 1.0000**, no-match FP 0/4, 0 duplicates.
- Cold post-tuning held-out 305 scenarios (run once for reporting, not used to tune the lexicon/engine): **Top-1 292/301 (97.0%), Top-5 297/301 (98.7%), MRR 0.9762**; categories: alternate citations 171/171, reference variants 50/50, non-legal negatives 4/4, partial captions 57/60, plain language 14/20.
- The 9 cold held-out misses were reported as-is: 6 plain-language phrasings that returned a related/neighbor provision rather than the target (e.g., “took store merchandise intending never to pay” returned theft-detection-device/theft-of-lost-property neighbors instead of 21-5801; “person drove without ever getting a driver license” returned 8-262 before 8-235; “placed victim in reasonable fear of immediate harm” returned a protective-order/weapon neighbor; “defaced another person vehicle without consent” returned firearm defacement/vehicle identity neighbors; two wildlife/boating queries returned KDWP web summary neighbors ahead of the specific section/regulation), and 3 generic partial captions (“Official traffic-control devices”, “Rules and regulations”, “Retailer's license”) that matched more specific captions. These are genuine remaining natural-language/ranking limitations, not hidden; the main and original held-out targets are met.

### Legacy benchmark (180-case suite and unseen paraphrase)
- Existing 202-case main suite: **200/202 (99.0%) Top-1 / 200/202 Top-5** (unchanged).
- Unseen paraphrase challenge (23 cases, not tuned into lexicon): baseline Smart 13/23 (56.5%) Top-1, 15/23 (65.2%) Top-5 → after **15/23 (65.2%) Top-1, 17/23 (73.9%) Top-5**.
- Exact citations in legacy suite: **27/27 (100.0%)**.
- Warm latency on identical query mix: baseline mean 1.975 ms / p95 6.062 ms → after mean **1.993 ms** / p95 **6.051 ms** (conventional baseline on same mix 9.436 ms mean). Cold engine build: baseline 932.9 ms → after 987.9 ms; index 6,866 KB / 2,165 docs → **6,867 KB / 2,166 docs** (+1 KB); Smart runtime 95 KB → 107 KB; Node heap 114 MB → 102 MB. No meaningful performance regression (≈+0.02 ms mean; +1 KB index).

## 4. Local verification

All commands run in the repository with Node 26 / existing dependencies, without modifying auth/admin/invitation/resend code:

- `node scripts/smart/test.mjs`: **226/226** regression cases; **25/25** synthetic/date checks (includes permanent 8-1703/8-1725/8-1705, conduct distinctions, 512-statute index completeness, guide checks, focus CSS regression, profile suggestion).
- `node scripts/smart/eval.mjs`: exit **0**; main 2,817/2,817 Top-1, 2,039/2,039 exact citation, held-out 224/224, critical headlights 10/10.
- `node scripts/smart/eval-heldout-final.mjs`: reported above (97.0% Top-1 / 98.7% Top-5).
- `node scripts/smart/benchmark.mjs`: reported above.
- `node node_modules/typescript/bin/tsc --noEmit --skipLibCheck`: exit 0.
- `node scripts/audit-security.mjs`: SECURITY AUDIT OK (index 2,166 docs/512 statutes/1,610 references; 296 build files; no camera/mic/AI/analytics code, no external parser endpoints, no unapproved model assets, environment isolation intact).
- `node scripts/test-news-fixtures.mjs`: all checks passed.
- `node scripts/infra/test-core.cjs`: **49 PASS / 0 FAIL**.
- `node scripts/legal/test-legal.mjs`: **18 PASS / 0 FAIL**.
- `node scripts/sync/verify.mjs`: VERIFY OK (512 statutes, 1,610 references, KSA/KAR inventory reconciled).
- Custom browser harness `%TEMP%\opencode\selftest\smart-lookup-ui.cjs`: **44/44 PASS** across Chromium and WebKit, light/dark. Verified focused `.search-input` has `outline: none`, `box-shadow: none` and the parent `.search-bar` has one accent border + 3px ring (including dark theme); “fail to use headlights” ranks 8-1703 first; 8-1703/8-1567 show the four new guide sections; 21-5706 shows the unavailable-summary note plus official statute text; 8-1749a renders from official-only indexing; restricted-profile suggestion shows 8-1703 separately and Search All Laws reveals it without changing localStorage.
- Custom offline/PWA harness `%TEMP%\opencode\selftest\smart-lookup-offline.cjs`: **9/9 PASS**. Verified service worker precached `smart-index.json` and controls the page; offline reopen loads My Profile shell; offline “fail to use headlights” returns 8-1703 with guide; offline natural `theft of property`; offline All Laws switch; offline official-only `8-1749a`; Cheat Sheet; no page errors.
- Focus audit for other forms was completed in source (`cit-field`, `cit-search-input`, `cal-input`, `cal-search`/`cal-search-wrap`, admin/account inputs) and covered by the permanent CSS regression; no global `:focus-visible` disabling was introduced.

## 5. Deployment and live beta verification

- GitHub Actions workflow: **CopHub Beta (Cloudflare Pages + R2)** run **53150114519** (push, branch `statewide-expansion`, commit `eff3bb046cf487c96ab7e4b6fd0b00f32b034e7d`) — **success** (build 52s, deploy 26s).
- Workflow URL: `https://github.com/idlerope641/KSA-Lookup/actions/runs/53150114519`
- Deployment URL: `https://57a3b790.cophub-beta.pages.dev`; custom domain: `https://beta.cophub.app`.
- Live build verified: **`218efa265fc0`**, app version `2.1.0`, beta true, builtAt `2027-01-01T14:14:10.837Z`.
- Workflow regression logs show: 226/226 smart tests, 25/25 synthetic checks, main 2,817/2,817 Top-1, 2,039/2,039 exact citation, held-out 224/224, critical 8-1703 10/10.
- Live beta browser harness `%TEMP%\opencode\selftest\smart-lookup-live.cjs`: **44/44 PASS** on `https://beta.cophub.app` across Chromium/WebKit and light/dark, including focused-ring computed styles, 8-1703 headlight ranking/guide sections, 8-1567 guide, 21-5706 official-text fallback, 8-1749a official-only result, no page errors, and outside-profile suggestion/Search All override with unchanged saved profile for both engines.
- Live query sweep `%TEMP%\opencode\selftest\smart-lookup-live-queries.txt` verified live `8-1703` for all 10 critical variants, `8-1725` for “failure to dim headlights”, `8-1705` for “defective headlamps” and “inoperative headlamp”; `fishing without a license` → KDWP Fishing Regulations Part 9; `boating under the influence` → 32-1131; `no personal flotation device` → K.A.R. 115-30-3. Live `/smart/terminology.mjs` returned 200.
- Marketing site `https://cophub.app` was not deployed or modified; returned HTTP 200 at check time. Only Cloudflare beta was updated.
- **No synthetic QA rows/data were created this cycle** (no Supabase writes, no emails sent, no invitation/account changes); owner account/MFA and existing backend data were not touched.

## 6. Screenshots (temporary test artifacts, not committed)

Directory: `%TEMP%\opencode\selftest\smart-lookup\`

- Before (live build `c083e0b840af`): `before-chromium-light.png`, `before-chromium-dark.png`, `before-webkit-light.png`, `before-webkit-dark.png` — show the pre-fix double focus outline/border.
- After (local verified build and live build `218efa265fc0`): `after-focus-*`, `after-headlights-*`, `live-focus-*`, `live-headlights-*` (Chromium/WebKit, light/dark); `after-outside-suggestion-*`, `live-outside-suggestion-*` (Chromium/WebKit).
- Live screenshots match local after screenshots in computed focus styling and the new guide layout.

## 7. Costs

- **Added cost: $0.** No paid search API, LLM, embedding service, model asset, new database, or new cloud service was introduced. Search is deterministic ESM running locally/offline; only existing Cloudflare Pages, Supabase, and Resend infrastructure is used as before. The rebuilt index increases by 1 KB; no new runtime dependencies were added.

## 8. Rollback checkpoint

- Pre-change tag: **`pre-smart-lookup-6f98193`** pointing at commit `6f98193` (last known-good beta build `c083e0b840af` / `2.1.0`).
- Implementation to revert if needed: `eff3bb046cf487c96ab7e4b6fd0b00f32b034e7d`.
- Safe rollback path: revert `eff3bb0` (or reset a checkout to tag `pre-smart-lookup-6f98193`) and push/deploy through the existing beta workflow; or use Cloudflare Pages rollback to the prior deployment. Runtime data migrations were none; localStorage keys were not changed, so no user-data rollback is required.

## 9. Remaining physical-device tests (not possible in this environment)

Browser automation used desktop Chromium and WebKit emulation at a 412×915 mobile viewport (and the existing CI/browser checks), not physical devices. Remaining physical-device verification before declaring device-level sign-off:

1. **iPhone Safari + Home Screen PWA (light/dark):** native input appearance, 17px no-zoom behavior, keyboard accessory/Return-key dismissal, scroll restoration after keyboard hides, single focus ring with no double border, VoiceOver focus announcement (parent ring visible on focus), offline reopen after first online visit.
2. **Android Chrome + installed PWA (light/dark):** keyboard behavior, TalkBack focus indication, touch focus ring, offline first-visit precache and installed-app launch.
3. **Pro-authenticated device flows:** citation form `.cit-field`/`.cit-search-input`, calendar `.cal-input`/`.cal-search`, admin/account forms focus ring appearance on real mobile keyboards (CSS fixed and source-tested here; paid entitlement was not enabled in the local browser build).
4. **Existing protected operational flows:** saved citations/drafts/basket/favorites/calendar, department/fine profiles, sharing/provisioning, backups, legal sync, News, auth/admin/MFA/invitations/email/webhook/Resend, memberships/devices/offline entitlements/Free-Pro — code paths were not modified, CI regression/security gates passed, and live lookup/search verification passed; physical-device smoke of those existing flows is still recommended.

## 10. Honest limitations

- The evaluation sets are automated and source-validated against bundled official data; they are **not** independently human- or attorney-reviewed legal benchmarks. No human legal review is claimed for the statute guides or summaries; they are source-supported summaries of the official text and instruct users to verify current official law and applicable subsections.
- The cold post-tuning held-out suite has 9 reported misses (97.0% Top-1 / 98.7% Top-5); generic partial captions and some newly phrased plain-language situations still need future general terminology improvements. Results are reported without hiding failures.
- No physical iPhone/Android device testing was possible in this environment; only emulated Chromium/WebKit verification was performed.
