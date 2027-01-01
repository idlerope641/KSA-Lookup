# Legal Accuracy Correction Procedure — CopHub LLC

**Purpose:** Internal owner procedure for reported inaccuracies, incorrect effective dates, fine-calculation/import errors, missed or inaccurate Court Calendar reminders/exports, and source-staleness problems. No automatic admissions, liability determinations or external notices; serious matters escalate to qualified counsel.

## 1. Intake channels

- In-app **Lookup → Report an Inaccuracy** (prepares a user-reviewed `mailto:` to `support@cophub.app`; never auto-attaches citations, case details, citizen records, device or account data).
- Settings → Legal & Privacy → Contact Support / Legal reference pages → `support@cophub.app`.
- Direct owner/agency reports.
- Automated workflow warnings/GitHub issues (source failures, stale KAR/case-law, sync/verify failures, R2 live verify failures).

**Do not include restricted/confidential law enforcement information in reports.** If a reporter sends it, stop distribution, preserve minimal metadata, and follow `SECURITY-INCIDENT-RESPONSE.md`/owner counsel direction.

## 2. Triage checklist (owner/operator)

- [ ] Log date received, document/reference/citation, source category (K.S.A., K.A.R., KDWP, federal, case law, News, department/fine schedule, Court Calendar, legal document), reporter contact (if voluntarily provided), and short factual summary. Do not store unnecessary personal/confidential data.
- [ ] Classify:
  - **A. Legal-reference accuracy** (statute/regulation/case/federal/KDWP text, status, effective date, history, classification, URL).
  - **B. Legal document wording/publication** (six CopHub legal drafts/agreements, version/effective date/acceptance UI).
  - **C. Department/fine schedule/court preset** (user-supplied/imported local data or calculation display).
  - **D. Court Calendar reminder/export/link** (local app, `.ics`, external calendar).
  - **E. Infrastructure/data outage** (R2/Pages/Supabase/source sync).
- [ ] If risk of imminent harm/wrongful enforcement or potential civil-rights/legal claim: notify owner immediately and consult counsel before responding externally; preserve relevant logs/records; do not admit fault.

## 3. Verification against official sources

- [ ] Reproduce using the app/query/R2 manifest and current data files.
- [ ] Compare to **official source** (ksrevisor.gov, rules.ks.gov/SOS, Kansas Legislature, kscourts.gov, govinfo/ecfr, ksoutdoors.gov) and note source URL, effective date, retrieval timestamp and content hash.
- [ ] For KAR/source HTTP 403/405 or sync failures: verify workflow logs/source-status; confirm prior verified data is preserved and marked stale (no fabricated updates); do not bypass access controls. Retry on next scheduled/manual sync when official source is reachable.
- [ ] For department profiles/fine schedules/court presets: confirm data is user-supplied/local; do not certify it. Advise user to verify with agency/court and correct/import locally. If files include confidential info, warn to remove it and follow incident procedure if exposed.
- [ ] For Court Calendar: confirm reminder delivery is not guaranteed, exports are one-way snapshots, and users must independently verify court dates/subpoenas/locations. Advise user to re-import/replace exported `.ics` if an event changed; default sensitive fields excluded.

## 4. Correction workflow

### A. Legal reference/data correction
1. If the issue is in source scripts/classification/UI, prepare a scoped code/data fix (no substantive legal advice; preserve status/effective-date labels; proposed/future laws never shown as currently enforceable).
2. Run relevant tests/coverage/verify and review diff; commit with clear message.
3. Use existing GitHub Actions:
   - Beta workflow for app changes (`cloudflare-beta.yml`, push `statewide-expansion`) — verify build/deployment and tests.
   - Legal sync/R2 workflow (`cophub-legal-sync.yml`) for data refresh/publication; verify R2 live packages/source-status.
4. Verify live app/R2 reflects correction and source-status is accurate; record R2 release ID, build ID, run ID.
5. If correction impacts a legal document/disclaimer wording: **do not edit a published version in place**; create a new version in `legal/registry.json` with owner/attorney review, hash/history update, approve/publish with explicit effective date (or owner-approved rollback/hotfix if urgent; document).

### B. Legal document correction/update
- [ ] Owner + counsel review updated substantive text; add new version (no silent rewrite of v1.0).
- [ ] Run `node scripts/legal/build-legal.mjs`; seed drafts; review via Admin → Legal; approve/publish with explicit effective date; verify old acceptance records preserved and new acceptance required.
- [ ] If a published document was materially wrong and must be corrected urgently, owner may supersede with corrected version effective immediately after counsel/owner approval; document reason in audit note.

### C. User-data / local-record issue
- [ ] Never delete user records automatically; preserve backups/local storage. Provide corrective instructions/release fix; if a bug could corrupt exported/local data, warn users and provide safe migration/backup guidance.
- [ ] Update tests to prevent recurrence.

## 5. Communication & records

- [ ] Owner approves any external response; factual, concise, no admission of liability or guarantee of accuracy; include correction/verification source and next steps when appropriate.
- [ ] Maintain internal correction register: date, category, summary, official source checked, action, tests, commit/run/build/R2 release, owner decision, counsel escalation (if any).
- [ ] Close report with resolution note; do not claim fixed until verified live/tests state clearly what was verified.
- [ ] Preserve legal/support records per approved retention/legal hold; do not prune relevant logs during investigation.

## 6. Escalation to counsel

Escalate immediately for: suspected wrongful enforcement/civil-rights harm, statutory/regulatory claims, threats of litigation, government agency inquiry/subpoena, data breach involving restricted/confidential information, or repeated/systemic accuracy failures affecting official action. Do not independently make liability determinations or send legal admissions/notifications.