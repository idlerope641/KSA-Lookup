// Apply authoritative fixes for tracked sections whose saved URL or caption no
// longer matches the official Revisor inventory. Never invents text; fetches
// each mismatched page from the official URL listed in the inventory.
// Also retires a stale discovered card when its section is now repealed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fetchWithTimeout, parseStatute, extractSchedule, isFutureISO } from './lib.mjs'

const ROOT = new URL('../../', import.meta.url)
const p = (rel) => new URL(rel, ROOT)
const load = (rel, fallback) => { try { return JSON.parse(readFileSync(p(rel), 'utf8')) } catch { return fallback } }
const write = (rel, value) => writeFileSync(p(rel), JSON.stringify(value, null, 1) + '\n')
const inventory = load('data/ksa-inventory.json', null)
if (!inventory) throw new Error('Run scripts/sync/inventory.mjs first')
const report = inventory.reconciliation ?? {}
const mismatches = report.trackedUrlMismatch ?? []
const sections = load('data/sections.json', {})
const statutes = load('data/statutes.json', {})
const discovered = load('data/discovered.json', [])

function urlParts(url) {
  const m = url.match(/\/\d+_(\d+)_([0-9a-z,]+)\.html/i)
  if (!m) return { article: '', section: '' }
  const article = m[1].replace(/^0+/, '') || '0'
  let section = m[2]
  if (/^\d+$/.test(section)) section = section.replace(/^0+/, '') || '0'
  return { article, section }
}

function parseCode(code) { return code }

let fixed = 0
for (const item of mismatches) {
  const { code, official } = item
  const html = await fetchWithTimeout(official, { timeoutMs: 20000, retries: 2 })
  const parsed = parseStatute(html)
  if (!parsed.ok || !parsed.caption) throw new Error(`Could not parse official page for ${code}`)
  const now = Date.now()
  const sched = extractSchedule(parsed.text, parsed.history)
  const entry = {
    code,
    title: parsed.caption,
    text: parsed.text,
    history: parsed.history,
    repealed: !!parsed.repealed,
    effective: parsed.effective,
    effectiveDate: sched.effectiveDate || null,
    effectiveCertain: sched.effectiveCertain,
    warningUntil: sched.warningUntil || null,
    upcoming: sched.effectiveDate ? isFutureISO(sched.effectiveDate, now) : false,
    notes: sched.notes || [],
    sourceUrl: official,
  }
  const parts = urlParts(official)
  sections[code] = { url: official, article: parts.article, section: parts.section }
  statutes[code] = entry
  const snapshotPath = p(`data/statutes/${code}.json`)
  const key = `${parsed.caption}|${parsed.text}|${parsed.history}`
  writeFileSync(snapshotPath, JSON.stringify({
    code,
    history: [{ date: new Date(now).toISOString(), caption: parsed.caption, text: parsed.text, history: parsed.history, effective: parsed.effective, key }],
  }, null, 1) + '\n')
  fixed++
  console.log(`fixed ${code} -> ${parsed.caption}${parsed.repealed ? ' [REPEALED]' : ''}`)
}

// Retire discovered cards whose official section is repealed, and refresh
// titles for discovered cards whose caption changed.
let removedDiscovered = 0
let updatedDiscovered = 0
const nextDiscovered = []
for (const d of discovered) {
  const st = statutes[d.ksa_code]
  if (st?.repealed) {
    removedDiscovered++
    console.log(`retired repealed discovered card ${d.ksa_code}`)
    continue
  }
  if (st?.title && st.title !== d.title) {
    nextDiscovered.push({ ...d, title: st.title })
    updatedDiscovered++
    console.log(`refreshed discovered card title ${d.ksa_code} -> ${st.title}`)
  } else {
    nextDiscovered.push(d)
  }
}
write('data/sections.json', sections)
write('data/statutes.json', statutes)
write('data/discovered.json', nextDiscovered)
if (!existsSync(p('data/discovered.json'))) write('data/discovered.json', [])
console.log(`reconciled ${fixed} tracked section URL/caption mismatches; discovered updated ${updatedDiscovered}, retired ${removedDiscovered}`)
