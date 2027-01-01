# CopHub Manual Invitation Email Delivery + Delivery Tracking — Completion Report

Date: 2027-01-01
Branch: `statewide-expansion`
Rollback tag: `pre-manual-invite-email-d57bf88` (baseline `d57bf88`)
Implementation commit: `328839d` (`feat(invitations): automatically email manual invitations and track delivery`)
Report commit: follow-up docs commit

## 1. Confirmed root cause

1. **Standard manual invitations:** Admin → Invitations → Create invitation called `lib/cloud.ts::adminCreateInvitation`, which for invitations without a department profile called the Supabase RPC `admin_create_invitation` directly. That database function created the invitation and returned the token, but no client or server code called Resend. The UI stopped at a `Generate invitation link` button and a copy/share link card.
2. **Manual invitations with a department profile:** the same client routed to Edge Function action `admin_create_invitation`, which validated/encrypted the profile, called `admin_create_invitation_with_profile`, and returned the token — again without calling `sendResend`.
3. **History/tracking gap:** the `invitations` table had no email delivery columns, so Invitations history could not show Not Sent/Sending/Accepted/Delivered/etc.
4. **Existing pending invitations:** tokens are stored only as SHA-256 hashes, so existing pending invitations had no path to rotate the token and email a replacement link through Recovered `admin_regenerate_invitation` was link-only and did not send email.

## 2. Files modified

- `app/admin-panel.tsx`
- `app/globals.css`
- `lib/cloud.ts`
- `supabase/functions/beta-request/index.ts`
- `supabase/functions/resend-webhook/index.ts` (new Edge Function)
- `supabase/config.toml`
- `supabase/migrations/202612310013_invitation_email_delivery.sql` (new)
- `supabase/migrations/202612310014_invitation_send_request_sync.sql` (new)

## 3. Database migrations

### `202612310013_invitation_email_delivery.sql`

- Added invitation delivery tracking columns to `public.invitations`:
  `email_delivery_status` (`not_sent`, `sending`, `provider_accepted`, `delivered`, `delivery_delayed`, `bounced`, `failed`, `unknown`), `email_provider_id`, `email_last_attempt_at`, `email_provider_accepted_at`, `email_delivered_at`, `email_delivery_delayed_at`, `email_bounced_at`, `email_failed_at`, `email_last_event_at`, `email_last_event_type`, `email_delivery_error`, `email_attempt_count`, `email_delivery_confirmed`, `create_idempotency_key`, constraints/indexes.
- Backfilled existing website-request invitation delivery metadata from `beta_invitation_requests` (provider acceptance/failure only; never confirmed delivery).
- Added `public.invitation_email_events` (RLS enabled; only `service_role` access) for idempotent webhook event storage/dedup/ordering.
- Added `admin_create_invitation_v2(...)`: unified manual creation for standard + profile invitations with UUID idempotency key, PostgreSQL advisory transaction lock, unique idempotency key, initial delivery status `sending`, optional encrypted department-profile payload, audit logging without tokens.
- Added `admin_prepare_invitation_email_send(p_id uuid, p_redemption_days integer default 14)`: row-locked existing pending invitation send/resend; rejects deleted/redeemed/revoked/expired; 30-second concurrent send lock; rotates token hash on the same invitation row; preserves recipient email/name/agency, access kind/days, notes and encrypted profile payload; updates profile payload expiry; sets new redemption deadline, resets latest delivery result, increments attempt count, audits without token.
- Added `process_invitation_email_webhook(...)` (`service_role` only): inserts event ID with unique conflict handling, maps Resend event types, ignores unknown messages/event types, rejects older/out-of-order events, applies Delivered/Delivery Delayed/Bounced/Failed/Provider Accepted atomically, sets `email_delivery_confirmed=true` only for Delivered, writes sanitized errors and audit events.
- Updated `admin_list_invitations()` to expose delivery fields and exclude deleted rows; updated `admin_stats()` compatibility; updated `admin_approve_beta_request` and `admin_reissue_beta_request_invitation` to initialize/reset invitation delivery tracking (`sending`, attempt count) while preserving existing request tracking.

### `202612310014_invitation_send_request_sync.sql`

- Updated `admin_prepare_invitation_email_send` to also mark a linked `beta_invitation_requests` row as `sending` when resending from Invitation history, keeping request history delivery state in sync without creating duplicate invitations.

## 4. Backend functions updated

### `supabase/functions/beta-request/index.ts`

