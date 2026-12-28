// Discovery: parse the Revisor's annual "New, Amended & Repealed — By KSA"
// composite lists, find entirely new law-enforcement statutes (chapters 8, 21,
// 22, 22a, 41 and controlled-substance article 65-41xx), verify each against
// its authoritative page, and add them to the watchlist + searchable database.
// Quarantines anything it cannot verify. Never invents a fine.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { parseComposite } from './composite.mjs'
import { extractPdfText } from './pdftotext.mjs'
import { resolveCode, parseStatute, isFuture, isLERelevant, looksAdministrative, isGarbledCaption } from './lib.mjs'

const RPT = 'https://www.ksrevisor.gov/rpts'
// Years to audit. Defaults to the current calendar year; pass YEARS="2023,2024,2025,2026" for a full audit.
const yearsArg = process.env.YEARS || String(new Date().getUTCFullYear())
const years = yearsArg.split(',').map((y) => y.trim()).filter(Boolean)

const sectionsFile = new URL('../../data/sections.json', import.meta.url)
const statutesFile = new URL('../../data/statutes.json', import.meta.url)
const discoveredFile = new URL('../../data/discovered.json', import.meta.url)
const statusFile = new URL('../../data/discovery-status.json', import.meta.url)

const sections = JSON.parse(readFileSync(sectionsFile))
const statutes = existsSync(statutesFile) ? JSON.parse(readFileSync(statutesFile)) : {}
const discovered = existsSync(discoveredFile) ? JSON.parse(readFileSync(discoveredFile)) : []

const newCodes = new Map() // code -> { effective, year }
const allRecords = []

for (const year of years) {
  const url = `${RPT}/${year}NewAmendsAndRepealsKSAOrder.pdf`
  let res
  try {
    res = await fetch(url, { headers: { 'user-agent': 'KSA-Lookup/1.0 (legislative sync)' } })
  } catch {
    console.log(`  ${year}: download failed`)
    continue
  }
  if (!res.ok) {
    console.log(`  ${year}: HTTP ${res.status} (no composite list that year?)`)
    continue
  }
  const text = await extractPdfText(new Uint8Array(await res.arrayBuffer()))
  const records = parseComposite(text)
  allRecords.push(...records)
  for (const r of records) if (r.type === 'new') newCodes.set(r.code, { effective: r.effective, year, delayed: r.delayed })
  console.log(`  ${year}: ${records.length} records, ${records.filter((r) => r.type === 'new').length} new`)
}

const relevant = [...newCodes.keys()].filter(isLERelevant).filter((c) => !(c in sections))
const quarantine = []
const imported = []
const skippedRepealed = []

for (const code of relevant) {
  const meta = newCodes.get(code)
  const resolved = await resolveCode(code)
  if (!resolved.ok) {
    quarantine.push({ code, reason: `unresolvable: ${resolved.reason}`, effective: meta.effective, year: meta.year })
    await sleep(120)
    continue
  }
  const res = await fetch(resolved.url, { headers: { 'user-agent': 'KSA-Lookup/1.0 (legislative sync)' } })
  if (!res.ok) {
    quarantine.push({ code, reason: `HTTP ${res.status}`, url: resolved.url, effective: meta.effective, year: meta.year })
    await sleep(120)
    continue
  }
  const html = await res.text()
  const parsed = parseStatute(html)
  if (!parsed.ok || !parsed.caption || parsed.repealed) {
    const reason = !parsed.ok ? parsed.reason : parsed.repealed ? 'repealed on fetch' : 'no caption'
    ;(parsed.repealed ? skippedRepealed : quarantine).push({ code, reason, effective: meta.effective, year: meta.year })
    await sleep(120)
    continue
  }
  if (looksAdministrative(parsed.caption)) {
    quarantine.push({ code, reason: 'administrative, not an offense — review', caption: parsed.caption, effective: meta.effective, year: meta.year })
    await sleep(120)
    continue
  }
  if (isGarbledCaption(parsed.caption)) {
    quarantine.push({ code, reason: 'garbled caption — review', caption: parsed.caption, effective: meta.effective, year: meta.year })
    await sleep(120)
    continue
  }

  const upcoming = meta.effective ? isFuture(meta.effective) : false
  const entry = {
    code,
    title: parsed.caption,
    text: parsed.text,
    history: parsed.history,
    repealed: false,
    effective: meta.effective || parsed.effective || '',
    upcoming,
    sourceUrl: resolved.url,
    fetchedAt: new Date().toISOString(),
  }
  statutes[code] = entry
  sections[code] = { url: resolved.url, article: resolved.article, section: resolved.section }

  const is8 = code.startsWith('8-')
  imported.push({
    ksa_code: code,
    city_ordinance: null,
    city_section: null,
    title: parsed.caption,
    aliases: [],
    category: is8 ? 'Traffic' : 'Criminal',
    sub_category: `State law · ${meta.year} session`,
    fine: 'State law',
    court_cost: '',
    no_court_cost: true,
    state_law: true,
    offense_type: '?',
    elements: [
      'New Kansas statute — no Atchison fine on the sheet.',
      'Confirm the effective date and current text before citing.',
    ],
    quick_notes: `New in the ${meta.year} session. Effective ${meta.effective || 'see source'}${upcoming ? ' (upcoming)' : ''}. No Atchison fine — verify at ksrevisor.gov.`,
  })
  console.log(`  + ${code} — ${parsed.caption.slice(0, 60)}`)
  await sleep(150)
}

// Merge (keep previously verified discoveries, refresh the just-imported ones).
const byCode = new Map(discovered.map((d) => [d.ksa_code, d]))
for (const d of imported) byCode.set(d.ksa_code, d)
const merged = Array.from(byCode.values()).sort((a, b) => (a.ksa_code > b.ksa_code ? 1 : -1))

writeFileSync(sectionsFile, JSON.stringify(sections, null, 1) + '\n')
writeFileSync(statutesFile, JSON.stringify(statutes, null, 1))
writeFileSync(discoveredFile, JSON.stringify(merged, null, 1) + '\n')

const status = {
  lastDiscoveryAt: new Date().toISOString(),
  years,
  newStatutesFound: newCodes.size,
  allRecords: allRecords.length,
  leRelevant: newCodes.size ? [...newCodes.keys()].filter(isLERelevant).length : 0,
  alreadyTracked: [...newCodes.keys()].filter(isLERelevant).filter((c) => c in sections).length,
  imported: imported.map((i) => i.ksa_code),
  skippedRepealed: skippedRepealed.map((s) => s.code),
  quarantine,
}
writeFileSync(statusFile, JSON.stringify(status, null, 1))

console.log(`\ndiscovered ${imported.length} new statute(s), quarantined ${quarantine.length}, skipped-repealed ${skippedRepealed.length}`)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
