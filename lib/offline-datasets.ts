// Safe, environment-scoped offline dataset storage helpers.
// Supports selective chapter/agency caches and complete corpus downloads,
// staging files before swapping so interrupted downloads preserve prior data.
import { APP_ENV } from './app-env'

export const KSA_OFFLINE_CACHE = `ksa-full-${APP_ENV}-v1`
export const KAR_OFFLINE_CACHE = `kar-full-${APP_ENV}-v1`

export type KsaChapterEntry = { chapter: string; file: string; records: number; active: number; repealed: number; bytes: number }
export type KarAgencyEntry = { id: string; name: string; file: string; records: number; effective: number; bytes: number }
export type KsaManifest = { counts?: { active?: number; repealed?: number; metadataRecords?: number }; chapters: KsaChapterEntry[]; metaFile?: string; metaBytes?: number; bytes?: number; version?: string }
export type KarManifest = { counts?: { agencies?: number; policies?: number; effective?: number; inactive?: number }; agencies: KarAgencyEntry[]; metaFile?: string; metaBytes?: number; bytes?: number; version?: string }

export type DatasetProgress = { kind: 'ksa' | 'kar'; label: string; done: number; total: number; phase?: 'copy' | 'download' | 'swap' }

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-cache' })
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`)
  return res.json() as Promise<T>
}

export function loadKsaManifest(): Promise<KsaManifest> {
  return fetchJson<KsaManifest>(new URL('./ksa-full/manifest.json', document.baseURI).href)
}
export function loadKarManifest(): Promise<KarManifest> {
  return fetchJson<KarManifest>(new URL('./kar-full/manifest.json', document.baseURI).href)
}

async function cacheHas(name: string): Promise<boolean> {
  if (typeof caches === 'undefined') return false
  try { return await caches.has(name) } catch { return false }
}

export async function getCachedKsaChapters(): Promise<Set<string>> {
  const out = new Set<string>()
  if (!(await cacheHas(KSA_OFFLINE_CACHE))) return out
  try {
    const cache = await caches.open(KSA_OFFLINE_CACHE)
    for (const req of await cache.keys()) {
      const m = req.url.match(/\/ksa-full\/ch([^/]+)\.json\.gz$/)
      if (m) out.add(decodeURIComponent(m[1]))
    }
  } catch {}
  return out
}

export async function getCachedKarAgencies(): Promise<Set<string>> {
  const out = new Set<string>()
  if (!(await cacheHas(KAR_OFFLINE_CACHE))) return out
  try {
    const cache = await caches.open(KAR_OFFLINE_CACHE)
    for (const req of await cache.keys()) {
      const m = req.url.match(/\/kar-full\/agency-([^/]+)\.json\.gz$/)
      if (m) out.add(decodeURIComponent(m[1]))
    }
  } catch {}
  return out
}

export async function datasetStorageEstimate(requiredBytes: number): Promise<{ usageMB: number; quotaMB: number; requiredMB: number; fits: boolean; persistent: boolean }> {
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

async function cacheEntriesBytes(name: string): Promise<number> {
  if (!(await cacheHas(name))) return 0
  let bytes = 0
  try {
    const cache = await caches.open(name)
    for (const req of await cache.keys()) {
      const res = await cache.match(req)
      const n = Number(res?.headers.get('X-Dataset-Bytes') ?? 0)
      bytes += Number.isFinite(n) ? n : 0
    }
  } catch {}
  return bytes
}

async function downloadToDatasetCache(opts: {
  kind: 'ksa' | 'kar'
  cacheName: string
  baseUrl: string
  files: string[]
  selectedBytes: number
  label: string
  onProgress?: (p: DatasetProgress) => void
}): Promise<{ files: number; bytes: number }> {
  const { kind, cacheName, baseUrl, files, selectedBytes, label, onProgress } = opts
  if (typeof caches === 'undefined') throw new Error('This browser does not support offline dataset storage.')
  const stagingName = `${cacheName}-staging`
  const urls = files.map((f) => baseUrl + f)
  const urlSet = new Set(urls)
  const existing = await cacheEntriesBytes(cacheName)
  const estimate = await datasetStorageEstimate(selectedBytes + Math.min(existing, selectedBytes))
  if (!estimate.fits) {
    throw new Error(`Not enough device storage: need about ${estimate.requiredMB.toFixed(1)} MB plus headroom; ${estimate.usageMB.toFixed(1)} MB used of ${estimate.quotaMB.toFixed(1)} MB. Free space or remove another offline dataset.`)
  }
  await caches.delete(stagingName)
  const staging = await caches.open(stagingName)
  try {
    // Preserve any chapters/agencies already downloaded offline while adding
    // or refreshing the selected subset.
    let copied = 0
    if (await cacheHas(cacheName)) {
      const active = await caches.open(cacheName)
      const keys = await active.keys()
      onProgress?.({ kind, label: `Preparing existing offline ${kind === 'ksa' ? 'chapters' : 'agencies'}…`, done: 0, total: keys.length, phase: 'copy' })
      for (const req of keys) {
        if (urlSet.has(req.url)) continue
        const res = await active.match(req)
        if (res) { await staging.put(req, res.clone()); copied++ }
        onProgress?.({ kind, label: `Preparing existing offline ${kind === 'ksa' ? 'chapters' : 'agencies'}…`, done: copied, total: keys.length, phase: 'copy' })
      }
    }
    let done = 0
    let cursor = 0
    onProgress?.({ kind, label: `Downloading ${files.length} ${kind === 'ksa' ? 'chapter' : 'agency'} files…`, done: 0, total: files.length, phase: 'download' })
    await Promise.all(Array.from({ length: 5 }, async () => {
      while (true) {
        const i = cursor++
        if (i >= files.length) break
        const res = await fetch(baseUrl + files[i], { cache: 'no-cache' })
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${files[i]}`)
        const buf = await res.arrayBuffer()
        const headers: Record<string, string> = {
          'Content-Type': files[i].endsWith('.gz') ? 'application/gzip' : 'application/json',
          'X-Dataset-Bytes': String(buf.byteLength),
        }
        await staging.put(baseUrl + files[i], new Response(buf, { headers }))
        done++
        onProgress?.({ kind, label: `Downloading ${kind === 'ksa' ? 'chapters' : 'agencies'}…`, done, total: files.length, phase: 'download' })
      }
    }))
    onProgress?.({ kind, label: 'Finalizing offline dataset…', done: 0, total: 1, phase: 'swap' })
    await caches.delete(cacheName)
    const active = await caches.open(cacheName)
    const stagedKeys = await staging.keys()
    let bytes = 0
    for (const req of stagedKeys) {
      const res = await staging.match(req)
      if (res) {
        await active.put(req, res.clone())
        bytes += Number(res.headers.get('X-Dataset-Bytes') ?? 0) || 0
      }
    }
    await caches.delete(stagingName)
    onProgress?.({ kind, label: 'Offline dataset ready.', done: 1, total: 1, phase: 'swap' })
    return { files: files.length, bytes }
  } catch (err) {
    await caches.delete(stagingName).catch(() => undefined)
    throw new Error(`Download interrupted: ${(err as Error)?.message || 'network error'}. Existing offline data was preserved; retry when online.`)
  }
}