- Reuses `sendResend`, `buildInvitationEmail`, and delivery finalization helpers.
- `sendResend` now sends both HTML and plain text, recognizable `CopHub Beta <no-reply@auth.cophub.app>` sender, `reply_to: support@cophub.app`, and disables Resend click/open tracking (`click_tracking: false`, `open_tracking: false`) so invitation links remain direct HTTPS links.
- Distinguishes definite provider failures (4xx / missing configuration) from ambiguous timeouts/network/5xx responses (`unknown` Delivery Unknown), returning sanitized errors; never logs tokens/keys/profile contents.
- `admin_create_invitation` now supports **standard, custom beta, complimentary indefinite and department-profile** manual invitations through `admin_create_invitation_v2`, requires a UUID idempotency key, sends email immediately via Resend, updates Invitations delivery tracking, returns the one-time link + delivery result, and returns `alreadyExists` without duplicate creation/email on idempotent replay.
- New `admin_send_invitation` action rotates a pending invitation link on the same row via `admin_prepare_invitation_email_send`, sends email, updates Invitations tracking, and updates linked request delivery state if applicable.
- `admin_approve` / `admin_resend` request-approval flows continue to use Resend, now also update invitation delivery tracking and return delivery info.
- `buildInvitationEmail` reuses the branded template with source-appropriate wording:
  - Manual: "You have been invited to CopHub…" and subject "Your CopHub invitation".
  - Website request: existing approved-request wording and subject "Your CopHub private beta invitation".
  - Both include CopHub branding, greeting, complimentary access duration, redemption deadline, redemption button + direct URL fallback, iPhone/iPad and Android install steps, department profile paragraph if included, support@cophub.app contact, no-payment/no-automatic-paid-subscription notice, and single-use/email-bound notice.
- Department profile snapshot is never included in email or URL; only the department name appears when included.

### `supabase/functions/resend-webhook/index.ts` (new, `verify_jwt=false`)

- Accepts Resend/Svix webhooks, verifies HMAC-SHA256 Svix signature with 5-minute timestamp tolerance against `RESEND_WEBHOOK_SECRET`, rejects missing/invalid signatures (401), requires configured secret (503 otherwise).
- Extracts provider event ID/type/message ID/timestamp and sanitized bounce/failure/delay detail; calls `process_invitation_email_webhook` via service role; returns 200 for applied/ignored/duplicate events; never logs tokens or credentials.

## 5. Invitation generation and confirmation screen changes

