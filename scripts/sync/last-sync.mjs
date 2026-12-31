// Write the last-successful-sync marker to the three places it is served:
//   data/last-sync.json     bundled into the app (offline fallback)
//   public/last-sync.json   source for the next build
//   docs/last-sync.json     served to installed PWAs right now (runtime fetch)
// This file is the "ran today" signal; it is tiny so a no-content day can
// update it without a full rebuild.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'

const load = (p) => {
  try {
    return JSON.parse(readFileSync(new URL(p, import.meta.url)))
  } catch {
    return {}
  }
}

const status = load('../../data/sync-status.json')
const disc = load('../../data/discovery-status.json')
// Never use the report-generation time as a successful legal sync time.
// data/sync-status.json is only updated after a successful tracked KSA sync.
const lastSuccess = typeof status.lastSyncedAt === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(status.lastSyncedAt) ? status.lastSyncedAt : null
const doc = {
  lastSuccessfulSyncAt: lastSuccess,
  statusGeneratedAt: new Date().toISOString(),
  tracked: status.tracked ?? 0,
  fetched: status.fetched ?? 0,
  amended: (status.amended ?? []).length,
  repealed: (status.repealed ?? []).length,
  discovered: (disc.imported ?? []).length,
  contentChanged: status.contentChanged ?? false,
  years: disc.years ?? [],
  reportNote: 'statusGeneratedAt is report generation time; lastSuccessfulSyncAt is the last verified KSA sync.',
}
const text = JSON.stringify(doc, null, 1) + '\n'

for (const p of ['../../data/last-sync.json', '../../public/last-sync.json', '../../docs/last-sync.json']) {
  const f = new URL(p, import.meta.url)
  mkdirSync(new URL('.', f), { recursive: true })
  if (!existsSync(f) || readFileSync(f, 'utf8') !== text) writeFileSync(f, text)
}
console.log(`last-sync ${doc.lastSuccessfulSyncAt}`)
