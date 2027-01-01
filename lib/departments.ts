import rawDefault from '../data/departments/atchison.json'
import { APP_ENV } from './app-env'
import type { AppointmentType } from './calendar'

export type SpeedBand = { band: string; fine: string }

export type CourthousePreset = {
  id: string
  /** Courthouse display name, e.g. Atchison Municipal Court. */
  name: string
  /** Optional shorter dropdown label, e.g. Municipal Court. Falls back to name. */
  menuLabel: string
  /** Appointment type applied when this preset is selected. */
  appointmentType: AppointmentType | ''
  address: string
  courtroom: string
  /** Preferred court weekdays: 0 = Sunday ... 6 = Saturday. */
  courtDays: number[]
  /** Default start time as 24-hour HH:mm, or blank when no default exists. */
  defaultStartTime: string
  /** Optional default end time as 24-hour HH:mm. */
  defaultEndTime: string
  /** Optional default reminder in minutes before the appointment. */
  reminderMinutes: number | null
  /** IANA time zone for this courthouse. */
  timezone: string
}

export type DepartmentProfile = {
  schema: 1
  id: string
  name: string
  shortName: string
  city: string
  state: string
  courtCost: number
  schoolZoneAdd: number
  speedBands: SpeedBand[]
  ordinances: { traffic: string; criminal: string }
  notes: string
  /** Department-specific courthouse presets and court scheduling defaults. */
  courtPresets: CourthousePreset[]
  /** ISO date/time of this department profile revision (for shared-profile previews). */
  revision?: string
}

export const DEPARTMENT_STORAGE_KEY = `ksa.department.${APP_ENV}`
export const DEFAULT_COURT_TIMEZONE = 'America/Chicago'

const APPOINTMENT_TYPE_IDS: readonly string[] = [
  'municipal', 'district', 'traffic', 'criminal-hearing', 'trial', 'subpoena',
  'preliminary-hearing', 'administrative', 'other', 'custom',
]
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

function str(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'department'
}

function validTimezone(value: string): boolean {
  if (!value || value.length > 80 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date())
    return true
  } catch {
    return false
  }
}

function normalizePreset(raw: unknown, index: number): { preset: CourthousePreset | null; error?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { preset: null, error: `Courthouse preset ${index + 1} must be an object.` }
  const o = raw as Record<string, unknown>
  const name = str(o.name, 120)
  if (!name) return { preset: null, error: `Courthouse preset ${index + 1} needs a courthouse name.` }
  const menuLabel = str(o.menuLabel, 60)
  const rawType = str(o.appointmentType, 40)
  if (rawType && !APPOINTMENT_TYPE_IDS.includes(rawType)) return { preset: null, error: `Courthouse preset "${name}" has an invalid appointment type.` }
  const address = str(o.address, 220)
  const courtroom = str(o.courtroom, 80)
  const rawDays = Array.isArray(o.courtDays) ? o.courtDays : []
  const courtDays: number[] = []
  for (const d of rawDays) {
    const n = Number(d)
    if (Number.isInteger(n) && n >= 0 && n <= 6 && !courtDays.includes(n)) courtDays.push(n)
  }
  courtDays.sort((a, b) => a - b)
  const defaultStartTime = str(o.defaultStartTime, 5)
  const defaultEndTime = str(o.defaultEndTime, 5)
  if (defaultStartTime && !TIME_RE.test(defaultStartTime)) return { preset: null, error: `Courthouse preset "${name}" has an invalid default start time.` }
  if (defaultEndTime && !TIME_RE.test(defaultEndTime)) return { preset: null, error: `Courthouse preset "${name}" has an invalid default end time.` }
  const rawReminder = o.reminderMinutes
  let reminderMinutes: number | null = null
  if (rawReminder !== null && rawReminder !== undefined && rawReminder !== '') {
    const n = Number(rawReminder)
    if (!Number.isFinite(n) || n < 0 || n > 40320) return { preset: null, error: `Courthouse preset "${name}" has an invalid default reminder.` }
    reminderMinutes = Math.round(n)
  }
  const timezone = str(o.timezone, 80) || DEFAULT_COURT_TIMEZONE
  if (!validTimezone(timezone)) return { preset: null, error: `Courthouse preset "${name}" has an invalid time zone.` }
  const rawId = str(o.id, 80)
  const id = rawId && /^[A-Za-z0-9._:-]+$/.test(rawId) ? rawId : `${slug(name)}-${index + 1}`
  return { preset: { id, name, menuLabel, appointmentType: rawType as AppointmentType | '', address, courtroom, courtDays, defaultStartTime, defaultEndTime, reminderMinutes, timezone } }
}

