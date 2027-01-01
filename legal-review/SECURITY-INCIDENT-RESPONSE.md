# Security Incident Response & Owner Checklist — CopHub LLC

**Status:** Internal operational procedure. Not legal advice. No external notification, admission or liability determination may be sent automatically or without owner/counsel review. This plan does **not** certify CJIS, HIPAA, PCI or any security standard.

## 1. Scope / examples

Suspected or confirmed:
- Unauthorized account access, stolen/leaked sign-in codes, session/token compromise, MFA bypass/factor loss.
- Exposed secrets (Cloudflare API token, Supabase service/management tokens, Resend credentials, GitHub tokens, entitlement signing key).
- Supabase/Cloudflare/R2/Pages misconfiguration or outage causing unauthorized data exposure.
- Accidental confidential information disclosure via support email, shared department profile, exported backup/calendar file, or misdirected invitation.
- Malware/compromise on owner device/mailbox or dependency supply-chain issue.

## 2. Immediate triage (first 30–60 minutes)

- [ ] **Safety first:** if imminent risk to life/physical safety, contact appropriate emergency/agency contacts. CopHub is not an emergency service.
- [ ] Record date/time UTC, reporter, affected system/accounts, initial facts (label confirmed vs suspected; do not speculate).
- [ ] **Preserve evidence before changing systems when safe:** screenshots, timestamps, request/audit IDs, relevant `audit_log`/`security_events`/`legal_publication_events` rows, email headers, export/file copies. Do not copy confidential records into chat or support email.
- [ ] Do **not** send external notices, admit liability, or promise outcomes. Escalate to owner immediately.
- [ ] Containment (choose least disruptive, document each action):
  - Suspected account compromise: revoke sessions via Supabase Auth admin/user sign-out, verify MFA factors (do not delete owner's verified factor unless replacing intentionally and with owner approval), remove unknown devices using admin/device controls, reset exposed email/account access.
  - Suspected admin compromise: disable/rotate admin access only after preserving evidence; check `app_admins`, `audit_log`, legal publication events, membership/invitation changes.
  - Suspected secret exposure: rotate only affected secret (GitHub secret, Supabase key, Resend, Cloudflare token) using least privilege; never paste secrets in chat/source/issues; update GitHub Actions secrets and rerun/verify workflows.
  - Suspected legal document/acceptance tampering: compare `legal_document_versions` hashes with `legal/history` snapshots; check `legal_publication_events`/audit log; unpublish/supersede only through owner MFA-authorized process; preserve DB snapshot.
  - Suspected confidential information via support email: do not forward contents; quarantine/delete per owner/counsel instruction after preserving minimal evidence metadata; advise sender/agency if approved by owner/counsel.
- [ ] If evidence suggests a **legal hold/litigation**, suspend any deletion/pruning of relevant records (including scheduled `prune_security_logs` if appropriate) after consulting counsel.

## 3. Investigation & risk assessment

- [ ] Identify data categories potentially affected: account email/profile/membership/invitation/device/security/audit records; legal acceptance records; **local citations/calendar/department/backups are on user devices and not stored on CopHub servers**, but may be exposed if a user device/export was compromised.
- [ ] Determine whether restricted CJI/confidential information was involved (CopHub prohibits entering it and is not CJIS compliant); if yes, involve counsel and affected agency promptly; do not inspect/retain restricted data beyond what is necessary/authorized.
- [ ] Determine number/type of users/agencies affected; whether public legal data/R2 integrity is affected; whether service availability/manifest/rollback is needed.
- [ ] Consult qualified counsel on breach notification obligations (e.g., Kansas breach notification K.S.A. 50-7a-01 et seq., contractual/agency obligations, other state laws). **Notification decisions belong to owner + counsel**, not automated scripts.
- [ ] Notify insurers/broker per policy requirements if coverage applies (no insurance currently purchased/confirmed).

## 4. Remediation & recovery

- [ ] Patch root cause, validate authorization/RLS/RPC tests and regression suites, rotate affected credentials, restore from verified backup if needed.
- [ ] For R2 corruption/tampering: use `scripts/infra/rollback-r2.mjs` to restore a verified release; run live verification; do not delete version history.
- [ ] For app regression: roll back via Cloudflare Pages previous deployment / git checkpoint `pre-legal-compliance-b8601f1` or later approved checkpoint; verify build/version and smoke tests.
- [ ] Confirm removal of unauthorized access and clean synthetic/test artifacts; record what changed with timestamps and actor.

## 5. Owner notification templates & decisions (do not auto-send)

- [ ] Owner decides whether/which external notices (affected users, agencies, processors, regulators, law enforcement) are required and their wording with counsel.
- [ ] Keep communications factual, minimal, and approved; no admission of liability or guarantee.
- [ ] Document incidents in an internal owner register (date, timeline, data categories, root cause, remediation, notification decision, counsel/insurer contact). Do not store passwords/tokens in the register.

## 6. Key contacts / access notes

- Owner: `admin@cophub.app` (private; MFA verified authenticator; never publish).
- Support/privacy/security reports: `support@cophub.app` (users can use Settings → Legal & Privacy security incident mailto).
- Vendor dashboards: Cloudflare (Pages/R2/Email Routing/DNS), Supabase project `mdbwcekjixwappvlyxau`, Resend, GitHub repo, Google Gmail mailbox.
- Never request or accept passwords, one-time codes, authenticator codes or restricted records from users in support channels.

## 7. Post-incident review

- [ ] Complete written post-incident review; identify preventive actions, tests, logging/monitoring gaps.
- [ ] If data practices changed, update Privacy Policy/legal documents via versioned owner/attorney review and publish with explicit effective date.
- [ ] Confirm backups/rollback checkpoints and incident plan reviewed again annually or after material change.
