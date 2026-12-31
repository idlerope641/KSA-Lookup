# CopHub™

**CopHub™ — Your One-Stop Shop for Law Enforcement.**

CopHub is a Kansas law-enforcement legal reference and officer productivity PWA (formerly KSA Lookup). Kansas is the only operational state; the application is architected for additional states through a 50-state registry.

## Features

- Verified Kansas Statutes (K.S.A., 89 chapters / 45,013 unique records), Kansas Administrative Regulations (K.A.R., 117 agencies / 18,934 policies), KDWP snapshots, appellate case-law metadata/excerpts, federal references and legislative/regulatory News with freshness warnings.
- My Profile / All Laws search, exact citation lookup, Legal Database presets and selective offline downloads.
- Department profiles, fine-schedule import (photo/PDF/Excel/CSV/manual), court-cost and multiple-charge calculations.
- Local citations, drafts, encrypted backups and origin-migration backups.
- Court Calendar (month/week, recurring dates, exceptions, citation links, searchable history, privacy-conscious `.ics` export).
- Optional CopHub Free / CopHub Pro accounts, beta invitations, complimentary memberships and a server-verified Admin dashboard (only active when Supabase is configured; anonymous lookup never requires an account).
- Navy blue and gold CopHub identity, light/dark/Auto themes and large-text accessibility.

## Local development

```bash
npm ci
npm run build        # static export to ./out (GitHub Pages paths by default)
npm run test:infra   # core branding/calendar/entitlement/backup + R2 package tests
```

Cloudflare beta build (root path, `beta.cophub.app`):

```bash
NEXT_PUBLIC_BASE_PATH="" NEXT_PUBLIC_APP_ENV=beta NEXT_PUBLIC_DEPLOY_TARGET=cloudflare-beta npm run build
node scripts/infra/stamp-cloudflare.mjs --out out
node scripts/infra/package-r2.mjs --env beta
```

## Infrastructure and deployment

- **`COPHUB-DEPLOYMENT.md`** — current CopHub deployment runbook, required manual actions, pricing, verification evidence and rollback.
- **`STATEWIDE-INFRASTRUCTURE.md`** — architecture, R2 packaging/cost background and earlier setup details (CopHub names take precedence where they differ).
- **`STATEWIDE-PROGRESS.md`**, **`STATEWIDE-COMPLIANCE-MATRIX.md`** — implementation history and requirement checklists.

Live beta target: https://beta.cophub.app (Cloudflare Pages project `cophub-beta`, R2 bucket `cophub-legal-beta`); apex `cophub.app` and `www.cophub.app` are reserved for future public launch / coming-soon. Existing KSA Lookup production and GitHub Pages beta remain protected until explicitly approved.

Brand configuration is centralized in `lib/branding.ts`; user-facing strings and assets should read from it.
