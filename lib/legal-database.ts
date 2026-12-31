// Verified Legal Database metadata (89 KSA chapters, 117 KAR agencies),
// enforcement presets and environment-scoped search preferences.
import raw from '../data/legal-database.json'
import { APP_ENV } from './app-env'

export type LegalChapter = {
  id: string
  officialTitle: string
  title: string
  sourceUrl: string
  sections: number
  active: number
  repealed: number
  inactive: number
  bytes: number
}

export type LegalAgency = {
  id: string
  name: string
  policies: number
  effective: number
  inactive: number
  bytes: number
}

type LegalDatabaseMeta = {
  schema: number
  generatedAt: string
  source: { ksa: string; kar: string }
  chapters: LegalChapter[]
  agencies: LegalAgency[]
}

export const LEGAL_DATABASE = raw as unknown as LegalDatabaseMeta
export const LEGAL_CHAPTERS = LEGAL_DATABASE.chapters
export const LEGAL_AGENCIES = LEGAL_DATABASE.agencies
export const ALL_CHAPTER_IDS = LEGAL_CHAPTERS.map((c) => c.id)
export const ALL_AGENCY_IDS = LEGAL_AGENCIES.map((a) => a.id)

export const LEGAL_PREFS_KEY = `ksa.legalprefs.${APP_ENV}`

export type EnforcementPresetId = 'general' | 'patrol' | 'sheriff' | 'kdwp' | 'abc' | 'highway-patrol' | 'criminal-investigator' | 'all' | 'custom'

export type LegalPreferences = {
  schema: 1
  preset: EnforcementPresetId
  /** Original preset retained when manual changes make the current preset Custom. */
  basePreset?: Exclude<EnforcementPresetId, 'custom'>
  chapters: string[]
  agencies: string[]
  updatedAt: string
}

export type EnforcementPreset = {
  id: EnforcementPresetId
  label: string
  description: string
  chapters?: string[]
  agencies?: string[]
}

// Presets only configure individual chapter/agency switches and may always be
// customized. Chapter numbers refer to verified titles in legal-database.json;
// sets intentionally overlap and include common cross-references.
const PRESET_DEFS: EnforcementPreset[] = [
  {
    id: 'general',
    label: 'General Law Enforcement',
    description: 'Recommended starting point for patrol officers and deputies: motor vehicles, criminal law/procedure, family and minors, wildlife, alcohol, protective proceedings, civil protection orders, public health and core regulatory agencies. Fully customizable.',
    chapters: ['8', '20', '21', '22', '23', '32', '38', '39', '40', '41', '47', '59', '60', '65'],
    agencies: ['10', '14', '22', '23', '37', '109', '115'],
  },
  {
    id: 'patrol',
    label: 'Patrol Officer',
    description: 'Traffic, criminal, alcohol, wildlife, juvenile and public-health field enforcement chapters with ABC, KDWP and KBI regulations.',
    chapters: ['8', '20', '21', '22', '32', '38', '39', '40', '41', '47', '65'],
    agencies: ['10', '14', '23', '92', '115'],
  },
  {
    id: 'sheriff',
    label: 'Sheriff’s Deputy',
    description: 'Patrol chapters plus courts, civil procedure, probate, corrections/juvenile and county-related enforcement regulations.',
    chapters: ['8', '18', '19', '20', '21', '22', '23', '32', '38', '39', '40', '41', '47', '58', '59', '60', '61', '65'],
    agencies: ['10', '14', '16', '22', '23', '44', '92', '115', '123'],
  },
  {
    id: 'kdwp',
    label: 'KDWP Officer',
    description: 'Wildlife, parks, waters, agriculture/animal health, criminal procedure and field-related traffic/alcohol provisions.',
    chapters: ['2', '8', '21', '22', '32', '47', '65', '82a'],
    agencies: ['4', '5', '9', '23', '115'],
  },
  {
    id: 'abc',
    label: 'ABC Agent',
    description: 'Alcohol, criminal, tax, consumer protection, minors and public-health chapters with ABC, revenue, lottery and gaming regulations.',
    chapters: ['8', '21', '22', '38', '41', '50', '65', '79'],
    agencies: ['13', '14', '16', '92', '111', '112'],
  },
  {
    id: 'highway-patrol',
    label: 'Highway Patrol',
    description: 'Vehicles, criminal procedure, insurance, transportation, revenue and alcohol with KHP, KDOT, KBI and ABC regulations.',
    chapters: ['8', '21', '22', '40', '41', '49', '66', '68', '75', '79'],
    agencies: ['10', '14', '16', '22', '36', '37', '92'],
  },
  {
    id: 'criminal-investigator',
    label: 'Criminal Investigator',
    description: 'Criminal law/procedure, courts, minors, consumer protection, health, insurance and revenue with investigative agencies.',
    chapters: ['20', '21', '22', '38', '40', '41', '44', '50', '59', '65', '75', '79'],
    agencies: ['10', '14', '16', '22', '37', '44', '92', '123'],
  },
  {
    id: 'all',
    label: 'All Kansas Laws',
    description: 'Every verified K.S.A. chapter and every published K.A.R. agency.',
    chapters: ALL_CHAPTER_IDS,
    agencies: ALL_AGENCY_IDS,
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Your own chapter and agency selections.',
  },
]

