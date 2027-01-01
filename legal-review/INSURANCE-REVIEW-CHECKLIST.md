# Insurance Review Checklist — CopHub LLC

**Purpose:** Owner-facing checklist to obtain quotations and evaluate coverage **before commercial launch and before expanded professional beta use**. No insurance has been purchased and no expense is authorized by this package. This is not insurance advice; confirm coverage/exclusions in writing with a licensed broker and carrier.

## 1. Coverage types to quote

- [ ] **Technology Errors & Omissions (Tech E&O) / Professional Liability** — software/services liability, negligent acts/errors/omissions, inaccurate content/reference data, failure to perform.
- [ ] **Cyber Liability** — data breach/security incident response, privacy liability, network security, ransomware/extortion, business interruption, regulatory investigation/defense, notification costs, credit monitoring if required.
- [ ] **Commercial General Liability (CGL)** — third-party bodily injury/property damage (note expected exclusions for professional services/cyber/intangible property; confirm if needed for beta/office operations).
- [ ] **Optional Intellectual Property coverage** — defense/enforcement for trademark/copyright/trade-secret or advertising injury; evaluate cost/benefit and whether needed before/after trademark filing.
- [ ] Consider Umbrella/Excess liability, Workers' Compensation (if employees), and Employment Practices Liability (if hiring) as business grows.

## 2. Key underwriting questions to ask brokers/carriers

- [ ] Does Tech E&O cover **incorrect or outdated statutes/regulations/case law**, legal-reference summaries, effective-date classification errors, and inaccurate legislative/News updates?
- [ ] Does coverage extend to **optional cloud/AI/automation processing**? (CopHub currently uses no external AI, no telemetry/analytics, and local OCR; confirm future changes trigger notice.)
- [ ] Does Tech E&O/Cyber cover **software defects and interruptions**, including offline database/entitlement failures and data loss on a user's device (where CopHub does not store local records)?
- [ ] Are **incorrect fine calculations, court-cost/fine-schedule imports, citations, or court scheduling defaults** covered, or excluded as professional/legal services?
- [ ] Is there coverage for **missed or inaccurate Court Calendar reminders, exported calendar events, subpoenas, appearances, or scheduling changes**, and what disclaimers/contracts do underwriters require?
- [ ] Does coverage respond to **alleged wrongful enforcement actions, arrests, searches, detentions, civil-rights violations, or constitutional claims** allegedly linked to reliance on CopHub? Is law-enforcement/professional-liability use excluded? Is a specific endorsement needed?
- [ ] Are **government/public-entity customers** and their employees covered or excluded? Any immunity/indemnification issues?
- [ ] Does Cyber cover **confidential law-enforcement information, criminal justice information (CJI), or CJIS-related incidents** even though CopHub is not CJIS-compliant and prohibits entering restricted data? What exclusions apply to CJI/PCI/PHI?
- [ ] Are **unauthorized account access, credential compromise, MFA bypass, identity theft, phishing, or third-party provider breaches** (Cloudflare, Supabase, Resend, Gmail, future Stripe) covered? How are vendor incidents allocated?
- [ ] Are **defense costs** inside or outside the liability limit? What are retention/deductible, aggregate/per-claim limits, and extended reporting period options?
- [ ] Does coverage include **regulatory defense/investigations, privacy-rights requests, data-breach notification obligations, and legal-defense expense** for consumer complaints or state AG inquiries?
- [ ] Does coverage apply to **pre-release/beta software, complimentary users, and free users**? Are beta/private-launch activities disclosed and accepted by underwriters?
- [ ] Are **trademark/copyright infringement, domain disputes, and IP claims** covered (or available via optional IP coverage)?
- [ ] Does coverage apply **worldwide**, and does it cover users/agencies outside Kansas (planned future expansion)?
- [ ] What **minimum security controls** are required (MFA, encryption, RLS, retention/backup, incident response, vendor management)? Compare to actual controls in `COPHUB-LEGAL-COMPLIANCE-IMPLEMENTATION.md` / `PRIVACY-DATA-FLOW-AUDIT.md`.
- [ ] Are **contracts with customers/agencies** required to include specific disclaimers, liability caps or insurance certificates? Confirm interaction with Terms §17 ($100 cap) and §18 indemnity.

## 3. Exposure considerations to disclose honestly to broker

- [ ] Private beta currently active; six legal documents are drafts, not attorney-approved/published; no paid subscriptions/Stripe active; no commercial launch.
- [ ] CopHub is an independent reference/productivity tool, **not** a government agency, law firm, official records system, or CJIS-approved system; local citations/calendar/fine schedules are stored on user devices, not server-side.
- [ ] Optional accounts use Supabase (email, membership, invitations, devices, security events, legal acceptances); hosting/CDN/R2 via Cloudflare; email delivery via Resend; support via Cloudflare Email Routing/Gmail.
- [ ] Local-only records include citation records, drafts, notes, appointments, department profiles, fine schedules and backups. No automated retention/pruning is implemented for legal acceptances/invitations; provider logs have unknown/vendor-dependent retention.
- [ ] Browser emulation and backend QA testing performed; physical-device and formal accessibility/security certifications not performed.
- [ ] No insurance coverage currently in place (owner to confirm existing business/personal policies and any gaps).

## 4. Quote comparison sheet

| Carrier/quote | Tech E&O limit / retention | Cyber limit / retention | CGL limit / retention | Optional IP | Premium (annual) | Key exclusions / conditions |
|---|---|---|---|---|---|---|
| Quote 1 |  |  |  |  |  |  |
| Quote 2 |  |  |  |  |  |  |
| Quote 3 |  |  |  |  |  |  |

## 5. Owner decision record

- [ ] Obtain quotes before commercial launch; evaluate whether private beta should remain complimentary/invitation-only until minimum Tech E&O + Cyber coverage is bound.
- [ ] Do **not** purchase or incur premium expense until owner reviews quotes and explicitly approves budget.
- [ ] Calendar annual review and notify insurer of material changes: Stripe/payments, external AI, analytics, public registration, new states, server-side storage of user records, mobile app store distribution.

**Owner:** ______________________ **Date:** ______________ **Broker:** ______________________
