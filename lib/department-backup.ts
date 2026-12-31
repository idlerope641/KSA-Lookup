import { APP_ENV } from './app-env'
import { BRAND } from './branding'
import { centralDateInput } from './citations'
import { parseDepartmentProfile, type DepartmentProfile } from './departments'
import { normalizeLegalPreferences, type LegalPreferences } from './legal-database'
import { parseSharedFineSchedule, type ActiveFine } from './fine-schedule'

export const DEPARTMENT_BACKUP_MIN_PASSWORD = 8
const KIND_LEGACY = 'ksa-lookup-department'
const KIND_ENCRYPTED = 'ksa-lookup-department-encrypted'
const KIND_SHARE = 'ksa-lookup-department-profile'
const VERSION_LEGACY = 1
const VERSION_SHARE = 2
const ITERATIONS = 210000
const enc = new TextEncoder()
const dec = new TextDecoder()

type Bytes = Uint8Array<ArrayBuffer>
const toB64 = (bytes: Bytes): string => btoa(String.fromCharCode(...bytes))
const fromB64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) as Bytes
const subtle = () => {
  const s = globalThis.crypto?.subtle
  if (!s) throw new Error('Encrypted export is not supported on this device')
  return s
}
async function deriveKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const material = await subtle().importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return subtle().deriveKey({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

export type EncryptedDepartmentBackup = { fileName: string; content: string }

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'profile'
}

function validateSharePayload(data: unknown): { profile: DepartmentProfile | null; fineSchedule?: ActiveFine[]; legalPreferences?: LegalPreferences; exportedAt: string; revision: string; environment: string; legacy: boolean } {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unsupported department profile file')
  const o = data as Record<string, unknown>
  let profile: DepartmentProfile | null = null
  if (o.profile !== null && o.profile !== undefined) {
    const result = parseDepartmentProfile(o.profile)
    if (!result.ok) throw new Error(result.error)
    profile = result.profile
  }
  const legalPreferences = o.legalPreferences ? normalizeLegalPreferences(o.legalPreferences) ?? undefined : undefined
  let fineSchedule: ActiveFine[] | undefined
  if (o.fineSchedule !== undefined) {
    const parsed = parseSharedFineSchedule(o.fineSchedule, typeof o.exportedAt === 'string' ? o.exportedAt : new Date().toISOString())
    if (!parsed.ok) throw new Error(parsed.error)
    fineSchedule = parsed.rows
  }
  if (!profile && !legalPreferences) throw new Error('Backup contains no department profile or legal preferences')
  return {
    profile,
    fineSchedule,
    legalPreferences,
    exportedAt: typeof o.exportedAt === 'string' ? o.exportedAt : '',
    revision: typeof o.revision === 'string' && o.revision ? o.revision : (profile?.revision || (typeof o.exportedAt === 'string' ? o.exportedAt : '')),
    environment: typeof o.environment === 'string' ? o.environment : '',
    legacy: o.kind === KIND_LEGACY || o.version === VERSION_LEGACY || o.fineSchedule === undefined,
  }
}

async function decryptEnvelope(env: Record<string, unknown>, password: string): Promise<Record<string, unknown>> {
  const e = (env.encryption && typeof env.encryption === 'object' ? env.encryption : {}) as Record<string, unknown>
  if (e.algorithm !== 'AES-GCM' || e.kdf !== 'PBKDF2' || e.hash !== 'SHA-256' || typeof e.iterations !== 'number' || !Number.isInteger(e.iterations) || e.iterations < 100000 || e.iterations > 2000000 || typeof e.salt !== 'string' || typeof e.iv !== 'string' || typeof env.ciphertext !== 'string') {
    throw new Error('Backup encryption details are invalid')
  }
  try {
    const key = await deriveKey(password, fromB64(e.salt), e.iterations)
    const clear = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(e.iv) }, key, fromB64(env.ciphertext))
    return JSON.parse(dec.decode(clear)) as Record<string, unknown>
  } catch {
    throw new Error('Incorrect password or corrupted backup')
  }
}

/** Legacy encrypted settings backup helper (profile plus optional legal preferences). */
export async function encryptDepartmentBackup(
  profile: DepartmentProfile | null,
  password: string,
  exportedAt = new Date().toISOString(),
  legalPreferences?: LegalPreferences,
): Promise<EncryptedDepartmentBackup> {
  if (typeof password !== 'string' || password.length < DEPARTMENT_BACKUP_MIN_PASSWORD) {
    throw new Error(`Password must be at least ${DEPARTMENT_BACKUP_MIN_PASSWORD} characters`)
  }
  if (!profile && !legalPreferences) throw new Error('No department profile or legal preferences to export')
  const salt = crypto.getRandomValues(new Uint8Array(16)) as Bytes
  const iv = crypto.getRandomValues(new Uint8Array(12)) as Bytes
  const key = await deriveKey(password, salt, ITERATIONS)
  const plain = JSON.stringify({ app: BRAND.productName, kind: KIND_LEGACY, version: VERSION_LEGACY, environment: APP_ENV, exportedAt, profile: profile ?? null, legalPreferences: legalPreferences ?? null })
  const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain))
  const envelope = {
    app: BRAND.productName, kind: KIND_ENCRYPTED, version: VERSION_LEGACY, environment: APP_ENV, exportedAt,
    encryption: { algorithm: 'AES-GCM', kdf: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv) },
    ciphertext: toB64(new Uint8Array(cipher) as Bytes),
  }
  const base = profile ? `cophub-department-${profile.id || 'profile'}` : 'cophub-settings-local'
  return { fileName: `${base}-${centralDateInput(new Date(exportedAt))}.ksa-dept-backup`, content: JSON.stringify(envelope, null, 2) }
}

