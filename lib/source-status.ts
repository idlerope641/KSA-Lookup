// Per-source legal database status for the About section. The bundled file is
// replaced on every validated Beta sync/deploy; Settings also refreshes from
// public/source-status.json at runtime. Failed attempts are never displayed as
// successful sync dates.
import raw from '../data/source-status.json'
import { formatDateTime } from './dates'
import { fetchR2Manifest, normalizeR2Base, safePackageKey, type R2Package } from './r2-client'

export type SourceEntry = {
  name?: string
  ok?: boolean
  lastAttemptAt?: string | null
  lastSuccessAt?: string | null
  detail?: string
  error?: string
  staleDocuments?: Array<{ id?: string; title?: string; fetchedAt?: string }>
}
export type SourceStatusFile = {
  schema?: number
  generatedAt?: string
  overall?: {
    ok?: boolean
    sourcesTotal?: number
    sourcesOk?: number
    failedSources?: string[]
    latestAnySourceSuccessAt?: string | null
    oldestSourceSuccessAt?: string | null
  }
  sources?: Record<string, SourceEntry>
}

export const BUNDLED_SOURCE_STATUS = raw as unknown as SourceStatusFile

export type StatusRow = {
  id: string
  label: string
  kind: 'Actively synchronized' | 'Verified snapshot'
  ok: boolean
  lastSuccessAt: string
  detail: string
  note: string
}

const OLDEST = (values: Array<string | null | undefined>): string => {
  const valid = values.filter((v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))).sort()
  return valid[0] ?? ''
}
const NEWEST = (values: Array<string | null | undefined>): string => {
  const valid = values.filter((v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))).sort()
  return valid[valid.length - 1] ?? ''
}
const time = (iso?: string | null) => {
  if (!iso) return 'never'
  return formatDateTime(iso, { fallback: String(iso) })
}

export function buildStatusRows(file: SourceStatusFile | null | undefined): StatusRow[] {
  const s = file?.sources ?? {}
  const row = (id: string, label: string, kind: StatusRow['kind'], ok: boolean, lastSuccessAt: string, detail: string, note = ''): StatusRow => ({
    id, label, kind, ok, lastSuccessAt, detail, note: note || `Last successful sync: ${time(lastSuccessAt)}`,
  })
  const ksaT = s.ksaTracked, ksaF = s.ksaFull
  const statutesOk = !!(ksaT?.ok && ksaF?.ok)
  const statutesLast = OLDEST([ksaT?.lastSuccessAt, ksaF?.lastSuccessAt])
  const statutes = row('statutes', 'Kansas Statutes (K.S.A.)', 'Actively synchronized', statutesOk, statutesLast, `${ksaF?.detail || '89 chapters'} · ${ksaT?.detail || 'tracked sections synced'}${!statutesOk ? ' · refresh failed; prior verified data preserved' : ''}`, statutesOk ? `Last successful sync: ${time(NEWEST([ksaT?.lastSuccessAt, ksaF?.lastSuccessAt]))}` : `Last successful sync: ${time(statutesLast)}`)

  const karFull = s.karFull, kar115 = s.karAgency115, karProp = s.karMonitorSosProposed, karReg = s.karMonitorRegister
  const karParts = [karFull, kar115, karProp, karReg]
  const karOk = karParts.every((x) => x?.ok !== false) && !!karFull?.ok
  const karLast = OLDEST(karParts.map((x) => x?.lastSuccessAt))
  const karDetail = `${karFull?.detail || '117 agencies'} · ${karReg?.detail || 'Kansas Register not checked'} · ${karProp?.detail || 'proposed regulations not checked'}${!karOk ? ' · one or more sources failed; prior verified data preserved' : ''}`
  const regulations = row('regulations', 'Administrative Regulations (K.A.R.)', 'Actively synchronized', karOk, karLast, karDetail, karOk ? `Last successful sync: ${time(NEWEST(karParts.map((x) => x?.lastSuccessAt)))}` : `Last successful sync: ${time(karLast)}`)

  const kdwp = s.kdwp
  const kdwpOk = !!kdwp?.ok
  const kdwpRow = row('kdwp', 'KDWP Wildlife Regulations & Notices', 'Verified snapshot', kdwpOk, kdwp?.lastSuccessAt || '', `${kdwp?.detail || 'Official KDWP regulation summaries and seasonal pages'}${kdwp?.error ? ` · ${kdwp.error}` : ' · Seasonal/area notices are snapshots; verify ksoutdoors.gov'}`, kdwp?.lastSuccessAt ? `Verified snapshot fetched ${time(kdwp.lastSuccessAt)}` : 'never')

  const caseLaw = s.caseLaw
  const caseOk = !!caseLaw?.ok
  const caseRow = row('caseLaw', 'Kansas Appellate Case Law', 'Verified snapshot', caseOk, caseLaw?.lastSuccessAt || '', `${caseLaw?.detail || 'Published appellate metadata'} · Official decisions page may block automation; updates use the CourtListener mirror when available${caseLaw?.error ? ` · ${caseLaw.error}` : ''}`, caseLaw?.lastSuccessAt ? `Last successful metadata update: ${time(caseLaw.lastSuccessAt)}` : 'never')

  const fed = s.federal
  const fedRow = row('federal', 'Federal Legal References', 'Verified snapshot', !!fed?.ok, fed?.lastSuccessAt || '', `${fed?.detail || 'Selected U.S. Code and C.F.R. references'} · Selected references, not exhaustive federal law`, fed?.lastSuccessAt ? `Verified snapshot fetched ${time(fed.lastSuccessAt)}` : 'never')

  const leg = s.legislativeNews
  const legRow = row('legislativeNews', 'Legislative News (Kansas Legislature)', 'Actively synchronized', !!leg?.ok, leg?.lastSuccessAt || '', `${leg?.detail || 'Bills and governor actions from the official API'}${leg?.error ? ` · ${leg.error}` : ''}`, leg?.lastSuccessAt ? `Last successful sync: ${time(leg.lastSuccessAt)}` : 'never')

  return [statutes, regulations, kdwpRow, caseRow, fedRow, legRow]
}

