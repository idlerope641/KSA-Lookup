# CopHub Marketing Website (cophub.app) — Deployment & Operations

**Status:** Static marketing site deployed to Cloudflare Pages project `cophub-marketing` (preview URL https://cophub-marketing.pages.dev, latest deployment preview https://443ec4ab.cophub-marketing.pages.dev); custom domain `cophub.app` is attached to the Pages project but **DNS record is not yet created** because the current local Wrangler OAuth token lacks DNS Edit permission. `cophub.app` therefore does not resolve yet.

**Legal entity:** CopHub LLC, a Kansas limited liability company. © 2026 CopHub LLC. CopHub™ is a trademark of CopHub LLC (™ only, no ®).

**Asset caching:** screenshot files are content-hash versioned (`<screen>-<theme>.<hash8>.webp`) because `/assets/*` is served `Cache-Control: public, max-age=31536000, immutable`; when a screenshot changes, the filename changes automatically so browsers/edge never keep a stale image. `cophub.app` is HTTP-cached at Cloudflare, so do not reuse an old screenshot filename for new bytes.

**Light/Dark app screenshots:** all app screenshots in the site use `<picture>` with hash-versioned `assets/<screen>-light.<hash>.webp` / `<screen>-dark.<hash>.webp` (540px WebP, ~24–63 KB each, 390×844 CSS px / 780×1688 @2x captures from the live beta app); the browser selects the system appearance source automatically, updates live on `prefers-color-scheme` change without reload, and only downloads the matching variant. Gallery screens: Lookup, Search Results, Department Configuration, Account & Membership, Citations, Court Calendar, Legislative News, Fine Schedule. Layout: 3 columns desktop/wide, 2 columns tablet (621–1024px), 1 column mobile (≤620px); phone frames show captures uncropped (`object-fit:contain`, 390/844 ratio, fixed width/height to prevent layout shift); clicking/tapping a screenshot opens an accessible lightbox (Esc/backdrop/× to close) with the appearance-matched image.

**Launch mode:** `marketing/index.html` script `SITE.mode='coming-soon'` (Coming Soon, CTA “Coming Soon”, beta form hidden/disabled). Other modes: `private-beta` (Request Beta Access; request backend/privacy notice not yet approved/enabled) and `commercial-launch` (requires explicit owner approval). Keep Coming Soon until beta request intake backend + approved privacy notice exist.

## 1. Minimum Cloudflare API token (exact steps)
1. Cloudflare dashboard → profile → **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Name: `CopHub GitHub Pages/Deploy`.
3. **Permissions (minimum):**
   - **Account · Cloudflare Pages · Edit** (create/deploy `cophub-marketing`, `cophub-production`; read deployments).
   - **Zone · DNS · Edit** — Zone Resources: **Include → Specific zone → cophub.app** only (create/verify CNAME/A records for `cophub.app`, `app.cophub.app`; do not grant All zones).
   - **Account · Workers R2 Storage · Edit** (required only for R2 legal sync/publish workflows; optional for marketing-only deploy).
   - **Account · Account Settings · Read** (optional; verifies account id; can omit).
   - Do **not** grant Global API Key, billing, Workers Scripts, or all-zone permissions.
4. **Account Resources:** Include → Specific account → `Dbolling1995@gmail.com's Account` (`3b4cbf33cef987b33801db0c2a037454`).
5. TTL: no expiry or long expiry per owner preference; restrict by IP if static office IP.
6. Create token → copy once (starts with `cf_`...). **Never paste in chat, source, logs or screenshots.**

## 2. Secure local + GitHub configuration
Local (already existing secure folder; do not commit):
- Save to `C:\Users\dboll\.cophub\cloudflare.env` (create with Notepad), containing:
  ```
  CLOUDFLARE_API_TOKEN=cf_...
  CLOUDFLARE_ACCOUNT_ID=3b4cbf33cef987b33801db0c2a037454
  ```
  The wrapper can load these into the current process (`Get-Content ... | ForEach-Object { ... }` or use a local secret loader) without printing values. Do not add to git.
GitHub Actions:
- Add repo secrets (or environment `cophub-beta`/`cophub-marketing` if created):
  `gh secret set CLOUDFLARE_API_TOKEN --repo idlerope641/KSA-Lookup` (paste when prompted; input hidden) and `gh secret set CLOUDFLARE_ACCOUNT_ID --repo idlerope641/KSA-Lookup --body 3b4cbf33cef987b33801db0c2a037454`.
- Existing variables: `COPHUB_R2_BUCKET`, `COPHUB_R2_PUBLIC_BASE_URL`; secrets `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK` are present.
- After adding secrets, rerun `cloudflare-beta.yml` (`gh workflow run cloudflare-beta.yml --repo idlerope641/KSA-Lookup --ref statewide-expansion -f deploy_pages=true` for manual; push also triggers) and legal sync workflows (`cophub-legal-sync.yml`, `beta-sync.yml`, `legislative-sync.yml`). Do not declare automation operational until jobs actually execute.

## 3. Create project & deploy
Project already created (`cophub-marketing`) via Pages API. Deploy (local):
```
cd marketing
wrangler pages deploy . --project-name=cophub-marketing --branch=main
```
or from repo root:
```
wrangler pages deploy marketing --project-name=cophub-marketing --branch=main
```
Custom domain was attached via `POST /accounts/<account>/pages/projects/cophub-marketing/domains {"name":"cophub.app"}`. **Remaining DNS step** (Cloudflare dashboard → cophub.app → DNS → Records, or API with DNS Edit token):
- Add **CNAME** — Name `@` (cophub.app), Target `cophub-marketing.pages.dev`, Proxy **Proxied**, TTL Auto. (Cloudflare flattens apex CNAME; previously no A/AAAA/CNAME exists — only MX/TXT Email Routing.)
- Wait for Pages custom domain status **Active** and HTTPS certificate **Active** (Google CA); verify `https://cophub.app/` and headers `X-Content-Type-Options`, `X-Frame-Options`, `Content-Security-Policy`, `Permissions-Policy`. Do not replace unrelated MX/TXT records.
Automated marketing workflow: can be added analogous to `cloudflare-beta.yml` using `wrangler pages deploy marketing --project-name=cophub-marketing --branch=main` with GitHub environment approval; not yet added/executed (secrets blocked).

## 4. Support email `support@cophub.app` (Cloudflare Email Routing — inbound only)
1. Cloudflare dashboard → cophub.app → **Email → Email Routing → Destination addresses** → Add destination (owner-controlled support mailbox/alias, not private personal inbox), click verification link in that mailbox.
2. **Routing rules → Create address** → Custom address `support@cophub.app` → action **Send to an email** → select verified destination → Save/Enable.
3. Send a test from an external mailbox to `support@cophub.app`; confirm receipt. Test reply workflow: either configure “Send mail as” in the destination mailbox (SMTP alias) or provide a reply process; Cloudflare Email Routing is **inbound forwarding only** — outbound auth email uses Resend (`no-reply@auth.cophub.app`) and cannot be used as a support mailbox. Do not advertise `support@cophub.app` on the site until inbound delivery + reply workflow are verified (currently footer says pending verification). Do not expose `admin@cophub.app` or personal forwarding address.

## 5. Environment separation / production note
- Marketing Pages project is independent of `cophub-beta` and `cophub-production`; deployments to `marketing/` cannot alter app environments.
- `cophub.app` root reserved exclusively for marketing; `beta.cophub.app` remains beta; `app.cophub.app` production is **not created** (see final readiness report). Production Supabase provisioning deferred pending explicit owner approval for any recurring expense; no Pro upgrade made.
- No payments/registration/commercial launch active; legal drafts pending owner + attorney approval.
