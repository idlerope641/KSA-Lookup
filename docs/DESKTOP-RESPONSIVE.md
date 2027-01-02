# CopHub Desktop & Responsive Experience

Date: 2027-01-02
Branch: `feat/desktop-responsive-20270102` (merged to `statewide-expansion`, beta only)

## What changed

- **Responsive layer** (`app/desktop.css`, imported after existing mobile styles):
  - `< 768px`: existing mobile layout unchanged.
  - `768–1023px`: adaptive tablet (wider content, 4 legal categories, 2-column Quick Tools, centered tab bar).
  - `>= 1024px`: persistent left sidebar, mobile bottom tab bar hidden, desktop content width up to 1480px (1640px at `>= 1920px`), 4-column dashboard grids at `>= 1280px` (2-column Quick Tools at 1024–1279px so labels do not wrap mid-word).
  - `>= 1240px`: Lookup results list + selected detail pane.
  - `>= 1200px`: Pill Identifier search/filters pane + selected detail pane.
- **Desktop sidebar** (`app/desktop-sidebar.tsx`):
  - Lookup, Cheat Sheet, Citations, News, Settings, and Admin only when `adminVerified` through existing `navTabs()`.
  - Icons, labels, active state, unread badge, collapsible icon-only mode with tooltips/accessible labels, persisted at `localStorage['cophub.desktop.sidebarCollapsed']`.
  - Arrow/Home/End keyboard navigation and visible focus states.
  - Present on both main and Pill Identifier screens.
- **Desktop Lookup**:
  - Existing search placeholder, legal category cards, Quick Tools, Favorites, My Profile / All Laws and citation actions preserved.
  - Wide-screen split view with list on the left and sticky selected result on the right; mobile keeps the existing single-column cards and inline details.
  - Keyboard `View details` action and Up/Down result navigation; selected result marked with `aria-current`-equivalent highlight state.
- **Desktop Pill Identifier**:
  - Filters/results and selected medication detail render side by side where space permits; mobile/tablet retain the replace-list-with-detail flow.
  - No photo catalog or image files are preloaded, downloaded, cached, or proxied by this work; existing disclaimer, licensing, strict association and missing-photograph reporting remain intact.
- **Desktop Citations, Settings, Admin**:
  - Wider citation workspace, side-by-side where practical, history groups grid, desktop citation dock offset, wider Settings panels, 4-column admin overview/photo statistics, responsive admin tabs/cards.
  - Existing local citation persistence, drafts, backups and lookup basket behavior preserved; no cloud sync or migration added.
- **Shared-computer / temporary-session mode**:
  - Opt-in in Settings (`Temporary shared-computer session`), stored only in `sessionStorage['cophub.sharedComputerMode']`.
  - New citation drafts and records stay in React memory (`sessionCitations`) only; `saveCitationRecord`, `deleteCitationRecord`, draft load/save/clear are bypassed while active.
  - Previously stored citation records (and stored drafts) are left untouched but hidden while the temporary session is active.
  - Clear in-app banner, sidebar indicator, citation-history notice, settings explanation, and explicit **End temporary session** / **End temporary session and clear temporary data** actions.
  - Ending clears temporary state and restores previously stored citations; copy explicitly states closing a browser is not guaranteed to securely delete information.
- **Keyboard and focus**:
  - `Ctrl/Cmd+K` returns to Lookup from any tab/screen and focuses/selects the primary search.
  - `Escape` clears an active Lookup search or exits the input; native dialogs dismiss with Escape and backdrop click.
  - Visible desktop search focus ring; default blue input outline removed; sidebar aria-current/focus-visible styles; mobile/tablet interaction retained.
- **Desktop PWA guidance**:
  - Platform-aware dismissible install copy (`lib/desktop-ui.mjs`): Windows/macOS Chrome or Edge address-bar/browser install, macOS Safari `File → Add to Dock` (Sonoma or later), Firefox desktop alternatives, and existing Home Screen copy for mobile.
  - Static desktop/mobile instructions also in Settings and the Welcome guide; no repeated prompts beyond the existing dismissible banner.
- **Service worker**:
  - Cache bumped `v24 → v25` for the desktop release and then `v25 → v26` for the Colombian photograph audit/provider metadata so installed apps pick up updated assets without stale chunks.
  - Existing cache isolation, offline behavior, pill data/photo exclusion, and IndexedDB/localStorage preservation unchanged.

## Automated verification (local, 2027-01-02)

- `tsc --noEmit`: clean.
- `test-lookup-redesign.mjs`: 36 passed, 0 failed.
- `test-citation-workflow.mjs`: 28 passed, 0 failed.
- `test-desktop-responsive.mjs`: 42 passed, 0 failed.
- `pill/test.mjs`: 55 passed, 0 failed.
- `pill/photos/test.mjs`: 91 passed, 0 failed.
- `smart/test.mjs`: 36/36 synthetic/date checks passed.
- `smart/eval.mjs`: critical K.S.A. 8-1703 headlight 10/10; incremental typing 106/106.
- `test-news-fixtures.mjs`, `infra/test-core.cjs` (49 pass), `legal/test-legal.mjs` (18 pass), `sync/verify.mjs`, `security:audit`, Pill benchmark, production static build: all passed.
- `test-desktop-browser.cjs` (Playwright):
  - Chromium: 64 checks passed across all 9 required viewports (`390x844`, `430x932`, `768x1024`, `1024x768`, `1280x720`, `1366x768`, `1440x900`, `1920x1080`, `2560x1440`), desktop interactions, keyboard, sidebar collapse persistence, split views, shared-computer workflow, PWA install copy, mobile Pill detail.
  - WebKit: 39 checks passed across all 9 viewports plus desktop split/Escape/mobile Pill checks.
  - `webkit-lookup-split-1440.png` updated to capture the actual split view.
  - Firefox was not installed in the available Playwright browser cache (`ms-playwright` contained Chromium and WebKit only), so Firefox could not be exercised locally.
- Existing mobile browser harness `test-citation-browser.cjs`: 72 passed, 0 failed (Chromium Android and WebKit iPhone emulation, including v26 service-worker update and offline reload).
- **Testing is browser/device emulation, not physical-device testing.** Physical desktop/mobile devices were not available in this environment.
- Desktop admin layout was captured using mocked admin RPC/verification in the browser harness; no owner credentials were available for authenticated live admin writes. Existing server-side admin fail-closed behavior and migrations are unchanged.

## Screenshots (captured from the built static export)

Representative layout matrix:

- `screenshots/layout-390x844.png`, `layout-430x932.png`, `layout-768x1024.png`
- `screenshots/layout-1024x768.png`, `layout-1280x720.png`, `layout-1366x768.png`, `layout-1440x900.png`, `layout-1920x1080.png`, `layout-2560x1440.png`

Features:

- `screenshots/desktop-lookup-dashboard-dark.png`, `desktop-lookup-dashboard-light.png`
- `screenshots/desktop-lookup-split-search.png`, `webkit-lookup-split-1440.png`
- `screenshots/desktop-pill-identifier.png`, `mobile-pill-detail-390.png`
- `screenshots/desktop-citation.png`, `desktop-settings.png`
- `screenshots/desktop-admin-dashboard.png`, `desktop-admin-pill-photos.png` (mocked admin verification)
- `screenshots/mobile-dashboard-390.png`, `tablet-dashboard-768.png`

## Deployment

- Beta only: merged to `statewide-expansion` and deployed through the existing Cloudflare beta workflow to `https://beta.cophub.app`.
- Production `main` was not modified.
