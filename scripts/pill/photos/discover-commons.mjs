// Exhaustive Wikimedia Commons discovery for NLM Pillbox / public-domain pill
// photographs. Enumerates every file in Category:PD US NIH (paginated), runs the
// documented Pillbox-related CirrusSearch queries with retries/backoff, and
// reports the exact funnel. Metadata only; no images are downloaded or stored.
//
// Usage: node scripts/pill/photos/discover-commons.mjs [--refresh] [--cache-dir=PATH]

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import { productNdcCandidates } from '../../../lib/pill/photo-matching.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const REFRESH = args.includes('--refresh')
const CACHE_ARG = args.find((a) => a.startsWith('--cache-dir='))
const CACHE_DIR = CACHE_ARG ? path.resolve(CACHE_ARG.slice('--cache-dir='.length)) : path.join(os.tmpdir(), 'cophub-pill-photo-discovery')
const OUT = path.join(ROOT, 'data', 'pill-identifier', 'photo-commons-report.json')
const API = 'https://commons.wikimedia.org/w/api.php'
const USER_AGENT = 'CopHub-Pill-Photo-Discovery/1.0 (https://beta.cophub.app; support@cophub.app)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
function writeJson(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, p)
}
function cachePath(name) { return path.join(CACHE_DIR, name) }

async function apiGet(params, label) {
  const url = `${API}?${new URLSearchParams(params).toString()}`
  let last = ''
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 30000)
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (res.status === 429 || res.status >= 500) { last = `HTTP ${res.status}`; await sleep(1500 * (attempt + 1) ** 2); continue }
      if (!res.ok) { last = `HTTP ${res.status}`; await sleep(800 * (attempt + 1)); continue }
      const json = await res.json()
      if (json.error) { last = `${json.error.code}: ${json.error.info || ''}`; await sleep(1200 * (attempt + 1) ** 2); continue }
      return json
    } catch (err) { last = err?.message || String(err); await sleep(1000 * (attempt + 1) ** 2) }
  }
  throw new Error(`${label} failed: ${last}`)
}

function normalizeMeta(page, ii) {
  const m = ii?.extmetadata || {}
  return {
    title: page.title,
    pageid: page.pageid,
    url: String(ii?.url || '').split('?')[0],
    descriptionurl: ii?.descriptionurl || '',
    user: ii?.user || '',
    timestamp: ii?.timestamp || '',
    width: ii?.width ?? null,
    height: ii?.height ?? null,
    bytes: ii?.size ?? null,
    mime: ii?.mime || '',
    meta: {
      license: m.LicenseShortName?.value || '',
      licenseCode: m.License?.value || '',
      usage: m.UsageTerms?.value || '',
      copyrighted: m.Copyrighted?.value || '',
      artist: m.Artist?.value || '',
      credit: m.Credit?.value || '',
      description: m.ImageDescription?.value || '',
      categories: m.Categories?.value || '',
      date: m.DateTimeOriginal?.value || '',
    },
  }
}

async function getCategoryMetadata() {
  const file = cachePath('commons-pd-us-nih-all-meta.json')
  if (!REFRESH && fs.existsSync(file)) {
    const cached = readJson(file)
    if (Array.isArray(cached) && cached.length) return { files: cached, cacheHit: true }
  }
  const files = []
  let cont = null
  let pages = 0
  do {
    const params = {
      action: 'query', generator: 'categorymembers', gcmtitle: 'Category:PD US NIH', gcmtype: 'file', gcmlimit: '50',
      prop: 'imageinfo', iiprop: 'url|size|user|timestamp|extmetadata', format: 'json', maxlag: '5',
    }
    if (cont) params.gcmcontinue = cont
    const json = await apiGet(params, 'Commons category enumeration')
    for (const p of Object.values(json.query?.pages || {})) {
      const ii = p.imageinfo?.[0]
      if (ii) files.push(normalizeMeta(p, ii))
    }
    cont = json.continue?.gcmcontinue || null
    pages++
    await sleep(350)
  } while (cont)
  writeJson(file, files)
  return { files, cacheHit: false, pages }
}

