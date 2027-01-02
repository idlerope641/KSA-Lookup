// Maintain online-only pill photograph metadata against the published Pill
// Identifier dataset. No photograph files are downloaded or stored. Remote
// Commons metadata checks are throttled, incremental (default due: 168 hours),
// cached, and preserve previously verified metadata on temporary outages.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import { buildPublicCatalog } from '../../../lib/pill/photos-catalog.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const SOURCE_INDEX = path.join(ROOT, 'public', 'pill-identifier', 'search-index.json')
const MANIFEST = path.join(ROOT, 'public', 'pill-identifier', 'manifest.json')
const SOURCE_PHOTOS = path.join(ROOT, 'data', 'pill-identifier', 'photo-catalog-source.json')
const SOURCE_ASSOCIATIONS = path.join(ROOT, 'data', 'pill-identifier', 'photo-repackaged-associations.json')
const SOURCE_EXACT_DUPLICATE_ASSOCIATIONS = path.join(ROOT, 'data', 'pill-identifier', 'photo-spl-duplicate-associations.json')
const SOURCE_ARCHIVE = path.join(ROOT, 'data', 'pill-identifier', 'photo-archive-source.json')
const HASH_MANIFEST = path.join(ROOT, 'data', 'pill-identifier', 'pillbox-archive-hashes.json')
const OUT_CATALOG = path.join(ROOT, 'public', 'pill-identifier', 'photos', 'catalog.json')
const MAINTENANCE = path.join(ROOT, 'data', 'pill-identifier', 'photo-maintenance.json')
const REMOTE_DUE_MS = Number(process.env.PILL_PHOTO_REMOTE_DUE_HOURS || '168') * 3600 * 1000
const CHECK_REMOTE = args.includes('--check-remote') || args.includes('--force-remote')
const FORCE_REMOTE = args.includes('--force-remote')
const USER_AGENT = 'CopHub-Pill-Photo-Metadata/1.0 (https://beta.cophub.app; support@cophub.app)'
const GITHUB_TREE_URL = 'https://api.github.com/repos/usarid/nlm-pillbox-images/git/trees/e7e723f541bb967a85e056237907ca68151d5269?recursive=1'

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
function atomicWrite(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, file)
}
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function fetchCommonsMetadata(title) {
  const params = new URLSearchParams({
    action: 'query', titles: title, prop: 'imageinfo', iiprop: 'url|extmetadata|size', format: 'json', maxlag: '5',
  })
  const url = `https://commons.wikimedia.org/w/api.php?${params.toString()}`
  let lastError = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(2000 * attempt)
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 15000)
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (!res.ok) { lastError = `HTTP ${res.status}`; continue }
      const json = await res.json()
      if (json.error) { lastError = String(json.error.code || json.error.info || 'api_error'); continue }
      const pages = Object.values(json.query?.pages || {})
      if (!pages.length) return { error: 'empty_response' }
      const page = pages[0]
      if (page.missing !== undefined) return { removed: true }
      const ii = page.imageinfo?.[0]
      if (!ii) return { error: 'missing_imageinfo' }
      const m = ii.extmetadata || {}
      return {
        metadata: {
          title: page.title,
          url: String(ii.url || '').split('?')[0],
          pageUrl: String(ii.descriptionurl || ''),
          bytes: ii.size,
          width: ii.width,
          height: ii.height,
          mime: ii.mime,
          license: m.LicenseShortName?.value ?? '',
          licenseCode: m.License?.value ?? '',
          usageTerms: m.UsageTerms?.value ?? '',
          copyrighted: m.Copyrighted?.value ?? '',
          artist: m.Artist?.value ?? '',
          credit: m.Credit?.value ?? '',
        },
      }
    } catch (err) {
      lastError = err?.message || 'network_error'
    }
  }
  return { error: lastError || 'unavailable' }
}

