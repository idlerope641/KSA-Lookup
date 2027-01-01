# Owner Approval Checklist — CopHub LLC Legal Documents

**Purpose:** Practical owner-facing checklist before approving/publishing any document. Complete this with qualified counsel review; this checklist is not legal advice.

## A. Before review

- [ ] Confirm exact legal entity name, Kansas formation status, registered agent, principal office and signatory authority for **CopHub LLC**.
- [ ] Confirm public contact `support@cophub.app` is monitored and that `admin@cophub.app` remains private/not published.
- [ ] Confirm product naming: **CopHub™** (never ® unless registration is independently verified), slogan, `cophub.app`, `beta.cophub.app`, future `app.cophub.app` (not deployed).
- [ ] Confirm planned pricing for future subscriptions: Free $0, Pro Monthly $1.99, Pro Annual $14.99; no payment/Stripe active during private beta.
- [ ] Read the six drafts in `legal-review/printable/cophub-legal-review-package.html`/PDFs and record requested changes for counsel; do not edit substantive language without counsel direction.

## B. Document-by-document owner decisions

### Terms of Service and End User License Agreement v1.0
- [ ] Confirm eligibility (18+) and official-use agency authorization responsibility.
- [ ] Confirm service description, no-legal-advice and law-enforcement responsibility sections reflect intended operation.
- [ ] Confirm license restrictions (no resale, no circumvention, no account sharing) match device-limit and membership controls.
- [ ] Confirm local-storage, department-profile, Court Calendar, third-party services and IP sections match actual product behavior.
- [ ] Confirm warranty disclaimer, limitation of liability (including **$100 minimum cap**), indemnification, suspension/termination, changes and Kansas governing-law/dispute language with counsel.
- [ ] Confirm whether a separate arbitration/class-action provision is desired (not currently included).

### Privacy Policy v1.0
- [ ] Review the **Privacy Data-Flow Audit** and **Data Retention Findings** in this folder.
- [ ] Decide/confirm actual retention periods for account/membership/invitation/device/acceptance records, support email, and provider logs; current policy uses flexible wording where automated deletion is not implemented.
- [ ] Decide whether legal acceptance records should survive account deletion (currently `legal_acceptances` cascades on auth-user deletion). Record decision for counsel.
- [ ] Confirm state privacy law applicability (e.g., Kansas consumer privacy, breach notification, minors) and required request procedures.
- [ ] Confirm disclosure of anonymous Supabase RPC requests made by the app/marketing legal pages and provider technical logs.
- [ ] Confirm no sale/targeted advertising and no analytics currently active.

### Legal Accuracy and Law Enforcement Use Disclaimer v1.0
- [ ] Confirm accuracy limitations, independent-verification emphasis and no-sole-reliance warnings are acceptable for law-enforcement use.
- [ ] Confirm CJIS/confidential-information statement is accurate (CopHub is **not** represented as CJIS compliant).
- [ ] Confirm support email is appropriate for inaccuracy reports.

### Acceptable Use and Confidential Information Policy v1.0
- [ ] Confirm prohibited-conduct list, confidential-information categories and agency-responsibility provisions.
- [ ] Confirm alignment with actual local-only design and export warnings.

### Subscription, Cancellation and Refund Policy v1.0 (proposed, future)
- [ ] Decide whether to adopt the **seven-calendar-day first-purchase refund** proposal; it is not an activated commitment.
- [ ] Confirm automatic-renewal disclosure/consent design, cancellation path (online/portal), price-change notice and tax disclosure before Stripe activation.
- [ ] Confirm annual/monthly renewal cancellation rules and any state-specific auto-renewal requirements with counsel.
- [ ] Do **not** activate Stripe or collect payment until approved terms and required disclosures are published.

### Private Beta Testing Agreement v1.0
- [ ] Confirm beta access is voluntary, complimentary/temporary, not automatically converted to paid, and no charge without separate authorization.
- [ ] Confirm feedback license and confidentiality/private-access restrictions.
- [ ] Confirm separate beta acceptance requirement for beta invitations is desired; no real invitation enforces it until this agreement is approved, published and effective.

## C. Approval and publication actions (owner-only, MFA)

- [ ] Confirm owner `admin@cophub.app` can sign in and verify the existing enrolled authenticator (AAL2). Do not reset/remove the verified factor.
- [ ] In **Admin → Legal → Legal & Compliance**, review each draft with **Review draft** and confirm version/hash shown matches counsel-reviewed printable copy.
- [ ] Click **Approve for publication** only for documents approved by owner/counsel; confirm the dialog. Approval alone does not publish.
- [ ] For each approved document, click **Publish…**, choose the explicit effective date (today/future; never auto-assigned), check the confirmation box, confirm. Record the action note (e.g., counsel sign-off reference).
- [ ] Verify public Page and app behavior after publication: published docs readable in app Settings → Legal & Privacy and at `cophub.app/legal/<slug>/`; drafts still hidden; first-time gate activates only when all core required docs are effective; beta agreement enforced only on beta invitations.
- [ ] Verify Admin → Legal acceptance/renewal counts and publication history; export/screenshot evidence for records.
- [ ] Publish approved Subscription/Refund Policy before any future paid subscriptions launch; keep Stripe off until separately approved.

## D. Never do without separate review

- [ ] Do not hand-edit substantive legal wording in `legal/documents/` unless tracked as a new version with counsel involvement.
- [ ] Do not assign an effective date or click Publish merely to preview; use **Review draft** for preview.
- [ ] Do not represent drafts as attorney-approved, effective, or binding; do not represent CopHub as CJIS compliant, fully secure, or liability-proof.
- [ ] Do not publish `legal-review/` or its printable HTML/PDFs; it is internal only.
- [ ] Do not modify My 10-21, email infrastructure, owner MFA, memberships, citations, Court Calendar, department profiles, offline entitlements, storage identifiers, or app manifest identity/scope for legal work.

**Owner sign-off:** ______________________________  **Date:** ______________  
**Counsel reference / date:** ______________________________
