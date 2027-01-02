// DailyMed label-media audit (metadata-only; no photograph files stored).
// Enumerates all label-media references attached to the published dataset,
// classifies candidate pill photographs using SPL XML observationMedia text
// descriptions (not filenames alone), and records the licensing blocker:
// DailyMed/SPL media has no per-image provenance/author grant in the public API.
//
// Resumable/incremental: extracted non-image XML metadata is cached in
// data/pill-identifier/photo-dailymed-evidence.json keyed by SET ID.
//
// Usage: node scripts/pill/photos/audit-dailymed.mjs [--apply] [--limit=N]
//        [--concurrency=6] [--max-age-days=30] [--refresh-errors]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLParser } from 'fast-xml-parser'
import { decodeIndex } from '../../../lib/pill/codec.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const hasFlag = (n) => args.includes(n)
const argValue = (n, fallback = null) => { const h = args.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : fallback }
const APPLY = hasFlag('--apply')
const LIMIT = Number(argValue('--limit', '0')) || 0
const CONCURRENCY = Math.max(1, Math.min(8, Number(argValue('--concurrency', '6')) || 6))
const MAX_AGE_DAYS = Number(argValue('--max-age-days', '30'))
const REFRESH_ERRORS = hasFlag('--refresh-errors')
const EVIDENCE_FILE = path.resolve(ROOT, argValue('--evidence-file', 'data/pill-identifier/photo-dailymed-evidence.json'))
const REPORT_FILE = path.resolve(ROOT, argValue('--report-file', 'data/pill-identifier/photo-dailymed-audit.json'))
const DATASET_FILE = path.join(ROOT, 'public/pill-identifier/search-index.json')
const USER_AGENT = 'CopHub-Pill-Photo-DailyMed-Audit/1.0 (+https://beta.cophub.app)'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return fb } }
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v) + '\n') }
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])

const PILL_LIKE = /(tab|tablet|capsule|caplet|caps?\b|pill|softgel|gelcap|chewable|lozenge|gummy|oral|obverse|reverse)/i
const NON_PILL = /(package|label|box|bottle|carton|chem|fig(?:ure)?|logo|structure|uspi|display|blister|pouch|pack|banner|advert|promo|brochure|insert|leaflet|example|diagram|graph|chart|sticker|tray|case|kit|tube|jar|canister|sachet|packet|vial|syringe|ampule|dropper|dosing|device|inhaler|auto-injector|table of contents)/i

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', parseTagValue: false, trimValues: true, removeNSPrefix: true, ignoreDeclaration: true, ignorePiTags: true })

function extremeText(v) {
  if (v == null) return ''
  if (typeof v === 'string' || typeof v === 'number') return String(v).trim()
  if (Array.isArray(v)) return v.map(extremeText).filter(Boolean).join(' ')
  if (typeof v === 'object') return extremeText(v['#text'] ?? v['@_value'] ?? v['@_displayName'] ?? v['@_code'] ?? '')
  return ''
}

function parseMediaMetadata(xml) {
  const doc = parser.parse(xml)
  const root = doc?.document || {}
  const media = {}
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const v of node) walk(v); return }
    if (node.observationMedia) {
      for (const om of asArray(node.observationMedia)) {
        const description = extremeText(om?.text).replace(/\s+/g, ' ').trim().slice(0, 240)
        for (const val of asArray(om?.value)) {
          for (const ref of asArray(val?.reference)) {
            const name = typeof ref === 'object' ? String(ref['@_value'] || ref['#text'] || '').trim() : String(ref || '').trim()
            if (!name) continue
            if (!media[name]) media[name] = { descriptions: [], count: 0 }
            media[name].count++
            if (description && !media[name].descriptions.includes(description) && media[name].descriptions.length < 6) media[name].descriptions.push(description)
          }
        }
      }
    }
    for (const v of Object.values(node)) walk(v)
  }
  walk(root)
  return { media }
}