export type DepartmentShareResult = { fileName: string; content: string; encrypted: boolean; revision: string; exportedAt: string }

/** Build an unencrypted or password-protected Share Department Profile file. Personal citations, drafts, legal search preferences and citizen data are never included. */
export async function createDepartmentShareFile(
  profile: DepartmentProfile,
  fineSchedule: ActiveFine[],
  options: { password?: string; exportedAt?: string } = {},
): Promise<DepartmentShareResult> {
  const parsedProfile = parseDepartmentProfile(profile)
  if (!parsedProfile.ok) throw new Error(parsedProfile.error)
  const parsedSchedule = parseSharedFineSchedule(fineSchedule)
  if (!parsedSchedule.ok) throw new Error(parsedSchedule.error)
  const exportedAt = options.exportedAt || new Date().toISOString()
  const revision = profile.revision || exportedAt
  const cleanProfile: DepartmentProfile = { ...parsedProfile.profile, revision }
  const payload = {
    app: BRAND.productName,
    kind: KIND_SHARE,
    version: VERSION_SHARE,
    exportedAt,
    revision,
    profile: cleanProfile,
    fineSchedule: parsedSchedule.rows,
  }
  let content = JSON.stringify(payload, null, 2)
  const password = options.password || ''
  if (password) {
    if (password.length < DEPARTMENT_BACKUP_MIN_PASSWORD) throw new Error(`Password must be at least ${DEPARTMENT_BACKUP_MIN_PASSWORD} characters`)
    const salt = crypto.getRandomValues(new Uint8Array(16)) as Bytes
    const iv = crypto.getRandomValues(new Uint8Array(12)) as Bytes
    const key = await deriveKey(password, salt, ITERATIONS)
    const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload)))
    content = JSON.stringify({
      app: BRAND.productName,
      kind: KIND_ENCRYPTED,
      version: VERSION_SHARE,
      exportedAt,
      encryption: { algorithm: 'AES-GCM', kdf: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv) },
      ciphertext: toB64(new Uint8Array(cipher) as Bytes),
    }, null, 2)
  }
  return { fileName: `cophub-department-${slug(cleanProfile.id || cleanProfile.name)}-${centralDateInput(new Date(exportedAt))}.ksa-dept-profile`, content, encrypted: !!password, revision, exportedAt }
}

export type ParsedDepartmentShare = {
  profile: DepartmentProfile | null
  fineSchedule?: ActiveFine[]
  legalPreferences?: LegalPreferences
  exportedAt: string
  revision: string
  environment: string
  encrypted: boolean
  legacy: boolean
}

/** Parse an unencrypted or encrypted department profile file, including old encrypted backups. Password is only required for encrypted files. */
export async function parseDepartmentShareFile(text: string, password?: string): Promise<ParsedDepartmentShare> {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('Department profile file is not valid JSON') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unsupported department profile file')
  const env = data as Record<string, unknown>
  if (env.kind === KIND_SHARE) {
    if (env.version !== VERSION_SHARE) throw new Error('Unsupported department profile version')
    const parsed = validateSharePayload(env)
    if (!parsed.profile) throw new Error('Department profile file has no department configuration')
    if (!Array.isArray(env.fineSchedule)) throw new Error('Department profile file is missing its fine schedule section')
    return { ...parsed, profile: parsed.profile, encrypted: false }
  }
  if (env.kind === KIND_ENCRYPTED) {
    if (env.version !== VERSION_LEGACY && env.version !== VERSION_SHARE) throw new Error('Unsupported department profile version')
    if (!password) throw new Error('This department profile is password protected. Enter its password to import.')
    const inner = await decryptEnvelope(env, password)
    if (inner.kind === KIND_SHARE) {
      if (inner.version !== VERSION_SHARE) throw new Error('Unsupported department profile version')
      const parsed = validateSharePayload(inner)
      if (!parsed.profile) throw new Error('Department profile file has no department configuration')
      if (!Array.isArray(inner.fineSchedule)) throw new Error('Department profile file is missing its fine schedule section')
      return { ...parsed, profile: parsed.profile, exportedAt: parsed.exportedAt || String(env.exportedAt || ''), environment: parsed.environment || String(env.environment || ''), encrypted: true }
    }
    const parsed = validateSharePayload({ ...inner, kind: inner.kind ?? KIND_LEGACY, version: inner.version ?? VERSION_LEGACY })
    return { ...parsed, exportedAt: parsed.exportedAt || String(env.exportedAt || ''), environment: parsed.environment || String(env.environment || ''), encrypted: true, legacy: true }
  }
  if (env.kind === KIND_LEGACY) {
    const parsed = validateSharePayload(env)
    return { ...parsed, encrypted: false, legacy: true }
  }
  throw new Error('Unsupported department profile kind')
}

/** Backward-compatible legacy decrypt helper. */
export async function decryptDepartmentBackup(text: string, password: string): Promise<{ profile: DepartmentProfile | null; legalPreferences?: LegalPreferences; exportedAt: string; environment: string }> {
  const parsed = await parseDepartmentShareFile(text, password)
  return { profile: parsed.profile, legalPreferences: parsed.legalPreferences, exportedAt: parsed.exportedAt, environment: parsed.environment }
}
