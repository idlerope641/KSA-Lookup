// Discover labeler SPL-submitted Pillbox archive images that are byte-for-byte
// identical (SHA-256 + byte size verified against the official archive manifest)
// to NLM-created Pillbox archive photographs (image_source=NLM).
//
// Only exact archive-hash duplicates are eligible; perceptual similarity is
// never used for approval. Each new direct photograph is anchored to the
// canonical NLM-created archive file and each additional current record is
// added as an exact-duplicate SPL association only after strict NDC and
// physical/ingredient/dosage-form verification.
//
// Usage:
//   node scripts/pill/photos/discover-pillbox-spl-duplicates.mjs [--apply]
//        [--cache-dir=PATH] [--refresh] [--verify-dailymed]
// Research archives are cached outside the repository; no image files are stored.

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  evaluatePhotoAssociation, productNdcCandidates, snapshotFromPillboxRow, snapshotFromRecord,
} from '../../../lib/pill/photo-matching.mjs'
import { GITHUB_NLM_MIRROR_REF } from '../../../lib/pill/photos-registry.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const REFRESH = args.includes('--refresh')
const VERIFY_DAILYMED = args.includes('--verify-dailymed')
const argValue = (n, fb = null) => { const h = args.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : fb }
const CACHE_DIR = argValue('--cache-dir') ? path.resolve(argValue('--cache-dir')) : path.join(os.tmpdir(), 'cophub-pill-box-spl-cache')
const SOURCE_INDEX = path.join(ROOT, 'public/pill-identifier/search-index.json')
const CATALOG = path.join(ROOT, 'public/pill-identifier/photos/catalog.json')
const SOURCE_PHOTOS = path.join(ROOT, 'data/pill-identifier/photo-catalog-source.json')
const HASH_MANIFEST = path.join(ROOT, 'data/pill-identifier/pillbox-archive-hashes.json')
const ASSOC_OUT = path.join(ROOT, 'data/pill-identifier/photo-spl-duplicate-associations.json')
const REPORT_OUT = path.join(ROOT, 'data/pill-identifier/photo-pillbox-spl-duplicates-report.json')
const SOCRATA_URL = 'https://datadiscovery.nlm.nih.gov/resource/crzr-uvwg.json'
const RAW_PREFIX = `https://raw.githubusercontent.com/usarid/nlm-pillbox-images/${GITHUB_NLM_MIRROR_REF}/images/`
const PAGE_PREFIX = `https://github.com/usarid/nlm-pillbox-images/blob/${GITHUB_NLM_MIRROR_REF}/images/`
const ARCHIVE_ZIP = 'https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip'
const ARCHIVE_ZIP_NAME = 'pillbox_production_images_full_202008.zip'
const USER_AGENT = 'CopHub-Pill-Photo-Provenance/1.0 (https://beta.cophub.app; support@cophub.app)'
const GENERATED_PREFIX = 'pillbox_exact_spl_'
const DUP_TYPE = 'pillbox_exact_sha256_identical_spl_submission'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const sha256hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const safeId = (v) => String(v).replace(/[^0-9A-Za-z]+/g, '_').replace(/^_+|_+$/g, '')
function normLabeler(v) { return String(v ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC|DBA)\b/g, ' ').replace(/\s+/g, ' ').trim() }

async function fetchJson(url, attempts = 4) {
  let last = ''
  for (let i = 0; i < attempts; i++) {
    try {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 30000)
      const r = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (r.status === 429 || r.status >= 500) { last = `HTTP ${r.status}`; await sleep(1000 * (i + 1)); continue }
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return await r.json()
    } catch (e) { last = e?.message || 'network_error'; if (i + 1 < attempts) await sleep(800 * (i + 1)) }
  }
  throw new Error(`fetch failed ${url}: ${last}`)
}

async function getPillboxRows() {
  fs.mkdirSync(CACHE_DIR, { recursive: true })
  const file = path.join(CACHE_DIR, 'pillbox-has-image.json')
  if (!REFRESH && fs.existsSync(file)) {
    const cached = readJson(file)
    if (Array.isArray(cached) && cached.length) return { rows: cached, cacheHit: true }
  }
  const rows = []
  for (let offset = 0; ; offset += 5000) {
    const params = new URLSearchParams({ '$where': "has_image='True'", '$limit': '5000', '$offset': String(offset), '$order': 'id' })
    const page = await fetchJson(`${SOCRATA_URL}?${params.toString()}`)
    if (!Array.isArray(page)) throw new Error('Pillbox Socrata API returned non-array')
    rows.push(...page)
    if (page.length < 5000) break
    await sleep(250)
  }
  fs.writeFileSync(file, JSON.stringify(rows), 'utf8')
  return { rows, cacheHit: false }
}

