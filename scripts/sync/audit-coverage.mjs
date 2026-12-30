// Coverage audit for the statewide enforcement chapters (8, 21, 22, 41).
//
// The annual legislative sync only sees newly enacted/amended sections, so it
// cannot detect long-standing offenses that were never on the Atchison sheet.
// This audit reconciles the watchlist against:
//   1. the official Revisor chapter indexes (active sections), and
//   2. the complete ksa_sec_lookup.xml URL list, verifying that sections
//      present only in the XML index are repealed/reserved rather than active.
//
// It fails when the curated coverage policy (coverage-policy.mjs) finds an
// untracked enforcement section, or when a statewide lookup card is missing
// its section/statute text.
//
// Usage: node scripts/sync/audit-coverage.mjs [--no-xml] [--review]
import { readFileSync, existsSync } from 'node:fs'
import { fetchWithTimeout, parseStatute, classifyCaption } from './lib.mjs'
import { COVERAGE_CHAPTERS, selectCoverageGaps } from './coverage-policy.mjs'

const ROOT = new URL('../../', import.meta.url)
const load = (rel, fallback) => {
  try {
    return JSON.parse(readFileSync(new URL(rel, ROOT), 'utf8'))
  } catch {
    return fallback
  }
}
const sections = load('data/sections.json', {})
const statutes = load('data/statutes.json', {})
const offenses = load('data/offenses.json', [])
const discovered = existsSync(new URL('data/discovered.json', ROOT)) ? load('data/discovered.json', []) : []
const stateLaws = existsSync(new URL('data/state-laws.json', ROOT)) ? load('data/state-laws.json', []) : []
const tracked = new Set(Object.keys(sections))

const args = new Set(process.argv.slice(2))
const skipXml = args.has('--no-xml')
const showReview = args.has('--review')
const fail = (msg) => {
  console.log('  FAIL: ' + msg)
  process.exitCode = 1
}

async function fetchChapterIndex(ch) {
  const url = `https://www.ksrevisor.gov/statutes/ksa_ch${ch}.html`
  const html = await fetchWithTimeout(url, { timeoutMs: 20000, retries: 2 })
  const list = []
  const re = /<li>\s*([0-9]+[a-z]?-[^<\s]+)\s*<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html))) {
    const caption = m[3]
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    list.push({ code: m[1], caption, url: 'https://www.ksrevisor.gov' + m[2], chapter: ch })
  }
  return list
}

const index = []
for (const ch of COVERAGE_CHAPTERS) {
  try {
    const list = await fetchChapterIndex(ch)
    index.push(...list)
    console.log(`  fetched chapter ${ch} index: ${list.length} sections`)
  } catch (e) {
    console.error(`Failed to load ch${ch} index: ${e?.message ?? e}`)
    process.exit(1)
  }
}
const indexByCode = new Map(index.map((x) => [x.code, x]))
const indexCodes = new Set(index.map((x) => x.code))

console.log(`Coverage audit — chapters ${COVERAGE_CHAPTERS.join(', ')}`)
console.log(`  official active chapter index sections: ${index.length}`)
console.log(`  tracked watchlist sections: ${Object.keys(sections).length}`)
console.log(`  tracked in audited chapters: ${index.filter((x) => tracked.has(x.code)).length}`)
console.log(`  statewide reference cards: ${stateLaws.length}`)

// Curated coverage policy: every required enforcement gap must be tracked.
const missing = selectCoverageGaps(index, tracked)
console.log(`  curated coverage gaps remaining: ${missing.length}`)
for (const x of missing) fail(`MISSING [${x.chapter}] ${x.code} — ${x.caption}`)

