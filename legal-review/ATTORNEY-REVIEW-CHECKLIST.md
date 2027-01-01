# Attorney Review Checklist — CopHub LLC Legal Infrastructure

**Privileged/internal review aid — not legal advice.** These are owner-provided drafts and implementation descriptions for licensed Kansas counsel (and privacy/insurance specialists as needed). All six documents remain DRAFTS, unapproved and unpublished. Do not represent this package as attorney-approved.

## 1. Entity, product and contracting basics

- [ ] Confirm CopHub LLC legal name, Kansas formation/standing, registered agent, principal address, contracting authority, and whether any DBA/foreign qualification is needed.
- [ ] Confirm product/service description and marketing claims (`cophub.app`, private beta `beta.cophub.app`; future `app.cophub.app` not deployed) are consistent with actual operation.
- [ ] Confirm `support@cophub.app` as official contact and `admin@cophub.app` kept private.
- [ ] Confirm trademark usage: **CopHub™** (no ® claim; registration not independently verified). Consider trademark clearance/registration.
- [ ] Confirm whether clickwrap/scrollwrap acceptance design (unchecked checkbox, complete docs linked before acceptance, separate beta checkbox, server-recorded acceptance) is sufficient for enforceability of each agreement.
- [ ] Confirm whether separate checkout consent for recurring charges must be a distinct checkbox and how it should be archived when Stripe is later enabled.

## 2. Flagged substantive provisions

### Kansas consumer protection and UCC/consumer rights
- [ ] Review Kansas Consumer Protection Act implications (K.S.A. 50-623 et seq.) including disclosures, unconscionable acts, disclaimers and limitation-of-liability limits.
- [ ] Review whether CopHub users are consumers or business/professional users, and whether any provisions are unenforceable against either.
- [ ] Review refund/cancellation language and proposed seven-day first-purchase refund for state/federal auto-renewal and consumer rules.

### Limitation of liability / $100 minimum cap / warranties
- [ ] Review §16 warranty disclaimers (**AS IS / AS AVAILABLE**, merchantability, fitness, non-infringement) and enforceability under Kansas law, especially for personal injury, gross negligence, willful misconduct, fraud, or statutory rights.
- [ ] Review §17 limitation of liability, including the **greater of 12-month fees or $100** cap. Flag: free/beta users pay $0, so $100 minimum governs; confirm enforceability, conspicuousness and whether cap should differ for beta/free users.
- [ ] Confirm exclusion of indirect/incidental/special/consequential/punitive damages and carve-outs.
- [ ] Confirm whether liability for inaccurate legal information, missed court dates, citation/fine errors or civil-rights claims is adequately addressed or should be expressly carved out/insured.

### Indemnification
- [ ] Review §18 user indemnity scope, notice/control provisions, and **limits on government/public employee indemnification** under Kansas law. Confirm no indemnity for CopHub's own negligence/unlawful conduct.
- [ ] Consider whether CopHub should have reciprocal IP indemnity or whether that is commercially undesirable.

### Governing law and disputes
- [ ] Review Kansas choice of law, venue/forum and informal-resolution clause. Consider whether arbitration, class-action waiver, small-claims carve-out or consumer-forum protections are appropriate; none is currently drafted.
- [ ] Confirm enforceability of Kansas forum selection for out-of-state users and government entities.

### Professional reliance / law-enforcement / civil rights
- [ ] Review no-legal-advice, no-sole-reliance, independent-verification and law-enforcement responsibility provisions (§§3–5 ToS; Disclaimer; AUP; Beta Agreement).
- [ ] Assess risk allocation for alleged wrongful arrests, searches, seizures, citations, use-of-force, charges, warrant affidavits, testimony, civil-rights violations or fine miscalculations; confirm whether additional warnings, training/terms or insurance are needed.
- [ ] Confirm no statement implies government approval, official publication status, or agency endorsement.
- [ ] Confirm whether users need affirmative representation of authority/agency authorization; whether agency-level licensing or procurement rules apply.
- [ ] Review whether law-enforcement use triggers CJIS Security Policy, state CJIS/NCIC requirements, 28 C.F.R. Part 20, or agency contracts. **CopHub is not represented as CJIS compliant or approved for criminal justice information.**

