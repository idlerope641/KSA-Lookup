# Revoked Invitation Swipe-to-Delete + Delete All — Completion Report

Date: 2027-01-01
Branch: `statewide-expansion`
Implementation commit: `365a7e3` (`feat(admin): swipe-to-delete and delete-all for revoked invitations`)
Previous baseline: `1288dbc` (department-profile provisioning report)

## Summary

Admin → Invitations → **Revoked invitations** now supports:

1. **Swipe left on a revoked invitation row** to reveal a red **X** delete action. Swipe right closes it. Tapping the red X asks for confirmation and deletes that revoked invitation.
2. **Delete all** button in the Revoked invitations card header (shown only when revoked invitations exist). It asks for confirmation, deletes all visible revoked invitations, hides the button, and shows `None.` with an updated count.

Deleting is implemented as an auditable archive-style deletion: the invitation is removed from active admin lists and invitation statistics and its stored token hash is permanently invalidated; the row is retained with `deleted_at` metadata so linked public beta-request history and foreign-key references remain intact. Any associated department-profile provisioning payload is immediately marked revoked and its ciphertext/IV purged.

## Implementation

### Database — `supabase/migrations/202612310012_revoked_invitation_delete.sql`

- Adds `public.invitations.deleted_at timestamptz` and partial index `invitations_active_status_idx` for active rows.
- Updates `admin_list_invitations()` to exclude deleted invitations (returns only metadata as before).
- Updates `admin_stats()` so pending/expired/revoked/total/redeemed invitation counts exclude deleted rows.
- Adds `admin_delete_invitation(p_id uuid)`:
  - Administrator MFA gate via `public.is_admin()` (`administrator access required`).
  - Rejects missing invitations and any invitation not in `revoked` status (`Only revoked invitations can be deleted.`).
  - Idempotent for already-deleted revoked rows (`alreadyDeleted: true`).
  - Purges ciphertext/IV and marks associated provisioning payload `revoked` with `ciphertext_purged_at`.
  - Sets `deleted_at = now()` and rotates `token_hash` to a random SHA-256 hash (old link permanently unusable; deleted link rejection verified).
  - Audits `invitation.delete` with target invitation ID and no profile contents.
- Adds `admin_delete_revoked_invitations()`:
  - Admin MFA gate; updates all active revoked invitations in one statement/CTE, purges related payload ciphertexts, rotates token hashes, audits one `invitation.delete_all` event with `deletedCount`; returns `{ deletedCount }`; safe no-op `{ deletedCount: 0 }` when none.
- Guards `admin_regenerate_invitation()` and `admin_reissue_beta_request_invitation()` so deleted invitations cannot be regenerated/resurrected; linked request resend returns a clear “associated invitation was deleted” error.
- Grants execute only to `authenticated` (RPCs enforce admin + MFA); `anon` denied.

### Client wrappers — `lib/cloud.ts`

- `adminDeleteInvitation(session, id)` → RPC `admin_delete_invitation`.
- `adminDeleteAllRevokedInvitations(session)` → RPC `admin_delete_revoked_invitations`.

### Admin UI — `app/admin-panel.tsx` + `app/globals.css`

- Revoked group rows use a touch/mouse pointer swipe container (`SwipeRevokedRow`):
  - `touch-action: pan-y` so vertical page scrolling remains natural; horizontal drags translate the row content up to 68px left.
  - Red X button (accessible `aria-label="Delete revoked invitation for …"`) sits behind the row; revealed at the swipe threshold, hidden from tab order/AT while closed.
  - Swipe right past threshold closes the action; pointer capture and cancel handling included.
  - Confirmation dialog before deletion; loading state disables actions; errors/notices use existing admin alert/notice UI.
- Revoked card header has a `Delete all` danger secondary button (`data-revoked-delete-all`), confirmation naming the count, notice reporting deleted count, and `load()` refresh.
- Non-revoked groups (Pending/Redeemed/Expired), reissue link behavior, department-profile provisioning metadata, admin requests UI and navigation remain unchanged.
- CSS additions: `.admin-card-head`, `.admin-swipe-row`, `.admin-swipe-delete`, `.admin-swipe-content`, and header-adjacent row border fixes.

## Testing

### Static checks

- `tsc --noEmit --skipLibCheck`: passed.
- Cloudflare beta static build (`build-cophub-cloud.cjs` helper): passed, stamped `v2.1.0`.
- Migration applied successfully to Supabase project `mdbwcekjixwappvlyxau`.

### Live backend verification — 14/14 pass

Harness: `C:\Users\dboll\AppData\Local\Temp\opencode\revoked-invitation-delete-backend-test.mjs`
Output: `%TEMP%\opencode\selftest\revoked-delete\backend-run2.txt`

