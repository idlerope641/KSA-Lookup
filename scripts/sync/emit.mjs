// Emit the legislative-change feed the News tab renders, from the last sync's
// diff. Amended/repealed/restored statutes become news items; brand-new
// watchlist entries appear as "new" only when they are not a full baseline
// (first-ever full fetch would otherwise flood the feed with every section).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))
const status = load('../../data/sync-status.json')
const statutes = load('../../data/statutes.json')

const discoveredExists = (() => {
  try {
    return load('../../data/discovered.json')
  } catch {
    return []
  }
})()

const severity = { repealed: 'watch', amended: 'watch', restored: 'info', new: 'watch' }
const label = { repealed: 'repealed', amended: 'amended — verify', restored: 'restored', new: 'new in the database' }

const items = []
const emitted = new Set()
const push = (code, kind) => {
  const id = `leg-${kind}-${code}`
  if (emitted.has(id)) return
  emitted.add(id)
  const s = statutes[code]
  const eff = s?.effective ? ` Effective ${s.effective}.` : ''
  items.push({
    id,
    date: (status.lastSyncedAt ?? '').slice(0, 10),
    title: `K.S.A. ${code} ${label[kind]}`,
    summary: s?.title
      ? `${s.title}${eff} ${kind === 'amended' ? 'Statute text changed in the official source — confirm the sheet still matches.' : kind === 'repealed' ? 'No longer in force.' : ''}`.trim()
      : `Legislative change detected for ${code}.${eff}`,
    ksa: [code],
    sourceUrl: s?.sourceUrl ?? '',
    effective: s?.effective ?? '',
    status: kind,
    category: kind === 'repealed' ? 'repealed' : kind === 'amended' ? 'amended' : 'new',
    severity: severity[kind],
  })
}

for (const c of status.repealed ?? []) push(c, 'repealed')
for (const c of status.amended ?? []) push(c, 'amended')
for (const c of status.restored ?? []) push(c, 'restored')
// Include tracked repealed sections even when the latest diff did not change.
for (const [code, s] of Object.entries(statutes)) if (s?.repealed) push(code, 'repealed')
if ((status.added ?? []).length && (status.added ?? []).length <= 50) for (const c of status.added) push(c, 'new')

// Entirely new statutes discovered from the composite lists, each already
// backed by verified authoritative text in data/statutes.json.
for (const d of discoveredExists) {
  const s = statutes[d.ksa_code]
  const eff = s?.upcoming ? ` Effective ${s.effective} (upcoming).` : s?.effective ? ` Effective ${s.effective}.` : ''
  items.push({
    id: `disc-${d.ksa_code}`,
    date: (status.lastSyncedAt ?? '').slice(0, 10),
    title: `New statute: ${d.ksa_code} — ${d.title}`,
    summary: `New Kansas law (${d.sub_category ?? 'new session'}).${eff} No Atchison fine on the sheet — verify current text.`,
    ksa: [d.ksa_code],
    sourceUrl: s?.sourceUrl ?? '',
    effective: s?.effective ?? '',
    status: 'new',
    severity: 'watch',
  })
}

// Upcoming effective dates and enforcement/expiration watch dates from verified
// statute metadata. These are historical/future-date notices, not fine changes.
const today = new Date().toISOString().slice(0, 10)
for (const [code, s] of Object.entries(statutes)) {
  if (s?.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(s.effectiveDate) && s.effectiveDate > today) {
    items.push({
      id: `effective-${code}`, date: today,
      title: `Upcoming effective date: K.S.A. ${code} — ${s.title}`,
      summary: `Verified official text takes effect ${s.effectiveDate}. History: ${s.history ? s.history.slice(0, 180) : 'see official source'}. Confirm before enforcement.`,
      ksa: [code], sourceUrl: s.sourceUrl ?? '', effective: s.effectiveDate, status: 'upcoming', category: 'upcoming', severity: 'watch',
    })
  }
  if (s?.warningUntil && /^\d{4}-\d{2}-\d{2}$/.test(s.warningUntil) && s.warningUntil > today) {
    items.push({
      id: `warning-${code}`, date: today,
      title: `Enforcement date watch: K.S.A. ${code} — ${s.title}`,
      summary: `Official history marks ${s.warningUntil} for this section. Verify current effective/enforcement status before charging. History: ${s.history ? s.history.slice(0, 160) : 'see official source'}`,
      ksa: [code], sourceUrl: s.sourceUrl ?? '', effective: s.warningUntil, status: 'upcoming', category: 'upcoming', severity: 'watch',
    })
  }
}

items.sort((a, b) => (a.date < b.date ? 1 : -1))

mkdirSync(new URL('../../data', import.meta.url), { recursive: true })
const outPath = new URL('../../data/legislative.json', import.meta.url)
const outText = JSON.stringify({ updated: status.lastSyncedAt, items }, null, 1) + '\n'
if (!existsSync(outPath) || readFileSync(outPath, 'utf8') !== outText) writeFileSync(outPath, outText)
console.log(`legislative items: ${items.length}`)
