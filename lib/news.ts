import { APP_ENV } from './app-env'
import type { NewsCategoryKey } from './news-preferences'

export type NewsStatusCode =
  | 'proposed'
  | 'under-consideration'
  | 'passed-legislature'
  | 'awaiting-governor'
  | 'enacted-not-effective'
  | 'enacted-verify'
  | 'currently-effective'
  | 'amended'
  | 'repealed'
  | 'vetoed'
  | 'failed'
  | 'upcoming'
  | 'reference'
  | 'administrative'
  | 'kdwp'
  | 'case-law'

export type NewsAmendment = {
  fromVersion?: string
  toVersion?: string
  fromUrl?: string
  toUrl?: string
  added: string[]
  removed: string[]
  note?: string
}

export type NewsRepeal = {
  effectiveDate?: string
  replacement?: string
  note?: string
}

export type NewsItem = {
  id: string
  date: string
  title: string
  summary: string
  ksa?: string[]
  severity?: 'info' | 'watch'
  sourceUrl?: string
  sourceName?: string
  /** Legacy category marker retained for older cached items. */
  status?: string
  statusCode?: NewsStatusCode | string
  statusLabel?: string
  category?: string
  effective?: string
  effectiveDate?: string
  /** Explicit official status text, e.g. the last legislative action. */
  lastAction?: string
  lastActionAt?: string
  verifiedAt?: string
  bill?: string
  proposed?: boolean
  enforceable?: boolean
  governorAction?: { status?: string; label?: string; date?: string }
  amendment?: NewsAmendment
  repeal?: NewsRepeal
  sourceHistory?: string[]
  versions?: Array<{ version: string; amendedStatus?: string; document?: string }>
  regulation?: {
    type?: string
    agency?: string
    citations?: string[]
    hearingDate?: string
    effectiveDate?: string
    registerCitation?: string
    issue?: string
    issueDate?: string
    proposed?: boolean
    enforceable?: boolean
  }
  freshness?: {
    fetchedAt?: string
    contentUpdatedAt?: string
    stale?: boolean
    note?: string
  }
  /** Present on generated fixtures/reference snapshots; never invented in UI. */
  stale?: boolean
}

export type NewsViewFilter = 'all' | 'proposed' | 'pending' | 'enacted' | 'upcoming' | 'amendments' | 'repeals' | 'regulations' | 'kdwp' | 'case-law'
export const NEWS_VIEW_FILTERS: Array<{ id: NewsViewFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'proposed', label: 'Proposed' },
  { id: 'pending', label: 'In Progress' },
  { id: 'enacted', label: 'Enacted' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'amendments', label: 'Amendments' },
  { id: 'repeals', label: 'Repeals' },
  { id: 'regulations', label: 'Administrative Regulations' },
  { id: 'kdwp', label: 'KDWP' },
  { id: 'case-law', label: 'Case Law' },
]

export function matchesNewsView(item: NewsItem, view: NewsViewFilter): boolean {
  if (view === 'all') return true
  const code = String(item.statusCode ?? item.status ?? '')
  if (view === 'proposed') return code === 'proposed' || code === 'vetoed' || code === 'failed' || (!!item.proposed && (code === 'administrative' || item.regulation?.type === 'proposed' || item.regulation?.type === 'hearing'))
  if (view === 'pending') return ['under-consideration', 'passed-legislature', 'awaiting-governor'].includes(code)
  if (view === 'enacted') return ['currently-effective', 'enacted-not-effective', 'enacted-verify'].includes(code)
  if (view === 'upcoming') return code === 'upcoming' || code === 'enacted-not-effective' || isUpcoming(item)
  if (view === 'amendments') return code === 'amended' || !!item.amendment || newsCategory(item) === 'amended'
  if (view === 'repeals') return code === 'repealed' || !!item.repeal
  if (view === 'regulations') return code === 'administrative' || code === 'reference' || item.category === 'reference' || item.category === 'administrative'
  if (view === 'kdwp') return code === 'kdwp' || item.category === 'kdwp'
  if (view === 'case-law') return code === 'case-law' || item.category === 'case-law'
  return true
}

/** Independent News preference filter; All News override never removes or discards items. */
export function passesNewsPreferences(item: NewsItem, prefs: import('./news-preferences').NewsPreferences): boolean {
  if (prefs.allNews) return true
  const category = newsPreferenceCategory(item)
  if (category === 'legislative') return prefs.allLegislativeNews
  if (category === 'proposed' || category === 'enacted' || category === 'upcoming' || category === 'amendments' || category === 'repeals') {
    return prefs.allLegislativeNews && prefs.categories[category]
  }
  if (!category) return false
  return prefs.categories[category]
}

