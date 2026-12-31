# KSA Lookup changelog

All notable application releases use semantic versioning. Routine legal-database synchronization updates build metadata and source-status timestamps without incrementing the application version.

## 2.0.0 — 2026-12-31

**Statewide expansion and reliability release**

- Complete 89-chapter K.S.A. corpus (45,013 unique official records from 45,014 inventory entries) and all-agency K.A.R. corpus (117 agencies / 18,934 policies) with selective offline datasets.
- Legal Database presets, customizable chapter/agency coverage, enabled/disabled grouping, and simplified My Profile / All Laws search modes with dynamic coverage indicators.
- Compact iOS-style Settings, corrected 51 × 31 toggle switches, segmented controls, light/dark/Auto themes and mobile layouts.
- Department configuration, manual court costs, local fine-schedule import (photo, PDF, Excel, CSV, manual), and fine/surcharge/court-cost/speeding integration.
- Share App Only and Share App & Department Profile with optional password protection, onboarding import, encrypted backup compatibility and clear fallback behavior.
- Legislative News from the official Kansas Legislature API, Kansas Register/proposed K.A.R. monitoring, KDWP snapshots, CourtListener-supported case-law updates and federal references, with status labels, read/unread state, manual refresh and freshness warnings.
- Local-only citations, drafts and encrypted backups; no analytics, external AI, paid APIs, added servers or background push notifications.
- Court Calendar: local-only month/week calendar, appointment management, recurring court dates with per-occurrence exceptions, searchable history, citation associations and standards-based `.ics` export for Apple Calendar, Google Calendar and Outlook (one-way snapshots).
- Encrypted backup/migration now includes court appointments, citation draft, department/fine-schedule data and preferences while remaining compatible with older backups.
- Nationwide-ready state registry (all 50 states; Kansas remains the only operational state) and optional account/invitation/membership/Admin architecture with signed offline entitlement verification. Optional cloud accounts remain inactive on builds without Supabase configuration; anonymous Free access never requires an account.
- Cloudflare Pages/R2 and Supabase deployment configuration, R2 legal-package builder (219 verified content-addressed packages, ~26.3 MiB compressed for Kansas) and setup/cost documentation prepared; actual Cloudflare/Supabase provisioning requires account credentials and approvals.

## 1.0.0 — 2026-12-30

**Statewide Beta foundation**

- Full K.S.A. and K.A.R. source integration, Legal Database presets, selective lazy loading, local fine-schedule import, and Beta-only deployment workflow.
