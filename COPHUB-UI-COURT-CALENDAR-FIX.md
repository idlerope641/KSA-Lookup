# CopHub™ — Navigation, Court Calendar, Courthouse Presets, Citation Dates & Responsive Layout Fix

**Date:** 2027-01-01 UTC  
**Live build:** `947b7d63d23d` — https://beta.cophub.app and https://cophub-beta.pages.dev  
**Rollback checkpoint:** tag `pre-ui-court-calendar-fix-f188b7f` (commit `f188b7f`, live build `7ff067605e23`)  
**Scope:** Beta app only. No marketing site changes, no new costs, no storage-identifier changes, no user-record deletion, no commercial launch.

## 1. Root cause: bottom navigation gap / movement
- The tab bar was a `position: fixed` flex child inside `.app-main`, while `html, body` used `overflow-x: hidden` (creating a scroll-containing block on iOS) and the bar carried permanent `transform` + `will-change` compositing and `bottom: 0` without visual-viewport anchoring. On iOS standalone, the fixed bar was laid out against the initial layout/safe-area viewport and only repainted to the correct bottom edge after a tab interaction.
- Fix: moved navigation out of `.app-main` into a centralized `.app-shell` sibling; replaced `overflow-x: hidden` with `overflow-x: clip`; removed permanent `transform`/`will-change` from the visible bar; added a visualViewport-derived `--app-bottom-offset`/`--app-height`/`--app-offset-top` set by the pre-render inline boot script and React resize/orientation listener; anchored the bar at `bottom: var(--app-bottom-offset, 0px)`; made the bar background extend through `env(safe-area-inset-bottom)` to the bottom edge.
- Compact sizing: tab height 46px + 4px top/bottom padding + 1px border = **55px at env=0** (was ~63px incl. 50px tab + 12px padding + border), with bottom safe-area padding added on devices that report it. Selected pill is a background/inset ring only and does not change height. Hide-on-scroll, keyboard hide/dismiss restore, unread badge and Admin-only tab preserved.
- Keyboard dismissal now always restores the bar (previous code kept it hidden while an input retained focus).

### Measured navigation (Chromium emulation, env(safe-area-inset-bottom)=0)
| State | Top | Bottom | Height | InnerH |
|---|---|---|---|---|
| Cold launch first frame (390×844) | 789 | 844 | 55 | 844 |
| After settle | 789 | 844 | 55 | 844 |
| After Lookup/Cheat Sheet/Citations/News tabs | 789 | 844 | 55 | 844 |
| After Settings → Back | 789 | 844 | 55 | 844 |
| Court modal opened / closed | 789 | 844 | 55 | 844 |
| Keyboard-size viewport → dismissed | hidden → 789 | 844 | 55 | 844 |
| Landscape 844×390 | 345 | 390 | 45 | 390 |
| Offline startup | 789 | 844 | 55 | 844 |
| Admin state (5 tabs) | 789 | 844 | 55 | 844 |

**Physical iPhone testing was NOT performed.** Chromium/WebKit browser emulation was used; `Emulation.setSafeAreaInsets` is unavailable in the local Chromium protocol, so real iOS safe-area rendering and the physical standalone gap must still be verified on an installed iPhone PWA.

## 2. Date/time formatting
- Centralized in `lib/dates.ts`: `formatMonthDayYear` (date-only YYYY-MM-DD without timezone shifting), `formatMonthYear`, `formatDateTime` (local time zone, e.g. `December 31, 2026 at 5:31 PM`), `formatTime12`, weekday helpers, `weekdayIndexForDate`.
- Applied to citations (history/detail/edit history/summary), court appointments/calendar, Legislative News and effective dates, membership/account/invitation/admin timestamps, device dates, revision/share dates, backup last-export, fine schedule activation, legal database status, About/build/version and release dates. Stored ISO/UTC values, database schemas, statutory effective-date logic, `.ics` compact dates and backup filenames remain unchanged.
- Verified live: citation created timestamp `December 31, 2026 at 5:57 PM` (America/Chicago context), incident date `August 11, 2026`, edit history `Incident Date: August 11, 2026 → August 12, 2026`, account membership expiration and legal-status timestamps formatted without raw ISO/UTC.

## 3. Incident date vs court date
- Citation field renamed **Incident Date** in creation, editing, saved detail and edit history; existing stored dates preserved.
- Selecting **Court date** from a saved citation opens Add Court Appearance with **blank Court Date**, visible **Select Court Date** placeholder, blank start time, carried case number and linked citation, and no automatic today/incident/recurring default. Saving is blocked with explicit messages until a court date and start time are chosen.
- Existing appointment editing retains saved date/time/address; citation detail now live-refreshes and lists linked court appearances with **View court appearance** while still allowing additional appearances. Saving an appointment never changes the citation incident date.

