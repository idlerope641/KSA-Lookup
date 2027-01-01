// Secure invitation department-profile provisioning: allowlisted snapshot,
// validation, local installation and comparison helpers. This module never
// includes citations, calendar appointments, citizen data, notes, auth or
// membership state. Server-side encryption/access control lives in Supabase.
import {
  DEPARTMENT_STORAGE_KEY, markDepartmentPromptSeen, parseDepartmentProfile,
  type CourthousePreset, type DepartmentProfile, type SpeedBand,
} from './departments'
import {
  FINE_SCHEDULE_STORAGE_KEY, parseSharedFineSchedule, saveActiveFines,
  type ActiveFine,
} from './fine-schedule'

export const DEPARTMENT_PROVISIONING_SCHEMA_VERSION = 1
export const MAX_PROVISIONING_JSON_BYTES = 2_000_000
export const PENDING_DEPARTMENT_PROVISIONING_KEY = 'ksa.department.provisioning.pending.v1'
export const DEPARTMENT_PROVISIONED_EVENT = 'ksa-department-provisioned'

export type DepartmentProvisioningSnapshot = {
  schema: 1
  generatedAt: string
  profile: DepartmentProfile
  fineSchedule: ActiveFine[]
}

export type ProvisioningParseResult<T> = { ok: true; value: T } | { ok: false; error: string }

const PROFILE_KEYS = new Set([
  'schema', 'id', 'name', 'shortName', 'city', 'state', 'courtCost', 'schoolZoneAdd',
  'speedBands', 'ordinances', 'notes', 'courtPresets', 'revision',
])
const PRESET_KEYS = new Set([
  'id', 'name', 'menuLabel', 'appointmentType', 'address', 'courtroom',
  'courtDays', 'defaultStartTime', 'defaultEndTime', 'reminderMinutes', 'timezone',
])
const FINE_KEYS = new Set([
  'id', 'statute', 'statuteTitle', 'ordinance', 'tier', 'offense', 'fine', 'surcharge',
  'courtCost', 'mustAppear', 'noCourtCost', 'speedBand', 'notes', 'sourceName',
  'sourceType', 'flaggedAtActivation', 'activatedAt',
])
const ORDINANCE_KEYS = new Set(['traffic', 'criminal'])
const SNAPSHOT_KEYS = new Set(['schema', 'generatedAt', 'profile', 'fineSchedule'])
const APPOINTMENT_TYPES = new Set(['municipal', 'district', 'traffic', 'criminal-hearing', 'trial', 'subpoena', 'preliminary-hearing', 'administrative', 'other', 'custom', ''])

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function onlyKeys(obj: Record<string, unknown>, allowed: Set<string>, label: string): string | null {
  const extra = Object.keys(obj).filter((k) => !allowed.has(k))
  return extra.length ? `${label} contains unsupported field(s): ${extra.slice(0, 5).join(', ')}` : null
}
function cloneProfile(profile: DepartmentProfile): DepartmentProfile {
  return {
    schema: 1,
    id: profile.id,
    name: profile.name,
    shortName: profile.shortName,
    city: profile.city,
    state: profile.state,
    courtCost: profile.courtCost,
    schoolZoneAdd: profile.schoolZoneAdd,
    speedBands: profile.speedBands.map((b) => ({ ...b })),
    ordinances: { traffic: profile.ordinances.traffic, criminal: profile.ordinances.criminal },
    notes: profile.notes,
    courtPresets: profile.courtPresets.map((p) => ({ ...p, courtDays: [...p.courtDays] })),
    ...(profile.revision ? { revision: profile.revision } : {}),
  }
}
function cloneFine(row: ActiveFine): ActiveFine {
  return {
    id: row.id, statute: row.statute, statuteTitle: row.statuteTitle, ordinance: row.ordinance,
    tier: row.tier, offense: row.offense, fine: row.fine, surcharge: row.surcharge,
    courtCost: row.courtCost, mustAppear: row.mustAppear, noCourtCost: row.noCourtCost,
    speedBand: row.speedBand, notes: row.notes, sourceName: row.sourceName,
    sourceType: row.sourceType, flaggedAtActivation: [...row.flaggedAtActivation],
    activatedAt: row.activatedAt,
  }
}