### Confidential information / privacy
- [ ] Review AUP confidential-information restrictions and Beta Agreement test-information rules.
- [ ] Review Privacy Policy against actual data flows and retention findings in `PRIVACY-DATA-FLOW-AUDIT.md` / `DATA-RETENTION-FINDINGS.md`.
- [ ] Review privacy request/identity verification procedures, account deletion vs local-device records, legal hold/retention, and whether acceptance records should survive deletion.
- [ ] Review whether anonymous Supabase requests/marketing legal page RPC calls and provider logging require additional disclosure.
- [ ] Review breach notification obligations (Kansas K.S.A. 50-7a-01 et seq. and other applicable state laws) and incident response plan.
- [ ] Review children's privacy (CopHub intended for adults 18+; COPPA not directed to children) and accessibility (ADA/WCAG/state accessibility requirements) — no formal audit/certification performed.

### Automatic renewal, cancellation, refunds and payment (future Stripe)
- [ ] Review automatic-renewal disclosure, affirmative consent, online cancellation mechanism, price-change advance notice, taxes/total charge disclosure, free-trial rules, and refund language under Kansas/federal/other-state rules (e.g., ROSCA, state ARL laws) before activation.
- [ ] Confirm **Stripe is not active**; seven-day first-purchase refund is a proposed policy only, not an activated commitment.
- [ ] Confirm no auto-conversion of beta/complimentary users to paid; expiration preserves local records/export as feasible.
- [ ] Confirm whether terms should be incorporated by reference at checkout and whether separate subscription agreement acceptance is required.

### Beta testing
- [ ] Review Private Beta Testing Agreement (voluntary, pre-release defects, no charge, feedback license, confidentiality/private access, data preservation, termination).
- [ ] Confirm server-side separate beta acceptance before invitation redemption and preservation of invitation email-binding/expiration/single-use behavior.

## 3. Intellectual property, content and licensing

- [ ] Confirm ownership of CopHub code, branding/icon assets, documentation, domain names and original content; consider IP assignment/contractor agreements.
- [ ] Review `THIRD-PARTY-ASSET-LICENSING-AUDIT.md` and `THIRD_PARTY_NOTICES.md`.
- [ ] Review public-domain status of Kansas statutes/regulations, federal references, KDWP materials and judicial opinions versus copyrighted headnotes/editorial enhancements.
- [ ] Review **CourtListener / Free Law Project** feed terms, rate limits, redistribution/commercial-use restrictions and attribution requirements.
- [ ] Review Kansas official source terms/robots/API access restrictions (including current KAR 403/405 behavior; CopHub preserves prior verified data and does not bypass access controls).
- [ ] Review open-source dependency licenses (MIT/Apache-2.0/MPL/LGPL/CC-BY/CC0/BlueOak etc.) for notice, source-availability and distribution obligations; confirm no GPL/AGPL incompatibility.
- [ ] Confirm no claim of registered trademark (`®`) unless registration verified; only ™ used.

## 4. Accessibility and consumer disclosure

- [ ] Review whether app/marketing legal documents and acceptance UI present meaningful notice, accessible controls, readable text and independent scrolling; browser emulation testing is not a formal ADA/WCAG conformance audit or physical-device/assistive-technology certification.
- [ ] Confirm legal pages on `cophub.app` remain labeled pending until published; drafts must not be exposed in public assets, JS bundles, unauthenticated API responses or marketing routes.
- [ ] Confirm privacy policy and terms are available in a printable/archivable format for users and counsel.

## 5. Attorney sign-off record

| Document/version | Reviewed hash prefix | Approved as-is / changes required | Counsel name/date |
|---|---|---|---|
| Terms of Service v1.0 | `3d427c64393d…` |  |  |
| Privacy Policy v1.0 | `ea0b0d287b26…` |  |  |
| Legal Accuracy Disclaimer v1.0 | `cc644af216cf…` |  |  |
| Acceptable Use Policy v1.0 | `91c23528ddb4…` |  |  |
| Subscription/Refund Policy v1.0 | `41804142f9cf…` |  |  |
| Private Beta Testing Agreement v1.0 | `8630d1987777…` |  |  |

**Note:** Any substantive change requires a new document version/hash, re-review and owner approval/publish with explicit effective date. No attorney approval has been entered in the system as of this package.
