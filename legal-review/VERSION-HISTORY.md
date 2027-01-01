# CopHub Legal Document Version History

Source of truth: [`../legal/history/index.json`](../legal/history/index.json) and immutable content snapshots in [`../legal/history/snapshots/`](../legal/history/snapshots/). The build script appends history only when a document's normalized LF Markdown SHA-256 changes; previous snapshots are never overwritten.

## Current versions — all DRAFT v1.0

| Document | Key | Version | Status / approval | Effective date | SHA-256 | Bytes |
|---|---|---|---|---|---|---|
| Terms of Service and End User License Agreement | `terms_of_service` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `3d427c64393d267ec1e29bf946c54df27c1ef905a18a864058dc17743312ab41` | 10,686 |
| Privacy Policy | `privacy_policy` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `ea0b0d287b269450fb29f430e2fd473addad06471c087801157cd9579c6e7c8c` | 6,831 |
| Legal Accuracy and Law Enforcement Use Disclaimer | `legal_accuracy_disclaimer` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `cc644af216cf48ee1cd798658b6795e5f39dabf01740dee4c6e696e7be658b43` | 2,108 |
| Acceptable Use and Confidential Information Policy | `acceptable_use_policy` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `91c23528ddb4eb25e5351d5cba3316819a20bbe96bec3ee5ea8004bb6ff29cd5` | 2,590 |
| Subscription, Cancellation and Refund Policy | `subscription_refund_policy` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `41804142f9cf335764d631ee64e50fba7c699ca99a59ff68ebf1ad71fef78db7` | 2,919 |
| Private Beta Testing Agreement | `private_beta_testing_agreement` | 1.0 | draft / pending_owner_and_attorney_review | not assigned | `8630d198777753ae42d8f2fde42dd5cce9e5fa1aafe50a485a035710d2d6ee0d` | 3,081 |

Recorded: 2027-01-01 (initial owner-provided draft ingestion). No prior versions exist. No version has been approved, published, scheduled, superseded, or assigned an effective date.

## Versioning rules implemented

- Document identity: `document_key` (stable); human version: `version` (`x.y` / `x.y.z`); integrity: SHA-256 of normalized LF Markdown (trimmed trailing whitespace and a single final newline).
- Statuses supported: `draft`, `approved`, `scheduled`, `published`, `superseded`.
- Approval is separate from publication. Effective dates are explicit, never auto-assigned, and must be today/future.
- A new version is a new database row `(document_key, version)`; historical rows are preserved. Publishing a new immediately effective version marks prior active rows for that document `superseded`.
- A scheduled future version leaves the prior effective version active until the future date; the active-version query chooses the latest approved version with `effective_date <= current_date`.
- Routine app builds and legal database syncs never modify agreement versions/status/effective dates.
- Acceptance records tie to exact `document_key` + `document_version` + `document_hash`; an older acceptance never satisfies a newer version and is never rewritten.
- History snapshots and publication events are append-only by design; no automatic pruning is implemented for legal versions, publication events, or acceptance records.

## How to create a future version (after owner/attorney review)

1. Add a new version in `legal/registry.json` / new Markdown file path, retaining prior history.
2. Run `node scripts/legal/build-legal.mjs` (hashes, snapshots, SQL seed, previews, marketing shells).
3. Apply `legal/sql/seed-legal-documents.sql` to Supabase (updates/inserts drafts only; will not overwrite approved/published rows).
4. Review and publish through Admin → Legal with explicit effective date after owner approval.