function compactExpected(snapshot) {
  const out = {}
  for (const key of ['imprint', 'imprintCompact', 'colors', 'shapes', 'sizeMm', 'scoreValue', 'strength', 'dosageForm', 'activeIngredients']) {
    const v = snapshot?.[key]
    if (v == null) continue
    if (Array.isArray(v) && !v.length) continue
    if (typeof v === 'string' && !v) continue
    out[key] = v
  }
  return out
}

function mirrorView(file, bytes) {
  return {
    id: 'archived-photograph',
    label: 'Archived photograph',
    url: `${RAW_PREFIX}${encodeURIComponent(file)}`,
    pageUrl: `${PAGE_PREFIX}${encodeURIComponent(file)}`,
    bytes,
  }
}

async function verifyRawMirrorFile(file, expected) {
  const url = `${RAW_PREFIX}${encodeURIComponent(file)}`
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 30000)
  let res
  try { res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg' }, signal: ctrl.signal }) } finally { clearTimeout(timer) }
  if (!res.ok) return { file, ok: false, status: res.status, error: `HTTP ${res.status}` }
  const buf = Buffer.from(await res.arrayBuffer())
  const sha = sha256hex(buf)
  return { file, status: res.status, bytes: buf.length, sha256: sha, ok: sha === expected.sha256 && buf.length === expected.size }
}

async function dailyMedAudit(targets) {
  const recByNdc = new Map(targets.map((t) => [t.recordNdc, t]))
  const cache = new Map()
  const sets = new Set()
  for (const t of targets) if (t.dailyMedSetId) sets.add(t.dailyMedSetId)
  const results = []
  for (const setId of sets) {
    let media = []
    try {
      const j = await fetchJson(`https://dailymed.nlm.nih.gov/dailymed/services/v2/spls/${setId}/media.json`)
      media = Array.isArray(j?.data?.media) ? j.data.media : []
    } catch { media = [] }
    cache.set(setId, media)
  }
  for (const t of targets) {
    const media = cache.get(t.dailyMedSetId) || []
    const rec = recByNdc.get(t.recordNdc)
    const entry = { recordNdc: t.recordNdc, brand: t.brand, setId: t.dailyMedSetId || null, mediaNames: media.map((m) => m.name), exactArchiveMedia: [] }
    for (const m of media) {
      await sleep(40)
      let r
      try { r = await fetch(m.url, { headers: { 'User-Agent': USER_AGENT, Referer: 'https://dailymed.nlm.nih.gov/' } }) } catch { continue }
      if (!r.ok) continue
      const buf = Buffer.from(await r.arrayBuffer())
      const sha = sha256hex(buf)
      if (sha === t.sha256) entry.exactArchiveMedia.push({ name: m.name, url: m.url, bytes: buf.length, sha256: sha })
    }
    results.push(entry)
  }
  return {
    setsChecked: cache.size,
    mediaRefsListed: [...cache.values()].reduce((a, m) => a + m.length, 0),
    mediaFilesDownloadedForHashCheck: results.reduce((a, r) => a + r.mediaNames.length, 0),
    recordsChecked: targets.length,
    recordsWithExactCurrentArchiveMedia: results.filter((r) => r.exactArchiveMedia.length > 0).length,
    exactMediaMatches: results.reduce((a, r) => a + r.exactArchiveMedia.length, 0),
    results,
    note: 'Current DailyMed media files were fetched transiently for SHA-256 verification only; no DailyMed image files are stored, cached or redistributed. Matching files confirm current official-host copies of the same NLM archive image; DailyMed embedding permission remains governed by the separate locked DailyMed provider policy.',
  }
}