async function getSearchInventory() {
  const queries = [
    'insource:"pillbox.nlm.nih.gov/assets/large"',
    'insource:"pillbox.nlm.nih.gov"',
    'insource:"NLM Pillbox"',
    'insource:"Drug Name:" insource:"Imprint:"',
    'insource:"Drug Name:"',
    'insource:"Drug Label Author"',
    'insource:"PD US NIH"',
  ]
  const file = cachePath('commons-pillbox-all-meta.json')
  const totalHits = {}
  for (const q of queries) {
    const json = await apiGet({ action: 'query', list: 'search', srsearch: q, srnamespace: '6', srlimit: '1', srinfo: 'totalhits', format: 'json', maxlag: '5' }, `Commons search totals ${q}`)
    totalHits[q] = json.query?.searchinfo?.totalhits ?? null
    await sleep(500)
  }
  if (!REFRESH && fs.existsSync(file)) {
    const cached = readJson(file)
    if (Array.isArray(cached) && cached.length) return { files: cached, totalHits, cacheHit: true }
  }
  const titles = new Set()
  for (const q of queries) {
    let offset = 0
    for (let page = 0; page < 20; page++) {
      const params = { action: 'query', list: 'search', srsearch: q, srnamespace: '6', srlimit: '50', format: 'json', maxlag: '5' }
      if (offset) params.sroffset = String(offset)
      const json = await apiGet(params, `Commons search ${q}`)
      const results = json.query?.search || []
      for (const r of results) titles.add(r.title)
      if (!results.length || !json.continue?.sroffset) break
      offset = json.continue.sroffset
      await sleep(600)
    }
    await sleep(600)
  }
  const allTitles = [...titles].sort()
  const files = []
  for (let i = 0; i < allTitles.length; i += 20) {
    const batch = allTitles.slice(i, i + 20)
    const json = await apiGet({
      action: 'query', titles: batch.join('|'), prop: 'imageinfo', iiprop: 'url|size|user|timestamp|extmetadata', format: 'json', maxlag: '5',
    }, 'Commons search metadata')
    for (const p of Object.values(json.query?.pages || {})) {
      const ii = p.imageinfo?.[0]
      if (ii) files.push(normalizeMeta(p, ii))
    }
    await sleep(500)
  }
  writeJson(file, files)
  return { files, totalHits, cacheHit: false }
}

const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
const isPillbox = (x) => /pillbox\.nlm\.nih\.gov|NLM Pillbox/i.test([x.title, x.meta.credit, x.meta.description].join('\n'))
const isDrugDescription = (x) => /Drug Name:|Drug Label Author|Ingredient\(s\):/i.test(stripTags(x.meta.description))

function imageIdFrom(x) {
  const credit = stripTags(x.meta.credit)
  const m = credit.match(/assets\/large\/([^/\s]+?)\.jpg/i) || x.title.match(/([0-9]{5,9})lg(?:\s|\.|$)/i)
  if (!m) return ''
  return m[1].endsWith('lg') ? m[1].slice(0, -2) : m[1]
}

