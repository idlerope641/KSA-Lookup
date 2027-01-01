# Third-Party Legal Content, Open-Source & Asset Licensing Audit — CopHub LLC

**Status:** Observations from repository/package inspection; not legal advice. Attorney/owner must confirm conclusions and source terms before commercial launch. No third-party terms were bypassed; no claim is made that all government-hosted documents are unrestricted.

## 1. CopHub original/brand assets

| Asset/category | Source/location | Observed ownership/license status | Action/flags |
|---|---|---|---|
| App source code (`app/`, `lib/`, `scripts/`, `supabase/`, config) | CopHub repo | Repository has **no root `LICENSE` file**; ownership assumed CopHub LLC/owner, but contributor/contractor IP assignment not documented in repo | Owner/attorney: confirm ownership/assignments and whether any license should be added for repo; do not assume public repo code is automatically licensed for reuse |
| Branding: `public/icons/*` (shield/favicon/manifest/PWA), `marketing/assets/cophub-emblem.svg`, screenshots/gallery webp/png, social card | Created/approved in prior CopHub cycle per project history | Treated as CopHub original/brand assets; no third-party stock-site attribution/source file found | Owner: keep design source/assignment records; confirm no third-party mark in generated art |
| CopHub™ wordmark | App/marketing text | **™ used intentionally; no ® claim.** No federal/state trademark registration verified in this audit | Owner/attorney: trademark clearance/search and registration decision; do not use ® unless registration verified |
| Fonts | CSS uses system font stacks (`-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, Roboto, Helvetica, Arial, sans-serif; marketing/legal CSS same/serif Georgia for print) | **No bundled font files or `@font-face`/Google Fonts/Typekit** found | Low risk; system fonts governed by OS/browser licenses |
| Marketing screenshots/gallery | `marketing/assets/*.webp` etc | CopHub product UI captures/branding; no external stock/icon attribution files found | Confirm all captures created by owner/contractor |

## 2. Open-source software dependencies

### Direct dependencies (`package.json` + lockfile)

| Package | Version | License (package metadata) | Role | Notice/compliance observation |
|---|---|---|---|---|
| `next` | 16.5.3 | MIT | React framework/static export | Include copyright/license in notices; MIT notice |
| `react`, `react-dom` | 19.3.1 | MIT | UI runtime | MIT notice |
| `fuse.js` | 7.5.0 | Apache-2.0 | Local smart/fuzzy search | Apache-2.0 notice |
| `tesseract.js` + `@tesseract.js-data/eng` | 7.0.0 / 1.0.0 | Apache-2.0 / MIT (package metadata) | Local fine-schedule OCR | Vendored browser builds and `eng.traineddata.gz` under `public/vendor/tesseract/`; license copies added (`LICENSE.md`, existing bundle license files); **traineddata provenance/license** (Tesseract tessdata upstream) should be confirmed; MIT package metadata for data package noted |
| `pdfjs-dist` | 4.10.38 | Apache-2.0 | Local PDF parsing | Vendored `public/vendor/pdf/pdf.mjs`, worker; `LICENSE` copied to `public/vendor/pdf/` |
| `xlsx` (SheetJS) | 0.18.5 | Apache-2.0 (metadata; `public/vendor/xlsx/LICENSE` present) | Local Excel/CSV import | Apache-2.0 notice preserved; note npm-hosted 0.18.5 is older than vendor's current release channel — security/update review recommended separately |
| Tailwind CSS packages, TypeScript, ESLint, types | dev/build | MIT / Apache-2.0 | Build/dev only | Not shipped runtime; notices retained where applicable |
| `pdfjs-dist` / `tesseract` / `xlsx` vendored copies | see `public/vendor/` | Same licenses as above | Shipped local runtime | Required license files now present in vendor directories; see `THIRD_PARTY_NOTICES.md` |

### Transitive dependencies (lockfile summary)

`package-lock.json` contains **507** `node_modules/*` packages. License metadata present for all 507 (no `UNKNOWN` missing metadata): MIT 388; Apache-2.0 48; MPL-2.0 25; ISC 16; LGPL-3.0-or-later 10; BSD-2-Clause 7; Apache-2.0 AND LGPL-3.0-or-later 3; BlueOak-1.0.0 3; 0BSD 2; BSD-3-Clause 2; each 1 for Apache-2.0 AND LGPL-3.0-or-later AND MIT, CC-BY-4.0, CC0-1.0. Direct runtime shipped code is primarily MIT/Apache-2.0; the 25 MPL-2.0 and 10+ LGPL entries are primarily build/tooling transitive dependencies. **Attorney/licensing review:** confirm no GPL/AGPL introduced by future updates, retain notices/source offers if any LGPL/MPL code is distributed in built artifacts, and generate a full CycloneDX/SBOM-style notice file before commercial distribution. Automated license texts for every package are in `node_modules/*/LICENSE*` at build time; a generated complete dependency notice can be added before launch.

**No external CDN scripts, third-party embeds, analytics, ad networks or hosted fonts were found in app or marketing bundles.** Marketing `legal-page.js`/`legal-config.js` are CopHub-authored local assets; they call the CopHub Supabase public RPC.

## 3. Legal data sources & public-domain/copyright distinctions

| Source/content | Location/use | Observed source/access method | Legal/licensing assessment / flag |
|---|---|---|---|
| **Kansas Statutes (K.S.A.)** official text/titles/history/status | `data/statutes.json`, `data/ksa-full/*`, app search/lookup, R2 packages | Official Kansas Revisor of Statutes (`ksrevisor.gov` statutes/XML/resolver/inventory); server-side sync scripts | Government edicts/official statutory text are generally not copyrightable under U.S. government edicts doctrine (Georgia v. Public.Resource.Org); **confirm Kansas-specific terms/robots/automated-access policy and attribution**. No third-party editorial annotations knowingly ingested. Revisor site availability/terms not formally reviewed by counsel. |
| **Kansas Administrative Regulations (K.A.R.)** | `data/kar-full/*`, `data/kar-*.json`, R2 packages | Official Kansas Secretary of State public policy library (`rules.ks.gov/api/policy-library-public`), Revisor/SOS pages; SOS proposed/register pages | Same public-domain/edicts analysis; **current upstream returns HTTP 403/405 to sync scripts**; prior verified data preserved and flagged stale. **Do not bypass access controls/rate limits**; confirm source terms and whether official API access is permitted for automated commercial redistribution. |
| **Kansas Register / proposed regulations** | `data/kar-monitor.json`, News/regulatory updates | SOS/`rules.ks.gov` official pages/API | Same; verify current terms/availability; proposed items labeled not enforceable |
| **Kansas Legislature bills/actions/News** | `data/legislative-news.json`, `data/news.json`, app News | Official Kansas Legislature API/website | Official legislative data; confirm API terms/attribution; summaries/status classifications are CopHub-generated editorial labels and must remain clearly reference-only |
| **Kansas appellate case law metadata / CourtListener feed** | `data/case-law.json`, app case-law index, R2 packages | Official Kansas Judicial Branch decisions page returns HTTP 403 to sync; metadata preserved and supplemented via **Free Law Project CourtListener** published opinion search feed (`courtlistener.com/feed/search/`); courtlistener IDs/URLs and source labels included | **Flag:** CourtListener/Free Law Project terms, rate limits, API/feed usage and redistribution/commercial-use conditions were **not verified**; judicial opinions are generally not copyrightable, but headnotes/editorial summaries/site terms may be. Existing `summaryBasis` says official opinion excerpt from feed and not generated by CopHub. Must review CourtListener terms/attribution and official Kansas court terms before commercial launch; no bypass of kscourts.gov 403. |
| **Federal references (selected U.S. Code titles / C.F.R. parts)** | `data/federal.json`, app federal reference cards, R2 | `govinfo.gov` U.S. Code HTML + `ecfr.gov` API | U.S. federal government works generally public domain; confirm selected edition/effective dates; no third-party annotations; attribution/source links present |
| **KDWP (Kansas Department of Wildlife and Parks) publications, regulation summaries, seasons/fees/locations pages** | `data/kdwp*.json`, `data/kdwp-web.json`, app KDWP references/News, R2 | Official `ksoutdoors.gov` PDFs/web pages; server-side fetch; hashes/source URLs recorded; page freshness metadata shown | Government agency publications generally public domain/edicts, but **confirm agency terms, whether summaries include third-party copyrighted content, and redistribution constraints**; seasonal pages date/area-specific and stale-source flags preserved. Do not assume every government-hosted page is unrestricted. |
| **Department profiles, fines, ordinances, court presets** | User-supplied/imported local data; shared department profile files | Not downloaded from third parties by CopHub | User/agency responsibility; CopHub does not certify; UI warns verify accuracy and not to include confidential info |
| **CopHub legal documents (six drafts)** | `legal/documents/*` internal; Supabase drafts; review package | Owner-provided substantive text in current task | CopHub LLC drafts; not attorney-approved; no legal advice |

## 4. Required attribution and notices to preserve

- [x] Preserve official source links and effective-date/status indicators in app/R2 (existing behavior; legal disclaimer notice added to Lookup/detail views).
- [x] Copied Apache-2.0 `LICENSE` into `public/vendor/pdf/` and `public/vendor/tesseract/LICENSE.md`; existing `public/vendor/xlsx/LICENSE` and tesseract bundle license headers remain.
- [x] Added `legal-review/THIRD_PARTY_NOTICES.md` with direct dependency/vendor notice summary and source links.
- [ ] Before commercial launch: generate complete third-party notices for all distributed transitive packages and confirm traineddata/model licenses; review CourtListener/Free Law Project and Kansas official source terms with counsel.
- [ ] Preserve compilations/editorial summaries ownership distinctions; do not claim copyright in public-domain official law text, and do not copy third-party editorial notes without permission.

## 5. Findings requiring owner/counsel action

1. **CourtListener / Free Law Project terms and redistribution/commercial-use conditions are unverified** — flag before commercial launch; current beta uses feed metadata with source attribution and official-source-preservation fallback.
2. **Kansas official KAR API access currently returns 403/405** — no access-control bypass; prior verified data preserved/stale; confirm permitted access method/terms rather than circumventing.
3. **Government-hosted KDWP/Kansas court/Revisor content terms not formally reviewed** — public-domain/edicts likely for official text, but confirm terms/robots/automated access and whether any hosted summaries are third-party copyrighted.
4. **Root repo has no `LICENSE`/contributor assignment evidence** — confirm CopHub ownership/licensing and add notices as appropriate.
5. **Vendored `eng.traineddata.gz` license provenance** should be confirmed with upstream Tesseract/`tessdata_fast` license/attribution; package metadata says MIT for data package; not independently legal-reviewed.
6. **Full transitive license notice bundle** not generated for all 507 packages; prepare before public/commercial binary distribution if counsel requires.
7. **No registered trademark claim** — ™ only; registration status unverified. Do not use ® until independently verified.
