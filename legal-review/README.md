# CopHub LLC — Private Internal Legal Review Package

**Status:** DRAFTS — owner review and attorney review required. **Not attorney-approved. Not published as binding agreements. No mandatory acceptance is active against real users.**

**Company:** CopHub LLC (Kansas limited liability company)  
**Product:** CopHub™ — Your One-Stop Shop for Law Enforcement  
**Support:** support@cophub.app · **Website:** https://cophub.app · **Beta:** https://beta.cophub.app · **Future production:** https://app.cophub.app (not deployed)

> This folder is an internal review package, not legal advice and not a substitute for advice from qualified counsel. Do not deploy this folder to any public web root. Only `marketing/` is deployed to `cophub.app` and only the app build output is deployed to the beta Pages project.

## 1. What is in this package

| Review material | Location |
|---|---|
| All six owner-review Markdown drafts | [`../legal/documents/`](../legal/documents/) (generated exact copies in [`documents/`](documents/)) |
| Version/hash registry and immutable history | [`../legal/registry.json`](../legal/registry.json), [`../legal/history/index.json`](../legal/history/index.json), [`VERSION-HISTORY.md`](VERSION-HISTORY.md) |
| Private printable HTML/PDF review copies | [`previews/`](previews/), [`printable/`](printable/) |
| Owner approval checklist | [`OWNER-APPROVAL-CHECKLIST.md`](OWNER-APPROVAL-CHECKLIST.md) |
| Attorney review checklist and flagged issues | [`ATTORNEY-REVIEW-CHECKLIST.md`](ATTORNEY-REVIEW-CHECKLIST.md) |
| Insurance review checklist | [`INSURANCE-REVIEW-CHECKLIST.md`](INSURANCE-REVIEW-CHECKLIST.md) |
| Privacy data-flow audit & service-provider inventory | [`PRIVACY-DATA-FLOW-AUDIT.md`](PRIVACY-DATA-FLOW-AUDIT.md) |
| Data retention findings | [`DATA-RETENTION-FINDINGS.md`](DATA-RETENTION-FINDINGS.md) |
| Third-party content and open-source licensing audit | [`THIRD-PARTY-ASSET-LICENSING-AUDIT.md`](THIRD-PARTY-ASSET-LICENSING-AUDIT.md) |
| Security incident response procedures | [`SECURITY-INCIDENT-RESPONSE.md`](SECURITY-INCIDENT-RESPONSE.md) |
| Legal accuracy correction procedures | [`LEGAL-ACCURACY-CORRECTION-PROCEDURE.md`](LEGAL-ACCURACY-CORRECTION-PROCEDURE.md) |
| Account privacy request procedures | [`ACCOUNT-PRIVACY-REQUESTS-PROCEDURE.md`](ACCOUNT-PRIVACY-REQUESTS-PROCEDURE.md) |
| Third-party attribution notices | [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) |
| Completion report | [`../COPHUB-LEGAL-COMPLIANCE-IMPLEMENTATION.md`](../COPHUB-LEGAL-COMPLIANCE-IMPLEMENTATION.md) |

## 2. Current document status (all six)

| Document | Key | Version | Status | Approval status | Effective date | Acceptance context |
|---|---|---|---|---|---|---|
| Terms of Service and End User License Agreement | `terms_of_service` | 1.0 | draft | pending owner & attorney review | unassigned | core acceptance |
| Privacy Policy | `privacy_policy` | 1.0 | draft | pending owner & attorney review | unassigned | core acknowledgment (provided access) |
| Legal Accuracy and Law Enforcement Use Disclaimer | `legal_accuracy_disclaimer` | 1.0 | draft | pending owner & attorney review | unassigned | core acknowledgment |
| Acceptable Use and Confidential Information Policy | `acceptable_use_policy` | 1.0 | draft | pending owner & attorney review | unassigned | core acceptance |
| Subscription, Cancellation and Refund Policy | `subscription_refund_policy` | 1.0 | draft | pending owner & attorney review | unassigned | separate checkout consent (future; not active) |
| Private Beta Testing Agreement | `private_beta_testing_agreement` | 1.0 | draft | pending owner & attorney review | unassigned | separate beta-invitee acceptance |

