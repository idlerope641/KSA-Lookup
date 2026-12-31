// Personal-data extras included in the encrypted citation backup for migration
// between origins (for example GitHub Pages -> Cloudflare Pages). Everything
// here is local-only data: court appointments, citation draft and preferences.
import { APP_ENV } from './app-env'
import { loadCitationDraft, saveCitationDraft, type CitationFields } from './citations'
import { importAppointments, listAppointments, parseAppointment } from './calendar'

export const PERSONAL_EXTRAS_SCHEMA = 1

export type PersonalBackupExtras = {
  schema: typeof PERSONAL_EXTRAS_SCHEMA
  appVersion?: string
  appointments?: unknown[]
  citationDraft?: CitationFields | null
  preferences?: Record<string, string>
  onboardingComplete?: boolean
}

const PREF_KEYS: string[] = [
  `ksa.department.${APP_ENV}`,
  `ksa.fines.${APP_ENV}`,
  `ksa.fines.draft.${APP_ENV}`,
  `ksa.legalprefs.${APP_ENV}`,
  `ksa.newsprefs.${APP_ENV}`,
  `ksa.news.${APP_ENV}`,
  `ksa.department.prompt.${APP_ENV}`,
  'ksa.settings',
  'kslaw.favorites',
  'ksa.welcome.v1',
  'ksa.news.seen',
  'ksa.news.hidden',
  'ksa.news',
  'ksa.citations.lastExport',
  'ksa.seenRelease',
]
const NON_JSON_KEYS = new Set([
  'ksa.welcome.v1',
  `ksa.department.prompt.${APP_ENV}`,
  'ksa.citations.lastExport',
  'ksa.seenRelease',
])

const DRAFT_FIELDS: Array<keyof CitationFields> = ['caseNumber', 'personName', 'date', 'infractions', 'officerNotes']
const MAX_PREF_BYTES = 400_000

export async function collectPersonalExtras(appVersion?: string): Promise<PersonalBackupExtras> {
  const extras: PersonalBackupExtras = { schema: PERSONAL_EXTRAS_SCHEMA, ...(appVersion ? { appVersion } : {}) }
  try {
    const appointments = await listAppointments()
    // Re-parse through the validator so only normalized appointment objects are exported.
    extras.appointments = appointments.map((a) => parseAppointment(a)).filter((r) => r.ok).map((r) => (r as { ok: true; appointment: unknown }).appointment)
  } catch {
    /* IndexedDB unavailable: export the rest */
  }
  try {
    extras.citationDraft = await loadCitationDraft()
  } catch {
    /* ignore */
  }
  try {
    const preferences: Record<string, string> = {}
    for (const key of PREF_KEYS) {
      const value = localStorage.getItem(key)
      if (typeof value === 'string' && value.length <= MAX_PREF_BYTES) preferences[key] = value
    }
    if (Object.keys(preferences).length) extras.preferences = preferences
    extras.onboardingComplete = !!localStorage.getItem('ksa.welcome.v1')
  } catch {
    /* ignore */
  }
  return extras
}

function normalizeDraft(raw: unknown): CitationFields | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const out = {} as CitationFields
  for (const key of DRAFT_FIELDS) {
    const v = o[key]
    if (v !== undefined && typeof v !== 'string') return null
    out[key] = typeof v === 'string' ? v.slice(0, key === 'officerNotes' || key === 'infractions' ? 8000 : 400) : ''
  }
  return out
}

export type RestorePersonalResult = {
  appointmentsAdded: number
  appointmentsUpdated: number
  appointmentsSkipped: number
  appointmentsInvalid: number
  draftRestored: boolean
  preferencesRestored: number
  preferencesSkipped: number
  preferencesInvalid: number
}

/** Validate and restore personal extras without overwriting existing preferences. */
export async function restorePersonalExtras(raw: unknown): Promise<RestorePersonalResult> {
  const result: RestorePersonalResult = {
    appointmentsAdded: 0,
    appointmentsUpdated: 0,
    appointmentsSkipped: 0,
    appointmentsInvalid: 0,
    draftRestored: false,
    preferencesRestored: 0,
    preferencesSkipped: 0,
    preferencesInvalid: 0,
  }
  if (raw === undefined || raw === null) return result
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Backup extras are invalid')
  const extras = raw as Record<string, unknown>
  if (extras.schema !== undefined && extras.schema !== PERSONAL_EXTRAS_SCHEMA) throw new Error('Unsupported backup extras version')

  if (extras.appointments !== undefined) {
    if (!Array.isArray(extras.appointments)) throw new Error('Backup appointments list is invalid')
    // Validate every appointment before writing anything (safe migration rollback).
    const valid: unknown[] = []
    for (const item of extras.appointments) {
      if (parseAppointment(item).ok) valid.push(item)
      else result.appointmentsInvalid++
    }
    if (valid.length) {
      const imported = await importAppointments(valid)
      result.appointmentsAdded = imported.added
      result.appointmentsUpdated = imported.updated
      result.appointmentsSkipped = imported.skipped
    }
  }

  if (extras.citationDraft !== undefined && extras.citationDraft !== null) {
    const draft = normalizeDraft(extras.citationDraft)
    if (draft) {
      const existing = await loadCitationDraft().catch(() => null)
      if (!existing) {
        await saveCitationDraft(draft)
        result.draftRestored = true
      }
    }
  }

  if (extras.preferences !== undefined) {
    if (!extras.preferences || typeof extras.preferences !== 'object' || Array.isArray(extras.preferences)) {
      throw new Error('Backup preferences are invalid')
    }
    const prefs = extras.preferences as Record<string, unknown>
    for (const [key, value] of Object.entries(prefs)) {
      if (!PREF_KEYS.includes(key) || typeof value !== 'string' || value.length > MAX_PREF_BYTES) {
        result.preferencesInvalid++
        continue
      }
      if (!NON_JSON_KEYS.has(key)) {
        try {
          JSON.parse(value)
        } catch {
          result.preferencesInvalid++
          continue
        }
      }
      try {
        if (localStorage.getItem(key) !== null) {
          result.preferencesSkipped++
          continue
        }
        localStorage.setItem(key, value)
        result.preferencesRestored++
      } catch {
        result.preferencesInvalid++
      }
    }
  }
  if (extras.onboardingComplete === true) {
    try {
      if (!localStorage.getItem('ksa.welcome.v1')) {
        localStorage.setItem('ksa.welcome.v1', new Date().toISOString())
        result.preferencesRestored++
      }
    } catch {
      /* ignore */
    }
  }

  try {
    window.dispatchEvent(new CustomEvent('ksa-personal-restored'))
    window.dispatchEvent(new CustomEvent('ksa-calendar-changed'))
  } catch {
    /* ignore */
  }
  return result
}