/** Build an explicit-allowlist snapshot from the administrator's local profile + active fine schedule. */
export function buildDepartmentProvisioningSnapshot(
  profile: DepartmentProfile | null | undefined,
  fines: ActiveFine[],
  generatedAt = new Date().toISOString(),
): ProvisioningParseResult<DepartmentProvisioningSnapshot> {
  if (!profile) return { ok: false, error: 'Configure a valid department profile before including it in an invitation.' }
  const parsedProfile = parseDepartmentProfile(profile)
  if (!parsedProfile.ok) return { ok: false, error: parsedProfile.error }
  const parsedFines = parseSharedFineSchedule(fines)
  if (!parsedFines.ok) return { ok: false, error: parsedFines.error }
  const snapshot: DepartmentProvisioningSnapshot = {
    schema: DEPARTMENT_PROVISIONING_SCHEMA_VERSION,
    generatedAt,
    profile: cloneProfile(parsedProfile.profile),
    fineSchedule: parsedFines.rows.map(cloneFine),
  }
  const bytes = new TextEncoder().encode(JSON.stringify(snapshot)).byteLength
  if (bytes > MAX_PROVISIONING_JSON_BYTES) return { ok: false, error: 'Department profile is too large to include in an invitation (maximum 2 MB).' }
  return { ok: true, value: snapshot }
}

/** Strict allowlist validation for a provisioning snapshot received from the server or about to be sent. */
export function validateDepartmentProvisioningSnapshot(raw: unknown): ProvisioningParseResult<DepartmentProvisioningSnapshot> {
  if (!isObject(raw)) return { ok: false, error: 'Department profile payload must be an object.' }
  const topErr = onlyKeys(raw, SNAPSHOT_KEYS, 'Department profile payload')
  if (topErr) return { ok: false, error: topErr }
  if (raw.schema !== DEPARTMENT_PROVISIONING_SCHEMA_VERSION) return { ok: false, error: 'Unsupported department provisioning schema.' }
  if (typeof raw.generatedAt !== 'string' || raw.generatedAt.length > 40) return { ok: false, error: 'Department profile payload timestamp is invalid.' }
  if (!isObject(raw.profile)) return { ok: false, error: 'Department profile section is missing.' }
  const prof = raw.profile
  const profErr = onlyKeys(prof, PROFILE_KEYS, 'Department profile')
  if (profErr) return { ok: false, error: profErr }
  if (isObject(prof.ordinances)) {
    const ordErr = onlyKeys(prof.ordinances, ORDINANCE_KEYS, 'Ordinances')
    if (ordErr) return { ok: false, error: ordErr }
  } else return { ok: false, error: 'Ordinances section is missing.' }
  if (Array.isArray(prof.speedBands)) {
    for (const band of prof.speedBands) {
      if (!isObject(band) || Object.keys(band).some((k) => k !== 'band' && k !== 'fine')) return { ok: false, error: 'Speeding bands contain unsupported fields.' }
    }
  }
  if (Array.isArray(prof.courtPresets)) {
    for (const preset of prof.courtPresets) {
      if (!isObject(preset)) return { ok: false, error: 'Courthouse preset is invalid.' }
      const presetErr = onlyKeys(preset, PRESET_KEYS, 'Courthouse preset')
      if (presetErr) return { ok: false, error: presetErr }
      if (typeof preset.appointmentType === 'string' && !APPOINTMENT_TYPES.has(preset.appointmentType)) return { ok: false, error: 'Courthouse preset has an invalid appointment type.' }
      if (Array.isArray(preset.courtDays) && (!preset.courtDays.every((d) => Number.isInteger(d) && d >= 0 && d <= 6) || new Set(preset.courtDays).size !== preset.courtDays.length)) return { ok: false, error: 'Courthouse preset has invalid court days.' }
      if (preset.reminderMinutes !== null && preset.reminderMinutes !== undefined && (typeof preset.reminderMinutes !== 'number' || !Number.isFinite(preset.reminderMinutes) || preset.reminderMinutes < 0 || preset.reminderMinutes > 40320)) return { ok: false, error: 'Courthouse preset has an invalid reminder.' }
    }
  } else return { ok: false, error: 'Courthouse presets must be a list.' }
  const parsedProfile = parseDepartmentProfile(prof)
  if (!parsedProfile.ok) return { ok: false, error: parsedProfile.error }
  if (!Array.isArray(raw.fineSchedule)) return { ok: false, error: 'Fine schedule section must be a list.' }
  if (raw.fineSchedule.length > 5000) return { ok: false, error: 'Fine schedule is too large (maximum 5000 entries).' }
  for (const row of raw.fineSchedule) {
    if (!isObject(row)) return { ok: false, error: 'Fine schedule row is malformed.' }
    const rowErr = onlyKeys(row, FINE_KEYS, 'Fine schedule row')
    if (rowErr) return { ok: false, error: rowErr }
  }
  const parsedFines = parseSharedFineSchedule(raw.fineSchedule)
  if (!parsedFines.ok) return { ok: false, error: parsedFines.error }
  const snapshot: DepartmentProvisioningSnapshot = {
    schema: DEPARTMENT_PROVISIONING_SCHEMA_VERSION,
    generatedAt: raw.generatedAt,
    profile: cloneProfile(parsedProfile.profile),
    fineSchedule: parsedFines.rows.map(cloneFine),
  }
  if (new TextEncoder().encode(JSON.stringify(snapshot)).byteLength > MAX_PROVISIONING_JSON_BYTES) return { ok: false, error: 'Department profile payload is too large.' }
  return { ok: true, value: snapshot }
}