// ---------------------------------------------------------------------------
// Runtime R2 source-status refresh (latest verified legal sync status)
// ---------------------------------------------------------------------------
export const SOURCE_STATUS_CACHE_KEY = 'ksa.legal.sourceStatus.v1'
export const SOURCE_STATUS_UPDATED_EVENT = 'ksa-source-status-changed'
export const SOURCE_STATUS_REFRESH_EVENT = 'ksa-source-status-refresh'
const SOURCE_STATUS_CACHE_VERSION = 1

export type SourceStatusOrigin = 'r2' | 'cache' | 'bundled'

export type SourceStatusMeta = {
  source: SourceStatusOrigin
  releaseId: string | null
  generatedAt: string | null
  fetchedAt: string | null
  error?: string
}

export type SourceStatusState = {
  status: SourceStatusFile
  meta: SourceStatusMeta
}

export type VerifiedSourceStatusEntry = {
  status: SourceStatusFile
  releaseId: string
  generatedAt: string | null
  fetchedAt: string
  sha256: string
}

const ISO_TIMESTAMP_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/

function validIso(v: unknown): v is string {
  return typeof v === 'string' && ISO_TIMESTAMP_RE.test(v) && !Number.isNaN(Date.parse(v))
}

/** Strict validation for a source-status document (rejects truncated/corrupted/inconsistent data). */
export function parseSourceStatus(raw: unknown): { ok: true; status: SourceStatusFile } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'source status is not an object' }
  const o = raw as Record<string, unknown>
  if (o.schema !== undefined && o.schema !== 1) return { ok: false, error: 'unsupported source status schema' }
  if (!validIso(o.generatedAt)) return { ok: false, error: 'source status generatedAt is invalid' }
  const sources = o.sources
  if (!sources || typeof sources !== 'object' || Array.isArray(sources)) return { ok: false, error: 'source status sources are missing' }
  const sourceEntries = Object.entries(sources as Record<string, unknown>)
  if (!sourceEntries.length) return { ok: false, error: 'source status contains no sources' }
  let okCount = 0
  const failedKeys: string[] = []
  for (const [key, value] of sourceEntries) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return { ok: false, error: `source status entry ${key} is invalid` }
    const e = value as Record<string, unknown>
    if (typeof e.ok !== 'boolean') return { ok: false, error: `source ${key} is missing ok state` }
    if (e.lastSuccessAt !== undefined && e.lastSuccessAt !== null && !validIso(e.lastSuccessAt)) return { ok: false, error: `source ${key} has an invalid lastSuccessAt` }
    if (e.lastAttemptAt !== undefined && e.lastAttemptAt !== null && !validIso(e.lastAttemptAt)) return { ok: false, error: `source ${key} has an invalid lastAttemptAt` }
    if (e.error !== undefined && typeof e.error !== 'string') return { ok: false, error: `source ${key} error field is invalid` }
    if (e.detail !== undefined && typeof e.detail !== 'string') return { ok: false, error: `source ${key} detail field is invalid` }
    if (e.ok) okCount++
    else failedKeys.push(key)
  }
  const overall = o.overall
  if (!overall || typeof overall !== 'object' || Array.isArray(overall)) return { ok: false, error: 'source status overall summary is missing' }
  const ov = overall as Record<string, unknown>
  if (typeof ov.ok !== 'boolean' || typeof ov.sourcesTotal !== 'number' || typeof ov.sourcesOk !== 'number' || !Array.isArray(ov.failedSources)) {
    return { ok: false, error: 'source status overall summary is malformed' }
  }
  if (!ov.failedSources.every((k) => typeof k === 'string')) return { ok: false, error: 'source status failedSources is malformed' }
  if (ov.sourcesTotal !== sourceEntries.length) return { ok: false, error: 'source status total does not match source entries' }
  if (ov.sourcesOk !== okCount) return { ok: false, error: 'source status ok count is inconsistent' }
  const declaredFailed = [...(ov.failedSources as string[])].sort()
  if (declaredFailed.join(',') !== [...failedKeys].sort().join(',')) return { ok: false, error: 'source status failed source list is inconsistent' }
  const expectedOverallOk = failedKeys.length === 0 && okCount === sourceEntries.length
  if (ov.ok !== expectedOverallOk) return { ok: false, error: 'source status overall ok flag is inconsistent with source states' }
  if (ov.latestAnySourceSuccessAt !== undefined && ov.latestAnySourceSuccessAt !== null && !validIso(ov.latestAnySourceSuccessAt)) return { ok: false, error: 'source status latestAnySourceSuccessAt is invalid' }
  if (ov.oldestSourceSuccessAt !== undefined && ov.oldestSourceSuccessAt !== null && !validIso(ov.oldestSourceSuccessAt)) return { ok: false, error: 'source status oldestSourceSuccessAt is invalid' }
  return { ok: true, status: o as unknown as SourceStatusFile }
}

