// Independent legislative/regulatory News preferences. Kept separate from the
// officer's Legal Database search coverage so they can follow outside topics.
import { APP_ENV } from './app-env'

export const NEWS_PREFS_KEY = `ksa.newsprefs.${APP_ENV}`

export type NewsCategoryKey = 'proposed' | 'enacted' | 'upcoming' | 'amendments' | 'repeals' | 'regulations' | 'kdwp' | 'case-law'
export const NEWS_PREFERENCE_CATEGORIES: Array<{ key: NewsCategoryKey; label: string; description: string }> = [
  { key: 'proposed', label: 'Proposed Legislation', description: 'Newly introduced bills, committee referrals, hearings and amendments under consideration.' },
  { key: 'enacted', label: 'Enacted Laws', description: 'Bills passed by both chambers, gubernatorial actions and newly enacted statutes.' },
  { key: 'upcoming', label: 'Upcoming Effective Dates', description: 'Enacted laws and regulations awaiting their verified effective dates.' },
  { key: 'amendments', label: 'Amendments', description: 'Amended statutes with previous and updated wording.' },
  { key: 'repeals', label: 'Repeals', description: 'Repealed statutes and revoked regulations, kept as historical references.' },
  { key: 'regulations', label: 'Administrative Regulations', description: 'Proposed, adopted, amended, emergency and revoked K.A.R. regulations.' },
  { key: 'kdwp', label: 'KDWP Updates', description: 'Kansas Department of Wildlife and Parks notices, seasons and emergency restrictions.' },
  { key: 'case-law', label: 'Case Law', description: 'Authoritative Kansas appellate case-law metadata updates where accessible.' },
]

export type NewsPreferences = {
  schema: 1
  /** Show all statewide legislative categories, including categories disabled below. */
  allNews: boolean
  /** General legislative feed toggle: newly introduced, passed, vetoed and failed measures. */
  allLegislativeNews: boolean
  /** Show News relevant to enabled KSA chapters/KAR agencies first/by default. */
  myLegalCategories: boolean
  categories: Record<NewsCategoryKey, boolean>
  updatedAt: string
}

const DEFAULT_CATEGORIES: Record<NewsCategoryKey, boolean> = {
  proposed: true, enacted: true, upcoming: true, amendments: true, repeals: true,
  regulations: true, kdwp: true, 'case-law': true,
}

export function defaultNewsPreferences(): NewsPreferences {
  return { schema: 1, allNews: false, allLegislativeNews: true, myLegalCategories: true, categories: { ...DEFAULT_CATEGORIES }, updatedAt: '' }
}

export function normalizeNewsPreferences(raw: unknown): NewsPreferences | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.schema !== undefined && o.schema !== 1) return null
  const cats = (o.categories && typeof o.categories === 'object' ? o.categories : {}) as Record<string, unknown>
  return {
    schema: 1,
    allNews: !!o.allNews,
    allLegislativeNews: o.allLegislativeNews === undefined ? true : !!o.allLegislativeNews,
    myLegalCategories: o.myLegalCategories === undefined ? true : !!o.myLegalCategories,
    categories: Object.fromEntries(NEWS_PREFERENCE_CATEGORIES.map(({ key }) => [key, cats[key] === undefined ? true : !!cats[key]])) as Record<NewsCategoryKey, boolean>,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : '',
  }
}

export function loadNewsPreferences(): NewsPreferences {
  try {
    const raw = localStorage.getItem(NEWS_PREFS_KEY)
    if (!raw) return defaultNewsPreferences()
    return normalizeNewsPreferences(JSON.parse(raw)) ?? defaultNewsPreferences()
  } catch { return defaultNewsPreferences() }
}

export function saveNewsPreferences(prefs: NewsPreferences): NewsPreferences {
  const normalized = normalizeNewsPreferences({ ...prefs, updatedAt: new Date().toISOString() }) ?? defaultNewsPreferences()
  try { localStorage.setItem(NEWS_PREFS_KEY, JSON.stringify(normalized)) } catch {}
  return normalized
}

export function newsPrefsSummary(prefs: NewsPreferences): string {
  if (prefs.allNews) return 'All News override is ON'
  const enabled = NEWS_PREFERENCE_CATEGORIES.filter((c) => prefs.categories[c.key]).length
  return `${enabled} of ${NEWS_PREFERENCE_CATEGORIES.length} categories${prefs.myLegalCategories ? ' · My Legal Categories prioritized' : ''}`
}