The authoritative hashes are in `legal/registry.generated.json`, `legal/history/index.json`, and the Supabase `legal_document_versions` table. The supplied substantive legal wording was transcribed without independent rewriting; only Markdown headings, bullets and line breaks were added for rendering, and the "Effective Date" lines remain as supplied.

## 3. Publication gate — how drafts safely become public later

1. **Owner + attorney review** using the checklists and printable package. Record counsel feedback outside the substantive text.
2. **Owner decision and approval in Admin → Legal** (requires owner `admin@cophub.app` session elevated to AAL2 with the already-enrolled authenticator):
   - Open **Review draft** to read the complete document privately.
   - Click **Approve for publication**, then confirm the exact document/version in the confirmation dialog. This only marks the version `approved`; it stays private.
   - Click **Publish…**, enter an explicit effective date (today or a future date; never auto-assigned), check the confirmation box, and confirm. Immediate publication marks prior effective versions of that document `superseded`; a future date schedules the version while the prior version remains effective until that date.
3. **Public surfaces update dynamically**:
   - The beta app fetches active published documents from Supabase `legal_public_documents()` and caches them on-device for offline reading.
   - `cophub.app/legal/<slug>/` shells fetch the same published-only RPC; the draft text is never in marketing assets.
   - Drafts remain inaccessible to anon/authenticated direct table reads and to the public RPC.
4. **Rollback:** approved/published rows are intentionally not destructively edited. To correct a published agreement, publish a new version/effective date through the same process; historical rows and acceptance records remain. R2/app deployment rollback is unrelated to legal publication history.
5. **No Stripe, payment processing, commercial launch, or `app.cophub.app` deployment is activated by legal publication.**

## 4. What is implemented vs staged vs owner/attorney decisions

**Implemented and tested (browser emulation + live Supabase QA):** centralized version/hash registry and history; private admin review; MFA-gated approval/publication with confirmation and audit events; public RPC returning only published/effective documents; authenticated acceptance RPC with server-resolved document version/hash and server timestamps; RLS/immutability checks; idempotent duplicate handling; anonymous local-only acceptance; offline published-document cache; offline pending authenticated acceptance queue and reconnect sync; mandatory first-time/existing-user gate (activates only when core agreements are published and effective); decline/records-access path; beta invitation separate acceptance enforced server-side; Settings → Legal & Privacy; compact lookup notice and manual inaccuracy report; feature first-use warnings and export notices; admin Legal & Compliance section; marketing legal page shells and footer links.

**Staged pending approval:** all six documents remain drafts; no public agreement is active; public legal shells show "Not yet published"; the first-time gate is inactive against real users; the beta agreement is not active on real invitations; refund language is proposed only.

**Owner/attorney decisions (not made by this implementation):** substantive legal wording; effective dates; whether to adopt the $100 liability cap, indemnity, warranty disclaimers, governing law/venue, refund policy; insurance purchase; Stripe activation; final privacy retention periods; whether acceptance records should survive account deletion; third-party content licensing/terms conclusions; accessibility conformance claims.

## 5. Important boundaries

- No claim is made that these documents or implementation make CopHub legally compliant, CJIS compliant, attorney-approved, or protected against all liability.
- Anonymous local acceptances are **not** server-verified or tamperproof; authenticated acceptance records are server-written but should not be represented as guaranteeing legal enforceability.
- Local citations, drafts, appointments, notes, department profiles, fine schedules and backups remain on-device by design and are never uploaded by the legal feature.
- Internal QA scripts and synthetic test records were removed after testing; real owner drafts and owner admin/MFA were not modified.
