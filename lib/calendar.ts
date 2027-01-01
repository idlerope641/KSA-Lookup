// Court Calendar: local-first appointment storage, recurrence expansion,
// iCalendar (.ics) generation and import validation. Kansas is the only active
// state; state/jurisdiction fields are retained for future state modules.
import { APP_ENV } from './app-env'
import { BRAND } from './branding'
import { getStateConfig, ACTIVE_STATE_ID } from './states/registry'

export const CALENDAR_DB_PREFIX = 'ksa-lookup-calendar'
export const CALENDAR_DB_NAME = `${CALENDAR_DB_PREFIX}-${APP_ENV}`
export const CALENDAR_DB_VERSION = 1
const STORE = 'appointments'
export const CALENDAR_DEFAULT_TIMEZONE = 'America/Chicago'

export type AppointmentType =
  | 'municipal' | 'district' | 'traffic' | 'criminal-hearing' | 'trial'
  | 'subpoena' | 'preliminary-hearing' | 'administrative' | 'other' | 'custom'
export type AppointmentStatus = 'scheduled' | 'completed' | 'cancelled' | 'rescheduled'
export type RecurrenceFrequency = 'weekly' | 'biweekly' | 'monthly'

export type CourtRecurrence = {
  frequency: RecurrenceFrequency
  /** Weekly/biweekly interval in weeks (1 = weekly, 2 = biweekly); monthly interval in months. */
  interval: number
  /** Optional last date (inclusive) of the series, YYYY-MM-DD. Omitted = no end date. */
  endDate?: string
}

export type CourtAppointment = {
  id: string
  title: string
  type: AppointmentType
  customType: string
  /** Local calendar date YYYY-MM-DD (no timezone conversion). */
  date: string
  /** Local 24-hour time HH:mm. */
  startTime: string
  endTime: string
  courthouse: string
  courtroom: string
  address: string
  caseNumber: string
  citationIds: string[]
  contact: string
  privateNotes: string
  status: AppointmentStatus
  reminderMinutes: number | null
  recurrence: CourtRecurrence | null
  /** Links an individually edited occurrence back to its recurring series. */
  seriesId?: string
  /** Original occurrence date in the parent series for an override. */
  occurrenceDate?: string
  /** Original date when an appointment was rescheduled. */
  originalDate?: string
  /** Series-only exceptions keyed by original occurrence date. */
  exceptions?: Record<string, { cancelled?: boolean; overrideId?: string }>
  state: string
  jurisdiction: string
  timezone: string
  createdAt: string
  updatedAt: string
  completedAt?: string
}

export type AppointmentOccurrence = {
  key: string
  appointment: CourtAppointment
  /** Date this occurrence is displayed on (override date for moved occurrences). */
  date: string
  occurrenceDate: string
  isRecurring: boolean
  isOverride: boolean
}

export type AppointmentTypeOption = { id: AppointmentType; label: string }
export const APPOINTMENT_TYPES: AppointmentTypeOption[] = [
  { id: 'municipal', label: 'Municipal Court' },
  { id: 'district', label: 'District Court' },
  { id: 'traffic', label: 'Traffic Court' },
  { id: 'criminal-hearing', label: 'Criminal Hearing' },
  { id: 'trial', label: 'Trial' },
  { id: 'subpoena', label: 'Subpoena' },
  { id: 'preliminary-hearing', label: 'Preliminary Hearing' },
  { id: 'administrative', label: 'Administrative Hearing' },
  { id: 'other', label: 'Other Court Appearance' },
  { id: 'custom', label: 'Custom Type' },
]

export const REMINDER_OPTIONS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'No reminder' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 1440, label: '1 day before' },
]

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  scheduled: 'Upcoming',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rescheduled: 'Rescheduled',
}

const YMD = /^\d{4}-\d{2}-\d{2}$/
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