export type DepartmentProvisioningSummary = {
  departmentName: string
  shortName: string
  courtCost: number
  schoolZoneAdd: number
  fineCount: number
  speedBandCount: number
  courtPresetCount: number
  ordinancesTraffic: string
  ordinancesCriminal: string
  notes: string
  revision: string
  presetNames: string[]
  fineSamples: Array<{ offense: string; fine: string; surcharge: string; courtCost: string; mustAppear: boolean }>
  speedBands: SpeedBand[]
}

export function summarizeDepartmentProvisioning(snapshot: DepartmentProvisioningSnapshot): DepartmentProvisioningSummary {
  const p = snapshot.profile
  return {
    departmentName: p.name, shortName: p.shortName, courtCost: p.courtCost, schoolZoneAdd: p.schoolZoneAdd,
    fineCount: snapshot.fineSchedule.length, speedBandCount: p.speedBands.length,
    courtPresetCount: p.courtPresets.length, ordinancesTraffic: p.ordinances.traffic,
    ordinancesCriminal: p.ordinances.criminal, notes: p.notes, revision: p.revision || snapshot.generatedAt,
    presetNames: p.courtPresets.map((c: CourthousePreset) => c.name),
    fineSamples: snapshot.fineSchedule.slice(0, 8).map((f) => ({ offense: f.offense || f.statute || f.ordinance || 'Fine entry', fine: f.fine, surcharge: f.surcharge, courtCost: f.courtCost, mustAppear: f.mustAppear })),
    speedBands: p.speedBands.map((b) => ({ ...b })),
  }
}

export function summarizeExistingDepartment(profile: DepartmentProfile, fines: ActiveFine[]): DepartmentProvisioningSummary {
  return summarizeDepartmentProvisioning({ schema: 1, generatedAt: profile.revision || new Date().toISOString(), profile, fineSchedule: fines })
}

function setRawOrRemove(key: string, value: string | null) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value) } catch {}
}

