// Runtime CopHub R2 legal package manifest + SHA-256 verification.
// Public legal data only; used by Admin System Health to confirm the browser
// can retrieve and validate actual published package objects.
export type R2Package = {
  id: string
  kind?: string
  group: string
  name: string
  key: string
  bytes: number
  sha256: string
}
export type R2Manifest = {
  schema: number
  app: string
  environment: string
  state: string
  operationalStates: string[]
  releaseId: string
  appVersion: string
  builtAt: string
  counts: { packages: number; statuteChapters: number; karAgencies: number; bytes: number; sourceBytes: number }
  packages: R2Package[]
  privacy?: string
}

export function normalizeR2Base(base: string): string {
  return String(base || '').trim().replace(/\/+$/, '')
}

export function safePackageKey(key: string): boolean {
  return typeof key === 'string' && key.length > 0 && key.length < 260 && !key.startsWith('/') && !key.includes('..') && !key.includes('\\') && /^[A-Za-z0-9._\/-]+$/.test(key) && key.endsWith('.json.gz')
}

export async function fetchR2Manifest(base: string, signal?: AbortSignal): Promise<R2Manifest> {
  const root = normalizeR2Base(base)
  if (!/^https:\/\//i.test(root) && !/^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(root)) throw new Error('R2 public base URL must use HTTPS.')
  const res = await fetch(`${root}/manifests/current.json`, { cache: 'no-store', signal })
  if (!res.ok) throw new Error(`R2 manifest request failed (${res.status}).`)
  const data = await res.json() as Partial<R2Manifest>
  if (!data || data.app !== 'CopHub' || data.state !== 'ks' || !Array.isArray(data.packages) || !data.releaseId) throw new Error('R2 manifest is not a valid CopHub Kansas release.')
  if (data.operationalStates?.join(',') !== 'ks') throw new Error('R2 manifest state coverage is invalid.')
  for (const p of data.packages) {
    if (!safePackageKey(p.key) || typeof p.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(p.sha256) || typeof p.bytes !== 'number') throw new Error('R2 manifest contains an invalid package entry.')
  }
  return data as R2Manifest
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buf)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function verifyR2Package(base: string, pkg: R2Package, signal?: AbortSignal): Promise<{ ok: boolean; error?: string }> {
  if (!safePackageKey(pkg.key)) return { ok: false, error: 'unsafe package key' }
  try {
    const res = await fetch(`${normalizeR2Base(base)}/${pkg.key}`, { cache: 'no-store', signal })
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }
    const buf = await res.arrayBuffer()
    if (buf.byteLength !== pkg.bytes) return { ok: false, error: `size ${buf.byteLength} != ${pkg.bytes}` }
    const hash = await sha256Hex(buf)
    if (hash.toLowerCase() !== pkg.sha256.toLowerCase()) return { ok: false, error: 'SHA-256 mismatch' }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'download failed' }
  }
}

export type R2VerifySummary = { releaseId: string; total: number; verified: number; failed: number; bytes: number; failures: Array<{ key: string; error: string }> }

export async function verifyR2Release(base: string, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<R2VerifySummary> {
  const manifest = await fetchR2Manifest(base, signal)
  const total = manifest.packages.length
  let verified = 0, failed = 0, bytes = 0
  const failures: Array<{ key: string; error: string }> = []
  for (const p of manifest.packages) {
    const result = await verifyR2Package(base, p, signal)
    if (result.ok) { verified++; bytes += p.bytes }
    else { failed++; failures.push({ key: p.key, error: result.error || 'failed' }) }
    onProgress?.(verified + failed, total)
  }
  return { releaseId: manifest.releaseId, total, verified, failed, bytes, failures: failures.slice(0, 20) }
}