export function isValidYmd(v: unknown): v is string {
  if (typeof v !== 'string' || !YMD.test(v)) return false
  const [y, m, d] = v.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

export function parseYmd(v: string): { y: number; m: number; d: number } {
  const [y, m, d] = v.split('-').map(Number)
  return { y, m, d }
}
export function formatYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
export function addDaysYmd(ymd: string, days: number): string {
  const { y, m, d } = parseYmd(ymd)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}
export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
export function addMonthsClamped(ymd: string, months: number): string {
  const { y, m, d } = parseYmd(ymd)
  const total = (m - 1) + months
  const ny = y + Math.floor(total / 12)
  const nm = ((total % 12) + 12) % 12 + 1
  return formatYmd(ny, nm, Math.min(d, daysInMonth(ny, nm)))
}
export function weekdayYmd(ymd: string): number {
  const { y, m, d } = parseYmd(ymd)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
export function centralDateInput(d = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_DEFAULT_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d)
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
    return `${get('year')}-${get('month')}-${get('day')}`
  } catch {
    return d.toISOString().slice(0, 10)
  }
}

export function appointmentTypeLabel(type: AppointmentType, customType = ''): string {
  if (type === 'custom') return customType.trim() || 'Custom Court Appearance'
  return APPOINTMENT_TYPES.find((t) => t.id === type)?.label ?? 'Court Appearance'
}

export function cleanStr(v: unknown, max = 300): string {
  return typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[<>]/g, '').trim().slice(0, max) : ''
}

function normalizeReminder(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  const clamped = Math.round(n)
  return clamped >= 0 && clamped <= 40320 ? clamped : null
}

export function normalizeRecurrence(raw: unknown): CourtRecurrence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const frequency = o.frequency
  if (frequency !== 'weekly' && frequency !== 'biweekly' && frequency !== 'monthly') return null
  const defaultInterval = frequency === 'biweekly' ? 2 : 1
  const rawInterval = Number(o.interval ?? defaultInterval)
  const interval = frequency === 'biweekly'
    ? 2
    : (Number.isFinite(rawInterval) ? Math.min(12, Math.max(1, Math.round(rawInterval))) : defaultInterval)
  const endDate = isValidYmd(o.endDate) ? o.endDate : undefined
  return { frequency, interval, ...(endDate ? { endDate } : {}) }
}