Covered:

- Non-admin, admin AAL1 and anonymous denied `admin_delete_invitation` (403/403/401).
- Deleting a pending (non-revoked) invitation rejected.
- Deleting a revoked profile invitation: hidden from `admin_list_invitations`, token hash rotated, payload ciphertext/IV purged and status `revoked`, `ciphertext_purged_at` set, `invitation.delete` audit written; `admin_stats` revoked count decremented; repeat delete idempotent (`alreadyDeleted`); deleted link redeem rejected; regenerate rejected.
- `admin_delete_revoked_invitations`: deletes all visible revoked invitations, leaves revoked list/stats at 0, writes `invitation.delete_all` audit, linked beta-request detail retains invitation reference/status revoked, request resend rejected with clear deleted-invitation error, second delete-all is `{deletedCount:0}`, owner verified MFA preserved.
- Test data cleaned; pre-existing owner revoked invitation rows restored after bulk-delete test.

### Browser UI verification — 11/11 pass (Chromium + WebKit, live beta)

Harness: `C:\Users\dboll\AppData\Local\Temp\opencode\revoked-invitation-delete-ui-test.mjs`
Outputs: `%TEMP%\opencode\selftest\revoked-delete\ui-run4.txt` (preview) and `ui-live-beta.txt` (live `https://beta.cophub.app`)

Covered:

- Revoked box shows Delete all and swipeable rows with hidden red X delete (accessible labels present; content starts `translateX(0px)`).
- Swipe left (Chromium mouse pointer drag) reveals red X (`translateX(-68px)`, `aria-hidden=false`); swipe right closes (`translateX(0px)`, `aria-hidden=true`).
- Clicking red X deletes row, removes it from UI, sets `deleted_at`, writes audit.
- Delete all removes all revoked rows from UI and database, shows `None.`, hides Delete all button, writes bulk audit.
- No horizontal overflow or page errors on mobile viewport.
- WebKit iPhone 13 dark: touch-like pointer swipe reveals red X, tapping deletes row and server marks deleted, Delete all visible, no overflow/errors; screenshots captured (`revoked-swipe-open-webkit-dark.png`, `revoked-swipe-open-chromium-light.png`).
- Live beta run repeated all 11 checks against `https://beta.cophub.app` with 11/11 pass.

### Cleanup verification

After live beta tests: QA revoked-delete users/invitations/admins = 0; owner account = 1; owner verified MFA factor = 1; owner revoked invitations restored and visible (`owner_revoked_active=2`, `owner_deleted=0`). Existing owner pending profile invitation payload remains `awaiting_redemption`.

## Deployment and Live Verification

- Commit pushed: `365a7e3` (implementation), report follow-up commit.
- GitHub Actions run `53139795664` — **CopHub Beta (Cloudflare Pages + R2)** — **success** (`prepare`, `build` including TypeScript + security/regression checks, `deploy-pages` all success; `publish-r2` skipped by path filters).
- Live deployment: `https://46ddfbf2.cophub-beta.pages.dev` and `https://beta.cophub.app`; verified `version.json` build `be1bfb7bf586` / `2.1.0` / beta true.
- Live beta Chromium+WebKit UI verification: **11/11 PASS** against `https://beta.cophub.app` (`selftest\revoked-delete\ui-live-beta.txt`).
- Marketing site unchanged (`cophub.app` untouched); no production `main`, Stripe/commercial or paid service changes. Added monthly cost: **$0**.

## Caveats

- Physical-device touch testing was not performed; automated WebKit iPhone touch-like pointer and Chromium pointer tests were used. Recommended quick physical check: swipe a revoked row on iPhone Safari/Home Screen app and tap the red X.
- Delete is an archive-style deletion (hidden from lists/statistics, token invalidated, payload purged, linked request history preserved) rather than physical row removal, by design to preserve request/audit referential integrity.

## Rollback

- Revert commit `365a7e3` (or deploy previous Cloudflare Pages deployment) to restore the previous Admin UI/client.
- Backend rollback SQL: drop functions `public.admin_delete_invitation(uuid)` and `public.admin_delete_revoked_invitations()`, restore `admin_list_invitations()`, `admin_regenerate_invitation(uuid)`, `admin_reissue_beta_request_invitation(uuid,integer)` and `admin_stats()` from `202612310010_department_profile_provisioning.sql` / `202612310005_security_hardening.sql`; optionally `alter table public.invitations drop column deleted_at` and drop index `invitations_active_status_idx` (keep column if archived rows must remain hidden). No existing invitation rows need deletion for rollback.
