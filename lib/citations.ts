import { CITATIONS_DB_NAME, CITATIONS_DB_VERSION, type AppEnvironment } from './app-env'
import { BRAND } from './branding'
import { COURT_COST, type FineTier, type Offense } from './types'
import { formatDateTime, formatMonthDayYear } from './dates'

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
  surcharge?: string
  court_cost_override?: string
  tier_label?: string
}

/** The five citation-template fields. */
export type CitationFields = {
  caseNumber: string
  personName: string
  date: string
  infractions: string
  officerNotes: string
}

export const CITATION_FIELDS: Array<{ key: keyof CitationFields; label: string }> = [
  { key: 'caseNumber', label: 'Case number' },
  { key: 'personName', label: "Person's name" },
  { key: 'date', label: 'Date' },
  { key: 'infractions', label: 'Charges' },
  { key: 'officerNotes', label: 'Officer notes' },
]

export type CitationEditChange = {
  field: keyof CitationFields
  from: string
  to: string
}

export type CitationEditEntry = {
  editedAt: string
  changes: CitationEditChange[]
}

export type CitationRecord = CitationFields & {
  id: string
  charges: CitationCharge[]
  createdAt: string
  updatedAt?: string
  history: CitationEditEntry[]
}

export type CitationDraft = CitationFields & {
  id: 'new-citation'
  updatedAt: string
}

export type CitationTotals = {
  sum: number
  surcharge: number
  court: number
  total: number
  appear: number
  hard: boolean
}

const STORE = 'citations'
const DRAFT_STORE = 'drafts'
const DRAFT_ID = 'new-citation'
export const CITATIONS_BACKUP_KIND = 'ksa-lookup-citations'
export const CITATIONS_BACKUP_VERSION = 2
export const CITATIONS_ENCRYPTED_KIND = 'ksa-lookup-citations-encrypted'

function chargeKey(o: Pick<Offense, 'ksa_code' | 'city_section' | 'title'>): string {
  return `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`
}

/** Snapshot a basket offense into a plain, future-proof citation charge. */
export function chargeFromOffense(o: Offense, fine?: string, tier?: FineTier): CitationCharge {
  return {
    key: chargeKey(o),
    ksa_code: o.ksa_code ?? null,
    city_ordinance: o.city_ordinance ?? null,
    city_section: o.city_section ?? null,
    title: o.title,
    fine: fine ?? tier?.fine ?? o.fine,
    offense_type: o.offense_type,
    must_appear: !!(tier?.mustAppear ?? o.must_appear),
    no_court_cost: !!(tier?.noCourtCost ?? o.no_court_cost),
    state_law: !!o.state_law,
    category: o.category,
    sub_category: o.sub_category,
    surcharge: tier?.surcharge ?? o.surcharge,
    court_cost_override: tier?.noCourtCost ? undefined : (tier?.courtCost ?? o.court_cost_override),
    tier_label: tier?.label,
  }
}

