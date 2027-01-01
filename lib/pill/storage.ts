// Isolated Pill Identifier dataset loading and optional offline storage.
// Times out and 20 MB drug reference data stay in their own environment-scoped
// Cache Storage namespace; legal databases, citations and shell caches are never
// read, replaced or deleted here.
import { APP_ENV } from '../app-env'

export const PILL_CACHE_PREFIX = `cophub-pill-${APP_ENV}-v1`
export const PILL_OFFLINE_KEY = `cophub.pill.offline.${APP_ENV}`

export type PillManifest = {
  schema: number
  app: string
  feature: string
  version: string
  updatedAt: string
  lastSuccessfulSync: string
  data: { file: string; url: string; bytes: number; gzipBytes: number; sha256: string }
  counts: {
    totalRecords: number; currentRecords: number; historicalRecords: number; searchablePillRecords: number
    uniqueImprints: number; uniquePhysicalAppearances: number; duplicateNdcs: number
    recordsWithConflicts: number; totalUnresolvedConflicts: number; resolvedSourceVariances: number
    federalVerified: number; kansasVerified: number; kansasStateOnly: number
  }
  coverage: Record<string, { count: number; pct: number }>
  sources?: { upstreamSyncGeneratedAt?: string; upstreamSyncDate?: string; upstreamRunId?: string; openFdaExportDate?: string; controlledIssueDate?: string }
  attribution?: string
  limitations?: string[]
}

export type PillOfflinePointer = {
  version: string
  cacheName: string
  bytes: number
  sha256: string
  updatedAt: string
  savedAt: string
  counts?: PillManifest['counts']
}

export type PillIndexPayload = { schema: number; dictionary?: string[]; records: unknown[] }
export type PillLoadResult = {
  index: PillIndexPayload
  manifest: PillManifest
  source: 'online' | 'offline'
}

const DATA_URL = () => new URL('./pill-identifier/search-index.json', document.baseURI).href
const MANIFEST_URL = () => new URL('./pill-identifier/manifest.json', document.baseURI).href

function validSha(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value)
}

