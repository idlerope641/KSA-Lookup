# CopHub™ changelog

All notable application releases use semantic versioning. Routine legal-database synchronization updates build metadata and source-status timestamps without incrementing the application version.

## 2.1.0 — 2026-12-31

**CopHub™ rebranding and cloud-ready beta**

- Rebranded as **CopHub™ — Your One-Stop Shop for Law Enforcement.** with a navy blue and gold identity, new abstract hub-mark app icon, favicon and social sharing card; centralized branding in `lib/branding.ts` and `app/brand.css`.
- Updated Welcome, Settings/About, sharing sheets, admin/account screens, PWA manifest, page metadata, email templates, backup filenames, `.ics` exports and documentation. User-facing KSA Lookup branding was replaced while statutory K.S.A./K.A.R. terminology was preserved.
- CopHub Free / CopHub Pro membership labels, optional email-code accounts, beta invitations, complimentary memberships and server-verified Admin dashboard remain inactive until the separate CopHub Supabase project is provisioned; anonymous lookup never requires an account.
- Court Calendar: local month/week calendar, recurring court dates with exceptions, citation links, searchable history and privacy-conscious `.ics` export.
- Encrypted backup/migration includes court appointments, drafts, department/fine-schedule data and preferences with legacy KSA Lookup backup compatibility.
- Cloudflare Pages project `cophub-beta`, R2 bucket `cophub-legal-beta`, shared content-addressed legal packages (skip-unchanged uploads, atomic manifest publication), R2-only legal sync workflow and `beta.cophub.app` custom-domain configuration prepared; live provisioning requires Cloudflare/Supabase authentication and R2 billing approval.
- Nationwide-ready state registry with Kansas as the only operational state. Background push notifications remain intentionally excluded.

## 2.0.0 — 2026-12-31

**Statewide expansion and reliability release** (KSA Lookup brand, prior release)

- Complete 89-chapter K.S.A. corpus (45,013 unique official records from 45,014 inventory entries) and all-agency K.A.R. corpus (117 agencies / 18,934 policies) with selective offline datasets.
- Legal Database presets, customizable chapter/agency coverage, enabled/disabled grouping, and simplified My Profile / All Laws search modes with dynamic coverage indicators.
- Compact iOS-style Settings, corrected 51 × 31 toggle switches, segmented controls, light/dark/Auto themes and mobile layouts.
- Department configuration, manual court costs, local fine-schedule import (photo, PDF, Excel, CSV, manual), and fine/surcharge/court-cost/speeding integration.
- Share App Only and Share App & Department Profile with optional password protection, onboarding import, encrypted backup compatibility and clear fallback behavior.
- Legislative News from the official Kansas Legislature API, Kansas Register/proposed K.A.R. monitoring, KDWP snapshots, CourtListener-supported case-law updates and federal references, with status labels, read/unread state, manual refresh and freshness warnings.
- Local-only citations, drafts and encrypted backups; no analytics, external AI, paid APIs, added servers or background push notifications.
- Court Calendar and origin-migration backup extras introduced late in the 2.0.0 cycle.

## 1.0.0 — 2026-12-30

**Statewide Beta foundation**

- Full K.S.A. and K.A.R. source integration, Legal Database presets, selective lazy loading, local fine schedule import, and Beta-only deployment workflow.
