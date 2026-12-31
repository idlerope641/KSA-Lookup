import { APP_ENV } from './app-env'
import { centralDateInput } from './citations'
import { parseDepartmentProfile, type DepartmentProfile } from './departments'
import { normalizeLegalPreferences, type LegalPreferences } from './legal-database'

export const DEPARTMENT_BACKUP_MIN_PASSWORD = 8
const KIND = 'ksa-lookup-department-encrypted'
const VERSION = 1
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
  const plain = JSON.stringify({ app: 'KSA Lookup', kind: 'ksa-lookup-department', version: 1, environment: APP_ENV, exportedAt, profile: profile ?? null, legalPreferences: legalPreferences ?? null })
  const cipher = await subtle().encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plain))
  const envelope = {
    app: 'KSA Lookup', kind: KIND, version: VERSION, environment: APP_ENV, exportedAt,
    encryption: { algorithm: 'AES-GCM', kdf: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toB64(salt), iv: toB64(iv) },
    ciphertext: toB64(new Uint8Array(cipher) as Bytes),
  }
  const base = profile ? `ksa-department-${profile.id || 'profile'}` : 'ksa-settings-local'
  return { fileName: `${base}-${centralDateInput(new Date(exportedAt))}.ksa-dept-backup`, content: JSON.stringify(envelope, null, 2) }
}

export async function decryptDepartmentBackup(text: string, password: string): Promise<{ profile: DepartmentProfile | null; legalPreferences?: LegalPreferences; exportedAt: string; environment: string }> {
  let data: unknown
  try { data = JSON.parse(text) } catch { throw new Error('Backup is not valid JSON') }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unsupported backup file')
  const env = data as Record<string, unknown>
  if (env.kind !== KIND) throw new Error('Unsupported backup kind')
  if (env.version !== VERSION) throw new Error('Unsupported backup version')
  const e = (env.encryption && typeof env.encryption === 'object' ? env.encryption : {}) as Record<string, unknown>
  if (e.algorithm !== 'AES-GCM' || e.kdf !== 'PBKDF2' || e.hash !== 'SHA-256' || typeof e.iterations !== 'number' || !Number.isInteger(e.iterations) || e.iterations < 100000 || e.iterations > 2000000 || typeof e.salt !== 'string' || typeof e.iv !== 'string' || typeof env.ciphertext !== 'string') {
    throw new Error('Backup encryption details are invalid')
  }
  try {
    const key = await deriveKey(password, fromB64(e.salt), e.iterations)
    const clear = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(e.iv) }, key, fromB64(env.ciphertext))
    const parsed = JSON.parse(dec.decode(clear)) as { profile?: unknown; legalPreferences?: unknown; exportedAt?: string; environment?: string }
    let profile: DepartmentProfile | null = null
    if (parsed.profile !== null && parsed.profile !== undefined) {
      const result = parseDepartmentProfile(parsed.profile)
      if (!result.ok) throw new Error(result.error)
      profile = result.profile
    }
    const legalPreferences = parsed.legalPreferences ? normalizeLegalPreferences(parsed.legalPreferences) ?? undefined : undefined
    if (!profile && !legalPreferences) throw new Error('Backup contains no profile or legal preferences')
    return { profile, legalPreferences, exportedAt: parsed.exportedAt || String(env.exportedAt || ''), environment: parsed.environment || String(env.environment || '') }
  } catch (err) {
    if ((err as Error)?.message && /Court cost|Profile|Speeding|department|legal preferences|Backup contains/.test((err as Error).message)) throw err
    throw new Error('Incorrect password or corrupted backup')
  }
}
