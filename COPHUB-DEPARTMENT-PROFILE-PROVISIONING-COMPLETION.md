# CopHub Department-Profile Provisioning on Invitations — Completion Report

Date: 2027-01-01
Branch: `statewide-expansion`
Implementation commit: `932775d` (`feat(invitations): optional encrypted department profile provisioning on redemption`)
Rollback tag: `pre-dept-provisioning-64c5e51` (baseline `64c5e51`)

## 1. Summary

Administrators can now optionally attach their configured local department profile to:

1. Manual beta/complimentary invitations in Admin → Invitations.
2. Public beta-access request approvals in Admin → Invitation Requests.

The **Include My Department Profile** toggle is off by default everywhere. The recipient receives an independent local copy on redemption, using the existing `lib/departments.ts` local storage (and existing active fine-schedule storage), after the existing legal-acceptance gate and invitation redemption succeed. Existing local profiles are never silently overwritten: the recipient sees a comparison and must explicitly choose Replace or Retain.

No new infrastructure or paid services were added; added monthly cost is **$0**.

## 2. Architecture

### 2.1 Allowlisted snapshot (existing export/import schema reused)

New module: `lib/department-provisioning.ts`

A snapshot has exactly:

```json
{
  "schema": 1,
  "generatedAt": "ISO timestamp",
  "profile": {
    "schema": 1, "id", "name", "shortName", "city", "state",
    "courtCost", "schoolZoneAdd", "speedBands": [{ "band", "fine" }],
    "ordinances": { "traffic", "criminal" }, "notes",
    "courtPresets": [{ "id", "name", "menuLabel", "appointmentType", "address", "courtroom", "courtDays", "defaultStartTime", "defaultEndTime", "reminderMinutes", "timezone" }],
    "revision"
  },
  "fineSchedule": [ActiveFine fields only]
}
```

Allowed active fine fields: `id, statute, statuteTitle, ordinance, tier, offense, fine, surcharge, courtCost, mustAppear, noCourtCost, speedBand, notes, sourceName, sourceType, flaggedAtActivation, activatedAt`.

Both the client validator and the `beta-request` Edge Function reject any extra/unknown field at the top level, profile level, ordinances, speeding bands, courthouse presets, or fine-schedule rows. Explicitly excluded and never accepted: citations, drafts, court calendar appointments, citizen/suspect data, personal notes/favorites/appearance preferences, auth/admin/membership credentials, device information and personal backups. Profile validation reuses `parseDepartmentProfile` / `parseSharedFineSchedule` semantics (client) and equivalent strict validation server-side. Maximum snapshot size is 2,000,000 UTF-8 bytes; maximum 5,000 fine rows, 30 speeding bands, 50 court presets.

No department-specific 10-code field exists in the current `DepartmentProfile` schema or Atchison JSON, so no unsupported field was invented. If a future profile field is added it must be added to the explicit allowlist in both validators before it can be provisioned.

### 2.2 Server-side encryption and access control

Migration `supabase/migrations/202612310010_department_profile_provisioning.sql` adds `public.department_provisioning_payloads` (one row per invitation) and related RPCs.