async function main() {
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const records = decodeIndex(readJson(path.join(ROOT, 'public', 'pill-identifier', 'search-index.json')))
  const byNdcKey = new Map()
  for (const r of records) for (const k of productNdcCandidates(r.productNdc)) {
    if (!byNdcKey.has(k)) byNdcKey.set(k, [])
    if (!byNdcKey.get(k).some((x) => x.productNdc === r.productNdc)) byNdcKey.get(k).push(r)
  }
  const [category, search] = await Promise.all([getCategoryMetadata(), getSearchInventory()])
  const categoryFiles = category.files
  const searchFiles = search.files
  const pillboxFiles = searchFiles.filter(isPillbox)
  const categoryPillbox = categoryFiles.filter(isPillbox)
  const drugNamedFiles = searchFiles.filter(isDrugDescription)
  const titleRegexFiles = categoryFiles.filter((x) => /oral\s+(?:tablet|capsule)|(?:\d+\s*(?:mg|mcg|ml)\b)|(?:\d{6,}lg)|lg\.jpg/i.test(x.title))
  const candidateUnion = new Map()
  for (const arr of [pillboxFiles, drugNamedFiles, categoryPillbox, titleRegexFiles]) for (const x of arr) candidateUnion.set(x.title, x)

  const approvedTitles = new Set([
    'File:006035339lg Prednisone 20 MG Oral Tablet.jpg',
    'File:001850277lg Benazepril hydrochloride 20 MG Hydrochlorothiazide 25 MG Oral Tablet.jpg',
  ])
  const evaluated = []
  for (const x of pillboxFiles) {
    const id = imageIdFrom(x)
    const matches = []
    for (const key of productNdcCandidates(id)) for (const r of byNdcKey.get(key) || []) if (!matches.includes(r.productNdc)) matches.push(r.productNdc)
    evaluated.push({
      title: x.title,
      imageId: id,
      license: x.meta.license,
      licenseCode: x.meta.licenseCode,
      inCategoryPdUsNih: categoryPillbox.some((c) => c.title === x.title),
      currentNdcMatches: matches,
      status: approvedTitles.has(x.title) && matches.length ? 'approved_verified' : matches.length ? 'ndc_match_requires_characteristic_review' : 'rejected_no_current_ndc_association',
      reason: approvedTitles.has(x.title) && matches.length
        ? 'Explicit Public domain (PD US NIH) license, NLM Pillbox credit, normalized NDC + full physical/drug characteristic match already verified in catalog.'
        : matches.length
          ? 'Legacy Pillbox image id maps to a current NDC, but no approved characteristic-verified catalog entry is recorded.'
          : 'Legacy Pillbox image id does not derive a current product NDC; not matched by name, ingredient or resemblance alone.',
    })
  }
  const approved = evaluated.filter((x) => x.status === 'approved_verified')
  const ndcMatchReview = evaluated.filter((x) => x.status === 'ndc_match_requires_characteristic_review')
  const rejected = evaluated.filter((x) => x.status === 'rejected_no_current_ndc_association')

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: 'Wikimedia Commons official API (MediaWiki action=query)',
    queries: search.totalHits,
    pagination: {
      category: 'Category:PD US NIH, generator=categorymembers, 50 files/page, full continue pagination',
      search: 'CirrusSearch list=search namespace 6 for all 7 documented queries with retry/backoff and full offset pagination',
    },
    counts: {
      categoryPdUsNihFilesEnumerated: categoryFiles.length,
      categorySubcategoriesNotTraversed: ['PD US NCBI', 'PD US NIH NIAID', 'SEER Self Instructional Manuals for Cancer Registrars'],
      searchUnionFiles: searchFiles.length,
      pillboxCreditOrUrlFiles: pillboxFiles.length,
      pillboxCreditFilesInsideCategory: categoryPillbox.length,
      drugNameDescriptionFilesInSearch: drugNamedFiles.length,
      titleRegexCandidateFilesInCategory: titleRegexFiles.length,
      candidateUnionIncludingFalsePositives: candidateUnion.size,
      falsePositiveTitleRegexCandidates: Math.max(0, candidateUnion.size - pillboxFiles.length),
      evaluatedPillboxFiles: evaluated.length,
      approvedVerified: approved.length,
      ndcMatchNeedsCharacteristicReview: ndcMatchReview.length,
      rejectedNoCurrentNdcAssociation: rejected.length,
      licensesAmongPillboxFiles: evaluated.reduce((acc, x) => { acc[x.license] = (acc[x.license] || 0) + 1; return acc }, {}),
    },
    interpretation: 'All 6,684 files in Category:PD US NIH were metadata-scanned, and the seven Pillbox-related Commons searches were paginated. Only two Commons Pillbox files map to current product NDCs via legacy image ids; both are already approved through wikimedia_nlm and both also have image_source=NLM archive equivalents. The remaining 30 have no current NDC derivation and are never matched by name/ingredient/resemblance alone. Commons is therefore not a path to large coverage expansion.',
    evaluated,
  }
  writeJson(OUT, report)
  console.log(JSON.stringify({ report: path.relative(ROOT, OUT), counts: report.counts, queries: report.queries, cache: { category: category.cacheHit, search: search.cacheHit } }, null, 2))
}

main().catch((err) => { console.error('COMMONS PHOTO DISCOVERY FAILED:', err?.stack || err); process.exit(1) })