function parseCourtPresets(raw: unknown, strict: boolean): { presets: CourthousePreset[]; error?: string } {
  if (raw === undefined || raw === null) return { presets: [] }
  if (!Array.isArray(raw)) return strict ? { presets: [], error: 'Court presets must be a list.' } : { presets: [] }
  if (raw.length > 50) return strict ? { presets: [], error: 'Profile may include up to 50 courthouse presets.' } : { presets: [] }
  const presets: CourthousePreset[] = []
  const seenIds = new Set<string>()
  for (let i = 0; i < raw.length; i++) {
    const { preset, error } = normalizePreset(raw[i], i)
    if (!preset) {
      if (strict) return { presets: [], error: error || 'Invalid courthouse preset.' }
      continue
    }
    let unique = preset.id
    let n = 2
    while (seenIds.has(unique)) unique = `${preset.id}-${n++}`
    seenIds.add(unique)
    presets.push({ ...preset, id: unique })
  }
  return { presets }
}

const RAW_DEFAULT_PRESETS = parseCourtPresets((rawDefault as unknown as Record<string, unknown>).courtPresets, false).presets
/** Owner-provided Atchison PD courthouse preferences (not independently verified official data). */
export const ATCHISON_COURT_PRESETS: CourthousePreset[] = RAW_DEFAULT_PRESETS.map((p) => ({ ...p, courtDays: [...p.courtDays] }))

function normalizeProfileUnchecked(raw: unknown): DepartmentProfile {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const ord = (o.ordinances && typeof o.ordinances === 'object' ? o.ordinances : {}) as Record<string, unknown>
  const name = str(o.name, 120) || 'Department'
  const id = str(o.id, 80) || slug(name)
  const presetResult = parseCourtPresets(o.courtPresets, false)
  const courtPresets = o.courtPresets === undefined && (id === 'atchison-ks' || name.toLowerCase() === 'atchison police department')
    ? ATCHISON_COURT_PRESETS.map((p) => ({ ...p, courtDays: [...p.courtDays] }))
    : presetResult.presets
  return {
    schema: 1,
    id,
    name,
    shortName: str(o.shortName, 60) || name,
    city: str(o.city, 80),
    state: str(o.state, 20),
    courtCost: typeof o.courtCost === 'number' && Number.isFinite(o.courtCost) ? o.courtCost : 80.5,
    schoolZoneAdd: typeof o.schoolZoneAdd === 'number' && Number.isFinite(o.schoolZoneAdd) ? o.schoolZoneAdd : 10,
    speedBands: Array.isArray(o.speedBands)
      ? (o.speedBands as unknown[])
          .map((b) => {
            const row = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>
            return { band: str(row.band, 40), fine: str(row.fine, 23) }
          })
          .filter((b) => b.band && b.fine)
      : [],
    ordinances: {
      traffic: str(ord.traffic, 60),
      criminal: str(ord.criminal, 60),
    },
    notes: str(o.notes, 300),
    courtPresets,
    ...(str(o.revision, 40) ? { revision: str(o.revision, 40) } : {}),
  }
}

export const DEFAULT_DEPARTMENT: DepartmentProfile = normalizeProfileUnchecked(rawDefault)

export type ProfileParseResult = { ok: true; profile: DepartmentProfile } | { ok: false; error: string }

