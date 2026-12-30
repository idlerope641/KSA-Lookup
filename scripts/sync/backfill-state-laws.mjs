// One-time (and repeatable) gap backfill for statewide statutes that predate
// the annual "new/amended" discovery lists and are not on the Atchison sheet.
// Uses the official Revisor chapter indexes and authoritative statute pages.
//
// Selection is deliberately limited to chapters 8 (traffic), 21 (crimes),
// 22 (criminal procedure offenses) and 41 (alcohol), which are the enforcement
// chapters the lookup already follows. Section text is fetched and verified;
// anything repealed or unparsable is skipped. Produces data/state-laws.json
// (statewide reference cards) plus sections/statutes/snapshots.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { parseStatute, extractSchedule, fetchWithTimeout, isFutureISO } from './lib.mjs'
import { classifyCaption } from './lib.mjs'
import { COVERAGE_CHAPTERS, selectCoverageGaps } from './coverage-policy.mjs'

const ROOT = new URL('../../', import.meta.url)
const p = (rel) => new URL(rel, ROOT)
const readJSON = (rel, fallback) => {
  try {
    return JSON.parse(readFileSync(p(rel), 'utf8'))
  } catch {
    return fallback
  }
}
const writeJSON = (rel, value, newline = '\n') => writeFileSync(p(rel), JSON.stringify(value, null, 1) + newline)

const CHAPTERS = COVERAGE_CHAPTERS
// Plain-language search terms for high-traffic statewide offenses whose
// official captions use older or narrower wording (e.g. "selling sexual
// relations" vs. "prostitution").
const STATE_LAW_ALIASES = {
  '8-1567a': ['under 21 DUI', 'underage DUI', 'zero tolerance DUI', 'minor DUI', 'under 21 driving under the influence'],
  '8-15,111': ['texting while driving', 'text messaging while driving', 'texting and driving'],
  '8-1520a': ['move over law', 'passing stopped emergency vehicle', 'passing emergency vehicle'],
  '21-5301': ['attempt', 'attempted crime'],
  '21-5302': ['conspiracy', 'criminal conspiracy'],
  '21-5303': ['criminal solicitation', 'solicitation of crime'],
  '21-5402': ['first degree murder', 'murder 1', 'murder one', 'premeditated murder'],
  '21-5403': ['second degree murder', 'murder 2', 'murder two'],
  '21-5405': ['involuntary manslaughter'],
  '21-5406': ['vehicular homicide', 'vehicular manslaughter'],
  '21-5408': ['kidnapping', 'aggravated kidnapping'],
  '21-5414': ['domestic battery', 'domestic violence battery', 'DV battery'],
  '21-5415': ['criminal threat', 'terroristic threat', 'aggravated criminal threat'],
  '21-5420': ['robbery', 'aggravated robbery', 'armed robbery'],
  '21-5426': ['human trafficking', 'sex trafficking', 'labor trafficking', 'trafficking'],
  '21-5427': ['stalking', 'stalker', 'cyberstalking'],
  '21-5503': ['rape'],
  '21-5703': ['manufacturing meth', 'meth lab', 'manufacture controlled substance', 'cook meth'],
  '21-5705': ['distribution of controlled substances', 'selling drugs', 'drug distribution', 'drug dealing', 'drug trafficking'],
  '21-5706': ['drug possession', 'possession of controlled substances'],
  '21-5709': ['drug paraphernalia', 'paraphernalia', 'drug pipe', 'syringe'],
  '21-5807': ['burglary', 'aggravated burglary', 'breaking and entering'],
  '21-5812': ['arson', 'aggravated arson', 'setting fire'],
  '21-5823': ['forgery', 'forged check', 'fake check'],
  '21-5824': ['making false information', 'false information'],
  '21-6107': ['identity theft', 'identity fraud'],
  '21-6302': ['carrying a weapon', 'criminal carrying of a weapon'],
  '21-6304': ['felon with a gun', 'felon in possession of a firearm', 'convicted felon firearm'],
  '21-6412': ['animal cruelty', 'cruelty to animals', 'animal abuse'],
  '21-6414': ['dog fighting', 'dogfight'],
  '21-6417': ['cockfighting'],
  '21-6419': ['prostitution', 'soliciting prostitution', 'prostitute', 'selling sex'],
  '21-6420': ['pimping', 'promoting prostitution', 'pandering', 'brothel'],
  '21-6421': ['patronizing prostitution', 'buying sex', 'john'],
  '21-6501': ['extortion'],
  '21-6506': ['commercial bribery'],
  '41-712': ['liquor hours', 'alcohol hours', 'Sunday liquor sales'],
  '41-715': ['selling alcohol to intoxicated person', 'over-serving', 'overserving'],
  '41-2725': ['drinking at state capitol', 'alcohol at capitol'],
  '22-4405': ['escape from custody', 'escape'],
  '22-4903': ['offender registration violation', 'sex offender registration violation'],
}
const sections = readJSON('data/sections.json', {})
const cleanCardTitle = (title) => title.replace(/^Same;\s*/i, '').trim()
const statutes = readJSON('data/statutes.json', {})
const stateLaws = readJSON('data/state-laws.json', [])
const tracked = new Set(Object.keys(sections))
const cardByCode = new Map(stateLaws.map((x) => [x.ksa_code, x]))

