import type { AppEnvironment } from './app-env'
import { BRAND } from './branding'
import {
  centralDateInput,
  CITATIONS_BACKUP_VERSION,
  CITATIONS_ENCRYPTED_KIND,
  makeCitationsBackup,
  parseCitationsBackup,
  type CitationRecord,
} from './citations'

export const CITATIONS_BACKUP_MIN_PASSWORD = 8
const PBKDF2_ITERATIONS = 250000
const enc = new TextEncoder()

type EncryptedEnvelope = {
  app: string
  kind: typeof CITATIONS_ENCRYPTED_KIND
  version: typeof CITATIONS_BACKUP_VERSION
  environment: AppEnvironment
  exportedAt: string
  recordCount: number
  encryption: {
    algorithm: 'AES-GCM'
    kdf: 'PBKDF2'
    hash: 'SHA-256'
    iterations: number
    salt: string
    iv: string
  }
  ciphertext: string
}

type Bytes = Uint8Array<ArrayBuffer>

function bytesToBase64(bytes: Bytes): string {
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(bin)
}

function base64ToBytes(value: string): Bytes {
  const bin = atob(value)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function subtle(): SubtleCrypto {
  const s = typeof crypto !== 'undefined' ? crypto.subtle : undefined
  if (!s) throw new Error('Encrypted backups require HTTPS and Web Crypto support')
  return s
}

async function deriveKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const s = subtle()
  const material = await s.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return s.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export type EncryptedBackupResult = { fileName: string; content: string }

export async function encryptCitationsBackup(
  records: CitationRecord[],
  environment: AppEnvironment,
  password: string,
  exportedAt = new Date().toISOString(),
  extras?: unknown,
): Promise<EncryptedBackupResult> {
  if (typeof password !== 'string' || password.length < CITATIONS_BACKUP_MIN_PASSWORD) {
    throw new Error(`Password must be at least ${CITATIONS_BACKUP_MIN_PASSWORD} characters`)
  }
  const s = subtle()
  const plaintext = makeCitationsBackup(records, environment, exportedAt, extras)
  const salt: Bytes = crypto.getRandomValues(new Uint8Array(16))
  const iv: Bytes = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS)
  const cipher = await s.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext))
  const envelope: EncryptedEnvelope = {
    app: BRAND.productName,
    kind: CITATIONS_ENCRYPTED_KIND,
    version: CITATIONS_BACKUP_VERSION,
    environment,
    exportedAt,
    recordCount: records.length,
    encryption: {
      algorithm: 'AES-GCM',
      kdf: 'PBKDF2',
      hash: 'SHA-256',
      iterations: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    },
    ciphertext: bytesToBase64(new Uint8Array(cipher)),
  }
  const fileName = `cophub-backup-${environment}-${centralDateInput(new Date(exportedAt))}.ksa-backup`
  return { fileName, content: JSON.stringify(envelope, null, 2) }
}

export async function decryptCitationsBackup(
  text: string,
  password: string,
): Promise<{ records: CitationRecord[]; exportedAt: string; environment: string; recordCount: number; extras?: unknown }> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Backup is not valid JSON')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unsupported backup file')
  const env = data as Record<string, unknown>
  if (env.kind !== CITATIONS_ENCRYPTED_KIND) throw new Error('Unsupported backup kind')
  if (env.version !== CITATIONS_BACKUP_VERSION) throw new Error('Unsupported backup version')
  if (!env.encryption || typeof env.encryption !== 'object') throw new Error('Backup is missing encryption details')
  const e = env.encryption as Record<string, unknown>
  if (
    e.algorithm !== 'AES-GCM' ||
    e.kdf !== 'PBKDF2' ||
    e.hash !== 'SHA-256' ||
    typeof e.iterations !== 'number' ||
    !Number.isInteger(e.iterations) ||
    e.iterations < 100000 ||
    e.iterations > 2000000 ||
    typeof e.salt !== 'string' ||
    typeof e.iv !== 'string' ||
    typeof env.ciphertext !== 'string'
  ) {
    throw new Error('Backup encryption details are invalid')
  }
  let salt: Bytes
  let iv: Bytes
  let ciphertext: Bytes
  try {
    salt = base64ToBytes(e.salt)
    iv = base64ToBytes(e.iv)
    ciphertext = base64ToBytes(env.ciphertext)
  } catch {
    throw new Error('Backup encryption data is corrupted')
  }
  if (salt.length < 8 || iv.length < 12 || ciphertext.length < 16) throw new Error('Backup encryption data is corrupted')
  let plaintext: string
  try {
    const key = await deriveKey(password, salt, e.iterations)
    const clear = await subtle().decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
    plaintext = new TextDecoder('utf-8', { fatal: true }).decode(clear)
  } catch {
    throw new Error('Incorrect password or corrupted backup')
  }
  const parsed = parseCitationsBackup(plaintext)
  if (typeof env.recordCount === 'number' && env.recordCount !== parsed.records.length) {
    throw new Error('Backup record count does not match')
  }
  return {
    records: parsed.records,
    exportedAt: parsed.exportedAt,
    environment: parsed.environment,
    recordCount: parsed.records.length,
    ...(parsed.extras !== undefined ? { extras: parsed.extras } : {}),
  }
}

/**
 * On iPhone/iPad this opens the share sheet so the backup can be saved through
 * Files -> On My iPhone -> Citations. Other browsers download the file.
 */
export async function saveBackupFile(content: string, fileName: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([content], fileName, { type: 'application/json' })
      const data: ShareData = { files: [file], title: fileName }
      const canShare = typeof navigator.canShare === 'function' ? navigator.canShare(data) : true
      if (canShare) {
        await navigator.share(data)
        return 'shared'
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return 'cancelled'
      // Fall through to the download path if sharing is unavailable/fails.
    }
  }
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  return 'downloaded'
}
