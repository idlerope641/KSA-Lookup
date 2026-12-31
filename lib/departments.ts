import rawDefault from '../data/departments/atchison.json'
import { APP_ENV } from './app-env'

export type SpeedBand = { band: string; fine: string }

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
  /** ISO date/time of this department profile revision (for shared-profile previews). */
  revision?: string
}

export const DEPARTMENT_STORAGE_KEY = `ksa.department.${APP_ENV}`

export const DEFAULT_DEPARTMENT: DepartmentProfile = normalizeProfileUnchecked(rawDefault)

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

function normalizeProfileUnchecked(raw: unknown): DepartmentProfile {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const ord = (o.ordinances && typeof o.ordinances === 'object' ? o.ordinances : {}) as Record<string, unknown>
  const name = str(o.name, 120) || 'Department'
  return {
    schema: 1,
    id: str(o.id, 80) || slug(name),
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
    ...(str(o.revision, 40) ? { revision: str(o.revision, 40) } : {}),
  }
}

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
  const ord = (o.ordinances && typeof o.ordinances === 'object' ? o.ordinances : {}) as Record<string, unknown>
  const profile = normalizeProfileUnchecked({
    ...o,
    name,
    id: str(o.id, 80) || slug(name),
    speedBands: bands,
    ordinances: { traffic: str(ord.traffic, 60), criminal: str(ord.criminal, 60) },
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
