'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { search, keyOf, offenses, offenseCards, legalReferences, suggestions } from '../lib/search'
import { isLegalReference, caseLawReferences, legalReferenceCounts } from '../lib/references'
import { referenceNews } from '../lib/reference-news'
import { FILTERS, type Filter, type FineTier, type Offense, type Tab } from '../lib/types'
import { loadDepartmentProfile, type DepartmentProfile } from '../lib/departments'
import { ago, codesFor, hide, hiddenIds, load as loadNews, markSeen, NEWS_FILTERS, newsCategory, seenIds, type NewsCategory, type NewsItem } from '../lib/news'
import { legislativeItems, lastSyncedLabel, statuteFor, statutesByCode, sync } from '../lib/statutes'
import { isFuture, isReached } from '../lib/dates'
import {
  applyCitationEdit,
  chargeFromOffense,
  deleteCitationRecord,
  listCitationRecords,
  newCitationId,
  saveCitationRecord,
  totalsForCharges,
  type CitationFields,
  type CitationRecord,
} from '../lib/citations'
import { enrichChargesText, enrichCitationRecordCharges } from '../lib/citation-statutes'
import { CitationsPanel, CitationStorageSettings } from './citation-ui'
import { DepartmentProfileSettings } from './department-settings'
import { FineSchedulePanel } from './fine-schedule'
import { LegalDatabaseSettings } from './legal-database'
import { defaultLegalPreferences, filterSearchResultsByScope, legalPrefsSummary, loadLegalPreferences, prefsForPreset, saveLegalPreferences, type EnforcementPresetId, type LegalPreferences } from '../lib/legal-database'
import { FullKsaOfflineSettings, FullKsaResults } from './full-ksa'
import { FullKarOfflineSettings, FullKarResults } from './full-kar'
import { applyActiveFine, importedOffensesFromFines, importedSpeedBands, loadActiveFines, moneyValue, parseFineTiers, searchImportedOffenses, surchargeValue, type ActiveFine } from '../lib/fine-schedule'
import { WelcomeDialog } from './welcome'
import tenCodes from '../data/tencodes.json'
import phonetic from '../data/phonetic.json'
import searchMeta from '../data/search-meta.json'
import karFullCoverage from '../data/kar-full/coverage.json'

