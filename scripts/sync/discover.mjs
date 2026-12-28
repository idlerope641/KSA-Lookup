// Discovery: parse the Revisor's annual "New, Amended & Repealed — By KSA"
// composite lists, classify every newly-enacted section across all chapters as
// law-enforcement relevant (or not) from its official caption, verify each
// relevant statute against its authoritative page, and add it to the watchlist
// plus the searchable database. Uncertain matches are quarantined, never
// imported, and no fine is ever invented.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { parseComposite } from './composite.mjs'
import { extractPdfText } from './pdftotext.mjs'
import { resolveCode, parseStatute, classifyCaption, isGarbledCaption, extractSchedule, isFutureISO, fetchWithTimeout, LE_CHAPTERS } from './lib.mjs'

const RPT = 'https://www.ksrevisor.gov/rpts'
const yearsArg = process.env.YEARS || String(new Date().getUTCFullYear())
const years = yearsArg.split(',').map((y) => y.trim()).filter(Boolean)

const sectionsFile = new URL('../../data/sections.json', import.meta.url)
const statutesFile = new URL('../../data/statutes.json', import.meta.url)
const discoveredFile = new URL('../../data/discovered.json', import.meta.url)
const statusFile = new URL('../../data/discovery-status.json', import.meta.url)

const sections = JSON.parse(readFileSync(sectionsFile))
const statutes = existsSync(statutesFile) ? JSON.parse(readFileSync(statutesFile)) : {}
const discovered = existsSync(discoveredFile) ? JSON.parse(readFileSync(discoveredFile)) : []

const cacheFile = new URL('../../data/discovery-cache.json', import.meta.url)
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile)) : {}
let cacheDirty = false

function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

// ==== 1. Collect new sections from the composite lists ======================
const newCodes = new Map() // code -> { effective, year, delayed }
let allRecords = 0
for (const year of years) {
  const url = `${RPT}/${year}NewAmendsAndRepealsKSAOrder.pdf`
  let bytes
  try {
    bytes = await fetchWithTimeout(url, { type: 'bytes' })
  } catch {
    console.log(`  ${year}: download failed`)
    continue
  }
  const text = await extractPdfText(bytes)
  const records = parseComposite(text)
  allRecords += records.length
  for (const r of records) if (r.type === 'new') newCodes.set(r.code, { effective: r.effective, year, delayed: r.delayed })
  console.log(`  ${year}: ${records.length} records, ${records.filter((r) => r.type === 'new').length} new`)
}

// ==== 2. What has already been classified ===================================
const priorStatus = existsSync(statusFile) ? JSON.parse(readFileSync(statusFile)) : {}
const processed = new Set([
  ...discovered.map((d) => d.ksa_code),
  ...(priorStatus.quarantine ?? []).map((q) => q.code),
  ...(priorStatus.excluded ?? []),
])
const candidates = [...newCodes.keys()].filter((c) => !(c in sections) && !processed.has(c))

const imported = []
const quarantine = priorStatus.quarantine ?? []
const excluded = new Set(priorStatus.excluded ?? [])
const skippedRepealed = priorStatus.skippedRepealed ?? []
let scanned = 0