const chapterSet = new Set(ALL_CHAPTER_IDS)
const agencySet = new Set(ALL_AGENCY_IDS)

function canonicalChapters(ids: Iterable<string>): string[] {
  const set = new Set([...ids].filter((id) => chapterSet.has(id)))
  return ALL_CHAPTER_IDS.filter((id) => set.has(id))
}
function canonicalAgencies(ids: Iterable<string>): string[] {
  const set = new Set([...ids].filter((id) => agencySet.has(id)))
  return ALL_AGENCY_IDS.filter((id) => set.has(id))
}

export function defaultLegalPreferences(): LegalPreferences {
  return { ...legalPreferencesForPreset('general'), updatedAt: '' }
}

export function legalPreferencesForPreset(id: EnforcementPresetId): LegalPreferences {
  if (id === 'custom') return { schema: 1, preset: 'custom', basePreset: 'general', chapters: [...ALL_CHAPTER_IDS], agencies: [...ALL_AGENCY_IDS], updatedAt: '' }
  const def = PRESET_DEFS.find((p) => p.id === id)
  if (!def || !def.chapters || !def.agencies) return legalPreferencesForPreset('general')
  return {
    schema: 1,
    preset: id,
    chapters: canonicalChapters(def.chapters),
    agencies: canonicalAgencies(def.agencies),
    updatedAt: new Date().toISOString(),
  }
}

function matchesPreset(preset: EnforcementPreset, chapters: string[], agencies: string[]): boolean {
  if (!preset.chapters || !preset.agencies) return false
  const pc = canonicalChapters(preset.chapters)
  const pa = canonicalAgencies(preset.agencies)
  return pc.length === chapters.length && pa.length === agencies.length && pc.every((id, i) => chapters[i] === id) && pa.every((id, i) => agencies[i] === id)
}

function inferPreset(chapters: string[], agencies: string[], requested?: string): EnforcementPresetId {
  for (const preset of PRESET_DEFS) {
    if (preset.id !== 'custom' && matchesPreset(preset, chapters, agencies)) return preset.id
  }
  if (requested === 'custom') return 'custom'
  return 'custom'
}

export function normalizeLegalPreferences(raw: unknown): LegalPreferences | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.schema !== undefined && o.schema !== 1) return null
  if (!Array.isArray(o.chapters) || !Array.isArray(o.agencies)) return null
  const chapters = canonicalChapters(o.chapters.map(String))
  const agencies = canonicalAgencies(o.agencies.map(String))
  const requested = typeof o.preset === 'string' && PRESET_DEFS.some((p) => p.id === o.preset) ? (o.preset as EnforcementPresetId) : 'custom'
  const preset = inferPreset(chapters, agencies, requested)
  const rawBase = typeof o.basePreset === 'string' && PRESET_DEFS.some((p) => p.id === o.basePreset && p.id !== 'custom') ? (o.basePreset as Exclude<EnforcementPresetId, 'custom'>) : undefined
  const basePreset = preset === 'custom' ? (rawBase ?? (requested !== 'custom' ? (requested as Exclude<EnforcementPresetId, 'custom'>) : undefined)) : undefined
  return {
    schema: 1,
    preset,
    ...(basePreset ? { basePreset } : {}),
    chapters,
    agencies,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : '',
  }
}

const APP_LEGACY_KEYS = ['ksa.welcome.v1', 'ksa.settings', 'kslaw.favorites', 'ksa.citations.lastExport', 'ksa.news', 'ksa.news.seen', 'ksa.news.hidden']

