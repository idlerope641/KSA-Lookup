# Account Privacy Requests Procedure — CopHub LLC

**Status:** Internal owner procedure. Not legal advice. No destructive account deletion is offered self-service or automated. Owner must verify identity, check legal holds, document decisions and never delete data without confirmation/authorization and safeguards. Requests: **support@cophub.app** (also linked in Settings → Legal & Privacy as **Privacy Request** and **Security Incident Report**).

## 1. Intake & acknowledgment

- [ ] Log request date, requester contact email, request type (access / correction / deletion / membership data / device removal / security incident), and channels. Do not ask for passwords, one-time codes, authenticator codes or government IDs beyond what is reasonably necessary.
- [ ] Acknowledge receipt using `support@cophub.app`; do not disclose account existence/data to an unverified requester. Do not include confidential law enforcement information in email.
- [ ] If request is actually a security incident, follow `SECURITY-INCIDENT-RESPONSE.md`.

## 2. Identity verification (before disclosure or deletion)

Use proportionate verification via the account's registered email and, when available, an authenticated signed-in session or another factor:
1. Confirm the request comes from the account email (reply from same address or verified in-app signed-in state).
2. For sensitive actions (account deletion, full data export, device removal), require a fresh sign-in confirmation/link sent to the registered email and, if enrolled, verified MFA (AAL2). Do not disable MFA as part of verification.
3. If identity is uncertain, request additional non-sensitive confirmation or decline; document rationale. Never send account data to a different email merely because someone requests it.
4. If the account belongs to an agency or someone else (e.g., employer-owned email), consider authorization/legal process before disclosure/deletion; consult counsel.

## 3. What exists on servers vs on-device (explain clearly to requester)

**Server-side (Supabase project `mdbwcekjixwappvlyxau`):**
- Account email, account ID, display name if provided, primary state, profile timestamps.
- Membership tier/source/start/expiry/revocation/device_limit.
- Invitation records (recipient name/email/agency/notes/status/dates; invitation token only stored as hash; cannot recover plaintext link).
- Registered device labels, dates, hashes of installation identifiers.
- Security events (90-day auto-prune), admin audit entries (365-day auto-prune except bootstrap), device-link code hashes.
- Legal acceptance records (document key/version/hash, acceptance type, environment/interface version, server timestamp) and aggregate admin review; legal versions/publication events are not user-specific but admin publication notes/IDs may reference administrators.
- Infrastructure/provider logs as described in Privacy Audit (Supabase/Cloudflare/Resend/Gmail/GitHub; actual retention may be provider/plan dependent).

**Local-only on user's device/browser (CopHub cannot retrieve, export remotely, or delete):**
- Citations, citation drafts/history, private notes, Court Calendar appointments/overrides, department profiles, fine schedules, local ordinances, court presets, preferences/favorites, downloaded legal datasets, encrypted backup files/exports, first-use dismissals and other `ksa.legal.*` caches/anonymous acceptances/first-use notice flags.
- To access/export locally: Settings → Citation Backup → Export Citations (encrypted backup includes citations, appointments, draft, department/fines/preferences), Court Calendar export (`.ics`), Department Profile → Share, or OS/browser storage controls. To delete local data: delete records in app, clear site/browser storage, or uninstall PWA; encrypted backup password cannot be recovered.
- Anonymous local legal acceptance records are not server-verified and cannot be linked to an account.

## 4. Request-type checklists

### A. Access / copy of account information
- [ ] Verify identity. Query only the requesting user's records (profiles, memberships, invitations linked to their email/redeemed_by, devices, security_events/audit entries scoped to user where appropriate, legal_acceptances, device_link_codes summary—not token hashes). Do not include other users' data or sensitive security details that could undermine security.
- [ ] Compile a concise copy (JSON/PDF/email) of account data; explain local-only data and how to export it. Do not include service-role keys, token hashes or other users' information.
- [ ] Deliver to verified email/secure method; log completion.

