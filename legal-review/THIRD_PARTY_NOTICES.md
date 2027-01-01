# Third-Party Notices — CopHub/Draft Legal Review Package

This internal notice file records direct open-source components and self-hosted vendor libraries used by CopHub. Full license texts remain in each package's `LICENSE*` files in the source/build environment and in the copied vendor license files listed below. Before commercial distribution, generate and include a complete notice bundle for all distributed transitive packages. This is not legal advice.

## Direct runtime/build components

| Component | Version | License | Copyright/notice source |
|---|---|---|---|
| Next.js | 16.5.3 | MIT | `node_modules/next/license.md` (Vercel, Inc. and contributors) |
| React / React DOM | 19.3.1 | MIT | `node_modules/react/LICENSE`, `node_modules/react-dom/LICENSE` (Meta Platforms, Inc. and affiliates) |
| Fuse.js | 7.5.0 | Apache-2.0 | `node_modules/fuse.js/LICENSE` (Kiro Risk) |
| tesseract.js | 7.0.0 | Apache-2.0 | `node_modules/tesseract.js/LICENSE.md`; copied to `public/vendor/tesseract/LICENSE.md` |
| @tesseract.js-data/eng | 1.0.0 | MIT (package metadata) | `node_modules/@tesseract.js-data/eng/package.json`; upstream traineddata attribution/license to confirm |
| pdfjs-dist | 4.10.38 | Apache-2.0 | `node_modules/pdfjs-dist/LICENSE`; copied to `public/vendor/pdf/LICENSE` |
| xlsx (SheetJS) | 0.18.5 | Apache-2.0 | `node_modules/xlsx/LICENSE`; also `public/vendor/xlsx/LICENSE` |
| TypeScript | 5.9.3 | Apache-2.0 | Build-only |
| Tailwind CSS / @tailwindcss packages | 4.3.3 / 4.3.5 | MIT | Build-only |
| ESLint / eslint-config-next | 10.17.0 / 16.5.3 | MIT | Build-only |
| @types/node, @types/react, @types/react-dom | 20.19.43 / 19.3.4 / 19.3.0 | MIT | Build-only |

## Self-hosted vendor browser assets

- `public/vendor/pdf/pdf.mjs`, `pdf.worker.min.mjs` — PDF.js (Apache-2.0); license at `public/vendor/pdf/LICENSE`.
- `public/vendor/tesseract/tesseract.esm.min.js`, `worker.min.js`, `core/*.wasm.js`, `lang/eng.traineddata.gz` — Tesseract.js/Apache-2.0 and language data (package MIT metadata; upstream provenance to confirm); license at `public/vendor/tesseract/LICENSE.md`; bundled minified-file license headers retained.
- `public/vendor/xlsx/xlsx.mjs` — SheetJS (Apache-2.0); license at `public/vendor/xlsx/LICENSE`.

## Transitive packages

`package-lock.json` (507 packages) license metadata summary: MIT 388, Apache-2.0 48, MPL-2.0 25, ISC 16, LGPL-3.0-or-later 10, BSD-2-Clause 7, Apache-2.0 AND LGPL-3.0-or-later 3, BlueOak-1.0.0 3, 0BSD 2, BSD-3-Clause 2, and one each Apache-2.0 AND LGPL-3.0-or-later AND MIT, CC-BY-4.0, CC0-1.0. No package had missing license metadata. Review MPL/LGPL notice and source-availability obligations before commercial distribution. A full notice bundle can be generated from installed package license files at release time.

## Government/legal content and third-party sources (non-software)

- Kansas Revisor of Statutes (`ksrevisor.gov`): K.S.A. official statutes/history/status.
- Kansas Secretary of State / rules.ks.gov policy library and SOS publications: K.A.R., proposed regulations/Register.
- Kansas Legislature (`kslegislature.gov`): bills/actions/News.
- Kansas Judicial Branch (`kscourts.gov`): official decisions metadata where accessible.
- Free Law Project **CourtListener** (`courtlistener.com/feed/search/`): published opinion feed mirror used when official Kansas page blocks automated access (HTTP 403). Source/IDs/URLs attributed in dataset. **Terms/redistribution/commercial-use conditions not independently verified; review before commercial launch.**
- U.S. Government Publishing Office `govinfo.gov` and `ecfr.gov`: selected federal references.
- Kansas Department of Wildlife and Parks `ksoutdoors.gov`: KDWP regulation summaries, seasons/fees/location pages with source URLs and freshness metadata.
- See `THIRD-PARTY-ASSET-LICENSING-AUDIT.md` for public-domain/edicts discussion and open flags.

## Brand/trademark notice

CopHub™ is used with the trademark symbol; registration is not verified. No ® is used. CopHub LLC, Kansas.