export type NewsCategory = 'all' | 'new' | 'amended' | 'repealed' | 'upcoming' | 'reference' | 'other'
export const NEWS_FILTERS: Array<{ id: NewsCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'new', label: 'New laws' },
  { id: 'amended', label: 'Amended' },
  { id: 'repealed', label: 'Repealed' },
  { id: 'upcoming', label: 'Effective dates' },
  { id: 'reference', label: 'Legal references' },
]

/** Distinct labels required for legislative status. Proposed items are never law. */
export const NEWS_STATUS_LABELS: Record<string, string> = {
  proposed: 'Proposed—Not Law',
  'under-consideration': 'Under Consideration',
  'passed-legislature': 'Passed Legislature',
  'awaiting-governor': 'Awaiting Governor',
  'enacted-not-effective': 'Enacted—Not Yet Effective',
  'enacted-verify': 'Enacted—Effective Date Pending Verification',
  'currently-effective': 'Currently Effective',
  amended: 'Amended',
  repealed: 'Repealed',
  vetoed: 'Vetoed',
  failed: 'Failed / Withdrawn',
  upcoming: 'Upcoming',
  reference: 'Legal Reference',
  administrative: 'Administrative Regulation',
  kdwp: 'KDWP Update',
  'case-law': 'Case Law',
}

const KEY = `ksa.news.${APP_ENV}`
const SEEN = `ksa.news.seen.${APP_ENV}`
const HIDDEN = `ksa.news.hidden.${APP_ENV}`
const SYNC = `ksa.news.sync.${APP_ENV}`

/** One-time migration of the legacy unscoped production news state. Beta never reads it. */
function migrateLegacyNewsStorage() {
  if (APP_ENV !== 'production') return
  try {
    if (!localStorage.getItem(KEY)) {
      const legacy = localStorage.getItem('ksa.news')
      if (legacy) localStorage.setItem(KEY, legacy)
    }
    if (!localStorage.getItem(SEEN)) {
      const legacySeen = localStorage.getItem('ksa.news.seen')
      if (legacySeen) localStorage.setItem(SEEN, legacySeen)
    }
    if (!localStorage.getItem(HIDDEN)) {
      const legacyHidden = localStorage.getItem('ksa.news.hidden')
      if (legacyHidden) localStorage.setItem(HIDDEN, legacyHidden)
    }
  } catch {}
}

export type NewsSyncState = {
  lastAttemptAt?: string
  lastSuccessAt?: string
  lastError?: string
  sourceFailures?: string[]
}

