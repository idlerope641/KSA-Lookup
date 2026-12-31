// Build a complete Kansas Statutes Annotated inventory from the official
// Revisor XML section list and chapter indexes. Reconciles every XML section
// to an active chapter-index entry or an inactive XML-only page, and verifies
// tracked watchlist URLs/captions against the official inventory.
//
// Usage: node scripts/sync/inventory.mjs [--no-write]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { fetchWithTimeout } from './lib.mjs'

const ROOT = new URL('../../', import.meta.url)
const p = (rel) => new URL(rel, ROOT)
const load = (rel, fallback) => { try { return JSON.parse(readFileSync(p(rel), 'utf8')) } catch { return fallback } }
const XML_URL = 'https://www.ksrevisor.gov/statutes/ksa_sec_lookup.xml'
const BASE = 'https://www.ksrevisor.gov'

function clean(text) {
  return String(text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ').trim()
}

async function fetchIndex(ch) {
  const url = `${BASE}/statutes/ksa_ch${ch}.html`
  const html = await fetchWithTimeout(url, { timeoutMs: 20000, retries: 2 })
  const list = []
  const re = /<li>\s*([0-9]+[a-z]?-[^<\s]+)\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html))) list.push({ code: m[1], caption: clean(m[3]), url: BASE + m[2], chapter: ch })
  return list
}

const xml = await fetchWithTimeout(XML_URL, { timeoutMs: 30000, retries: 2 })
const xmlSections = [...xml.matchAll(/<section ksa_num="([^"]+)">([^<]+)<\/section>/g)].map((m) => ({
  code: m[1], chapter: m[1].split('-')[0], url: BASE + m[2].trim(),
}))
const chapters = [...new Set(xmlSections.map((x) => x.chapter))]
console.log(`official XML: ${xmlSections.length} sections across ${chapters.length} chapters`)

let cursor = 0
const active = []
const chapterStats = {}
const failures = []
await Promise.all(Array.from({ length: 5 }, async () => {
  while (true) {
    const i = cursor++
    if (i >= chapters.length) break
    const ch = chapters[i]
    try {
      const list = await fetchIndex(ch)
      active.push(...list)
      chapterStats[ch] = { indexed: list.length, xml: 0, inactive: 0, tracked: 0 }
    } catch (e) {
      failures.push({ chapter: ch, error: e?.message ?? String(e) })
      chapterStats[ch] = { indexed: 0, xml: 0, inactive: 0, tracked: 0, error: e?.message ?? String(e) }
    }
  }
}))
console.log(`active chapter indexes: ${active.length}, chapter failures: ${failures.length}`)

const activeByCode = new Map(active.map((x) => [x.code, x]))
const xmlByCode = new Map(xmlSections.map((x) => [x.code, x]))
const sections = load('data/sections.json', {})
const statutes = load('data/statutes.json', {})
const tracked = new Set(Object.keys(sections))

const all = xmlSections.map((x) => {
  const idx = activeByCode.get(x.code)
  const state = idx ? 'active' : 'inactive-xml-only'
  const st = chapterStats[x.chapter]
  if (st) { st.xml++; if (!idx) st.inactive++; if (tracked.has(x.code)) st.tracked++ }
  return { code: x.code, chapter: x.chapter, state, caption: idx?.caption ?? '', url: idx?.url ?? x.url, tracked: tracked.has(x.code) }
})