async function loadIndex(ch) {
  const url = `https://www.ksrevisor.gov/statutes/ksa_ch${ch}.html`
  const html = await fetchWithTimeout(url)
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
for (const ch of CHAPTERS) {
  try {
    const list = await loadIndex(ch)
    index.push(...list)
    console.log(`index ch${ch}: ${list.length} sections`)
  } catch (e) {
    console.error(`index ch${ch} failed: ${e?.message ?? e}`)
  }
}

// Keep previously imported statewide cards intact; only untracked gaps are
// fetched. (Previously imported codes are already in sections.json.)
const candidates = selectCoverageGaps(index, tracked).filter((x) => !cardByCode.has(x.code))
console.log(`candidates to fetch: ${candidates.length}`)
if (process.env.DRY_RUN) {
  for (const c of candidates) console.log(`${c.code} | ${c.caption}`)
  process.exit(0)
}

function urlParts(url, code) {
  const m = url.match(/\/\d+_(\d+)_([0-9a-z,]+)\.html/i)
  if (!m) return { article: '', section: '' }
  const article = m[1].replace(/^0+/, '') || '0'
  let section = m[2]
  if (/^\d+$/.test(section)) section = section.replace(/^0+/, '') || '0'
  return { article, section }
}

const CONC = Math.max(1, Math.min(6, Number(process.env.CONC || 4)))
let cursor = 0
let done = 0
let added = 0
let failed = 0
let skippedRepealed = 0
const failures = []

async function fetchOne(item) {
  const { code, url } = item
  let parsed
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const html = await fetchWithTimeout(url)
      parsed = parseStatute(html, code)
      if (parsed.ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 150))
  }
  if (!parsed?.ok || !parsed.text || !parsed.caption) {
    failed++
    failures.push({ code, reason: parsed?.reason ?? 'fetch/parse failed' })
    return
  }
  if (parsed.repealed || /^repealed\.?$/i.test(parsed.caption.trim())) {
    skippedRepealed++
    return
  }
  const now = Date.now()
  const sched = extractSchedule(parsed.text, parsed.history)
  const entry = {
    code,
    title: parsed.caption,
    text: parsed.text,
    history: parsed.history,
    repealed: false,
    effective: parsed.effective,
    effectiveDate: sched.effectiveDate || null,
    effectiveCertain: sched.effectiveCertain,
    warningUntil: sched.warningUntil || null,
    upcoming: sched.effectiveDate ? isFutureISO(sched.effectiveDate, now) : false,
    notes: sched.notes || [],
    sourceUrl: url,
  }
  const parts = urlParts(url, code)
  sections[code] = { url, article: parts.article, section: parts.section }
  statutes[code] = entry

  const chapter = code.split('-')[0]
  const category = chapter === '8' ? 'Traffic' : 'Criminal'
  cardByCode.set(code, {
    ksa_code: code,
    city_ordinance: null,
    city_section: null,
    title: cleanCardTitle(parsed.caption),
    aliases: [],
    category,
    sub_category: 'Statewide law',
    fine: 'State law',
    court_cost: '',
    no_court_cost: true,
    state_law: true,
    offense_type: '?',
    elements: [
      'Statewide Kansas statute - not on the Atchison fine sheet.',
      'Confirm the required elements, subsection and current text at ksrevisor.gov before citing.',
    ],
    quick_notes: `K.S.A. ${code}. Statewide law; no Atchison amount on the sheet. Verify current text at ksrevisor.gov.`,
  })

  const snapshotPath = p(`data/statutes/${code}.json`)
  if (!existsSync(snapshotPath)) {
    mkdirSync(p('data/statutes'), { recursive: true })
    const key = `${parsed.caption}|${parsed.text}|${parsed.history}`
    writeFileSync(
      snapshotPath,
      JSON.stringify(
        { code, history: [{ date: new Date(now).toISOString(), caption: parsed.caption, text: parsed.text, history: parsed.history, effective: parsed.effective, key }] },
        null,
        1,
      ),
    )
  }
  added++
  const cls = classifyCaption(parsed.caption, code)
  if (added % 25 === 0) console.log(`  fetched ${added} new (${done}/${candidates.length})...`)
  void cls
}

await Promise.all(
  Array.from({ length: Math.min(CONC, candidates.length) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= candidates.length) break
      const item = candidates[i]
      await fetchOne(item)
      done++
      await new Promise((r) => setTimeout(r, 35))
    }
  }),
)

// Apply curated plain-language aliases to every previously imported card too,
// so rerunning the importer refreshes aliases without refetching old codes.
for (const card of cardByCode.values()) {
  card.aliases = STATE_LAW_ALIASES[card.ksa_code] ?? []
  card.title = cleanCardTitle(card.title)
}

writeJSON('data/sections.json', sections)
writeJSON('data/statutes.json', statutes)
writeJSON('data/state-laws.json', [...cardByCode.values()].sort((a, b) => (a.ksa_code > b.ksa_code ? 1 : -1)))

const trackedCount = Object.keys(sections).length
const status = readJSON('data/sync-status.json', {})
status.tracked = trackedCount
status.fetched = trackedCount
writeJSON('data/sync-status.json', status)
for (const rel of ['data/last-sync.json', 'public/last-sync.json']) {
  if (existsSync(p(rel))) {
    const doc = readJSON(rel, {})
    doc.tracked = trackedCount
    doc.fetched = trackedCount
    writeJSON(rel, doc)
  }
}

console.log(`\nbackfill added ${added}, skipped repealed ${skippedRepealed}, failed ${failed}, candidates ${candidates.length}`)
console.log(`sections ${trackedCount}, statutes ${Object.keys(statutes).length}, statewide cards ${cardByCode.size}`)
if (failures.length) {
  console.log('failures:')
  for (const f of failures) console.log(`  ${f.code}: ${f.reason}`)
  process.exitCode = 1
}
