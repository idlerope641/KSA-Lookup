'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { search, keyOf, offenses, offenseCards, legalReferences, suggestions } from '../lib/search'
import { isLegalReference, caseLawReferences, legalReferenceCounts } from '../lib/references'
import { referenceNews } from '../lib/reference-news'
import { legislativeNewsItems, legislativeNewsMeta } from '../lib/legislative-news'
import { type Filter, type FineTier, type Offense, type Tab } from '../lib/types'
import { clearDepartmentProfile, loadDepartmentProfile, saveDepartmentProfile, type DepartmentProfile } from '../lib/departments'
import { DEPARTMENT_PROVISIONED_EVENT } from '../lib/department-provisioning'
import { ago, cached as cachedNews, codesFor, dismiss, hiddenIds, isProposedStatus, isUpcoming, load as loadNews, markAllRead, markSeen, matchesLegalScope, matchesNewsView, newsSyncState, passesNewsPreferences, seenIds, statusLabel, NEWS_VIEW_FILTERS, type NewsItem, type NewsSyncState, type NewsViewFilter } from '../lib/news'
import { legislativeItems, lastSyncedLabel, statuteFor, statutesByCode, sync } from '../lib/statutes'
import { formatDateTime, formatMonthDayYear, formatTime12, isFuture, isReached } from '../lib/dates'
import {
  applyCitationEdit,
  chargeFromOffense,
  citationLabel,
  deleteCitationRecord,
  listCitationRecords,
  newCitationId,
  saveCitationRecord,
  totalsForCharges,
  type CitationFields,
  type CitationRecord,
} from '../lib/citations'
import { enrichChargesText, enrichCitationRecordCharges } from '../lib/citation-statutes'
import { CitationsPanel } from './citation-ui'
import { CourtCalendarPanel } from './court-calendar'
import { AdminPanel } from './admin-panel'
import { readInviteTokenFromLocation } from './account-settings'
import { CLOUD_CONFIG, checkIsAdmin, consumeAuthRedirectFromUrl, getValidSession, isCloudConfigured, isR2Configured, refreshEntitlementToken, TEST_PRO_ACCESS, verifyCachedEntitlement, type CloudSession } from '../lib/cloud'
import { refreshSourceStatusFromR2, SOURCE_STATUS_REFRESH_EVENT } from '../lib/source-status'
import { effectiveTierFromClaims, isPremiumTier, type EntitlementClaims } from '../lib/entitlement'
import { listAppointments, type CourtAppointment } from '../lib/calendar'
import { LegalDatabaseSettings } from './legal-database'
import { NewsPreferencesSettings } from './news-preferences'
import { SettingsPanel } from './settings-panel'
import { SearchBar } from './search-bar'
import { DepartmentSetupDialog } from './department-setup-step'
import { defaultLegalPreferences, filterSearchResultsByScope, isExistingAppUser, legalPrefsSummary, loadLegalPreferences, prefsForPreset, presetDefinition, saveLegalPreferences, type EnforcementPresetId, type LegalPreferences } from '../lib/legal-database'
import { loadNewsPreferences, saveNewsPreferences, newsPrefsSummary, type NewsPreferences } from '../lib/news-preferences'
import { departmentPromptSeen, markDepartmentPromptSeen } from '../lib/departments'
import { FullKsaResults } from './full-ksa'
import { FullKarResults } from './full-kar'
import { applyActiveFine, importedOffensesFromFines, importedSpeedBands, loadActiveFines, moneyValue, parseFineTiers, searchImportedOffenses, surchargeValue, type ActiveFine } from '../lib/fine-schedule'
import { WelcomeDialog } from './welcome'
import tenCodes from '../data/tencodes.json'
import phonetic from '../data/phonetic.json'
import statuteGuidesData from '../data/statute-guides.json'

type StatuteGuide = {
  title?: string
  requirements: string[]
  exceptions?: string[]
  documentation?: string[]
  related?: string[]
}
const STATUTE_GUIDES = ((statuteGuidesData as { guides?: Record<string, StatuteGuide> }).guides) ?? {}
import searchMeta from '../data/search-meta.json'
import karFullCoverage from '../data/kar-full/coverage.json'
import { BRAND } from '../lib/branding'
import { installBannerCopy } from '../lib/desktop-ui.mjs'
import { LegalProvider } from './legal-provider'
import { LegalAcceptanceGate, LegalSyncBanner } from './legal-acceptance-gate'
import { LookupAccuracyNotice, ReportInaccuracyButton } from './feature-notice'
import PillIdentifier from './pill-identifier'
import { LookupDashboard } from './lookup-dashboard'
import { DesktopSidebar } from './desktop-sidebar'
import { categoryById, categoryResultFilter, filterForCategory, isDashboardVisible, navTabs, shouldRestoreDashboardOnQueryChange, tabLabel, type LookupCategoryId } from '../lib/lookup-ui.mjs'
import { chooseChargeGroupIndex, findChargeLocation, scrollDeltaForVisibility, shouldShowCitationBasket, shouldShowInstallBanner } from '../lib/citation-workflow.mjs'

const FAV_KEY = 'kslaw.favorites'
const EXACT_STATUTE_RE = /^(?:k\.?\s*s\.?\s*a\.?\s*)?\d{1,3}[a-z]?\s*[-\u2010-\u2015]\s*\d[\d,]*(?:[a-z]?)(?:\s*\([a-z0-9]+\))*\s*\.?$/i
const EXACT_KAR_RE = /^(?:k\.?\s*a\.?\s*r\.?\s*)?\d+-\d+[a-z]?-\d+[a-z]?\s*\.?$/i
const EXACT_CITATION_TEST = (value: string) => EXACT_STATUTE_RE.test(value) || EXACT_KAR_RE.test(value)
const INITIAL_RESULT_LIMIT = 25
const RESULT_PAGE_SIZE = 30
function categoryBrowseDescription(id: LookupCategoryId): string {
  if (id === 'ksa-kar') return 'Kansas Statutes and Administrative Regulations. Use My Profile or All Laws to control coverage; type above to search all K.S.A. and K.A.R. content.'
  if (id === 'kdwp') return 'Hunting, fishing, boating, wildlife and parks regulatory references from the existing KDWP source library.'
  if (id === 'case-law') return 'Published Kansas and federal case law references already included in CopHub.'
  return 'Local ordinances from your configured department profile and imported local fine schedule. Configure your department to add local codes.'
}

