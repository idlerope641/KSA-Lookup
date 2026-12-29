import { CITATIONS_DB_NAME, CITATIONS_DB_VERSION } from './app-env'
import { COURT_COST, type Offense } from './types'

export type CitationCharge = {
  key: string
  ksa_code: string | null
  city_ordinance: string | null
  city_section: string | null
  title: string
  fine: string
  offense_type: Offense['offense_type']
  must_appear?: boolean
  no_court_cost?: boolean
  state_law?: boolean
  category?: string
  sub_category?: string
}

export type CitationDetails = {
  citationNumber: string
  issuedAt: string
  subject: string
  vehicle: string
  location: string
  officer: string
  notes: string
}

export type CitationRecord = CitationDetails & {
  id: string
  charges: CitationCharge[]
  createdAt: string
}

export type CitationTotals = {
  sum: number
  court: number
  total: number
  appear: number
  hard: boolean
}

const STORE = 'citations'

function chargeKey(o: Pick<Offense, 'ksa_code' | 'city_section' | 'title'>): string {
  return `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`
}

/** Snapshot a basket offense into a plain, future-proof citation charge. */
export function chargeFromOffense(o: Offense, fine?: string): CitationCharge {
  return {
    key: chargeKey(o),
    ksa_code: o.ksa_code ?? null,
    city_ordinance: o.city_ordinance ?? null,
    city_section: o.city_section ?? null,
    title: o.title,
    fine: fine ?? o.fine,
    offense_type: o.offense_type,
    must_appear: !!o.must_appear,
    no_court_cost: !!o.no_court_cost,
    state_law: !!o.state_law,
    category: o.category,
    sub_category: o.sub_category,
  }
}

/** Same totals math as the live basket, shared by saved records. */
export function totalsForCharges(charges: Array<Pick<CitationCharge, 'fine' | 'no_court_cost' | 'must_appear'>>): CitationTotals {
  const fined = charges.filter((b) => b.fine.startsWith('$'))
  const sum = fined.reduce((n, b) => n + Number(b.fine.replace(/[$,]/g, '')), 0)
  const court = fined.some((b) => !b.no_court_cost) ? COURT_COST : 0
  return {
    sum,
    court,
    total: sum + court,
    appear: charges.length - fined.length,
    hard: charges.some((b) => b.must_appear),
  }
}

export function totalDisplay(total: number): string {
  return total === 0 ? '—' : `$${total.toFixed(2)}`
}

export function chargeCodeLabel(charge: Pick<CitationCharge, 'ksa_code' | 'city_section' | 'city_ordinance'>): string {
  if (charge.ksa_code) return `K.S.A. ${charge.ksa_code}`
  if (charge.city_section) return `${charge.city_ordinance ?? 'Ord.'} · ${charge.city_section}`
  return 'Offense'
}

export function citationLabel(record: Pick<CitationRecord, 'citationNumber' | 'issuedAt'>): string {
  const num = record.citationNumber.trim()
  if (num) return `Citation ${num}`
  return record.issuedAt ? `Citation ${formatIssuedAt(record.issuedAt)}` : 'Citation record'
}

export function formatIssuedAt(value: string): string {
  if (!value) return ''
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`
  return value
}

/** Default date/time for the form, in Kansas Central Time. */
export function centralDateTimeInput(date = new Date()): string {
  try {
    const parts: Record<string, string> = {}
    for (const p of new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date)) {
      if (p.type !== 'literal') parts[p.type] = p.value
    }
    const pad = (s: string) => s.padStart(2, '0')
    return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
}

export function newCitationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {}
  return `cit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function citationSummary(record: CitationRecord): string {
  const t = totalsForCharges(record.charges)
  const lines: string[] = [citationLabel(record)]
  if (record.issuedAt) lines.push(`Issued: ${formatIssuedAt(record.issuedAt)} Central`)
  if (record.subject.trim()) lines.push(`Subject: ${record.subject.trim()}`)
  if (record.vehicle.trim()) lines.push(`Vehicle / plate: ${record.vehicle.trim()}`)
  if (record.location.trim()) lines.push(`Location: ${record.location.trim()}`)
  if (record.officer.trim()) lines.push(`Officer: ${record.officer.trim()}`)
  lines.push('', 'Charges:')
  for (const c of record.charges) {
    lines.push(`- ${c.title} (${chargeCodeLabel(c)}) — fine ${c.fine}${c.must_appear ? ' — must appear' : ''}`)
  }
  lines.push('')
  const totalBits = [`Fines $${t.sum.toFixed(2)}`, `court $${t.court.toFixed(2)}`, `total ${totalDisplay(t.total)}`]
  if (t.appear) totalBits.push(`${t.appear} must appear`)
  lines.push(totalBits.join(' · '))
  if (record.notes.trim()) lines.push('', 'Notes:', record.notes.trim())
  lines.push('', 'Reference only — confirm against the current offense sheet.')
  return lines.join('\n')
}

// ---------- IndexedDB (offline-first, environment-scoped database) -----------

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable'))
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(CITATIONS_DB_NAME, CITATIONS_DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      resolve(db)
    }
    req.onerror = () => {
      dbPromise = null
      reject(req.error ?? new Error('Could not open citations database'))
    }
    req.onblocked = () => {
      dbPromise = null
      reject(new Error('Citations database is blocked'))
    }
  })
  return dbPromise
}

export async function listCitationRecords(): Promise<CitationRecord[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).getAll()
    req.onsuccess = () => {
      const rows = (req.result as CitationRecord[]).filter((r) => r && typeof r.id === 'string' && Array.isArray(r.charges))
      rows.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
      resolve(rows)
    }
    req.onerror = () => reject(req.error ?? new Error('Could not read saved citations'))
  })
}

export async function saveCitationRecord(record: CitationRecord): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not save citation'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not save citation'))
  })
}

export async function deleteCitationRecord(id: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete citation'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not delete citation'))
  })
}