function readJsonArray(key: string): string[] {
  try {
    migrateLegacyNewsStorage()
    const value = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function cached(): NewsItem[] {
  try {
    migrateLegacyNewsStorage()
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string') : []
  } catch {
    return []
  }
}

export function seenIds(): string[] {
  return readJsonArray(SEEN)
}

export function hiddenIds(): string[] {
  return readJsonArray(HIDDEN)
}

export function newsSyncState(): NewsSyncState {
  try {
    const parsed = JSON.parse(localStorage.getItem(SYNC) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as NewsSyncState) : {}
  } catch {
    return {}
  }
}

function writeSyncState(patch: Partial<NewsSyncState>) {
  try {
    const next = { ...newsSyncState(), ...patch }
    localStorage.setItem(SYNC, JSON.stringify(next))
  } catch {}
}

export function statusLabel(item: NewsItem): string {
  const code = String(item.statusCode ?? item.status ?? '')
  return item.statusLabel || NEWS_STATUS_LABELS[code] || ''
}

export function isProposedStatus(item: NewsItem): boolean {
  const code = String(item.statusCode ?? item.status ?? '')
  if (item.proposed === true) return true
  return ['proposed', 'under-consideration', 'passed-legislature', 'awaiting-governor'].includes(code)
}

export function newsCategory(item: NewsItem): NewsCategory {
  const code = String(item.statusCode ?? item.status ?? '')
  if (item.category === 'upcoming' || code === 'upcoming' || code === 'enacted-not-effective' || item.id.startsWith('effective-') || item.id.startsWith('warning-')) return 'upcoming'
  if (code === 'amended' || item.id.startsWith('leg-amended') || item.amendment) return 'amended'
  if (code === 'repealed' || item.id.startsWith('leg-repealed')) return 'repealed'
  if (['reference', 'administrative', 'kdwp', 'case-law'].includes(code) || item.id.startsWith('ref-')) return 'reference'
  if (code === 'currently-effective' || code === 'enacted-verify' || code === 'new' || code === 'restored' || item.id.startsWith('disc-') || item.id.startsWith('leg-new')) return 'new'
  return 'other'
}

/** Maps an item onto the officer's independent News preference category. */
export function newsPreferenceCategory(item: NewsItem): NewsCategoryKey | 'legislative' | null {
  const code = String(item.statusCode ?? item.status ?? '')
  if (item.amendment || code === 'amended') return 'amendments'
  if (code === 'repealed' || item.repeal) return 'repeals'
  if (code === 'kdwp' || item.category === 'kdwp' || item.id.startsWith('kdwp-')) return 'kdwp'
  if (code === 'case-law' || item.category === 'case-law' || item.id.startsWith('caselaw-')) return 'case-law'
  if (code === 'administrative' || item.category === 'administrative' || code === 'reference' || item.category === 'reference') return 'regulations'
  if (code === 'currently-effective' || code === 'enacted-verify') return 'enacted'
  if (code === 'enacted-not-effective' || code === 'upcoming' || item.id.startsWith('effective-')) return 'upcoming'
  if (['proposed', 'under-consideration', 'passed-legislature', 'awaiting-governor', 'vetoed', 'failed'].includes(code)) return 'proposed'
  return 'legislative'
}

/** Future explicit effective dates become Upcoming items; wording-only dates do not. */
export function isUpcoming(item: NewsItem, today = new Date().toISOString().slice(0, 10)): boolean {
  const date = item.effectiveDate ?? (/^\d{4}-\d{2}-\d{2}$/.test(String(item.effective ?? '')) ? String(item.effective) : '')
  if (!date) return false
  if (date > today) return true
  return false
}

export function hide(id: string) {
  try {
    migrateLegacyNewsStorage()
    const next = Array.from(new Set([...hiddenIds(), id]))
    localStorage.setItem(HIDDEN, JSON.stringify(next))
  } catch {}
}

/** Dismissed items stay dismissed by id; a status change produces a new id. */
export function dismiss(id: string) {
  hide(id)
}

export function markRead(id: string) {
  markSeen([id])
}

export function markAllRead(ids: string[]) {
  markSeen(ids)
}

/** "3 days ago", so an old item cannot pass for new. */
export function ago(date: string): string {
  const days = Math.floor((Date.now() - new Date(date + 'T12:00:00').getTime()) / 86400000)
  if (Number.isNaN(days)) return date
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  const months = Math.round(days / 30)
  return months <= 1 ? 'a month ago' : `${months} months ago`
}

export function markSeen(ids: string[]) {
  try {
    migrateLegacyNewsStorage()
    const merged = Array.from(new Set([...seenIds(), ...ids]))
    localStorage.setItem(SEEN, JSON.stringify(merged))
  } catch {}
}

function mergeItems(existing: NewsItem[], incoming: NewsItem[]): NewsItem[] {
  const map = new Map<string, NewsItem>()
  for (const item of existing) map.set(item.id, item)
  for (const item of incoming) {
    if (!item || !item.id || !item.title) continue
    map.set(item.id, item)
  }
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/**
 * Bundled copy first, then anything newer when the network answers. A failed
 * fetch records the failure and preserves every cached item. A successful
 * fetch merges incoming items so older verified items are never discarded.
 */
export async function load(): Promise<NewsItem[]> {
  const attemptAt = new Date().toISOString()
  let base: NewsItem[] = cached()
  try {
    const res = await fetch(`./news.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const doc = (await res.json()) as { items?: NewsItem[]; sourceFailures?: string[] }
    const incoming = (doc.items ?? []).filter((i) => i.id && i.title)
    base = mergeItems(base, incoming)
    try {
      localStorage.setItem(KEY, JSON.stringify(base))
      writeSyncState({ lastAttemptAt: attemptAt, lastSuccessAt: new Date().toISOString(), lastError: '', sourceFailures: Array.isArray(doc.sourceFailures) ? doc.sourceFailures : [] })
    } catch {}
  } catch (err) {
    const previous = newsSyncState()
    writeSyncState({
      lastAttemptAt: attemptAt,
      lastSuccessAt: previous.lastSuccessAt,
      lastError: (err as Error)?.message || 'Network unavailable',
      sourceFailures: previous.sourceFailures ?? [],
    })
    /* offline or source failure: cached and bundled items remain available */
  }
  return base
}

/** Statutory citations inside an item, so a search can bridge to the sheet. */
export function codesFor(item: NewsItem): string[] {
  return item.ksa?.length ? item.ksa : (item.summary.match(/\b\d{1,2}-\d{1,4}[a-z]?\b/g) ?? [])
}

/** True when an item concerns a chapter/agency enabled in the Legal Database. */
export function matchesLegalScope(item: NewsItem, chapters: Set<string>, agencies: Set<string>): boolean {
  for (const code of item.ksa ?? []) {
    const ch = String(code).toLowerCase().split('-')[0]
    if (chapters.has(ch)) return true
  }
  const text = `${item.title} ${item.summary}`
  const agencyMatch = text.match(/(?:K\.?A\.?R\.?|agency)\s*(?:115|\d{1,3})-/i)
  if (agencyMatch) {
    const agency = (agencyMatch[0].match(/\d{1,3}/) ?? [])[0]
    if (agency && agencies.has(String(Number.parseInt(agency, 10)))) return true
  }
  return false
}
