// CI gate: fail loudly instead of publishing bad legal data. Runs after the
// sync steps, before the build and deploy. Exits non-zero when anything is
// incomplete, duplicated, or would shrink the tracked set — so the workflow
// halts and the previous production build stays in place.
import { readFileSync, existsSync } from 'node:fs'

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))
const sections = load('../../data/sections.json')
const statutes = load('../../data/statutes.json')
const status = load('../../data/sync-status.json')
const quarantine = load('../../data/quarantine.json')
const offenses = load('../../data/offenses.json')
const discovered = (() => {
  try {
    return load('../../data/discovered.json')
  } catch {
    return []
  }
})()
const stateLaws = (() => {
  try {
    return load('../../data/state-laws.json')
  } catch {
    return []
  }
})()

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

// Duplicate prevention: a discovered statute must not collide with a sheet
// offense or with another discovered entry (keyed by K.S.A. code).
const sheetCodes = new Set(offenses.filter((o) => o.ksa_code).map((o) => o.ksa_code))
const discCodes = discovered.map((d) => d.ksa_code)
if (new Set(discCodes).size !== discCodes.length) warn('duplicate codes within discovered.json')
for (const c of discCodes) if (sheetCodes.has(c)) warn(`discovered code also in offenses.json: ${c}`)
const stateLawCodes = stateLaws.map((d) => d.ksa_code)
if (new Set(stateLawCodes).size !== stateLawCodes.length) warn('duplicate codes within state-laws.json')
for (const c of stateLawCodes) {
  if (sheetCodes.has(c)) warn(`state-law code also in offenses.json: ${c}`)
  if (discCodes.includes(c)) warn(`state-law code also in discovered.json: ${c}`)
  if (!sections[c]) warn(`state-law code missing from sections.json: ${c}`)
  if (!statutes[c]?.text || !statutes[c]?.title) warn(`state-law code missing verified text: ${c}`)
}

// Accidental-removal guard: the tracked set must never shrink.
const unresolvedCount = (quarantine.unresolved ?? []).length
if (Object.keys(statutes).length < Object.keys(sections).length - unresolvedCount) {
  warn(`statutes.json shrank: ${Object.keys(statutes).length} < ${Object.keys(sections).length - unresolvedCount}`)
}

if (fail) {
  console.log('VERIFY FAILED — skipping build/deploy')
  process.exit(1)
}
console.log(`VERIFY OK - ${Object.keys(statutes).length} statutes, ${codes.length} tracked, ${unresolvedCount} unresolved, ${discCodes.length} discovered, ${stateLawCodes.length} statewide reference statutes`)