function mirrorImageFile(url) {
  try {
    const parsed = new URL(String(url || ''))
    if (parsed.hostname !== 'raw.githubusercontent.com' && parsed.hostname !== 'github.com') return null
    const file = decodeURIComponent(parsed.pathname.split('/').pop() || '')
    return /^[A-Za-z0-9._+()\-]+\.jpg$/.test(file) ? file : null
  } catch { return null }
}

async function fetchMirrorRawHash(url) {
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 20000)
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg' }, signal: ctrl.signal })
    clearTimeout(timer)
    if (res.status === 404 || res.status === 410) return { removed: true, status: res.status }
    if (!res.ok) return { error: `HTTP ${res.status}`, status: res.status }
    const bytes = Buffer.from(await res.arrayBuffer())
    return { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length }
  } catch (err) {
    return { error: err?.message || 'network_error' }
  }
}

async function fetchGithubMirrorTree() {
  let lastError = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(2000 * attempt)
    try {
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 30000)
      const res = await fetch(GITHUB_TREE_URL, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/vnd.github+json' },
        signal: ctrl.signal,
      })
      clearTimeout(timer)
      if (!res.ok) { lastError = `HTTP ${res.status}`; continue }
      const json = await res.json()
      if (!Array.isArray(json.tree)) { lastError = 'missing_tree'; continue }
      return json
    } catch (err) { lastError = err?.message || 'network_error' }
  }
  throw new Error(lastError || 'github_tree_unavailable')
}

function semanticCatalog(catalog) {
  if (!catalog) return ''
  return JSON.stringify({
    photos: (catalog.photos || []).map((p) => ({ ...p, verifiedAt: '' })),
    associations: (catalog.associations || []).map((a) => ({ ...a, verifiedAt: '' })),
    stats: catalog.stats || {},
    providers: catalog.providers || [],
    disclaimer: catalog.disclaimer || '',
  })
}

