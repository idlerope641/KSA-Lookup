# Background push notifications — intentionally excluded

Date: 2026-12-31  
Environment: GitHub Pages static export, offline-first PWA, no backend, no paid APIs, no cloud sync.

## Classification

**Background push notifications are intentionally excluded from KSA Lookup.** They are not deferred, planned, or an outstanding limitation. The app does not request notification permission, does not register a PushManager subscription, and does not operate push servers, subscription storage or additional infrastructure.

## Why the exclusion is intentional

1. True Web Push requires a permission prompt, a per-device subscription endpoint/keys, a private subscription store and a VAPID-capable sender. KSA Lookup is a static GitHub Pages export with no backend, accounts or secrets store.
2. GitHub Pages cannot send push notifications. GitHub Actions could hold sender secrets but cannot privately store officer subscription endpoints in a public repository, and adding a serverless/database/push vendor would introduce an external account, privacy obligations and likely recurring cost.
3. iOS does not provide reliable periodic background polling for static sites, so a service worker cannot poll while the app is closed.
4. Officers can open KSA Lookup to check legislative and regulatory updates. This keeps the app free, private and infrastructure-free.

## Implemented in-app update behavior

- News checks automatically when the app opens, every **15 minutes during active sessions**, on reconnect and when returning to the app.
- **Refresh News** is available manually on the News tab.
- The News tab shows the last successful News check, in-app unread badges, Mark Read / Mark All Read, What's New once per application release and legal-source stale/failure warnings.
- What's New uses `version.json` / `whatsnew.json`; application updates prompt a reload through `version.json` (`cache: no-store`).
- Legislative updates, KAR/Register monitoring, KDWP snapshots, case-law updates and federal reference updates remain usable while the app is open and offline from the last verified bundle.

## Verification

No push, notification-permission, camera autostart, microphone, analytics or external inference code is included. The security audit scans the source/build for these APIs. About KSA Lookup and News Preferences explicitly state that background push notifications are intentionally excluded and explain that updates and badges are available while using the app.
