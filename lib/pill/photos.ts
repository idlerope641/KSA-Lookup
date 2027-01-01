// Client helpers for online-only Pill Photograph retrieval. No photograph files
// are fetched here; only small metadata/config requests happen after an explicit
// user action on the medication details screen.
import { pillPhotoPublicConfig } from '../cloud'
import {
  PHOTO_OFFLINE, PHOTO_POLICY_UNAVAILABLE, PHOTO_UNAVAILABLE,
  resolveApprovedPhotos, validatePhotoCatalog, validatePhotoConfig,
  type PillPhotoCatalog, type PillPhotoConfig, type ResolvedPillPhoto,
} from './photos-registry.mjs'

export type PhotoResolveResult = {
  ok: boolean
  reason: string
  message: string
  photos: ResolvedPillPhoto[]
  config: PillPhotoConfig | null
  catalog: PillPhotoCatalog | null
}

export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false
}

/** Always fetches the latest kill-switch/provider/photo flags with a short timeout. */
export async function fetchVerifiedPhotoConfig(timeoutMs = 6000): Promise<PillPhotoConfig> {
  if (isBrowserOffline()) throw new Error(PHOTO_OFFLINE)
  const ctrl = new AbortController()
  const timer = typeof setTimeout === 'function' ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  try {
    const raw = await pillPhotoPublicConfig(ctrl.signal)
    const cfg = validatePhotoConfig(raw)
    if (!cfg) throw new Error('invalid_photo_config')
    return cfg
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** Fetches small catalog metadata from the same-origin static app. Never cached persistently. */
export async function fetchPhotoCatalog(): Promise<PillPhotoCatalog> {
  const url = new URL('./pill-identifier/photos/catalog.json', document.baseURI).href
  const res = await fetch(url, { cache: 'no-store', credentials: 'same-origin' })
  if (!res.ok) throw new Error(`catalog_http_${res.status}`)
  const catalog = validatePhotoCatalog(await res.json())
  if (!catalog) throw new Error('invalid_photo_catalog')
  return catalog
}

/**
 * Called only when the user presses "View Pill Photograph". Retrieves fresh
 * server flags + static catalog metadata, applies fail-closed policy and returns
 * approved verified photo references for this exact record. No image is loaded
 * until the caller renders the selected view.
 */
export async function loadApprovedPhotosForRecord(record: unknown): Promise<PhotoResolveResult> {
  if (isBrowserOffline()) return { ok: false, reason: 'offline', message: PHOTO_OFFLINE, photos: [], config: null, catalog: null }
  let config: PillPhotoConfig
  try { config = await fetchVerifiedPhotoConfig() }
  catch (err) {
    if (isBrowserOffline() || (err as Error)?.message === PHOTO_OFFLINE) return { ok: false, reason: 'offline', message: PHOTO_OFFLINE, photos: [], config: null, catalog: null }
    return { ok: false, reason: 'config_unavailable', message: PHOTO_POLICY_UNAVAILABLE, photos: [], config: null, catalog: null }
  }
  let catalog: PillPhotoCatalog
  try { catalog = await fetchPhotoCatalog() }
  catch { return { ok: false, reason: 'catalog_unavailable', message: PHOTO_UNAVAILABLE, photos: [], config, catalog: null } }
  const resolved = resolveApprovedPhotos({ config, catalog, record })
  return { ...resolved, catalog }
}

/**
 * Re-checks current server policy while a photograph dialog is open. Returns
 * 'disabled' when the kill switch/provider/photo was disabled, 'ok' when still
 * allowed, and 'unknown' on a temporary config outage (do not close existing image).
 */
export async function recheckOpenPhotoPolicy(record: unknown, catalog: PillPhotoCatalog | null): Promise<'ok' | 'disabled' | 'unknown'> {
  if (isBrowserOffline()) return 'disabled'
  try {
    const config = await fetchVerifiedPhotoConfig(4000)
    if (!config.enabled) return 'disabled'
    if (!catalog) return 'disabled'
    const resolved = resolveApprovedPhotos({ config, catalog, record })
    return resolved.ok ? 'ok' : 'disabled'
  } catch {
    return 'unknown'
  }
}