/** Strictly validate and normalize an appointment from IndexedDB/backup/import. */
export function parseAppointment(raw: unknown, fallbackId?: string): { ok: true; appointment: CourtAppointment } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Appointment must be an object.' }
  const o = raw as Record<string, unknown>
  const id = cleanStr(o.id, 80) || fallbackId || ''
  if (!id || !/^[A-Za-z0-9._:-]+$/.test(id)) return { ok: false, error: 'Appointment has an invalid identifier.' }
  if (!isValidYmd(o.date)) return { ok: false, error: 'Appointment date is invalid.' }
  const startTime = typeof o.startTime === 'string' && HM.test(o.startTime) ? o.startTime : ''
  if (!startTime) return { ok: false, error: 'Appointment start time is invalid.' }
  const endTime = typeof o.endTime === 'string' && HM.test(o.endTime) ? o.endTime : ''
  if (endTime && endTime < startTime) return { ok: false, error: 'Appointment end time cannot be before start time.' }
  const type = APPOINTMENT_TYPES.some((t) => t.id === o.type) ? (o.type as AppointmentType) : 'municipal'
  const status: AppointmentStatus = o.status === 'completed' || o.status === 'cancelled' || o.status === 'rescheduled' ? o.status : 'scheduled'
  const customType = cleanStr(o.customType, 100)
  const title = cleanStr(o.title, 160) || appointmentTypeLabel(type, customType)
  const recurrence = normalizeRecurrence(o.recurrence)
  const seriesId = cleanStr(o.seriesId, 80) || undefined
  const occurrenceDate = isValidYmd(o.occurrenceDate) ? o.occurrenceDate : undefined
  const originalDate = isValidYmd(o.originalDate) ? o.originalDate : undefined
  const citationIds = Array.isArray(o.citationIds)
    ? [...new Set(o.citationIds.map((x) => cleanStr(x, 100)).filter(Boolean))].slice(0, 100)
    : []
  const exceptions: Record<string, { cancelled?: boolean; overrideId?: string }> = {}
  if (o.exceptions && typeof o.exceptions === 'object' && !Array.isArray(o.exceptions)) {
    for (const [key, val] of Object.entries(o.exceptions as Record<string, unknown>)) {
      if (!isValidYmd(key) || !val || typeof val !== 'object') continue
      const e = val as Record<string, unknown>
      const overrideId = cleanStr(e.overrideId, 80) || undefined
      if (e.cancelled === true || overrideId) exceptions[key] = { ...(e.cancelled === true ? { cancelled: true } : {}), ...(overrideId ? { overrideId } : {}) }
    }
  }
  const state = cleanStr(o.state, 8).toLowerCase() || ACTIVE_STATE_ID
  const stateCfg = getStateConfig(state)
  if (!stateCfg) return { ok: false, error: 'Appointment references an unknown state.' }
  const now = new Date().toISOString()
  return {
    ok: true,
    appointment: {
      id,
      title,
      type,
      customType,
      date: o.date,
      startTime,
      endTime,
      courthouse: cleanStr(o.courthouse, 160),
      courtroom: cleanStr(o.courtroom, 80),
      address: cleanStr(o.address, 300),
      caseNumber: cleanStr(o.caseNumber, 100),
      citationIds,
      contact: cleanStr(o.contact, 160),
      privateNotes: cleanStr(o.privateNotes, 2000),
      status,
      reminderMinutes: normalizeReminder(o.reminderMinutes),
      recurrence,
      ...(seriesId ? { seriesId } : {}),
      ...(occurrenceDate ? { occurrenceDate } : {}),
      ...(originalDate ? { originalDate } : {}),
      ...(recurrence && Object.keys(exceptions).length ? { exceptions } : {}),
      state,
      jurisdiction: cleanStr(o.jurisdiction, 120) || stateCfg.terminology.courtSystem,
      timezone: (() => { const t = cleanStr(o.timezone, 80); if (!t) return CALENDAR_DEFAULT_TIMEZONE; try { new Intl.DateTimeFormat('en-US', { timeZone: t }).format(new Date()); return t } catch { return CALENDAR_DEFAULT_TIMEZONE } })(),
      createdAt: typeof o.createdAt === 'string' && !Number.isNaN(Date.parse(o.createdAt)) ? o.createdAt : now,
      updatedAt: typeof o.updatedAt === 'string' && !Number.isNaN(Date.parse(o.updatedAt)) ? o.updatedAt : now,
      ...(status === 'completed' ? { completedAt: typeof o.completedAt === 'string' ? o.completedAt : now } : {}),
    },
  }
}

