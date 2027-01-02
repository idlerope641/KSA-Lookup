// Investigate the previously unmatched NLM Pillbox archive rows (no direct
// current-NDC join) using documented DailyMed SPL source-NDC relationships.
// Only rows whose archived product NDC is explicitly listed as a source NDC
// (asEquivalentEntity/definingMaterialKind/code) for a current record that
// matches the archived image strictly are emitted as source-only direct photo
// entries. No photograph files are downloaded or stored.
//
// Usage: node scripts/pill/photos/discover-archive-source.mjs [--apply]
//        [--pillbox-file=path] [--evidence-file=path] [--cache-dir=path]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  evaluatePhotoAssociation, productNdcCandidates, snapshotFromPillboxRow, snapshotFromRecord,
} from '../../../lib/pill/photo-matching.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const argValue = (n, fb = null) => { const h = args.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : fb }
const PILLBOX_FILE = argValue('--pillbox-file')
const EVIDENCE_FILE = path.resolve(ROOT, argValue('--evidence-file', 'data/pill-identifier/photo-repackaging-evidence.json'))
const CACHE_DIR = argValue('--cache-dir', path.join(path.dirname(EVIDENCE_FILE), '.archive-source-cache'))
const OUT_SOURCE = path.resolve(ROOT, argValue('--source-file', 'data/pill-identifier/photo-archive-source.json'))
const OUT_REPORT = path.resolve(ROOT, argValue('--report-file', 'data/pill-identifier/photo-archive-gap-report.json'))
const DATASET_FILE = path.join(ROOT, 'public/pill-identifier/search-index.json')
const CATALOG_FILE = path.join(ROOT, 'public/pill-identifier/photos/catalog.json')
const HASH_MANIFEST = path.join(ROOT, 'data/pill-identifier/pillbox-archive-hashes.json')
const SOCRATA_URL = 'https://datadiscovery.nlm.nih.gov/resource/crzr-uvwg.json'
const GITHUB_RAW_PREFIX = 'https://raw.githubusercontent.com/usarid/nlm-pillbox-images/e7e723f541bb967a85e056237907ca68151d5269/images/'
const GITHUB_PAGE_PREFIX = 'https://github.com/usarid/nlm-pillbox-images/blob/e7e723f541bb967a85e056237907ca68151d5269/images/'
const UA = 'CopHub-Pill-Photo-Archive-Source/1.0 (+https://beta.cophub.app)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v) + '\n') }
const normalizedLabeler = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC)\b/g, ' ').replace(/\s+/g, ' ').trim()

