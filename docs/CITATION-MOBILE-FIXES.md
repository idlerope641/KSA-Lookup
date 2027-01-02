# Citation mobile fixes — dynamic case year and Lookup-only citation basket

Date: 2027-01-01

## 1. Outdated case-number placeholder

**Root cause:** `app/citation-ui.tsx` rendered a literal `placeholder="e.g. 2026-0001"` on the Case number input.

**Fix:**
- `lib/calendar-year.mjs` exposes local calendar year helpers (`localCalendarYear`, `caseNumberPlaceholderForYear`, `msUntilLocalYearChange`). It uses `Date#getFullYear()` (device local time zone) and local Jan 1 boundaries, not UTC.
- `lib/use-local-calendar-year.ts` updates the mounted year at local New Year, on `visibilitychange`/`focus`/`pageshow`/`online` (installed PWA resume), by a bounded midnight timeout (6h cap to avoid timer overflow) and a 60-second safety interval for clock/time-zone changes. No network or storage is used.
- `CitationFieldsInputs` uses the hook for the placeholder only. It never writes the example into `values.caseNumber`, drafts or history; any manually entered case-number format remains valid.
- Audit of `app/` and `lib/` found no other hardcoded year-dependent placeholders/date examples. Fixed legal, legislative and news dates were intentionally left unchanged.

## 2. Floating citation basket over New Citation

**Root causes:**
1. `app/page.tsx` rendered the fixed `.citation-dock` whenever `charged` was true, outside the tab panels, without checking the active tab. It therefore appeared over Citations/Cheat Sheet/News/Settings/Admin.
2. `.app-shell:has(.citation-dock) > .app-main` reserved 330px bottom padding on every tab while any charge existed, causing blank space.
3. The dock used `visualViewport` bottom offset while the mobile keyboard was open, lifting it over form fields; the keyboard handler hid only the bottom nav.
4. Install banner was another fixed element using the same visualViewport offset logic.

**Fixes:**
- Pure workflow decisions in `lib/citation-workflow.mjs`: `shouldShowCitationBasket` returns true only when `screen === 'main' && tab === 'lookup' && hasCharges && !keyboardOpen`. Admin/Citation/Cheat Sheet/News/Settings and other screens never mount the dock.
- Use in Citation transfers the chosen charge group into the Citation form, switches to the Citations view/New Citation and unmounts the floating dock (Lookup state retains the charges).
- Edit charges in Lookup returns to the retained Lookup search/selection workflow; the basket reappears with preserved charges/totals.
- Active charge-group targeting uses `chooseChargeGroupIndex`; duplicate detection uses `findChargeLocation` across all groups; the 4-charge limit and multiple groups are preserved.
- New Citation shows an inline, non-floating linked-charges summary with fines/court/total and "Inline summary only — no floating basket appears over this form."
- Dock clearance is measured with `ResizeObserver` and applied only while the dock is visible on Lookup (`data-citation-dock-active`); the 330px rule was removed.
- Keyboard handling tracks `keyboardOpen` from `visualViewport`, collapses/hides the bottom nav via `data-keyboard-open`, hides the dock/install banner, blurs editable controls on tab change, and scrolls the focused control into the visual viewport using `needsScrollIntoView` (with CSS scroll margins). Install banner is conditionally unmounted while keyboard/dock is active.
- CSS changes are scoped to `.app-shell[data-keyboard-open]`, `[data-citation-dock-active]`, `.citation-dock`, install banner and citation form/summary classes; no global body/screen layout overrides were added.

## 3. Regression tests

- `scripts/ui/test-citation-workflow.mjs` (CI/Node): local year across 2027–2030, Dec 31/Jan 1, IANA time-zone boundary child processes, hook resume events, no hardcoded year placeholders, manual case/draft/history retention, basket visibility across all tabs (including Admin) and keyboard/no-charge/non-main states, charge-group limits/multiple groups/duplicate lookup, focus geometry, inline summary, install banner, CSS/page integration, existing citation features.
- `scripts/ui/test-citation-browser.cjs` (Playwright browser emulation, run where playwright-core/browsers are supplied): Chromium Android/Pixel and WebKit iPhone emulation; main workflow, all present tabs, Use in Citation/Edit charges, duplicate prevention, multiple groups, save/history/detail, keyboard-height viewport/focus/notes/Save reachability/dismissal, offline save and offline PWA reload, 2026→2027→2028→2029 rollover with manual case/draft/history preservation, dark mode, large text, portrait/landscape, standalone JS emulation. Local run: 68/68 passed.
- CI gates added to `.github/workflows/pill-identifier-validation.yml` and `.github/workflows/cloudflare-beta.yml` for the Node test. Browser harness requires Playwright and is not run in default CI unless provisioned.
- Service worker cache bumped `cophub-${env}-v22` → `v23`: existing installed PWAs detect the changed `/sw.js`, install/skipWaiting, precache the new build, activate and delete only the old environment cache; localStorage, IndexedDB citations/drafts and preferences are untouched.

## 4. Verification limits

Browser tests are emulation (Chromium Pixel 7 and WebKit iPhone 13 profiles, viewport-height keyboard approximation, mocked standalone/service-worker/offline conditions). Physical iPhone Safari/installed PWA and Android Chrome/installed PWA testing with the real virtual keyboard, safe-area insets, rotation and accessibility settings remains required.
