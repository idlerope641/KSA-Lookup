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
const push = (code, kind) => {
  const s = statutes[code]
  const eff = s?.effective ? ` Effective ${s.effective}.` : ''
  items.push({
    id: `leg-${kind}-${code}`,
    date: (status.lastSyncedAt ?? '').slice(0, 10),
    title: `K.S.A. ${code} ${label[kind]}`,
    summary: s?.title
      ? `${s.title}${eff} ${kind === 'amended' ? 'Statute text changed in the official source — confirm the sheet still matches.' : kind === 'repealed' ? 'No longer in force.' : ''}`.trim()
      : `Legislative change detected for ${code}.${eff}`,
    ksa: [code],
    sourceUrl: s?.sourceUrl ?? '',
    effective: s?.effective ?? '',
    status: kind,
    severity: severity[kind],
  })
}

for (const c of status.repealed ?? []) push(c, 'repealed')
for (const c of status.amended ?? []) push(c, 'amended')
for (const c of status.restored ?? []) push(c, 'restored')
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

items.sort((a, b) => (a.date < b.date ? 1 : -1))

mkdirSync(new URL('../../data', import.meta.url), { recursive: true })
const outPath = new URL('../../data/legislative.json', import.meta.url)
const outText = JSON.stringify({ updated: status.lastSyncedAt, items }, null, 1) + '\n'
if (!existsSync(outPath) || readFileSync(outPath, 'utf8') !== outText) writeFileSync(outPath, outText)
console.log(`legislative items: ${items.length}`)