- Replaced `Generate invitation link` with **Send Invitation** (`data-invite-submit`); while processing shows **Sending Invitation…** and disables repeated submissions (ref guard + disabled state + server idempotency/concurrency protection).
- Explanatory text above button is now: “An invitation will be emailed to the recipient. Beta access begins when the invitation is redeemed.”
- Preserved form fields, beta duration options/custom duration, complimentary indefinite, redemption expiration days, administrative notes, and Include My Department Profile toggle (off by default, preview, validation, encrypted profile payload).
- New compact confirmation card styled like the requested iOS card: green check/success or error icon, title (`Invitation sent` / `Invitation created`), recipient name/email, Beta/Complimentary access, redemption window + deadline, department profile Included/Not included, email status; one-time link; buttons **Resend Invitation**, **Share Link**, **Copy Link**, **Dismiss**.
- Provider acceptance shows exactly: “Invitation sent. The email provider has accepted the invitation for delivery.”; Delivered adds confirmation by recipient mail server; failure shows exactly: “Invitation created, but the email could not be sent.” with sanitized error and Resend Invitation retry; ambiguous shows “Delivery Unknown” message.
- Idempotency key is generated per form attempt and reused after network/ambiguous create failures with the same form values; `alreadyExists` response shows no duplicate creation/email and directs admin to history/resend.
- Retry/Resend on the confirmation card uses the same invitation ID (no duplicate row), rotates the token/link, resets the deadline and updates the card; manual Share/Copy remain available even on failure.
- Invitation history rows show email delivery status badges/labels (`Not Sent`, `Sending`, `Accepted by Email Provider`, `Delivered`, `Delivery Delayed`, `Bounced`, `Failed`, `Delivery Unknown`).
- Pending rows have **Open**; detail modal shows recipient/access/deadline/profile/notes and full delivery tracking (status, provider message ID, attempts, accepted/delivered/delayed/bounced/failed timestamps, last provider event, sanitized error, confirmed status), with **Send Invitation**/**Resend Invitation** and confirmation before token invalidation; shows one-time replacement link/new deadline/result and allows manual share/copy on failure.
- Existing expired/revoked Reissue link-only behavior remains with clear "no email sent" confirmation; pending invitations use email Send/Resend.
- Website request approval/resend UI preserved; request-created invitations now show invitation delivery tracking in Invitations history.

## 6. Resend configuration verification and deliverability investigation

### Configuration observed (no secrets exposed)

- Supabase Edge secrets names present: `RESEND_API_KEY`, `BETA_FROM_EMAIL`, `BETA_REPLY_TO`, `ADMIN_NOTIFY_EMAIL`, `DEPARTMENT_PROVISIONING_KEY`, etc.; no credentials in browser or GitHub.
- Live Resend sends succeeded from `CopHub Beta <no-reply@auth.cophub.app>` with reply-to `support@cophub.app`, returning message IDs.
- Current Resend API key is restricted to sending only (`GET /domains`, `GET /webhooks`, `GET /emails/{id}` return 401 `restricted_api_key`). Therefore Resend dashboard logs/suppression lists/bounce retrieval and webhook creation cannot be performed with this key.

### DNS deliverability findings (public DNS)

- `auth.cophub.app` sending setup:
  - `send.auth.cophub.app` CNAME → `send.forge.rmta.net`
  - `send.auth.cophub.app` TXT SPF → `v=spf1 include:_spf.forge.rmta.net ~all`
  - `send.auth.cophub.app` MX → `feedback.forge.rmta.net` (priority 10)
  - DKIM `resend._domainkey.auth.cophub.app` RSA public key record present
  - Also `resend._domainkey.cophub.app` present
- Apex `cophub.app`: SPF `v=spf1 include:_spf.mx.cloudflare.net ~all`; MX Cloudflare Email Routing; A records Cloudflare Pages.
- DMARC: `_dmarc.cophub.app` TXT `v=DMARC1; p=none;` exists; no separate `_dmarc.auth.cophub.app` record (organizational policy applies). Relaxed DKIM alignment with `auth.cophub.app` is supported. `p=none` is monitoring-only (does not quarantine/reject spoofed mail); recommendation: after monitoring, consider tightening to quarantine/reject — not changed here.
- Sender/reply-to are recognizable CopHub identities; invitation emails contain direct `https://beta.cophub.app/?invite=...` links and both HTML/plain-text versions; per-email click/open tracking disabled.
- No evidence found of invalid SPF/DKIM/sender configuration. No assumption made that departmental spam filtering caused non-delivery; actual bounces/delays can be captured once the Resend webhook is configured. For departments rejecting otherwise legitimate mail, IT allowlisting instructions: allow sender `no-reply@auth.cophub.app`, reply-to/support `support@cophub.app`, sending domain `auth.cophub.app` (including `send.auth.cophub.app` SPF/DKIM/DMARC), and `beta.cophub.app` invitation links.

### Remaining Resend configuration requirement

The current Resend key cannot create webhooks. To activate actual provider delivery statuses (Delivered/Delayed/Bounced/Failed) in production, the owner must in Resend:
1. Create a webhook pointing to `https://mdbwcekjixwappvlyxau.supabase.co/functions/v1/resend-webhook` with events at least `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed`, `email.complained` (opened/clicked may be included; ignored for status).
2. Copy the webhook signing secret (`whsec_...`) and set it as Supabase Edge secret `RESEND_WEBHOOK_SECRET`.
Until then, invitations show **Accepted by Email Provider** (never Delivered) based on Resend API acceptance; the webhook endpoint is deployed and returns 503 until the secret is configured. Optional: a full-access Resend key could alternatively support provider-status polling, but is not required for webhook delivery tracking.

## 7. Testing

### Automated backend/live integration — 30/30 pass (run 1)

Harness: `%TEMP%\opencode\invitation-email-backend-test.mjs`
Output: `%TEMP%\opencode\selftest\invitation-email\backend-run1.txt`

Covered:
- Admin MFA/AAL1/non-admin/anonymous gating for create and send actions.
- Standard manual invitation auto-send via Resend; provider acceptance persisted with message ID, timestamps, attempt count, `email_delivery_confirmed=false`.
- Sequential idempotency and concurrent identical idempotency submissions (one invitation, no duplicate email/rows).
- Custom-duration beta (137 days), indefinite complimentary Pro, and department-profile manual invitations.
- Existing legacy pending invitation opened/sent: token replaced on same row, recipient/name/agency/duration/notes preserved, new 14-day deadline, old token invalid, email accepted, no duplicate.
- Replacement token email-bound; wrong email rejected; recipient redemption and department profile retrieval/ack preserved.
- Website request approval and resend update invitation delivery tracking and request delivery tracking, no duplicate invitation.
- Revoked and redeemed invitations rejected for resend.
- Invalid Resend credentials: invitation created, failed status, sanitized error, no key leak, token/link available, profile payload preserved; restore key and retry on same row rotates link, attempt 2, profile/notes/duration preserved, old link invalid.
- Signed Resend webhook: rejects invalid/missing signature; Delivered only from provider event; duplicate event id ignored; older delayed event out-of-order ignored; bounce and failure events update status/error/timestamps and clear confirmed; unknown message/non-status events ignored.
- Scanner-style unauthenticated GET/HEAD with invitation URL did not redeem/activate/retrieve profile.
- Email template source checks for required branding/content/links/install instructions/no-payment/profile paragraph/tracking disabled/manual-vs-request wording.

### Browser UI verification — 19/19 pass (Chromium + WebKit, light/dark, iPhone/Pixel)

Harness: `%TEMP%\opencode\invitation-email-ui-test.mjs`
Outputs: `%TEMP%\opencode\selftest\invitation-email\ui-run5.txt` (preview) and `ui-live-beta.txt` (live `https://beta.cophub.app`); screenshots in same folder.

Covers:
- Send Invitation button + exact required explanatory text.
- Sending Invitation… state/double-submit prevention with delayed network and repeated programmatic clicks; only one invitation/email created.
- Standard manual invitation confirmation card fields, accepted message, exact buttons; email accepted by Resend and `email_delivery_confirmed=false`.
- Profile + custom 137-day invitation confirmation, encrypted payload preserved; department profile shown as Included.
- Indefinite complimentary Pro invitation.
- Invalid credentials failure confirmation: exact failure message, sanitized error (no key leak), manual Share/Copy/Link, Resend Invitation retry on same row, new link/deadline, profile/notes/duration preserved, attempt 2, no duplicate.
- Existing legacy pending invitation Open → detail Not Sent → confirmation dismiss leaves unchanged → confirm send rotates link/emails/preserves fields/shows new deadline; old token invalidated.
- History labels for Delivered, Delivery Delayed, Bounced, Failed, Delivery Unknown, Sending; delivered/bounced detail tracking fields (provider message ID, accepted timestamp, confirmed delivery, attempts, sanitized error).
- Website request approval UI still sends and tracks invitation delivery (provider acceptance on invitation + request).
- Chromium desktop + Pixel 7 Android dark, WebKit iPhone 13 light + dark responsive layouts/no horizontal overflow/light-dark modes.

Screenshots include: `admin-created-standard-chromium-light.png`, `admin-created-profile-chromium-light.png`, `admin-created-failed-chromium-light.png`, `admin-invitation-detail-pending-chromium-light.png`, `admin-invitations-pixel-dark.png`, `webkit-admin-invitations-light-iphone.png`, `webkit-admin-invitations-dark-iphone.png`.

### Missing Resend credential test — 1/1 pass

Harness: `%TEMP%\opencode\missing-resend-key-test.mjs`; output `missing-key-run1.txt`.
Temporarily removed `RESEND_API_KEY` from Edge secrets; creating a manual invitation returned a pending invitation with `email_delivery_status=failed`, sanitized error `Email service is not configured.`, null provider id, token/link still available and no secret leak. Secret restored to the live sending-only key afterward and function restarted.

### Authorized real-recipient delivery test

Harness: `%TEMP%\opencode\real-recipient-email-test.mjs`; output `real-recipient-run1.txt`.
Sent one synthetic manual invitation email from `CopHub Beta <no-reply@auth.cophub.app>` to the owner-authorized address `admin@cophub.app` with subject `Your CopHub invitation` and a 1-day unredeemed synthetic link. Result:
- Resend API accepted: provider message ID `01a2d165-0bba-7e47-b0e0-3d6a6b163364`, accepted timestamp `2027-01-01T13:16:30.033Z`.
- Invitation row recorded `email_delivery_status=provider_accepted`, provider message ID, attempts 1, `email_delivery_confirmed=false` (not Delivered).
- Synthetic invitation/user/admin/audit records were removed immediately after the test; the emailed link is no longer valid.
- **Not independently verified:** appearance in Resend's dashboard logs and actual inbox receipt. The configured Resend key is sending-only and returns 401 `restricted_api_key` for log/webhook/domain/email-status API reads; no mailbox credentials are available to this environment. Owner should confirm the test message in the `admin@cophub.app` inbox and Resend dashboard logs. No unsolicited emails were sent to officers; all other test sends used `delivered@resend.dev`.

### Live beta verification

- Live deployment: `https://579e9bf8.cophub-beta.pages.dev` and `https://beta.cophub.app`; verified `version.json` build `c083e0b840af` / `2.1.0` / beta true (built `2027-01-01T13:14:20.993Z`).
- Live beta Chromium+WebKit UI harness: **19/19 PASS** against `https://beta.cophub.app` (`selftest\invitation-email\ui-live-beta.txt`), including real Resend sends, failure/retry, existing pending invitation send, request approval, tracking labels, Pixel 7 dark and WebKit iPhone light/dark.
- Post-test cleanup verified: QA invitation/user/request rows = 0, synthetic webhook events = 0, `RESEND_WEBHOOK_SECRET` not left configured, `RESEND_API_KEY` restored and present; owner account/MFA and existing owner invitations untouched.

## 8. Department profile preservation

- Existing Include My Department Profile feature preserved: toggle disabled by default, preview, strict allowlist, AES-256-GCM server encryption, RLS isolation, recipient-only retrieval after email-verified redemption.
- Manual profile invitations create encrypted payload and send email with department name paragraph; profile content never in email/URL.
- Retry/resend/failed-send flows keep the same invitation and encrypted payload, update payload expiry with new deadline, and preserve notes/recipient/duration.
- Redemption/auto-install/compare/replace/retain behavior remains implemented via existing provisioning code and was re-verified in backend tests (redeem, profile_get, profile_ack) and earlier UI tests remain applicable.

## 9. Security and reliability preserved

- Email-bound single-use invitations, SHA-256 token hashes, admin MFA/AAL2 authorization, Supabase RLS, server validation, separate redemption/membership expiration, membership activation on redemption, device limits/offline entitlement/Free-Pro restrictions and encrypted department profile provisioning preserved.
- Plaintext tokens only generated server-side and returned once to authenticated admin/recipient as before; never stored/logged.
- Server-side idempotency (UUID key + advisory lock + unique index) and 30-second concurrent-send lock prevent duplicate invitations/repeated sends.
- Ambiguous provider timeouts/5xx marked Delivery Unknown (`unknown`) rather than failed or delivered; sanitized errors.
- Scanner safety verified.

## 10. Deployment, commits, costs, rollback

- Implementation commit pushed to `statewide-expansion`: `328839da6a428132d17980e0fb013f676381441e` (`328839d` `feat(invitations): automatically email manual invitations and track delivery`).
- GitHub Actions run `53143451357` — **CopHub Beta (Cloudflare Pages + R2)** — **success** (`prepare`, `build` incl. TypeScript/security checks/static export/safety gates, `deploy-pages`; `publish-r2` skipped by path filters).
- Live deployment `https://579e9bf8.cophub-beta.pages.dev` / `https://beta.cophub.app`; verified live version `c083e0b840af` (`2.1.0`, beta true).
- Supabase migrations `202612310013` and `202612310014` applied; Edge Functions `beta-request` (version 16) and `resend-webhook` (version 1, `verify_jwt=false`) deployed ACTIVE.
- Public website `https://cophub.app` unchanged; legacy KSA Lookup production, My 10-21, main bottom nav, citations, calendar, profiles/fines, backups, legal sync, news and unrelated Admin features untouched.
- Added monthly cost: **$0** (uses existing Resend Free, Supabase Free, Cloudflare Pages, GitHub Actions).
- Rollback instructions:
  1. App/UI/Edge rollback: revert implementation commit and the report commit (or deploy previous Cloudflare Pages deployment); Edge Function `beta-request` can be reverted from tag `pre-manual-invite-email-d57bf88`; remove `resend-webhook` function if rolling back fully.
  2. Database rollback SQL: drop `resend-webhook`-related functions `process_invitation_email_webhook(text,text,text,timestamptz,text)`, drop table `public.invitation_email_events`; restore prior `admin_list_invitations()`, `admin_approve_beta_request(...)`, `admin_reissue_beta_request_invitation(uuid,integer)` from `202612310010_department_profile_provisioning.sql`; restore `admin_prepare_invitation_email_send`/drop `admin_create_invitation_v2` (or keep columns/table inert); optionally drop added invitation email columns/indexes. Existing invitation/redemption functionality does not require deleting rows.
  3. Webhook secret/config rollback: remove `RESEND_WEBHOOK_SECRET`/disable Resend webhook if desired; `RESEND_API_KEY` unchanged.