- Edge Function `beta-request` validates the snapshot, computes `sha256(JSON)` (`profile_hash`), generates a per-payload random UUID `binding_id`, and encrypts the canonical JSON with **AES-256-GCM** using a random 12-byte IV. The `binding_id` is supplied as AES-GCM additional authenticated data (AAD), binding the ciphertext to that exact payload row. Only ciphertext, IV, hash and metadata are stored.
- Key material: `DEPARTMENT_PROVISIONING_KEY` (32 random bytes, base64) is stored only as a Supabase Edge Function secret/API-managed secret. It is never included in the client build, repository, database rows, URLs or logs. (Secret value not recorded in this report.)
- Table RLS is enabled and all privileges are revoked from `public`, `anon`, and `authenticated`; only `service_role` can access it. Admin RPCs (`admin_list_invitations`, `admin_list_beta_requests`, `admin_get_beta_request`) expose only metadata: `department_profile_included`, `department_profile_name`, `department_profile_status`, `department_profile_installed_at`. They never expose ciphertext/plaintext.
- Profile content is never placed in invitation URLs, query parameters, emails, audit metadata or admin responses.
- Admin creation/approval Edge actions (`admin_create_invitation`, `admin_approve`) require an authenticated administrator with AAL2 (existing DB `is_admin()` MFA gate, verified via the caller's JWT against `admin_create_invitation_with_profile` / `admin_approve_beta_request`). The invitation token is still generated server-side, stored only as a SHA-256 hash, single-use and email-bound.
- Standard invitations without the toggle continue to use the existing `admin_create_invitation` RPC and create no provisioning row.
- Request approval without the toggle creates a standard invitation and no payload, even when applicant agency names look similar. Similarity suggestion text is nonbinding UI guidance only and never auto-enables the toggle. Re-approval remains idempotent and cannot create a duplicate invitation or payload.

### 2.3 Recipient retrieval / installation acknowledgement

Edge actions:

- `profile_get` (POST): requires a bearer session, fetches the auth user and requires a confirmed email address (`email_confirmed_at`/`confirmed_at`), validates UUID, requires the invitation row to be `status = 'redeemed'`, `redeemed_by = auth user`, and `recipient_email = user email`; then checks payload availability/expiry and decrypts with AES-GCM + AAD, verifying SHA-256 and re-validating the snapshot. Returns the validated snapshot to that recipient only. It does not allow retrieval before redemption, for another user, after revocation/expiry/purge. Membership expiry is separate: local profile/records are never removed when membership expires or is revoked.
- `profile_ack` (POST): authenticated recipient confirms `installed`, `skipped_existing`, or `failed`. Migration `202612310011_department_provisioning_ack.sql` implements `department_provisioning_ack(...)` as a row-locking, idempotent service-role RPC so concurrent/retried acknowledgements cannot overwrite each other (installed is idempotent; skipped purges ciphertext immediately; failed records a sanitized error).
- `department_provisioning_expire_if_needed(...)` checks/purges expired payloads on access; `profile_get` returns HTTP 410 with an actionable message for expired/revoked/retained/unavailable payloads.

### 2.4 Retention and cleanup

`app_config.department_provisioning_retention` default (set by migration 010):

```json
{ "installation_days": 30, "recovery_days": 7 }
```

- At creation: `payload_expires_at = invitation redemption expiry + 7 days`.
- At redemption (`redeem_invitation`): payload moves `awaiting_redemption → awaiting_installation`, expiry becomes `now + installation_days` (30 days) — separate from membership expiry.
- On confirmed installation: status `installed`, expiry becomes `now + recovery_days` (7 days). During recovery, a retry on a new/reinstalled device can retrieve the snapshot until it is purged; idempotent confirmation is always allowed.
- On `skipped_existing`: ciphertext/IV purged immediately, status retained as metadata.
- On invitation revocation or pending-invitation expiry/payload expiry: `prune_department_provisioning()` sets status `revoked`/`expired`, clears ciphertext/IV and records `ciphertext_purged_at`; installed/skipped recovery windows are also purged once passed.
- Daily cleanup schedule: `cron.schedule('cophub-prune-department-provisioning', '50 3 * * *', ...)` (03:50 UTC daily) using existing pg_cron. `profile_get` also enforces expiry on access even if the scheduled job has not run yet.
- Audit log metadata records creation/redeem/regeneration/retrieval authorization/installed/skipped/failed/expired/pruned without storing payload contents. Invitation deletion cascades payload deletion.

### 2.5 Admin UI

`app/admin-panel.tsx`:

- **Invitations → Create invitation**: `Include My Department Profile` checkbox (`data-invite-include-profile`), disabled by default and disabled with explanation when no valid local department profile exists. Shows configured department name and an expandable compact preview (court cost, school-zone add, ordinances, fine count, speeding bands, courthouse presets, sample fines, notes, privacy allowlist note). Submitting with the toggle sends the snapshot to the Edge Function; the toggle resets off after success. Invitation list displays `Department profile: <name> · <status>` with status labels (`awaiting redemption`, `installed`, retained, expired, revoked, failed).
- **Invitation Requests detail**: shows applicant agency next to `Your department profile`. If applicant agency looks similar to the configured department name, shows a clearly labeled nonbinding suggestion stating the profile is never attached automatically. Toggle remains unchecked by default. If enabled, shows the compact preview. Approval confirmation explicitly states `Department profile: Included — <name>` or `Not included — invitation is standard.` Request detail shows profile inclusion/status/installed time. Other agencies show no suggestion and remain standard unless the admin explicitly enables the toggle.
- Existing Admin redesign grouped navigation, MFA confirmation modal, delivery status, resend/retention, and request history are preserved.

### 2.6 Recipient UI and local install behavior

`app/account-settings.tsx`, `app/page.tsx`, `lib/cloud.ts`:

- On invitation redemption, after the existing legal gate and `redeem_invitation` succeeds, the recipient fetches the included profile via authenticated Edge action. Pending marker is stored locally so interrupted setup can be retried after reload/sign-in.
- If no valid local profile exists, the validated snapshot is installed atomically into existing local storage keys (`ksa.department.beta`, `ksa.fines.beta`) using existing export/import storage; prior local values are restored if either write fails. Court costs, fine schedule, speeding bands, school-zone additions, ordinances and courthouse presets are active immediately; the app shell is updated via `DEPARTMENT_PROVISIONED_EVENT` without a page reload.
- Confirmation message shown: “Welcome to CopHub! Your Atchison Police Department profile has been automatically configured on this device.” (plus note that the local copy is independent and can be edited, exported, shared, backed up or removed anytime).
- If a valid local profile already exists, shows a comparison of existing vs incoming profiles/fines and two explicit buttons: `Replace with included profile` or `Retain my existing profile`. Nothing is changed until the recipient chooses. Retain records `skipped_existing` and purges the server offer; Replace installs then confirms.
- Failure paths (network interruption before fetch, invalid payload, local storage write failure, server confirmation failure after local install) preserve membership and existing local data and show an actionable **Retry department profile setup** button. Local install + client event are idempotent on retry; pending marker is cleared only after confirmed/skipped/terminal outcomes.
- Installed profile/fines remain purely local and independent via existing `lib/departments.ts` storage, so existing edit/export/share/import/remove and encrypted citation backup/restore flows continue to work; membership expiry/revocation does not delete them.
- Existing invitation link handling, email verification/sign-in, legal beta checkbox, MFA, entitlement/device flows, Free/Pro gating and admin bottom nav are unchanged.

### 2.7 Invitation email copy

`supabase/functions/beta-request/index.ts` invitation email builder adds, for profile-included invitations only, in both plaintext and HTML bodies:

> Your invitation includes a preconfigured department profile for [Department Name]. After redeeming your invitation, CopHub will automatically configure your department’s settings.

No profile contents, fine schedule or attachments are included. Existing subject, delivery/instructions, expiry, Resend provider path and idempotent resend token rotation are preserved. Manual invitations continue to provide a copy/share link in Admin (no new email path added); request-approval emails include the paragraph.

## 3. Files Changed

- `lib/department-provisioning.ts` (new): allowlist validation, snapshot build/summary, atomic local install rollback, pending setup marker, status labels.
- `lib/cloud.ts`: types for provisioning metadata; `adminCreateInvitation` optional profile path via Edge; `fetchDepartmentProvisioning`, `ackDepartmentProvisioning`, `DepartmentProvisioningError`; extended `redeemInvitation` return metadata.
- `app/admin-panel.tsx`: invitation form toggle/preview/validation/list status; request approval agency comparison, nonbinding suggestion, toggle/preview/confirmation/detail status.
- `app/account-settings.tsx`: redemption-time fetch/install/compare/replace/retain/error/retry UI and pending retry restoration.
- `app/page.tsx`: listens for local department provisioning event to refresh app department/fine state without reload.
- `supabase/functions/beta-request/index.ts`: profile admin actions, encryption/decryption, authz, profile get/ack, request size guard per action, email paragraph, resend metadata preservation.
- `supabase/migrations/202612310010_department_profile_provisioning.sql` (new): payload table/RLS, admin list/detail/approve/reissue/create-with-profile/redeem updates, retention config/pruner/cron.
- `supabase/migrations/202612310011_department_provisioning_ack.sql` (new): atomic idempotent ack RPC and access-time expiry helper.

## 4. Testing and Verification

All synthetic QA users, requests, invitations, payloads, memberships, audit rows, rate-limit rows and admin rows were removed after tests. Existing owner invitation `malik.wedlow@atchisonkspolice.gov` was preserved; owner `admin@cophub.app` is still the only real user with verified MFA factor preserved (verified by SQL after runs: 1 real user, 1 verified owner MFA factor, 0 provisioning payloads, 0 QA requests/users/invitations; 1 pre-existing owner invitation).

### 4.1 Static/build checks

- `node node_modules/typescript/bin/tsc --noEmit --skipLibCheck`: passed.
- Cloudflare beta production-mode static build (`build-cophub-cloud.cjs`): passed, output stamped `v2.1.0` with build hash `ac63ae7045c7`.
- Edge Function deployed successfully via Supabase CLI and exercised live in all backend/UI tests.
- Source-level check confirmed explicit allowlist validators reject unsupported fields and invitation email builder includes exact required paragraph with no attachments; marketing HTML contains no profile configuration payload/name markers.

### 4.2 Live backend verification (36/36 pass)

Harness: `C:\Users\dboll\AppData\Local\Temp\opencode\department-provisioning-backend-test.mjs`
Output: `...\selftest\department-provisioning\backend-run2.txt`

Covered:

- QA admin MFA enrollment/AAL2 session; AAL1 invitation-with-profile creation denied; non-admin and anonymous denied; admin list metadata only.
- Payload attack rejection: extra top-level field, unallowlisted profile field (`citations`), unallowlisted fine field (`rawText`), oversized snapshot, missing include flag; server stores only encrypted ciphertext/IV/hash with no plaintext markers; invitation token hashed.
- Direct anonymous/authenticated table reads denied; payload inaccessible before redemption, to unrelated user, or anonymously.
- Wrong-email redemption denied; recipient redemption succeeds with metadata; second redemption rejected.
- Verified recipient retrieval succeeds; snapshot contains only allowlisted fields with expected values; other user denied.
- Concurrent `profile_ack installed` requests both return success and status installed without overwrite; payload bound to recipient; admin list shows installed.
- Public beta request submission + approval with profile: encrypted payload created, Resend provider accepted email (provider acceptance only; inbox delivery not confirmed), admin request detail shows profile awaiting redemption; repeat/concurrent approval idempotent (no duplicate invitation).
- Standard invitation without profile redeem unaffected (no profile metadata).
- Retention prune purges revoked ciphertext; expired payload retrieval returns 410 and purges ciphertext; retention config present; owner verified MFA factor preserved.

### 4.3 Chromium UI verification (37/37 pass)

Harness: `C:\Users\dboll\AppData\Local\Temp\opencode\department-provisioning-ui-test.mjs`
Output: `...\selftest\department-provisioning\ui-run2.txt`
Tested against preview deployment `https://bab449d1.cophub-beta.pages.dev` (built from the same source) with real Supabase/Edge backend and synthetic QA accounts.

Covered:

- Admin toggle disabled with explanation when no profile configured; enabled after configuring Atchison profile; unchecked by default; expandable preview contents/privacy note.
- Manual standard invitation has zero payload rows; manual profile invitation creates encrypted payload, resets toggle off, list shows status; no admin page errors.
- Request detail shows applicant agency and admin department; similar agency shows nonbinding suggestion, toggle default off, enabling shows preview; approval confirmation says Included; approval creates encrypted payload + provider-accepted email + detail status awaiting redemption. Different agency shows no suggestion, toggle off, confirmation standard, approval creates no payload.
- Recipient auto-install: welcome text, local profile activates court cost 80.5, school-zone 10, 8 speed bands, ordinances, 2 court presets, 2 fine rows (fine, surcharge, court cost, M/A), pending marker cleared, membership starts at redemption, server installed status bound to recipient, no horizontal overflow, no page errors.
- Edit/share/export/import regression: downloaded `.ksa-dept-profile` share file contains profile + 2 fine rows and no citation content; local profile editable; importing the share file through existing Import Department Profile preview and Confirm Replace restores Atchison profile/fines.
- Membership expiry keeps local department/fine storage; standard invitation reactivation restores active beta membership while local profile remains.
- Existing local profile comparison: existing not overwritten before choice; Retain keeps Custom Existing PD + 1 fine and marks server skipped_existing with ciphertext purged; Replace installs Atchison + 2 fines with replacement message.
- Interrupted fetch: error with Retry, membership intact, local profile absent, pending `fetch` marker; Retry completes auto-install and clears marker.
- Interrupted server confirmation after local install: error with Retry, local profile installed, pending `ack_installed`; Retry confirms idempotently and clears marker.
- Marketing HTML exposes no profile config; email source check exact paragraph/no attachments.

Screenshots: `selftest\department-provisioning\admin-invitations-profile-chromium-light.png`, `admin-request-approval-profile-chromium-light.png`, `recipient-auto-installed-chromium-light.png`, `recipient-compare-chromium-light.png`.

### 4.4 WebKit responsive / light-dark verification (4/4 pass)

Harness: `C:\Users\dboll\AppData\Local\Temp\opencode\department-provisioning-webkit-test.mjs`
Output: `...\selftest\department-provisioning\webkit-run1.txt`

Covered on WebKit `iPhone 13` viewport:

- Dark mobile: admin invitation toggle enabled/default off, preview readable, no horizontal overflow, dark background, no page errors (`webkit-admin-invitations-dark-mobile.png`).
- Light mobile: existing-profile comparison visible with both Replace and Retain reachable, no overflow, Retain succeeds without overwriting (`webkit-recipient-compare-light-mobile.png`).
- Dark mobile: no-profile auto-install welcome, local profile/fines values, no overflow, no page errors (`webkit-recipient-installed-dark-mobile.png`).

### 4.5 Physical-device and delivery caveats (not observed here)

- Physical iPhone/Safari Home Screen app test was **not performed** in this environment; automated WebKit iPhone emulation and Chromium emulation were used. Recommended owner smoke on a physical device: open an invitation link on iPhone Safari/Home Screen app, redeem, confirm auto-install/retain prompt, and verify local profile persistence offline.
- Resend responses returned provider acceptance (`email_provider_id`, `email_delivery_confirmed=false`) to Resend test recipient `delivered@resend.dev`; actual inbox delivery to a real officer mailbox was not confirmed in these tests (preserved invariant: provider acceptance is not delivery confirmation).
- No production `main` deployment or Stripe/commercial changes were made; marketing site files were not modified.

## 5. Deployment and Live Verification

- Implementation commit pushed to `statewide-expansion`: `932775d12bc3f82e3084f50fa3528076e11a2654`.
- GitHub Actions run `53138299286` — **CopHub Beta (Cloudflare Pages + R2)** — completed **success**: `prepare` success, `build` success (TypeScript, security/regression checks, static export, runtime stamp, export/safety gates, R2 packaging all success), `deploy-pages` success; R2 publish job skipped by path filters as expected. Run URL: `https://github.com/idlerope641/KSA-Lookup/actions/runs/53138299286`.
- Live deployment: `https://af714c97.cophub-beta.pages.dev` and custom domain `https://beta.cophub.app`; live `version.json` verified build `efd55a0621af` / `2.1.0` / beta true (built `2027-01-01T12:27:44.134Z`), source commit `932775d`.
- Preview validation deployment used for pre-merge browser tests: `https://bab449d1.cophub-beta.pages.dev` / alias `https://preview-dept-provisioning.cophub-beta.pages.dev`.
- Production backend already active: Supabase migrations `202612310010_department_profile_provisioning.sql` and `202612310011_department_provisioning_ack.sql` applied; Edge Function `beta-request` deployed; secret `DEPARTMENT_PROVISIONING_KEY` stored server-side.
- **Live beta Chromium UI verification** against `https://beta.cophub.app`: **37/37 PASS** (`selftest\department-provisioning\ui-live-beta.txt`), covering admin no-profile disabled state, profile preview, standard + profile manual invitations, request approval similar-agency nonbinding suggestion/included approval, standard other-agency approval, recipient auto-install, edit/share/export/import, membership expiry retention + standard reactivation, existing-profile retain/replace, interrupted fetch retry, interrupted server-confirmation retry, email copy and marketing non-exposure.
- **Live beta WebKit mobile responsive / light-dark verification** against `https://beta.cophub.app`: **4/4 PASS** (`selftest\department-provisioning\webkit-live-beta.txt`).
- Post-live-test cleanup verified via SQL: QA users/requests/invitations/admins = 0, provisioning payloads = 0, rate-limit rows = 0; real users = 1 (`admin@cophub.app`), verified owner MFA factors = 1, app admins = 1 (owner), total invitations = 1 (pre-existing owner-created invitation to `malik.wedlow@atchisonkspolice.gov`, preserved).
- Marketing deployment was not triggered/needed because `marketing/` was unchanged; `cophub.app` remains on the prior verified deployment and contains no department profile configuration/contents.

## 6. Cost

- Added monthly infrastructure cost: **$0**.
- Uses existing Supabase Free project (Postgres table/RLS/RPC + pg_cron + Edge Function invocation), existing Resend Free tier (only existing approval emails; no new email type beyond optional paragraph), existing Cloudflare Pages/R2 and GitHub Actions. No Stripe, paid services or new vendors.
- Storage is small: payloads are per-invitation encrypted snapshots, typically a few KiB (Atchison test snapshot ~2.1 KB JSON / ~2.8 KB base64 ciphertext) and are purged per retention windows above; no general cloud department database was created.

## 7. Rollback

Fast rollback tag: `pre-dept-provisioning-64c5e51` (commit `64c5e51`, baseline before this feature).

1. **App/UI rollback**: revert commit `932775d` (`git revert 932775d`) or deploy the previous Cloudflare Pages deployment from Cloudflare dashboard; push the revert to `statewide-expansion` to trigger the beta workflow. Marketing site needs no rollback (unchanged).
2. **Edge Function rollback**: check out the previous function source at `64c5e51` (`git show pre-dept-provisioning-64c5e51:supabase/functions/beta-request/index.ts > supabase/functions/beta-request/index.ts`) and redeploy `beta-request` with the existing Supabase CLI deploy command. Remove the `DEPARTMENT_PROVISIONING_KEY` secret only if you also remove/rollback the DB functions that depend on it.
3. **Database rollback** (optional; older app/Edge ignore new table/functions): drop cron job `select cron.unschedule('cophub-prune-department-provisioning');`, drop functions `department_provisioning_ack(uuid,uuid,text,text)`, `department_provisioning_expire_if_needed(uuid)`, `prune_department_provisioning()`, `admin_create_invitation_with_profile(...)`, drop table `public.department_provisioning_payloads`; restore previous definitions from migrations: `admin_list_invitations()` and `admin_regenerate_invitation(uuid)` from `202612310005_security_hardening.sql`/`202612310001_ksa_lookup_init.sql`; `admin_approve_beta_request(uuid,text,integer,integer,text)`, `admin_reissue_beta_request_invitation(uuid,integer)`, `redeem_invitation(text)`, `admin_list_beta_requests(text,text)`, `admin_get_beta_request(uuid)` from `202612310009_beta_invitation_requests.sql`. Re-apply grants exactly as in those files.
4. **Non-destructive rollback alternative**: leave migration table/functions in place (inert without the UI/Edge) and only revert app/Edge; existing payloads expire/purge by retention. No existing invitations, memberships or user data were altered by this feature, and no production main changes are involved.