const FAV_KEY = 'kslaw.favorites'
const TYPE_LABEL: Record<string, { text: string; cls: string }> = {
  I: { text: 'Infraction', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  M: { text: 'Misdemeanor', cls: 'border-red-500/40 bg-red-500/10 text-red-300' },
  'M/F': { text: 'Misdemeanor / Felony', cls: 'border-red-500/50 bg-red-500/15 text-red-200' },
  F: { text: 'Felony', cls: 'border-red-500/60 bg-red-500/20 text-red-200' },
  '?': { text: 'New law', cls: 'border-blue-500/50 bg-blue-500/15 text-blue-200' },
}

export default function Page() {
  const [tab, setTab] = useState<Tab>('lookup')
  const [settings, setSettings] = useState({ theme: 'dark', size: 'normal', aliases: true, compact: false })
  const [department, setDepartment] = useState<DepartmentProfile | null>(null)
  const [activeFines, setActiveFines] = useState<ActiveFine[]>([])
  const [welcomeOpen, setWelcomeOpen] = useState(false)
  const [screen, setScreen] = useState<'main' | 'settings' | 'database'>('main')
  const [legalPrefs, setLegalPrefs] = useState<LegalPreferences>(() => defaultLegalPreferences())
  const [searchAllOverride, setSearchAllOverride] = useState(false)
  const [citations, setCitations] = useState<Offense[][]>([[]])
  const [savedCitations, setSavedCitations] = useState<CitationRecord[]>([])
  const [citationsLoaded, setCitationsLoaded] = useState(false)
  const [citationsStorageError, setCitationsStorageError] = useState(false)
  const [selectedCitationId, setSelectedCitationId] = useState<string | null>(null)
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
  const [newsFilter, setNewsFilter] = useState<NewsCategory>('all')
  const [lastSyncAt, setLastSyncAt] = useState('')
  const [unread, setUnread] = useState(0)
  const [swiped, setSwiped] = useState<{ id: string; dx: number } | null>(null)
  const drag = useRef<{ id: string; x: number; dx: number } | null>(null)
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const [favs, setFavs] = useState<string[]>([])
  const openFullKsa = useCallback(() => setFilter('Full KSA'), [])
  const inputRef = useRef<HTMLInputElement>(null)

  // Smart Lookup: the conventional search above renders instantly; a local
  // Web Worker loads the versioned statute index and replaces the list when
  // its deterministic ranking (keywords, citations, fuzzy matching, synonyms
  // and concepts) is ready. Any failure simply keeps the conventional results;
  // no AI model or external service is involved.
  const [smartReady, setSmartReady] = useState(false)
  const [smartContext, setSmartContext] = useState<{
    key: string
    results: Offense[]
    natural: boolean
    noRelevant: boolean
    unknownCitation: boolean
    exactCitation: boolean
    negated: boolean
  } | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const reqIdRef = useRef(0)
  const reqContextRef = useRef<{ id: number; key: string } | null>(null)
  const legalScopeSignature = searchAllOverride ? 'all' : `${legalPrefs.chapters.join(',')}|${legalPrefs.agencies.join(',')}`
  const smartContextKey = `${q}\u0000${filter}\u0000${favs.join('\u0001')}\u0000${legalScopeSignature}`
  const legalSummary = legalPrefsSummary(legalPrefs)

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
        setSmartReady(true)
        return
      }
      if (msg.type === 'unavailable') {
        setSmartReady(false)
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
        setSmartContext({
          key: pending.key,
          results: mapped,
          natural: !!msg.natural,
          noRelevant: !!msg.noRelevant,
          unknownCitation: !!msg.unknownCitation,
          exactCitation: !!msg.exactCitation,
          negated: !!msg.negated,
        })
      }
    }
    worker.onerror = () => {
      if (dead) return
      setSmartReady(false)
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
    if (!w || !smartReady || !term || filter === 'Speeding' || filter === 'Full KSA' || filter === 'K.A.R.') {
      reqIdRef.current++
      if (smartContext !== null) setSmartContext(null)
      return
    }
    const id = ++reqIdRef.current
    reqContextRef.current = { id, key: smartContextKey }
    // Small debounce keeps typing smooth; conventional results are already on
    // screen in the meantime.
    const timer = window.setTimeout(() => {
      if (reqIdRef.current !== id || workerRef.current !== w) return
      w.postMessage({ type: 'search', id, q: term, filter, favorites: favs, scope: searchAllOverride ? { searchAll: true } : { chapters: legalPrefs.chapters, agencies: legalPrefs.agencies } })
    }, 70)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartContextKey, smartReady])

  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})
  }, [])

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

  useEffect(() => {
    setDepartment(loadDepartmentProfile())
    setActiveFines(loadActiveFines())
    setLegalPrefs(loadLegalPreferences())
  }, [])

  const updateLegalPrefs = useCallback((next: LegalPreferences) => {
    setLegalPrefs(saveLegalPreferences(next))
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
    const pull = async () => {
      const fetched = await loadNews()
      const merged = Array.from(new Map([...fetched, ...legislativeItems, ...referenceNews].map((i) => [i.id, i])).values())
      const items = merged.filter((i) => !hiddenIds().includes(i.id))
      setNews(items)
      const seen = new Set(seenIds())
      setUnread(items.filter((i) => !seen.has(i.id)).length)
      try {
        const r = await fetch(`./last-sync.json?t=${Date.now()}`, { cache: 'no-store' })
        if (r.ok) {
          const doc = await r.json()
          if (doc?.lastSuccessfulSyncAt) setLastSyncAt(doc.lastSuccessfulSyncAt)
        }
      } catch {
        /* offline: keep bundled value */
      }
    }
    void pull()
    const t = window.setInterval(pull, 5 * 60 * 1000)
    const onLine = () => void pull()
    window.addEventListener('online', onLine)
    return () => {
      window.clearInterval(t)
      window.removeEventListener('online', onLine)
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
    if (tab === 'news' && news.length) {
      markSeen(news.map((i) => i.id))
      setUnread(0)
    }
  }, [tab, news])

  useEffect(() => {
    const root = document.documentElement
    const dark =
      settings.theme === 'dark' ||
      (settings.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    root.dataset.theme = dark ? 'dark' : 'light'
    root.dataset.size = settings.size
    localStorage.setItem('ksa.settings', JSON.stringify(settings))
  }, [settings])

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

  const visibleNews = useMemo(() => news.filter((n) => newsFilter === 'all' || newsCategory(n) === newsFilter), [news, newsFilter])

  const results = useMemo(
    () => (filter === 'Speeding' || filter === 'Full KSA' || filter === 'K.A.R.' ? [] : search(q, filter, favs)),
    [q, filter, favs],
  )

  const charged = citations.some((c) => c.length)
  const inBasketEverywhere = (o: Offense) => citations.some((g) => g.some((b) => keyOf(b) === keyOf(o)))
  const importedOffenseCards = useMemo(() => importedOffensesFromFines(activeFines), [activeFines])
  const favoriteOffenses = useMemo(() => [...offenses.filter((o) => favs.includes(keyOf(o))), ...importedOffenseCards.filter((o) => favs.includes(keyOf(o)))], [favs, importedOffenseCards])
  const activeTemplateGroup =
    saveGroup !== null && (citations[saveGroup]?.length ?? 0) > 0
      ? saveGroup
      : citations.findIndex((g) => g.length > 0)
  const templateCharges =
    activeTemplateGroup >= 0 ? citations[activeTemplateGroup].map((o) => chargeFromOffense(o)) : []

  /** Add to the current citation, opening a new one when it holds four. */
  function addCharge(o: Offense, fine?: string, tier?: FineTier) {
    if (o.state_law) return
    setCitations((groups) => {
      const next = groups.map((g) => [...g])
      const tierPatch = (base: Offense): Offense => tier ? {
        ...base,
        fine: fine ?? tier.fine,
        surcharge: tier.surcharge,
        must_appear: !!tier.mustAppear,
        no_court_cost: !!tier.noCourtCost,
        court_cost_override: tier.noCourtCost ? undefined : tier.courtCost,
      } : { ...base, ...(fine ? { fine } : {}) }
      const existing = next.findIndex((g) => g.some((b) => keyOf(b) === keyOf(o)))
      if (existing >= 0) {
        const at = next[existing].findIndex((b) => keyOf(b) === keyOf(o))
        next[existing][at] = tierPatch({ ...next[existing][at], ...o })
        return next
      }
      let target = next.length - 1
      while (next[target].length >= 4) {
        if (target === next.length - 1) next.push([])
        target = next.length - 1
      }
      next[target].push(tierPatch(o))
      return next
    })
  }

  function removeCharge(o: Offense) {
    setCitations((groups) => groups.map((g) => g.filter((b) => keyOf(b) !== keyOf(o))))
  }

  function setFine(o: Offense, fine: string, tier?: FineTier) {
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

  async function saveTemplateCitation(fields: CitationFields) {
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
    await saveCitationRecord(record)
    setSavedCitations((list) => [record, ...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    if (groupIndex >= 0) setCitations((groups) => groups.map((g, i) => (i === groupIndex ? [] : g)))
    setSaveGroup(null)
  }

  async function updateSavedCitation(id: string, fields: CitationFields) {
    const existing = savedCitations.find((r) => r.id === id)
    if (!existing) throw new Error('Citation not found')
    const nextFields: CitationFields = { ...fields, infractions: enrichChargesText(fields.infractions) }
    const updated = applyCitationEdit(existing, nextFields)
    if (updated === existing) return
    await saveCitationRecord(updated)
    setSavedCitations((list) => list.map((r) => (r.id === id ? updated : r)))
  }

  async function removeSavedCitation(id: string) {
    await deleteCitationRecord(id)
    setSavedCitations((list) => list.filter((r) => r.id !== id))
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
    if (openSettings) setScreen('settings')
  }

  function handleImported(rows: CitationRecord[]) {
    const next = rows.map((r) => enrichCitationRecordCharges(r))
    for (let i = 0; i < next.length; i++) {
      if (next[i] !== rows[i]) void saveCitationRecord(next[i]).catch(() => {})
    }
    setSavedCitations(next)
    setCitationsLoaded(true)
    setCitationsStorageError(false)
    setSelectedCitationId(null)
  }

  const activeSmart = smartContext && smartContext.key === smartContextKey ? smartContext : null
  const shown = activeSmart ? activeSmart.results : results
  const exactCitationQuery = /^(?:k\.?\s*s\.?\s*a\.?\s*)?\d{1,3}[a-z]?\s*[-\u2010-\u2015]\s*\d[\d,]*(?:[a-z]?)(?:\s*\([a-z0-9]+\))*\s*\.?$/i.test(q.trim()) || /^(?:k\.?\s*a\.?\s*r\.?\s*)?\d+-\d+[a-z]?-\d+[a-z]?\s*\.?$/i.test(q.trim())
  const scopedShown = useMemo(() => filterSearchResultsByScope(shown, legalPrefs, searchAllOverride || exactCitationQuery), [shown, legalPrefs, searchAllOverride, exactCitationQuery])
  const displayShown = useMemo(() => {
    const enriched = scopedShown.map((o) => (o.reference_type ? o : applyActiveFine(o, activeFines)))
    const extra = searchImportedOffenses(importedOffenseCards, q, filter)
    const seen = new Set(enriched.map((o) => keyOf(o)))
    return [...enriched, ...extra.filter((o) => !seen.has(keyOf(o)))]
  }, [scopedShown, activeFines, importedOffenseCards, q, filter])
  const looksLikeCitation = /^\s*(?:k\.?s\.?a\.?\s*)?\d+\s*[-–—]\s*\d[\d,]*(?:\s*\([a-z0-9]+\))*\s*$/i.test(q)
  const showRelevanceLabel = !!q.trim() && displayShown.length > 0 && (activeSmart ? activeSmart.natural : !looksLikeCitation)
  const nearest = useMemo(() => (displayShown.length ? [] : suggestions(q)), [q, displayShown.length])

  if (screen === 'database') {
    return <LegalDatabaseSettings prefs={legalPrefs} onChange={updateLegalPrefs} onBack={() => setScreen('settings')} />
  }

  if (screen === 'settings') {
    return (
      <div className="mx-auto min-h-dvh max-w-2xl px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+20px)]">
        <header className="mb-4 flex items-center gap-3">
          <button onClick={() => setScreen('main')} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-2">
              <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <h1 className="text-lg font-bold">Settings</h1>
        </header>
        <button
          type="button"
          aria-label="Legal Database"
          onClick={() => setScreen('database')}
          className="mb-4 flex w-full items-center gap-3 rounded-2xl border border-slate-700 bg-slate-900/70 px-4 py-3 text-left"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 shrink-0 fill-none stroke-slate-200 stroke-[1.7]"><ellipse cx="12" cy="5.5" rx="7.5" ry="3" /><path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /><path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /></svg>
          <span className="min-w-0 grow">
            <span className="block text-[15px] font-semibold text-slate-100">Legal Database</span>
            <span className="block text-[12px] text-slate-400">{legalSummary.chapters} of {legalSummary.totalChapters} K.S.A. chapters · {legalSummary.agencies} of {legalSummary.totalAgencies} K.A.R. agencies enabled</span>
          </span>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Theme</p>
            <div className="mb-4 flex gap-2">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setSettings((v) => ({ ...v, theme: t }))}
                  className={`flex-1 rounded-xl border py-2 text-sm font-semibold ${settings.theme === t ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-800 text-slate-300'}`}
                >
                  {t === 'system' ? 'Auto' : t === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>

            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Text size</p>
            <div className="mb-4 flex gap-2">
              {(['normal', 'large'] as const).map((sz) => (
                <button
                  key={sz}
                  onClick={() => setSettings((v) => ({ ...v, size: sz }))}
                  className={`flex-1 rounded-xl border py-2 text-sm font-semibold ${settings.size === sz ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-800 text-slate-300'}`}
                >
                  {sz === 'normal' ? 'Normal' : 'Large'}
                </button>
              ))}
            </div>

            {([
              ['aliases', 'Show street aliases on cards'],
              ['compact', 'Compact cards, no element list'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setSettings((v) => ({ ...v, [key]: !v[key] }))}
                className="mb-2 flex w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-800 px-3 py-3 text-sm"
              >
                <span>{label}</span>
                <span className={`h-6 w-10 rounded-full p-0.5 ${settings[key] ? 'bg-blue-600' : 'bg-slate-600'}`}>
                  <span className={`block h-5 w-5 rounded-full bg-white transition ${settings[key] ? 'translate-x-4' : ''}`} />
                </span>
              </button>
            ))}

            <button
              onClick={async () => {
                const url = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '')
                const data = { title: 'KSA Lookup', text: `Kansas law and ${department?.shortName ?? 'local'} sheet, offline`, url }
                if (navigator.share) {
                  try {
                    await navigator.share(data)
                  } catch {
                    /* swipe away: nothing at all */
                  }
                  return
                }
                try {
                  await navigator.clipboard.writeText(url)
                } catch {
                  /* silent fallback */
                }
              }}
              className="mt-3 w-full rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white"
            >
              Share this app
            </button>

            <div className="mt-2 flex gap-2">
              <button
                onClick={() => {
                  const next = favs.length ? [] : Array.from(new Set(offenses.slice(0, 8).map(keyOf)))
                  setFavs(next)
                  localStorage.setItem(FAV_KEY, JSON.stringify(next))
                }}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm text-slate-100"
              >
                {favs.length ? 'Clear favorites' : 'Star 8 common offenses'}
              </button>
              <button
                onClick={() => setSettings({ theme: 'dark', size: 'normal', aliases: true, compact: false })}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm text-slate-100"
              >
                Reset settings
              </button>
            </div>

            <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Install</p>
            <p className="mt-1 text-[12px] text-slate-400">
              {standalone
                ? 'Installed — opens full screen and works without signal.'
                : 'In Safari: tap Share, then Add to Home Screen. Full screen, offline search.'}
            </p>

            <p className="mt-3 text-[11px] text-slate-500">
              {offenseCards.length} offenses · {legalReferences.length} legal references · works offline · favorites: {favs.length}
            </p>

            <p className="mt-4 mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Welcome</p>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
              <p className="text-[12px] text-slate-400">Review the quick welcome guide and legal-reference reminder.</p>
              <button
                type="button"
                onClick={() => setWelcomeOpen(true)}
                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100"
              >
                Show Welcome
              </button>
            </div>

            <DepartmentProfileSettings department={department} onChange={setDepartment} legalPrefs={legalPrefs} onLegalPrefsChange={updateLegalPrefs} />

            <FullKsaOfflineSettings />

            <FullKarOfflineSettings />

            <CitationStorageSettings
              recordCount={savedCitations.length}
              loaded={citationsLoaded}
              storageError={citationsStorageError}
              lastExportAt={lastExportAt}
              persistState={persistState}
              onRecordsImported={handleImported}
              onExported={handleExported}
            />

            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Legislative sync</p>
            <p className="mt-1 text-[12px] text-slate-400">
              {sync.tracked} K.S.A. sections tracked · last synced {lastSyncAt ? lastSyncAt.slice(0, 16).replace('T', ' ') : lastSyncedLabel()}
              {sync.errors.length ? ` · ${sync.errors.length} fetch error(s)` : ''}
            </p>
        {welcomeOpen && <WelcomeDialog onDismiss={() => dismissWelcome(false)} onOpenSettings={() => dismissWelcome(true)} legalPrefs={legalPrefs} onSelectProfile={(id: EnforcementPresetId) => updateLegalPrefs(prefsForPreset(id, legalPrefs))} />}
      </div>
    )
  }

  return (
    <div className={`mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+14px)] ${charged ? "pb-[calc(env(safe-area-inset-bottom)+330px)]" : "pb-[calc(env(safe-area-inset-bottom)+16px)]"}`}>
      <header className="mb-3 flex items-center justify-between gap-2 pr-1">
        <p className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          KSA Lookup
        </p>
        <div className="flex items-center gap-2">
          <button onClick={() => setScreen('settings')} aria-label="Settings" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70">
            <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-[1.7]">
              <circle cx="12" cy="12" r="3.1" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </header>

      <div className="mb-3 flex rounded-xl bg-slate-800/60 p-1">
        {(['lookup', 'sheet', 'citation', 'fines', 'news'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 whitespace-nowrap rounded-lg px-1 py-2 text-[11px] font-semibold sm:text-sm ${tab === t ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
          >
            {t === 'lookup' ? 'Lookup' : t === 'sheet' ? 'Cheat sheet' : t === 'citation' ? 'Citations' : t === 'fines' ? 'Fines' : (
              <span className="inline-flex items-center gap-1">
                News
                {unread > 0 && <span className="grid h-4 min-w-4 place-items-center rounded-full bg-blue-600 px-1 text-[10px] text-white">{unread}</span>}
              </span>
            )}
          </button>
        ))}
      </div>

      <div hidden={tab !== 'lookup'}>
        <>
          <div className="mb-3 flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900/80 px-3">
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-none stroke-slate-400 stroke-2">
              <circle cx="10.5" cy="10.5" r="7" />
              <path d="M16 16l5 5" strokeLinecap="round" />
            </svg>
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search statutes, keywords or describe a situation."
              className="h-12 grow bg-transparent text-[16px] outline-none placeholder:text-slate-500"
              enterKeyHint="search"
              onFocus={() => {
                // iOS zooms a field under 16px and can leave the page scrolled
                // sideways; put it back once the keyboard settles.
                window.setTimeout(() => window.scrollTo(0, window.scrollY), 250)
                window.setTimeout(() => window.scrollTo(0, window.scrollY), 500)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Go') e.currentTarget.blur()
              }}
            />
            {q && (
              <button
                onClick={() => inputRef.current?.blur()}
                aria-label="Hide keyboard"
                className="grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-white"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2">
                  <path d="M5 12h13M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear" className="text-slate-400">
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9 9l6 6M15 9l-6 6" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>

          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  filter === f
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {(legalSummary.restricted || searchAllOverride) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-500/40 bg-blue-600/10 p-2.5 text-[12px] text-blue-100" data-search-scope-banner>
              <span>
                {searchAllOverride
                  ? 'Search All Kansas Laws is ON — ignoring Legal Database preferences for this search.'
                  : `Search restricted by Legal Database preferences: ${legalSummary.chapters} of ${legalSummary.totalChapters} K.S.A. chapters and ${legalSummary.agencies} of ${legalSummary.totalAgencies} K.A.R. agencies enabled.`}
              </span>
              <button
                type="button"
                aria-pressed={searchAllOverride}
                onClick={() => setSearchAllOverride((v) => !v)}
                className={`min-h-9 rounded-full border px-3 py-1.5 text-[12px] font-semibold ${searchAllOverride ? 'border-amber-400/60 bg-amber-500/20 text-amber-100' : 'border-blue-400/60 bg-blue-600 text-white'}`}
              >
                {searchAllOverride ? 'Use Enabled Laws Only' : 'Search All Kansas Laws'}
              </button>
            </div>
          )}

          {filter === 'Speeding' ? (
            <Speeding department={department} activeFines={activeFines} />
          ) : filter === 'Full KSA' ? (
            <FullKsaResults query={q} only enabledChapters={legalPrefs.chapters} searchAllOverride={searchAllOverride} onSearchAll={() => setSearchAllOverride(true)} />
          ) : filter === 'K.A.R.' ? (
            <FullKarResults query={q} only enabledAgencies={legalPrefs.agencies} searchAllOverride={searchAllOverride} onSearchAll={() => setSearchAllOverride(true)} />
          ) : (
            <>
            {q.trim() && (
              <div className="mb-2">
                {showRelevanceLabel && (
                  <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    {displayShown.some((o) => isLegalReference(o)) && !displayShown.some((o) => !isLegalReference(o)) ? 'Potentially relevant legal references.' : 'Potentially relevant statutes.'}
                  </p>
                )}
                <p className="text-[11px] leading-snug text-slate-500">
                  Search results are provided for reference and do not establish grounds for enforcement.
                </p>
              </div>
            )}
            <ul className="space-y-3">
              {displayShown.map((o) =>
                isLegalReference(o) ? (
                  <ReferenceCard
                    key={keyOf(o)}
                    o={o}
                    fav={favs.includes(keyOf(o))}
                    onFav={() => toggleFav(keyOf(o))}
                    showAliases={settings.aliases}
                    compact={settings.compact}
                  />
                ) : (
                  <Card
                    key={keyOf(o)}
                    o={o}
                    fav={favs.includes(keyOf(o))}
                    onFav={() => toggleFav(keyOf(o))}
                    showAliases={settings.aliases}
                    compact={settings.compact}
                    inBasket={inBasketEverywhere(o)}
                    onTier={(fine, tier) => setFine(o, fine, tier)}
                    atLimit={false}
                    onAdd={(fine, tier) => addCharge(o, fine, tier)}
                    courtCost={department?.courtCost ?? 0}
                    departmentName={department ? department.shortName || department.name : ''}
                  />
                ),
              )}
              {!displayShown.length && (
                <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
                  {activeSmart ? (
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
              )}
            </ul>
            {q.trim().length >= 2 && (
              <div className="mt-4 border-t border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={openFullKsa}
                  className="w-full rounded-xl border border-blue-500/40 bg-blue-600/10 px-3 py-2.5 text-left text-[12px] font-semibold text-blue-200"
                >
                  Search all 30,981 official Kansas Statutes for “{q.trim().slice(0, 80)}” →
                </button>
              </div>
            )}
            </>
          )}
        </>
      </div>



      <div hidden={tab !== 'sheet'}>
        <CheatSheet department={department} activeFines={activeFines} />
      </div>

      <div hidden={tab !== 'citation'}>
        <CitationsPanel
          records={savedCitations}
          loaded={citationsLoaded}
          storageError={citationsStorageError}
          selectedId={selectedCitationId}
          charges={templateCharges}
          onSave={saveTemplateCitation}
          onBasket={() => setTab('lookup')}
          onSelect={setSelectedCitationId}
          onBack={() => setSelectedCitationId(null)}
          onUpdate={updateSavedCitation}
          onDelete={removeSavedCitation}
          courtCost={department?.courtCost ?? 0}
          newCitationRequest={newCitationRequest}
        />
      </div>


      {welcomeOpen && <WelcomeDialog onDismiss={() => dismissWelcome(false)} onOpenSettings={() => dismissWelcome(true)} legalPrefs={legalPrefs} onSelectProfile={(id: EnforcementPresetId) => updateLegalPrefs(prefsForPreset(id, legalPrefs))} />}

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

      {!standalone && !installDismissed && (
        <div
          className="install-banner"
          role="status"
          style={{ bottom: charged ? 'calc(env(safe-area-inset-bottom) + 300px)' : undefined }}
        >
          <div className="grow">
            <p className="text-[13.5px] font-bold tracking-[-0.01em]">Add KSA Lookup to your Home Screen</p>
            <p className="mt-0.5 text-[12.5px] leading-snug text-slate-400">
              Tap Share, then <b>Add to Home Screen</b> — it opens full screen and searches offline.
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

      <div hidden={tab !== 'fines'}>
        <FineSchedulePanel onActiveChange={setActiveFines} />
      </div>

      <div hidden={tab !== 'news'}>
        {!!news.length && (
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="News categories">
            {NEWS_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setNewsFilter(f.id)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${newsFilter === f.id ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-900 text-slate-300'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        {!visibleNews.length ? (
          <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
            {news.length ? 'No updates in this category.' : 'No law updates cached yet. They arrive when the phone has signal.'}
          </p>
        ) : (
          <ul className="space-y-3">
            {visibleNews.map((n) => (
              <li key={n.id} className={`swipe-row${swiped?.id === n.id ? ' open' : ''}`}>
                <button
                  className="swipe-del"
                  onClick={() => {
                    hide(n.id)
                    setNews((list) => list.filter((x) => x.id !== n.id))
                    setSwiped(null)
                  }}
                  aria-label="Delete update"
                >
                  ✕
                </button>
                <article
                  className="swipe-face rounded-2xl border border-slate-800 bg-slate-900/70 p-3"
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
                    setSwiped((swiped?.id === n.id ? swiped.dx : 0) < -48 ? { id: n.id, dx: -96 } : null)
                  }}
                >
                <p className="text-[11px] text-slate-500">
                  {ago(n.date)} · {n.date}
                </p>
                <h2 className="text-[15px] font-bold leading-snug">{n.title}</h2>
                <p className="mt-1 text-sm text-slate-300">{n.summary}</p>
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
                {n.sourceUrl && (
                  <a
                    href={n.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-block text-[11px] font-semibold text-blue-200 underline"
                  >
                    Official source ↗
                  </a>
                )}
                </article>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-[11px] text-slate-500">
          Checked against the sheet, not the statute book. Confirm before charging.
          <br />
          Statute text synced from ksrevisor.gov · last {lastSyncAt ? lastSyncAt.slice(0, 16).replace('T', ' ') : lastSyncedLabel()}.
        </p>
      </div>

      {charged &&
        (() => {
          const totals = citations.map((g) => totalsForCharges(g, department?.courtCost ?? 0))
          const grand = totals.reduce((n, t) => n + t.total, 0)
          const hardCount = totals.filter((t) => t.hard).length
          return (
            <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl px-3 pb-[calc(env(safe-area-inset-bottom)+10px)]">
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
                            onClick={() => {
                              setSaveGroup(gi)
                              setSelectedCitationId(null)
                              setNewCitationRequest((n) => n + 1)
                              setTab('citation')
                            }}
                            aria-label={`Use citation ${gi + 1} in Citation template`}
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
      </details>
      {showAliases && !!o.aliases.length && (
        <p className="mt-2 text-[11px] text-slate-500">Also: {o.aliases.join(' · ')}</p>
      )}
    </li>
  )
})

const Card = memo(function Card({ o, fav, onFav, showAliases, compact, inBasket, onAdd, onTier, atLimit, courtCost, departmentName }: { o: Offense; fav: boolean; onFav: () => void; showAliases: boolean; compact: boolean; inBasket: boolean; onAdd: (fine?: string, tier?: FineTier) => void; onTier: (fine: string, tier?: FineTier) => void; atLimit: boolean; courtCost: number; departmentName: string }) {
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
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3" data-offense-card={keyOf(o)}>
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
            Effective {st.effectiveDate}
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
        <div className="mt-2 flex flex-wrap gap-2">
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

      {!compact && (
        <>
          <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Required elements</p>
          <ul className="mt-1 list-disc pl-4 text-sm text-slate-300">
            {o.elements.map((el) => (
              <li key={el}>{el}</li>
            ))}
          </ul>
        </>
      )}

      {o.quick_notes && (
        <div className="mt-2 rounded-xl bg-slate-800/70 p-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Quick notes</p>
          <p className="text-sm text-slate-300">{o.quick_notes}</p>
        </div>
      )}

      {st && (
        <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2">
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
          Search them under the K.A.R., KDWP, Case Law and Federal filters. They are legal references, not offenses; verify the official text before enforcement.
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
                <span>{s.warningUntil ? `watch until ${s.warningUntil}` : `effective ${s.effectiveDate}`} — {s.title}</span>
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