/**
 * Install a validated snapshot locally using existing department/fine-schedule
 * storage. All validation happens before writes; prior local values are
 * restored if anything fails. Dispatches ksa-department-provisioned so the app
 * shell reloads department state without a page reload.
 */
export function installDepartmentProvisioningSnapshot(raw: unknown): ProvisioningParseResult<{ profile: DepartmentProfile; fineSchedule: ActiveFine[] }> {
  const validated = validateDepartmentProvisioningSnapshot(raw)
  if (!validated.ok) return validated
  const snapshot = validated.value
  let prevDept: string | null = null, prevFines: string | null = null
  try { prevDept = localStorage.getItem(DEPARTMENT_STORAGE_KEY); prevFines = localStorage.getItem(FINE_SCHEDULE_STORAGE_KEY) } catch {}
  try {
    const profile: DepartmentProfile = { ...cloneProfile(snapshot.profile), revision: snapshot.profile.revision || snapshot.generatedAt }
    const fineSchedule = snapshot.fineSchedule.map(cloneFine)
    // Write both keys; restore previous values if either write fails.
    localStorage.setItem(DEPARTMENT_STORAGE_KEY, JSON.stringify(profile))
    try {
      saveActiveFines(fineSchedule)
    } catch (err) {
      setRawOrRemove(DEPARTMENT_STORAGE_KEY, prevDept)
      throw err
    }
    markDepartmentPromptSeen('import')
    try { window.dispatchEvent(new CustomEvent(DEPARTMENT_PROVISIONED_EVENT, { detail: { departmentName: profile.name, fineCount: fineSchedule.length } })) } catch {}
    return { ok: true, value: { profile, fineSchedule } }
  } catch {
    setRawOrRemove(DEPARTMENT_STORAGE_KEY, prevDept)
    setRawOrRemove(FINE_SCHEDULE_STORAGE_KEY, prevFines)
    return { ok: false, error: 'Could not save the department profile on this device. Your existing data was not changed.' }
  }
}

export type PendingDepartmentProvisioning = { invitationId: string; departmentName: string; userId: string | null; startedAt: string; retryMode?: 'fetch' | 'ack_installed' | 'ack_skip' }
export function loadPendingDepartmentProvisioning(): PendingDepartmentProvisioning | null {
  try {
    const raw = localStorage.getItem(PENDING_DEPARTMENT_PROVISIONING_KEY)
    if (!raw) return null
    const o = JSON.parse(raw) as Record<string, unknown>
    if (!o || typeof o.invitationId !== 'string' || typeof o.departmentName !== 'string' || typeof o.startedAt !== 'string') return null
    return {
      invitationId: o.invitationId, departmentName: o.departmentName, userId: typeof o.userId === 'string' ? o.userId : null, startedAt: o.startedAt,
      retryMode: o.retryMode === 'ack_installed' || o.retryMode === 'ack_skip' ? o.retryMode : 'fetch',
    }
  } catch { return null }
}
export function savePendingDepartmentProvisioning(entry: { invitationId: string; departmentName: string; userId: string | null; retryMode?: 'fetch' | 'ack_installed' | 'ack_skip' }): void {
  try { localStorage.setItem(PENDING_DEPARTMENT_PROVISIONING_KEY, JSON.stringify({ ...entry, startedAt: new Date().toISOString() })) } catch {}
}
export function clearPendingDepartmentProvisioning(): void {
  try { localStorage.removeItem(PENDING_DEPARTMENT_PROVISIONING_KEY) } catch {}
}

export function provisioningStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'awaiting_redemption': return 'Profile included — awaiting redemption'
    case 'awaiting_installation': return 'Awaiting installation'
    case 'installed': return 'Successfully installed'
    case 'failed': return 'Installation failed'
    case 'skipped_existing': return 'Retained existing profile (not installed)'
    case 'expired': return 'Expired — profile removed'
    case 'revoked': return 'Revoked — profile removed'
    default: return status || 'Not included'
  }
}