async function main() {
  const manifest = readJson(path.join(ROOT, 'public/pill-identifier/manifest.json'))
  const records = decodeIndex(readJson(SOURCE_INDEX))
  const catalog = readJson(CATALOG)
  const source = readJson(SOURCE_PHOTOS)
  const hashManifest = readJson(HASH_MANIFEST)
  const rowsResult = await getPillboxRows()
  const rows = rowsResult.rows
  const recByNdc = new Map(records.map((r) => [r.productNdc, r]))
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const recIndex = new Map()
  for (const r of records) for (const k of productNdcCandidates(r.productNdc)) {
    if (!recIndex.has(k)) recIndex.set(k, [])
    if (!recIndex.get(k).some((x) => x.productNdc === r.productNdc)) recIndex.get(k).push(r)
  }
  const recordsForRow = (row) => {
    const out = []
    for (const k of productNdcCandidates(row.product_code)) for (const r of recIndex.get(k) || []) if (!out.some((x) => x.productNdc === r.productNdc)) out.push(r)
    return out
  }
  const rowsByFile = new Map()
  for (const r of rows) {
    const f = `${r.splimage}.jpg`
    if (!rowsByFile.has(f)) rowsByFile.set(f, [])
    rowsByFile.get(f).push(r)
  }
  const filesBySha = new Map()
  for (const [n, m] of Object.entries(hashManifest.files)) {
    if (!filesBySha.has(m.sha256)) filesBySha.set(m.sha256, [])
    filesBySha.get(m.sha256).push(n)
  }
  // Baseline coverage excludes entries generated by this pipeline, so re-runs are idempotent.
  const generatedPhotoIds = new Set((source.photos || []).filter((p) => String(p.id).startsWith(GENERATED_PREFIX)).map((p) => p.id))
  const baselinePhotoBySha = new Map()
  for (const p of catalog.photos || []) {
    if (generatedPhotoIds.has(p.id)) continue
    for (const v of p.views || []) {
      const file = decodeURIComponent((v.url || '').split('/').pop() || '')
      const sha = hashManifest.files[file]?.sha256
      if (sha && !baselinePhotoBySha.has(sha)) baselinePhotoBySha.set(sha, { id: p.id, productNdc: p.productNdc, viewFile: file, labelerName: p.labelerName || p.archivedLabeler || '', expected: p.expected || null })
    }
  }
  const baselineCovered = new Set()
  for (const p of catalog.photos || []) if (!generatedPhotoIds.has(p.id)) baselineCovered.add(p.productNdc)
  for (const a of catalog.associations || []) {
    if (!String(a.id || '').startsWith(GENERATED_PREFIX)) baselineCovered.add(a.productNdc)
  }

  const sourceCounts = { NLM: 0, SPL: 0, PKG: 0, other: 0 }
  for (const r of rows) sourceCounts[['NLM', 'SPL', 'PKG'].includes(r.image_source) ? r.image_source : 'other']++

  const groups = []
  const failures = []
  let crossGroups = 0, nlmOnlyDupGroups = 0, splOnlyDupGroups = 0, crossSplRows = 0
  for (const [sha, files] of filesBySha) {
    if (files.length < 2) continue
    const allRows = files.flatMap((f) => rowsByFile.get(f) || [])
    const nlmRows = allRows.filter((r) => r.image_source === 'NLM')
    const splRows = allRows.filter((r) => r.image_source === 'SPL')
    if (!nlmRows.length) { if (splRows.length) splOnlyDupGroups++; continue }
    if (!splRows.length) { nlmOnlyDupGroups++; continue }
    crossGroups++; crossSplRows += splRows.length
    const targets = []
    for (const row of splRows) {
      for (const rec of recordsForRow(row)) {
        if (!searchable(rec) || baselineCovered.has(rec.productNdc)) continue
        const ev = evaluatePhotoAssociation({ source: snapshotFromPillboxRow(row), target: snapshotFromRecord(rec) })
        if (!ev.ok) { failures.push({ sha256: sha, productNdc: rec.productNdc, archivedNdc: row.product_code, image: row.splimage, reason: 'characteristic_mismatch', evidence: ev.reasons }); continue }
        if (!row.setid || !/^[0-9a-f-]{8,64}$/i.test(String(row.setid))) { failures.push({ sha256: sha, productNdc: rec.productNdc, archivedNdc: row.product_code, image: row.splimage, reason: 'missing_spl_setid' }); continue }
        targets.push({
          recordNdc: rec.productNdc, brand: rec.brandName, generic: rec.genericName, labeler: rec.labelerName,
          strength: rec.strength, dosageForm: rec.dosageForm, historical: rec.historical === true,
          dailyMedSetId: rec.source?.dailyMedSetId || null,
          splRow: { product_code: row.product_code, author: row.author || '', setid: row.setid, version_number: row.version_number || '', effective_time: row.effective_time || '', splimage: row.splimage },
          matchedFields: ['ndc', ...Object.entries(ev.fields || {}).filter(([k, v]) => k !== 'ndc' && v?.status === 'match').map(([k]) => k)],
          expected: compactExpected(snapshotFromRecord(rec)),
        })
      }
    }
    if (!targets.length) continue
    // Preserve deterministic unique targets per NDC.
    const uniqueTargets = [...new Map(targets.map((t) => [t.recordNdc, t])).values()].sort((a, b) => a.recordNdc.localeCompare(b.recordNdc))
    const nlmFileCandidates = [...new Set(nlmRows.map((r) => `${r.splimage}.jpg`))].sort()
    const existing = baselinePhotoBySha.get(sha) || null
    const nlmCreatedFile = existing?.viewFile || nlmFileCandidates[0]
    const nlmRow = nlmRows.find((r) => `${r.splimage}.jpg` === nlmCreatedFile) || nlmRows[0]
    const nlmAuthorNorm = normLabeler(nlmRow?.author || '')
    let canonicalTarget = existing ? uniqueTargets.find((t) => t.recordNdc === existing.productNdc) || null : null
    if (!existing) {
      const nlmAuthorMatch = uniqueTargets.find((t) => normLabeler(t.splRow.author) === nlmAuthorNorm || normLabeler(t.labeler) === nlmAuthorNorm)
      const nonRepack = uniqueTargets.filter((t) => !/REPACK|PACKAG|NuCare|Proficient|PD-Rx|Bryant|A-S Medication|American Health Packaging|Asclemed|RemedyRepack|QPharma|Unit Dose/i.test(`${t.labeler} ${t.splRow.author}`))
      canonicalTarget = nlmAuthorMatch || nonRepack[0] || uniqueTargets[0]
    }
    const existingPhoto = existing || null
    const canonicalExpected = existingPhoto ? existingPhoto.expected : canonicalTarget.expected
    const admissibleTargets = uniqueTargets.filter((t) => {
      if (!existingPhoto && t.recordNdc === canonicalTarget.recordNdc) return true
      const rec = recByNdc.get(t.recordNdc)
      const physical = rec && canonicalExpected ? evaluatePhotoAssociation({ source: canonicalExpected, target: snapshotFromRecord(rec), requireNdc: false }) : { ok: false, reasons: ['missing_snapshot'] }
      if (physical.ok) return true
      failures.push({ sha256: sha, productNdc: t.recordNdc, archivedNdc: t.splRow.product_code, image: t.splRow.splimage, reason: 'canonical_source_characteristics_mismatch', evidence: physical.reasons, canonicalExpected })
      return false
    })
    if (!admissibleTargets.length) continue
    const canonicalProductNdc = existingPhoto ? existingPhoto.productNdc : canonicalTarget.recordNdc
    const photoId = existingPhoto ? existingPhoto.id : `${GENERATED_PREFIX}${safeId(canonicalTarget.recordNdc)}`
    groups.push({
      sha256: sha, files: files.slice().sort(), nlmRows: nlmRows.map((r) => ({ product_code: r.product_code, author: r.author || '', splimage: r.splimage, image_source: r.image_source, setid: r.setid || '', effective_time: r.effective_time || '' })),
      nlmCreatedFile, existingPhotoId: existingPhoto?.id || null, canonicalPhotoId: photoId,
      canonicalProductNdc, canonicalTarget, targets: admissibleTargets,
      archiveBytes: hashManifest.files[nlmCreatedFile]?.size || null,
    })
  }
  groups.sort((a, b) => a.sha256.localeCompare(b.sha256))

  // Verify raw GitHub mirror bytes for NLM originals and SPL submitted copies (in memory only).
  const rawChecks = []
  const filesToVerify = new Set()
  for (const g of groups) {
    filesToVerify.add(g.nlmCreatedFile)
    for (const t of g.targets) filesToVerify.add(`${t.splRow.splimage}.jpg`)
  }
  for (const f of [...filesToVerify].sort()) {
    const meta = hashManifest.files[f]
    if (!meta) { rawChecks.push({ file: f, ok: false, error: 'not_in_manifest' }); continue }
    const check = await verifyRawMirrorFile(f, meta)
    rawChecks.push({ ...check, manifestSha256: meta.sha256, manifestBytes: meta.size })
  }
  const rawMismatches = rawChecks.filter((r) => !r.ok)
  if (rawMismatches.length) throw new Error(`Raw mirror verification failed for ${rawMismatches.length} files: ${JSON.stringify(rawMismatches.slice(0, 3))}`)

  const targetList = groups.flatMap((g) => g.targets.map((t) => ({ ...t, sha256: g.sha256 })))
  const directGroups = groups.filter((g) => !g.existingPhotoId)
  const existingGroups = groups.filter((g) => g.existingPhotoId)
  const associations = []
  // Provenance updates for existing canonical NLM photos used by exact-duplicate associations.
  const existingProvenanceUpdates = []
  for (const g of existingGroups) {
    existingProvenanceUpdates.push({
      photoId: g.existingPhotoId,
      provenance: {
        origin: 'nlm_pillbox_image_source_nlm', sha256: g.sha256, nlmCreatedFile: g.nlmCreatedFile, archiveBytes: g.archiveBytes,
        archiveManifest: 'data/pill-identifier/pillbox-archive-hashes.json', archiveZip: ARCHIVE_ZIP_NAME,
        basis: 'NLM Pillbox image_source=NLM government photograph; identical bytes (SHA-256 and byte size) also appear in labeler SPL submissions within the same final NLM archive.',
      },
    })
    for (const t of g.targets) {
      associations.push(buildAssociation(g, t, g.canonicalProductNdc, null))
    }
  }
  for (const g of directGroups) {
    for (const t of g.targets) {
      if (t.recordNdc === g.canonicalTarget.recordNdc) continue
      associations.push(buildAssociation(g, t, g.canonicalProductNdc, null))
    }
  }
  associations.sort((a, b) => a.productNdc.localeCompare(b.productNdc))

  function buildAssociation(g, t, sourceProductNdc) {
    const nlmSourceNdcs = [...new Set(g.nlmRows.map((r) => r.product_code))].sort()
    return {
      id: `${GENERATED_PREFIX}assoc_${safeId(t.recordNdc)}`,
      photoId: g.canonicalPhotoId,
      productNdc: t.recordNdc,
      sourceProductNdc,
      name: t.brand || t.generic || '',
      labelerName: t.labeler || '',
      matchMethod: 'pillbox_exact_sha256_duplicate_v1',
      continuityStatus: t.historical ? 'verified_historical_product' : 'verified_current_product',
      expected: t.expected,
      matchedFields: [...new Set([...t.matchedFields, 'exact_sha256_archive_image'])],
      relationship: {
        type: DUP_TYPE,
        sha256: g.sha256,
        archiveBytes: g.archiveBytes,
        nlmCreatedFile: g.nlmCreatedFile,
        splSubmittedFile: `${t.splRow.splimage}.jpg`,
        nlmSourceNdcs,
        sourceNdcs: [sourceProductNdc],
        splSetId: t.splRow.setid,
        splVersion: String(t.splRow.version_number || ''),
        effectiveDate: t.splRow.effective_time || '',
        splLabeler: t.splRow.author || '',
      },
    }
  }

  const newSourceEntries = directGroups.map((g) => {
    const t = g.canonicalTarget
    const splFile = `${t.splRow.splimage}.jpg`
    const meta = hashManifest.files[g.nlmCreatedFile]
    const existingView = catalog.photos.find((p) => p.id === g.existingPhotoId)?.views?.[0]
    return {
      id: g.canonicalPhotoId,
      provider: 'github_nlm_pillbox',
      productNdc: t.recordNdc,
      name: t.brand || t.generic || '',
      archivedLabeler: t.splRow.author || '',
      archivedNdc: t.splRow.product_code || '',
      sourceDate: '2020-08 (NLM Pillbox final archive; exact SPL duplicate)',
      archiveDate: '2020-08',
      continuityStatus: t.historical ? 'verified_historical_product' : 'verified_current_product',
      labelerChanged: normLabeler(t.splRow.author) !== normLabeler(t.labeler),
      associationConfidence: 'verified_product_association',
      matchFields: [...new Set([...t.matchedFields, 'exact_sha256_archive_image'])],
      expected: t.expected,
      provenance: {
        origin: 'nlm_pillbox_exact_sha256_duplicate_in_spl',
        sha256: g.sha256,
        archiveBytes: meta.size,
        nlmCreatedFile: g.nlmCreatedFile,
        splSubmittedFile: splFile,
        nlmSourceNdc: g.nlmRows[0]?.product_code || '',
        splSetId: t.splRow.setid,
        splVersion: String(t.splRow.version_number || ''),
        splEffectiveDate: t.splRow.effective_time || '',
        archiveManifest: 'data/pill-identifier/pillbox-archive-hashes.json',
        archiveZip: ARCHIVE_ZIP_NAME,
        verifiedRawSha256: true,
        basis: `Exact SHA-256 and byte-size match between NLM-created Pillbox archive file ${g.nlmCreatedFile} (image_source=NLM) and labeler SPL-submission file ${splFile}; strict NDC and physical characteristic verification passed for NDC ${t.recordNdc}.`,
      },
      views: [existingView || mirrorView(g.nlmCreatedFile, meta.size)],
      verificationNotes: [
        'NLM-created Pillbox archive photograph (image_source=NLM) verified byte-for-byte against the official archive hash manifest and live mirror.',
        `Exact SHA-256 duplicate of labeler SPL-submission file ${splFile} for this product record; no perceptual similarity used.`,
        'Strict product NDC, imprint, active ingredients, strength, dosage form, release mechanism, color, shape, dimensions and scoring match verified against the current published record.',
      ],
    }
  }).sort((a, b) => a.id.localeCompare(b.id))

  const dailyMed = VERIFY_DAILYMED ? await dailyMedAudit(targetList) : null

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    status: 'exact_sha256_nlm_pillbox_duplicates_in_spl_submissions',
    matchMethod: 'pillbox_exact_sha256_duplicate_v1',
    sources: {
      pillboxRowsApi: SOCRATA_URL,
      pillboxRowsCache: path.basename(path.join(CACHE_DIR, 'pillbox-has-image.json')),
      pillboxRowsCacheHit: rowsResult.cacheHit,
      archiveZip: ARCHIVE_ZIP,
      archiveHashManifest: 'data/pill-identifier/pillbox-archive-hashes.json',
      archiveHashManifestVerifiedAt: hashManifest.verifiedAt || null,
      mirror: `https://github.com/usarid/nlm-pillbox-images @ ${GITHUB_NLM_MIRROR_REF}`,
    },
    funnel: {
      pillboxRowsWithImage: rows.length,
      sourceCounts,
      archiveImagesUnique: hashManifest.count,
      archiveExactSha256DuplicateGroups: [...filesBySha.values()].filter((v) => v.length > 1).length,
      crossSourceNlmAndSplDuplicateGroups: crossGroups,
      nlmOnlyDuplicateGroups: nlmOnlyDupGroups,
      splOnlyDuplicateGroups: splOnlyDupGroups,
      splRowsInCrossSourceGroups: crossSplRows,
      candidateCurrentRecordsPassingStrictMatch: targetList.length,
      uniqueExactSha256GroupsWithUncoveredRecords: groups.length,
      existingCanonicalNlmPhotographsReused: existingGroups.length,
      newUniquePhotographs: directGroups.length,
      newExactDuplicateAssociations: associations.length,
      newlyCoveredMedicationRecords: targetList.length,
      rawMirrorFilesVerified: rawChecks.length,
      rawMirrorMismatches: rawMismatches.length,
      approved: {
        directPhotographsAdded: directGroups.length,
        associationsAdded: associations.length,
        totalPhotoReferencesAdded: directGroups.length + associations.length,
      },
      photoFilesStored: 0,
      addedRecurringCostUsd: 0,
      perceptualOnlyApprovals: 0,
    },
    archiveCountsBefore: {
      searchableRecords: Number(manifest?.counts?.searchablePillRecords || catalog.stats.searchableRecords),
      uniqueApprovedPhotographs: (catalog.photos || []).filter((p) => !generatedPhotoIds.has(p.id)).length,
      approvedRepackagedAssociations: (catalog.associations || []).filter((a) => a.relationship?.type !== DUP_TYPE).length,
      approvedAssociationsTotal: (catalog.associations || []).filter((a) => !String(a.id || '').startsWith(GENERATED_PREFIX)).length,
      coveredRecords: baselineCovered.size,
      coveragePctOfSearchableRecords: Math.round((baselineCovered.size / Number(manifest?.counts?.searchablePillRecords || 48103)) * 1000000) / 10000,
    },
    dailyMedCurrentMedia: dailyMed,
    groups: groups.map((g) => ({
      sha256: g.sha256, files: g.files, nlmRows: g.nlmRows, nlmCreatedFile: g.nlmCreatedFile, archiveBytes: g.archiveBytes,
      existingPhotoId: g.existingPhotoId, canonicalPhotoId: g.canonicalPhotoId, canonicalProductNdc: g.canonicalProductNdc,
      targets: g.targets.map((t) => ({ recordNdc: t.recordNdc, brand: t.brand, generic: t.generic, labeler: t.labeler, strength: t.strength, dosageForm: t.dosageForm, historical: t.historical, dailyMedSetId: t.dailyMedSetId, splRow: t.splRow, matchedFields: t.matchedFields })),
    })),
    rawMirrorVerification: rawChecks,
    failures,
    notes: [
      'Only exact SHA-256 + byte-size duplicates between image_source=NLM archive files and labeler SPL-submitted files are eligible; perceptual similarity is never used for approval.',
      'Existing pill catalog baseline records are preserved; newly added direct photos and associations use the existing github_nlm_pillbox provider and external mirror URLs with explicit provenance metadata.',
      'No photograph files are downloaded into the repository, deployment, service worker or user devices; raw verification reads bytes transiently into memory.',
      'Current DailyMed media hashes, when checked, are for provenance evidence only; DailyMed display remains governed by the separate locked provider policy.',
    ],
  }

  if (APPLY) {
    const nextSource = JSON.parse(JSON.stringify(source))
    nextSource.photos = (nextSource.photos || []).filter((p) => !String(p.id).startsWith(GENERATED_PREFIX))
    for (const upd of existingProvenanceUpdates) {
      const idx = nextSource.photos.findIndex((p) => p.id === upd.photoId)
      if (idx < 0) throw new Error(`Existing canonical photo not found in source: ${upd.photoId}`)
      nextSource.photos[idx] = { ...nextSource.photos[idx], provenance: upd.provenance }
    }
    nextSource.photos.push(...newSourceEntries)
    nextSource.notes = 'Approved public-domain NLM Pillbox photographs from Wikimedia Commons (PD US NIH) and the NLM Pillbox 2020 archive (image_source=NLM U.S. Government works, plus byte-identical exact SHA-256 SPL-submission copies verified against the archive hash manifest). Served individually by an external GitHub mirror. Other SPL/labeler images excluded. No photograph files are stored in CopHub.'
    const tmp1 = `${SOURCE_PHOTOS}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp1, JSON.stringify(nextSource) + '\n', 'utf8'); fs.renameSync(tmp1, SOURCE_PHOTOS)
    const assocDoc = {
      schema: 1, generatedAt: report.generatedAt,
      note: 'Exact SHA-256 + byte-size identical copies of NLM-created Pillbox archive photographs submitted in labeler SPLs; strict NDC and physical characteristic match verified. No perceptual matching used.',
      associations,
    }
    const tmp2 = `${ASSOC_OUT}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp2, JSON.stringify(assocDoc) + '\n', 'utf8'); fs.renameSync(tmp2, ASSOC_OUT)
    const tmp3 = `${REPORT_OUT}.tmp-${process.pid}-${Date.now()}`
    fs.writeFileSync(tmp3, JSON.stringify(report, null, 2) + '\n', 'utf8'); fs.renameSync(tmp3, REPORT_OUT)
    console.log(`Wrote ${path.relative(ROOT, SOURCE_PHOTOS)}, ${path.relative(ROOT, ASSOC_OUT)}, ${path.relative(ROOT, REPORT_OUT)}`)
  } else console.log('Dry run only (pass --apply to update source/associations/report).')
  console.log(JSON.stringify({ baseline: report.archiveCountsBefore, funnel: report.funnel, groups: groups.length, targets: targetList.length, associations: associations.length, newDirect: directGroups.length, dailyMed: dailyMed ? { sets: dailyMed.setsChecked, media: dailyMed.mediaFilesDownloadedForHashCheck, exact: dailyMed.exactMediaMatches, records: dailyMed.recordsWithExactCurrentArchiveMedia } : null, failures: failures.length }, null, 2))
}

main().catch((err) => { console.error('PILLBOX SPL DUPLICATE DISCOVERY FAILED:', err?.message || err); process.exit(1) })