const TYPE_LABEL: Record<string, { text: string; cls: string }> = {
  I: { text: 'Infraction', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  M: { text: 'Misdemeanor', cls: 'border-red-500/40 bg-red-500/10 text-red-300' },
  'M/F': { text: 'Misdemeanor / Felony', cls: 'border-red-500/50 bg-red-500/15 text-red-200' },
  F: { text: 'Felony', cls: 'border-red-500/60 bg-red-500/20 text-red-200' },
  '?': { text: 'New law', cls: 'border-blue-500/50 bg-blue-500/15 text-blue-200' },
}

function PageInner() {
  const [tab, setTab] = useState<Tab>('lookup')
  const [legalRecordsMode, setLegalRecordsMode] = useState(false)
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(() => new Set<Tab>(['lookup']))
  useEffect(() => {
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)))
  }, [tab])
  const [settings, setSettings] = useState({ theme: 'dark', size: 'normal', aliases: true, compact: false })
  const [department, setDepartment] = useState<DepartmentProfile | null>(null)
  const [activeFines, setActiveFines] = useState<ActiveFine[]>([])
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [screen, setScreen] = useState<'main' | 'database' | 'news-prefs' | 'pill'>('main')
  const [browseCategory, setBrowseCategory] = useState<LookupCategoryId | null>(null)
  const [departmentLoaded, setDepartmentLoaded] = useState(false)
  const [deptPromptOpen, setDeptPromptOpen] = useState(false)
  const [departmentInitialExpand, setDepartmentInitialExpand] = useState<'name' | 'import' | null>(null)
  const [newsPrefs, setNewsPrefs] = useState<NewsPreferences>(() => loadNewsPreferences())
  const [legalPrefs, setLegalPrefs] = useState<LegalPreferences>(() => defaultLegalPreferences())
  const [searchMode, setSearchMode] = useState<'profile' | 'all'>('profile')
  const searchAllOverride = searchMode === 'all'
  const [citations, setCitations] = useState<Offense[][]>([[]])
  const [savedCitations, setSavedCitations] = useState<CitationRecord[]>([])
  const [sessionCitations, setSessionCitations] = useState<CitationRecord[]>([])
  const [sharedComputerMode, setSharedComputerMode] = useState(false)
  const [sharedComputerNotice, setSharedComputerNotice] = useState('')
  const [desktopSelectedKey, setDesktopSelectedKey] = useState<string | null>(null)
  const [citationsLoaded, setCitationsLoaded] = useState(false)
  const [citationsStorageError, setCitationsStorageError] = useState(false)
  const [selectedCitationId, setSelectedCitationId] = useState<string | null>(null)
  const [citationView, setCitationView] = useState<'citations' | 'calendar'>('citations')
  const [calendarCitationId, setCalendarCitationId] = useState<string | null>(null)
  const [calendarAppointmentId, setCalendarAppointmentId] = useState<string | null>(null)
  const [cloudSession, setCloudSession] = useState<CloudSession | null>(null)
  const [adminVerified, setAdminVerified] = useState(false)
  const [entitlementClaims, setEntitlementClaims] = useState<EntitlementClaims | null>(null)
  const [entitlementChecked, setEntitlementChecked] = useState(false)
  const [proNotice, setProNotice] = useState('')
  const [navHidden, setNavHidden] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [citationDockHeight, setCitationDockHeight] = useState(0)
  const citationDockRef = useRef<HTMLDivElement | null>(null)
  const lastEntitlementRefreshRef = useRef(0)
  const proAccess = TEST_PRO_ACCESS || (entitlementChecked && isPremiumTier(effectiveTierFromClaims(entitlementClaims)))
  const requirePro = useCallback((feature: string) => {
    setProNotice(`CopHub Pro is required for ${feature}. Your existing data is preserved and will be available again when Pro is active.`)
  }, [])
  const calcDepartment = proAccess ? department : null
  const calcFines = proAccess ? activeFines : []
  const [authNotice, setAuthNotice] = useState('')
  const [newCitationRequest, setNewCitationRequest] = useState(0)
  const [saveGroup, setSaveGroup] = useState<number | null>(null)
  const [lastExportAt, setLastExportAt] = useState('')
  const [persistState, setPersistState] = useState('requesting')
  const [installDismissed, setInstallDismissed] = useState(true)
  const [standalone, setStandalone] = useState(true)
  const [bootChecked, setBootChecked] = useState(false)
  const [notes, setNotes] = useState<{ id: string; title: string; items: string[] } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [news, setNews] = useState<NewsItem[]>([])
  const [newsFilter, setNewsFilter] = useState<NewsViewFilter>('all')
  const [lastSyncAt, setLastSyncAt] = useState('')
  const [seen, setSeen] = useState<string[]>([])
  const [newsSync, setNewsSync] = useState<NewsSyncState>({})
  const [lastNewsCheckedAt, setLastNewsCheckedAt] = useState('')
  const [newsRefreshing, setNewsRefreshing] = useState(false)
  const [newsRefreshFeedback, setNewsRefreshFeedback] = useState('')
  const [syncWarnings, setSyncWarnings] = useState<string[]>([])
  const lastNewsCheckRef = useRef(0)
  const newsPullRef = useRef<(() => Promise<string | undefined>) | null>(null)
  const [swiped, setSwiped] = useState<{ id: string; dx: number } | null>(null)
  const drag = useRef<{ id: string; x: number; dx: number } | null>(null)
  const [q, setQ] = useState('')
  const prevQueryRef = useRef('')
  const [filter, setFilter] = useState<Filter>('All')
  const [favs, setFavs] = useState<string[]>([])
  const openFullKsa = useCallback(() => setFilter('Full KSA'), [])
  const openFullKar = useCallback(() => setFilter('K.A.R.'), [])

  const scrollMainTop = useCallback(() => {
    try { document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0) } catch {}
  }, [])

  function openSettingsTab() {
    setScreen('main')
    setTab('settings')
    scrollMainTop()
  }

  function resetLookup() {
    setQ('')
    setFilter('All')
    setBrowseCategory(null)
    setVisibleLimit(INITIAL_RESULT_LIMIT)
    scrollMainTop()
  }

  function openCategory(id: LookupCategoryId) {
    const next = browseCategory === id ? null : id
    setBrowseCategory(next)
    setFilter(next ? (filterForCategory(next) as Filter) : 'All')
    setVisibleLimit(INITIAL_RESULT_LIMIT)
    scrollMainTop()
  }

  function openSpeedingTool() {
    setBrowseCategory(null)
    setFilter('Speeding')
    setQ('')
    setVisibleLimit(INITIAL_RESULT_LIMIT)
    scrollMainTop()
  }

  function openPillTool() {
    setScreen('pill')
    try { window.scrollTo({ top: 0, behavior: 'instant' }) } catch {}
  }

  function openDepartmentResources() {
    setDepartmentInitialExpand('name')
    setScreen('main')
    setTab('settings')
    scrollMainTop()
  }

  function toggleFavoritesView() {
    if (filter === 'Favorites') { resetLookup(); return }
    setBrowseCategory(null)
    setFilter('Favorites')
    setVisibleLimit(INITIAL_RESULT_LIMIT)
    scrollMainTop()
  }

  useEffect(() => {
    const prev = prevQueryRef.current
    prevQueryRef.current = q
    if (shouldRestoreDashboardOnQueryChange(prev, q)) {
      setFilter('All')
      setBrowseCategory(null)
      setVisibleLimit(INITIAL_RESULT_LIMIT)
    }
  }, [q])

  // Smart Lookup: the conventional search above renders instantly; a local
  // Web Worker loads the versioned statute index and replaces the list when
  // its deterministic ranking (keywords, citations, fuzzy matching, synonyms
  // and concepts) is ready. Any failure simply keeps the conventional results;
  // no AI model or external service is involved.
  const [smartReady, setSmartReady] = useState(false)
  const [smartUnavailable, setSmartUnavailable] = useState(false)
  const [searchPending, setSearchPending] = useState(false)
  const [visibleLimit, setVisibleLimit] = useState(25)
  const [smartContext, setSmartContext] = useState<{
    key: string
    results: Offense[]
    outsideScope: Offense[]
    natural: boolean
    noRelevant: boolean
    unknownCitation: boolean
    exactCitation: boolean
    negated: boolean
    incomplete: boolean
    prefixQuery: boolean
    suggestions: string[]
  } | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const reqIdRef = useRef(0)
  const reqContextRef = useRef<{ id: number; key: string } | null>(null)
  const legalScopeSignature = searchAllOverride ? 'all' : `${legalPrefs.chapters.join(',')}|${legalPrefs.agencies.join(',')}`
  const smartContextKey = `${q}\u0000${filter}\u0000${browseCategory ?? ''}\u0000${favs.join('\u0001')}\u0000${legalScopeSignature}`
  const legalSummary = legalPrefsSummary(legalPrefs)
  const activeProfileLabel = legalPrefs.preset === 'custom'
    ? `Custom${legalPrefs.basePreset ? ` (from ${presetDefinition(legalPrefs.basePreset)?.label ?? 'preset'})` : ''}`
    : (presetDefinition(legalPrefs.preset)?.label ?? 'Custom')

  useEffect(() => {
    if (typeof Worker === 'undefined') return
    let worker: Worker
    try {
      const smartBase = new URL('./smart/', document.baseURI).href
      worker = new Worker(`${smartBase}worker.mjs`, { type: 'module' })
    } catch {
      return
    }
    workerRef.current = worker
    let dead = false
    const byKey = new Map(offenses.map((o) => [keyOf(o), o]))
    worker.onmessage = (event) => {
      if (dead) return
      const msg = event.data
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'ready') {
        setSmartUnavailable(false)
        setSmartReady(true)
        return
      }
      if (msg.type === 'unavailable') {
        setSmartReady(false)
        setSmartUnavailable(true)
        workerRef.current = null
        worker.terminate()
        return
      }
      if (msg.type === 'result') {
        const pending = reqContextRef.current
        if (!pending || msg.id !== reqIdRef.current || msg.id !== pending.id) return
        const mapped = (msg.results ?? [])
          .map((r: { id: string }) => byKey.get(r.id))
          .filter((o: Offense | undefined): o is Offense => !!o)
        const mappedOutside = (msg.outsideScope ?? [])
          .map((r: { id: string }) => byKey.get(r.id))
          .filter((o: Offense | undefined): o is Offense => !!o)
        setSmartContext({
          key: pending.key,
          results: mapped,
          outsideScope: mappedOutside,
          natural: !!msg.natural,
          noRelevant: !!msg.noRelevant,
          unknownCitation: !!msg.unknownCitation,
          exactCitation: !!msg.exactCitation,
          negated: !!msg.negated,
          incomplete: !!msg.incomplete,
          prefixQuery: !!msg.prefixQuery,
          suggestions: Array.isArray(msg.suggestions) ? msg.suggestions.filter((s: unknown): s is string => typeof s === 'string').slice(0, 4) : [],
        })
      }
    }
    worker.onerror = () => {
      if (dead) return
      setSmartReady(false)
      setSmartUnavailable(true)
      workerRef.current = null
      try {
        worker.terminate()
      } catch {}
    }
    const smartBase = new URL('./smart/', document.baseURI).href
    worker.postMessage({
      type: 'init',
      expectedVersion: searchMeta.dataVersion,
      indexUrl: new URL('./smart-index.json', document.baseURI).href,
      baseUrl: smartBase,
    })
    return () => {
      dead = true
      workerRef.current = null
      worker.terminate()
    }
  }, [])

  useEffect(() => {
    const w = workerRef.current
    const term = q.trim()
    if (!w || !smartReady || !term || filter === 'Speeding' || filter === 'Full KSA' || filter === 'K.A.R.' || filter === 'Favorites') {
      reqIdRef.current++
      if (smartContext !== null) setSmartContext(null)
      return
    }
    const id = ++reqIdRef.current
    reqContextRef.current = { id, key: smartContextKey }
    // The input is already debounced (180 ms) and exact citations commit
    // immediately; dispatch to the worker without adding another delay.
    w.postMessage({ type: 'search', id, q: term, filter, favorites: favs, scope: searchAllOverride ? { searchAll: true } : { chapters: legalPrefs.chapters, agencies: legalPrefs.agencies } })
    return () => {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartContextKey, smartReady])

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})
  }, [])

  useEffect(() => {
    try { setSharedComputerMode(sessionStorage.getItem('cophub.sharedComputerMode') === '1') } catch {}
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (screen !== 'main') setScreen('main')
        setTab('lookup')
        window.setTimeout(() => {
          const input = document.querySelector<HTMLInputElement>('.lookup-panel input.search-input, input.search-input')
          input?.focus(); input?.select()
        }, 90)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen])

  useEffect(() => {
    let alive = true
    listCitationRecords()
      .then((rows) => {
        if (!alive) return
        const next = rows.map((r) => enrichCitationRecordCharges(r))
        for (let i = 0; i < next.length; i++) {
          if (next[i] !== rows[i]) void saveCitationRecord(next[i]).catch(() => {})
        }
        setSavedCitations(next)
        setCitationsLoaded(true)
      })
      .catch(() => {
        if (!alive) return
        setCitationsStorageError(true)
        setCitationsLoaded(true)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    try {
      setLastExportAt(localStorage.getItem('ksa.citations.lastExport') || '')
    } catch {}
  }, [])

  // Server-verified administrator tab: only shown when an authenticated user is
  // confirmed as an administrator by Supabase (is_admin RPC). Anonymous/free
  // users never see the tab, and backend RLS/RPCs reject unauthorized calls.
  useEffect(() => {
    let alive = true
    const syncCached = async () => {
      const cached = await verifyCachedEntitlement().catch(() => null)
      if (!alive) return
      setEntitlementClaims(cached?.verified && cached.claims ? cached.claims : null)
      setEntitlementChecked(true)
    }
    const refreshTier = async (s: CloudSession | null, force: boolean) => {
      if (!s) {
        // Offline with an expired Supabase access token: the refresh fails and
        // no session is returned, but a still-valid signed device-bound
        // entitlement must keep Pro available until its own expiry.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) { await syncCached(); return }
        if (alive) { setEntitlementClaims(null); setEntitlementChecked(true) }
        return
      }
      const now = Date.now()
      if (!force && now - lastEntitlementRefreshRef.current < 5 * 60 * 1000) return
      lastEntitlementRefreshRef.current = now
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { await syncCached(); return }
      try {
        const claims = await refreshEntitlementToken(s)
        if (!alive) return
        if (claims) setEntitlementClaims(claims)
        setEntitlementChecked(true)
      } catch (err) {
        if (!alive) return
        const status = (err as { status?: number })?.status
        if (!status || status >= 500) {
          // Network/service outage: keep using the verified signed cached
          // entitlement (device-bound, monotonic clock) until it expires.
          await syncCached()
          return
        }
        const message = (err as Error)?.message || ''
        if (message) setAuthNotice(message)
        setEntitlementClaims(null)
        setEntitlementChecked(true)
      }
    }
    const check = async (forceRefresh = false) => {
      if (!isCloudConfigured()) {
        if (alive) { setCloudSession(null); setAdminVerified(false); setEntitlementClaims(null); setEntitlementChecked(true); try { localStorage.removeItem('cophub.beta.nav-layout'); delete document.documentElement.dataset.navLayout } catch {} }
        return
      }
      const redirect = await consumeAuthRedirectFromUrl().catch(() => null)
      if (redirect?.handled) {
        if (redirect.session) setAuthNotice('Signed in. Welcome to CopHub.')
        else if (redirect.error) setAuthNotice(redirect.error)
      }
      const s = await getValidSession().catch(() => null)
      const admin = s ? await checkIsAdmin(s, forceRefresh).catch(() => false) : false
      if (!alive) return
      setCloudSession(s)
      setAdminVerified(admin)
      // The Admin tab is rendered only from the server-verified result above;
      // never persist or pre-seed a navigation layout hint in local storage.
      try { localStorage.removeItem('cophub.beta.nav-layout'); delete document.documentElement.dataset.navLayout } catch {}
      await refreshTier(s, forceRefresh)
    }
    void syncCached()
    void check(false)
    const onChange = () => { void check(true); void syncCached() }
    const onVisible = () => { if (!document.hidden) void check(false) }
    const onOnline = () => { void check(true) }
    const onEntitlement = () => { void syncCached() }
    window.addEventListener('ksa-auth-changed', onChange)
    window.addEventListener('online', onOnline)
    window.addEventListener('ksa-entitlement-changed', onEntitlement)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      window.removeEventListener('ksa-auth-changed', onChange)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('ksa-entitlement-changed', onEntitlement)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  useEffect(() => {
    // Dismiss an on-screen keyboard when changing primary tabs so the next
    // screen starts from the correct viewport/layout and never retains focus
    // inside a hidden panel.
    const active = document.activeElement
    if (active instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
      try { active.blur() } catch {}
    }
    setNavHidden(false)
    document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0)
  }, [tab])

  useEffect(() => {
    let lastY = 0
    let lastTarget: Element | null = null
    const onScroll = (event: Event) => {
      const target = event.target
      if (!(target instanceof Element) || !target.classList.contains('app-main')) return
      const y = Math.max(0, target.scrollTop)
      if (target !== lastTarget) { lastTarget = target; lastY = 0 }
      const delta = y - lastY
      const atBottom = y + target.clientHeight >= target.scrollHeight - 12
      if (y <= 24 || atBottom) setNavHidden(false)
      else if (delta > 10) setNavHidden(true)
      else if (delta < -10) setNavHidden(false)
      lastY = y
    }
    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', onScroll, true)
  }, [])

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    let maxH = Math.max(window.innerHeight, vv.height)
    let lastW = window.innerWidth
    const onResize = () => {
      if (Math.abs(window.innerWidth - lastW) > 80) {
        lastW = window.innerWidth
        maxH = Math.max(window.innerHeight, vv.height)
        setKeyboardOpen(false)
        setNavHidden(false)
        return
      }
      if (vv.height > maxH * 0.9) maxH = Math.max(window.innerHeight, vv.height)
      const open = vv.height < maxH * 0.72
      setKeyboardOpen(open)
      if (open) setNavHidden(true)
      else setNavHidden(false)
    }
    onResize()
    vv.addEventListener('resize', onResize)
    return () => vv.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    // Keep the focused form control inside the visual viewport when the mobile
    // keyboard opens or changes size (iOS Safari/standalone and Android Chrome).
    // Scroll only the .app-main container by the exact amount needed so the
    // element clears the keyboard, without shifting unrelated chrome or relying
    // on scrollIntoView centering inside the taller layout viewport.
    let timers: number[] = []
    const clearTimers = () => { for (const t of timers) window.clearTimeout(t); timers = [] }
    const ensureVisible = () => {
      const el = document.activeElement
      if (!(el instanceof HTMLElement) || !el.closest('.app-main')) return
      if (!/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(el.tagName)) return
      const container = el.closest('.app-main')
      if (!(container instanceof HTMLElement)) return
      const vv = window.visualViewport
      const rect = el.getBoundingClientRect()
      const viewportHeight = vv ? vv.height : window.innerHeight
      const viewportOffsetTop = vv ? vv.offsetTop : 0
      const delta = scrollDeltaForVisibility({ elementTop: rect.top, elementBottom: rect.bottom, viewportOffsetTop, viewportHeight })
      if (delta) {
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight)
        container.scrollTop = Math.max(0, Math.min(maxScroll, container.scrollTop + delta))
      }
    }
    const schedule = (delays: number[]) => {
      clearTimers()
      timers = delays.map((delay) => window.setTimeout(ensureVisible, delay))
    }
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) && target.closest('.app-main')) {
        schedule([320, 650])
      }
    }
    const onViewportResize = () => schedule([80, 300, 600])
    document.addEventListener('focusin', onFocusIn)
    window.visualViewport?.addEventListener('resize', onViewportResize)
    return () => {
      clearTimers()
      document.removeEventListener('focusin', onFocusIn)
      window.visualViewport?.removeEventListener('resize', onViewportResize)
    }
  }, [])

  useEffect(() => {
    // Keep fixed bottom navigation and modals anchored to the visible
    // viewport using visualViewport (iOS standalone/Safari, keyboard, rotation).
    const root = document.documentElement
    let frame = 0
    const syncViewport = () => {
      const vv = window.visualViewport
      const height = vv ? vv.height : window.innerHeight
      const top = vv ? vv.offsetTop : 0
      const bottom = window.innerHeight - height - top
      root.style.setProperty('--app-height', Math.round(Math.max(0, height)) + 'px')
      root.style.setProperty('--app-offset-top', Math.round(top) + 'px')
      root.style.setProperty('--app-bottom-offset', Math.round(bottom) + 'px')
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(syncViewport) }
    syncViewport()
    window.addEventListener('resize', schedule)
    window.addEventListener('orientationchange', schedule)
    const vv = window.visualViewport
    vv?.addEventListener('resize', schedule)
    vv?.addEventListener('scroll', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      window.removeEventListener('orientationchange', schedule)
      vv?.removeEventListener('resize', schedule)
      vv?.removeEventListener('scroll', schedule)
    }
  }, [])

  useEffect(() => {
    // Legal database status: refresh from the active verified R2 release on launch,
    // reconnect, manual refresh and periodically during active use.
    if (!isR2Configured()) return
    let lastRefresh = 0
    const refresh = (force: boolean) => {
      if (typeof document !== 'undefined' && document.hidden) return
      const now = Date.now()
      if (!force && now - lastRefresh < 5 * 60 * 1000) return
      lastRefresh = now
      void refreshSourceStatusFromR2(CLOUD_CONFIG.r2BaseUrl)
    }
    refresh(true)
    const onOnline = () => refresh(true)
    const onVisible = () => { if (!document.hidden) refresh(false) }
    const onManual = () => refresh(true)
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener(SOURCE_STATUS_REFRESH_EVENT, onManual)
    const timer = window.setInterval(() => { if (!document.hidden) refresh(false) }, 15 * 60 * 1000)
    return () => {
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener(SOURCE_STATUS_REFRESH_EVENT, onManual)
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    if (tab === 'admin' && !adminVerified) setTab('lookup')
  }, [tab, adminVerified])

  // Invitation links open the optional Account & Access section in Settings.
  useEffect(() => {
    if (!readInviteTokenFromLocation()) return
    setWelcomeOpen(false)
    setScreen('main')
    setTab('settings')
  }, [])

  // A restored migration backup may include department, fine-schedule, legal,
  // news and appearance preferences. Re-read them without reloading the page.
  useEffect(() => {
    const onRestored = () => {
      try {
        setDepartment(loadDepartmentProfile())
        setLegalPrefs(loadLegalPreferences())
        setActiveFines(loadActiveFines())
        setNewsPrefs(loadNewsPreferences())
        const saved = JSON.parse(localStorage.getItem('ksa.settings') ?? 'null')
        if (saved) setSettings((s) => ({ ...s, ...saved }))
        setFavs(JSON.parse(localStorage.getItem('kslaw.favorites') ?? '[]'))
        setLastExportAt(localStorage.getItem('ksa.citations.lastExport') || '')
      } catch {}
    }
    window.addEventListener('ksa-personal-restored', onRestored)
    return () => window.removeEventListener('ksa-personal-restored', onRestored)
  }, [])

  // An invitation department-profile installation writes the existing local
  // department/fine-schedule keys; reflect it immediately without reloading.
  useEffect(() => {
    const onProvisioned = () => {
      try {
        setDepartment(loadDepartmentProfile())
        setActiveFines(loadActiveFines())
      } catch {}
    }
    window.addEventListener(DEPARTMENT_PROVISIONED_EVENT, onProvisioned)
    return () => window.removeEventListener(DEPARTMENT_PROVISIONED_EVENT, onProvisioned)
  }, [])

  useEffect(() => {
    // Determine legal default before department migration writes any markers.
    const prefs = loadLegalPreferences()
    const dep = loadDepartmentProfile()
    setLegalPrefs(prefs)
    setDepartment(dep)
    setDepartmentLoaded(true)
    setActiveFines(loadActiveFines())
    setNewsPrefs(loadNewsPreferences())
  }, [])

  useEffect(() => {
    if (!departmentLoaded || welcomeOpen || deptPromptOpen || screen !== 'main') return
    if (!proAccess) return
    if (!department && !departmentPromptSeen()) setDeptPromptOpen(true)
  }, [departmentLoaded, department, welcomeOpen, deptPromptOpen, screen, proAccess])

  useEffect(() => {
    if (!proAccess) { setCitations([[]]); setSaveGroup(null) }
  }, [proAccess])

  const updateLegalPrefs = useCallback((next: LegalPreferences) => {
    setLegalPrefs(saveLegalPreferences(next))
  }, [])
  const updateNewsPrefs = useCallback((next: NewsPreferences) => {
    setNewsPrefs(saveNewsPreferences(next))
  }, [])

  useEffect(() => {
    try {
      if (!localStorage.getItem('ksa.welcome.v1')) setWelcomeOpen(true)
    } catch {}
  }, [])

  // Ask the browser to keep citation storage persistent where supported.
  useEffect(() => {
    let alive = true
    const storage = typeof navigator !== 'undefined' ? navigator.storage : undefined
    if (!storage || typeof storage.persist !== 'function') {
      setPersistState('unsupported')
      return
    }
    void (async () => {
      try {
        let granted = typeof storage.persisted === 'function' ? await storage.persisted() : false
        if (!granted) granted = await storage.persist()
        if (alive) setPersistState(granted ? 'granted' : 'denied')
      } catch {
        if (alive) setPersistState('denied')
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const alone =
      (window.navigator as { standalone?: boolean }).standalone === true ||
      matchMedia('(display-mode: standalone)').matches
    setStandalone(alone)
    setInstallDismissed(sessionStorage.getItem('ksa.installDismissed') === 'dismissed' || alone)
    try {
      const saved = JSON.parse(localStorage.getItem('ksa.settings') ?? 'null')
      if (saved) setSettings((s) => ({ ...s, ...saved }))
    } catch {}
    try {
      setFavs(JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]'))
    } catch {}

    // A new build must arrive by itself: compare the stamp on every resume and
    // reload once when it moved. Returns true when no reload is coming, so the
    // what's-new dialog only runs once the page is settled.
    const checkFresh = async () => {
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return true
        const { v } = await res.json()
        const seen = localStorage.getItem('ksa.seen')
        localStorage.setItem('ksa.seen', v)
        if (!seen || seen === v) return true
        const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined)
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' })
          navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
          return false
        }
        location.reload()
        return false
      } catch {
        /* offline */
        return true
      }
    }
    void checkFresh().then((settled) => {
      if (settled) setBootChecked(true)
    })
    const onVisible = () => {
      if (!document.hidden) void checkFresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => {
    let alive = true
    let intervalId: number | null = null
    let idleId: number | null = null
    let idleTimer: number | null = null
    let pulling = false
    const NEWS_REFRESH_MS = 15 * 60 * 1000
    const bundled = [...referenceNews, ...legislativeNewsItems, ...legislativeItems]
    const mergeNews = (fetched: NewsItem[]): NewsItem[] => {
      const merged = new Map<string, NewsItem>()
      for (const item of [...bundled, ...fetched]) if (item?.id) merged.set(item.id, item)
      return Array.from(merged.values())
        .filter((i) => !hiddenIds().includes(i.id))
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    }
    // Show bundled + locally cached News immediately without any network wait.
    setNews(mergeNews(cachedNews()))
    setSeen(seenIds())
    setNewsSync(newsSyncState())
    const pull = async (force = false) => {
      if (!alive) return
      if (pulling) return 'A news check is already in progress.'
      if (!force && document.hidden) return
      if (!force && typeof navigator !== 'undefined' && navigator.onLine === false) return
      pulling = true
      try {
        const previousIds = new Set([...bundled, ...cachedNews()].map((item) => item.id))
        const fetched = await loadNews()
        const newCount = new Set(fetched.filter((item) => !previousIds.has(item.id)).map((item) => item.id)).size
        const result = newsSyncState()
        if (!alive) return
        setNews(mergeNews(fetched))
        setSeen(seenIds())
        setNewsSync(newsSyncState())
        lastNewsCheckRef.current = Date.now()
        setLastNewsCheckedAt(new Date().toISOString())
        try {
          const r = await fetch(`./last-sync.json?t=${Date.now()}`, { cache: 'no-store' })
          if (r.ok) {
            const doc = await r.json()
            if (doc?.lastSuccessfulSyncAt && alive) setLastSyncAt(doc.lastSuccessfulSyncAt)
            if (alive) setSyncWarnings(Array.isArray(doc?.sourceWarnings) ? doc.sourceWarnings : [])
          }
        } catch {
          /* offline: keep bundled value */
        }
        return result.lastError ? 'Unable to refresh. Showing saved news.' : result.sourceFailures?.length ? (newCount ? `${newCount} new ${newCount === 1 ? 'update' : 'updates'} found. Some sources are unavailable.` : 'Latest published news loaded. Some sources are unavailable.') : newCount ? `${newCount} new ${newCount === 1 ? 'update' : 'updates'} found.` : 'News is up to date.'
      } finally {
        pulling = false
      }
    }
    const stopInterval = () => {
      if (intervalId !== null) { window.clearInterval(intervalId); intervalId = null }
    }
    const startInterval = () => {
      stopInterval()
      if (document.hidden) return
      intervalId = window.setInterval(() => {
        if (!document.hidden && Date.now() - lastNewsCheckRef.current >= NEWS_REFRESH_MS) void pull()
      }, NEWS_REFRESH_MS)
    }
    const clearInitialIdle = () => {
      if (idleId !== null) {
        const w = window as unknown as { cancelIdleCallback?: (id: number) => void }
        w.cancelIdleCallback?.(idleId)
        idleId = null
      }
      if (idleTimer !== null) { window.clearTimeout(idleTimer); idleTimer = null }
    }
    newsPullRef.current = () => pull(true)
    // Defer the first network sync until after the legal lookup UI is
    // interactive; it never blocks startup or ordinary lookup.
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }
    if (typeof w.requestIdleCallback === 'function') {
      idleId = w.requestIdleCallback(() => { idleId = null; if (!document.hidden) void pull() }, { timeout: 2000 })
    } else {
      idleTimer = window.setTimeout(() => { idleTimer = null; if (!document.hidden) void pull() }, 900)
    }
    startInterval()
    const onLine = () => { if (!document.hidden) void pull(true) }
    const onVisibility = () => {
      if (document.hidden) {
        stopInterval()
      } else {
        startInterval()
        if (Date.now() - lastNewsCheckRef.current >= NEWS_REFRESH_MS) void pull()
      }
    }
    window.addEventListener('online', onLine)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      alive = false
      newsPullRef.current = null
      stopInterval()
      clearInitialIdle()
      window.removeEventListener('online', onLine)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (!standalone || !bootChecked) return
    void (async () => {
      try {
        const res = await fetch(`./whatsnew.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return
        const doc = await res.json()
        if (!doc?.id || localStorage.getItem('ksa.seenRelease') === doc.id) return
        setNotes(doc)
      } catch {
        /* nothing to show offline */
      }
    })()
  }, [standalone, bootChecked])

  useEffect(() => {
    if (installDismissed || standalone) return
    const t = window.setTimeout(() => setInstallDismissed(true), 9000)
    return () => window.clearTimeout(t)
  }, [installDismissed, standalone])

  useEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches)
      root.dataset.theme = dark ? 'dark' : 'light'
      root.dataset.size = settings.size
      root.style.backgroundColor = dark ? '#071426' : '#f3f5f9'
    }
    applyTheme()
    try { localStorage.setItem('ksa.settings', JSON.stringify(settings)) } catch {}
    // Auto follows live system appearance changes while the app is open.
    if (settings.theme === 'system' && typeof media.addEventListener === 'function') {
      media.addEventListener('change', applyTheme)
      return () => media.removeEventListener('change', applyTheme)
    }
    return undefined
  }, [settings])

  async function refreshNewsNow() {
    if (newsRefreshing) return
    setNewsRefreshing(true)
    setNewsRefreshFeedback('')
    try { setNewsRefreshFeedback(await newsPullRef.current?.() || 'News check is not ready. Try again shortly.') }
    catch { setNewsRefreshFeedback('Unable to refresh. Showing saved news.') }
    finally { setNewsRefreshing(false) }
  }

  const toggleFav = (k: string) => {
    const next = favs.includes(k) ? favs.filter((x) => x !== k) : [...favs, k]
    setFavs(next)
    localStorage.setItem(FAV_KEY, JSON.stringify(next))
  }

  const newsMatches = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return []
    return news.filter((n) => {
      const hay = `${n.title} ${n.summary} ${(n.ksa ?? []).join(' ')}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [q, news])

  const preferenceNews = useMemo(() => news.filter((n) => passesNewsPreferences(n, newsPrefs)), [news, newsPrefs])

  // My Legal Categories prioritizes News that touches enabled chapters and
  // agencies; it never hides statewide updates. All News override still shows
  // every category regardless of the preference toggles.
  const sortedNews = useMemo(() => {
    const chapters = new Set(legalPrefs.chapters)
    const agencies = new Set(legalPrefs.agencies)
    const rows = preferenceNews.map((item, index) => ({
      item,
      index,
      relevant: newsPrefs.myLegalCategories && matchesLegalScope(item, chapters, agencies),
    }))
    if (newsPrefs.myLegalCategories) rows.sort((a, b) => Number(b.relevant) - Number(a.relevant) || a.index - b.index)
    return rows
  }, [preferenceNews, newsPrefs.myLegalCategories, legalPrefs.chapters, legalPrefs.agencies])

  const visibleNews = useMemo(() => sortedNews.filter(({ item }) => matchesNewsView(item, newsFilter)), [sortedNews, newsFilter])
  const upcomingNews = useMemo(() => sortedNews.filter(({ item }) => isUpcoming(item)).map(({ item }) => item), [sortedNews])
  const upcomingIdSet = useMemo(() => new Set(upcomingNews.map((i) => i.id)), [upcomingNews])
  const mainNewsRows = useMemo(() => (newsFilter === 'all' ? visibleNews.filter(({ item }) => !upcomingIdSet.has(item.id)) : visibleNews), [visibleNews, newsFilter, upcomingIdSet])
  const unread = useMemo(() => {
    const seenSet = new Set(seen)
    return sortedNews.filter(({ item }) => !seenSet.has(item.id)).length
  }, [sortedNews, seen])

  function markItemRead(id: string) {
    markSeen([id])
    setSeen(seenIds())
  }

  function markEverythingRead() {
    markAllRead(sortedNews.map(({ item }) => item.id))
    setSeen(seenIds())
  }

  function dismissNewsItem(id: string) {
    dismiss(id)
    setNews((list) => list.filter((x) => x.id !== id))
    setSwiped(null)
  }

  const charged = citations.some((c) => c.length)
  const hasCharges = charged
  const showCitationDock = shouldShowCitationBasket({ tab, screen, hasCharges, keyboardOpen })
  const showInstallBanner = shouldShowInstallBanner({ standalone, dismissed: installDismissed, keyboardOpen, showCitationBasket: showCitationDock })
  const installCopy = installBannerCopy(typeof navigator === 'undefined' ? '' : navigator.userAgent)
  const citationDockStyle = { '--citation-dock-height': `${Math.max(0, citationDockHeight || 170)}px` } as CSSProperties
  const inBasketEverywhere = (o: Offense) => citations.some((g) => g.some((b) => keyOf(b) === keyOf(o)))
  const importedOffenseCards = useMemo(() => (proAccess ? importedOffensesFromFines(activeFines) : []), [activeFines, proAccess])
  // Favorites match both the base offense key and the department-enriched card
  // key, so saved favorites remain visible even when an imported fine schedule
  // supplies a local ordinance override (Pro only; Free uses base offenses).
  const favoriteOffenses = useMemo(() => {
    const matchesFavorite = (o: Offense) => favs.includes(keyOf(o)) || (proAccess && favs.includes(keyOf(applyActiveFine(o, activeFines))))
    const base = offenses.filter(matchesFavorite)
    const baseKeys = new Set(base.map(keyOf))
    return [...base, ...importedOffenseCards.filter((o) => matchesFavorite(o) && !baseKeys.has(keyOf(o)))]
  }, [favs, activeFines, importedOffenseCards, proAccess])
  const exactCitationQuery = useMemo(() => EXACT_CITATION_TEST(q.trim()), [q])
  const results = useMemo(() => {
    if (filter === 'Speeding' || filter === 'Full KSA' || filter === 'K.A.R.') return []
    if (filter === 'Favorites') {
      const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
      if (!words.length) return favoriteOffenses
      return favoriteOffenses.filter((o) => {
        const hay = `${o.ksa_code ?? ''} ${o.title} ${o.city_ordinance ?? ''} ${o.city_section ?? ''}`.toLowerCase()
        return words.every((w) => hay.includes(w))
      })
    }
    // Redesigned category browsing (empty search): show real existing content
    // for the selected legal category without running a keyword query.
    if (!q.trim() && browseCategory === 'ksa-kar') {
      const ksa = search('', 'All', favs).filter((o) => !o.reference_type && o.sub_category !== 'Atchison City Ordinances').slice(0, 12)
      const kar = search('', 'K.A.R.', favs).slice(0, 8)
      const seen = new Set(ksa.map(keyOf))
      return [...ksa, ...kar.filter((o) => !seen.has(keyOf(o)))]
    }
    if (!q.trim() && (filter === 'KDWP' || filter === 'Case Law' || filter === 'City Ordinances' || filter === 'Federal')) return search('', filter, favs)
    // Empty Lookup opens the redesigned dashboard instead of a default list.
    if (!q.trim() && filter === 'All') return []
    // The Smart worker handles normal keyword/reference searches off the main
    // thread. Never run the expensive conventional Fuse search on the main
    // thread while the worker is ready (or still initializing on cold start).
    if (smartReady && !smartUnavailable) return []
    if (!smartUnavailable && !exactCitationQuery) return []
    // Worker unavailable (legacy/error): debounced fallback. Exact citations
    // keep the fast deterministic path even while the worker initializes.
    return search(q, filter, favs)
  }, [q, filter, favs, favoriteOffenses, smartReady, smartUnavailable, exactCitationQuery, browseCategory])
  const activeTemplateGroup =
    saveGroup !== null && (citations[saveGroup]?.length ?? 0) > 0
      ? saveGroup
      : citations.findIndex((g) => g.length > 0)
  const templateCharges =
    activeTemplateGroup >= 0 ? citations[activeTemplateGroup].map((o) => chargeFromOffense(o)) : []

  useEffect(() => {
    // Measure the Lookup-only floating basket so its scroll clearance matches
    // the actual content instead of reserving a fixed 330px on every screen.
    const el = citationDockRef.current
    if (!showCitationDock || !el) {
      setCitationDockHeight(0)
      return
    }
    const measure = () => setCitationDockHeight(Math.ceil(el.getBoundingClientRect().height))
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [showCitationDock, citations])

  /** Add to the current citation, opening a new one when it holds four. */
  function addCharge(o: Offense, fine?: string, tier?: FineTier) {
    if (!proAccess) { requirePro('citation creation and fine calculations'); return }
    if (o.state_law) return
    setCitations((groups) => {
      const next = groups.length ? groups.map((g) => [...g]) : [[]]
      const tierPatch = (base: Offense): Offense => tier ? {
        ...base,
        fine: fine ?? tier.fine,
        surcharge: tier.surcharge,
        must_appear: !!tier.mustAppear,
        no_court_cost: !!tier.noCourtCost,
        court_cost_override: tier.noCourtCost ? undefined : tier.courtCost,
      } : { ...base, ...(fine ? { fine } : {}) }
      const key = keyOf(o)
      const existing = findChargeLocation(next, key, keyOf)
      if (existing) {
        const base = next[existing.groupIndex][existing.chargeIndex]
        next[existing.groupIndex][existing.chargeIndex] = tierPatch({ ...base, ...o })
        return next
      }
      const target = chooseChargeGroupIndex(next.map((g) => g.length), saveGroup, 4)
      if (target >= next.length) next.push([])
      next[target].push(tierPatch(o))
      return next
    })
  }

  function removeCharge(o: Offense) {
    setCitations((groups) => groups.map((g) => g.filter((b) => keyOf(b) !== keyOf(o))))
  }

  function setFine(o: Offense, fine: string, tier?: FineTier) {
    if (!proAccess) { requirePro('department-specific fine calculations'); return }
    setCitations((groups) =>
      groups.map((g) => g.map((b) => {
        if (keyOf(b) !== keyOf(o)) return b
        if (!tier) return { ...b, fine }
        return {
          ...b, fine,
          surcharge: tier.surcharge,
          must_appear: !!tier.mustAppear,
          no_court_cost: !!tier.noCourtCost,
          court_cost_override: tier.noCourtCost ? undefined : tier.courtCost,
        }
      })),
    )
  }

  function blurActiveEditable() {
    const active = document.activeElement
    if (active instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
      try { active.blur() } catch {}
    }
  }

  /** Transfer one selected violation group to the New Citation form. The group
   * stays in citations state (so returning to Lookup restores it), while the
   * Citation tab hides the floating Lookup basket. */
  function useCitationGroupInTemplate(groupIndex: number) {
    if (!citations[groupIndex]?.length) return
    setSaveGroup(groupIndex)
    setSelectedCitationId(null)
    setNewCitationRequest((n) => n + 1)
    setCitationView('citations')
    blurActiveEditable()
    setTab('citation')
    scrollMainTop()
  }

  /** Edit charges / Add charges in Lookup: return to the retained Lookup
   * selection workflow without clearing the basket or resetting search state. */
  function returnToLookupForCharges() {
    blurActiveEditable()
    setScreen('main')
    setTab('lookup')
    scrollMainTop()
  }

  async function saveTemplateCitation(fields: CitationFields) {
    if (!proAccess) { requirePro('citation creation and management'); return }
    const groupIndex = activeTemplateGroup
    const group = groupIndex >= 0 ? citations[groupIndex] ?? [] : []
    const record: CitationRecord = {
      id: newCitationId(),
      ...fields,
      infractions: enrichChargesText(fields.infractions),
      charges: group.map((o) => chargeFromOffense(o)),
      createdAt: new Date().toISOString(),
      history: [],
    }
    if (sharedComputerMode) {
      setSessionCitations((list) => [record, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    } else {
      await saveCitationRecord(record)
      setSavedCitations((list) => [record, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    }
    if (groupIndex >= 0) setCitations((groups) => groups.map((g, i) => (i === groupIndex ? [] : g)))
    setSaveGroup(null)
  }

  async function updateSavedCitation(id: string, fields: CitationFields) {
    if (!proAccess) throw new Error('CopHub Pro is required to edit citations. Your saved citations are preserved.')
    const sourceList = sharedComputerMode ? sessionCitations : savedCitations
    const existing = sourceList.find((r) => r.id === id)
    if (!existing) throw new Error('Citation not found')
    const nextFields: CitationFields = { ...fields, infractions: enrichChargesText(fields.infractions) }
    const updated = applyCitationEdit(existing, nextFields)
    if (updated === existing) return
    if (sharedComputerMode) setSessionCitations((list) => list.map((r) => (r.id === id ? updated : r)))
    else {
      await saveCitationRecord(updated)
      setSavedCitations((list) => list.map((r) => (r.id === id ? updated : r)))
    }
  }

  async function removeSavedCitation(id: string) {
    if (!proAccess) { requirePro('managing citations'); return }
    if (sharedComputerMode) setSessionCitations((list) => list.filter((r) => r.id !== id))
    else {
      await deleteCitationRecord(id)
      setSavedCitations((list) => list.filter((r) => r.id !== id))
    }
    setSelectedCitationId(null)
  }

  function handleExported(iso: string) {
    setLastExportAt(iso)
    try {
      localStorage.setItem('ksa.citations.lastExport', iso)
    } catch {}
  }

  function dismissWelcome(openSettings = false) {
    try {
      localStorage.setItem('ksa.welcome.v1', '1')
    } catch {}
    setWelcomeOpen(false)
    if (openSettings) openSettingsTab()
  }

  function finishDepartmentSetup(action: 'setup' | 'import' | 'later') {
    try { localStorage.setItem('ksa.welcome.v1', '1') } catch {}
    if (action !== 'later' && !proAccess) {
      markDepartmentPromptSeen(action)
      setWelcomeOpen(false)
      setDeptPromptOpen(false)
      requirePro('department profile creation and import')
      return
    }
    markDepartmentPromptSeen(action)
    setWelcomeOpen(false)
    setDeptPromptOpen(false)
    if (action === 'later') { setScreen('main'); return }
    setDepartmentInitialExpand(action === 'setup' ? 'name' : 'import')
    openSettingsTab()
  }

  function setSharedComputer(enabled: boolean) {
    setSharedComputerMode(enabled)
    try { if (enabled) sessionStorage.setItem('cophub.sharedComputerMode', '1'); else sessionStorage.removeItem('cophub.sharedComputerMode') } catch {}
    if (enabled) {
      setSessionCitations([])
      setSelectedCitationId(null)
      setSharedComputerNotice('Shared-computer temporary session enabled. New citation records and drafts stay in memory only for this tab session; existing stored citations are hidden but not deleted.')
    } else {
      setSessionCitations([])
      setCitations([])
      setSelectedCitationId(null)
      setSharedComputerNotice('Shared-computer temporary session ended. Temporary citation records and drafts were cleared from this tab session; existing stored citations are available again.')
    }
  }

  function endSharedComputerSession() {
    setSessionCitations([])
    setSelectedCitationId(null)
    setCitations([])
    try { sessionStorage.removeItem('cophub.sharedComputerMode') } catch {}
    setSharedComputerMode(false)
    setSharedComputerNotice('Temporary session cleared. Existing stored citations were preserved and are available again. Closing a browser is not guaranteed to securely delete information; sign out and follow agency device procedures on shared computers.')
  }

  function handleImported(rows: CitationRecord[]) {
    const next = rows.map((r) => enrichCitationRecordCharges(r))
    if (sharedComputerMode) {
      setSessionCitations(next)
    } else {
      for (let i = 0; i < next.length; i++) {
        if (next[i] !== rows[i]) void saveCitationRecord(next[i]).catch(() => {})
      }
      setSavedCitations(next)
    }
    setCitationsLoaded(true)
    setCitationsStorageError(false)
    setSelectedCitationId(null)
  }

  function statusTone(n: NewsItem): string {
    const code = String(n.statusCode ?? n.status ?? '')
    if (code === 'currently-effective') return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
    if (code === 'enacted-not-effective' || code === 'enacted-verify' || code === 'upcoming') return 'border-amber-500/40 bg-amber-500/10 text-amber-200'
    if (code === 'proposed' || code === 'under-consideration' || code === 'passed-legislature' || code === 'awaiting-governor') return 'border-blue-500/40 bg-blue-500/10 text-blue-200'
    if (code === 'vetoed' || code === 'failed' || code === 'repealed') return 'border-red-500/40 bg-red-500/10 text-red-200'
    if (code === 'amended') return 'border-purple-500/40 bg-purple-500/10 text-purple-200'
    return 'border-slate-600 bg-slate-800/70 text-slate-300'
  }

  function renderNewsCard(n: NewsItem, highlighted = false, relevant = false) {
    const label = statusLabel(n)
    const seenSet = new Set(seen)
    const isRead = seenSet.has(n.id)
    const proposed = isProposedStatus(n)
    return (
      <li key={n.id} className={`swipe-row${swiped?.id === n.id ? ' open' : ''}`} data-news-id={n.id} data-news-status={n.statusCode ?? n.status ?? ''}>
        <button
          className="swipe-del"
          onClick={() => dismissNewsItem(n.id)}
          aria-label="Dismiss update"
        >
          ✕
        </button>
        <article
          className={`swipe-face rounded-2xl border p-3 ${highlighted ? 'border-amber-500/50 bg-amber-500/[0.06]' : isRead ? 'border-slate-800 bg-slate-900/70' : 'border-blue-500/40 bg-slate-900/80'}`}
          style={{ transform: `translateX(${swiped?.id === n.id ? swiped.dx : 0}px)` }}
          onPointerDown={(e) => {
            drag.current = { id: n.id, x: e.clientX, dx: swiped?.id === n.id ? swiped.dx : 0 }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || d.id !== n.id) return
            const dx = Math.min(0, Math.max(-96, d.dx + e.clientX - d.x))
            if (Math.abs(dx) > 4) setSwiped({ id: n.id, dx })
          }}
          onPointerUp={() => {
            const d = drag.current
            drag.current = null
            if (!d) return
            const base = swiped?.id === n.id ? swiped.dx : 0
            setSwiped(base < -48 ? { id: n.id, dx: -96 } : null)
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {!isRead && <span className="inline-block h-2 w-2 rounded-full bg-blue-400" aria-label="Unread" />}
            {label && !(highlighted && /upcoming/i.test(label)) && <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusTone(n)}`}>{label}</span>}
            {highlighted && <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-200">Upcoming</span>}
            {relevant && !highlighted && <span className="rounded-full border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-200">My Legal Categories</span>}
            {n.bill && <span className="rounded-full border border-slate-600 bg-slate-800/70 px-2 py-0.5 font-mono text-[10px] text-slate-300">{n.bill}</span>}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">
            {formatMonthDayYear(n.date)}
            {n.sourceName ? ` · ${n.sourceName}` : ''}
          </p>
          <h2 className="mt-0.5 text-[15px] font-bold leading-snug">{n.title}</h2>
          <p className="mt-1 text-sm text-slate-300">{n.summary}</p>
          {proposed && (
            <p className="mt-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2 py-1.5 text-[11px] font-semibold leading-snug text-blue-100">
              Proposed or pending measure — not enforceable law. Do not enforce until enacted, effective and verified in the official source.
            </p>
          )}
          {(n.effectiveDate || n.effective) && (
            <p className="mt-2 text-[11px] leading-snug text-slate-400">
              <b className="text-slate-300">Effective:</b> {n.effectiveDate ? `${formatMonthDayYear(n.effectiveDate)} (explicit calendar date)` : n.effective}
            </p>
          )}
          {n.lastAction && (
            <p className="mt-1 text-[11px] leading-snug text-slate-500"><b>Last official action:</b> {n.lastAction}{n.lastActionAt ? ` (${formatMonthDayYear(n.lastActionAt)})` : ''}</p>
          )}
          {n.regulation && (
            <div className="mt-2 rounded-xl border border-slate-800 bg-slate-900/50 p-2 text-[11px] leading-snug text-slate-400">
              {n.regulation.agency && <p><b className="text-slate-300">Agency:</b> {n.regulation.agency}</p>}
              {!!n.regulation.citations?.length && <p className="mt-0.5"><b className="text-slate-300">K.A.R.:</b> {n.regulation.citations.slice(0, 12).join(', ')}{n.regulation.citations.length > 12 ? ' …' : ''}</p>}
              {n.regulation.hearingDate && <p className="mt-0.5"><b className="text-slate-300">Public hearing:</b> {formatMonthDayYear(n.regulation.hearingDate)} — proposed, not in effect</p>}
              {n.regulation.registerCitation && <p className="mt-0.5"><b className="text-slate-300">Source:</b> {n.regulation.registerCitation}</p>}
            </div>
          )}
          {n.freshness && (
            <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-100">
              <b>Official snapshot, not a confirmed live closure feed.</b> Page updated: {n.freshness.contentUpdatedAt ? formatDateTime(n.freshness.contentUpdatedAt) : 'not published'}; snapshot fetched: {n.freshness.fetchedAt ? formatDateTime(n.freshness.fetchedAt) : 'unknown'}. {n.freshness.stale ? 'Last refresh failed; verify the official page before relying on this information.' : 'Verify current seasons, emergency closures and area restrictions on ksoutdoors.gov before enforcement.'}
            </p>
          )}
          {n.amendment && (
            <details className="mt-2 rounded-xl border border-purple-500/30 bg-purple-500/[0.06] p-2 text-[12px] text-slate-300" open>
              <summary className="cursor-pointer font-semibold text-purple-200">Amendment diff: {n.amendment.fromVersion} → {n.amendment.toVersion}</summary>
              {!!n.amendment.removed.length && (
                <div className="mt-2">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-red-300">Removed / replaced</p>
                  <ul className="mt-1 space-y-1">
                    {n.amendment.removed.map((part, i) => <li key={i} className="rounded bg-red-500/10 px-2 py-1 text-red-100">− {part}</li>)}
                  </ul>
                </div>
              )}
              {!!n.amendment.added.length && (
                <div className="mt-2">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-300">Added / new wording</p>
                  <ul className="mt-1 space-y-1">
                    {n.amendment.added.map((part, i) => <li key={i} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-100">+ {part}</li>)}
                  </ul>
                </div>
              )}
              {n.amendment.note && <p className="mt-2 text-[10px] leading-snug text-slate-500">{n.amendment.note}</p>}
              <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-semibold">
                {n.amendment.fromUrl && <a href={n.amendment.fromUrl} target="_blank" rel="noopener noreferrer" className="text-blue-200 underline">Official introduced PDF ↗</a>}
                {n.amendment.toUrl && <a href={n.amendment.toUrl} target="_blank" rel="noopener noreferrer" className="text-blue-200 underline">Official enrolled PDF ↗</a>}
              </div>
            </details>
          )}
          {n.repeal?.replacement && (
            <p className="mt-2 rounded-lg border border-slate-700 bg-slate-800/60 px-2 py-1.5 text-[11px] text-slate-300"><b>Replacement:</b> {n.repeal.replacement}</p>
          )}
          {!!codesFor(n).length && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {codesFor(n).map((code) => (
                <button
                  key={code}
                  onClick={() => {
                    setTab('lookup')
                    setQ(code)
                  }}
                  className="rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200"
                >
                  {code}
                </button>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {n.sourceUrl && (
                <a
                  href={n.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-semibold text-blue-200 underline"
                >
                  Official source ↗
                </a>
              )}
              {n.verifiedAt && <span className="text-[10px] text-slate-500">Verified {formatMonthDayYear(n.verifiedAt)}</span>}
            </div>
            {!isRead ? (
              <button type="button" onClick={() => markItemRead(n.id)} className="min-h-8 rounded-full border border-slate-600 bg-slate-800 px-3 py-1 text-[11px] font-semibold text-slate-100">Mark Read</button>
            ) : (
              <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Read</span>
            )}
          </div>
        </article>
      </li>
    )
  }

  const activeSmart = smartContext && smartContext.key === smartContextKey ? smartContext : null
  const normalWorkerFilter = filter !== 'Speeding' && filter !== 'Full KSA' && filter !== 'K.A.R.' && filter !== 'Favorites'
  const awaitingWorker = normalWorkerFilter && !!q.trim() && !smartUnavailable && (!smartReady || smartContext?.key !== smartContextKey)
  const searching = searchPending || awaitingWorker
  const previousSmartResults = smartContext?.results ?? []
  const shown = activeSmart ? activeSmart.results : (awaitingWorker || searchPending) ? (smartReady ? previousSmartResults : results) : results
  const scopedShown = useMemo(() => {
    const scoped = filterSearchResultsByScope(shown, legalPrefs, searchAllOverride || exactCitationQuery || filter === 'Favorites')
    return browseCategory ? scoped.filter((o) => categoryResultFilter(browseCategory, o)) : scoped
  }, [shown, legalPrefs, searchAllOverride, exactCitationQuery, filter, browseCategory])
  const displayShown = useMemo(() => {
    let enriched = scopedShown.map((o) => (o.reference_type || !proAccess ? o : applyActiveFine(o, activeFines)))
    // City Ordinances must reflect the configured department: never present the
    // built-in Atchison base sheet as another city's local code.
    if (browseCategory === 'city' && department && !/atchison/i.test(`${department.city ?? ''} ${department.name ?? ''}`)) {
      enriched = enriched.filter((o) => o.sub_category !== 'Atchison City Ordinances')
    }
    const importedPool = !proAccess || filter === 'Favorites'
      ? []
      : (!q.trim() && filter === 'All' ? [] : searchImportedOffenses(importedOffenseCards, q, filter))
    const seen = new Set(enriched.map((o) => keyOf(o)))
    return [...enriched, ...importedPool.filter((o) => !seen.has(keyOf(o)))]
  }, [scopedShown, activeFines, importedOffenseCards, q, filter, favs, proAccess, browseCategory, department])
  const exactOutsideProfile = useMemo(() => {
    if (!exactCitationQuery || searchAllOverride || filter !== 'All' || !displayShown.length) return []
    return displayShown.filter((o) => filterSearchResultsByScope([o], legalPrefs, false).length === 0)
  }, [exactCitationQuery, searchAllOverride, filter, displayShown, legalPrefs])
  const exactKarMatch = q.trim().match(/^(?:k\.?\s*a\.?\s*r\.?\s*)?(\d{1,3})-\d{1,3}[a-z]?-\d{1,4}[a-z]?\.?$/i)
  const exactKarAgency = exactKarMatch ? String(Number(exactKarMatch[1])) : ''
  const exactKarQuery = !!exactKarMatch
  const exactKarOutsideProfile = exactKarQuery && filter === 'All' && !searchAllOverride && !legalPrefs.agencies.includes(exactKarAgency)
  const looksLikeCitation = /^\s*(?:k\.?s\.?a\.?\s*)?\d+\s*[-–—]\s*\d[\d,]*(?:\s*\([a-z0-9]+\))*\s*$/i.test(q)
  const showRelevanceLabel = !!q.trim() && displayShown.length > 0 && (activeSmart ? activeSmart.natural : !looksLikeCitation)
  const nearest = useMemo(() => (activeSmart || searching || displayShown.length ? [] : suggestions(q)), [q, displayShown.length, activeSmart, searching])
  const visibleShown = displayShown.slice(0, visibleLimit)
  const hasMoreResults = displayShown.length > visibleLimit
  useEffect(() => {
    setVisibleLimit(INITIAL_RESULT_LIMIT)
  }, [q, filter, searchMode])

  const showDashboard = isDashboardVisible({ query: q, filter, browseCategory })
  const activeCategoryInfo = categoryById(browseCategory)
  const cityOrdinanceItems = useMemo(() => {
    if (browseCategory !== 'city' || !department) return []
    const isAtchisonDept = /atchison/i.test(`${department.city ?? ''} ${department.name ?? ''}`)
    return displayShown.filter((o) => o.category === 'City Ordinance' || (isAtchisonDept && o.sub_category === 'Atchison City Ordinances'))
  }, [browseCategory, department, displayShown])
  const showCityEmpty = browseCategory === 'city' && (!department || (!q.trim() && cityOrdinanceItems.length === 0))

  const displayedCitations = sharedComputerMode ? sessionCitations : savedCitations

  const runSearchForCategory = (id: LookupCategoryId) => {
    openCategory(id)
  }

  const selectedLookupOffense = (() => {
    const match = visibleShown.find((o) => keyOf(o) === desktopSelectedKey)
    if (match && !isLegalReference(match)) return match
    return visibleShown.find((o) => !isLegalReference(o)) || null
  })()

  const renderLookupCard = (o: Offense, desktopDetailMode: 'list' | 'detail' = 'detail') => {
    const k = keyOf(o)
    if (isLegalReference(o)) {
      return (
        <ReferenceCard
          key={desktopDetailMode === 'list' ? k : 'detail-' + k}
          o={o}
          fav={favs.includes(k)}
          onFav={() => toggleFav(k)}
          showAliases={settings.aliases}
          compact={settings.compact}
        />
      )
    }
    return (
      <Card
        key={desktopDetailMode === 'list' ? k : 'detail-' + k}
        o={o}
        fav={favs.includes(k)}
        onFav={() => toggleFav(k)}
        showAliases={settings.aliases}
        compact={settings.compact}
        inBasket={inBasketEverywhere(o)}
        onTier={(fine, tier) => setFine(o, fine, tier)}
        atLimit={false}
        onAdd={(fine, tier) => addCharge(o, fine, tier)}
        courtCost={calcDepartment?.courtCost ?? 0}
        departmentName={calcDepartment ? calcDepartment.shortName || calcDepartment.name : ''}
        desktopDetailMode={desktopDetailMode}
        selected={selectedLookupOffense ? keyOf(selectedLookupOffense) === k : false}
        onSelect={() => setDesktopSelectedKey(k)}
      />
    )
  }

  const withLegalGate = (node: React.ReactNode) => (
    <>
      {node}
      <LegalAcceptanceGate recordsMode={legalRecordsMode} onOpenRecords={() => { setLegalRecordsMode(true); openSettingsTab() }} onExitRecordsMode={() => setLegalRecordsMode(false)} />
    </>
  )

  if (screen === 'database') {
    return withLegalGate(<LegalDatabaseSettings prefs={legalPrefs} onChange={updateLegalPrefs} onBack={() => setScreen('main')} />)
  }

  if (screen === 'pill') {
    return withLegalGate(
      <div className="app-shell desktop-subshell">
        <DesktopSidebar tab={tab} adminVerified={adminVerified} unread={unread} sharedComputerMode={sharedComputerMode} onSelectTab={(t) => { setScreen('main'); setTab(t) }} />
        <PillIdentifier onBack={() => setScreen('main')} />
      </div>
    )
  }

  if (screen === 'news-prefs') {
    return withLegalGate(<NewsPreferencesSettings prefs={newsPrefs} onChange={updateNewsPrefs} onBack={() => setScreen('main')} />)
  }

  return withLegalGate(
    <div className="app-shell" data-nav-hidden={navHidden ? 'true' : 'false'} data-keyboard-open={keyboardOpen ? 'true' : 'false'} data-citation-dock-active={showCitationDock ? 'true' : 'false'} data-shared-computer={sharedComputerMode ? 'true' : 'false'} style={citationDockStyle}>
      <DesktopSidebar tab={tab} adminVerified={adminVerified} unread={unread} sharedComputerMode={sharedComputerMode} onSelectTab={(t) => { setTab(t); if (t === 'lookup' && tab === 'lookup') resetLookup(); if (t !== 'lookup' && screen !== 'main') setScreen('main') }} />
      <div className="app-main mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+14px)]">
      {sharedComputerMode && (
        <div className="shared-computer-banner" role="status" data-shared-computer-banner>
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-[13px] text-amber-100">
            <b>Shared-computer temporary session active.</b> New citation drafts and records stay in this tab session only and are not persisted to IndexedDB. Existing stored citations are hidden but preserved. Closing a browser is not guaranteed to securely delete information.
            <button type="button" className="ml-2 font-semibold text-amber-200 underline" onClick={endSharedComputerSession} data-shared-end-session>End temporary session</button>
          </div>
        </div>
      )}
      {sharedComputerNotice && (
        <div className="mb-3 rounded-xl border border-[color:var(--accent-border)] bg-[var(--accent-bg)] px-3 py-2 text-[13px] text-[color:var(--text-primary)]" role="status" data-shared-computer-notice>
          {sharedComputerNotice}
          <button type="button" onClick={() => setSharedComputerNotice('')} className="ml-2 font-semibold text-[color:var(--accent)]">Dismiss</button>
        </div>
      )}
      <header className="brand-header app-header mb-2 flex items-center justify-between gap-2 pr-1">
        <div className="brand-lockup">
          <img src="./icons/cophub-emblem.svg" alt="" className="brand-mark" width={42} height={46} />
          <div className="brand-text">
            <h1 className="brand-wordmark" aria-label={BRAND.displayName}><span className="brand-cop">Cop</span><span className="brand-hub">Hub</span><sup className="brand-tm">™</sup></h1>
            <p className="brand-tagline">Law Enforcement Toolkit</p>
          </div>
        </div>
        <button type="button" onClick={openSettingsTab} aria-label="Settings" className="settings-gear grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70" data-open-settings>
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-[1.7]" aria-hidden="true">
            <circle cx="12" cy="12" r="3.1" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" strokeLinejoin="round" />
          </svg>
        </button>
      </header>

      <LegalSyncBanner />
      {authNotice && (
        <p role="status" className="mb-3 rounded-xl border border-[color:var(--accent-border)] bg-[var(--accent-bg)] px-3 py-2 text-[13px] text-[color:var(--text-primary)]" data-auth-notice>
          {authNotice}
          <button type="button" onClick={() => setAuthNotice('')} className="ml-2 font-semibold text-[color:var(--accent)]">Dismiss</button>
        </p>
      )}

      <div hidden={tab !== 'lookup'} data-lookup-panel data-dashboard-visible={showDashboard ? 'true' : 'false'} data-smart-ready={smartReady ? 'true' : 'false'} data-search-pending={searching ? 'true' : 'false'}>
        <>
          <h2 className="screen-title lookup-screen-title" data-screen-title>Lookup</h2>
          <SearchBar committedQuery={q} onCommit={setQ} onPendingChange={setSearchPending} />
          {showDashboard ? (
            <>
              <LookupDashboard
                activeCategory={browseCategory}
                onSelectCategory={openCategory}
                onOpenPill={openPillTool}
                onOpenSpeeding={openSpeedingTool}
                onOpenCitation={() => { setTab('citation'); scrollMainTop() }}
                onOpenDepartment={openDepartmentResources}
              />
              <LookupAccuracyNotice compact />
            </>
          ) : (
            <>
              <div className="lookup-context-bar" data-lookup-context-bar>
                <button type="button" onClick={resetLookup} className="lookup-back-dashboard" data-back-to-dashboard>‹ Lookup</button>
                <p className="lookup-context-title" data-lookup-context-title>
                  {activeCategoryInfo ? activeCategoryInfo.title : filter === 'Speeding' ? 'Speeding Calculator' : filter === 'Favorites' ? 'Favorites' : filter === 'Full KSA' ? 'Kansas Statutes' : filter === 'K.A.R.' ? 'Kansas Administrative Regulations' : 'Search Results'}
                </p>
                <span className="lookup-context-spacer" />
                {filter !== 'Speeding' && filter !== 'Full KSA' && filter !== 'K.A.R.' && (
                  <div className="lookup-mode-toggle" role="radiogroup" aria-label="Search coverage mode" data-lookup-mode-control>
                    <button type="button" role="radio" aria-checked={searchMode === 'profile'} onClick={() => setSearchMode('profile')} className="segment-button">My Profile</button>
                    <button type="button" role="radio" aria-checked={searchMode === 'all'} onClick={() => setSearchMode('all')} className="segment-button">All Laws</button>
                  </div>
                )}
                {filter !== 'Speeding' && filter !== 'Full KSA' && filter !== 'K.A.R.' && (
                  <button type="button" aria-pressed={filter === 'Favorites'} onClick={toggleFavoritesView} className="lookup-favorites-toggle" data-favorites-shortcut>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.8l5.9-.9L12 3.6Z" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    Favorites
                  </button>
                )}
              </div>
              {searchMode === 'all' && !!q.trim() && <p className="lookup-mode-note">All Laws applies to this search only. Your saved Legal Database profile is unchanged.</p>}
              {!q.trim() && activeCategoryInfo && (
                <section className="lookup-category-intro" data-lookup-category-intro={activeCategoryInfo.id}>
                  <h3>{activeCategoryInfo.heading}</h3>
                  <p>{categoryBrowseDescription(activeCategoryInfo.id)}</p>
                  {activeCategoryInfo.id === 'city' && department && (
                    <div className="lookup-category-info" data-department-ordinances-info>
                      <span><b>Department:</b> {department.name || 'Configured department'}{department.city ? ` · ${department.city}` : ''}</span>
                      {department.ordinances?.traffic && <span><b>Traffic ordinance:</b> {department.ordinances.traffic}</span>}
                      {department.ordinances?.criminal && <span><b>Criminal ordinance:</b> {department.ordinances.criminal}</span>}
                    </div>
                  )}
                </section>
              )}
              {!(browseCategory === 'city' && !department) && <LookupAccuracyNotice compact />}
              {showCityEmpty && (
                <div className="lookup-category-empty" data-city-ordinances-empty>
                  <span className="lookup-category-empty-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-5.4 7-11.2A7 7 0 1 0 5 9.8C5 15.6 12 21 12 21Z" /><circle cx="12" cy="9.8" r="2.5" /></svg>
                  </span>
                  <h3>{department ? 'No local ordinances configured' : 'No department configured'}</h3>
                  <p>{department ? `No local ordinances are configured for ${department.name || department.city || 'this department'} yet. Add local schedule rows or local ordinance details in Settings.` : 'Connect a department profile to view applicable municipal ordinances, fine schedules, court costs and local exceptions. CopHub does not invent local code information.'}</p>
                  <button type="button" className="lookup-empty-action" onClick={openDepartmentResources} data-configure-department>Configure Department</button>
                </div>
              )}
              {!showCityEmpty && (
                <>
          {filter === 'Speeding' ? (
            <Speeding department={calcDepartment} activeFines={calcFines} />
          ) : filter === 'Full KSA' ? (
            <>
              <button type="button" onClick={() => setFilter('All')} className="mb-2 text-[13px] font-semibold text-blue-300">‹ Back to Lookup results</button>
              <FullKsaResults query={q} only enabledChapters={legalPrefs.chapters} searchAllOverride={searchAllOverride} hideSearchAll />
            </>
          ) : filter === 'K.A.R.' ? (
            <>
              <button type="button" onClick={() => setFilter('All')} className="mb-2 text-[13px] font-semibold text-blue-300">‹ Back to Lookup results</button>
              <FullKarResults query={q} only enabledAgencies={legalPrefs.agencies} searchAllOverride={searchAllOverride} hideSearchAll />
            </>
          ) : (
            <>
            {exactOutsideProfile.length > 0 && (
              <p className="lookup-exact-outside mb-2" role="status" data-exact-outside-profile>
                Exact citation outside My Profile coverage. Exact statute and regulation citations always remain searchable; your saved Legal Database profile is unchanged.
              </p>
            )}
            {!!activeSmart?.outsideScope?.length && !searchAllOverride && filter === 'All' && (
              <div className="lookup-exact-outside mb-2" role="status" data-outside-profile-suggestion>
                <p className="text-[12px] font-semibold">Possibly relevant law outside My Profile (your saved profile was not changed):</p>
                <ul className="mt-1 space-y-0.5 pl-4 text-[12px] list-disc">
                  {activeSmart.outsideScope.slice(0, 3).map((o) => (
                    <li key={keyOf(o)}><b className="font-mono">{o.ksa_code ? `K.S.A. ${o.ksa_code}` : o.reference_citation || 'Reference'}</b> — {o.title}</li>
                  ))}
                </ul>
                <button type="button" onClick={() => setSearchMode('all')} className="mt-1 rounded-full border border-blue-500/50 bg-blue-600/20 px-2.5 py-1 text-[12px] font-semibold text-blue-200" data-outside-profile-search-all>Search All Laws for this query</button>
              </div>
            )}
            {exactKarOutsideProfile && (
              <p className="lookup-exact-outside mb-2" role="status" data-exact-outside-profile>
                Exact K.A.R. citation outside My Profile coverage (agency {exactKarAgency} is disabled). Exact citations always remain searchable; your saved Legal Database profile is unchanged.
              </p>
            )}
            {exactKarQuery && (
              <div className="mb-3" data-exact-kar-result>
                <FullKarResults query={q} only enabledAgencies={legalPrefs.agencies} searchAllOverride={searchAllOverride} onSearchAll={() => setSearchMode('all')} hideSearchAll />
              </div>
            )}
            {filter === 'Favorites' && (
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-slate-400">Favorites ({displayShown.length})</p>
            )}
            {q.trim() && (
              <div className="mb-2">
                {searching && (
                  <p role="status" className="mb-1 text-[11px] font-semibold text-[color:var(--accent)]" data-search-searching>
                    Searching...
                  </p>
                )}
                {showRelevanceLabel && (
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {displayShown.some((o) => isLegalReference(o)) && !displayShown.some((o) => !isLegalReference(o)) ? 'Potentially relevant legal references.' : 'Potentially relevant statutes.'}
                  </p>
                )}
                {!!activeSmart?.suggestions?.length && (activeSmart.incomplete || !displayShown.length) && (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5" data-search-suggestions aria-label="Suggested completions">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Suggested</span>
                    {activeSmart.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setQ(s)}
                        className="rounded-full border border-blue-500/40 bg-blue-600/15 px-2.5 py-1 text-[12px] font-medium text-blue-200"
                        data-search-suggestion={s}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                <p className="text-[11px] leading-snug text-slate-500">
                  Search results are provided for reference and do not establish grounds for enforcement.
                </p>
              </div>
            )}
            <div className={`lookup-split-grid ${selectedLookupOffense ? 'has-detail can-split' : ''}`} data-lookup-split>
            <ul
              className="space-y-3 lookup-results-list"
              data-lookup-results-list
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                const cards = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(':scope > [data-offense-card]'))
                const current = (e.target as HTMLElement).closest<HTMLElement>('[data-offense-card]')
                const idx = current ? cards.indexOf(current) : -1
                const target = cards[idx + (e.key === 'ArrowDown' ? 1 : -1)]
                if (!target) return
                e.preventDefault()
                target.querySelector<HTMLElement>('button, a, summary, [tabindex]')?.focus()
              }}
            >
              {visibleShown.map((o) => renderLookupCard(o, 'list'))}
              {!displayShown.length && !searching && (!q.trim() && filter === 'All' ? (
                <li className="lookup-empty-state">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7" /><path d="m16 16 5 5" strokeLinecap="round" /></svg>
                  <span>Search to find applicable laws.</span>
                </li>
              ) : filter === 'Favorites' && !q.trim() ? (
                <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
                  No favorites yet. Tap the star on any offense card to save it here.
                </li>
              ) : (
                <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400" data-search-no-results>
                  {activeSmart?.incomplete || (!activeSmart && q.trim().length > 0 && q.trim().length < 3) ? (
                    <span data-search-incomplete>Keep typing — this partial query is still being narrowed.</span>
                  ) : activeSmart ? (
                    <>
                      No relevant statute was found for “{q}”.
                      {activeSmart.unknownCitation && ' That statute number is not in the database.'}
                    </>
                  ) : (
                    <>Nothing matched “{q}”.</>
                  )}
                  {nearest.length > 0 && !activeSmart && (
                    <>
                      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Did you mean</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {nearest.map((n) => (
                          <button
                            key={keyOf(n)}
                            onClick={() => setQ(n.title)}
                            className="rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-1 text-[12px] text-blue-200"
                          >
                            {n.title}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </li>
              ))}
            
            </ul>
            {selectedLookupOffense && (
              <aside className="lookup-detail-pane" data-lookup-detail-pane aria-label="Selected result detail">
                <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wide text-[color:var(--text-tertiary)]">Selected result</p>
                {renderLookupCard(selectedLookupOffense, 'detail')}
              </aside>
            )}
            </div>
            {hasMoreResults && (
              <div className="mt-3 flex flex-col items-center gap-1.5">
                <p className="text-[11px] text-[color:var(--text-tertiary)]" data-search-showing>Showing {visibleShown.length} of {displayShown.length} results</p>
                <button type="button" onClick={() => setVisibleLimit((n) => n + RESULT_PAGE_SIZE)} className="min-h-10 rounded-xl border border-[color:var(--border-strong)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold text-[color:var(--accent)]" data-show-more-results>
                  Show more results
                </button>
              </div>
            )}
            {q.trim().length >= 2 && (
              <div className="lookup-full-actions">
                <button type="button" onClick={openFullKsa}>
                  <span>Search all official Kansas Statutes for “{q.trim().slice(0, 60)}”</span>
                  <span aria-hidden="true">›</span>
                </button>
                <button type="button" onClick={openFullKar}>
                  <span>Search all K.A.R. agencies for “{q.trim().slice(0, 60)}”</span>
                  <span aria-hidden="true">›</span>
                </button>
              </div>
            )}
            </>
          )}
                </>
              )}
            </>
          )}
        </>
      </div>



      {visitedTabs.has('sheet') && (
        <div hidden={tab !== 'sheet'}>
          <CheatSheet department={calcDepartment} activeFines={calcFines} />
        </div>
      )}

      {visitedTabs.has('citation') && (
      <div hidden={tab !== 'citation'}>
        {!proAccess ? (
          <FreeRecordsView citations={displayedCitations} />
        ) : (
        <>
        <div className="citation-mode-switch segmented-control" role="tablist" aria-label="Citations and Court Calendar">
          <button
            type="button"
            role="tab"
            aria-selected={citationView === 'citations'}
            className="segment-button"
            onClick={() => setCitationView('citations')}
          >
            Citations
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={citationView === 'calendar'}
            className="segment-button"
            onClick={() => {
              setCitationView('calendar')
              document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0)
            }}
          >
            Court Calendar
          </button>
        </div>
        <div hidden={citationView !== 'citations'}>
          <CitationsPanel
            records={displayedCitations}
            temporaryMode={sharedComputerMode}
            loaded={citationsLoaded}
            storageError={citationsStorageError}
            selectedId={selectedCitationId}
            charges={templateCharges}
            onSave={saveTemplateCitation}
            onBasket={returnToLookupForCharges}
            onSelect={setSelectedCitationId}
            onBack={() => setSelectedCitationId(null)}
            onUpdate={updateSavedCitation}
            onDelete={removeSavedCitation}
            courtCost={department?.courtCost ?? 0}
            newCitationRequest={newCitationRequest}
            onAddToCalendar={(citationId) => {
              setCalendarAppointmentId(null)
              setCalendarCitationId(citationId)
              setCitationView('calendar')
              setTab('citation')
              document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0)
            }}
            onOpenAppointment={(appointmentId) => {
              setCalendarCitationId(null)
              setCalendarAppointmentId(appointmentId)
              setCitationView('calendar')
              setTab('citation')
              document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0)
            }}
          />
        </div>
        <div hidden={citationView !== 'calendar'}>
          <CourtCalendarPanel
            citations={savedCitations}
            initialCitationId={calendarCitationId}
            onConsumedInitialCitation={() => setCalendarCitationId(null)}
            initialAppointmentId={calendarAppointmentId}
            onConsumedInitialAppointment={() => setCalendarAppointmentId(null)}
            department={proAccess ? department : null}
            onDepartmentChange={(profile) => {
              setDepartment(profile)
              if (profile) saveDepartmentProfile(profile)
              else clearDepartmentProfile()
            }}
            onOpenCitation={(id) => {
              setSelectedCitationId(id)
              setCitationView('citations')
              setTab('citation')
              document.querySelector('.app-shell > .app-main')?.scrollTo(0, 0)
            }}
          />
        </div>
        </>
        )}
      </div>
      )}

      {visitedTabs.has('settings') && (
        <div hidden={tab !== 'settings'} data-settings-panel>
          <SettingsPanel
            settings={settings}
            setSettings={setSettings}
            department={department}
            onDepartmentChange={setDepartment}
            activeFines={activeFines}
            onActiveFinesChange={setActiveFines}
            initialDepartmentExpand={departmentInitialExpand}
            onConsumedDepartmentExpand={() => setDepartmentInitialExpand(null)}
            legalPrefs={legalPrefs}
            onOpenLegalDatabase={() => setScreen('database')}
            newsPrefs={newsPrefs}
            onOpenNewsPreferences={() => setScreen('news-prefs')}
            onOpenWelcome={() => { setWelcomeOpen(true); setTab('lookup'); setScreen('main') }}
            onBack={() => { setTab('lookup'); setScreen('main') }}
            favoritesCount={favs.length}
            onToggleFavoriteShortcut={() => {
              const next = favs.length ? [] : Array.from(new Set(offenses.slice(0, 8).map(keyOf)))
              setFavs(next)
              try { localStorage.setItem(FAV_KEY, JSON.stringify(next)) } catch {}
            }}
            onResetAppearance={() => setSettings({ theme: 'dark', size: 'normal', aliases: true, compact: false })}
            citationRecordCount={displayedCitations.length}
            citationsLoaded={citationsLoaded}
            citationStorageError={citationsStorageError}
            lastExportAt={lastExportAt}
            persistState={persistState}
            onCitationsImported={handleImported}
            onCitationsExported={handleExported}
            trackedStatutes={sync.tracked}
            offenseCount={offenseCards.length}
            legalReferenceCount={legalReferences.length}
            lastSyncedLabel={lastSyncedLabel()}
            lastSyncAt={lastSyncAt}
            syncErrors={sync.errors.length}
            syncWarnings={syncWarnings}
            proAccess={proAccess}
            sharedComputerMode={sharedComputerMode}
            onToggleSharedComputer={(enabled) => setSharedComputer(enabled)}
            onEndSharedSession={endSharedComputerSession}
          />
        </div>
      )}

      {visitedTabs.has('admin') && (
        <div hidden={tab !== 'admin'} data-admin-panel-wrap>
          {adminVerified && <AdminPanel session={cloudSession} />}
        </div>
      )}

      {welcomeOpen && (
        <WelcomeDialog
          onDismiss={() => dismissWelcome(false)}
          onOpenSettings={() => dismissWelcome(true)}
          legalPrefs={legalPrefs}
          onSelectPreset={(id: EnforcementPresetId) => updateLegalPrefs(prefsForPreset(id, legalPrefs))}
          shouldOfferDepartment={proAccess && !department && !departmentPromptSeen()}
          onSetUpDepartment={() => finishDepartmentSetup('setup')}
          onImportDepartment={() => finishDepartmentSetup('import')}
          onSkipDepartment={() => finishDepartmentSetup('later')}
        />
      )}
      {deptPromptOpen && <DepartmentSetupDialog onSetUp={() => finishDepartmentSetup('setup')} onImport={() => finishDepartmentSetup('import')} onSkip={() => finishDepartmentSetup('later')} />}

      {notes && !welcomeOpen && (
        <dialog
          ref={(el) => {
            // Mounted only while there is something to show, so a closed
            // dialog can never be left behind as an empty pill.
            if (!el) return
            dialog.current = el
            if (!el.open) el.showModal()
          }}
          onCancel={(e) => {
            e.preventDefault()
            dialog.current?.close()
          }}
          onClick={(e) => {
            // Tapping the backdrop (not the card) dismisses it too.
            if (e.target === e.currentTarget) dialog.current?.close()
          }}

          onClose={() => {
            // Mark seen only when the user actually dismisses it, so a reload
            // mid-show can never swallow the notes.
            if (notes) localStorage.setItem('ksa.seenRelease', notes.id)
            dialog.current = null
            setNotes(null)
          }}
          className="whatsnew"
          aria-labelledby="whatsnewTitle"
        >
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">What’s new</p>
          <h2 id="whatsnewTitle" className="mt-1 text-lg font-bold">{notes.title}</h2>
          {notes.items.map((it) => (
            <p key={it} className="mt-3 text-sm leading-relaxed text-slate-300">{it}</p>
          ))}
          <button
            onClick={() => dialog.current?.close()}
            className="mt-5 w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white"
          >
            Got it
          </button>
        </dialog>
      )}

      {showInstallBanner && (
        <div
          className="install-banner"
          role="status"
          data-install-banner
        >
          <div className="grow">
                        <p className="text-[13.5px] font-bold tracking-[-0.01em]">{installCopy.title}</p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-slate-400">
              {installCopy.body}
            </p>
          </div>
          <button
            className="shrink-0 px-2 py-1 text-base text-slate-500"
            aria-label="Dismiss"
            onClick={() => {
              sessionStorage.setItem('ksa.installDismissed', 'dismissed')
              setInstallDismissed(true)
            }}
          >
            ✕
          </button>
        </div>
      )}

      {visitedTabs.has('news') && (
      <div hidden={tab !== 'news'} data-news-panel>
        <div className="news-filter-row mb-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="News categories">
          {NEWS_VIEW_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setNewsFilter(f.id)}
              aria-pressed={newsFilter === f.id}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${newsFilter === f.id ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-900 text-slate-300'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="news-toolbar mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-slate-400">{unread > 0 ? `${unread} unread` : 'All updates read'}</span>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={markEverythingRead} disabled={!unread} className="min-h-8 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-[11px] font-semibold text-slate-200 disabled:opacity-40">Mark All Read</button>
            <button type="button" onClick={() => void refreshNewsNow()} disabled={newsRefreshing} className="min-h-8 rounded-full border border-blue-500/50 bg-blue-600/10 px-3 py-1 text-[11px] font-semibold text-blue-200 disabled:opacity-50">{newsRefreshing ? 'Refreshing…' : 'Refresh News'}</button>
          </div>
        </div>

        {newsRefreshFeedback && <p role="status" aria-live="polite" className="mb-2 text-[12px] leading-snug" style={{ color: 'var(--text-primary)' }}>{newsRefreshFeedback}</p>}
        {newsPrefs.allNews && (
          <p className="mb-2 rounded-xl border border-blue-500/40 bg-blue-600/10 px-3 py-2 text-[11px] leading-snug text-blue-100" data-news-all-override>
            All News override is ON — showing every statewide category, including categories disabled in News Preferences.
          </p>
        )}
        {!newsPrefs.allNews && !newsPrefs.allLegislativeNews && (
          <p className="mb-2 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-[11px] leading-snug text-slate-400">
            Legislative updates are hidden by News Preferences. Statewide items are preserved and return when All Legislative News or All News override is enabled in Settings → News Preferences.
          </p>
        )}
        {newsSync.lastError && (
          <p className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-100" role="status" data-news-stale>
            News source check failed ({newsSync.lastError}). Showing last verified items; nothing was discarded. {newsSync.lastSuccessAt ? `Last successful check: ${formatDateTime(newsSync.lastSuccessAt)}.` : ''}
          </p>
        )}
        {!!legislativeNewsMeta.errors?.length && (
          <p className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-100" role="status">
            Some official sources were unavailable during the last update; earlier verified legislative items were preserved.
          </p>
        )}
        {!!(newsSync.sourceFailures?.length || syncWarnings.length) && (
          <p className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-100" role="status" data-news-source-warnings>
            Source notice: {[...(newsSync.sourceFailures ?? []), ...syncWarnings].slice(0, 2).join(' · ')}. Previously verified items are preserved and labeled; verify official sources.
          </p>
        )}

        {!news.length ? (
          <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
            No law updates cached yet. Bundled verified updates appear offline; new checks run while the app is in use with a connection.
          </p>
        ) : (
          <>
            {newsFilter === 'all' && upcomingNews.length > 0 && (
              <section className="mb-4" aria-label="Upcoming effective dates" data-news-upcoming>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="text-[12px] font-bold uppercase tracking-wide text-amber-300">Upcoming</h2>
                  <span className="text-[11px] text-slate-500">{upcomingNews.length} item{upcomingNews.length === 1 ? '' : 's'} with explicit future dates</span>
                </div>
                <ul className="space-y-3">
                  {upcomingNews.map((n) => renderNewsCard(n, true))}
                </ul>
              </section>
            )}

            {visibleNews.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
                No updates in this category with the current News Preferences. Statewide updates remain stored; enable All News override or adjust News Preferences in Settings.
              </p>
            ) : mainNewsRows.length === 0 ? (
              <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
                All updates in this view are listed in the Upcoming section above.
              </p>
            ) : (
              <>
                {newsFilter === 'all' && <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-slate-400">Latest Updates</h2>}
                <ul className="space-y-3">
                  {mainNewsRows.map(({ item, relevant }) => renderNewsCard(item, false, relevant))}
                </ul>
              </>
            )}
          </>
        )}
        <p className="mt-4 text-[11px] leading-snug text-slate-500">
          In-app News checks run when the app opens, every 15 minutes during active sessions, on reconnect and on return to the app. Manual Refresh News is available above. Background push notifications are intentionally excluded. Last successful News check: {newsSync.lastSuccessAt ? formatDateTime(newsSync.lastSuccessAt) : (lastNewsCheckedAt ? formatDateTime(lastNewsCheckedAt) + ' (bundled/offline check)' : 'bundled verified data')}. Proposed or pending bills/regulations are never treated as enforceable law. Open the official source and verify current text before enforcement.
          <br />
          Legislative source: Kansas Legislature official API ({legislativeNewsMeta.biennium ?? 'current biennium'}; bundled {legislativeNewsMeta.generatedAt ? formatDateTime(legislativeNewsMeta.generatedAt) : 'unknown'}). Statute text synced from ksrevisor.gov · last {lastSyncAt ? formatDateTime(lastSyncAt) : lastSyncedLabel()}.
        </p>
      </div>
      )}

      </div>

      <nav className="nav-tabs app-tabbar" aria-label="Main navigation" data-tabbar data-tab-count={navTabs(adminVerified).length} data-hidden={(navHidden || keyboardOpen) ? 'true' : 'false'}>
        {(navTabs(adminVerified) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tab === t}
            onClick={() => { setTab(t); if (t === 'lookup' && tab === 'lookup') resetLookup() }}
            className="nav-tab"
            data-tab={t}
            data-admin-layout={t === 'admin' ? '' : undefined}
            data-verified={t === 'admin' ? 'true' : undefined}
            data-admin-tab={t === 'admin' ? '' : undefined}
          >
            <TabIcon tab={t} />
            <span className="nav-label">
              {tabLabel(t)}
              {t === 'news' && unread > 0 && <span className="nav-badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
            </span>
          </button>
        ))}
      </nav>

      {proNotice && (
        <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/65 p-4" role="dialog" aria-modal="true" aria-label="CopHub Pro required" data-pro-notice>
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-4 text-slate-100">
            <h2 className="text-lg font-bold">CopHub Pro required</h2>
            <p className="mt-2 text-sm leading-snug text-slate-300">{proNotice}</p>
            <button type="button" onClick={() => setProNotice('')} className="mt-4 min-h-11 w-full rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white">OK</button>
          </div>
        </div>
      )}

      {showCitationDock &&
        (() => {
          const totals = citations.map((g) => totalsForCharges(g, department?.courtCost ?? 0))
          const grand = totals.reduce((n, t) => n + t.total, 0)
          const hardCount = totals.filter((t) => t.hard).length
          return (
            <div ref={citationDockRef} className="citation-dock fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl px-3 pb-[calc(env(safe-area-inset-bottom)+10px)]" data-citation-dock aria-label="Citation basket" role="region">
              <div className="rounded-2xl border border-blue-500/40 bg-slate-900/95 p-2.5 shadow-[0_10px_30px_rgba(0,0,0,0.6)] backdrop-blur">
                {citations.map((group, gi) => {
                  if (!group.length) return null
                  const t = totals[gi]
                  return (
                    <div
                      key={gi}
                      className={`mb-2 rounded-xl border p-2 ${t.hard ? 'border-red-500/50 bg-red-500/[0.07]' : 'border-slate-700 bg-slate-900/60'}`}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="flex items-baseline gap-1.5">
                          <span className="text-[10.5px] font-extrabold uppercase tracking-[0.1em] text-blue-300">
                            Citation {gi + 1}
                          </span>
                          {t.hard && (
                            <span className="text-[9.5px] font-extrabold uppercase tracking-[0.07em] text-red-300">
                              Must appear - leave total off
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-1.5 text-[10.5px] text-slate-500">
                          {group.length} / 4
                          <button
                            type="button"
                            onClick={() => useCitationGroupInTemplate(gi)}
                            aria-label={`Use citation ${gi + 1} in Citation template`}
                            data-use-in-citation={gi}
                            className="rounded-full border border-blue-500/60 bg-blue-600/20 px-2 py-0.5 text-[10.5px] font-semibold text-blue-200"
                          >
                            Use in Citation
                          </button>
                          <button
                            type="button"
                            onClick={() => setCitations((g) => g.map((x, i) => (i === gi ? [] : x)))}
                            className="underline"
                          >
                            Clear
                          </button>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {group.map((b) => (
                          <button
                            type="button"
                            key={`${keyOf(b)}|${b.fine}`}
                            onClick={() => removeCharge(b)}
                            className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${b.must_appear ? 'border-red-500/50 bg-red-500/10 text-red-200' : 'border-slate-600 text-slate-300'}`}
                          >
                            {b.ksa_code ?? b.city_section ?? 'Ord.'}
                            <span className="opacity-70">{b.fine}</span> ✕
                          </button>
                        ))}
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between text-[11.5px] text-slate-400">
                        <span>
                          Fines ${t.sum.toFixed(2)}{t.surcharge ? ` + surcharge $${t.surcharge.toFixed(2)}` : ''} · {t.court ? `court $${t.court.toFixed(2)}` : 'no court cost'}
                          {t.appear ? ` · ${t.appear} M/A` : ''}
                        </span>
                        <span className="flex items-baseline gap-1.5">
                          <span className="font-mono font-bold text-slate-100">
                            {t.total === 0 ? '—' : `$${t.total.toFixed(2)}`}
                          </span>
                          {t.hard && <span className="text-[9.5px] font-bold text-red-300">REFERENCE</span>}
                        </span>
                      </div>
                    </div>
                  )
                })}
                {citations.filter((g) => g.length).length > 1 && (
                  <div className="flex items-baseline justify-between border-t border-blue-500/30 pt-2">
                    <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-blue-300">
                      Both citations{hardCount ? ' · reference' : ''}
                    </span>
                    <span className="font-mono text-xl font-extrabold text-slate-100">${grand.toFixed(2)}</span>
                  </div>
                )}
              </div>
            </div>
          )
        })()}

    </div>
  )
}

function TabIcon({ tab }: { tab: Tab | 'admin' }) {
  const common = { viewBox: '0 0 24 24', className: 'nav-icon', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (tab === 'lookup') return <svg {...common}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
  if (tab === 'sheet') return <svg {...common}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5a2.5 2.5 0 0 1 2.5 2.5v-16Z" /></svg>
  if (tab === 'citation') return <svg {...common}><rect x="5" y="3.5" width="14" height="17" rx="2.2" /><path d="M9 8h6M9 12h6M9 16h3.5" /></svg>
  if (tab === 'news') return <svg {...common}><path d="M5 19.5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v10.5a2 2 0 0 0 2 2H5Z" /><path d="M7.5 8.5h8M7.5 12h8M7.5 15.5h4.5" /></svg>
  if (tab === 'settings') return <svg {...common}><circle cx="12" cy="12" r="3.1" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" strokeLinejoin="round" /></svg>
  return <svg {...common}><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 9.5 4.1-1.3 7-5.1 7-9.5V6l-7-3Z" /><path d="m9.3 12 1.9 1.9 3.6-3.8" /></svg>
}

function FreeRecordsView({ citations }: { citations: CitationRecord[] }) {
  const [appointments, setAppointments] = useState<CourtAppointment[]>([])
  useEffect(() => {
    let alive = true
    void listAppointments().then((rows) => { if (alive) setAppointments(rows) }).catch(() => {})
    return () => { alive = false }
  }, [])
  return (
    <div data-free-records>
      <div className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[13px] leading-snug text-amber-100" role="status">
        <b>CopHub Pro is required</b> to create or manage citations and court appointments. Your existing records are preserved and remain viewable. Export a backup under Settings → Citation Backup, or restore Pro access to edit again.
      </div>
      <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wide text-slate-400">Saved citations ({citations.length})</h2>
      {citations.length ? (
        <ul className="space-y-2">
          {citations.map((c) => (
            <li key={c.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-[13px] text-slate-300" data-readonly-citation>
              <b className="text-slate-100">{citationLabel(c)}</b>
              <p className="mt-0.5 text-[12px] text-slate-400">{formatMonthDayYear(c.date || c.createdAt)}{c.infractions ? ` · ${c.infractions.slice(0, 180)}` : ''}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">No saved citations. CopHub Pro is required to create citations.</p>
      )}
      <h2 className="mb-2 mt-4 text-[12px] font-bold uppercase tracking-wide text-slate-400">Court appointments ({appointments.length})</h2>
      {appointments.length ? (
        <ul className="space-y-2">
          {appointments.map((a) => (
            <li key={a.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-[13px] text-slate-300" data-readonly-appointment>
              <b className="text-slate-100">{a.title || a.caseNumber || 'Court appointment'}</b>
              <p className="mt-0.5 text-[12px] text-slate-400">{formatMonthDayYear(a.date)}{a.startTime ? ' at ' + formatTime12(a.startTime) : ''}{a.caseNumber ? ` · ${a.caseNumber}` : ''}{a.status ? ` · ${a.status}` : ''}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">No saved court appointments. CopHub Pro is required to create or manage them.</p>
      )}
    </div>
  )
}

function referencePreview(o: Offense): string {
  const raw = o.reference_text ?? ''
  if (!raw) return o.quick_notes ?? ''
  if (o.reference_type === 'kar') {
    const body = raw
      .replace(/^Kansas Administrative Regulations[\s\S]*?Article[^\n]*\n/i, '')
      .replace(/^\s*K\.A\.R\.[^\n]*\n/i, '')
      .replace(/^\s*\d+[a-z]?-[^\n]*\n/i, '')
      .trim()
    return body.length > 420 ? body.slice(0, 419).trimEnd() + '…' : body
  }
  return raw.length > 420 ? raw.slice(0, 419).trimEnd() + '…' : raw
}

const ReferenceCard = memo(function ReferenceCard({ o, fav, onFav, showAliases, compact }: { o: Offense; fav: boolean; onFav: () => void; showAliases: boolean; compact: boolean }) {
  const isKar = o.reference_type === 'kar'
  const isCase = o.reference_type === 'case_law'
  const isFederal = o.reference_type === 'federal'
  const sourceLabel = isKar ? 'rules.ks.gov' : isCase ? 'kscourts.gov' : isFederal ? (o.sub_category?.includes('C.F.R.') ? 'ecfr.gov' : 'govinfo.gov') : 'ksoutdoors.gov'
  return (
    <li className="rounded-2xl border border-blue-500/40 bg-slate-900/70 p-3" data-reference-type={o.reference_type ?? 'reference'}>
      <div className="mb-2 flex items-start gap-2">
        <div className="flex grow flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 text-[11px] text-blue-200">
            <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">{isKar ? 'K.A.R.' : isCase ? 'CASE LAW' : isFederal ? 'FEDERAL' : 'KDWP'}</span>
            <span className="font-mono font-semibold">{isKar ? (o.reference_id ?? '').replace(/^kar:/, '') : isCase ? (o.reference_id ?? '').replace(/^case:/, '') : isFederal ? 'U.S. Code / C.F.R.' : 'Regulations'}</span>
          </span>
          <span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">
            {isKar ? 'Administrative regulation' : isCase ? 'Case law index' : isFederal ? 'Federal legal reference' : 'Regulation summary'}
          </span>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
            Reference only · not an offense
          </span>
        </div>
        <button onClick={onFav} aria-label="Favorite" className="text-lg leading-none">
          <span className={fav ? 'text-amber-400' : 'text-slate-600'}>{fav ? '★' : '☆'}</span>
        </button>
      </div>
      <p className="text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">{o.reference_citation}</p>
      <h2 className="mt-0.5 text-[16px] font-bold leading-snug">{o.title}</h2>
      <p className="mt-1 text-[11px] text-slate-500">
        {o.reference_authority}{o.reference_heading ? ' · ' + o.reference_heading : ''}
      </p>
      {!isKar && !isCase && !isFederal && (
        <p className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] leading-snug text-amber-200">
          KDWP seasonal/location warning: seasons, limits, location restrictions and closures are date- and area-specific. Verify current dates, area-specific restrictions and emergency closures on ksoutdoors.gov before enforcement.
        </p>
      )}
      {!compact && (
        <p className="mt-2 line-clamp-5 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{referencePreview(o)}</p>
      )}
      <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2">
        <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {isKar ? 'View regulation text · open official source' : isCase ? 'View case reference · open official decision' : isFederal ? 'View federal reference text · open official source' : 'View regulation excerpt · open official source'}
        </summary>
        <p className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-400">{o.reference_text}</p>
        <a
          href={o.reference_url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200"
        >
          {o.reference_citation} on {sourceLabel} ↗
        </a>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500">Reference only. Verify current law and agency policy before enforcement.</span>
          <ReportInaccuracyButton reference={o.reference_citation || o.reference_id || ''} />
        </div>
      </details>
      {showAliases && !!o.aliases.length && (
        <p className="mt-2 text-[11px] text-slate-500 desktop-list-hide">Also: {o.aliases.join(' · ')}</p>
      )}
    </li>
  )
})

const Card = memo(function Card({ o, fav, onFav, showAliases, compact, inBasket, onAdd, onTier, atLimit, courtCost, departmentName, desktopDetailMode = 'detail', selected = false, onSelect }: { o: Offense; fav: boolean; onFav: () => void; showAliases: boolean; compact: boolean; inBasket: boolean; onAdd: (fine?: string, tier?: FineTier) => void; onTier: (fine: string, tier?: FineTier) => void; atLimit: boolean; courtCost: number; departmentName: string; desktopDetailMode?: 'list' | 'detail'; selected?: boolean; onSelect?: () => void }) {
  // Imported schedules may provide explicit tiers; legacy sheet strings such as
  // "1st: $400.00, 2nd: $800.00" are parsed into the same structure.
  const tiers = o.fine_tiers?.length ? o.fine_tiers : parseFineTiers(o.fine)
  const [tierIndex, setTierIndex] = useState(0)
  const safeIndex = tiers?.length ? Math.min(tierIndex, tiers.length - 1) : 0
  const selectedTier = tiers?.[safeIndex]
  const tierFine = selectedTier?.fine ?? o.fine
  const effectiveMustAppear = selectedTier?.mustAppear ?? !!o.must_appear
  const effectiveNoCourt = selectedTier?.noCourtCost ?? !!o.no_court_cost
  const effectiveSurcharge = selectedTier?.surcharge ?? o.surcharge
  const effectiveCourtOverride = selectedTier?.noCourtCost ? undefined : (selectedTier?.courtCost ?? o.court_cost_override)
  const type = o.imported_fine ? { text: 'Imported local', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' } : TYPE_LABEL[o.offense_type]
  const st = statuteFor(o.ksa_code)
  return (
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3" data-offense-card={keyOf(o)} data-desktop-selected={selected ? 'true' : undefined} data-desktop-mode={desktopDetailMode} onClick={(e) => { if (onSelect && !(e.target as HTMLElement).closest('button,a,summary,input,select,textarea,label')) onSelect() }}>
      <div className="mb-2 flex items-start gap-2">
        <div className="flex grow flex-wrap gap-1.5">
          {o.ksa_code && (
            <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 text-[11px] text-blue-200">
              <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">Statute</span>
              <span className="font-mono font-semibold">{o.ksa_code}</span>
            </span>
          )}
          {o.city_section && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
              <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">Ord</span>
              <span className="font-mono font-semibold">{o.city_ordinance?.replace('Ord. ', '')}</span>
              <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">Section</span>
              <span className="font-mono font-semibold">{o.city_section}</span>
            </span>
          )}
        </div>
        <button
          onClick={() => onAdd(tierFine, selectedTier)}
          disabled={o.state_law || (atLimit && !inBasket)}
          aria-label="Add to total"
          title={o.state_law ? (departmentName ? `State law - no ${departmentName} fine` : 'State law - no local fine') : undefined}
          className={`grid h-7 w-7 place-items-center rounded-full border text-sm leading-none ${inBasket ? 'border-blue-500 bg-blue-600 text-white' : o.state_law || atLimit ? 'border-slate-700 text-slate-600' : 'border-slate-600 text-slate-300'}`}
        >
          {inBasket ? '✓' : '+'}
        </button>
        <button onClick={onFav} aria-label="Favorite" className="text-lg leading-none">
          <span className={fav ? 'text-amber-400' : 'text-slate-600'}>{fav ? '★' : '☆'}</span>
        </button>
      </div>

      <h2 className="text-[17px] font-bold leading-snug">{o.title}</h2>
      {desktopDetailMode === 'list' && onSelect && (
        <button
          type="button"
          onClick={onSelect}
          className="desktop-detail-select mt-1.5 rounded-lg border border-blue-500/40 bg-blue-600/10 px-2.5 py-1 text-[12px] font-semibold text-blue-200"
          aria-label={`View details for ${o.title}`}
        >
          View details
        </button>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className={`rounded-full border px-2 py-0.5 font-semibold ${type.cls}`}>{type.text}</span>
        {o.imported_fine && (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">
            Imported fine schedule{o.imported_fine && o.imported_fine !== 'Imported fine schedule' ? ` · ${o.imported_fine}` : ''}
          </span>
        )}
        {o.state_law ? (
          <span className="rounded-full border border-blue-400/50 bg-blue-500/15 px-2 py-0.5 font-mono text-blue-200">
            {departmentName ? `State law — no ${departmentName} amount` : 'State law — no local amount'}
          </span>
        ) : (
          <>
            <span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-white">
              {selectedTier && selectedTier.label !== 'Default' ? `${selectedTier.label} · ` : ''}Fine {tierFine}
            </span>
            {effectiveSurcharge && (
              <span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-slate-200">
                + surcharge {effectiveSurcharge}
              </span>
            )}
            {effectiveNoCourt ? (
              <span className="text-slate-500">no court cost (exception)</span>
            ) : effectiveCourtOverride ? (
              <span className="text-slate-500">+ court {effectiveCourtOverride} (imported)</span>
            ) : departmentName ? (
              <span className="text-slate-500">+ court ${courtCost.toFixed(2)}</span>
            ) : (
              <span className="text-slate-500">court cost requires department profile</span>
            )}
          </>
        )}
        {st?.repealed && (
          <span className="rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 font-semibold text-red-300">
            Repealed — verify code
          </span>
        )}
        {!st?.repealed && st?.effectiveDate && isFuture(st.effectiveDate) && (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300">
            Effective {formatMonthDayYear(st.effectiveDate)}
          </span>
        )}
        {!st?.repealed && st?.warningUntil && (
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300">
            {isReached(st.warningUntil)
              ? `Enforcement began ${st.warningUntil}`
              : `Warning till ${st.warningUntil}`}
          </span>
        )}
        {!o.state_law && !st?.repealed && sync.amended.includes(o.ksa_code ?? '') && (
          <span className="rounded-full border border-blue-500/40 bg-blue-600/10 px-2 py-0.5 font-semibold text-blue-200">
            Recently amended
          </span>
        )}
      </div>

      {effectiveMustAppear && (
        <p className="mt-2 rounded-lg border border-red-500/50 bg-red-500/10 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-red-300">
          Must appear — do not write a fine on the citation
        </p>
      )}

      {tiers && tiers.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-2 desktop-list-hide">
          {tiers.map((t, i) => (
            <button
              key={`${t.label}-${i}`}
              onClick={() => {
                setTierIndex(i)
                onTier(t.fine, t)
              }}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${safeIndex === i ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-600 text-slate-300'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {!compact && (() => {
        const guide = o.ksa_code ? STATUTE_GUIDES[o.ksa_code] : undefined
        return (
          <div className="mt-2 space-y-2 desktop-result-detail" data-statute-requirements data-requirements-status={guide ? 'source-summary-available' : 'official-text-only'}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Statutory Requirements</p>
            {guide ? (
              <>
                <ul className="list-disc pl-4 text-sm text-slate-300">
                  {guide.requirements.map((el) => <li key={el}>{el}</li>)}
                </ul>
                {!!guide.exceptions?.length && (
                  <div data-requirement-section="exceptions">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Exceptions and Limitations</p>
                    <ul className="mt-1 list-disc pl-4 text-sm text-slate-300">
                      {guide.exceptions.map((el) => <li key={el}>{el}</li>)}
                    </ul>
                  </div>
                )}
                {!!guide.documentation?.length && (
                  <div data-requirement-section="documentation">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Documentation Considerations</p>
                    <ul className="mt-1 list-disc pl-4 text-sm text-slate-300">
                      {guide.documentation.map((el) => <li key={el}>{el}</li>)}
                    </ul>
                  </div>
                )}
                {!!guide.related?.length && (
                  <div data-requirement-section="related">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Related Laws</p>
                    <p className="mt-1 text-sm text-slate-300">{guide.related.join(' · ')}</p>
                  </div>
                )}
                <p className="text-[11px] leading-snug text-slate-500">Source-supported summary derived from the official Kansas statute text shown below. Verify current official text and applicable subsections; this is not independent legal advice.</p>
              </>
            ) : (
              <p className="text-sm text-slate-400" data-no-reviewed-summary>A reviewed statutory summary is unavailable for this offense. Review the official statutory text below and verify the required elements, subsection, classification, exceptions and penalties at ksrevisor.gov before citing.</p>
            )}
          </div>
        )
      })()}

      {o.quick_notes && (
        <div className="mt-2 rounded-xl bg-slate-800/70 p-2 desktop-result-detail">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Quick notes</p>
          <p className="text-sm text-slate-300">{o.quick_notes}</p>
        </div>
      )}

      {st && (
        <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2 desktop-result-detail">
          <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Official statute {st?.repealed ? '(repealed)' : ''} — open source
          </summary>
          <p className="mt-1.5 text-[13px] font-semibold text-slate-200">{st.title}</p>
          <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-400">
            {st.text}
          </p>
          {st?.history && (
            <p className="mt-1.5 text-[11px] text-slate-500">
              <span className="font-semibold uppercase tracking-wide">History:</span> {st.history}
            </p>
          )}
          <a
            href={st.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1.5 inline-block rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200"
          >
            {st.code} on ksrevisor.gov ↗
          </a>
        </details>
      )}

      {showAliases && !!o.aliases.length && (
        <p className="mt-2 text-[11px] text-slate-500">Also: {o.aliases.join(' · ')}</p>
      )}
    </li>
  )
})

function bandRange(label: string): [number, number] | null {
  const m = label.match(/(\d+)\s*[–\-]\s*(\d+)/)
  if (m) return [Number(m[1]), Number(m[2])]
  const n = label.match(/\d+/)
  if (n && /over/i.test(label)) return [Number(n[0]), 999]
  return null
}

function Speeding({ department, activeFines }: { department: DepartmentProfile | null; activeFines: ActiveFine[] }) {
  const [zone, setZone] = useState(false)
  const [over, setOver] = useState('')
  const imported = importedSpeedBands(activeFines)
  const usingImported = imported.length > 0
  if (!department && !usingImported) return (
    <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
      <p className="font-semibold">No department profile or imported speeding schedule configured.</p>
      <p className="mt-1">Open Settings → Department profile to choose Atchison PD or import an encrypted department backup, or import a fine schedule with speed bands under Fines. No speeding defaults are active for new users.</p>
    </div>
  )
  const bands: Array<{ band: string; fine: string; surcharge?: string; mustAppear?: boolean; noCourtCost?: boolean; courtCost?: string; sourceName?: string }> = usingImported
    ? imported
    : (department?.speedBands ?? []).map((b) => ({ ...b }))
  const baseCourt = department?.courtCost ?? 0
  const zoneAdd = department?.schoolZoneAdd ?? 0
  const sourceNames = [...new Set(imported.map((b) => b.sourceName).filter(Boolean))].join(', ')

  const mph = Number(over)
  const band = !mph || mph < 1
    ? null
    : bands.find((s) => {
        const range = bandRange(s.band)
        return range ? mph >= range[0] && mph <= range[1] : false
      }) ?? null
  const bandFine = band?.fine && band.fine.startsWith('$') ? moneyValue(band.fine) : null
  const bandSurcharge = band ? surchargeValue(band.surcharge, band.fine) : 0
  const bandCourt = band ? (band.noCourtCost ? 0 : (moneyValue(band.courtCost ?? '') ?? baseCourt)) : baseCourt
  const mustAppearBand = !!band && (band.mustAppear || band.fine === 'M/A' || bandFine === null)
  const total = band && !mustAppearBand && bandFine !== null ? bandFine + bandSurcharge + (zone && department ? zoneAdd : 0) + bandCourt : null

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <p className="text-sm text-slate-300">
          {usingImported ? `Imported speeding bands from ${sourceNames || 'the active fine schedule'} override profile bands.` : `${department?.shortName || department?.name} speeding fines by band.`}
          {' '}
          {usingImported
            ? `Court cost uses each imported override if present${department ? `, otherwise the department flat $${baseCourt.toFixed(2)}` : '; no department court cost is configured'}.`
            : `Court cost is a flat $${baseCourt.toFixed(2)} and is added to the total.`}
        </p>
        {department && (
          <label className="mt-3 flex items-center justify-between rounded-xl bg-slate-800 px-3 py-2 text-sm font-semibold">
            School zone (+${zoneAdd.toFixed(2)})
            <input type="checkbox" checked={zone} onChange={(e) => setZone(e.target.checked)} className="h-5 w-5" />
          </label>
        )}
        {!department && <p className="mt-2 text-[11px] text-slate-500">No department profile is configured, so no school-zone add or default court cost is applied.</p>}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          How many mph over
        </label>
        <input
          value={over}
          onChange={(e) => setOver(e.target.value.replace(/\D/g, '').slice(0, 3))}
          inputMode="numeric"
          placeholder="e.g. 17"
          className="mt-1 w-full rounded-xl bg-slate-800 px-3 py-2 font-mono text-lg outline-none"
        />
        <p className="mt-2 text-sm">
          {band ? (
            <>
              <span className="text-slate-400">{band.band}: </span>
              <span className="font-mono">{band.fine}{band.surcharge ? ` + ${band.surcharge} surcharge` : ''}</span>
              <span className="text-slate-400"> → total </span>
              <span className="font-mono text-white">{mustAppearBand ? 'M/A' : total === null ? 'M/A' : `$${total.toFixed(2)}`}</span>
            </>
          ) : (
            <span className="text-slate-500">Enter a number over the limit.</span>
          )}
        </p>
      </div>

      <table className="w-full overflow-hidden rounded-2xl border border-slate-800 text-sm">
        <tbody>
          {bands.map((s) => {
            const numeric = s.fine.startsWith('$') ? moneyValue(s.fine) : null
            const surcharge = surchargeValue(s.surcharge, s.fine)
            const court = s.noCourtCost ? 0 : (moneyValue(s.courtCost ?? '') ?? baseCourt)
            const rowTotal = numeric === null || s.mustAppear ? null : numeric + surcharge + (zone && department ? zoneAdd : 0) + court
            return (
              <tr key={s.band} className="border-b border-slate-800 last:border-0">
                <td className="p-3 text-slate-300">{s.band}</td>
                <td className="p-3 text-right font-mono text-slate-200">{s.fine}{s.surcharge ? ` + ${s.surcharge}` : ''}</td>
                <td className="p-3 text-right font-mono text-slate-400">
                  {rowTotal === null ? 'M/A' : `$${rowTotal.toFixed(2)}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500">
        Middle column is the fine (plus surcharge if imported); right adds fine, surcharge, school-zone add where applicable and court cost.
      </p>
    </div>
  )
}
function CheatSheet({ department, activeFines }: { department: DepartmentProfile | null; activeFines: ActiveFine[] }) {
  const today = new Date().toISOString().slice(0, 10)
  const trackedStatutes = Object.values(statutesByCode)
  const watchStatutes = trackedStatutes.filter((s) => (s.warningUntil && s.warningUntil > today) || (s.effectiveDate && s.effectiveDate > today))
  const repealedCount = trackedStatutes.filter((s) => s.repealed).length
  const importedBands = importedSpeedBands(activeFines)
  const importedSources = [...new Set(activeFines.map((f) => f.sourceName).filter(Boolean))]
  const ordinanceBits = department ? [
    department.ordinances.traffic ? `${department.ordinances.traffic} - traffic` : '',
    department.ordinances.criminal ? `${department.ordinances.criminal} - criminal` : '',
  ].filter(Boolean) : []
  return (
    <div className="space-y-3">
      {department ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{department.shortName || department.name}</p>
          <p className="mt-1 text-2xl font-bold">${department.courtCost.toFixed(2)}</p>
          <p className="text-sm text-slate-400">Court cost applied to every fine for this profile.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          <p className="font-semibold">No department profile configured.</p>
          <p className="mt-1">Court cost, speeding bands and local ordinances are not defaulted. Open Settings → Department profile to choose Atchison PD or import an encrypted department backup. General lookup, 10-codes, phonetic alphabet and legal references remain available.</p>
        </div>
      )}
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Common 10-codes</span>
          <span className="float-right text-[13px] text-slate-500">{tenCodes.length} codes ▾</span>
        </summary>
        <ul className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
          {tenCodes.map((c) => (
            <li key={c.code} className="flex items-baseline gap-2 border-b border-slate-800/60 pb-1">
              <span className="ten-code shrink-0 font-mono text-[16px] font-semibold">{c.code}</span>
              <span className="text-[16px] leading-snug text-slate-300">{c.meaning}</span>
            </li>
          ))}
        </ul>
      </details>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Phonetic Alphabet</span>
          <span className="float-right text-[13px] text-slate-500">{phonetic.length} letters ▾</span>
        </summary>
        <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
          {phonetic.map((p) => (
            <li key={p.letter} className="flex items-baseline gap-3 border-b border-slate-800/60 pb-1">
              <span className="ten-code shrink-0 font-mono text-[16px] font-semibold">{p.letter}</span>
              <span className="text-[16px] leading-snug text-slate-300">{p.word}</span>
            </li>
          ))}
        </ul>
      </details>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-sm text-slate-300">
        <p className="font-semibold">Ordinances in force</p>
        <p className="mt-1 text-slate-400">{department ? (ordinanceBits.length ? ordinanceBits.join('. ') + '.' : 'No ordinances configured for this profile.') : 'No department profile configured; choose or import one in Settings to show local ordinances.'}</p>
        <p className="mt-2 text-slate-400">
          Mandatory appearance offenses (M/A) cannot be fined on the spot; the speeding table and the
          calculator under the Speeding pill cover the bands.
        </p>
      </div>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Legal reference quick guide</span>
          <span className="float-right text-[13px] text-slate-500">{legalReferenceCounts.total} references ▾</span>
        </summary>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-300">
          <li>{legalReferenceCounts.karEffective} effective K.A.R. Agency 115 regulations</li>
          <li>{karFullCoverage.counts.policies} official K.A.R. policies across {karFullCoverage.counts.agenciesListed} agencies ({karFullCoverage.counts.effective} effective, {karFullCoverage.counts.inactive} inactive)</li>
          <li>KDWP seasons, limits and location restrictions are date/area-specific — verify current notices and emergency closures on ksoutdoors.gov</li>
          <li>{legalReferenceCounts.kdwpDocuments} official KDWP regulation summaries ({legalReferenceCounts.kdwpChunks} searchable excerpts)</li>
          <li>{legalReferenceCounts.caseLaw} published Kansas appellate decisions in the case-law index</li>
          <li>{legalReferenceCounts.federalSections ?? 0} federal U.S. Code/C.F.R. references ({legalReferenceCounts.federal ?? 0} searchable excerpts)</li>
        </ul>
        <p className="mt-2 text-[12px] text-slate-400">
          Search them with My Profile or All Laws, or use the full K.S.A. or K.A.R. search actions after entering a query. They are legal references, not offenses; verify the official text before enforcement.
        </p>
      </details>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Published case law index</span>
          <span className="float-right text-[13px] text-slate-500">{caseLawReferences.length} decisions ▾</span>
        </summary>
        <ul className="mt-3 space-y-2 text-sm text-slate-300">
          {caseLawReferences.map((c) => (
            <li key={c.reference_id} className="border-b border-slate-800/60 pb-1.5 last:border-0">
              <a href={c.reference_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-200 underline">
                {c.title}
              </a>
              <p className="text-[11px] text-slate-500">{c.reference_citation} · Published</p>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12px] text-slate-400">
          Metadata index only; open the official opinion on kscourts.gov before relying on a holding.
        </p>
      </details>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Legal changes &amp; effective-date watch</span>
          <span className="float-right text-[13px] text-slate-500">{watchStatutes.length} watch · {repealedCount} repealed</span>
        </summary>
        <p className="mt-3 text-sm text-slate-300">Tracked amendments this sync: {sync.amended.length ? sync.amended.join(', ') : 'none'}.</p>
        {watchStatutes.length ? (
          <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
            {watchStatutes.slice(0, 12).map((s) => (
              <li key={s.code} className="border-b border-slate-800/60 pb-1.5 last:border-0">
                <span className="font-mono font-semibold text-blue-200">{s.code}</span>{' '}
                <span>{s.warningUntil ? `watch until ${formatMonthDayYear(s.warningUntil)}` : `effective ${formatMonthDayYear(s.effectiveDate)}`} — {s.title}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[12px] text-slate-500">No tracked future effective/enforcement dates in the current snapshot.</p>
        )}
        <p className="mt-2 text-[12px] text-slate-400">Historical/repealed sections remain searchable by exact citation in Full KSA with their official history and inactive labels. Confirm current status on ksrevisor.gov before enforcement.</p>
      </details>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <summary className="cursor-pointer list-none">
          <span className="text-[16px] font-semibold uppercase tracking-wide text-slate-500">Imported local fine schedule</span>
          <span className="float-right text-[13px] text-slate-500">{activeFines.length} rows · {importedBands.length} speed bands</span>
        </summary>
        {activeFines.length ? (
          <ul className="mt-3 space-y-1.5 text-sm text-slate-300">
            <li>Activated local rows: {activeFines.length} ({new Set(activeFines.map((f) => f.tier).filter(Boolean)).size} named tiers, {activeFines.filter((f) => f.surcharge).length} surcharges, {activeFines.filter((f) => f.mustAppear).length} mandatory appearances, {activeFines.filter((f) => f.noCourtCost).length} court-cost exceptions).</li>
            <li>Imported speeding bands: {importedBands.length}.</li>
            <li>Source: {importedSources.length ? importedSources.join(', ') : 'local import'}.</li>
            <li>Matching legal cards, citation totals and speeding calculations use these activated values. Verify the official schedule and your department profile before writing a fine.</li>
          </ul>
        ) : (
          <p className="mt-3 text-sm text-slate-400">No active imported fine schedule. Add or import one under Fines; nothing activates without mandatory review.</p>
        )}
      </details>
    </div>
  )
}

export default function Page() {
  return <LegalProvider><PageInner /></LegalProvider>
}