function sha256Hex(buf: ArrayBuffer): Promise<string> {
  return crypto.subtle.digest('SHA-256', buf).then((digest) => Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join(''))
}

async function gunzipText(buf: ArrayBuffer): Promise<string> {
  const Decompression = (globalThis as unknown as { DecompressionStream?: new (format: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream
  if (!Decompression) throw new Error('gzip decompression is not supported on this browser')
  const stream = new Blob([buf]).stream().pipeThrough(new Decompression('gzip'))
  return new Response(stream).text()
}

/** Verify a gzipped source-status R2 package against its manifest bytes/SHA-256 and validate its JSON. */
export async function verifySourceStatusPackage(buf: ArrayBuffer, pkg: Pick<R2Package, 'key' | 'bytes' | 'sha256'>): Promise<SourceStatusFile> {
  if (!safePackageKey(pkg.key)) throw new Error('source-status package key is invalid')
  if (buf.byteLength !== pkg.bytes) throw new Error(`source-status package size mismatch (${buf.byteLength} != ${pkg.bytes})`)
  const digest = await sha256Hex(buf)
  if (digest.toLowerCase() !== pkg.sha256.toLowerCase()) throw new Error('source-status package SHA-256 mismatch')
  const text = await gunzipText(buf)
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch { throw new Error('source-status package JSON is malformed') }
  const validated = parseSourceStatus(parsed)
  if (!validated.ok) throw new Error(`source-status package rejected: ${validated.error}`)
  return validated.status
}

export function readCachedSourceStatus(): SourceStatusState | null {
  try {
    const raw = localStorage.getItem(SOURCE_STATUS_CACHE_KEY)
    if (!raw) return null
    const cached = JSON.parse(raw) as { version?: unknown; status?: unknown; releaseId?: unknown; generatedAt?: unknown; fetchedAt?: unknown }
    if (!cached || cached.version !== SOURCE_STATUS_CACHE_VERSION) return null
    const parsed = parseSourceStatus(cached.status)
    if (!parsed.ok) return null
    if (typeof cached.releaseId !== 'string' || !cached.releaseId) return null
    if (!validIso(cached.fetchedAt)) return null
    if (cached.generatedAt !== null && cached.generatedAt !== undefined && !validIso(cached.generatedAt)) return null
    return {
      status: parsed.status,
      meta: {
        source: 'cache',
        releaseId: cached.releaseId,
        generatedAt: (cached.generatedAt as string | null | undefined) ?? parsed.status.generatedAt ?? null,
        fetchedAt: cached.fetchedAt,
      },
    }
  } catch { return null }
}

export function saveCachedSourceStatus(entry: VerifiedSourceStatusEntry): void {
  try {
    localStorage.setItem(SOURCE_STATUS_CACHE_KEY, JSON.stringify({
      version: SOURCE_STATUS_CACHE_VERSION,
      releaseId: entry.releaseId,
      generatedAt: entry.generatedAt,
      fetchedAt: entry.fetchedAt,
      sha256: entry.sha256,
      status: entry.status,
    }))
  } catch { /* storage unavailable; refresh still works for this session */ }
}

/** Initial state: latest verified cached R2 status if present, otherwise the bundled build snapshot. */
export function loadInitialSourceStatusState(): SourceStatusState {
  const cached = readCachedSourceStatus()
  if (cached) return cached
  return {
    status: BUNDLED_SOURCE_STATUS,
    meta: { source: 'bundled', releaseId: null, generatedAt: BUNDLED_SOURCE_STATUS.generatedAt ?? null, fetchedAt: null },
  }
}

/** Fetch + verify the latest source-status package from the active R2 release. Does not fall back to stale data. */
export async function fetchLatestSourceStatus(base: string, signal?: AbortSignal): Promise<VerifiedSourceStatusEntry> {
  const root = normalizeR2Base(base)
  if (!root) throw new Error('R2 public base URL is not configured')
  const manifest = await fetchR2Manifest(root, signal)
  const pkg = manifest.packages.find((p) => p.kind === 'source-status' || p.name === 'source-status.json.gz')
  if (!pkg) throw new Error('Active R2 release has no source-status package')
  if (!safePackageKey(pkg.key)) throw new Error('Active R2 release has an unsafe source-status package key')
  const res = await fetch(`${root}/${pkg.key}`, { cache: 'no-store', signal })
  if (!res.ok) throw new Error(`source-status package download failed (${res.status})`)
  const buf = await res.arrayBuffer()
  const status = await verifySourceStatusPackage(buf, pkg)
  return {
    status,
    releaseId: manifest.releaseId,
    generatedAt: status.generatedAt ?? null,
    fetchedAt: new Date().toISOString(),
    sha256: pkg.sha256,
  }
}

let sourceStatusInFlight: Promise<{ ok: true; entry: VerifiedSourceStatusEntry } | { ok: false; error: string; cached: SourceStatusState | null }> | null = null

/**
 * Refresh the shared source status state from R2. Deduplicates concurrent
 * requests, preserves the last verified cached state on failure, and notifies
 * listeners (Settings panel) via SOURCE_STATUS_UPDATED_EVENT. Never overwrites
 * cached status with corrupted/unverified data.
 */
export function refreshSourceStatusFromR2(base: string): Promise<{ ok: true; entry: VerifiedSourceStatusEntry } | { ok: false; error: string; cached: SourceStatusState | null }> {
  if (sourceStatusInFlight) return sourceStatusInFlight
  sourceStatusInFlight = (async () => {
    try {
      const entry = await fetchLatestSourceStatus(base)
      saveCachedSourceStatus(entry)
      try { window.dispatchEvent(new CustomEvent(SOURCE_STATUS_UPDATED_EVENT, { detail: { ok: true, entry } })) } catch {}
      return { ok: true as const, entry }
    } catch (err) {
      const error = (err as Error)?.message || 'Could not refresh legal source status.'
      const cached = readCachedSourceStatus()
      try { window.dispatchEvent(new CustomEvent(SOURCE_STATUS_UPDATED_EVENT, { detail: { ok: false, error, cached } })) } catch {}
      return { ok: false as const, error, cached }
    } finally {
      sourceStatusInFlight = null
    }
  })()
  return sourceStatusInFlight
}

export function applySourceStatusEvent(previous: SourceStatusState, detail: unknown): SourceStatusState {
  const d = detail as { ok?: boolean; entry?: VerifiedSourceStatusEntry; error?: string; cached?: SourceStatusState | null } | null
  if (d?.ok && d.entry) {
    return {
      status: d.entry.status,
      meta: { source: 'r2', releaseId: d.entry.releaseId, generatedAt: d.entry.generatedAt, fetchedAt: d.entry.fetchedAt },
    }
  }
  if (d?.ok === false) {
    // Keep the last verified status (cached/bundled) and surface the refresh error.
    const baseState = d.cached ?? (previous.meta.source === 'cache' ? previous : loadInitialSourceStatusState())
    return { status: baseState.status, meta: { ...baseState.meta, error: d.error || 'Could not refresh legal source status.' } }
  }
  return previous
}