export function validatePillManifest(raw: unknown): PillManifest {
  if (!raw || typeof raw !== 'object') throw new Error('Pill database manifest is missing.')
  const m = raw as Partial<PillManifest>
  if (m.schema !== 1 || m.app !== 'CopHub' || m.feature !== 'pill-identifier') throw new Error('Pill database manifest identity is invalid.')
  if (typeof m.version !== 'string' || !/^[a-f0-9]{8,32}$/i.test(m.version)) throw new Error('Pill database manifest version is invalid.')
  if (!m.data || typeof m.data.url !== 'string' || !Number.isFinite(m.data.bytes) || m.data.bytes <= 0 || !validSha(m.data.sha256)) throw new Error('Pill database manifest data entry is invalid.')
  if (m.data.url.startsWith('http') || m.data.url.includes('..') || m.data.url.includes('\\')) throw new Error('Pill database manifest data URL must be a safe same-origin path.')
  if (!m.counts || !Number.isFinite(m.counts.totalRecords) || m.counts.totalRecords < 1) throw new Error('Pill database manifest counts are invalid.')
  return m as PillManifest
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function bytesLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1048576).toFixed(2)} MB`
}

export function loadOfflinePointer(): PillOfflinePointer | null {
  try {
    const raw = localStorage.getItem(PILL_OFFLINE_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Partial<PillOfflinePointer>
    if (!p || typeof p.cacheName !== 'string' || !p.cacheName.startsWith(PILL_CACHE_PREFIX) || typeof p.version !== 'string' || !validSha(p.sha256) || !Number.isFinite(p.bytes)) return null
    return p as PillOfflinePointer
  } catch { return null }
}

function saveOfflinePointer(p: PillOfflinePointer) {
  try { localStorage.setItem(PILL_OFFLINE_KEY, JSON.stringify(p)) } catch {}
}
function clearOfflinePointer() {
  try { localStorage.removeItem(PILL_OFFLINE_KEY) } catch {}
}

export async function fetchPillManifest(): Promise<PillManifest> {
  const res = await fetch(MANIFEST_URL(), { cache: 'no-store' })
  if (!res.ok) throw new Error(`Pill database manifest unavailable (HTTP ${res.status}).`)
  return validatePillManifest(await res.json())
}

export async function fetchOnlinePillDataset(upstream?: PillManifest | null): Promise<PillLoadResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Offline: no internet connection for the online pill database.')
  const manifest = upstream ?? await fetchPillManifest()
  const url = new URL(manifest.data.url, document.baseURI)
  url.searchParams.set('v', manifest.version)
  const res = await fetch(url.href)
  if (!res.ok) throw new Error(`Pill database file unavailable (HTTP ${res.status}).`)
  const buf = await res.arrayBuffer()
  if (buf.byteLength !== manifest.data.bytes) throw new Error(`Pill database size mismatch (${buf.byteLength} vs ${manifest.data.bytes}).`)
  const hash = await sha256Hex(buf)
  if (hash.toLowerCase() !== manifest.data.sha256.toLowerCase()) throw new Error('Pill database checksum mismatch. The data was not activated.')
  const parsed = JSON.parse(new TextDecoder().decode(buf)) as PillIndexPayload
  if (!parsed || !Array.isArray(parsed.records) || parsed.records.length !== manifest.counts.totalRecords) throw new Error('Pill database record count does not match its manifest.')
  return { index: parsed, manifest, source: 'online' }
}

export async function readOfflinePillDataset(pointer?: PillOfflinePointer | null): Promise<PillLoadResult> {
  const p = pointer ?? loadOfflinePointer()
  if (!p) throw new Error('No offline pill database is saved on this device.')
  if (typeof caches === 'undefined') throw new Error('This browser does not support offline storage.')
  const cache = await caches.open(p.cacheName)
  const hit = await cache.match(DATA_URL()) || await cache.match(MANIFEST_URL())
  if (!hit) throw new Error('The saved offline pill database is incomplete. Remove it and download it again while online.')
  const manifestHit = await cache.match(MANIFEST_URL())
  const manifestRes = manifestHit || hit
  const storedManifest = manifestRes.headers.get('X-Pill-Manifest')
  let manifest: PillManifest
  try {
    manifest = storedManifest ? validatePillManifest(JSON.parse(storedManifest)) : validatePillManifest(await manifestRes.clone().json())
  } catch {
    throw new Error('The saved offline pill database metadata is invalid. Remove it and download it again.')
  }
  const dataHit = await cache.match(DATA_URL())
  if (!dataHit) throw new Error('The saved offline pill database is incomplete. Remove it and download it again.')
  const buf = await dataHit.arrayBuffer()
  if (buf.byteLength !== p.bytes || buf.byteLength !== manifest.data.bytes) throw new Error('The saved offline pill database size is invalid. Remove it and download it again.')
  const hash = await sha256Hex(buf)
  if (hash.toLowerCase() !== p.sha256.toLowerCase() || hash.toLowerCase() !== manifest.data.sha256.toLowerCase()) throw new Error('The saved offline pill database failed its checksum verification. Remove it and download it again.')
  const parsed = JSON.parse(new TextDecoder().decode(buf)) as PillIndexPayload
  if (!parsed || !Array.isArray(parsed.records) || parsed.records.length !== manifest.counts.totalRecords) throw new Error('The saved offline pill database record count is invalid. Remove it and download it again.')
  return { index: parsed, manifest, source: 'offline' }
}

export async function pillStorageEstimate(requiredBytes: number): Promise<{ usageMB: number; quotaMB: number; requiredMB: number; fits: boolean; persistent: boolean }> {
  const requiredMB = requiredBytes / 1048576
  try {
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : {}
    const usage = est.usage ?? 0
    const quota = est.quota ?? 0
    const fits = !quota || usage + requiredBytes * 1.15 <= quota
    const persistent = navigator.storage?.persisted ? await navigator.storage.persisted().catch(() => false) : false
    return { usageMB: usage / 1048576, quotaMB: quota / 1048576, requiredMB, fits, persistent }
  } catch {
    return { usageMB: 0, quotaMB: 0, requiredMB, fits: true, persistent: false }
  }
}

export type PillDownloadProgress = { phase: 'checking' | 'downloading' | 'verifying' | 'finalizing' | 'complete'; received: number; total: number; percent: number }

async function deletePillCaches(except?: string) {
  if (typeof caches === 'undefined') return
  const keys = await caches.keys()
  await Promise.all(keys.filter((k) => k.startsWith(PILL_CACHE_PREFIX) && k !== except).map((k) => caches.delete(k).catch(() => false)))
}

export async function downloadPillOffline(manifest: PillManifest, opts: { signal?: AbortSignal; onProgress?: (p: PillDownloadProgress) => void } = {}): Promise<PillOfflinePointer> {
  if (typeof caches === 'undefined') throw new Error('This browser does not support offline pill database storage.')
  const { signal, onProgress } = opts
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Connect to the internet to download the offline pill database.')
  onProgress?.({ phase: 'checking', received: 0, total: manifest.data.bytes, percent: 0 })
  const fileBytes = manifest.data.bytes
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest)).byteLength
  const requiredBytes = fileBytes + manifestBytes + 16384
  const est = await pillStorageEstimate(requiredBytes)
  if (!est.fits) throw new Error(`Not enough device storage: need about ${bytesLabel(requiredBytes)} plus safety headroom; ${est.usageMB.toFixed(1)} MB used of ${est.quotaMB.toFixed(1)} MB available. Free space or remove the offline pill database/other offline data.`)
  const cacheName = `${PILL_CACHE_PREFIX}-${manifest.version}-${Date.now()}`
  const url = new URL(manifest.data.url, document.baseURI)
  url.searchParams.set('v', manifest.version)
  url.searchParams.set('download', String(Date.now()))
  let cache: Cache | null = null
  try {
    cache = await caches.open(cacheName)
    onProgress?.({ phase: 'downloading', received: 0, total: fileBytes, percent: 0 })
    const res = await fetch(url.href, { cache: 'no-store', signal })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const chunks: Uint8Array[] = []
    let received = 0
    if (res.body) {
      const reader = res.body.getReader()
      while (true) {
        if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError')
        const { done, value } = await reader.read()
        if (done) break
        if (value?.byteLength) {
          chunks.push(value)
          received += value.byteLength
          onProgress?.({ phase: 'downloading', received, total: fileBytes, percent: Math.min(99, Math.floor((received / fileBytes) * 100)) })
        }
      }
    } else {
      const b = new Uint8Array(await res.arrayBuffer())
      chunks.push(b); received = b.byteLength
    }
    const bytes = new Uint8Array(received)
    let offset = 0
    for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength }
    if (bytes.byteLength !== fileBytes) throw new Error(`Downloaded size ${bytes.byteLength} does not match manifest ${fileBytes}.`)
    onProgress?.({ phase: 'verifying', received, total: fileBytes, percent: 99 })
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    const hash = await sha256Hex(buf)
    if (hash.toLowerCase() !== manifest.data.sha256.toLowerCase()) throw new Error('Downloaded pill database failed SHA-256 validation.')
    // Verify JSON/schema before activation so a corrupted object can never replace valid data.
    let parsed: { records?: unknown[] }
    try { parsed = JSON.parse(new TextDecoder().decode(buf)) } catch { throw new Error('Downloaded pill database is not valid JSON.') }
    if (!Array.isArray(parsed.records) || parsed.records.length !== manifest.counts.totalRecords) throw new Error('Downloaded pill database record count does not match its manifest.')
    onProgress?.({ phase: 'finalizing', received, total: fileBytes, percent: 99 })
    const dataHeaders = { 'Content-Type': 'application/json', 'X-Pill-Bytes': String(fileBytes), 'X-Pill-Sha256': manifest.data.sha256, 'X-Pill-Version': manifest.version }
    const manifestHeaders = { 'Content-Type': 'application/json', 'X-Pill-Manifest': JSON.stringify(manifest) }
    await cache.put(DATA_URL(), new Response(buf, { headers: dataHeaders }))
    await cache.put(MANIFEST_URL(), new Response(JSON.stringify(manifest), { headers: manifestHeaders }))
    const pointer: PillOfflinePointer = { version: manifest.version, cacheName, bytes: fileBytes, sha256: manifest.data.sha256, updatedAt: manifest.updatedAt, savedAt: new Date().toISOString(), counts: manifest.counts }
    saveOfflinePointer(pointer)
    await deletePillCaches(cacheName)
    onProgress?.({ phase: 'complete', received, total: fileBytes, percent: 100 })
    return pointer
  } catch (err) {
    if (cache) await caches.delete(cacheName).catch(() => false)
    if ((err as Error)?.name === 'AbortError') throw new Error('Download cancelled. Any previously saved offline database was kept.')
    throw new Error(`Offline download failed: ${(err as Error)?.message || 'network error'}. Any previously saved offline database was kept.`)
  }
}

export async function removePillOffline(): Promise<void> {
  clearOfflinePointer()
  if (typeof caches === 'undefined') return
  await deletePillCaches()
}
