# CopHub Lookup redesign (v2.3.0)

## Scope implemented

- Header: existing CopHub shield emblem, black/blue `CopHub` wordmark, `Law Enforcement Toolkit` subtitle and the upper-right Settings gear.
- Prominent `Lookup` heading and unified search field with the exact placeholder `Search statutes, keywords or describe a situation.`
- Four-column legal category cards: **KSA / KAR** (Statutes & Regulations), **KDWP** (Hunting, Fishing, Boating), **Case Law** (Kansas & Federal), **City Ordinances** (Local Codes), each with a blue inline icon and functional existing content.
- Vertically stacked **Quick Tools** cards in the required order: **Pill Identifier**, **Speeding Calculator**, **Citation**, **Department Resources**, each with a blue icon, bold title, descriptive subtitle, right chevron, rounded card surface and full-card touch target.
- Standard five-tab navigation: **Lookup**, **Cheat Sheet**, **Citations**, **News**, **Settings** (unread News badge preserved). The gear and Settings tab open the same `SettingsPanel` inside the tab shell.
- Server-verified administrator navigation: the existing Supabase `is_admin` RPC flow adds a sixth **Admin** tab, opening the existing `AdminPanel`. The Admin tab and panel are absent from the DOM for non-admins and are removed when server verification fails. The legacy `cophub.beta.nav-layout` localStorage hint was removed; authorization remains enforced by existing RLS/`is_admin()` gates in Supabase.
- Search behavior: dashboard shows only when the search is empty with no active category/filter. Typing immediately replaces the dashboard with results; clearing the search restores the dashboard and clears category state. My Profile / All Laws and Favorites remain available in category/results views.
- Category behavior: KDWP, Case Law and City Ordinances use existing filters/content; KSA/KAR opens indexed Kansas statutes and K.A.R. references; City Ordinances uses configured department data and shows an explicit empty state with `Configure Department` when no department or local ordinances are configured (no invented local code data).
- Preserved: Smart Lookup deterministic engine and all existing search reliability tests, Pill Identifier (including optional offline database and sync/safeguards), legal database/offline data, citations, court calendar, speeding, cheat sheet, news, account/admin features, service-worker environment isolation. Service-worker cache bumped to `cophub-${env}-v21` for clean shell updates.

## Visual reference note

The task text referenced an attached reference image, but the conversation attachment contained only the `Pasted Text` specification (no image file was present in the attachment/session data). The dashboard was therefore implemented and visually tuned against the detailed written layout, typography, spacing, color and component requirements; a direct pixel comparison against the intended image could not be performed. Screenshots of the implemented interface are captured in `%TEMP%\opencode\selftest\redesign\` during verification.

## Security verification

- `checkIsAdmin` continues to call the server-side `is_admin` Supabase RPC using the authenticated session token; stale client layout flags are ignored and removed.
- `checkIsAdmin` accepts a forced-refresh mode used for auth/visibility changes so authorization revocation is reflected in navigation.
- Existing SQL migrations enforce `is_admin()` gates on administrator RPCs and RLS policies on privileged tables; no administrator secrets/service-role keys are in public app code.
- Automated static checks: `node scripts/ui/test-lookup-redesign.mjs`; security audit: `npm run security:audit`.

## Automated checks run

- `node scripts/ui/test-lookup-redesign.mjs` — 36 passed, 0 failed.
- `node scripts/pill/test.mjs` — 55 passed, 0 failed (Quick Tools assertion updated to read the new dashboard component; all Pill safeguards unchanged).
- `node scripts/audit-security.mjs`, `tsc --noEmit`, Smart Lookup prefix regression, smart test/eval (36/36 synthetic/date; headlight 10/10; incremental typing 106/106), news fixtures, infra 49/49, legal 18/18, `sync:verify`.
- Local emulated browser harness: 52 passed across Chromium Pixel 7, WebKit iPhone 13, 320px, large text, desktop; admin mock harness: 12 passed including 5/6-tab layout and authorization revocation. Emulation only — no physical devices tested.
