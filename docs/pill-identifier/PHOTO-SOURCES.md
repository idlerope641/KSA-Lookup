# Online-only Pill Photographs — source review, permissions, matching and coverage

Date: 2027-01-01
Status: **Implemented as a reversible, online-only, metadata-only feature in CopHub beta. Photograph files are never stored, proxied, rehosted or included in offline databases. Only photographs with an explicit compatible license and verified medication association are publicly available. DailyMed labeler photographs remain excluded because reuse/embedding permission is unresolved.**

## 1. Architecture and safeguards

- Browser UI: medication details include **View Pill Photograph** (`app/pill-photo-viewer.tsx`). The button is present for every record; no photograph request occurs until it is selected.
- Provider policy: `lib/pill/photos-registry.mjs` is the pure allowlist/policy module. It defines providers, permission status, allowed hosts, config validation and association verification. It fails closed on missing/malformed configuration or catalog metadata.
- Client metadata retrieval: `lib/pill/photos.ts` fetches the latest server policy via the Supabase RPC `pill_photo_public_config` (no-store, short timeout) and the small same-origin metadata catalog (`public/pill-identifier/photos/catalog.json`) only after a click. It then resolves approved photos for that exact record.
- Display: the approved image loads directly from the external provider (`upload.wikimedia.org` for the approved provider) in an in-app dialog with loading indicator, enlarge/fit, close/Escape/backdrop dismissal, multiple-view support, attribution, license/source page link, privacy notice and supplemental disclaimer. `<img referrerpolicy="no-referrer">` is used; no credentials are sent to the provider. No proxying or rehosting occurs.
- CSP: `public/_headers` allows only `https://upload.wikimedia.org` (besides `'self'`, data and blob) in `img-src`; no Wikimedia host is added to `connect-src`; DailyMed is not added to CSP.
- Storage: no photograph file is stored in the repository, `public/`, Cache Storage, IndexedDB, localStorage, service-worker caches, R2 or Supabase. Service worker `cophub-${env}-v21` excludes `/pill-identifier/` from automatic caching. The only persisted items are small metadata JSON (13,563 bytes catalog) and a tiny Supabase `app_config` policy row/audit entries. Ordinary transient browser HTTP caching of an externally loaded image is unavoidable and permitted.
- Offline Pill Identifier: unchanged and still fully functional without photographs. With no internet, pressing View Pill Photograph shows: “An internet connection is required to view medication photographs.”
- Accuracy: at runtime the current record must still match the catalog’s exact product NDC and expected physical/ingredient snapshot; otherwise the photo is not shown. Photographs are never presented as definitive identification; supplemental disclaimer is shown in the dialog.

## 2. Provider investigation and source-specific findings

| Provider | What was investigated | Permission finding | Decision |
|---|---|---|---|
| **DailyMed / NLM / FDA SPLIMAGE and label media** | Official REST API `GET https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}/media.json`; SPL XML `<observationMedia>` captions; SPLIMAGE Guidelines v3.0.2; API is GET-only, JSON available; sample responses confirm media lists include packaging, chemical structures, figures and tablet/capsule images. SPLIMAGE specification describes 1024×768 JPEG composited obverse/reverse views with scales submitted by firms, but no filename/naming convention reliably distinguishes pill photographs from packaging/diagrams across labels. | **Unresolved.** SPL images are submitted by manufacturers/labelers; NLM Web Policies state content contributed by or licensed from private companies may be copyrighted and reproduction beyond fair use requires written permission; NLM/FDA provide no blanket reuse or external-embedding license. Hosting/attribution alone is not permission. | **Excluded and locked off server-side.** Provider listed in admin status as unresolved; cannot be enabled. Metadata counts measured only for audit. |
| **Wikimedia Commons — NLM Pillbox public-domain uploads** | Commons API category `PD US NIH` / NLM Pillbox uploads; extmetadata License “Public domain”, License code `pd`, UsageTerms “Public domain”, Copyrighted False, Artist NLM, Credit NLM Pillbox, per-file description with NDC image identifier, imprint, color, shape, size, score, drug/ingredient/strength, label author. Direct `upload.wikimedia.org` image URLs and Commons `File:` source pages; metadata is stable and can be checked incrementally via Commons API. | **Approved for files with explicit Public domain (PD US NIH) license and NLM Pillbox credit.** Attribution required: NLM Pillbox / National Library of Medicine — Public domain (PD US NIH). These are historical NLM reference images; verify current appearance. | **Approved provider `wikimedia_nlm`** (only approved provider). Two records in the current CopHub dataset matched exact NDC + physical/ingredient criteria; included. |
| **NLM Pillbox archive (retired)** | Final 2020 archive (~1.09 GB zip); NLM retirement notice says it will not be updated and should not be used for pill identification; Pillbox terms do not expressly resolve per-image copyright/provenance. | **Unresolved / retired.** Not relied upon directly. Only individual Commons files with explicit PD US NIH license are used. | **Excluded.** |
| **NIH RxIMAGE** | Historical image service retired with Pillbox; no current programmatic reuse service found. | Unavailable / no current reuse program. | **Excluded.** |
| **FDA public-domain photographs** | Searched FDA consumer/regulatory imagery; no public-domain catalog tied reliably to product NDC + physical characteristics was identified. | Public-domain government works are generally reusable, but no product-NDC-specific pill photo dataset was available. | **Excluded** (no reliable NDC map). |
| **DEA government photographs** | DEA imagery depicts seizures, counterfeits or enforcement subjects rather than verified product-NDC pill photos. | Government works generally public domain, but not product-NDC-specific. | **Excluded** (accuracy). |
| **Manufacturer photographs** | No written reuse permission on file. | **Unresolved.** | **Excluded** until written permission is documented. |
| **Commercial pill identifier sites** (Drugs.com, WebMD, Lexicomp, etc.) | Terms restrict scraping/reuse; not authoritative. | Restricted; never scraped. | **Excluded**; external fallback links only. |
| **AI-generated / synthetic images** | Never used. | Would misrepresent physical evidence. | **Prohibited.** |

