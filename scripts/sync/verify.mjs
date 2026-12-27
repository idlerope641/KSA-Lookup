// CI gate: fail loudly instead of publishing bad legal data. Runs after fetch,
// before the build. Exits non-zero when any tracked statute failed to fetch or
// parse, so the workflow halts and keeps the previous production build.
import { readFileSync, existsSync } from 'node:fs'

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))

const sections = load('../../data/sections.json')
const statutes = load('../../data/statutes.json')
const status = load('../../data/sync-status.json')
const quarantine = load('../../data/quarantine.json')

let fail = false
const warn = (m) => {
  console.log('VERIFY: ' + m)
  fail = true
}

const codes = Object.keys(sections)
const missing = codes.filter((c) => !statutes[c] || !statutes[c].text || !statutes[c].title)
if (missing.length) warn(`missing/empty statute data for ${missing.length} code(s): ${missing.slice(0, 10).join(', ')}`)
if (!status.lastSyncedAt) warn('no lastSyncedAt')
if (status.errors?.length) warn(`${status.errors.length} fetch error(s)`)
if (status.fetched !== codes.length) warn(`fetched ${status.fetched}/${codes.length}`)
for (const q of quarantine.parse ?? []) warn(`quarantined parse failure: ${q.code}`)

if (fail) {
  console.log('VERIFY FAILED — skipping build/deploy')
  process.exit(1)
}
console.log(`VERIFY OK — ${Object.keys(statutes).length} statutes, ${codes.length} tracked, ${quarantine.unresolved?.length ?? 0} unresolved`)