async function fetchXml(setId, attempts = 4) {
  const url = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${encodeURIComponent(setId)}.xml`
  let last = ''
  for (let a = 0; a < attempts; a++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 30000)
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (res.status === 404 || res.status === 410) return { notFound: true }
      if (res.status === 429) {
        const ra = Number(res.headers.get('retry-after') || '0')
        await sleep(Math.max(1000, Math.min(20000, ra * 1000 || 2000 * (a + 1))))
        last = 'http_429'; continue
      }
      if (!res.ok) { last = `http_${res.status}`; await sleep(500 * (a + 1)); continue }
      return { xml: await res.text() }
    } catch (err) { clearTimeout(timer); last = err?.message || 'network_error'; await sleep(600 * (a + 1)) }
  }
  return { error: last || 'fetch_failed' }
}

function classifyRef(name, descriptions = []) {
  const desc = descriptions.join(' | ')
  const text = `${desc} ${name}`.toLowerCase()
  if (descriptions.some((d) => /structure|chemical|molecular|formula/i.test(d)) || /structure|chemical|molecular/i.test(name)) return { category: 'chemical_structure', source: 'description_or_filename' }
  if (descriptions.some((d) => /carton|bottle|box|label|package|packaging|principal display|panel|blister|pouch|vial|ampul|syringe|container|outer|inner|insert|leaflet/i.test(d)) || NON_PILL.test(name)) return { category: 'package_label_or_container', source: descriptions.length ? 'description' : 'filename_fallback' }
  if (descriptions.some((d) => /logo|brand mark|promo|advert|banner|marketing/i.test(d)) || /logo|promo|advert|banner/i.test(name)) return { category: 'logo_or_promo', source: descriptions.length ? 'description' : 'filename_fallback' }
  if (descriptions.some((d) => /chart|graph|table|instruction|diagram|figure|illustration|patient|direction/i.test(d))) return { category: 'chart_or_instruction', source: 'description' }
  if (descriptions.some((d) => /\b(pill|tablet|capsule|caplet|softgel|gelcap|obverse|reverse|front|back|side\s*[12]|imprint)\b/i.test(d))) return { category: 'pill_photograph_candidate', source: 'description' }
  if (descriptions.length === 0 && PILL_LIKE.test(name) && !NON_PILL.test(name)) return { category: 'pill_photograph_candidate', source: 'filename_fallback' }
  return { category: 'unknown_requires_visual_review', source: descriptions.length ? 'description' : 'no_description_or_filename_match' }
}

async function main() {
  const dataset = decodeIndex(readJson(DATASET_FILE))
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const records = dataset.filter(searchable)
  const setRecords = new Map()
  let totalRefs = 0
  const uniqueRefs = new Set()
  const candidateSetIds = new Set()
  for (const r of records) {
    const sid = r.source?.dailyMedSetId || null
    for (const name of r.mediaRefs || []) {
      totalRefs++
      const key = `${sid}|${name}`
      uniqueRefs.add(key)
      if (sid && PILL_LIKE.test(name) && !NON_PILL.test(name)) candidateSetIds.add(sid)
      if (sid) {
        if (!setRecords.has(sid)) setRecords.set(sid, [])
        setRecords.get(sid).push({ record: r, name })
      }
    }
  }
  console.log(`DailyMed: records=${records.length} mediaRefs=${totalRefs} uniqueRefs=${uniqueRefs.size} uniqueSets=${setRecords.size} candidate filename sets=${candidateSetIds.size}`)

  const evidence = readJson(EVIDENCE_FILE, { schema: 1, sets: {} })
  if (!evidence.sets || typeof evidence.sets !== 'object') evidence.sets = {}
  const now = Date.now()
  const maxAgeMs = Number.isFinite(MAX_AGE_DAYS) && MAX_AGE_DAYS > 0 ? MAX_AGE_DAYS * 86400000 : 0
  const needsFetch = (e) => {
    if (!e) return true
    if (e.status === 'ok') return maxAgeMs > 0 && e.fetchedAt && (now - Date.parse(e.fetchedAt)) > maxAgeMs
    if (e.status === 'not_found' || e.status === 'invalid_xml') return false
    return REFRESH_ERRORS || !e.fetchedAt
  }
  const queue = [...candidateSetIds].filter((sid) => needsFetch(evidence.sets[sid]))
  const limited = LIMIT > 0 ? queue.slice(0, LIMIT) : queue
  console.log(`DailyMed XML evidence: cached ${Object.keys(evidence.sets).length}, to fetch ${limited.length}`)
  let idx = 0, done = 0
  const started = Date.now()
  const save = () => { evidence.generatedAt = new Date().toISOString(); evidence.setCount = Object.keys(evidence.sets).length; writeJson(EVIDENCE_FILE, evidence) }
  async function worker() {
    while (true) {
      const i = idx++
      if (i >= limited.length) return
      const sid = limited[i]
      const fetchedAt = new Date().toISOString()
      const result = await fetchXml(sid)
      if (result.xml) {
        try {
          const parsed = parseMediaMetadata(result.xml)
          evidence.sets[sid] = { status: 'ok', fetchedAt, media: parsed.media }
        } catch (err) {
          evidence.sets[sid] = { status: 'invalid_xml', fetchedAt, error: err?.message || 'parse_error' }
        }
      } else if (result.notFound) evidence.sets[sid] = { status: 'not_found', fetchedAt }
      else evidence.sets[sid] = { status: 'error', fetchedAt, error: result.error || 'fetch_failed' }
      done++
      if (done % 100 === 0) {
        save()
        console.log(`DailyMed progress ${done}/${limited.length} (${Math.round((Date.now() - started) / 1000)}s) sets=${Object.keys(evidence.sets).length}`)
      }
      await sleep(25)
    }
  }
  if (limited.length) { await Promise.all(Array.from({ length: Math.min(CONCURRENCY, limited.length) }, () => worker())); save() }

  const categoryCountsByRef = {}
  const categoryCountsByRecord = new Map()
  const sourceCounts = {}
  const recordCategories = new Map()
  const multiProductSets = new Map()
  for (const [sid, entries] of setRecords) {
    if (entries.length > 0) {
      const ndcs = new Set(entries.map((e) => e.record.productNdc))
      if (ndcs.size > 1) multiProductSets.set(sid, ndcs.size)
    }
  }
  for (const [sid, entries] of setRecords) {
    const cached = evidence.sets[sid]
    const mediaMap = cached?.status === 'ok' ? cached.media || {} : {}
    for (const { record, name } of entries) {
      const info = mediaMap[name]
      const cls = classifyRef(name, info?.descriptions || [])
      categoryCountsByRef[cls.category] = (categoryCountsByRef[cls.category] || 0) + 1
      sourceCounts[cls.source] = (sourceCounts[cls.source] || 0) + 1
      const key = `${record.productNdc}|${name}`
      if (!recordCategories.has(key)) recordCategories.set(key, { record, name, sid, category: cls.category, source: cls.source, descriptions: info?.descriptions || [] })
    }
  }
  for (const item of recordCategories.values()) {
    if (!categoryCountsByRecord.has(item.category)) categoryCountsByRecord.set(item.category, new Set())
    categoryCountsByRecord.get(item.category).add(item.record.productNdc)
  }
  const byCategory = Object.fromEntries([...categoryCountsByRecord.entries()].map(([k, set]) => [k, set.size]))
  const candidateRecords = categoryCountsByRecord.get('pill_photograph_candidate')?.size || 0
  const candidateRefs = categoryCountsByRef.pill_photograph_candidate || 0
  const unknownRecords = categoryCountsByRecord.get('unknown_requires_visual_review')?.size || 0
  const multiProductCandidateRecords = (() => {
    const s = new Set()
    for (const item of recordCategories.values()) {
      if (item.category === 'pill_photograph_candidate' && multiProductSets.has(item.sid)) s.add(item.record.productNdc)
    }
    return s.size
  })()
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: {
      dailyMedMediaApi: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}/media.json',
      splXmlApi: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml',
      splImageGuidelines: 'https://dailymed.nlm.nih.gov/dailymed/splimage-guidelines.cfm',
      historicalProgram: 'https://www.federalregister.gov/documents/2014/09/19/2014-22308/call-for-participation-for-computational-photography-project-for-pill-identification-c3pi',
      noticedLimitation: 'Full official TFDA/DailyMed XML is only fetched for candidate sets and cached as extracted non-image metadata. DailyMed media API/SPL XML expose no per-image author, NLM SPLIMAGE program flag, or reuse license.',
    },
    funnel: {
      searchableRecordsAudited: records.length,
      recordsWithLabelMediaMetadata: new Set([...setRecords.values()].flat().map((e) => e.record.productNdc)).size,
      totalMediaReferences: totalRefs,
      uniqueSetMediaReferences: uniqueRefs.size,
      uniqueDailyMedSetIds: setRecords.size,
      candidateFilenameSetIds: candidateSetIds.size,
      evidenceSetsCached: Object.keys(evidence.sets).length,
      evidenceSetsOk: Object.values(evidence.sets).filter((e) => e.status === 'ok').length,
      evidenceSetsNotFound: Object.values(evidence.sets).filter((e) => e.status === 'not_found').length,
      evidenceSetsError: Object.values(evidence.sets).filter((e) => e.status === 'error' || e.status === 'invalid_xml').length,
      categoryCountsByUniqueRecordRef: categoryCountsByRef,
      categoryCountsByUniqueRecord: byCategory,
      classificationEvidenceSourceCounts: sourceCounts,
      pillPhotographCandidateRefs: candidateRefs,
      pillPhotographCandidateRecords: candidateRecords,
      pillPhotographCandidateRecordsOnMultiProductLabels: multiProductCandidateRecords,
      unknownRequiresVisualReviewRecords: unknownRecords,
      approvedAssociations: 0,
      licensingBlockedRecords: candidateRecords,
      quarantineReason: 'dailymed_reuse_permission_and_per_image_provenance_unresolved',
    },
    licensing: {
      providerStatus: 'unresolved_permissions',
      approved: false,
      evidence: [
        'DailyMed media API returns only setid/name/mime_type/url/title/published_date; no author, agency-created flag or license.',
        'SPL XML observationMedia descriptions identify image subject but do not record federal employee vs labeler vs contractor authorship.',
        'Federal Register 2014-22308 confirms NLM produced >2,000 SPLIMAGE files made available via an NLM portal, but DailyMed does not flag which submitted images originated from that program.',
        'NLM Web Policies state government works are public domain but private contributed/licensed photographs require written permission beyond fair use.',
      ],
      requiredClarification: 'Written NLM/FDA confirmation or a manifest identifying NLM-created SPLIMAGE files plus external-display permission; draft request prepared and not sent.',
    },
    notes: [
      'No DailyMed image is approved or displayed until per-image provenance and reuse/embedding permission are documented.',
      'Classification uses SPL observationMedia descriptions where fetched and falls back to filename heuristics; unknown items are quarantined for manual visual review, never approved.',
      'Multi-strength/multi-product labels are flagged separately; a photograph on a multi-product label is never assumed to represent every strength automatically.',
      'No photograph files were downloaded or stored for this audit.',
    ],
  }
  console.log(JSON.stringify({ funnel: report.funnel, licensing: report.licensing.providerStatus }, null, 2))
  if (APPLY) writeJson(REPORT_FILE, report)
  else console.log('Dry run only (pass --apply to write report).')
}

main().catch((err) => { console.error('DAILYMED AUDIT FAILED:', err); process.exitCode = 1 })