/** Same totals math as the live basket, shared by saved records. */
function moneyNumber(value: string | undefined): number | null {
  const m = String(value ?? '').match(/\$?\s*(\d[\d,]*(?:\.\d{1,2})?)/)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

function surchargeAmount(surcharge: string | undefined, fine: string): number {
  const s = String(surcharge ?? '').trim()
  if (!s) return 0
  const pct = s.match(/^(\d+(?:\.\d+)?)\s*%$/)
  if (pct) return Math.round((moneyNumber(fine) ?? 0) * (Number(pct[1]) / 100) * 100) / 100
  return moneyNumber(s) ?? 0
}

export function totalsForCharges(charges: Array<Pick<CitationCharge, 'fine' | 'no_court_cost' | 'must_appear' | 'surcharge' | 'court_cost_override'>>, courtCost = COURT_COST): CitationTotals {
  const fined = charges.filter((b) => b.fine.startsWith('$'))
  const sum = fined.reduce((n, b) => n + Number(b.fine.replace(/[$,]/g, '')), 0)
  const surcharge = fined.reduce((n, b) => n + surchargeAmount(b.surcharge, b.fine), 0)
  const chargeable = fined.filter((b) => !b.no_court_cost)
  let court = 0
  if (chargeable.length) {
    // Imported per-offense court cost overrides the flat department court cost
    // once per citation; all-exempt charges pay no court cost.
    const override = chargeable.map((b) => moneyNumber(b.court_cost_override)).find((v) => v !== null)
    court = override ?? courtCost
  }
  return {
    sum,
    surcharge,
    court,
    total: sum + surcharge + court,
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

export function citationLabel(record: Pick<CitationRecord, 'caseNumber' | 'personName' | 'date'>): string {
  const num = (record.caseNumber ?? '').trim()
  if (num) return `Citation ${num}`
  const name = (record.personName ?? '').trim()
  if (name) return `Citation — ${name}`
  return record.date ? `Citation ${formatMonthDayYear(record.date)}` : 'Citation record'
}

export function formatStoredDate(value: string): string {
  if (!value) return ''
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : value
}

export function formatTimestamp(value: string): string {
  // User-facing display only: stored ISO/UTC timestamps are never rewritten.
  return formatDateTime(value)
}

/** Default editable date for the template, in Kansas Central Time. */
export function centralDateInput(date = new Date()): string {
  try {
    const parts: Record<string, string> = {}
    for (const p of new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Chicago',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)) {
      if (p.type !== 'literal') parts[p.type] = p.value
    }
    return `${parts.year}-${parts.month}-${parts.day}`
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  }
}

export function newCitationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  } catch {}
  return `cit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function infractionsFromCharges(charges: Array<Pick<CitationCharge, 'title' | 'ksa_code' | 'city_section' | 'city_ordinance'>>): string {
  return charges
    .map((c) => {
      const code = c.ksa_code ? `K.S.A. ${c.ksa_code}` : c.city_section ? `${c.city_ordinance ?? 'Ord.'} ${c.city_section}` : ''
      return code ? `${c.title} (${code})` : c.title
    })
    .join('\n')
}

/** Append an edit-history entry only when one of the five fields changed. */
export function applyCitationEdit(
  record: CitationRecord,
  next: CitationFields,
  editedAt = new Date().toISOString(),
): CitationRecord {
  const changes: CitationEditChange[] = []
  for (const { key } of CITATION_FIELDS) {
    const from = String(record[key] ?? '')
    const to = String(next[key] ?? '')
    if (from !== to) changes.push({ field: key, from, to })
  }
  if (!changes.length) return record
  return {
    ...record,
    ...next,
    updatedAt: editedAt,
    history: [...(Array.isArray(record.history) ? record.history : []), { editedAt, changes }],
  }
}

export function citationSummary(record: CitationRecord, courtCost = COURT_COST): string {
  const t = totalsForCharges(record.charges ?? [], courtCost)
  const lines: string[] = [citationLabel(record)]
  if (record.caseNumber?.trim()) lines.push(`Case number: ${record.caseNumber.trim()}`)
  if (record.personName?.trim()) lines.push(`Person: ${record.personName.trim()}`)
    if (record.date?.trim()) lines.push(`Incident Date: ${formatMonthDayYear(record.date.trim())}`)
  if (record.infractions?.trim()) lines.push('', 'Charges:', record.infractions.trim())
  if (record.officerNotes?.trim()) lines.push('', 'Officer notes:', record.officerNotes.trim())
  lines.push('', 'Linked charges:')
  if (!record.charges?.length) lines.push('- No charges linked')
  for (const c of record.charges ?? []) {
    lines.push(`- ${c.title} (${chargeCodeLabel(c)})${c.tier_label ? ` [${c.tier_label}]` : ''} — fine ${c.fine}${c.surcharge ? ` + surcharge ${c.surcharge}` : ''}${c.court_cost_override ? ` + court ${c.court_cost_override}` : ''}${c.must_appear ? ' — must appear' : ''}${c.no_court_cost ? ' — no court cost' : ''}`)
  }
  lines.push('')
  const totalBits = [`Fines $${t.sum.toFixed(2)}`]
  if (t.surcharge) totalBits.push(`surcharge $${t.surcharge.toFixed(2)}`)
  totalBits.push(`court $${t.court.toFixed(2)}`, `total ${totalDisplay(t.total)}`)
  if (t.appear) totalBits.push(`${t.appear} must appear`)
  lines.push(totalBits.join(' · '))
  if (record.history?.length) lines.push('', `Edit history: ${record.history.length} edit${record.history.length === 1 ? '' : 's'}`)
  lines.push('', 'Reference only — confirm against the current offense sheet.')
  return lines.join('\n')
}

// ---------- validation / legacy migration ------------------------------------

const TYPE_VALUES = new Set(['I', 'M', 'M/F', 'F', '?'])
const FIELD_KEYS = new Set<string>(CITATION_FIELDS.map((f) => f.key))

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function optionalStr(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const s = value.slice(0, max)
  return s || null
}

function normalizeCharge(raw: unknown): CitationCharge | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const title = str(o.title, 300).trim()
  const fine = str(o.fine, 80).trim()
  if (!title || !fine) return null
  const ksa = optionalStr(o.ksa_code, 40)
  const section = optionalStr(o.city_section, 40)
  const key = str(o.key, 400) || `${ksa ?? ''}|${section ?? ''}|${title}`
  return {
    key,
    ksa_code: ksa,
    city_ordinance: optionalStr(o.city_ordinance, 80),
    city_section: section,
    title,
    fine,
    offense_type: (TYPE_VALUES.has(String(o.offense_type)) ? o.offense_type : '?') as Offense['offense_type'],
    must_appear: !!o.must_appear,
    no_court_cost: !!o.no_court_cost,
    state_law: !!o.state_law,
    category: optionalStr(o.category, 80) ?? undefined,
    sub_category: optionalStr(o.sub_category, 120) ?? undefined,
    surcharge: optionalStr(o.surcharge, 40) ?? undefined,
    court_cost_override: optionalStr(o.court_cost_override, 40) ?? undefined,
    tier_label: optionalStr(o.tier_label, 80) ?? undefined,
  }
}

function normalizeHistory(raw: unknown): CitationEditEntry[] {
  if (!Array.isArray(raw)) return []
  const out: CitationEditEntry[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid edit history')
    const e = entry as Record<string, unknown>
    const editedAt = str(e.editedAt, 40)
    if (!editedAt) throw new Error('Invalid edit history timestamp')
    const rawChanges = Array.isArray(e.changes) ? e.changes : []
    const changes: CitationEditChange[] = []
    for (const c of rawChanges) {
      if (!c || typeof c !== 'object') throw new Error('Invalid edit history change')
      const ch = c as Record<string, unknown>
      if (!FIELD_KEYS.has(String(ch.field))) throw new Error('Invalid edit history field')
      const field = String(ch.field) as keyof CitationFields
      changes.push({
        field,
        from: str(ch.from, 5000),
        to: str(ch.to, 5000),
      })
    }
    out.push({ editedAt, changes })
  }
  return out
}

function fieldsFromRaw(o: Record<string, unknown>): CitationFields {
  return {
    caseNumber: str(o.caseNumber, 100).trim(),
    personName: str(o.personName, 200).trim(),
    date: formatStoredDate(str(o.date, 32)),
    infractions: str(o.infractions, 4000),
    officerNotes: str(o.officerNotes, 8000),
  }
}

/**
 * Validate and normalize one record. Returns null only when allowSkip is true;
 * strict import/backup validation sets allowSkip=false and throws instead.
 */
function normalizeRecord(raw: unknown, allowSkip = false): CitationRecord | null {
  if (!raw || typeof raw !== 'object') {
    if (allowSkip) return null
    throw new Error('Invalid citation record')
  }
  const o = raw as Record<string, unknown>
  const rawCharges = Array.isArray(o.charges) ? o.charges : []
  const charges: CitationCharge[] = []
  for (const c of rawCharges) {
    const n = normalizeCharge(c)
    if (n) charges.push(n)
    else if (!allowSkip) throw new Error('Invalid citation charge')
  }
  const fields = fieldsFromRaw(o)
  const hasAny =
    fields.caseNumber || fields.personName || fields.date || fields.infractions.trim() || fields.officerNotes.trim() || charges.length
  if (!hasAny) {
    if (allowSkip) return null
    throw new Error('Citation record is empty')
  }
  const id = str(o.id, 120).trim()
  if (!id) {
    if (!allowSkip) throw new Error('Citation record is missing an id')
  }
  const createdAt = str(o.createdAt, 40) || new Date().toISOString()
  const rec: CitationRecord = {
    id: id || newCitationId(),
    ...fields,
    charges,
    createdAt,
    history: normalizeHistory(o.history),
  }
  const updatedAt = str(o.updatedAt, 40)
  if (updatedAt) rec.updatedAt = updatedAt
  return rec
}

/** Upgrade records saved by the earlier beta build (v1 field names). */
function migrateStoredRecord(raw: unknown): CitationRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  // Already in the five-field schema.
  if ('caseNumber' in o || 'personName' in o || 'officerNotes' in o || 'infractions' in o) {
    return normalizeRecord(o, true)
  }
  // Legacy v1 schema: citationNumber/subject/issuedAt/vehicle/location/officer/notes.
  const charges: CitationCharge[] = []
  for (const c of Array.isArray(o.charges) ? o.charges : []) {
    const n = normalizeCharge(c)
    if (n) charges.push(n)
  }
  const issued = str(o.issuedAt, 32)
  const notesLines = [
    str(o.location, 300).trim() ? `Location: ${str(o.location, 300).trim()}` : '',
    str(o.officer, 200).trim() ? `Officer: ${str(o.officer, 200).trim()}` : '',
    str(o.notes, 4000).trim(),
  ].filter(Boolean)
  const migrated: Record<string, unknown> = {
    id: str(o.id, 120) || newCitationId(),
    caseNumber: str(o.citationNumber, 100).trim(),
    personName: str(o.subject, 200).trim(),
    date: formatStoredDate(issued),
    infractions: infractionsFromCharges(charges),
    officerNotes: notesLines.join('\n'),
    charges,
    createdAt: str(o.createdAt, 40) || new Date().toISOString(),
    history: [],
  }
  return normalizeRecord(migrated, true)
}

// ---------- backup / restore (validated, atomic) ------------------------------

export type CitationsBackup = {
  app: string
  kind: typeof CITATIONS_BACKUP_KIND
  version: typeof CITATIONS_BACKUP_VERSION
  environment: AppEnvironment
  exportedAt: string
  recordCount: number
  records: CitationRecord[]
  /** Optional personal-data extras (court appointments, draft, preferences) for migration. */
  extras?: unknown
}

export function makeCitationsBackup(
  records: CitationRecord[],
  environment: AppEnvironment,
  exportedAt = new Date().toISOString(),
  extras?: unknown,
): string {
  const backup: CitationsBackup = {
    app: BRAND.productName,
    kind: CITATIONS_BACKUP_KIND,
    version: CITATIONS_BACKUP_VERSION,
    environment,
    exportedAt,
    recordCount: records.length,
    records,
    ...(extras !== undefined ? { extras } : {}),
  }
  return JSON.stringify(backup)
}

/** Strict: any malformed record, duplicate id, or structure error throws. */
export function parseCitationsBackup(text: string): { records: CitationRecord[]; exportedAt: string; environment: string; extras?: unknown } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('Backup is not valid JSON')
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Unsupported backup file')
  const obj = data as Record<string, unknown>
  if (obj.kind !== CITATIONS_BACKUP_KIND) throw new Error('Unsupported backup kind')
  if (obj.version !== CITATIONS_BACKUP_VERSION) throw new Error('Unsupported backup version')
  if (!Array.isArray(obj.records)) throw new Error('Backup has no citations list')
  const records: CitationRecord[] = []
  const seen = new Set<string>()
  for (const item of obj.records) {
    const rec = normalizeRecord(item, false)
    if (!rec) throw new Error('Invalid citation record')
    if (seen.has(rec.id)) throw new Error('Backup contains duplicate citation ids')
    seen.add(rec.id)
    records.push(rec)
  }
  if (typeof obj.recordCount === 'number' && obj.recordCount !== records.length) {
    throw new Error('Backup record count does not match')
  }
  return {
    records,
    exportedAt: str(obj.exportedAt, 40),
    environment: str(obj.environment, 30),
    ...(obj.extras !== undefined ? { extras: obj.extras } : {}),
  }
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
      if (!db.objectStoreNames.contains(DRAFT_STORE)) {
        db.createObjectStore(DRAFT_STORE, { keyPath: 'id' })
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
      const rows: CitationRecord[] = []
      for (const raw of req.result as unknown[]) {
        const rec = migrateStoredRecord(raw)
        if (rec) rows.push(rec)
      }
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

/** Merge imported records by id in one transaction; existing ids update in place. */
export async function importCitationRecords(rows: CitationRecord[]): Promise<{ added: number; updated: number }> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    let added = 0
    let updated = 0
    for (const rec of rows) {
      const req = store.get(rec.id)
      req.onsuccess = () => {
        if (req.result) updated++
        else added++
        store.put(rec)
      }
    }
    tx.oncomplete = () => resolve({ added, updated })
    tx.onerror = () => reject(tx.error ?? new Error('Could not import citations'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not import citations'))
  })
}

export async function loadCitationDraft(): Promise<CitationFields | null> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DRAFT_STORE, 'readonly')
    const req = tx.objectStore(DRAFT_STORE).get(DRAFT_ID)
    req.onsuccess = () => {
      const d = req.result as Partial<CitationDraft> | undefined
      if (!d) {
        resolve(null)
        return
      }
      resolve({
        caseNumber: str(d.caseNumber, 100),
        personName: str(d.personName, 200),
        date: formatStoredDate(str(d.date, 32)),
        infractions: str(d.infractions, 4000),
        officerNotes: str(d.officerNotes, 8000),
      })
    }
    req.onerror = () => reject(req.error ?? new Error('Could not read citation draft'))
  })
}

export async function saveCitationDraft(details: CitationFields): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DRAFT_STORE, 'readwrite')
    const draft: CitationDraft = { id: DRAFT_ID, ...details, updatedAt: new Date().toISOString() }
    tx.objectStore(DRAFT_STORE).put(draft)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not save citation draft'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not save citation draft'))
  })
}

export async function clearCitationDraft(): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DRAFT_STORE, 'readwrite')
    tx.objectStore(DRAFT_STORE).delete(DRAFT_ID)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not clear citation draft'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not clear citation draft'))
  })
}
