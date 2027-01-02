// Discover and verify repackaged/relabeled medication products whose DailyMed SPL
// document identifies a source product NDC (asEquivalentEntity/definingMaterialKind)
// that already has an approved, verified photograph in the CopHub catalog.
//
// The script is resumable and incremental: extracted non-image SPL relationship
// evidence is stored in data/pill-identifier/photo-repackaging-evidence.json,
// keyed by DailyMed SET ID. Re-runs fetch only missing/failed/expired sets.
//
// Usage:
//   node scripts/pill/photos/discover-repackaged.mjs [--apply] [--limit=N]
//        [--concurrency=6] [--max-age-days=30] [--refresh-errors]
//        [--evidence-file=path] [--report-file=path] [--associations-file=path]
//        [--cache-dir=tempdir]
//
// No photograph files are downloaded or stored by this script.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLParser } from 'fast-xml-parser'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  evaluatePhotoAssociation, productNdcCandidates, snapshotFromRecord,
  PHOTO_MATCH_METHOD, PHOTO_MATCH_VERSION,
} from '../../../lib/pill/photo-matching.mjs'
import { priorityBoostMap, prioritizeRecords } from '../../../lib/pill/photo-queue.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const hasFlag = (name) => args.includes(name)
const argValue = (name, fallback = null) => {
  const hit = args.find((a) => a.startsWith(`${name}=`))
  return hit ? hit.slice(name.length + 1) : fallback
}
const APPLY = hasFlag('--apply')
const LIMIT = Number(argValue('--limit', '0')) || 0
const CONCURRENCY = Math.max(1, Math.min(12, Number(argValue('--concurrency', '6')) || 6))
const MAX_AGE_DAYS = Number(argValue('--max-age-days', '30'))
const REFRESH_ERRORS = hasFlag('--refresh-errors')
const EVIDENCE_FILE = path.resolve(ROOT, argValue('--evidence-file', 'data/pill-identifier/photo-repackaging-evidence.json'))
const REPORT_FILE = path.resolve(ROOT, argValue('--report-file', 'data/pill-identifier/photo-repackaging-report.json'))
const ASSOCIATIONS_FILE = path.resolve(ROOT, argValue('--associations-file', 'data/pill-identifier/photo-repackaged-associations.json'))
const CACHE_DIR = argValue('--cache-dir', '')
const DATASET_FILE = path.join(ROOT, 'public/pill-identifier/search-index.json')
const CATALOG_FILE = path.join(ROOT, 'public/pill-identifier/photos/catalog.json')
const JOURNAL_FILE = path.join(ROOT, 'data/pill-identifier/photo-repackaging-evidence.jsonl')
const APP_UA = 'CopHub-Pill-Photo-Repackaging-Discovery/1.0 (+https://beta.cophub.app)'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (file, fallback = null) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}
const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value) + '\n')
}
const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v])
const normKey = (ndc) => {
  const candidates = productNdcCandidates(ndc)
  return candidates[0] || String(ndc ?? '').trim()
}
const ndcKeySet = (ndc) => new Set(productNdcCandidates(ndc))

function walk(node, cb) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { for (const v of node) walk(v, cb); return }
  cb(node)
  for (const v of Object.values(node)) walk(v, cb)
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
  removeNSPrefix: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
})