// Statewide lookup-card integrity and duplicate prevention.
const stateLawCodes = stateLaws.map((x) => x.ksa_code)
if (new Set(stateLawCodes).size !== stateLawCodes.length) fail('duplicate codes in state-laws.json')
const sheetCodes = new Set(offenses.filter((o) => o.ksa_code).map((o) => o.ksa_code))
const discCodes = new Set(discovered.map((d) => d.ksa_code))
for (const x of stateLaws) {
  const c = x.ksa_code
  if (sheetCodes.has(c)) fail(`state-law card also in offenses.json: ${c}`)
  if (discCodes.has(c)) fail(`state-law card also in discovered.json: ${c}`)
  if (!sections[c]) fail(`state-law card missing from sections.json: ${c}`)
  if (!statutes[c]?.text || !statutes[c]?.title) fail(`state-law card missing verified text: ${c}`)
  if (!indexCodes.has(c)) fail(`state-law card not found in official chapter index: ${c}`)
}
const missingText = stateLawCodes.filter((c) => !statutes[c]?.text || !sections[c])
if (missingText.length) fail(`statewide cards missing verified text/section: ${missingText.length} (${missingText.slice(0, 8).join(', ')})`)

// Optional review list: captions the general classifier would auto-include
// that are intentionally left out of the curated policy.
const leftover = index.filter((x) => !tracked.has(x.code) && !missing.some((m) => m.code === x.code))
const review = leftover.filter((x) => classifyCaption(x.caption, x.code).decision === 'include')
if (review.length) {
  console.log(`  non-policy sections flagged by the general classifier: ${review.length} (administrative/procedural; --review to list)`)
  if (showReview) for (const x of review.slice(0, 60)) console.log(`    review ${x.code} — ${x.caption.slice(0, 120)}`)
}

// Reconcile the complete official XML URL list. Some sections exist only in
// ksa_sec_lookup.xml because the chapter HTML index omits repealed pages. Each
// XML-only page must verify as repealed/reserved; an active page here means the
// chapter index was incomplete and the coverage audit has a gap.
if (!skipXml) {
  const xmlUrl = 'https://www.ksrevisor.gov/statutes/ksa_sec_lookup.xml'
  let xmlCodes
  try {
    const xml = await fetchWithTimeout(xmlUrl, { timeoutMs: 20000, retries: 2 })
    const wanted = new Set(COVERAGE_CHAPTERS)
    xmlCodes = [...xml.matchAll(/<section ksa_num="([^"]+)">([^<]+)<\/section>/g)]
      .map((m) => ({ code: m[1], url: 'https://www.ksrevisor.gov' + m[2].trim() }))
      .filter((x) => wanted.has(x.code.split('-')[0]))
  } catch (e) {
    fail(`could not fetch official XML section index: ${e?.message ?? e}`)
  }
  if (xmlCodes) {
    const xmlOnly = xmlCodes.filter((x) => !indexCodes.has(x.code))
    const nonRepealed = []
    let cursor = 0
    await Promise.all(
      Array.from({ length: Math.min(8, xmlOnly.length) }, async () => {
        while (true) {
          const i = cursor++
          if (i >= xmlOnly.length) break
          const item = xmlOnly[i]
          try {
            const html = await fetchWithTimeout(item.url, { timeoutMs: 15000, retries: 1 })
            const parsed = parseStatute(html)
            const inactive = parsed.repealed || /^(?:repealed|reserved)\.?$/i.test((parsed.caption ?? '').trim())
            if (!inactive) nonRepealed.push({ ...item, caption: parsed.caption || '(no caption)' })
          } catch (e) {
            nonRepealed.push({ ...item, caption: `FETCH ERROR: ${e?.message ?? e}` })
          }
        }
      }),
    )
    console.log(`  official XML sections in audited chapters: ${xmlCodes.length}`)
    console.log(`  active index + XML-only inactive pages: ${index.length} + ${xmlOnly.length} = ${index.length + xmlOnly.length}`)
    console.log(`  XML-only pages verified repealed/reserved: ${xmlOnly.length - nonRepealed.length}/${xmlOnly.length}`)
    for (const x of nonRepealed) fail(`XML-only section is not marked repealed/reserved: ${x.code} — ${x.caption}`)
    if (index.length + xmlOnly.length !== xmlCodes.length) {
      fail(`chapter index and XML list do not reconcile (${index.length} + ${xmlOnly.length} != ${xmlCodes.length})`)
    }
  }
} else {
  console.log('  XML reconciliation skipped (--no-xml)')
}

if (process.exitCode) console.log('COVERAGE AUDIT FAILED')
else console.log('COVERAGE OK — no unbackfilled enforcement sections in audited chapters')