export async function downloadKsaSelection(selection: 'all' | string[], onProgress?: (p: DatasetProgress) => void): Promise<{ files: number; bytes: number; chapters: number }> {
  const manifest = await loadKsaManifest()
  const all = manifest.chapters ?? []
  const chosen = selection === 'all' ? all : all.filter((c) => selection.includes(c.chapter))
  if (!chosen.length) throw new Error('No K.S.A. chapters are enabled or selected for offline download.')
  const files = ['manifest.json', manifest.metaFile || 'meta.json.gz', ...chosen.map((c) => c.file)]
  const selectedBytes = (manifest.metaBytes ?? 0) + chosen.reduce((n, c) => n + (c.bytes ?? 0), 0) + 100_000
  const baseUrl = new URL('./ksa-full/', document.baseURI).href
  const res = await downloadToDatasetCache({ kind: 'ksa', cacheName: KSA_OFFLINE_CACHE, baseUrl, files, selectedBytes, label: 'K.S.A. offline', onProgress })
  return { ...res, chapters: chosen.length }
}

export async function downloadKarSelection(selection: 'all' | string[], onProgress?: (p: DatasetProgress) => void): Promise<{ files: number; bytes: number; agencies: number }> {
  const manifest = await loadKarManifest()
  const all = manifest.agencies ?? []
  const chosen = selection === 'all' ? all : all.filter((a) => selection.includes(String(a.id)))
  if (!chosen.length) throw new Error('No K.A.R. agencies are enabled or selected for offline download.')
  const files = ['manifest.json', manifest.metaFile || 'meta.json.gz', ...chosen.map((a) => a.file)]
  const selectedBytes = (manifest.metaBytes ?? 0) + chosen.reduce((n, a) => n + (a.bytes ?? 0), 0) + 100_000
  const baseUrl = new URL('./kar-full/', document.baseURI).href
  const res = await downloadToDatasetCache({ kind: 'kar', cacheName: KAR_OFFLINE_CACHE, baseUrl, files, selectedBytes, label: 'K.A.R. offline', onProgress })
  return { ...res, agencies: chosen.length }
}

export async function removeKsaOffline(): Promise<void> {
  if (typeof caches === 'undefined') return
  await caches.delete(KSA_OFFLINE_CACHE).catch(() => undefined)
  await caches.delete(`${KSA_OFFLINE_CACHE}-staging`).catch(() => undefined)
}
export async function removeKarOffline(): Promise<void> {
  if (typeof caches === 'undefined') return
  await caches.delete(KAR_OFFLINE_CACHE).catch(() => undefined)
  await caches.delete(`${KAR_OFFLINE_CACHE}-staging`).catch(() => undefined)
}