References reviewed: DailyMed Web Services (https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm), SPL Image Guidelines v3.0.2 (https://dailymed.nlm.nih.gov/dailymed/splimage-guidelines.cfm), NLM Web Policies (https://www.nlm.nih.gov/web_policies.html), NLM Pillbox retirement notice, Wikimedia Commons file pages and `extmetadata` for the two approved files.

## 3. Matching methodology (no name-only associations)

A photograph is eligible only when ALL of the following hold:

1. Provider is approved and the file has an explicit compatible license (`Public domain`, `pd`, usage terms Public domain, not copyrighted) with NLM credit/artist verified.
2. Product NDC is an exact match to a current CopHub record (Pillbox image identifier correspondence verified). For archived labeler names, the same NDC is retained under a successor labeler (Par Health USA/Qualitest for 0603-5339; Sandoz/Eon Labs for 0185-0277) and all physical characteristics are unchanged.
3. Current record matches the archived snapshot for: normalized imprint, color(s), shape(s), size mm, score value, strength, active ingredient(s) and dosage form. Labeler name snapshot must also match at runtime.
4. If any field mismatches or the record disappears, catalog maintenance quarantines the entry and the client refuses to display it. Automated names/ingredient-only matching is never used.

Approved examples:

- **NDC 0603-5339 — Prednisone 20 mg tablet** (Par Health USA, LLC; archived Pillbox author Qualitest Pharmaceuticals): imprint `5092;V`, orange, round, 10 mm, score 2, PREDNISONE 20 mg/1, TABLET; Wikimedia Commons `File:006035339lg Prednisone 20 MG Oral Tablet.jpg` (840×560, 277,665 bytes), Public domain/PD US NIH, NLM Pillbox.
- **NDC 0185-0277 — Benazepril HCl/HCTZ 20/25 mg tablet** (Sandoz Inc; archived Pillbox author Eon Labs): imprint `E277`, red, oval, 13 mm, score 2, BENAZEPRIL HYDROCHLORIDE 20 mg/1 + HYDROCHLOROTHIAZIDE 25 mg/1, TABLET FILM COATED; Wikimedia Commons `File:001850277lg Benazepril hydrochloride 20 MG Hydrochlorothiazide 25 MG Oral Tablet.jpg` (840×560, 307,501 bytes), Public domain/PD US NIH, NLM Pillbox.

## 4. Coverage audit (against published CopHub dataset)

Source: `data/pill-identifier/photo-maintenance.json` and `public/pill-identifier/photos/catalog.json`.

| Metric | Value |
|---|---:|
| Total medication records | 48,514 |
| Searchable pill records | 48,103 |
| Records with DailyMed SET ID | 48,144 |
| Unique DailyMed SET IDs | 33,678 |
| Records with DailyMed label media metadata | **48,103** |
| Unique SET IDs with label media metadata | 33,651 |
| Total label media references | 249,622 |
| Unique label media references | 68,377 |
| Duplicate label media references | 181,245 |
| Records with potential pill-like filenames (heuristic only, unverified) | 6,104 |
| Potential pill-like filename references (heuristic only) | 24,268 |
| Records containing verified actual pill photographs from approved sources | **2** |
| Records with approved verified photograph and cleared reuse permission | **2** |
| Records with unresolved DailyMed photograph permissions | **48,103** (label media metadata present; reuse/embedding not cleared; pill-photo association not verified) |
| Records with multiple approved photograph views | 0 (UI supports multiple views) |
| Records supplemented by other approved providers | 0 |
| Records without an approved photograph | 48,101 |
| Quarantined / rejected approved-source associations | 0 |
| Duplicate approved photograph references | 0 |
| **Usable photograph coverage** | **0.0042%** (2 / 48,103) |
| Catalog metadata size | ~13.6 KB (JSON; no image files) |
| Average photo transfer per request | ~292,583 bytes (277,665 Prednisone; 307,501 Benazepril; ~0.28–0.31 MB) |
| Photograph files stored by CopHub | 0 |
| Added recurring infrastructure cost | $0 |

**Honesty note:** DailyMed label-media metadata is not counted as usable photographs. It includes packaging, chemical structures, figures, logos and other graphics; filenames are not a reliable pill-photo classifier, and DailyMed reuse/embedding permission is unresolved. The 6,104 figure is a clearly labeled filename heuristic only and is not publicly available. The low usable coverage is a direct consequence of enforcing verified permissions and NDC/characteristic accuracy.

## 5. Administrator controls, kill switch and maintenance

- Migration `supabase/migrations/202701010015_pill_photo_config.sql` adds the `pill_photo_config` row (seeded enabled with only `wikimedia_nlm` true) and three RPCs:
  - `pill_photo_public_config()` — granted to anon + authenticated; returns sanitized flags only; returns disabled defaults if missing/malformed.
  - `admin_get_pill_photo_config()` / `admin_set_pill_photo_config(...)` — require existing `public.is_admin()` (including MFA rule when enrolled); unapproved providers (DailyMed etc.) are rejected server-side; changes write to `public.audit_log`.
- Admin interface (`AdminPanel` → **Pill Photographs**): global enable/kill switch, provider enable/disable (approved only; unresolved providers shown locked/excluded), per-photograph reference disable, provider status, metadata verification date, coverage statistics, audit reason, save/reload. Standard users never see admin controls; the public RPC exposes no write path; direct client manipulation cannot bypass server gates.
- Default/outage behavior: client fails closed whenever config is missing, invalid, timed out or cannot be verified; no photograph loads. Admin RPC errors leave previous valid server config.
- Kill-switch speed: every View Pill Photograph click fetches fresh server policy (`cache: 'no-store'`, 6 s timeout), so disabling takes effect on the next request immediately. While a photograph dialog is open, policy is re-checked every ~4 seconds and on visibility change; if disabled/photo excluded/provider disabled, the image is removed and “Photograph unavailable for this medication.” is shown. Disabling photographs does not affect any other CopHub feature.
- Takedown/technical removal: admin can disable a provider or individual photo ID immediately; alternatively static catalog maintenance can quarantine an entry by removing it from `data/pill-identifier/photo-catalog-source.json` or marking the record mismatch; redeploy/update beta.
- Automated maintenance (`scripts/pill/photos/maintain.mjs`, integrated in `pill-identifier-sync.yml` and gated by tests/workflows): reads current published dataset + curated source metadata; re-verifies license, URLs, duplicate references, NDC and all characteristics; quarantines missing/changed/duplicate/unapproved entries; writes public catalog metadata + maintenance report; preserves unchanged timestamps on no-op; optional `--check-remote` queries only Commons metadata (not images) at most once per 168 hours (`--force-remote` for manual refresh), with 1.25 s spacing, 3 retries/backoff and outage preservation of previous verified metadata. No image downloads or repeated photo requests occur in maintenance.

## 6. Privacy and security

- Only the minimum identifier needed for the image URL is sent externally: the external provider receives the user’s IP address and the requested image path/URL when the user chooses View Pill Photograph. No officer name, agency, case number, citation record, raw search query, account, or personal information is sent. Policy config RPC sends no query/user data.
- No analytics, tracking, camera, microphone or location permissions added. No external AI. CSP restricted to approved image host; `referrerPolicy="no-referrer"`; HTTPS-only URL validation; no credentials; redirects to other hosts blocked by CSP and allowlist; no `dangerouslySetInnerHTML`.
- Photographs are not stored in persistent caches, offline database downloads, IndexedDB, localStorage, Supabase or service-worker caches; no preload in search results; no background downloads; no fetch until button click.

## 7. Verification and limitations

- Automated static/unit tests: `node scripts/pill/photos/test.mjs` (permissions, URL allowlist, fail-closed config, matching, synthetic quarantine/outage/removal/license-change cases, UI/admin/CSP/SQL checks).
- Browser emulation tests cover Chromium desktop/Android, WebKit iPhone, light/dark, 320 px, large text, offline, slow/broken image, kill switch open-dialog re-check, provider toggle, per-photo disable, config failure, admin authorization mock and privacy/network assertions. Physical devices are not available; real iPhone/Android installed-PWA verification remains required.
- Approved public-domain coverage is extremely small (2 records) because most current products lack explicit compatible licensed photos. Expanding coverage requires written permissions from labelers (DailyMed/manufacturer) or additional explicitly licensed, NDC-verifiable sources; the modular provider architecture supports adding them after permission review.
- NLM Pillbox images are historical reference photos; product appearance may change. The UI labels them accordingly and current dataset characteristics must still match to display.