export function newAppointmentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `appt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function blankAppointmentDraft(partial: Partial<CourtAppointment> = {}): CourtAppointment {
  const now = new Date().toISOString()
  const stateCfg = getStateConfig(ACTIVE_STATE_ID)
  const base: CourtAppointment = {
    id: newAppointmentId(),
    title: '',
    type: 'municipal',
    customType: '',
    date: centralDateInput(),
    startTime: '09:00',
    endTime: '',
    courthouse: '',
    courtroom: '',
    address: '',
    caseNumber: '',
    citationIds: [],
    contact: '',
    privateNotes: '',
    status: 'scheduled',
    reminderMinutes: 30,
    recurrence: null,
    state: ACTIVE_STATE_ID,
    jurisdiction: '',
    timezone: CALENDAR_DEFAULT_TIMEZONE,
    createdAt: now,
    updatedAt: now,
  }
  return { ...base, ...partial, title: partial.title ?? '', state: partial.state || ACTIVE_STATE_ID, jurisdiction: partial.jurisdiction ?? '' }
}

// ---------------------------------------------------------------------------
// IndexedDB persistence (environment-scoped, separate from legal caches)
// ---------------------------------------------------------------------------
let dbPromise: Promise<IDBDatabase> | null = null
function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable on this device.'))
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(calendarDbNameFor(APP_ENV), CALENDAR_DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('date', 'date', { unique: false })
        store.createIndex('seriesId', 'seriesId', { unique: false })
      }
    }
    req.onsuccess = () => {
      const db = req.result
      db.onversionchange = () => { db.close(); dbPromise = null }
      resolve(db)
    }
    req.onerror = () => { dbPromise = null; reject(req.error ?? new Error('Could not open court calendar database.')) }
    req.onblocked = () => { dbPromise = null; reject(new Error('Court calendar database is blocked.')) }
  })
  return dbPromise
}

export function calendarDbNameFor(env: string, stateId = ACTIVE_STATE_ID): string {
  // State is included in the database namespace so future state modules can
  // isolate local appointments; Kansas is the only active state today.
  return `${CALENDAR_DB_PREFIX}-${env}-${stateId}`
}

export async function listAppointments(): Promise<CourtAppointment[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).getAll()
    req.onsuccess = () => {
      const rows: CourtAppointment[] = []
      for (const raw of req.result as unknown[]) {
        const parsed = parseAppointment(raw)
        if (parsed.ok) rows.push(parsed.appointment)
      }
      rows.sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime))
      resolve(rows)
    }
    req.onerror = () => reject(req.error ?? new Error('Could not read court appointments.'))
  })
}

export async function saveAppointment(appointment: CourtAppointment): Promise<CourtAppointment> {
  const parsed = parseAppointment({ ...appointment, updatedAt: new Date().toISOString() })
  if (!parsed.ok) throw new Error(parsed.error)
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(parsed.appointment)
    tx.oncomplete = () => resolve(parsed.appointment)
    tx.onerror = () => reject(tx.error ?? new Error('Could not save court appointment.'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not save court appointment.'))
  })
}

export async function deleteAppointment(id: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('Could not delete court appointment.'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not delete court appointment.'))
  })
}

/** Import validated appointments atomically; duplicate ids update only if newer. */
export async function importAppointments(rows: unknown[]): Promise<{ added: number; updated: number; skipped: number; invalid: number }> {
  const valid: CourtAppointment[] = []
  let invalid = 0
  for (const raw of rows) {
    const parsed = parseAppointment(raw)
    if (parsed.ok) valid.push(parsed.appointment)
    else invalid++
  }
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const store = tx.objectStore(STORE)
    let added = 0, updated = 0, skipped = 0
    for (const appt of valid) {
      const req = store.get(appt.id)
      req.onsuccess = () => {
        const existing = req.result as CourtAppointment | undefined
        if (!existing) { store.put(appt); added++ }
        else if (String(appt.updatedAt) > String(existing.updatedAt ?? '')) { store.put(appt); updated++ }
        else skipped++
      }
    }
    tx.oncomplete = () => resolve({ added, updated, skipped, invalid })
    tx.onerror = () => reject(tx.error ?? new Error('Could not import court appointments.'))
    tx.onabort = () => reject(tx.error ?? new Error('Could not import court appointments.'))
  })
}

// ---------------------------------------------------------------------------
// Recurrence expansion (pure date arithmetic in UTC to avoid DST/leap issues)
// ---------------------------------------------------------------------------
function seriesDatesInRange(series: CourtAppointment, startYmd: string, endYmd: string): string[] {
  const rec = series.recurrence
  if (!rec || series.status === 'cancelled') return []
  const dates: string[] = []
  const hardEnd = rec.endDate && rec.endDate < endYmd ? rec.endDate : endYmd
  if (series.date > hardEnd) return []
  if (rec.frequency === 'weekly' || rec.frequency === 'biweekly') {
    const stepDays = (rec.frequency === 'biweekly' ? 2 : 1) * rec.interval * 7
    let cur = series.date
    // Advance in steps from series start; no stored per-occurrence records.
    let guard = 0
    while (cur <= hardEnd && guard < 10000) {
      guard++
      if (cur >= startYmd) dates.push(cur)
      cur = addDaysYmd(cur, stepDays)
    }
    return dates
  }
  const stepMonths = Math.max(1, rec.interval)
  let k = 0
  let guard = 0
  while (guard < 2400) {
    guard++
    const cur = addMonthsClamped(series.date, k * stepMonths)
    if (cur > hardEnd) break
    if (cur >= startYmd) dates.push(cur)
    k++
  }
  return dates
}

/** Expand appointments (series + overrides + standalone) for a date window. */
export function occurrencesBetween(appointments: CourtAppointment[], startYmd: string, endYmd: string): AppointmentOccurrence[] {
  const out: AppointmentOccurrence[] = []
  const overridesBySeries = new Map<string, CourtAppointment[]>()
  for (const a of appointments) {
    if (a.seriesId && a.occurrenceDate) {
      const list = overridesBySeries.get(a.seriesId) ?? []
      list.push(a)
      overridesBySeries.set(a.seriesId, list)
    }
  }
  for (const a of appointments) {
    if (a.recurrence) {
      const exceptions = a.exceptions ?? {}
      for (const date of seriesDatesInRange(a, startYmd, endYmd)) {
        const ex = exceptions[date]
        if (ex?.cancelled) continue
        if (ex?.overrideId) continue // overridden occurrence is rendered from its override record
        out.push({ key: `${a.id}:${date}`, appointment: a, date, occurrenceDate: date, isRecurring: true, isOverride: false })
      }
      continue
    }
    if (a.seriesId && a.occurrenceDate) {
      // Override occurrence: display at its current date when in range and not cancelled.
      if (a.status === 'cancelled') continue
      if (a.date < startYmd || a.date > endYmd) continue
      out.push({ key: `${a.seriesId}:${a.occurrenceDate}:override:${a.id}`, appointment: a, date: a.date, occurrenceDate: a.occurrenceDate, isRecurring: true, isOverride: true })
      continue
    }
    if (a.status === 'cancelled') continue
    if (a.date >= startYmd && a.date <= endYmd) {
      out.push({ key: `${a.id}:${a.date}`, appointment: a, date: a.date, occurrenceDate: a.date, isRecurring: false, isOverride: false })
    }
  }
  out.sort((x, y) => (x.date + x.appointment.startTime).localeCompare(y.date + y.appointment.startTime))
  return out
}

export function monthWindow(ym: string): { start: string; end: string; year: number; month: number } {
  const [y, m] = ym.split('-').map(Number)
  const start = formatYmd(y, m, 1)
  const end = formatYmd(y, m, daysInMonth(y, m))
  return { start, end, year: y, month: m }
}

export function weekWindow(ymd: string): { start: string; end: string; dates: string[] } {
  const offset = weekdayYmd(ymd)
  const start = addDaysYmd(ymd, -offset)
  const dates = Array.from({ length: 7 }, (_, i) => addDaysYmd(start, i))
  return { start, end: dates[6], dates }
}

/** Next upcoming occurrences across a window; excludes completed/cancelled. */
export function upcomingOccurrences(appointments: CourtAppointment[], fromYmd: string, monthsAhead = 18): AppointmentOccurrence[] {
  const end = addMonthsClamped(fromYmd, monthsAhead)
  return occurrencesBetween(appointments, fromYmd, end)
    .filter((o) => o.appointment.status !== 'completed' && o.appointment.status !== 'cancelled')
}

/** Create an override for a single recurring occurrence (edit individual). */
export function makeOccurrenceOverride(series: CourtAppointment, occurrenceDate: string, patch: Partial<CourtAppointment> = {}): { series: CourtAppointment; override: CourtAppointment } {
  const now = new Date().toISOString()
  const override = parseAppointment({
    ...series,
    ...patch,
    id: newAppointmentId(),
    date: patch.date || occurrenceDate,
    recurrence: null,
    seriesId: series.id,
    occurrenceDate,
    exceptions: undefined,
    status: patch.status || 'scheduled',
    createdAt: now,
    updatedAt: now,
  })
  if (!override.ok) throw new Error(override.error)
  const existing = series.exceptions?.[occurrenceDate]
  const nextSeries = parseAppointment({
    ...series,
    exceptions: { ...(series.exceptions ?? {}), [occurrenceDate]: { ...(existing?.cancelled ? { cancelled: true } : {}), overrideId: override.appointment.id } },
    updatedAt: now,
  })
  if (!nextSeries.ok) throw new Error(nextSeries.error)
  return { series: nextSeries.appointment, override: override.appointment }
}

/** Split a recurring series at an occurrence: earlier occurrences remain on the old series, the selected occurrence and future dates use the new/edited series. */
export function splitSeriesAt(series: CourtAppointment, occurrenceDate: string, patch: Partial<CourtAppointment> = {}): { previous: CourtAppointment; future: CourtAppointment } {
  if (!series.recurrence || occurrenceDate <= series.date) throw new Error('Series split requires an occurrence after the series start.')
  const now = new Date().toISOString()
  const previousParsed = parseAppointment({ ...series, recurrence: { ...series.recurrence, endDate: addDaysYmd(occurrenceDate, -1) }, updatedAt: now })
  const futureParsed = parseAppointment({ ...series, ...patch, id: newAppointmentId(), date: occurrenceDate, exceptions: undefined, createdAt: now, updatedAt: now })
  if (!previousParsed.ok) throw new Error(previousParsed.error)
  if (!futureParsed.ok) throw new Error(futureParsed.error)
  return { previous: previousParsed.appointment, future: futureParsed.appointment }
}

// ---------------------------------------------------------------------------
// iCalendar (.ics) export
// ---------------------------------------------------------------------------
export type CalendarExportOptions = {
  includeTitle?: boolean
  includeCaseNumber?: boolean
  includeCitationIds?: boolean
  includeContact?: boolean
  includePrivateNotes?: boolean
  generatedAt?: Date
}

export type ExportableAppointment = {
  appointment: CourtAppointment
  /** Effective date for a single occurrence if exporting an occurrence override. */
  occurrenceDate?: string
}

function icsEscape(value: string): string {
  // Escape backslashes, commas, semicolons and newlines; strip CR and control
  // characters so untrusted text cannot inject additional iCalendar properties.
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}
function icsFold(line: string): string {
  if (line.length <= 73) return line
  const out: string[] = []
  let rest = line
  out.push(rest.slice(0, 73)); rest = rest.slice(73)
  while (rest.length) { out.push(' ' + rest.slice(0, 72)); rest = rest.slice(72) }
  return out.join('\r\n')
}
function compactDate(ymd: string): string { return ymd.replace(/-/g, '') }
function compactDateTime(ymd: string, hm: string): string {
  return `${compactDate(ymd)}T${hm.replace(':', '')}00`
}
function icsStampUtc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}
function tzidValue(tz: string): string { return tz && /^[A-Za-z0-9_/+.-]+$/.test(tz) ? tz : CALENDAR_DEFAULT_TIMEZONE }

function rruleLine(rec: CourtRecurrence): string {
  const freq = rec.frequency === 'monthly' ? 'MONTHLY' : 'WEEKLY'
  const interval = Math.max(1, Math.min(12, Math.round(rec.interval || 1)))
  const parts = [`FREQ=${freq}`, `INTERVAL=${interval}`]
  if (rec.endDate) parts.push(`UNTIL=${compactDate(rec.endDate)}T235959Z`)
  return `RRULE:${parts.join(';')}`
}

function eventLines(appt: CourtAppointment, options: CalendarExportOptions, occurrenceDate?: string): string[] {
  const tz = tzidValue(appt.timezone)
  const isOverride = !!appt.seriesId && !!appt.occurrenceDate
  const uidBase = appt.seriesId || appt.id
  const uid = `${uidBase}@cophub.app`
  const now = options.generatedAt ?? new Date()
  const date = occurrenceDate || appt.date
  const summaryTitle = options.includeTitle === false ? appointmentTypeLabel(appt.type, appt.customType) : appt.title
  const locationParts = [appt.courthouse, appt.courtroom, appt.address].filter(Boolean)
  const descriptionLines = [`Appointment type: ${appointmentTypeLabel(appt.type, appt.customType)}`]
  if (options.includeCaseNumber && appt.caseNumber) descriptionLines.push(`Case number: ${appt.caseNumber}`)
  if (options.includeCitationIds && appt.citationIds.length) descriptionLines.push(`Linked citations: ${appt.citationIds.join(', ')}`)
  if (options.includeContact && appt.contact) descriptionLines.push(`Contact: ${appt.contact}`)
  if (options.includePrivateNotes && appt.privateNotes) descriptionLines.push(`Private notes: ${appt.privateNotes}`)
  const lines = [
    'BEGIN:VEVENT',
    `UID:${icsEscape(uid)}`,
    `DTSTAMP:${icsStampUtc(now)}`,
    `LAST-MODIFIED:${icsStampUtc(new Date(appt.updatedAt || now.toISOString()))}`,
    'SEQUENCE:0',
    `SUMMARY:${icsEscape(summaryTitle)}`,
    `DTSTART;TZID=${tz}:${compactDateTime(date, appt.startTime)}`,
  ]
  if (appt.endTime && appt.endTime > appt.startTime) lines.push(`DTEND;TZID=${tz}:${compactDateTime(date, appt.endTime)}`)
  else lines.push('DURATION:PT1H')
  if (isOverride) lines.push(`RECURRENCE-ID;TZID=${tz}:${compactDateTime(appt.occurrenceDate!, appt.startTime)}`)
  if (locationParts.length) lines.push(`LOCATION:${icsEscape(locationParts.join(', '))}`)
  if (descriptionLines.length) lines.push(`DESCRIPTION:${icsEscape(descriptionLines.join('\n'))}`)
  if (appt.recurrence && !isOverride) {
    lines.push(rruleLine(appt.recurrence))
    const exdates = Object.entries(appt.exceptions ?? {}).filter(([, e]) => e.cancelled || e.overrideId).map(([d]) => d).sort()
    if (exdates.length) {
      // All-day EXDATE values apply to the series start time; each exception key is an occurrence date.
      lines.push(`EXDATE;TZID=${tz}:${exdates.map((d) => compactDateTime(d, appt.startTime)).join(',')}`)
    }
  }
  if (appt.reminderMinutes !== null && Number.isFinite(appt.reminderMinutes)) {
    const mins = Math.max(0, Math.round(appt.reminderMinutes))
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(summaryTitle)} reminder`, `TRIGGER:-PT${mins}M`, 'END:VALARM')
  }
  lines.push('END:VEVENT')
  return lines
}

