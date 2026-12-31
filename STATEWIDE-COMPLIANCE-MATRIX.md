# Statewide expansion compliance matrix (revision)

Date: 2026-12-30
Branch: `statewide-expansion`
Beta: https://idlerope641.github.io/KSA-Lookup-Beta/
Production: untouched (`main` remains `44acbe6`).

Note: the literal original 24-section master prompt was not present in the repository or the resumed attachment, so this matrix maps every explicit requirement in the follow-up review and the remaining phase headings. No requirement is marked completed from inventory counts alone.

| # | Requirement | Status | Evidence / remaining gap |
|---|---|---|---|
| 1 | Complete official wording of every verified active Kansas statute; searchable by citation, title, keywords and full text; independent active/inactive validation | **Partially completed / blocked by scale** | Official inventory reconciled: 47,734 XML sections = 45,009 chapter-index active entries + 2,725 XML-only inactive pages; 512 tracked statutes have verified full text and searchable statute text. Repealed-only parsing fixed and four mismatches corrected. **44,497 active-index sections are not yet imported as full text/searchable records.** No resumable all-KSA full-text fetch/index pipeline has been completed or validated; do not claim complete KSA full-text coverage. |
| 2 | Expand KAR beyond Agency 115 to every available active regulatory agency | **Partially completed** | Agency 115 full official policy-library integration complete: 220 policies (198 effective) from rules.ks.gov. Platform-wide count is 117 agencies / 1,984 article folders / ~18,934 policies; only Agency 115 is currently fetched/indexed. Generic multi-agency fetch is outstanding. |
| 3 | Expand KDWP beyond three summary PDFs: current seasonal rules, location restrictions, emergency closures, limits, notices | **Partially completed** | 10 official KDWP documents: 3 regulation summary PDFs plus 7 current web pages (Fishing Regulations, When to Fish, When to Hunt, hunting/fishing licenses & fees, required boating equipment, Regulations & Statutes), 778,712 characters. Emergency closures/notices and exhaustive location-specific rules are not yet synced; official PDFs already contain many location limits, but users must verify ksoutdoors.gov for current notices. |
| 4 | Fine schedule import from photos/OCR, PDF, CSV, Excel with manual correction, uncertainty flags, statute matching and mandatory review | **Not completed** | No fine-schedule import UI/OCR/CSV/Excel parser added in this revision. This remains a genuine outstanding feature; no partial parser is exposed as functional. |
| 5 | Encrypted department configuration export/import; optional configuration; preserve Atchison users; no Atchison defaults for new users | **Completed (verified)** | New users start with no department profile; Atchison defaults are absent until explicitly selected. Existing Atchison users with legacy app storage are migrated to Atchison PD. Export is AES-GCM/PBKDF2 encrypted with password confirmation; import validates and rejects wrong passwords/corrupt files. Browser probe passed new-user empty state, encrypted export/no plaintext, wrong-password rejection, correct import, explicit Atchison selection, and profile removal. |
| 6 | Expand search categories rather than only generic Legal References | **Completed** | Replaced generic Legal References filter with **K.A.R.**, **KDWP**, **Case Law**, and **Federal** categories; all-reference cards remain non-offense references with no add-to-citation button. Probe passed each category filter. |
| 7 | Expand case-law and federal legal references where authoritative; document source-access limitations | **Partially completed** | Case law: 34 published Kansas Supreme Court/Court of Appeals decision metadata records with official kscourts.gov links; no holdings summarized; Cloudflare blocks automated Node sync (documented). Federal: 18 authoritative U.S. Code/C.F.R. references (12 USC + 6 CFR) from govinfo.gov and ecfr.gov, chunked into 687 searchable excerpts. Not exhaustive federal/case-law coverage. |
| 8 | Automated synchronization, search indexing, offline downloads, storage management, mobile performance | **Partially completed** | Workflow extended for KSA inventory, tracked reconciliation, KAR 115, KDWP PDFs+web, federal refs, references/news build, verify and security audits. Smart index now 1,958 docs / 6,170 KB; offline search verified for KAR/case-law/news. Not yet supporting 44k KSA or 18.9k KAR procedures; full-corpus offline storage/mobile performance strategy outstanding. |
| 9 | Detailed compliance matrix and accurate progress | **Completed (this document + STATEWIDE-PROGRESS.md)** | See this matrix, STATEWIDE-PROGRESS.md, test logs and commits. |

## Test summary for this revision
- `sync:verify`: OK — 512 statutes, 512 tracked, 5 unresolved, 14 discovered, 385 statewide reference statutes, 220 KAR policies, 10 KDWP documents, 1,403 legal references, KSA inventory reconciled.
- `security:audit`: OK — 1,958 Smart docs, 512 statutes, 1,403 legal references, 45 built files; no camera/mic/AI/analytics/model assets; environment isolation intact.
- Smart Lookup: 226/226; synthetic/date 12/12.
- Revision browser probe: new-user no-department state, encrypted department export/import/wrong-password, category filters passed; federal free-text query requires category filter for reliable ranking (federal citation/keyword filters verified).
- Prior Beta regression evidence retained (citation redesign 74/74, auto-statute 10/10, expansion smoke 22/22, baseline regression 51/51 Chromium and 54/54 WebKit iPhone).

## Required next work (not claimed complete)
1. Build resumable official KSA full-text fetcher/storage/index pipeline for all active (non-repealed) sections, validate active/inactive independently, and redesign offline search/storage for the full corpus.
2. Generalize KAR fetch/index to all 117 agencies and 18,934 policies with a separate scalable index.
3. Add KDWP emergency/notice sync and location-specific rule extraction.
4. Implement fine-schedule import UI and local parsers (OCR/PDF/CSV/XLSX), review queue, uncertainty flags, statute matching and activation workflow.
5. Expand federal/case-law coverage within authoritative source limits and refresh metadata manually where Cloudflare blocks automation.