function parseSplRelationships(xml) {
  const doc = parser.parse(xml)
  const root = doc?.document || {}
  const setId = String(root.setId?.['@_root'] ?? root.setId?.['@_value'] ?? '').trim() || null
  const version = String(root.versionNumber?.['@_value'] ?? root.versionNumber ?? '').trim() || null
  const title = String(root.title?.['#text'] ?? root.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)
  const rawDate = String(root.effectiveTime?.['@_value'] ?? root.effectiveTime?.low?.['@_value'] ?? '').replace(/[^0-9]/g, '')
  const effectiveDate = rawDate.length >= 8 ? `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}` : null

  const productsByNdc = {}
  // Labeler/facility activity evidence (repack/relabel under 21 CFR 207.53).
  const activities = []
  walk(root, (node) => {
    if (!node.performance) return
    for (const perf of asArray(node.performance)) {
      const act = perf?.actDefinition
      const actCode = act?.code?.['@_code'] || null
      const actName = String(act?.code?.['@_displayName'] || '').trim() || null
      const ndc = String(act?.product?.manufacturedProduct?.manufacturedMaterialKind?.code?.['@_code'] || '').trim()
      if (actCode || actName) activities.push({ code: actCode, name: actName, ndc: ndc || null })
    }
  })

  // Product-level equivalence/source NDC relationships.
  walk(root, (node) => {
    if (!node.manufacturedProduct || !node.subjectOf) return
    for (const candidate of asArray(node.manufacturedProduct)) {
      if (!candidate || typeof candidate !== 'object' || (!candidate.code && !candidate.formCode)) continue
      const ndc = String(candidate.code?.['@_code'] || '').trim()
      if (!ndc) continue
      const key = ndc
      if (!productsByNdc[key]) productsByNdc[key] = { ndc, sourceNdcs: [], activities: [] }
      for (const eq of asArray(candidate.asEquivalentEntity)) {
        for (const code of asArray(eq?.definingMaterialKind?.code)) {
          const codeSystem = String(code?.['@_codeSystem'] || '')
          const src = String(code?.['@_code'] || '').trim()
          if (src && (codeSystem.endsWith('6.69') || /^\d{4,5}-\d{3,4}$/.test(src))) {
            if (!productsByNdc[key].sourceNdcs.includes(src)) productsByNdc[key].sourceNdcs.push(src)
          }
        }
      }
    }
  })
  for (const act of activities) {
    if (act.ndc && productsByNdc[act.ndc]) {
      const label = act.name || act.code
      if (label && !productsByNdc[act.ndc].activities.includes(label)) productsByNdc[act.ndc].activities.push(label)
    }
  }
  const products = Object.values(productsByNdc)
  return {
    setId,
    version,
    title,
    effectiveDate,
    products,
    allSourceNdcs: [...new Set(products.flatMap((p) => p.sourceNdcs))],
    activities: [...new Set(activities.map((a) => a.name || a.code).filter(Boolean))],
  }
}

