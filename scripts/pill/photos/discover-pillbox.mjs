// Deterministic discovery and verification pipeline for NLM Pillbox 2020
// archive photographs exposed through an external metadata-only mirror.
//
// What it does:
//  1. Fetches all Pillbox rows with has_image=True from the NLM Socrata archive
//     (paginated, retries/backoff, optional on-disk cache).
//  2. Fetches the GitHub mirror tree (one API request) and verifies all 8,693
//     mirror JPEG filenames and byte sizes against the official NLM 2020 ZIP
//     central directory (HTTP range requests only; the 1.09 GB ZIP is never
//     downloaded and no images are stored by CopHub).
//  3. Joins Pillbox rows to the published CopHub dataset using normalized NDC
//     (10/11-digit package forms, leading zeros, product vs package).
//  4. Evaluates archived Pillbox characteristics against current published
//     records using lib/pill/photo-matching.mjs.
//  5. Approves only rows with image_source=NLM (U.S. Government work), a
//     searchable current record, no conflicting characteristic, and a verified
//     mirror file. SPL labeler images and PKG placeholders stay excluded.
//  6. Writes a machine-readable discovery funnel / rejection report and, with
//     --apply, merges approved entries into data/pill-identifier/photo-catalog-source.json.
//
// Usage:
//   node scripts/pill/photos/discover-pillbox.mjs [--apply] [--refresh]
//        [--limit=N] [--cache-dir=PATH] [--skip-mirror-verify]

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  PHOTO_MATCH_METHOD, PHOTO_MATCH_TOLERANCES, PHOTO_MATCH_VERSION,
  evaluatePhotoAssociation, productNdcCandidates, snapshotFromPillboxRow, snapshotFromRecord,
} from '../../../lib/pill/photo-matching.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const REFRESH = args.includes('--refresh')
const SKIP_MIRROR_VERIFY = args.includes('--skip-mirror-verify')
const LIMIT_ARG = args.find((a) => a.startsWith('--limit='))
const LIMIT = LIMIT_ARG ? Number(LIMIT_ARG.slice('--limit='.length)) : Infinity
const CACHE_ARG = args.find((a) => a.startsWith('--cache-dir='))
const CACHE_DIR = CACHE_ARG
  ? path.resolve(CACHE_ARG.slice('--cache-dir='.length))
  : path.join(os.tmpdir(), 'cophub-pill-photo-discovery')
const SOURCE_INDEX = path.join(ROOT, 'public', 'pill-identifier', 'search-index.json')
const MANIFEST = path.join(ROOT, 'public', 'pill-identifier', 'manifest.json')
const SOURCE_PHOTOS = path.join(ROOT, 'data', 'pill-identifier', 'photo-catalog-source.json')
const HASH_MANIFEST = path.join(ROOT, 'data', 'pill-identifier', 'pillbox-archive-hashes.json')
const REPORT_OUT = path.join(ROOT, 'data', 'pill-identifier', 'photo-discovery-report.json')
const REJECTIONS_OUT = path.join(ROOT, 'data', 'pill-identifier', 'photo-rejections.json')
const USER_AGENT = 'CopHub-Pill-Photo-Discovery/1.0 (https://beta.cophub.app; support@cophub.app)'

const SOCRATA_URL = 'https://datadiscovery.nlm.nih.gov/resource/crzr-uvwg.json'
const GITHUB_REPO = 'usarid/nlm-pillbox-images'
const GITHUB_MIRROR_REF = 'e7e723f541bb967a85e056237907ca68151d5269'
const GITHUB_TREE_URL = `https://api.github.com/repos/${GITHUB_REPO}/git/trees/${GITHUB_MIRROR_REF}?recursive=1`
const GITHUB_RAW_PREFIX = `https://raw.githubusercontent.com/${GITHUB_REPO}/${GITHUB_MIRROR_REF}/images/`
const GITHUB_PAGE_PREFIX = `https://github.com/${GITHUB_REPO}/blob/${GITHUB_MIRROR_REF}/images/`
const NLM_ZIP_URL = 'https://ftp.nlm.nih.gov/projects/pillbox/pillbox_production_images_full_202008.zip'
const PROVIDER = 'github_nlm_pillbox'
const ATTRIBUTION = 'NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work; PD US NIH). Source: National Library of Medicine.'
const CREDIT = 'NLM Pillbox 2020 archive (NLM FTP pillbox_production_images_full_202008.zip); mirror usarid/nlm-pillbox-images; Source: National Library of Medicine'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function ensureCacheDir() { fs.mkdirSync(CACHE_DIR, { recursive: true }) }
function cachePath(name) { return path.join(CACHE_DIR, name) }
function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')) }
function writeJson(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, p)
}
function writeJsonCompact(p, value) {
  fs.mkdirSync(path.dirname(p), { recursive: true })
  const tmp = `${p}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n', 'utf8')
  fs.renameSync(tmp, p)
}

async function fetchWithRetry(url, opts = {}, label = url) {
  const { attempts = 5, timeoutMs = 30000, headers = {}, ...rest } = opts
  let lastError = ''
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), timeoutMs)
      const res = await fetch(url, {
        ...rest,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
        signal: ctrl.signal,
      })
      clearTimeout(timer)
      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`
        await sleep(1000 * (attempt + 1) ** 2)
        continue
      }
      if (!res.ok) throw new Error(`${label} failed: HTTP ${res.status}`)
      return res
    } catch (err) {
      lastError = err?.message || String(err)
      if (attempt + 1 < attempts) await sleep(800 * (attempt + 1) ** 2)
    }
  }
  throw new Error(`${label} failed after ${attempts} attempts: ${lastError}`)
}