/** Strict validation for imported department profiles; never invents values. */
export function parseDepartmentProfile(raw: unknown): ProfileParseResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Profile must be a JSON object.' }
  const o = raw as Record<string, unknown>
  if (o.schema !== undefined && o.schema !== 1) return { ok: false, error: 'Unsupported department profile schema.' }
  const name = str(o.name, 120)
  if (!name) return { ok: false, error: 'Profile is missing a department name.' }
  if (typeof o.courtCost !== 'number' || !Number.isFinite(o.courtCost) || o.courtCost < 0 || o.courtCost > 2000) {
    return { ok: false, error: 'Court cost must be a number between 0 and 2000.' }
  }
  if (typeof o.schoolZoneAdd !== 'number' || !Number.isFinite(o.schoolZoneAdd) || o.schoolZoneAdd < 0 || o.schoolZoneAdd > 2000) {
    return { ok: false, error: 'School-zone add must be a number between 0 and 2000.' }
  }
  if (!Array.isArray(o.speedBands) || o.speedBands.length > 30) {
    return { ok: false, error: 'Profile may include up to 30 speeding bands.' }
  }
  const bands: SpeedBand[] = []
  for (const item of o.speedBands) {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const band = str(row.band, 40)
    const fine = str(row.fine, 23)
    if (!band) return { ok: false, error: 'Each speeding band needs a label.' }
    if (fine !== 'M/A' && !/^\$\d+(?:\.\d{1,2})?$/.test(fine)) {
      return { ok: false, error: `Speeding fine for "${band}" must be a dollar amount or M/A.` }
    }
    bands.push({ band, fine })
  }
  const presetResult = parseCourtPresets(o.courtPresets, true)
  if (presetResult.error) return { ok: false, error: presetResult.error }
  const ord = (o.ordinances && typeof o.ordinances === 'object' ? o.ordinances : {}) as Record<string, unknown>
  const profile = normalizeProfileUnchecked({
    ...o,
    name,
    id: str(o.id, 80) || slug(name),
    speedBands: bands,
    ordinances: { traffic: str(ord.traffic, 60), criminal: str(ord.criminal, 60) },
    ...(o.courtPresets === undefined ? {} : { courtPresets: presetResult.presets }),
  })
  return { ok: true, profile }
}

export const DEPARTMENT_PROMPT_KEY = `ksa.department.prompt.${APP_ENV}`

export function departmentPromptSeen(): boolean {
  try { return !!localStorage.getItem(DEPARTMENT_PROMPT_KEY) } catch { return false }
}
export function markDepartmentPromptSeen(choice: 'setup' | 'import' | 'later' = 'later'): void {
  try { localStorage.setItem(DEPARTMENT_PROMPT_KEY, choice) } catch {}
}

const DEPARTMENT_MIGRATION_KEY = `ksa.department.migration.${APP_ENV}`

export function loadDepartmentProfile(): DepartmentProfile | null {
  try {
    const raw = localStorage.getItem(DEPARTMENT_STORAGE_KEY)
    if (raw) {
      const parsed = parseDepartmentProfile(JSON.parse(raw))
      return parsed.ok ? parsed.profile : null
    }
    // Decide migration once, the first time this browser runs the optional-profile
    // version. Without this marker, a brand-new user who later saves settings or
    // favorites would be mistaken for a legacy Atchison user on the next reload.
    if (localStorage.getItem(DEPARTMENT_MIGRATION_KEY)) return null
    const legacy = !!(localStorage.getItem('ksa.settings') || localStorage.getItem('kslaw.favorites') || localStorage.getItem('ksa.citations.lastExport'))
    if (legacy) {
      saveDepartmentProfile(DEFAULT_DEPARTMENT)
      localStorage.setItem(DEPARTMENT_MIGRATION_KEY, 'legacy-atchison')
      return DEFAULT_DEPARTMENT
    }
    localStorage.setItem(DEPARTMENT_MIGRATION_KEY, 'new-no-profile')
    return null
  } catch {
    return null
  }
}

export function saveDepartmentProfile(profile: DepartmentProfile): void {
  localStorage.setItem(DEPARTMENT_STORAGE_KEY, JSON.stringify(profile))
}

export function clearDepartmentProfile(): void {
  localStorage.removeItem(DEPARTMENT_STORAGE_KEY)
}

export function departmentProfileFile(profile: DepartmentProfile): string {
  return `ksa-department-${slug(profile.id || profile.name)}.json`
}

export function departmentMatchesDefault(profile: DepartmentProfile): boolean {
  return JSON.stringify(profile) === JSON.stringify(DEFAULT_DEPARTMENT)
}

/** Human-readable regular court schedule note for a preset, when configured. */
export function presetScheduleNote(preset: CourthousePreset | null | undefined): string {
  if (!preset) return ''
  const days = Array.from(new Set(preset.courtDays)).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort((a, b) => a - b)
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  if (!days.length || !preset.defaultStartTime) return ''
  const names = days.map((d) => `${dayNames[d]}s`)
  const dayText = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const [hRaw, mRaw] = preset.defaultStartTime.split(':')
  const h = Number(hRaw), m = Number(mRaw)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return ''
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 === 0 ? 12 : h % 12
  return `Regular court schedule: ${dayText} at ${hour}:${String(m).padStart(2, '0')} ${ampm}.`
}