async function fetchSocrataRows() {
  const cacheFile = path.join(CACHE_DIR, 'pillbox-has-image.json')
  if (fs.existsSync(cacheFile)) return readJson(cacheFile)
  const rows = []
  for (let offset = 0; ; offset += 5000) {
    const params = new URLSearchParams({ '$where': "has_image='True'", '$limit': '5000', '$offset': String(offset) })
    let ok = false, last = ''
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 60000)
        const r = await fetch(`${SOCRATA_URL}?${params}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal })
        clearTimeout(timer)
        if (!r.ok) { last = `http_${r.status}`; await sleep(1000 * (attempt + 1)); continue }
        const page = await r.json()
        if (!Array.isArray(page)) throw new Error('unexpected_socrata_response')
        rows.push(...page)
        ok = true
        if (page.length < 5000) { fs.mkdirSync(CACHE_DIR, { recursive: true }); writeJson(cacheFile, rows); return rows }
        break
      } catch (err) { last = err?.message || 'network_error'; await sleep(1000 * (attempt + 1)) }
    }
    if (!ok) throw new Error(`Socrata fetch failed: ${last}`)
  }
}

async function main() {
  const rows = PILLBOX_FILE ? readJson(PILLBOX_FILE) : await fetchSocrataRows()
  const evidence = readJson(EVIDENCE_FILE).sets || {}
  const dataset = decodeIndex(readJson(DATASET_FILE))
  const catalog = readJson(CATALOG_FILE)
  const hashes = readJson(HASH_MANIFEST)
  if (!hashes?.files) throw new Error('Archive hash manifest missing')
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const recordByNdc = new Map(dataset.map((r) => [r.productNdc, r]))
  const recordByNorm = new Map()
  for (const r of dataset) for (const k of productNdcCandidates(r.productNdc)) if (!recordByNorm.has(k)) recordByNorm.set(k, r)
  const covered = new Set([
    ...catalog.photos.map((p) => p.productNdc),
    ...(catalog.associations || []).map((a) => a.productNdc),
  ])
  const nlm = rows.filter((r) => r.image_source === 'NLM' && String(r.has_image).toLowerCase() === 'true' && r.splimage)
  const unmatchedByNdc = new Map()
  let unmatchedRows = 0
  for (const row of nlm) {
    const keys = productNdcCandidates(row.product_code || '')
    if (keys.some((k) => recordByNorm.has(k))) continue
    unmatchedRows++
    if (!unmatchedByNdc.has(row.product_code)) unmatchedByNdc.set(row.product_code, [])
    unmatchedByNdc.get(row.product_code).push(row)
  }
  const byImprint = new Map()
  for (const r of dataset) {
    if (!searchable(r)) continue
    const k = String(r.imprint || r.imprintCompact || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!k) continue
    if (!byImprint.has(k)) byImprint.set(k, [])
    byImprint.get(k).push(r)
  }
  const physicalRows = new Map()
  for (const [oldNdc, oldRows] of unmatchedByNdc) {
    for (const row of oldRows) {
      const snap = snapshotFromPillboxRow(row)
      const k = String(snap.imprint || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (!k || !byImprint.has(k)) continue
      for (const target of byImprint.get(k)) {
        const ev = evaluatePhotoAssociation({ source: snap, target: snapshotFromRecord(target), requireNdc: false })
        if (ev.ok) {
          const key = `${oldNdc}|${target.productNdc}`
          if (!physicalRows.has(key)) physicalRows.set(key, { oldNdc, target, row, ev })
        }
      }
    }
  }
  // Documented SPL source-NDC relationships from the cached DailyMed evidence.
  const productEvidenceByNorm = new Map()
  for (const [sid, entry] of Object.entries(evidence)) {
    if (entry.status !== 'ok') continue
    for (const p of entry.products || []) {
      for (const key of productNdcCandidates(p.ndc)) {
        if (!productEvidenceByNorm.has(key)) productEvidenceByNorm.set(key, [])
        productEvidenceByNorm.get(key).push({ sid, entry, product: p })
      }
    }
  }
  const documented = []
  for (const item of physicalRows.values()) {
    const keys = productNdcCandidates(item.target.productNdc)
    const hits = []
    for (const key of keys) {
      for (const ev of productEvidenceByNorm.get(key) || []) {
        if ((ev.product.sourceNdcs || []).some((s) => productNdcCandidates(s).some((k) => productNdcCandidates(item.oldNdc).includes(k)))) hits.push(ev)
      }
    }
    if (!hits.length) continue
    documented.push({ ...item, evidence: hits[0] })
  }
  const usedTargets = new Set()
  const photos = []
  const approvedRecords = []
  for (const item of documented) {
    const target = item.target
    if (covered.has(target.productNdc) || usedTargets.has(target.productNdc)) continue
    const oldRows = (unmatchedByNdc.get(item.oldNdc) || []).filter((r) => r.splimage)
    const images = [...new Set(oldRows.map((r) => r.splimage).filter(Boolean))].sort()
    const views = []
    for (let i = 0; i < images.length; i++) {
      const file = `${images[i]}.jpg`
      const h = hashes.files[file]
      if (!h) continue
      views.push({
        id: images.length > 1 ? `view-${i + 1}` : 'archived-photograph',
        label: images.length > 1 ? `Archived photograph ${i + 1}` : 'Archived photograph',
        url: `${GITHUB_RAW_PREFIX}${encodeURIComponent(file)}`,
        pageUrl: `${GITHUB_PAGE_PREFIX}${encodeURIComponent(file)}`,
        bytes: h.size,
      })
    }
    if (!views.length) continue
    const firstRow = oldRows[0]
    const rel = item.evidence
    const expected = {
      imprint: target.imprint ?? null,
      imprintCompact: target.imprintCompact || undefined,
      colors: target.colors || [],
      shapes: target.shapes || [],
      sizeMm: target.sizeMm ?? null,
      scoreValue: target.scoreValue ?? null,
      strength: target.strength || '',
      dosageForm: target.dosageForm || '',
      activeIngredients: Array.isArray(target.activeIngredients) ? target.activeIngredients : [],
    }
    const safe = target.productNdc.replace(/[^0-9A-Za-z]+/g, '_')
    const entry = {
      id: `pillbox_nlm_src_${safe}`,
      provider: 'github_nlm_pillbox',
      productNdc: target.productNdc,
      sourceProductNdc: item.oldNdc,
      name: target.brandName || target.genericName || '',
      archivedLabeler: firstRow.author || '',
      archivedNdc: item.oldNdc,
      sourceDate: '2020-08 (NLM Pillbox final archive)',
      archiveDate: '2020-08',
      continuityStatus: target.historical === true ? 'verified_historical_product' : 'verified_current_product',
      labelerChanged: !!firstRow.author && normalizedLabeler(firstRow.author) !== normalizedLabeler(target.labelerName),
      associationConfidence: target.historical === true ? 'verified_historical_product_association' : 'verified_product_association',
      matchFields: Object.entries(item.ev.fields || {}).filter(([k, v]) => k !== 'ndc' && v?.status === 'match').map(([k]) => k),
      relationship: {
        type: 'archived_nlm_source_ndc',
        sourceNdcs: [item.oldNdc],
        splSetId: rel.sid,
        splVersion: rel.entry.version || null,
        effectiveDate: rel.entry.effectiveDate || null,
      },
      expected,
      views,
    }
    photos.push(entry)
    usedTargets.add(target.productNdc)
    approvedRecords.push({ productNdc: target.productNdc, sourceProductNdc: item.oldNdc, splSetId: rel.sid, matchedFields: entry.matchFields })
  }
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: {
      pillboxSocrata: 'https://datadiscovery.nlm.nih.gov/resource/crzr-uvwg.json?$where=has_image=\'True\'',
      dailyMedEvidence: path.relative(ROOT, EVIDENCE_FILE).replace(/\\/g, '/'),
    },
    funnel: {
      nlmRowsWithImage: nlm.length,
      unmatchedNlmRowsWithoutCurrentNdc: unmatchedRows,
      unmatchedUniqueArchivedProductNdcs: unmatchedByNdc.size,
      unmatchedRowsWithStrictPhysicalCurrentCandidate: new Set([...physicalRows.values()].map((x) => x.oldNdc)).size,
      physicalOldNdcToCurrentTargetPairs: physicalRows.size,
      physicalCandidateCurrentRecords: new Set([...physicalRows.values()].map((x) => x.target.productNdc)).size,
      documentedSplSourceNdcRelationshipsFound: documented.length,
      approvedArchiveSourceRecords: photos.length,
      approvedArchiveSourceRecordsUncovered: approvedRecords.filter((x) => !covered.has(x.productNdc)).length,
      approvedPhotos: photos,
      approvedRecords,
      blockers: [
        'Most unmatched archived product NDCs are not documented source NDCs in current DailyMed SPL labels; source NDC direction often points from current original manufacturer labels to historical repackager NDCs or lacks an SPL equivalent relationship.',
        'Archived DailyMed SPL labels for historical NDCs are not exposed by the current DailyMed SPL API for all old SET IDs; no unverified association was approved.',
      ],
      photoFilesStored: 0,
      addedRecurringCostUsd: 0,
    },
  }
  console.log(JSON.stringify(report.funnel, null, 2))
  if (APPLY) {
    writeJson(OUT_SOURCE, { schema: 1, generatedAt: report.generatedAt, photos })
    writeJson(OUT_REPORT, report)
    console.log(`Wrote ${photos.length} archive source photo entries to ${path.relative(ROOT, OUT_SOURCE)}`)
  } else console.log('Dry run only (pass --apply to write source and report).')
}
main().catch((err) => { console.error('ARCHIVE SOURCE DISCOVERY FAILED:', err); process.exitCode = 1 })