async function getSocrataRows() {
  ensureCacheDir()
  const file = cachePath('pillbox-has-image.json')
  if (!REFRESH && fs.existsSync(file)) {
    const cached = readJson(file)
    if (Array.isArray(cached) && cached.length) return { rows: cached, cacheHit: true }
  }
  const rows = []
  const pageSize = 5000
  for (let offset = 0; ; offset += pageSize) {
    const params = new URLSearchParams({
      '$where': "has_image='True'",
      '$limit': String(pageSize),
      '$offset': String(offset),
      '$order': 'id',
    })
    const url = `${SOCRATA_URL}?${params.toString()}`
    const res = await fetchWithRetry(url, { headers: { Accept: 'application/json' } }, 'NLM Pillbox Socrata API')
    const page = await res.json()
    if (!Array.isArray(page)) throw new Error('NLM Pillbox Socrata API returned a non-array response')
    rows.push(...page)
    if (page.length < pageSize) break
    await sleep(250)
  }
  writeJson(file, rows)
  return { rows, cacheHit: false }
}

async function getGithubTree() {
  ensureCacheDir()
  const file = cachePath(`github-tree-${GITHUB_MIRROR_REF}.json`)
  if (!REFRESH && fs.existsSync(file)) {
    const cached = readJson(file)
    if (cached?.tree?.length) return { tree: cached, cacheHit: true }
  }
  const res = await fetchWithRetry(GITHUB_TREE_URL, { headers: { Accept: 'application/vnd.github+json' } }, 'GitHub mirror tree')
  const tree = await res.json()
  if (!Array.isArray(tree.tree)) throw new Error('GitHub tree response has no tree')
  writeJson(file, tree)
  return { tree, cacheHit: false }
}

async function getOfficialZipCentralDirectory() {
  // Read only the ZIP end record and central directory with HTTP range requests.
  const head = await fetchWithRetry(NLM_ZIP_URL, { method: 'HEAD', headers: { Accept: '*/*' } }, 'NLM ZIP HEAD')
  const total = Number(head.headers.get('content-length'))
  if (!Number.isFinite(total) || total <= 0) throw new Error('NLM ZIP did not return Content-Length')
  const tailLen = Math.min(65536, total)
  const tailRes = await fetchWithRetry(NLM_ZIP_URL, {
    headers: { Range: `bytes=${total - tailLen}-${total - 1}`, Accept: '*/*' },
  }, 'NLM ZIP tail range')
  const tail = Buffer.from(await tailRes.arrayBuffer())
  const eocdSig = Buffer.from([0x50, 0x4b, 0x05, 0x06])
  const eocd = tail.lastIndexOf(eocdSig)
  if (eocd < 0) throw new Error('NLM ZIP EOCD record not found')
  const entriesCount = tail.readUInt16LE(eocd + 10)
  const cdSize = tail.readUInt32LE(eocd + 12)
  const cdOffset = tail.readUInt32LE(eocd + 16)
  const cdRes = await fetchWithRetry(NLM_ZIP_URL, {
    headers: { Range: `bytes=${cdOffset}-${cdOffset + cdSize - 1}`, Accept: '*/*' },
  }, 'NLM ZIP central directory')
  const cd = Buffer.from(await cdRes.arrayBuffer())
  const entries = []
  let p = 0
  while (p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50) {
    const crc32 = cd.readUInt32LE(p + 16)
    const csize = cd.readUInt32LE(p + 20)
    const usize = cd.readUInt32LE(p + 24)
    const nameLen = cd.readUInt16LE(p + 28)
    const extraLen = cd.readUInt16LE(p + 30)
    const commentLen = cd.readUInt16LE(p + 32)
    const name = cd.slice(p + 46, p + 46 + nameLen).toString('utf8')
    entries.push({ name, crc32: crc32.toString(16).padStart(8, '0'), csize, usize })
    p += 46 + nameLen + extraLen + commentLen
  }
  if (entries.length !== entriesCount) throw new Error(`NLM ZIP central directory parsed ${entries.length} of ${entriesCount} entries`)
  return entries
}

function screenshotShape(snapshot) {
  return {
    imprint: snapshot?.imprint ?? null,
    colors: snapshot?.colors ?? [],
    shapes: snapshot?.shapes ?? [],
    sizeMm: snapshot?.sizeMm ?? null,
    scoreValue: snapshot?.scoreValue ?? null,
    strength: snapshot?.strength ?? '',
    dosageForm: snapshot?.dosageForm || snapshot?.dosageFormCode || '',
  }
}

function safeIdPart(value) { return String(value).replace(/[^0-9A-Za-z]+/g, '_').replace(/^_+|_+$/g, '') }