async function main() {
  for (const [p, label] of [[SOURCE_INDEX, 'published pill dataset'], [MANIFEST, 'published manifest'], [SOURCE_PHOTOS, 'photo catalog source metadata']]) {
    if (!fs.existsSync(p)) throw new Error(`Missing ${label}: ${path.relative(ROOT, p)}`)
  }
  const manifest = readJson(MANIFEST)
  const records = decodeIndex(readJson(SOURCE_INDEX))
  const source = readJson(SOURCE_PHOTOS)
  const archiveSource = fs.existsSync(SOURCE_ARCHIVE) ? readJson(SOURCE_ARCHIVE) : null
  const repackAssociationsSource = fs.existsSync(SOURCE_ASSOCIATIONS) ? readJson(SOURCE_ASSOCIATIONS) : null
  const exactDuplicateAssociationsSource = fs.existsSync(SOURCE_EXACT_DUPLICATE_ASSOCIATIONS) ? readJson(SOURCE_EXACT_DUPLICATE_ASSOCIATIONS) : null
  const associationsSource = {
    associations: [
      ...(Array.isArray(repackAssociationsSource?.associations) ? repackAssociationsSource.associations : []),
      ...(Array.isArray(exactDuplicateAssociationsSource?.associations) ? exactDuplicateAssociationsSource.associations : []),
    ],
  }
  const previousCatalog = fs.existsSync(OUT_CATALOG) ? readJson(OUT_CATALOG) : null
  const previousMaintenance = fs.existsSync(MAINTENANCE) ? readJson(MAINTENANCE) : null
  const now = new Date().toISOString()
  const directSourcePhotos = Array.isArray(source?.photos) ? source.photos : []
  const archiveSourcePhotos = Array.isArray(archiveSource?.photos) ? archiveSource.photos : []
  const sourcePhotos = [...directSourcePhotos, ...archiveSourcePhotos.filter((p) => !directSourcePhotos.some((d) => d.id === p.id || d.productNdc === p.productNdc))]

  const archiveHashes = fs.existsSync(HASH_MANIFEST) ? readJson(HASH_MANIFEST) : null
  if (!archiveHashes?.files || archiveHashes.count !== Object.keys(archiveHashes.files).length) throw new Error(`Archive hash manifest missing or malformed: ${path.relative(ROOT, HASH_MANIFEST)}`)
  const archiveByName = new Map(Object.entries(archiveHashes.files))
  let remoteResults = null
  let remoteCheck = { performed: false, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: previousMaintenance?.lastRemoteCheckAt || null, reason: 'not_due', results: {}, hashSample: null }
  const lastRemoteMs = previousMaintenance?.lastRemoteCheckAt ? Date.parse(previousMaintenance.lastRemoteCheckAt) : 0
  const due = FORCE_REMOTE || !lastRemoteMs || (Date.now() - lastRemoteMs) >= REMOTE_DUE_MS
  const remotePerformedNow = CHECK_REMOTE && due
  if (CHECK_REMOTE && due) {
    remoteResults = {}
    remoteCheck = { performed: true, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: now, reason: 'due', results: {}, hashSample: null }
    const titles = [...new Set(sourcePhotos.filter((p) => p.provider === 'wikimedia_nlm').map((p) => p.sourceTitle).filter(Boolean))]
    for (let i = 0; i < titles.length; i++) {
      if (i) await sleep(1250) // respectful spacing: ~1 metadata request/second, no image downloads
      const result = await fetchCommonsMetadata(titles[i])
      for (const p of sourcePhotos.filter((x) => x.provider === 'wikimedia_nlm' && x.sourceTitle === titles[i])) {
        remoteResults[p.id] = result
        remoteCheck.results[p.id] = result.error ? { status: 'outage_preserved', error: result.error } : result.removed ? { status: 'removed', removed: true } : { status: 'ok', license: result.metadata?.license || '', url: result.metadata?.url || '' }
      }
    }
    const mirrorPhotos = sourcePhotos.filter((p) => p.provider === 'github_nlm_pillbox')
    if (mirrorPhotos.length) {
      let tree = null
      let treeError = ''
      try { tree = await fetchGithubMirrorTree() } catch (err) { treeError = err?.message || 'github_tree_unavailable' }
      if (!tree) {
        for (const p of mirrorPhotos) {
          const result = { error: `github_mirror_tree_unavailable:${treeError}` }
          remoteResults[p.id] = result
          remoteCheck.results[p.id] = { status: 'outage_preserved', error: result.error }
        }
      } else {
        const byName = new Map(tree.tree
          .filter((x) => x.type === 'blob' && /^images\/[^/]+\.jpg$/.test(x.path))
          .map((x) => [x.path.slice('images/'.length), { size: x.size, sha: x.sha }]))
        for (const p of mirrorPhotos) {
          const viewFiles = (Array.isArray(p.views) ? p.views : []).map((v) => ({
            file: mirrorImageFile(v?.url || v?.pageUrl),
            bytes: Number.isFinite(v?.bytes) ? v.bytes : null,
          })).filter((x) => x.file)
          if (!viewFiles.length && typeof p.sourceTitle === 'string' && p.sourceTitle.startsWith('images/')) {
            const file = p.sourceTitle.slice('images/'.length)
            if (/^[A-Za-z0-9._+()\-]+\.jpg$/.test(file)) viewFiles.push({ file, bytes: null })
          }
          if (!viewFiles.length) {
            const result = { error: 'mirror_path_missing' }
            remoteResults[p.id] = result
            remoteCheck.results[p.id] = { status: 'outage_preserved', error: result.error }
            continue
          }
          let missing = null
          let changed = null
          for (const view of viewFiles) {
            const entry = byName.get(view.file)
            const expected = archiveByName.get(view.file)
            if (entry === undefined) { missing = view.file; break }
            if (view.bytes != null && entry.size !== view.bytes) { changed = view.file; break }
            if (!expected) { changed = view.file; break }
            if (expected.size !== entry.size || expected.gitSha1 !== entry.sha) { changed = view.file; break }
          }
          if (missing) {
            remoteResults[p.id] = { removed: true }
            remoteCheck.results[p.id] = { status: 'removed', file: missing }
          } else if (changed) {
            remoteResults[p.id] = { changed: true }
            remoteCheck.results[p.id] = { status: 'changed', file: changed }
          } else {
            remoteResults[p.id] = { metadata: {} }
            remoteCheck.results[p.id] = { status: 'ok', files: viewFiles.length, contentSha1Verified: true }
          }
        }
        // Incremental raw-byte verification: a small deterministic rotating
        // sample is fetched into memory only (never stored) and hashed against
        // the official archive manifest. Avoids recurring bulk downloads.
        const sampleCount = Math.max(0, Number(process.env.PILL_PHOTO_HASH_SAMPLE || '8'))
        if (sampleCount > 0 && mirrorPhotos.length) {
          const sorted = [...mirrorPhotos].sort((a, b) => String(a.id).localeCompare(String(b.id)))
          const week = Math.floor(Date.now() / (7 * 86400000))
          const selected = []
          const step = Math.max(1, Math.floor(sorted.length / sampleCount))
          const seen = new Set()
          for (let i = 0; i < sampleCount; i++) {
            const idx = (week * 17 + i * step) % sorted.length
            const p = sorted[idx]
            if (!p || seen.has(p.id)) continue
            seen.add(p.id)
            selected.push(p)
          }
          let verified = 0
          let mismatches = 0
          let outages = 0
          for (const p of selected) {
            const firstView = Array.isArray(p.views) ? p.views[0] : null
            const file = mirrorImageFile(firstView?.url || firstView?.pageUrl)
            const expected = file ? archiveByName.get(file) : null
            if (!file || !expected || !firstView?.url) { outages++; continue }
            const result = await fetchMirrorRawHash(firstView.url)
            if (result.removed) {
              remoteResults[p.id] = { removed: true }
              remoteCheck.results[p.id] = { status: 'removed', file }
              mismatches++
              continue
            }
            if (result.error) { outages++; continue }
            if (result.sha256 === expected.sha256 && result.bytes === expected.size) {
              verified++
              remoteCheck.results[p.id] = { ...(remoteCheck.results[p.id] || { status: 'ok' }), rawSha256Verified: true }
            } else {
              mismatches++
              remoteResults[p.id] = { changed: true }
              remoteCheck.results[p.id] = { status: 'changed', file, rawSha256Verified: false }
            }
            await sleep(250)
          }
          remoteCheck.hashSample = { requested: sampleCount, selected: selected.length, rawSha256Verified: verified, mismatches, outages, manifestVerifiedAt: archiveHashes.verifiedAt || null }
        }
      }
    }
  } else if (CHECK_REMOTE && !due) {
    // Preserve the last remote verification record unchanged while not due.
    remoteCheck = previousMaintenance?.remoteCheck && typeof previousMaintenance.remoteCheck === 'object'
      ? previousMaintenance.remoteCheck
      : { performed: false, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: previousMaintenance?.lastRemoteCheckAt || null, reason: 'not_due', results: {} }
  }

  const built = buildPublicCatalog({ records, manifest, sourcePhotos, associationsSource, previousCatalog, remoteResults, now })
  let catalog = built.catalog
  // Public admin-only review metadata for quarantined/rejected candidates.
  const REPACK_REPORT = path.join(ROOT, 'data', 'pill-identifier', 'photo-repackaging-report.json')
  const QUARANTINE_OUT = path.join(ROOT, 'public', 'pill-identifier', 'photos', 'quarantine.json')
  const repackReport = fs.existsSync(REPACK_REPORT) ? readJson(REPACK_REPORT) : null
  const quarantineItems = [
    ...built.quarantined.map((q) => ({ id: q.id, productNdc: q.productNdc, reason: q.reason })),
    ...(Array.isArray(repackReport?.quarantined) ? repackReport.quarantined : []),
    ...(Array.isArray(repackReport?.rejections) ? repackReport.rejections : []),
  ].slice(0, 20000)
  const quarantineText = JSON.stringify({ schema: 1, generatedAt: now, items: quarantineItems }) + '\n'
  if (!fs.existsSync(QUARANTINE_OUT) || fs.readFileSync(QUARANTINE_OUT, 'utf8') !== quarantineText) atomicWrite(QUARANTINE_OUT, quarantineText)
  // Public catalog is a generated browser-consumed artifact; keep it compact
  // (gzip/brotli still applies at the edge) while source metadata and reports
  // remain readable JSON.
  let catalogText = JSON.stringify(catalog) + '\n'

  // Preserve unchanged timestamps on no-op maintenance runs so sync workflows do
  // not commit daily when nothing materially changed.
  const unchanged = previousCatalog && semanticCatalog(previousCatalog) === semanticCatalog(catalog)
  const remoteUpdated = remotePerformedNow && Object.values(remoteCheck.results || {}).some((r) => r.status === 'ok')
  if (unchanged && !remoteUpdated && previousCatalog) {
    catalog = previousCatalog
    catalogText = JSON.stringify(catalog) + '\n'
  }

  const previousText = fs.existsSync(OUT_CATALOG) ? fs.readFileSync(OUT_CATALOG, 'utf8') : null
  const catalogChanged = previousText !== catalogText
  if (catalogChanged) atomicWrite(OUT_CATALOG, catalogText)
  const catalogBytes = Buffer.byteLength(catalogText)
  const stat = { ...catalog.stats, catalogMetadataBytes: catalogBytes, catalogMetadataSha256: sha256(catalogText) }
  const maintenance = {
    schema: 1,
    checkedAt: unchanged && !remoteUpdated && previousMaintenance?.checkedAt ? previousMaintenance.checkedAt : now,
    catalogChanged,
    lastRemoteCheckAt: remotePerformedNow ? now : (previousMaintenance?.lastRemoteCheckAt || null),
    remoteCheck,
    sourcePhotos: sourcePhotos.length,
    activePhotos: catalog.photos.length,
    activeAssociations: Array.isArray(catalog.associations) ? catalog.associations.length : 0,
    quarantined: built.quarantined,
    dataVersion: manifest.version,
    recordsWithApprovedPhotograph: catalog.stats.recordsWithApprovedVerifiedPhotograph,
    coveragePctOfSearchableRecords: catalog.stats.coveragePctOfSearchableRecords,
    estimatedAveragePhotoBytes: catalog.stats.averagePhotoBytes,
    photoFilesStored: 0,
    catalogMetadataBytes: catalogBytes,
    catalogMetadataSha256: sha256(catalogText),
    stats: stat,
    note: 'Metadata-only maintenance. Photograph files are never downloaded or stored by CopHub; approved images load directly from the external provider on explicit user action.',
  }
  atomicWrite(MAINTENANCE, JSON.stringify(maintenance, null, 2) + '\n')
  console.log(JSON.stringify({
    catalogChanged, activePhotos: catalog.photos.length, activeAssociations: Array.isArray(catalog.associations) ? catalog.associations.length : 0, quarantined: built.quarantined.length,
    recordsWithApprovedPhotograph: catalog.stats.recordsWithApprovedVerifiedPhotograph,
    coveragePctOfSearchableRecords: catalog.stats.coveragePctOfSearchableRecords,
    approvedPhotoReferences: catalog.stats.approvedPhotoReferences,
    approvedPhotoViews: catalog.stats.approvedPhotoViews,
    quarantineReasons: built.quarantined.map((q) => `${q.id}:${q.reason}`),
    remoteCheckPerformed: remoteCheck.performed,
    remoteResults: remoteCheck.results,
    catalogMetadataBytes: catalogBytes,
    averagePhotoBytes: catalog.stats.averagePhotoBytes,
    catalogMetadataSha256: maintenance.catalogMetadataSha256,
  }, null, 2))
}

main().catch((err) => { console.error('PILL PHOTO MAINTENANCE FAILED (existing published catalog left unchanged):', err?.message || err); process.exit(1) })