## 4. Department court scheduling defaults & courthouse presets
- `DepartmentProfile.courtPresets` (optional for backward compatibility) stores: display name, optional dropdown label, appointment type, address, courtroom, preferred weekdays, default start/end time, optional default reminder and IANA time zone. Integrated into profile validation, share/import/export, and encrypted personal backups (department profile preference key); legacy profiles/backups without presets load as `[]`, and legacy Atchison profiles seed the two owner-provided Atchison presets.
- Settings → Department Profile → **Court Scheduling Defaults** (collapsed by default, Pro-gated) supports add/edit/remove with confirmations and notes that values are owner-provided preferences, not verified official data.
- Atchison defaults in `data/departments/atchison.json`: **Municipal Court** (Atchison Municipal Court, 515 Kansas Ave., 7:30 AM, Wednesdays, America/Chicago, municipal); **District Court** (Atchison County District Court, 423 N. 5th St., America/Chicago, district; no start time or schedule). Other departments have no presets until configured.
- Appointment form redesigned: Appointment Details → Court Location (courthouse dropdown before date/time) → Date and Time → Additional Information. Municipal populates courthouse/type/address/7:30 AM and shows “Regular court schedule: Wednesdays at 7:30 AM.”; non-Wednesday dates show a non-blocking warning; District leaves start blank and shows no Municipal defaults; Other shows manual courthouse name, clears auto address/start, and offers optional “Save this courthouse as a reusable preset” (only saved when checked). Switching presets replaces/clears auto-populated values, preserves date/case/notes, and asks confirmation before overwriting manually edited fields. Editing existing appointments never overwrites saved info when presets change.

## 5. Court form responsive/modal fixes
- Modal overlay fits the visual viewport (`--app-height`/`--app-offset-top`), respects top/bottom safe areas, locks background scroll, and keeps header/close button and a persistent footer (Cancel / Save Appointment, Delete when editing) visible while `.cal-modal-body` scrolls independently with overscroll containment.
- Single-column full-width fields on phones; two-column grid only at ≥560px. Inputs use `box-sizing:border-box`, `min-width:0`, `max-width:100%`, 46px minimum height, 16px text; native date/time pickers preserved; blank court date uses custom placeholder overlay. Verified at 320, 375, 390, 402, 430, 440, 768, 1024, 1440 px in Light/Dark and Large text with no overlap/overflow and Save visible.
- Calendar items show formatted dates, courthouse/address from the actual saved appointment; `.ics` export includes actual courthouse/courtroom/address, court date/start time and preset time zone (VTIMEZONE included; Chicago DST rules exact, other zones generic offset fallback).

## 6. Test results (preview build `947b7d63d23d`, same source as live)
| Area | Result |
|---|---|
| Core citation/court flow (`ui-fix-core-test.cjs`) | **27/27 PASS** |
| Department settings, add/edit/remove presets, share/import, legacy compatibility, other dept isolation | **12/12 PASS** |
| District/Other/DST/export/offline/existing-appointment retention | **12/12 PASS** |
| Navigation, modal, keyboard, landscape, offline, admin nav, 10 viewport sizes, settings overflow | **37/38 PASS** — 1 test-script artifact: Large text context inherited 390×664 viewport and nav correctly hid after scroll-down on opening the form; no overflow and form rendered. |
| Date formatting/edit history/account/legal status | **3/3 verified** (the 4th About click test hit a script navigation issue; About/legal text independently verified no raw ISO/UTC) |
| `tsc --noEmit` | clean |
| Production-style Cloudflare build | success, 292 files scanned by security audit (no new external endpoints/AI/analytics) |

Key screenshots: `C:\Users\dboll\AppData\Local\Temp\opencode\selftest\ui-fix\` (`cold-launch-light.png`, `admin-nav-light.png`, `citation-detail-light.png`, `court-form-citation-blank-light.png`, `court-form-municipal-light.png`, `court-form-district-light.png`, `court-form-other-light.png`, `court-calendar-saved-light.png`, `settings-presets-light.png`, `responsive/court-form-320-light.png`, `responsive/court-form-390-light.png`, `responsive/court-form-390-dark.png`, `responsive/court-form-390-large-text.png`, `responsive/court-form-768-tablet.png`, `responsive/court-form-1024-tablet.png`, `responsive/court-form-1440-desktop.png`, `responsive/settings-presets-320-light.png`).

## 7. Remaining limitations / owner actions
- **Physical iPhone/iPad verification still required** for the standalone bottom-navigation gap, real safe-area/inset behavior, software keyboard dismissal and native date/time picker appearance; browser emulation cannot prove the physical standalone issue is resolved.
- `support@cophub.app` routing, strict universal admin MFA, GitHub Actions Cloudflare secrets, tester emails and legal/Stripe approvals remain outstanding from the prior report.
- `.ics` exports for non-America/Chicago time zones use a generic VTIMEZONE offset fallback; America/Chicago (all current presets) uses exact DST rules.
- No new costs; no commercial launch; no marketing site changes.