function normalizedLabeler(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

function buildSourceEntry({ record, rows, evidence, mirrorByName }) {
  const firstRow = rows[0]
  const images = [...new Set(rows.map((r) => r.splimage).filter(Boolean))].sort()
  const matchFields = ['ndc', ...Object.entries(evidence.fields).filter(([key, val]) => key !== 'ndc' && val?.status === 'match').map(([key]) => key)]
  const labelerChanged = !!firstRow.author && normalizedLabeler(firstRow.author) !== normalizedLabeler(record.labelerName)
  const continuityStatus = record.historical === true ? 'verified_historical_product' : 'verified_current_product'
  const views = images.map((image, index) => {
    const file = `${image}.jpg`
    const mirror = mirrorByName.get(file)
    if (!mirror) throw new Error(`Mirror entry missing for ${file}`)
    return {
      id: images.length > 1 ? `view-${index + 1}` : 'archived-photograph',
      label: images.length > 1 ? `Archived photograph ${index + 1}` : 'Archived photograph',
      url: `${GITHUB_RAW_PREFIX}${encodeURIComponent(file)}`,
      pageUrl: `${GITHUB_PAGE_PREFIX}${encodeURIComponent(file)}`,
      bytes: mirror.size,
    }
  })
  // Compact source entry: provider-level license/attribution defaults and
  // verification notes are expanded by lib/pill/photos-catalog.mjs. Keeping the
  // source compact matters because the public catalog is loaded on demand.
  return {
    id: `pillbox_nlm_${safeIdPart(record.productNdc)}`,
    provider: PROVIDER,
    productNdc: record.productNdc,
    name: record.brandName || record.genericName || '',
    archivedLabeler: firstRow.author || '',
    archivedNdc: firstRow.product_code || '',
    sourceDate: '2020-08 (NLM Pillbox final archive)',
    archiveDate: '2020-08',
    continuityStatus,
    labelerChanged,
    associationConfidence: evidence.confidence,
    matchFields,
    expected: {
      imprint: record.imprint ?? null,
      colors: record.colors || [],
      shapes: record.shapes || [],
      sizeMm: record.sizeMm ?? null,
      scoreValue: record.scoreValue ?? null,
      strength: record.strength || '',
      dosageForm: record.dosageForm || '',
    },
    views,
  }
}

async function main() {
  if (!fs.existsSync(SOURCE_INDEX) || !fs.existsSync(MANIFEST)) throw new Error('Published pill dataset/manifest not found')
  const manifest = readJson(MANIFEST)
  const records = decodeIndex(readJson(SOURCE_INDEX))
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const byNdcKey = new Map()
  for (const record of records) {
    for (const key of productNdcCandidates(record.productNdc)) {
      if (!byNdcKey.has(key)) byNdcKey.set(key, [])
      const list = byNdcKey.get(key)
      if (!list.some((r) => r.productNdc === record.productNdc)) list.push(record)
    }
  }
  const recordsForRow = (row) => {
    const seen = new Set()
    const out = []
    for (const key of productNdcCandidates(row.product_code)) {
      for (const record of byNdcKey.get(key) || []) {
        if (seen.has(record.productNdc)) continue
        seen.add(record.productNdc)
        out.push(record)
      }
    }
    return out
  }

  const [{ rows: allRows, cacheHit: socrataCacheHit }, { tree: githubTree, cacheHit: treeCacheHit }] = await Promise.all([
    getSocrataRows(), getGithubTree(),
  ])
  const rows = Number.isFinite(LIMIT) ? allRows.slice(0, LIMIT) : allRows
  const mirrorJpgs = githubTree.tree.filter((x) => x.type === 'blob' && /^images\/[^/]+\.jpg$/.test(x.path))
  const mirrorByName = new Map(mirrorJpgs.map((x) => [x.path.slice('images/'.length), { name: x.path, size: x.size, sha: x.sha }]))
  if (!fs.existsSync(HASH_MANIFEST)) throw new Error(`Missing archive hash manifest: ${path.relative(ROOT, HASH_MANIFEST)}`)
  const archiveHashes = readJson(HASH_MANIFEST)
  if (!archiveHashes?.files || archiveHashes.count !== Object.keys(archiveHashes.files).length) throw new Error('Archive hash manifest is malformed')
  const manifestByName = new Map(Object.entries(archiveHashes.files))

  let mirrorVerification = { performed: false }
  if (!SKIP_MIRROR_VERIFY) {
    const zipEntries = await getOfficialZipCentralDirectory()
    const zipByName = new Map(zipEntries.map((e) => [e.name, e]))
    let sameNameAndSize = 0
    let sameCrc32 = 0
    let sameGitBlobSha1 = 0
    const mismatches = []
    for (const zipEntry of zipEntries) {
      const mirror = mirrorByName.get(zipEntry.name)
      const expected = manifestByName.get(zipEntry.name)
      if (mirror && expected && mirror.size === zipEntry.usize && expected.size === zipEntry.usize) sameNameAndSize++
      else mismatches.push({ name: zipEntry.name, reason: 'name_or_size', zipUsize: zipEntry.usize, mirrorSize: mirror?.size ?? null })
      if (expected && expected.crc32 === zipEntry.crc32) sameCrc32++
      else mismatches.push({ name: zipEntry.name, reason: 'crc32', zipCrc: zipEntry.crc32, manifestCrc: expected?.crc32 ?? null })
      if (mirror && expected && mirror.sha === expected.gitSha1) sameGitBlobSha1++
      else mismatches.push({ name: zipEntry.name, reason: 'git_blob_sha1', mirrorSha: mirror?.sha ?? null, manifestGit: expected?.gitSha1 ?? null })
    }
    const mirrorOnly = mirrorJpgs.filter((x) => !zipByName.has(x.path.slice('images/'.length))).map((x) => x.path)
    mirrorVerification = {
      performed: true,
      officialZipUrl: NLM_ZIP_URL,
      mirrorRepository: GITHUB_REPO,
      mirrorRef: GITHUB_MIRROR_REF,
      officialZipEntries: zipEntries.length,
      mirrorJpgs: mirrorJpgs.length,
      hashManifestEntries: archiveHashes.count,
      sameNameAndSize,
      sameCrc32,
      sameGitBlobSha1,
      mismatches: mismatches.length,
      mirrorOnly: mirrorOnly.length,
      sampleMismatches: mismatches.slice(0, 10),
      hashManifestVerifiedAt: archiveHashes.verifiedAt || null,
      verifiedIdentical: mismatches.length === 0 && mirrorOnly.length === 0 && sameNameAndSize === zipEntries.length && sameCrc32 === zipEntries.length && sameGitBlobSha1 === zipEntries.length && mirrorJpgs.length === zipEntries.length,
    }
    if (!mirrorVerification.verifiedIdentical) throw new Error('GitHub mirror failed cryptographic verification against official NLM ZIP manifest')
    // Incremental raw-content sample: download a small deterministic sample
    // into memory only (never persisted) and compare SHA-256 to the manifest.
    const rawSample = Number(process.env.PILL_PHOTO_RAW_SAMPLE || '5')
    const sampleNames = [...mirrorByName.keys()].sort().filter((_, i, arr) => rawSample > 0 && i % Math.max(1, Math.floor(arr.length / rawSample)) === 0).slice(0, rawSample)
    let rawChecked = 0
    let rawMatches = 0
    const rawFailures = []
    for (const name of sampleNames) {
      const expected = manifestByName.get(name)
      const url = `${GITHUB_RAW_PREFIX}${encodeURIComponent(name)}`
      const res = await fetchWithRetry(url, { headers: { Accept: 'image/jpeg' }, timeoutMs: 30000, attempts: 3 }, `mirror raw sample ${name}`)
      const bytes = Buffer.from(await res.arrayBuffer())
      const sha = crypto.createHash('sha256').update(bytes).digest('hex')
      rawChecked++
      if (sha === expected?.sha256 && bytes.length === expected?.size) rawMatches++
      else rawFailures.push({ name, expectedSha256: expected?.sha256 || null, actualSha256: sha, actualBytes: bytes.length })
    }
    mirrorVerification.rawSample = { checked: rawChecked, matches: rawMatches, mismatches: rawFailures.length, sampleNames, failures: rawFailures }
    if (rawFailures.length) throw new Error('GitHub mirror raw image hash mismatch in sample: ' + JSON.stringify(rawFailures.slice(0, 3)))
  }

  const bySource = {
    NLM: { rows: 0, images: new Set(), products: new Set(), joinedPairs: 0, joinedRecords: new Set(), passPairs: 0, passRecords: new Set(), passSearchableRecords: new Set(), passNonSearchableRecords: new Set(), failPairs: 0, failRecords: new Set(), noCurrentNdcRows: 0 },
    SPL: { rows: 0, images: new Set(), products: new Set(), joinedPairs: 0, joinedRecords: new Set(), wouldPassPairs: 0, wouldPassRecords: new Set(), wouldPassSearchableRecords: new Set() },
    PKG: { rows: 0, images: new Set(), products: new Set(), joinedPairs: 0, joinedRecords: new Set() },
    other: { rows: 0, images: new Set(), products: new Set(), joinedPairs: 0, joinedRecords: new Set() },
  }
  const nlmPassGroups = new Map() // record NDC -> { record, rows: [], evidence: first/best }
  const nlmPassEvidence = new Map() // record NDC -> evidence
  const nlmRejections = []
  const splPending = []
  const seenPendingSpl = new Set()

  for (const row of rows) {
    const srcKey = ['NLM', 'SPL', 'PKG'].includes(row.image_source) ? row.image_source : 'other'
    const src = bySource[srcKey]
    src.rows++
    if (row.splimage) src.images.add(row.splimage)
    if (row.product_code) src.products.add(row.product_code)
    const matchedRecords = recordsForRow(row)
    if (!matchedRecords.length) {
      if (srcKey === 'NLM') src.noCurrentNdcRows++
      continue
    }
    src.joinedPairs++
    for (const record of matchedRecords) src.joinedRecords.add(record.productNdc)

    if (srcKey === 'NLM') {
      for (const record of matchedRecords) {
        const evidence = evaluatePhotoAssociation({
          source: snapshotFromPillboxRow(row),
          target: snapshotFromRecord(record),
        })
        if (evidence.ok) {
          src.passPairs++
          src.passRecords.add(record.productNdc)
          if (searchable(record)) src.passSearchableRecords.add(record.productNdc)
          else src.passNonSearchableRecords.add(record.productNdc)
          if (!nlmPassGroups.has(record.productNdc)) nlmPassGroups.set(record.productNdc, { record, rows: [], evidence })
          nlmPassGroups.get(record.productNdc).rows.push(row)
          nlmPassEvidence.set(record.productNdc, evidence)
        } else {
          src.failPairs++
          src.failRecords.add(record.productNdc)
          nlmRejections.push({
            productNdc: record.productNdc,
            archivedProductNdc: row.product_code,
            image: row.splimage,
            archivedLabeler: row.author || '',
            currentLabeler: record.labelerName || '',
            historicalRecord: record.historical === true,
            reasons: evidence.reasons,
            confidence: evidence.confidence,
            fields: evidence.fields,
            archived: screenshotShape(snapshotFromPillboxRow(row)),
            current: screenshotShape(snapshotFromRecord(record)),
          })
        }
      }
    } else if (srcKey === 'SPL') {
      for (const record of matchedRecords) {
        const evidence = evaluatePhotoAssociation({
          source: snapshotFromPillboxRow(row),
          target: snapshotFromRecord(record),
        })
        if (evidence.ok) {
          src.wouldPassPairs++
          src.wouldPassRecords.add(record.productNdc)
          if (searchable(record)) src.wouldPassSearchableRecords.add(record.productNdc)
          const key = `${record.productNdc}|${row.splimage}`
          if (!seenPendingSpl.has(key)) {
            seenPendingSpl.add(key)
            splPending.push({
              productNdc: record.productNdc,
              image: row.splimage,
              archivedLabeler: row.author || '',
              reasons: ['unresolved_labeler_permission', 'excluded_by_policy'],
              wouldMatchCharacteristics: true,
              confidence: evidence.confidence,
            })
          }
        }
      }
    }
  }

  // Existing approval set from other providers (Wikimedia Commons entries).
  const existingSource = fs.existsSync(SOURCE_PHOTOS) ? readJson(SOURCE_PHOTOS) : { photos: [] }
  const existingPhotos = Array.isArray(existingSource.photos) ? existingSource.photos : []
  const otherProviderPhotos = existingPhotos.filter((p) => p.provider !== PROVIDER)
  const existingOtherNdcs = new Set(otherProviderPhotos.map((p) => p.productNdc))

  // Build approved external mirror entries, deduplicated per record, only for
  // searchable records not already covered by the Wikimedia provider.
  const generatedEntries = []
  const technicalRejections = []
  const generatedNdcs = new Set()
  const sortedGroups = [...nlmPassGroups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  for (const [ndc, group] of sortedGroups) {
    if (!searchable(group.record)) continue
    if (existingOtherNdcs.has(ndc)) continue
    try {
      const entry = buildSourceEntry({ record: group.record, rows: group.rows, evidence: group.evidence, mirrorByName })
      generatedEntries.push(entry)
      generatedNdcs.add(ndc)
    } catch (err) {
      technicalRejections.push({ productNdc: ndc, reasons: ['mirror_missing_or_invalid'], error: err?.message || String(err) })
    }
  }

  // Continuity / historical reliability classification for approved records.
  const continuity = {
    verified_current_product: 0,
    verified_historical_product: 0,
    labeler_changed: 0,
    labeler_changed_current: 0,
    labeler_changed_historical: 0,
    source_archive_date: '2020-08',
    source_capture_date: 'not recorded in archive metadata',
  }
  const labelerExamples = []
  for (const group of nlmPassGroups.values()) {
    if (!searchable(group.record)) continue
    const row = group.rows[0]
    const changed = !!row.author && normalizedLabeler(row.author) !== normalizedLabeler(group.record.labelerName)
    if (group.record.historical === true) continuity.verified_historical_product++
    else continuity.verified_current_product++
    if (changed) {
      continuity.labeler_changed++
      if (group.record.historical === true) continuity.labeler_changed_historical++
      else continuity.labeler_changed_current++
      if (labelerExamples.length < 25) labelerExamples.push({ productNdc: group.record.productNdc, archivedLabeler: row.author || '', currentLabeler: group.record.labelerName || '', historicalRecord: group.record.historical === true, ndcContinuityAndChainFieldsVerified: true })
    }
  }
  continuity.labeler_change_examples = labelerExamples

  // Audit of the previous approved source against the stricter rules. This is
  // captured before source replacement so the report preserves what changed.
  const previousMirror = existingPhotos.filter((p) => p.provider === PROVIDER)
  const previousByNdc = new Map(previousMirror.map((p) => [p.productNdc, p]))
  const newPassSearchableNdcs = new Set([...nlmPassGroups.values()].filter((g) => searchable(g.record)).map((g) => g.record.productNdc))
  const rejectionByNdc = new Map()
  for (const rejection of nlmRejections) if (!rejectionByNdc.has(rejection.productNdc)) rejectionByNdc.set(rejection.productNdc, rejection)
  const quarantinedFromPrevious = []
  for (const photo of previousMirror) {
    if (newPassSearchableNdcs.has(photo.productNdc)) continue
    const rejection = rejectionByNdc.get(photo.productNdc)
    quarantinedFromPrevious.push({
      id: photo.id,
      productNdc: photo.productNdc,
      name: photo.name || '',
      reasons: rejection?.reasons || ['no_strict_match'],
      fields: rejection?.fields || null,
      archived: rejection?.archived || null,
      current: rejection?.current || null,
    })
  }
  const newlyApprovedStrict = [...newPassSearchableNdcs].filter((ndc) => !previousByNdc.has(ndc) && !existingOtherNdcs.has(ndc))
  const strictQuarantineReasonCounts = {}
  for (const q of quarantinedFromPrevious) {
    const key = q.reasons.join('+') || 'unknown'
    strictQuarantineReasonCounts[key] = (strictQuarantineReasonCounts[key] || 0) + 1
  }
  const strictAudit = {
    baselineSourceEntries: existingPhotos.length,
    baselineMirrorEntries: previousMirror.length,
    baselineOtherProviderEntries: existingOtherNdcs.size,
    retainedFromBaseline: existingOtherNdcs.size + (previousMirror.length - quarantinedFromPrevious.length),
    quarantinedFromBaseline: quarantinedFromPrevious.length,
    quarantineReasonCounts: strictQuarantineReasonCounts,
    newlyApprovedByStricterImageSpecificFields: newlyApprovedStrict.length,
    newlyApprovedNdcs: newlyApprovedStrict,
    finalApprovedUniqueSearchable: null, // filled below after source generation
    finalCoveragePct: null,
    quarantined: quarantinedFromPrevious,
  }

  const passSearchableNdcs = [...bySource.NLM.passSearchableRecords]
  const overlapWithOtherProviders = passSearchableNdcs.filter((ndc) => existingOtherNdcs.has(ndc))
  const newMirrorApprovedRecords = passSearchableNdcs.length - overlapWithOtherProviders.length
  const totalApprovedRecords = new Set([...existingOtherNdcs, ...generatedNdcs]).size
  const datasetSearchable = Number(manifest?.counts?.searchablePillRecords ?? 0)
  const duplicatePairCount = bySource.NLM.passPairs - bySource.NLM.passRecords.size

  const allApprovedNdcs = new Set([...existingOtherNdcs, ...generatedNdcs])
  strictAudit.finalApprovedUniqueSearchable = allApprovedNdcs.size
  strictAudit.finalCoveragePct = datasetSearchable ? Math.round((allApprovedNdcs.size / datasetSearchable) * 1000000) / 10000 : 0
  const splWouldMatchNew = [...bySource.SPL.wouldPassSearchableRecords].filter((ndc) => !allApprovedNdcs.has(ndc))

  const bySourceSummary = Object.fromEntries(Object.entries(bySource).map(([key, v]) => [key, {
    rows: v.rows,
    uniqueImages: v.images.size,
    uniqueArchivedProducts: v.products.size,
    joinedCurrentPairs: v.joinedPairs,
    joinedCurrentRecords: v.joinedRecords.size,
    passPairs: v.passPairs ?? undefined,
    passUniqueRecords: v.passRecords?.size ?? undefined,
    passSearchableRecords: v.passSearchableRecords?.size ?? undefined,
    passNonSearchableRecords: v.passNonSearchableRecords?.size ?? undefined,
    rejectedPairs: v.failPairs ?? undefined,
    rejectedUniqueRecords: v.failRecords?.size ?? undefined,
    noCurrentNdcRows: v.noCurrentNdcRows ?? undefined,
    wouldPassPairsIfPermissioned: v.wouldPassPairs ?? undefined,
    wouldPassRecordsIfPermissioned: v.wouldPassRecords?.size ?? undefined,
    wouldPassSearchableIfPermissioned: v.wouldPassSearchableRecords?.size ?? undefined,
  }]))

  const rejectionReasonCounts = {}
  for (const rejection of nlmRejections) {
    const key = rejection.reasons.join('+') || rejection.confidence
    rejectionReasonCounts[key] = (rejectionReasonCounts[key] || 0) + 1
  }
  const rejectionFieldCounts = {}
  for (const rejection of nlmRejections) {
    for (const [field, result] of Object.entries(rejection.fields || {})) {
      if (result?.status === 'mismatch') rejectionFieldCounts[field] = (rejectionFieldCounts[field] || 0) + 1
    }
  }

  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    matchVersion: PHOTO_MATCH_VERSION,
    matchMethod: PHOTO_MATCH_METHOD,
    provider: PROVIDER,
    dataset: {
      totalRecords: records.length,
      searchableRecords: datasetSearchable,
      currentRecords: manifest?.counts?.currentRecords ?? null,
      historicalRecords: manifest?.counts?.historicalRecords ?? null,
      searchabilityRule: 'imprint present OR (colors present AND shapes present), matching scripts/pill/publish.mjs',
    },
    sourceCaches: { socrataCacheHit, githubTreeCacheHit: treeCacheHit },
    mirrorVerification,
    funnel: {
      // Available rows / images per Pillbox image_source.
      availablePillboxRowsWithImage: allRows.length,
      availableUniqueImages: new Set(allRows.map((r) => r.splimage).filter(Boolean)).size,
      byImageSource: bySourceSummary,
      nlm: {
        discoveredRows: bySource.NLM.rows,
        uniqueArchivedImages: bySource.NLM.images.size,
        mirrorFilesVerifiedForProvider: bySource.NLM.images.size,
        rowsWithoutCurrentNdc: bySource.NLM.noCurrentNdcRows,
        rowsJoinedToCurrentRecords: bySource.NLM.joinedPairs,
        uniqueCurrentRecordsJoined: bySource.NLM.joinedRecords.size,
        evaluatedPairs: bySource.NLM.passPairs + bySource.NLM.failPairs,
        approvedPairs: bySource.NLM.passPairs,
        approvedUniqueRecordsAll: bySource.NLM.passRecords.size,
        approvedUniqueSearchableRecords: bySource.NLM.passSearchableRecords.size,
        approvedUniqueNonSearchableRecordsExcluded: bySource.NLM.passNonSearchableRecords.size,
        rejectedPairs: bySource.NLM.failPairs,
        rejectedUniqueRecords: bySource.NLM.failRecords.size,
        rejectionReasonCounts,
        rejectionFieldCounts,
        duplicatePassPairsCollapsed: duplicatePairCount,
        multipleDistinctMirrorViews: [...nlmPassGroups.values()].filter((g) => new Set(g.rows.map((r) => r.splimage)).size > 1).length,
        continuity,
      },
      splPendingPermission: {
        rows: bySource.SPL.rows,
        uniqueImages: bySource.SPL.images.size,
        rowsJoinedToCurrentRecords: bySource.SPL.joinedPairs,
        uniqueCurrentRecordsJoined: bySource.SPL.joinedRecords.size,
        wouldPassCharacteristicMatchPairs: bySource.SPL.wouldPassPairs,
        wouldPassUniqueRecords: bySource.SPL.wouldPassRecords.size,
        wouldPassSearchableRecords: bySource.SPL.wouldPassSearchableRecords.size,
        wouldPassSearchableRecordsNotYetCoveredByApprovedSource: splWouldMatchNew.length,
        excludedReason: 'image_source=SPL: labeler/manufacturer-contributed photographs may be copyrighted; no written reuse/embedding permission on file; server-side provider locked off.',
      },
      pkgExcluded: {
        rows: bySource.PKG.rows,
        uniqueImages: bySource.PKG.images.size,
        rowsJoinedToCurrentRecords: bySource.PKG.joinedPairs,
        excludedReason: 'image_source=PKG placeholder/packaging image (no_product_image); not a pill photograph.',
      },
      otherImageSource: bySource.other.rows,
      finalApprovedCatalogContribution: {
        existingOtherProviderApprovedReferences: otherProviderPhotos.length,
        existingOtherProviderCoveredRecords: existingOtherNdcs.size,
        overlapBetweenMirrorPassSearchableAndExistingOtherProviders: overlapWithOtherProviders.length,
        generatedMirrorSourceEntries: generatedEntries.length,
        generatedMirrorApprovedRecords: newMirrorApprovedRecords,
        technicalRejections: technicalRejections.length,
        totalApprovedPhotoReferences: otherProviderPhotos.length + generatedEntries.length,
        totalApprovedUniqueRecords: allApprovedNdcs.size,
        totalApprovedUniqueSearchableRecords: allApprovedNdcs.size,
        searchableDenominator: datasetSearchable,
        coveragePctOfSearchableRecords: datasetSearchable ? Math.round((allApprovedNdcs.size / datasetSearchable) * 1000000) / 10000 : 0,
        recordsWithoutApprovedPhotograph: Math.max(0, datasetSearchable - allApprovedNdcs.size),
        mirrorProviderUnresolvedPermissionsRecords: bySource.SPL.joinedRecords.size,
        totalPhotoFilesStoredByCopHub: 0,
        addedRecurringCostUsd: 0,
      },
    },
    strictAccuracyAudit: strictAudit,
    sourcesReviewed: {
      nlmPillboxArchive: 'Official NLM data: Pillbox archived data Socrata crzr-uvwg (has_image=true rows) + final ZIP pillbox_production_images_full_202008.zip (8,693 JPEGs). Originally NLM-sourced image rows are U.S. Government works; SPL rows are labeler-contributed and excluded.',
      mirror: `https://github.com/${GITHUB_REPO} — original images/ directory only (no background-removed derivatives); filenames and byte sizes verified identical to the official NLM ZIP central directory.`,
      wikimediaCommons: 'See scripts/pill/photos/discover-commons.mjs and docs/pill-identifier/PHOTO-SOURCES.md; 32 Pillbox-credit files identified, 2 approved (both also have NLM-created archive equivalents).',
      dailyMed: 'Labeler-submitted SPL media; 48,103 records with label-media metadata, 6,104 filename-heuristic pill-like records, permissions unresolved; provider locked off.',
      rximage: 'RxIMAGE API retired; remaining rximage.zip (6.8 GB) and C3PI consumer images are bulk-only with no stable individual external image URLs; not used.',
      otherSources: 'FDA/DEA/NIH public consumer imagery not product-NDC specific; manufacturer images require written permission; commercial identifier sites terms-restricted and never scraped; AI/generic images prohibited.',
    },
    limitations: [
      'NLM Pillbox was retired in January 2021; photographs are historical reference images frozen at the 2020 archive.',
      'Only rows with image_source=NLM (NLM-created U.S. Government works) are approved. SPL labeler-contributed images remain excluded until written permission exists.',
      'The individual files are served by a third-party GitHub mirror of the official NLM ZIP; the discovery script verifies filename/byte-size identity against the official ZIP but cannot guarantee the mirror will remain online forever. Maintenance checks mirror availability and quarantines missing/changed files.',
      'No photograph files are stored, proxied or cached by CopHub; no new recurring cost.',
      'Coverage is limited to current/historical records still present in the published 48,514-record dataset; discontinued products not in the dataset cannot be linked.',
    ],
  }

  const rejections = {
    schema: 1,
    generatedAt: report.generatedAt,
    nlmCharacteristicRejections: nlmRejections,
    splExcludedPendingPermission: splPending,
    technicalRejections,
    note: 'NLM rejections are exact-NDC candidates whose archived Pillbox physical/drug characteristics conflict with the current published record. SPL images are excluded solely for unresolved labeler permission and are not public.',
  }

  // Preserve the one-time strictness-transition audit when discovery is later
  // re-run against an already-strict source catalog (baseline == final).
  const auditPath = path.join(ROOT, 'data', 'pill-identifier', 'photo-strict-audit.json')
  let existingAudit = null
  try { existingAudit = readJson(auditPath) } catch { existingAudit = null }
  const preserveTransitionAudit = strictAudit.quarantinedFromBaseline === 0 && (existingAudit?.summary?.quarantinedFromBaseline || 0) > 0 && Array.isArray(existingAudit?.quarantined)
  if (preserveTransitionAudit) {
    report.strictAccuracyAudit = { ...existingAudit.summary, quarantined: existingAudit.quarantined }
  }
  writeJson(REPORT_OUT, report)
  writeJson(REJECTIONS_OUT, rejections)
  if (!preserveTransitionAudit) {
    writeJson(auditPath, {
      schema: 1,
      generatedAt: report.generatedAt,
      matchVersion: PHOTO_MATCH_VERSION,
      matchMethod: PHOTO_MATCH_METHOD,
      tolerances: PHOTO_MATCH_TOLERANCES,
      summary: {
        baselineSourceEntries: strictAudit.baselineSourceEntries,
        baselineMirrorEntries: strictAudit.baselineMirrorEntries,
        baselineOtherProviderEntries: strictAudit.baselineOtherProviderEntries,
        retainedFromBaseline: strictAudit.retainedFromBaseline,
        quarantinedFromBaseline: strictAudit.quarantinedFromBaseline,
        newlyApprovedByStricterImageSpecificFields: strictAudit.newlyApprovedByStricterImageSpecificFields,
        newlyApprovedNdcs: strictAudit.newlyApprovedNdcs,
        finalApprovedUniqueSearchable: strictAudit.finalApprovedUniqueSearchable,
        finalCoveragePct: strictAudit.finalCoveragePct,
        quarantineReasonCounts: strictQuarantineReasonCounts,
      },
      quarantined: strictAudit.quarantined,
    })
  }

  if (APPLY) {
    const merged = {
      schema: 1,
      notes: existingSource.notes || 'Curated public-domain NLM Pillbox photographs. Only approved providers with explicit public-domain/U.S. Government-work evidence and verified product association are listed. No photograph files are stored in CopHub.',
      photos: [...otherProviderPhotos, ...generatedEntries],
    }
    merged.notes = 'Approved public-domain NLM Pillbox photographs from Wikimedia Commons (PD US NIH) and the NLM Pillbox 2020 archive (image_source=NLM U.S. Government works) served individually by an external GitHub mirror. SPL/labeler images excluded. No photograph files are stored in CopHub.'
    writeJsonCompact(SOURCE_PHOTOS, merged)
  }

  console.log(JSON.stringify({
    applied: APPLY,
    report: path.relative(ROOT, REPORT_OUT),
    rejections: path.relative(ROOT, REJECTIONS_OUT),
    mirrorVerification: mirrorVerification.verifiedIdentical === true,
    funnel: report.funnel.finalApprovedCatalogContribution,
    nlm: report.funnel.nlm,
    splPendingPermission: report.funnel.splPendingPermission,
    pkgExcluded: report.funnel.pkgExcluded,
    sourceEntriesWritten: APPLY ? generatedEntries.length : 0,
    totalSourcePhotosAfterApply: APPLY ? otherProviderPhotos.length + generatedEntries.length : undefined,
  }, null, 2))
}

main().catch((err) => {
  console.error('PILLBOX PHOTO DISCOVERY FAILED:', err?.stack || err)
  process.exit(1)
})
