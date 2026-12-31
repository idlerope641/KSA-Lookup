# Push notification feasibility — KSA Lookup static PWA

Date: 2026-12-30
Environment: GitHub Pages static export, offline-first PWA, no backend, no paid APIs, no cloud sync.

## Finding

True remote push notifications are **not feasible under the current constraints** without adding a backend (or paid push service) and server-side subscription storage. The app should continue to use in-app update notices and its automatic What’s New popup.

## Why

1. Web Push (including iOS Safari/Web Push for installed Home Screen apps on iOS 16.4+) requires:
   - a user permission prompt and a PushManager subscription,
   - a place to store each device’s subscription endpoint and keys,
   - a sender with VAPID credentials that calls the platform push service (APNs/Web Push).
2. KSA Lookup is a static GitHub Pages export. GitHub Pages cannot send Web Push and has no database or secrets store for subscriptions.
3. GitHub Actions could hold VAPID secrets and send pushes on a sync schedule, but it cannot privately store subscriber endpoints in a public repository, and there is no private backend in this project. Adding a database, serverless function, Firebase/Cloudflare service or similar would add operational cost/secrets and violate the no-paid-service/no-cloud-sync constraint without explicit approval.
4. iOS does not support Periodic Background Sync or service-worker background wakeups for static sites, so a service worker cannot reliably poll for updates while the app is closed.
5. Local notifications (`ServiceWorkerRegistration.showNotification`) can only be shown while the app/page or worker is running; they cannot wake a closed PWA and would add a permission prompt for little benefit.

## Current offline update behavior (retained)

- What’s New popup appears once per release based on `docs/version.json` / `whatsnew.json`.
- News tab includes bundled reference update items and refreshes from `news.json` when online.
- On open/resume the app checks `version.json` with `cache: no-store`, reloads when a new build is installed, and service-worker fetch handling refreshes the offline cache network-first.

## Future option (requires explicit approval)

If remote push becomes a requirement, the smallest paid-free-footprint design would be a serverless function plus a private managed subscription store (for example Cloudflare Workers + KV/D1 or Firebase Cloud Messaging). That would introduce an external account, secrets, privacy/retention obligations and likely recurring cost; it is intentionally not implemented.

## Verification

No push, camera, microphone, analytics or external inference code is included in the build. Offline update notices and News/What’s New remain in-app only.