/** Generate standards-compliant iCalendar text (CRLF, folded lines, VTIMEZONE, RRULE, VALARM). */
function tzOffsetMinutes(tz: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(at)
    const name = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT+0'
    const m = name.match(/GMT([+-])(\d{2}):?(\d{2})?/)
    if (!m) return 0
    const sign = m[1] === '-' ? -1 : 1
    return sign * (Number(m[2]) * 60 + Number(m[3] || '0'))
  } catch { return 0 }
}
function offsetText(min: number): string {
  const sign = min < 0 ? '-' : '+'
  const abs = Math.abs(min)
  return sign + String(Math.floor(abs / 60)).padStart(2, '0') + String(abs % 60).padStart(2, '0')
}
function vtimezoneLines(tz: string): string[] {
  if (tz === CALENDAR_DEFAULT_TIMEZONE) return [
    'BEGIN:VTIMEZONE', 'TZID:' + tz,
    'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0600', 'TZNAME:CST', 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0600', 'TZOFFSETTO:-0500', 'TZNAME:CDT', 'END:DAYLIGHT',
    'END:VTIMEZONE',
  ]
  const year = new Date().getUTCFullYear()
  const jan = tzOffsetMinutes(tz, new Date(Date.UTC(year, 0, 1, 12)))
  const jul = tzOffsetMinutes(tz, new Date(Date.UTC(year, 6, 1, 12)))
  if (jan === jul) {
    const off = offsetText(jan)
    return ['BEGIN:VTIMEZONE', 'TZID:' + tz, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:' + off, 'TZOFFSETTO:' + off, 'TZNAME:LOCAL', 'END:STANDARD', 'END:VTIMEZONE']
  }
  const stdMin = Math.min(jan, jul), dstMin = Math.max(jan, jul)
  return ['BEGIN:VTIMEZONE', 'TZID:' + tz,
    'BEGIN:STANDARD', 'DTSTART:19701101T020000', 'TZOFFSETFROM:' + offsetText(dstMin), 'TZOFFSETTO:' + offsetText(stdMin), 'END:STANDARD',
    'BEGIN:DAYLIGHT', 'DTSTART:19700308T020000', 'TZOFFSETFROM:' + offsetText(stdMin), 'TZOFFSETTO:' + offsetText(dstMin), 'END:DAYLIGHT', 'END:VTIMEZONE']
}
export function buildIcs(appointments: CourtAppointment[], options: CalendarExportOptions = {}): string {
  const now = options.generatedAt ?? new Date()
  const tz = CALENDAR_DEFAULT_TIMEZONE
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//${BRAND.productName}//Court Calendar//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(`${BRAND.productName} Court Calendar`)}`,
    `X-WR-TIMEZONE:${tz}`,
    ...vtimezoneLines(tz),
  ]
  const seen = new Set<string>()
  for (const appt of appointments) {
    if (!appt || appt.status === 'cancelled') continue
    const normalized = parseAppointment(appt)
    if (!normalized.ok) continue
    const a = normalized.appointment
    const dedupeKey = `${a.id}|${a.occurrenceDate || ''}|${a.date}|${a.startTime}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    lines.push(...eventLines(a, options))
  }
  lines.push('END:VCALENDAR')
  return lines.map(icsFold).join('\r\n') + '\r\n'
}

export function exportFileName(appt?: CourtAppointment): string {
  const base = appt ? `${appt.date}-${appointmentTypeLabel(appt.type, appt.customType)}` : `cophub-court-calendar-${centralDateInput()}`
  return `${base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'court-appearance'}.ics`
}

export async function saveIcsFile(content: string, fileName: string, directOpen = false): Promise<'shared' | 'downloaded' | 'cancelled'> {
  if (directOpen && /iPhone|iPad|iPod/.test(navigator.userAgent) && navigator.serviceWorker?.controller) {
    const id = crypto.randomUUID()
    const channel = new MessageChannel()
    const ready = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => { channel.port1.close(); resolve(false) }, 1200)
      channel.port1.onmessage = (event) => { clearTimeout(timer); channel.port1.close(); resolve(event.data === true) }
      navigator.serviceWorker.controller?.postMessage({ type: 'LOCAL_CALENDAR_FILE', id, content }, [channel.port2])
    })
    if (ready) {
      const registration = await navigator.serviceWorker.getRegistration()
      if (registration) {
        const url = new URL('local-calendar/' + id + '.ics', registration.scope)
        const link = document.createElement('a')
        link.href = url.href
        link.target = '_self'
        document.body.appendChild(link)
        link.click()
        link.remove()
        return 'shared'
      }
    }
  }
  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([content], fileName, { type: 'text/calendar' })
      const data: ShareData = { files: [file], title: fileName }
      const canShare = typeof navigator.canShare === 'function' ? navigator.canShare(data) : true
      if (canShare) {
        await navigator.share(data)
        return 'shared'
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return 'cancelled'
    }
  }
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' })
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

/** Validate iCalendar export settings: calendar files are one-way exports, not sync. */
export function calendarExportWarning(options: CalendarExportOptions): string {
  const sensitive = [options.includeCaseNumber && 'case number', options.includeCitationIds && 'linked citation identifiers', options.includeContact && 'contact information', options.includePrivateNotes && 'private notes'].filter(Boolean)
  return `Exported calendar files are one-way snapshots, not two-way sync. Rescheduling or cancelling later in ${BRAND.productName} will not automatically update or remove an event already imported into Apple Calendar, Google Calendar or Outlook. External calendars may synchronize exported event data to personal or organizational cloud accounts.${sensitive.length ? ` You selected additional sensitive fields: ${sensitive.join(', ')}.` : ' Case numbers, linked citations, contact information and private notes are excluded by default.'}`
}
