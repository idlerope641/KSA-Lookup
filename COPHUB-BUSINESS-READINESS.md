# CopHub™ Business, Trademark, Support & Commercial Readiness Checklist

**Status:** advisory checklist only. No trademark filing, entity formation, banking, insurance purchase, legal fees or financial commitments have been made or initiated.

## Business & trademark readiness (owner/professional action required)
- [ ] Comprehensive trademark clearance for “CopHub” in relevant classes (software/SaaS, law enforcement reference) before filing or commercial launch; consider similar marks/domains/social handles. (Attorney/trademark search service)
- [ ] Decide federal trademark filing (e.g., USPTO intent-to-use/use-based) and international strategy; keep ™ until registration; do not use ® before registration. (Trademark attorney)
- [ ] Choose business entity (LLC/corporation, state of formation, registered agent) and ownership/IP assignment (including logo/artwork ownership). (Attorney/accountant)
- [ ] Business banking/accounting/tax setup; sales tax/economic nexus/SaaS tax review; Stripe tax decisions; bookkeeping; privacy/refund policy alignment. (CPA/bookkeeper)
- [ ] Liability/professional insurance appropriate for law-enforcement reference software; cyber/E&O as advised; review disclaimers with insurer/counsel. (Insurance broker)
- [ ] Attorney review of Privacy Policy, Terms of Service, Legal Reference Disclaimer, subscription/auto-renewal/refund/trial terms, data retention/deletion and any law-enforcement-specific obligations (not CJIS certified; do not claim CJIS). (Attorney)
- [ ] Customer support procedures: support@cophub.app triage, response targets, bug/security escalation, privacy deletion requests, refund/cancellation handling, no sensitive data in email/screenshots; refund and cancellation policies published before paid launch. (Owner)
- [ ] Approval gates: owner approval required for pricing/trial/refund terms, Stripe activation, paid email tier, public launch, tester invitations and outreach.

## Support email status & Cloudflare setup
- **admin@cophub.app:** private administrator sign-in address; Cloudflare Email Routing forwards inbound to owner's personal mailbox (confirmed working for auth mail). Not a public support address; do not expose destination mailbox publicly.
- **support@cophub.app:** not verified/configured via dashboard/API in this cycle; not advertised as operational. Inbound MX for `cophub.app` already points to Cloudflare Email Routing (`route1/2/3.mx.cloudflare.net`). Exact setup:
  1. User's Cloudflare dashboard → `cophub.app` → **Email → Email Routing → Routing rules** → Create address `support` (full `support@cophub.app`).
  2. Enable **Custom address**; set destination to an owner-controlled support mailbox/alias (not necessarily admin personal inbox); verify destination email via Cloudflare verification link.
  3. Create forwarding rule `support@cophub.app → destination`. Send a test from an external address and confirm inbox receipt; reply FROM support requires an outbound sending method (Cloudflare Email Routing is **inbound forwarding only**; use personal mailbox “send as” setup or later an outbound provider; do not confuse with Resend SMTP used for auth).
  4. Update website/drafts to advertise support@cophub.app only after inbound delivery + reply workflow are verified.
- **No new paid email services** were added; auth email continues through approved Resend Free SMTP (`no-reply@auth.cophub.app`).

## Legal drafts
See `COPHUB-LEGAL-DRAFTS.md` (Privacy Policy, Terms of Service, Legal Reference Disclaimer, Subscription & Cancellation, Data Retention & Deletion, Support/Contact). Drafts require owner approval and attorney review; no guarantees of legal accuracy/security/availability/compliance are claimed.