### B. Correction requests
- [ ] Verify identity. Correct profile fields (display name, primary state where operationally valid) via established UI/RPC; membership/invitation/acceptance records are historical and should not be silently rewritten. If a legal record is factually wrong, follow legal-document versioning or add an administrative note in the case record; do not alter server timestamps/version/hash.
- [ ] Device label correction via My Devices/rename; security events/audit are immutable records (explain).
- [ ] Respond with what was corrected/not corrected and why.

### C. Account deletion request (destructive — require explicit confirmation & safeguards)
- [ ] Verify identity at AAL2 where possible; send explicit confirmation warning that server account/membership/invitations/devices/legal acceptance records may be deleted/retained as described; explain local records remain on device and must be exported/backed up first by user.
- [ ] Check legal holds/disputes/security investigations/accounting obligations with owner/counsel; pause if preservation required.
- [ ] Confirm whether requester wants local-device guidance (we cannot delete their device data).
- [ ] **Authorized owner/operator procedure (manual, after confirmation):**
  1. Preserve a minimal internal record of the request/authorization and action date (without credentials).
  2. Decide invitation linkage handling: `invitations.redeemed_by`/`created_by` references `auth.users(id)` without `ON DELETE SET NULL`; for standard users who redeemed invitations, rows may block auth deletion. With owner approval and after checking retention/legal needs, preserve invitation business records while detaching personal linkage (e.g., set `redeemed_by = null` and/or remove/anonymize recipient personal fields if approved) **before** deleting the auth user. Do not delete other users' invitations or audit history.
  3. Export/save any records the owner is legally required to retain, subject to approved policy and access controls.
  4. Check legal_acceptances retention decision: current FK cascade deletes them with auth user. If approved policy requires retention, stop and implement approved pseudonymous retention first; do not proceed silently.
  5. Delete user via Supabase Auth admin/service procedure (cascades `profiles` → `memberships`; `devices`, `device_link_codes`, `legal_acceptances` cascade via auth.users; `security_events.user_id` set null; audit entries retain actor UUID unless separately handled). Confirm no remaining profile/auth user; verify no impact to owner `admin@cophub.app` or other users.
  6. Do not delete security/audit records subject to legal hold; follow approved retention limits.
  7. Send verified completion response explaining server deletion and reminding that local device records/exports must be removed separately.
- [ ] **Never** perform bulk deletion, disable owner MFA, or delete production/legal version history as part of a user request.

### D. Membership data deletion
- [ ] Must not break active paid/tax/accounting/legal obligations; after verification and approved deletion, remove/correct membership record only via authorized admin workflow or as part of confirmed account deletion. Preserve required transaction/tax records if payments active in future (not active now). Explain Free fallback/local records preserved.

### E. Device registration removal
- [ ] User can self-serve Settings → Account & Access → My Devices → Remove device. If request by email, verify identity then remove active device token/registration via My Devices or authorized admin device RPC (`admin_remove_device`), which revokes future premium entitlement refresh. Mention other devices remain. Do not reveal device hashes.

### F. Security incident report
- [ ] Follow `SECURITY-INCIDENT-RESPONSE.md`. Do not ask for passwords/one-time codes; advise user to sign out/remove unknown devices/rotate email password if compromised. Preserve evidence and escalate.

## 5. Legal retention & exceptions

- [ ] Preserve records when required by applicable law, court order, subpoena, tax/accounting, fraud prevention, security incident or litigation hold. Document basis.
- [ ] Do not invent retention periods; see `DATA-RETENTION-FINDINGS.md` for actual auto-prune (security events 90 days, audit 365 days) and unknown provider periods.
- [ ] If deletion cannot be fully completed due to legal preservation, tell requester what was retained and why where legally appropriate, after owner/counsel review.

## 6. Recordkeeping & timing

- [ ] Maintain a privacy request register (date received, verified date, type, action, completion date, legal-hold basis if any, operator). Do not store credentials/codes/confidential law enforcement data.
- [ ] Acknowledge promptly and complete within a reasonable period consistent with counsel advice/applicable law; if unable, communicate status to verified requester.
- [ ] No destructive self-service deletion endpoint is implemented; support-mediated procedure is intentional safety limitation until owner/attorney approves final policy and any retention-preserving deletion design.
