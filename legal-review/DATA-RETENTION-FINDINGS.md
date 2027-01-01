# Data Retention Findings — CopHub LLC

**Status:** Findings from actual implementation and configuration as of 2027-01-01 UTC. Unknown provider retention periods are flagged, not invented. Owner/attorney must approve final retention policy before representing it as final. No new retention periods or compliance certifications are invented here.

## 1. Server-side (Supabase project `mdbwcekjixwappvlyxau`)

| Data/table | Automated deletion? | Observed retention behavior | Recommended owner decision |
|---|---|---|---|
| `profiles`, `memberships` | No | Retained while account exists; deletion only via verified manual procedure/auth-user deletion; membership expiry changes entitlement, not row retention | Decide account lifecycle/deletion SLA; check tax/legal retention for post-launch payments |
| `invitations` | No | Retained indefinitely; expired pending invitations remain rows (computed as expired in admin list; status set expired only when redemption attempted after expiry) | Decide retention for unredeemed/expired/revoked invitations & notes; scrub recipient PII if no longer needed |
| `devices` | No | Active/revoked rows retained until account deletion; per-user limit 3 default | Decide removal of old revoked device records (e.g., periodic purge) |
| `security_events` | **Yes — pg_cron** | `prune_security_logs(90,365)` scheduled daily `20 3 * * *` UTC via `cophub-prune-security-logs`; deletes `security_events` older than **90 days** | Confirm 90 days acceptable under security/incident needs |
| `audit_log` | **Yes — pg_cron** | Same daily job deletes `audit_log` older than **365 days**, except `action = 'admin.bootstrap'` preserved | Confirm 365 days; legal holds may require suspending prune temporarily |
| `device_link_codes` | No | One-time linking codes expire after 10 minutes (redemption enforced) but **expired rows are not automatically deleted**; removed when user/account deleted | Add periodic cleanup (e.g., >1 day or >30 days) if desired; currently a documented gap |
| `app_admins` | No | Retained until manual removal/account deletion | Owner controlled |
| `app_config`, `state_settings` | No | Operational configuration; no personal data | Low risk |
| `legal_document_versions`, `legal_publication_events` | No | Drafts/approved/published/superseded versions, hashes, publish events retained indefinitely for history/integrity | Attorney/owner to decide archival policy; do not rewrite history |
| `legal_acceptances` | No (cascade on auth-user delete) | Retained while account exists; unique `(user_id, document_key, document_version)`; no updates/deletes by clients. **Deleting auth user cascades and removes acceptance records.** | Decide whether acceptance evidence should survive account deletion; if yes, implement approved pseudonymous retention/anonymization before offering deletion |
| `auth.users` (Supabase Auth) | No | Manual/service deletion via verified request only; no self-service destructive deletion implemented | Define verified deletion procedure & identity proof; confirm Supabase backup retention |

**Note on legal hold:** No automated legal-hold mechanism exists. For incidents/litigation, owner/operator must suspend applicable pruning/deletion and preserve copies before running any cleanup; see `SECURITY-INCIDENT-RESPONSE.md`.

## 2. Provider / infrastructure retention (observed/unknown)

| Provider/data | What is known | Unknown / required confirmation |
|---|---|---|
| **Supabase** project logs, Auth logs, Postgres backups/PITR | Free plan; no paid logging/backups add-on purchased/verified in this task. App-level security/audit prune runs inside DB | Exact log retention, backup schedule/retention and restore capability for the Free project are **not independently verified**. Confirm in Supabase dashboard; do not publish specific periods until confirmed. |
| **Cloudflare Pages / CDN / R2** request logs | No paid analytics/logpush configured; Pages/R2 serve assets/legal data | Edge request log retention/availability depends on plan/zone settings — **not verified**; confirm Cloudflare dashboard. R2 bucket contains public legal objects + manifests; lifecycle only aborts incomplete multipart (7 days) and clears `staging/` (1 day), not current/previous legal packages. |
| **Cloudflare Email Routing** | Routes support@/admin@ to owner mailbox; DNS/MX/SPF/DKIM/DMARC preserved | Routing logs/retention **unknown**; confirm Cloudflare dashboard. |
| **Resend** email delivery logs | Sends Supabase auth emails from `no-reply@auth.cophub.app`; existing SMTP untouched | Retention **not verified** (earlier draft mentioned 30 days from pricing page; treat as unverified). Confirm Resend dashboard/plan before stating a period. |
| **Google Gmail** support mailbox | Receives support@/admin@; owner replies manually; no app automatic attachments | Mailbox retention, deletion, forwarding, delegates and backup settings controlled by owner; **no retention schedule configured/verified** in this task. Owner should set retention/avoid sensitive content. |
| **GitHub / Actions** | Build/deploy/sync logs, artifacts (R2 sync report) and repo commits; secrets masked | Log/artifact retention per GitHub defaults/repo settings; **not independently confirmed**. Public legal sync artifacts contain only public legal data metadata/hashes. |
| **Browser local storage/IndexedDB/Cache** | User/device controlled; local app data persists until user deletes/clears; app update/service-worker activation does not delete user records; old same-environment caches cleaned on SW activation | User/agency device backup and browser eviction policies apply; CopHub cannot recover local-only records. |
| **User-created exports/backups** | User controls file/share destination; encrypted backup password unrecoverable | Receiving app/cloud retention is outside CopHub control. |