async function fetchSplXml(setId, attempts = 4) {
  const url = `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${encodeURIComponent(setId)}.xml`
  let lastError = ''
  for (let attempt = 0; attempt < attempts; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 30000)
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': APP_UA, Accept: '*/*' },
        signal: ctrl.signal,
      })
      clearTimeout(timer)
      if (res.status === 404 || res.status === 410) return { notFound: true }
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after') || '0')
        await sleep(Math.max(1000, Math.min(20000, retryAfter * 1000 || 2000 * (attempt + 1))))
        lastError = 'http_429'
        continue
      }
      if (!res.ok) {
        lastError = `http_${res.status}`
        await sleep(500 * (attempt + 1))
        continue
      }
      const xml = await res.text()
      return { xml }
    } catch (err) {
      clearTimeout(timer)
      lastError = err?.message || 'network_error'
      await sleep(600 * (attempt + 1))
    }
  }
  return { error: lastError || 'fetch_failed' }
}

async function main() {
  const dataset = decodeIndex(readJson(DATASET_FILE))
  const catalog = readJson(CATALOG_FILE)
  if (!Array.isArray(dataset) || !Array.isArray(catalog?.photos)) throw new Error('Dataset or published catalog missing/malformed')
  const recordByNdc = new Map(dataset.map((r) => [r.productNdc, r]))
  const recordByNorm = new Map()
  for (const r of dataset) {
    for (const key of productNdcCandidates(r.productNdc)) if (!recordByNorm.has(key)) recordByNorm.set(key, r)
  }
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const covered = new Set(catalog.photos.map((p) => p.productNdc))
  const photoByNdc = new Map(catalog.photos.map((p) => [p.productNdc, p]))
  const photoByNorm = new Map()
  for (const p of catalog.photos) for (const key of productNdcCandidates(p.productNdc)) if (!photoByNorm.has(key)) photoByNorm.set(key, p)

  // Physical candidate index: exact compact imprint bucket, then strict matcher.
  const byImprint = new Map()
  for (const p of catalog.photos) {
    const k = String(p.expected?.imprint || p.expected?.imprintCompact || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!k) continue
    if (!byImprint.has(k)) byImprint.set(k, [])
    byImprint.get(k).push(p)
  }
  const candidates = []
  for (const record of dataset) {
    if (!searchable(record) || covered.has(record.productNdc)) continue
    const k = String(record.imprint || record.imprintCompact || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!k || !byImprint.has(k)) continue
    const matches = []
    for (const photo of byImprint.get(k)) {
      const ev = evaluatePhotoAssociation({ source: photo.expected, target: snapshotFromRecord(record), requireNdc: false })
      if (ev.ok) matches.push({ photoId: photo.id, sourceProductNdc: photo.productNdc, photo, ev })
    }
    if (!matches.length) continue
    candidates.push({ record, matchRecord: record, matches })
  }
  const queueFile = path.join(ROOT, 'public/pill-identifier/photos/missing-queue.json')
  const missingQueue = fs.existsSync(queueFile) ? readJson(queueFile) : null
  const reportPrioritiesFile = path.join(ROOT, 'data/pill-identifier/photo-missing-report-priorities.json')
  const reportPrioritiesRaw = fs.existsSync(reportPrioritiesFile) ? readJson(reportPrioritiesFile) : null
  const reportPriorities = new Map()
  if (reportPrioritiesRaw) {
    const arr = Array.isArray(reportPrioritiesRaw) ? reportPrioritiesRaw : Array.isArray(reportPrioritiesRaw.items) ? reportPrioritiesRaw.items : Object.entries(reportPrioritiesRaw).map(([ndc, count]) => ({ productNdc: ndc, count }))
    for (const e of arr) if (e && (e.productNdc || e.ndc)) reportPriorities.set(String(e.productNdc || e.ndc), Number(e.count || 1) || 1)
  }
  const boost = priorityBoostMap(missingQueue)
  const orderedRecords = prioritizeRecords(candidates.map((c) => c.record), missingQueue, reportPriorities)
  const orderIndex = new Map(orderedRecords.map((r, i) => [r.productNdc, i]))
  candidates.sort((a, b) => (orderIndex.get(a.record.productNdc) ?? 1e9) - (orderIndex.get(b.record.productNdc) ?? 1e9))
  console.log(`Priority ordering applied from missing queue: ${missingQueue?.entries?.length || 0} appearances; admin report priority NDCs: ${reportPriorities.size}; boost map: ${boost.size}`)
  const candidateSetIds = new Map()
  for (const c of candidates) {
    const setId = c.record.source?.dailyMedSetId
    if (setId) candidateSetIds.set(setId, (candidateSetIds.get(setId) || 0) + 1)
  }
  console.log(`Physical candidates: ${candidates.length}; unique candidate DailyMed SET IDs: ${candidateSetIds.size}`)

  // Load persisted extracted evidence cache (non-image metadata only).
  const evidence = readJson(EVIDENCE_FILE, { schema: 1, generatedAt: null, sets: {} })
  if (!evidence.sets || typeof evidence.sets !== 'object') evidence.sets = {}
  const now = Date.now()
  const maxAgeMs = Number.isFinite(MAX_AGE_DAYS) && MAX_AGE_DAYS > 0 ? MAX_AGE_DAYS * 86400000 : 0
  function needsFetch(entry) {
    if (!entry) return true
    if (entry.status === 'ok') return maxAgeMs > 0 && entry.fetchedAt && (now - Date.parse(entry.fetchedAt)) > maxAgeMs
    if (entry.status === 'not_found' || entry.status === 'invalid_xml') return false
    return REFRESH_ERRORS || !entry.fetchedAt
  }
  const queue = [...candidateSetIds.keys()].filter((sid) => needsFetch(evidence.sets[sid]))
  const limitedQueue = LIMIT > 0 ? queue.slice(0, LIMIT) : queue
  console.log(`Evidence cache: ${Object.keys(evidence.sets).length} sets; to fetch: ${limitedQueue.length} (limit ${LIMIT || 'none'}, concurrency ${CONCURRENCY})`)
  if (CACHE_DIR) fs.mkdirSync(CACHE_DIR, { recursive: true })

  let nextIndex = 0
  let completed = 0
  let saved = 0
  const startedAt = Date.now()
  const saveEvidence = () => {
    evidence.schema = 1
    evidence.source = 'DailyMed SPL XML API v2 (https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml)'
    evidence.generatedAt = new Date().toISOString()
    evidence.setCount = Object.keys(evidence.sets).length
    writeJson(EVIDENCE_FILE, evidence)
    saved++
  }
  async function worker() {
    while (true) {
      const idx = nextIndex++
      if (idx >= limitedQueue.length) return
      const setId = limitedQueue[idx]
      const fetchedAt = new Date().toISOString()
      const result = await fetchSplXml(setId)
      if (result.xml) {
        try {
          const parsed = parseSplRelationships(result.xml)
          evidence.sets[setId] = {
            status: 'ok', fetchedAt, setId: parsed.setId || setId,
            version: parsed.version, effectiveDate: parsed.effectiveDate,
            title: parsed.title, products: parsed.products,
            allSourceNdcs: parsed.allSourceNdcs, activities: parsed.activities,
          }
          if (CACHE_DIR) fs.writeFileSync(path.join(CACHE_DIR, `${setId}.xml`), result.xml)
        } catch (err) {
          evidence.sets[setId] = { status: 'invalid_xml', fetchedAt, error: err?.message || 'parse_error' }
        }
      } else if (result.notFound) {
        evidence.sets[setId] = { status: 'not_found', fetchedAt }
      } else {
        evidence.sets[setId] = { status: 'error', fetchedAt, error: result.error || 'fetch_failed' }
      }
      completed++
      if (completed % 100 === 0) {
        saveEvidence()
        const elapsed = Math.round((Date.now() - startedAt) / 1000)
        console.log(`progress ${completed}/${limitedQueue.length} (${elapsed}s) sets=${Object.keys(evidence.sets).length}`)
      }
      await sleep(25)
    }
  }
  if (limitedQueue.length) {
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, limitedQueue.length) }, () => worker()))
    saveEvidence()
  }
  console.log(`Fetch phase complete: ${completed} processed, sets in cache ${Object.keys(evidence.sets).length}`)

  // ---- Relationship graph evaluation ----
  // Map each product NDC to its SPL evidence record.
  function productEvidenceFor(setId, ndc) {
    const entry = evidence.sets[setId]
    if (!entry || entry.status !== 'ok') return { entry, product: null }
    const keys = ndcKeySet(ndc)
    const product = (entry.products || []).find((p) => {
      for (const k of ndcKeySet(p.ndc)) if (keys.has(k)) return true
      return false
    }) || null
    return { entry, product }
  }

  function edgeFor(record) {
    const setId = record?.source?.dailyMedSetId
    if (!setId) return { status: 'missing_spl_set_id' }
    const { entry, product } = productEvidenceFor(setId, record.productNdc)
    if (!entry || entry.status === 'not_found') return { status: 'spl_not_found', setId }
    if (entry.status === 'invalid_xml') return { status: 'spl_invalid_xml', setId }
    if (entry.status === 'error') return { status: 'spl_fetch_error', setId, error: entry.error }
    if (!product) return { status: 'spl_product_missing', setId }
    if (!product.sourceNdcs?.length) return { status: 'no_documented_source_ndc', setId }
    return {
      status: 'ok',
      setId,
      version: entry.version || null,
      effectiveDate: entry.effectiveDate || null,
      sourceNdcs: product.sourceNdcs,
      activities: product.activities || [],
      entryActivities: entry.activities || [],
      evidenceUrl: `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${setId}.xml`,
    }
  }

  const approvedAssociations = []
  const quarantined = []
  const rejections = []
  const funnel = {
    uncoveredSearchableRecords: dataset.filter((r) => searchable(r) && !covered.has(r.productNdc)).length,
    physicallyMatchingCandidateRecords: candidates.length,
    uniqueCandidateDailyMedSetIds: candidateSetIds.size,
    candidateSourcePhotographs: new Set(candidates.flatMap((c) => c.matches.map((m) => m.sourceProductNdc))).size,
    candidatesWithMultiplePhysicalPhotos: candidates.filter((c) => c.matches.length > 1).length,
    priorityOrderingApplied: true,
    priorityQueueAppearances: missingQueue?.entries?.length || 0,
    adminReportedPriorityNdcs: reportPriorities.size,
    evidenceSetsFetched: Object.values(evidence.sets).filter((e) => e.fetchedAt).length,
    evidenceSetsOk: Object.values(evidence.sets).filter((e) => e.status === 'ok').length,
    evidenceSetsNotFound: Object.values(evidence.sets).filter((e) => e.status === 'not_found').length,
    evidenceSetsError: Object.values(evidence.sets).filter((e) => e.status === 'error' || e.status === 'invalid_xml').length,
    candidatesWithDocumentedSourceNdc: 0,
    approvedDirectEquivalenceAssociations: 0,
    approvedMultiLevelEquivalenceAssociations: 0,
    rejected: 0,
    quarantined: 0,
  }
  const quarantineReasons = {}
  const rejectionReasons = {}
  const bump = (map, key) => { map[key] = (map[key] || 0) + 1 }

  for (const cand of candidates) {
    const record = cand.record
    const edge = edgeFor(record)
    if (edge.status !== 'ok') {
      const reason = edge.status
      if (['spl_fetch_error', 'spl_not_found', 'spl_invalid_xml', 'spl_product_missing'].includes(reason)) {
        bump(quarantineReasons, reason)
        quarantined.push({ productNdc: record.productNdc, labelerName: record.labelerName || '', reason, setId: edge.setId || record.source?.dailyMedSetId || null, physicalPhotoIds: cand.matches.map((m) => m.photoId) })
      } else {
        bump(rejectionReasons, reason)
        rejections.push({ productNdc: record.productNdc, labelerName: record.labelerName || '', reason, setId: edge.setId || record.source?.dailyMedSetId || null, physicalPhotoIds: cand.matches.map((m) => m.photoId) })
      }
      continue
    }
    funnel.candidatesWithDocumentedSourceNdc++
    const directSourceNdcs = edge.sourceNdcs
    const directSourceKeys = new Set(directSourceNdcs.flatMap((n) => productNdcCandidates(n)))
    const directMatches = cand.matches.filter((m) => {
      for (const k of productNdcCandidates(m.sourceProductNdc)) if (directSourceKeys.has(k)) return true
      return false
    })
    let chosen = null
    let chain = []
    let relationshipType = null
    if (directMatches.length === 1) {
      chosen = directMatches[0]
      relationshipType = 'spl_equivalent_source_ndc'
      chain = [{
        fromProductNdc: record.productNdc,
        toProductNdc: chosen.sourceProductNdc,
        relationshipField: 'manufacturedProduct/asEquivalentEntity/definingMaterialKind/code',
        splSetId: edge.setId,
        splVersion: edge.version,
        effectiveDate: edge.effectiveDate,
      }]
    } else if (directMatches.length > 1) {
      const uniquePhotoIds = new Set(directMatches.map((m) => m.photoId))
      if (uniquePhotoIds.size === 1) {
        chosen = directMatches[0]
        relationshipType = 'spl_equivalent_source_ndc'
        chain = [{ fromProductNdc: record.productNdc, toProductNdc: chosen.sourceProductNdc, relationshipField: 'manufacturedProduct/asEquivalentEntity/definingMaterialKind/code', splSetId: edge.setId, splVersion: edge.version, effectiveDate: edge.effectiveDate }]
      } else {
        bump(quarantineReasons, 'ambiguous_multiple_documented_source_photos')
        quarantined.push({ productNdc: record.productNdc, labelerName: record.labelerName || '', reason: 'ambiguous_multiple_documented_source_photos', setId: edge.setId, sourceNdcs: directSourceNdcs, physicalPhotoIds: directMatches.map((m) => m.photoId) })
        continue
      }
    } else {
      // Multi-level documented repackaging: BFS across source NDC relationships.
      // Only traverse records present in the dataset and with extracted SPL evidence.
      const queue = directSourceNdcs.map((n) => ({ ndc: n, path: [{ fromProductNdc: record.productNdc, toProductNdc: n, relationshipField: 'manufacturedProduct/asEquivalentEntity/definingMaterialKind/code', splSetId: edge.setId, splVersion: edge.version, effectiveDate: edge.effectiveDate }] }))
      const visited = new Set(directSourceNdcs.map(normKey))
      let found = null
      let steps = 0
      while (queue.length && steps < 50 && !found) {
        steps++
        const item = queue.shift()
        const match = cand.matches.find((m) => {
          for (const k of productNdcCandidates(m.sourceProductNdc)) if (ndcKeySet(item.ndc).has(k)) return true
          return false
        })
        if (match) { found = { match, path: item.path }; break }
        const srcRecord = recordByNorm.get(normKey(item.ndc))
        if (!srcRecord) continue
        const srcEdge = edgeFor(srcRecord)
        if (srcEdge.status !== 'ok') continue
        for (const nextNdc of srcEdge.sourceNdcs) {
          const nk = normKey(nextNdc)
          if (!nk || visited.has(nk)) continue
          visited.add(nk)
          queue.push({
            ndc: nextNdc,
            path: [...item.path, { fromProductNdc: srcRecord.productNdc, toProductNdc: nextNdc, relationshipField: 'manufacturedProduct/asEquivalentEntity/definingMaterialKind/code', splSetId: srcEdge.setId, splVersion: srcEdge.version, effectiveDate: srcEdge.effectiveDate }],
          })
        }
      }
      if (found) {
        chosen = found.match
        relationshipType = 'spl_multilevel_equivalent_source_ndc'
        chain = found.path
      }
    }

    if (!chosen) {
      // Physical match exists but no documented SPL equivalence to the photographed source.
      const sourcePhotoNdcs = new Set(cand.matches.map((m) => m.sourceProductNdc))
      const sourceRecords = [...sourcePhotoNdcs].map((n) => recordByNorm.get(normKey(n))).filter(Boolean)
      const sourceSameLabeler = sourceRecords.some((r) => (r.labelerName || '').trim().toLowerCase() === (record.labelerName || '').trim().toLowerCase())
      const reason = 'no_documented_equivalent_source_ndc_for_photographed_product'
      bump(rejectionReasons, reason)
      rejections.push({
        productNdc: record.productNdc,
        labelerName: record.labelerName || '',
        reason,
        setId: edge.setId,
        documentedSourceNdcs: directSourceNdcs,
        physicalPhotoSourceNdcs: [...sourcePhotoNdcs],
        physicalPhotoIds: cand.matches.map((m) => m.photoId),
        note: sourceSameLabeler ? 'Physical match shares labeler but SPL does not document equivalence to the photographed source NDC.' : 'SPL source NDCs do not include any photographed product NDC.',
      })
      continue
    }

    // Cross-check: evaluated strict physical association already passed above.
    // Verify the source photo reference is the expected canonical photograph.
    const sourcePhoto = chosen.photo
    if (!sourcePhoto || sourcePhoto.productNdc !== chosen.sourceProductNdc) {
      bump(quarantineReasons, 'source_photo_mismatch_internal')
      quarantined.push({ productNdc: record.productNdc, reason: 'source_photo_mismatch_internal', setId: edge.setId })
      continue
    }
    const expected = {
      imprint: record.imprint || record.imprintCompact || '',
      colors: Array.isArray(record.colors) ? record.colors : [],
      shapes: Array.isArray(record.shapes) ? record.shapes : [],
      sizeMm: record.sizeMm ?? null,
      scoreValue: record.scoreValue ?? null,
      strength: record.strength || '',
      dosageForm: record.dosageForm || '',
      activeIngredients: Array.isArray(record.activeIngredients) ? record.activeIngredients : [],
    }
    const association = {
      id: `repack_${record.productNdc.replace(/[^0-9A-Za-z]+/g, '_')}`,
      photoId: sourcePhoto.id,
      productNdc: record.productNdc,
      sourceProductNdc: chosen.sourceProductNdc,
      name: record.brandName || record.genericName || sourcePhoto.name || '',
      labelerName: record.labelerName || '',
      sourceLabelerName: photoByNdc.get(chosen.sourceProductNdc)?.labelerName || sourcePhoto.labelerName || '',
      matchMethod: 'repackaged_equivalent_v1',
      continuityStatus: record.historical === true ? 'verified_historical_product' : 'verified_current_product',
      expected,
      relationship: {
        type: relationshipType,
        sourceNdcs: directSourceNdcs,
        chain,
        repackagerActivities: edge.activities.length ? edge.activities : edge.entryActivities,
        labelerName: record.labelerName || '',
        splSetId: edge.setId,
        splVersion: edge.version,
        effectiveDate: edge.effectiveDate,
        evidenceUrl: edge.evidenceUrl,
        legalBasis: 'Target DailyMed SPL documents an equivalent source product NDC under 21 CFR 207.53 (asEquivalentEntity/definingMaterialKind/code); source product has separately approved photograph; strict physical/ingredient/dosage-form match verified.',
      },
      matchedFields: Object.entries(chosen.ev.fields || {}).filter(([k, v]) => k !== 'ndc' && v?.status === 'match').map(([k]) => k),
      fieldEvidence: chosen.ev.fields,
      matchVersion: PHOTO_MATCH_VERSION,
      matchMethodVersion: PHOTO_MATCH_METHOD,
    }
    approvedAssociations.push(association)
    if (relationshipType === 'spl_equivalent_source_ndc') funnel.approvedDirectEquivalenceAssociations++
    else funnel.approvedMultiLevelEquivalenceAssociations++
  }

  funnel.rejected = rejections.length
  funnel.quarantined = quarantined.length
  funnel.approvedAssociations = approvedAssociations.length
  const targetNdcs = new Set(approvedAssociations.map((a) => a.productNdc))
  const sourcePhotoIds = new Set(approvedAssociations.map((a) => a.photoId))
  funnel.uniqueApprovedTargetRecords = targetNdcs.size
  funnel.sourcePhotographsReused = sourcePhotoIds.size
  funnel.totalCoveredAfterRepackaging = new Set([...covered, ...targetNdcs]).size
  const searchableCount = Number(readJson(path.join(ROOT, 'public/pill-identifier/manifest.json'))?.counts?.searchablePillRecords ?? dataset.filter(searchable).length)
  funnel.searchableDenominator = searchableCount
  funnel.coveragePctAfterRepackaging = searchableCount ? Math.round((funnel.totalCoveredAfterRepackaging / searchableCount) * 1000000) / 10000 : 0
  funnel.photoFilesStored = 0
  funnel.addedRecurringCostUsd = 0

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    matchVersion: PHOTO_MATCH_VERSION,
    matchMethod: PHOTO_MATCH_METHOD,
    source: {
      splXmlApi: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}.xml',
      splMediaApi: 'https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/{SETID}/media.json',
      regulation: 'https://www.ecfr.gov/current/title-21/chapter-I/subchapter-C/part-207/subpart-D/section-207.53',
      sourceField: 'manufacturedProduct/asEquivalentEntity/definingMaterialKind/code (NDC codeSystem 2.16.840.1.113883.6.69)',
      evidenceCache: path.relative(ROOT, EVIDENCE_FILE).replace(/\\/g, '/'),
    },
    funnel,
    quarantineReasons,
    rejectionReasons,
    quarantined: quarantined.slice(0, 5000),
    rejections: rejections.slice(0, 5000),
    sourcePhotographReuseTop: [...approvedAssociations.reduce((m, a) => {
      const k = `${a.sourceProductNdc}|${a.sourceProductNdc === a.productNdc ? '' : a.photoId}`
      if (!m.has(k)) m.set(k, { sourceProductNdc: a.sourceProductNdc, photoId: a.photoId, associations: 0 })
      m.get(k).associations++
      return m
    }, new Map()).values()].sort((a, b) => b.associations - a.associations).slice(0, 30),
  }
  console.log(JSON.stringify({ funnel, quarantineReasons, rejectionReasons }, null, 2))
  if (APPLY) {
    writeJson(REPORT_FILE, report)
    writeJson(ASSOCIATIONS_FILE, {
      schema: 1,
      generatedAt: report.generatedAt,
      generatedFromCatalogSha256: undefined,
      note: 'Only associations with documented DailyMed SPL source NDC equivalence and strict physical/ingredient/dosage-form agreement are included. Photograph files are not stored; associations reference canonical photographs in catalog.json.',
      associations: approvedAssociations,
    })
    console.log(`Applied: ${approvedAssociations.length} verified repackaged associations written to ${path.relative(ROOT, ASSOCIATIONS_FILE)}`)
  } else {
    console.log('Dry run only (pass --apply to write associations and report files).')
  }
}

main().catch((err) => { console.error('REPACKAGING DISCOVERY FAILED:', err); process.exitCode = 1 })