// Any active chapter-index entry absent from the XML list is a reconciliation
// mismatch (the XML is supposed to be the complete URL index).
const indexOnly = active.filter((x) => !xmlByCode.has(x.code)).map((x) => ({ code: x.code, caption: x.caption, url: x.url }))
const baseSection = (code) => code.replace(/(?:\([^)]*\))+$/, '')
const trackedNotInXml = []
const trackedNotActive = []
const trackedSubsectionMapped = []
const trackedLookup = new Map()
for (const code of tracked) {
  const base = baseSection(code)
  const xmlItem = xmlByCode.get(code) ?? xmlByCode.get(base)
  const idx = activeByCode.get(code) ?? activeByCode.get(base)
  if (!xmlByCode.has(code) && xmlItem) trackedSubsectionMapped.push({ code, base })
  if (!xmlItem) trackedNotInXml.push(code)
  if (!idx) trackedNotActive.push(code)
  trackedLookup.set(code, { xmlItem, idx })
}
const trackedUrlMismatch = []
const trackedCaptionMismatch = []
for (const code of tracked) {
  const { xmlItem, idx } = trackedLookup.get(code) ?? {}
  if (xmlItem && sections[code]?.url && sections[code].url !== xmlItem.url) trackedUrlMismatch.push({ code, saved: sections[code].url, official: xmlItem.url })
  if (idx && statutes[code]?.title && statutes[code].repealed !== true) {
    const normCap = (v) => clean(v).toLowerCase().replace(/\s+([.;,])/g, '$1').replace(/\s+/g, ' ').trim()
    const a = normCap(statutes[code].title)
    const b = normCap(idx.caption)
    if (a && b && a !== b) trackedCaptionMismatch.push({ code, saved: statutes[code].title, official: idx.caption })
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  sources: { xml: XML_URL, chapterIndexPattern: `${BASE}/statutes/ksa_ch{chapter}.html` },
  counts: {
    xmlSections: xmlSections.length,
    activeIndexed: active.length,
    inactiveXmlOnly: all.filter((x) => x.state === 'inactive-xml-only').length,
    tracked: tracked.size,
    trackedActive: tracked.size - trackedNotActive.length,
    trackedInactive: trackedNotActive.length,
    trackedNotInXml: trackedNotInXml.length,
    indexOnly: indexOnly.length,
    trackedUrlMismatch: trackedUrlMismatch.length,
    trackedCaptionMismatch: trackedCaptionMismatch.length,
  },
  reconciliation: {
    xmlEqualsActivePlusInactive: xmlSections.length === active.length + all.filter((x) => x.state === 'inactive-xml-only').length,
    chapterFailures: failures,
    indexOnly,
    trackedNotInXml,
    trackedNotActive,
    trackedSubsectionMapped,
    trackedUrlMismatch,
    trackedCaptionMismatch,
  },
  chapters: chapterStats,
  sections: all.map((x) => ({ code: x.code, c: x.chapter, s: x.state === 'active' ? 'a' : 'i', t: x.caption, u: x.url, w: x.tracked ? 1 : 0 })),
}
console.log(JSON.stringify(report.counts, null, 2))
console.log('reconciled:', report.reconciliation.xmlEqualsActivePlusInactive)
if (failures.length) console.log('chapter failures:', failures.slice(0, 10))
if (trackedNotInXml.length) console.log('tracked not in XML:', trackedNotInXml.slice(0, 20))
if (trackedUrlMismatch.length) console.log('tracked url mismatch:', trackedUrlMismatch.slice(0, 8))
if (trackedCaptionMismatch.length) console.log('tracked caption mismatch:', trackedCaptionMismatch.length, trackedCaptionMismatch.slice(0, 5))

if (!process.argv.includes('--no-write')) {
  mkdirSync(p('data'), { recursive: true })
  writeFileSync(p('data/ksa-inventory.json'), JSON.stringify(report) + '\n')
  const status = {
    generatedAt: report.generatedAt,
    counts: report.counts,
    reconciled: report.reconciliation.xmlEqualsActivePlusInactive && failures.length === 0,
    chapterFailures: failures.length,
    indexOnly: indexOnly.length,
    trackedNotInXml: trackedNotInXml.length,
    trackedUrlMismatch: trackedUrlMismatch.length,
    trackedCaptionMismatch: trackedCaptionMismatch.length,
  }
  writeFileSync(p('data/ksa-inventory-status.json'), JSON.stringify(status, null, 1) + '\n')
}
if (!report.reconciliation.xmlEqualsActivePlusInactive || failures.length) process.exitCode = 1