## 3. App-level local records (no server retention)

Citations, citation drafts, saved citation history, private notes, Court Calendar appointments/overrides, department profiles, fine schedules, court presets, legal/news/appearance preferences, downloaded legal datasets, encrypted backup files and export files remain on device unless user shares/exports them. There is **no server copy and no automated cloud backup**. No retention period is imposed by CopHub; agency retention policies may require user/agency action.

## 4. New legal-feature local records

| Key | Contents | Deletion |
|---|---|---|
| `ksa.legal.state.v1` | Anonymous local acceptances (document key/version/hash/type/env/interface/local timestamp), pending offline authenticated acceptance queue | Cleared only by user/browser storage clearing or app-specific reset; not uploaded unless pending queue is synced by signed-in user |
| `ksa.legal.published.v1` | Last verified published legal documents + fetchedAt | Replaced on next successful fetch; cleared with site data |
| `ksa.legal.serverAcceptances.v1` | Last fetched server-verified acceptance records for signed-in user (for offline display/gating) | Replaced on refresh; overwritten per user; cleared by sign-out? **Currently cleared when session absent?** Code keeps key but provider uses only active session; sign-out removes active server state; cached key remains until overwritten/storage cleared. Low sensitivity; note for cleanup if desired. |
| `ksa.notice.citations.v1`, `ksa.notice.calendar.v1` | First-use notice dismissal flags | Local only |

## 5. Owner actions to finalize retention policy

1. Confirm and document Supabase/Cloudflare/Resend/Gmail/GitHub retention settings in owner records; update Privacy Policy with actual ranges only where verified.
2. Decide invitation/device-link-code/revoked-device retention cleanup; if approved, add scheduled pruning migration with audit.
3. Decide whether `legal_acceptances` should survive account deletion and for how long; if yes, implement carefully before enabling deletion.
4. Decide support mailbox retention and configure Gmail filters/labels/auto-delete if appropriate; prohibit confidential content in support.
5. Test backup/restore capability before claiming any backup retention or disaster recovery SLA.
6. Before commercial launch/payment activation, confirm tax/accounting record retention requirements with counsel/accountant.

## Addendum — Beta Invitation Request Retention (2027-01-01)

| Data | Retention behavior |
|---|---|
| `beta_invitation_requests` pending | Retained up to **180 days** from submission by default; `prune_beta_requests()` deletes abandoned pending rows daily 03:40 UTC |
| `beta_invitation_requests` declined | Retained up to **90 days** from review/decline by default; pruned daily |
| `beta_invitation_requests` approved / invitation_sent / redeemed | Retained for beta administration; request status updates to `redeemed`; no automatic purge (same account/invitation retention considerations apply) |
| `beta_request_rate_limits` | Hashed keys only; window 15 min–24 h; expired rows cleaned opportunistically and daily (>1 day after expiry) |
| `beta_request_anti_bot_nonces` | SHA-256 nonce hashes; expire 10 minutes; expired rows cleaned opportunistically and daily |
| Settings | `app_config.beta_request_retention` default `{declined_days:90, abandoned_pending_days:180}`; configurable via MFA-gated `admin_set_beta_request_retention(p_declined_days, p_abandoned_pending_days)`; daily `cophub-prune-beta-requests` at `40 3 * * *` UTC |
| Invitation/application emails | Resend provider acceptance tracked in request fields/audit events; inbox delivery is **not confirmed** (no delivery webhook configured); Resend retention provider-dependent/unverified |