for (const code of candidates) {
  const meta = newCodes.get(code)
  // Chapter pre-filter: only criminal/traffic/procedure/intoxicant chapters are
  // even fetched. Everything else is quarantined from its composite metadata
  // alone — no network round-trip — so the audit runs in seconds, not minutes.
  const ch = (code.match(/^(\d+)/) ?? [''])[1]
  if (!LE_CHAPTERS.has(ch)) {
    quarantine.push({ code, reason: 'outside criminal/traffic chapters — review', effective: meta.effective, year: meta.year })
    continue
  }
  scanned++
  if (scanned % 50 === 0 && cacheDirty) {
    writeIfChanged(cacheFile, JSON.stringify(cache, null, 1))
    cacheDirty = false
  }
  let parsed
  let resolvedUrl
  let resolvedArticle
  let resolvedSection

  const cached = cache[code]
  if (cached && (cached.caption || cached.text)) {
    parsed = {
      ok: true,
      caption: cached.caption,
      text: cached.text ?? '',
      history: cached.history ?? '',
      repealed: !!cached.repealed,
      effective: cached.history ?? '',
    }
    resolvedUrl = cached.url
    resolvedArticle = cached.article
    resolvedSection = cached.section
  } else {
    const resolved = await resolveCode(code)
    if (!resolved.ok) {
      quarantine.push({ code, reason: `unresolvable: ${resolved.reason}`, effective: meta.effective, year: meta.year })
      await sleep(80)
      continue
    }
    let html
    try {
      html = await fetchWithTimeout(resolved.url)
    } catch (e) {
      quarantine.push({ code, reason: `fetch failed: ${e?.message ?? e}`, url: resolved.url, effective: meta.effective, year: meta.year })
      await sleep(80)
      continue
    }
    parsed = parseStatute(html)
    resolvedUrl = resolved.url
    resolvedArticle = resolved.article
    resolvedSection = resolved.section
    cache[code] = { url: resolved.url, article: resolved.article, section: resolved.section, caption: parsed.caption, text: parsed.text, history: parsed.history, repealed: parsed.repealed }
    cacheDirty = true
  }

  if (!parsed.ok || !parsed.caption || parsed.repealed) {
    const reason = !parsed.ok ? parsed.reason : parsed.repealed ? 'repealed on fetch' : 'no caption'
    ;(parsed.repealed ? skippedRepealed : quarantine).push({ code, reason, effective: meta.effective, year: meta.year })
    await sleep(40)
    continue
  }
  if (isGarbledCaption(parsed.caption)) {
    quarantine.push({ code, reason: 'garbled caption — review', caption: parsed.caption, effective: meta.effective, year: meta.year })
    await sleep(40)
    continue
  }
  const cls = classifyCaption(parsed.caption, code)
  if (cls.decision === 'exclude') {
    excluded.add(code)
    await sleep(40)
    continue
  }
  if (cls.decision === 'review') {
    quarantine.push({ code, reason: 'uncertain relevance — review', caption: parsed.caption, effective: meta.effective, year: meta.year })
    await sleep(40)
    continue
  }

  // Verified, enforcement-relevant new statute.
  const sched = extractSchedule(parsed.text, parsed.history)
  const effectiveDate = sched.effectiveDate // ISO or null
  const upcoming = effectiveDate ? isFutureISO(effectiveDate) : meta.effective ? isFutureISH(meta.effective) : false
  const entry = {
    code,
    title: parsed.caption,
    text: parsed.text,
    history: parsed.history,
    repealed: false,
    effective: meta.effective || parsed.effective || '',
    effectiveDate,
    effectiveCertain: sched.effectiveCertain,
    warningUntil: sched.warningUntil || null,
    upcoming,
    notes: sched.notes || [],
    sourceUrl: resolvedUrl,
  }
  statutes[code] = entry
  sections[code] = { url: resolvedUrl, article: resolvedArticle, section: resolvedSection }

  const is8 = code.startsWith('8-')
  const effLabel = upcoming ? ` Effective ${effectiveDate ?? meta.effective} (upcoming).` : effectiveDate ? ` Effective ${effectiveDate}.` : ''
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
    quick_notes: `New in the ${meta.year} session.${effLabel} No Atchison fine — verify at ksrevisor.gov.`,
  })
  console.log(`  + ${code} — ${parsed.caption.slice(0, 60)}`)
  await sleep(40)
}

// ==== 3. Merge + persist ====================================================
const byCode = new Map(discovered.map((d) => [d.ksa_code, d]))
for (const d of imported) byCode.set(d.ksa_code, d)
const merged = Array.from(byCode.values()).sort((a, b) => (a.ksa_code > b.ksa_code ? 1 : -1))

writeIfChanged(sectionsFile, JSON.stringify(sections, null, 1) + '\n')
writeIfChanged(statutesFile, JSON.stringify(statutes, null, 1))
writeIfChanged(discoveredFile, JSON.stringify(merged, null, 1) + '\n')
if (cacheDirty) writeIfChanged(cacheFile, JSON.stringify(cache, null, 1))

const status = {
  years,
  newStatutesFound: newCodes.size,
  allRecords,
  imported: [...new Set([...(priorStatus.imported ?? []), ...imported.map((i) => i.ksa_code)])],
  excluded: [...excluded],
  skippedRepealed,
  quarantine,
}
writeIfChanged(statusFile, JSON.stringify(status, null, 1))

console.log(`\ndiscovered ${imported.length} new (${candidates.length} candidates scanned), quarantined ${quarantine.length} total, excluded ${excluded.size} total`)

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
function isFutureISH(md) {
  const m = md?.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (!m) return false
  return new Date(`${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}T00:00:00Z`).getTime() > Date.now()
}
