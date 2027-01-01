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
const OUT_CATALOG = path.join(ROOT, 'public', 'pill-identifier', 'photos', 'catalog.json')
const MAINTENANCE = path.join(ROOT, 'data', 'pill-identifier', 'photo-maintenance.json')
const REMOTE_DUE_MS = Number(process.env.PILL_PHOTO_REMOTE_DUE_HOURS || '168') * 3600 * 1000
const CHECK_REMOTE = args.includes('--check-remote') || args.includes('--force-remote')
const FORCE_REMOTE = args.includes('--force-remote')
const USER_AGENT = 'CopHub-Pill-Photo-Metadata/1.0 (https://beta.cophub.app; support@cophub.app)'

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

function semanticCatalog(catalog) {
  if (!catalog) return ''
  return JSON.stringify({
    photos: (catalog.photos || []).map((p) => ({ ...p, verifiedAt: '' })),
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
  const previousCatalog = fs.existsSync(OUT_CATALOG) ? readJson(OUT_CATALOG) : null
  const previousMaintenance = fs.existsSync(MAINTENANCE) ? readJson(MAINTENANCE) : null
  const now = new Date().toISOString()
  const sourcePhotos = Array.isArray(source?.photos) ? source.photos : []

  let remoteResults = null
  let remoteCheck = { performed: false, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: previousMaintenance?.lastRemoteCheckAt || null, reason: 'not_due', results: {} }
  const lastRemoteMs = previousMaintenance?.lastRemoteCheckAt ? Date.parse(previousMaintenance.lastRemoteCheckAt) : 0
  const due = FORCE_REMOTE || !lastRemoteMs || (Date.now() - lastRemoteMs) >= REMOTE_DUE_MS
  const remotePerformedNow = CHECK_REMOTE && due
  if (CHECK_REMOTE && due) {
    remoteResults = {}
    remoteCheck = { performed: true, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: now, reason: 'due', results: {} }
    const titles = [...new Set(sourcePhotos.map((p) => p.sourceTitle).filter(Boolean))]
    for (let i = 0; i < titles.length; i++) {
      if (i) await sleep(1250) // respectful spacing: ~1 metadata request/second, no image downloads
      const result = await fetchCommonsMetadata(titles[i])
      for (const p of sourcePhotos.filter((x) => x.sourceTitle === titles[i])) {
        remoteResults[p.id] = result
        remoteCheck.results[p.id] = result.error ? { status: 'outage_preserved', error: result.error } : result.removed ? { status: 'removed', removed: true } : { status: 'ok', license: result.metadata?.license || '', url: result.metadata?.url || '' }
      }
    }
  } else if (CHECK_REMOTE && !due) {
    // Preserve the last remote verification record unchanged while not due.
    remoteCheck = previousMaintenance?.remoteCheck && typeof previousMaintenance.remoteCheck === 'object'
      ? previousMaintenance.remoteCheck
      : { performed: false, dueAfterHours: Math.round(REMOTE_DUE_MS / 3600000), checkedAt: previousMaintenance?.lastRemoteCheckAt || null, reason: 'not_due', results: {} }
  }

  const built = buildPublicCatalog({ records, manifest, sourcePhotos, previousCatalog, remoteResults, now })
  let catalog = built.catalog
  let catalogText = JSON.stringify(catalog, null, 2) + '\n'

  // Preserve unchanged timestamps on no-op maintenance runs so sync workflows do
  // not commit daily when nothing materially changed.
  const unchanged = previousCatalog && semanticCatalog(previousCatalog) === semanticCatalog(catalog)
  const remoteUpdated = remotePerformedNow && Object.values(remoteCheck.results || {}).some((r) => r.status === 'ok')
  if (unchanged && !remoteUpdated && previousCatalog) {
    catalog = previousCatalog
    catalogText = JSON.stringify(catalog, null, 2) + '\n'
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
    catalogChanged, activePhotos: catalog.photos.length, quarantined: built.quarantined.length,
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