/** Existing users keep their previous all-laws behavior; genuinely new users receive General Law Enforcement. */
export function isExistingAppUser(): boolean {
  try {
    if (APP_LEGACY_KEYS.some((k) => !!localStorage.getItem(k))) return true
    if (localStorage.getItem(`ksa.department.${APP_ENV}`) || localStorage.getItem(`ksa.fines.${APP_ENV}`)) return true
    return false
  } catch { return false }
}

export function loadLegalPreferences(): LegalPreferences {
  try {
    const raw = localStorage.getItem(LEGAL_PREFS_KEY)
    if (raw) {
      const parsed = normalizeLegalPreferences(JSON.parse(raw))
      if (parsed) return parsed
    }
    const initial = isExistingAppUser()
      ? { schema: 1 as const, preset: 'all' as const, chapters: [...ALL_CHAPTER_IDS], agencies: [...ALL_AGENCY_IDS], updatedAt: '' }
      : defaultLegalPreferences()
    const saved = saveLegalPreferences(initial)
    return saved
  } catch {
    return defaultLegalPreferences()
  }
}

export function saveLegalPreferences(prefs: LegalPreferences): LegalPreferences {
  const normalized = normalizeLegalPreferences({ ...prefs, updatedAt: new Date().toISOString() }) ?? defaultLegalPreferences()
  try { localStorage.setItem(LEGAL_PREFS_KEY, JSON.stringify(normalized)) } catch {}
  return normalized
}

export const ENFORCEMENT_PRESETS: EnforcementPreset[] = PRESET_DEFS

export function presetDefinition(id: EnforcementPresetId): EnforcementPreset | undefined {
  return PRESET_DEFS.find((p) => p.id === id)
}

export function prefsWithChapters(prefs: LegalPreferences, chapters: string[]): LegalPreferences {
  const nextChapters = canonicalChapters(chapters)
  return withInferredPreset(prefs, nextChapters, prefs.agencies)
}

export function prefsWithAgencies(prefs: LegalPreferences, agencies: string[]): LegalPreferences {
  const nextAgencies = canonicalAgencies(agencies)
  return withInferredPreset(prefs, prefs.chapters, nextAgencies)
}

function withInferredPreset(prefs: LegalPreferences, chapters: string[], agencies: string[]): LegalPreferences {
  const inferred = inferPreset(chapters, agencies, 'custom')
  const priorBase = prefs.preset !== 'custom' ? prefs.preset : prefs.basePreset
  const basePreset = inferred === 'custom' ? (priorBase ?? 'general') : undefined
  return {
    ...prefs,
    chapters,
    agencies,
    preset: inferred,
    ...(basePreset ? { basePreset } : {}),
    updatedAt: new Date().toISOString(),
  }
}

export function prefsForPreset(id: EnforcementPresetId, current?: LegalPreferences): LegalPreferences {
  if (id === 'custom') {
    if (!current) return legalPreferencesForPreset('custom')
    const priorBase = current.preset !== 'custom' ? current.preset : current.basePreset
    return { ...current, preset: 'custom', ...(priorBase ? { basePreset: priorBase } : {}), updatedAt: new Date().toISOString() }
  }
  return legalPreferencesForPreset(id)
}

export function filterSearchResultsByScope<T extends { ksa_code?: string | null; reference_type?: string; reference_id?: string; reference_citation?: string }>(list: T[], prefs: LegalPreferences, searchAll = false): T[] {
  if (searchAll) return list
  const chapters = new Set(prefs.chapters)
  const agencies = new Set(prefs.agencies)
  return list.filter((item) => {
    if (item.ksa_code) {
      const chapter = String(item.ksa_code).toLowerCase().split('-')[0]
      if (chapters.size < ALL_CHAPTER_IDS.length && !chapters.has(chapter)) return false
    }
    if (item.reference_type === 'kar') {
      const source = String(item.reference_id ?? item.reference_citation ?? '')
      const m = source.match(/(?:kar:)?(\d+)-/i)
      if (m && agencies.size < ALL_AGENCY_IDS.length && !agencies.has(String(Number.parseInt(m[1], 10)))) return false
    }
    return true
  })
}

export function legalPrefsSummary(prefs: LegalPreferences): { chapters: number; agencies: number; totalChapters: number; totalAgencies: number; restricted: boolean } {
  return {
    chapters: prefs.chapters.length,
    agencies: prefs.agencies.length,
    totalChapters: ALL_CHAPTER_IDS.length,
    totalAgencies: ALL_AGENCY_IDS.length,
    restricted: prefs.chapters.length < ALL_CHAPTER_IDS.length || prefs.agencies.length < ALL_AGENCY_IDS.length,
  }
}
