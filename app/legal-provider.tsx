'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CLOUD_CONFIG, fetchMyLegalAcceptances, getValidSession, isCloudConfigured, loadStoredSession, recordLegalAcceptances, type CloudSession } from '../lib/cloud'
import {
  acceptanceMatches, clearPendingAcceptances, entriesForAcceptance, fetchBundledPublishedDocuments, fetchPublishedLegalDocuments,
  LEGAL_BETA_CONTEXT, LEGAL_CHANGED_EVENT, LEGAL_CORE_CONTEXT, LEGAL_INTERFACE_VERSION, legalEnvironment, loadCachedPublished,
  loadLocalLegalState, loadServerAcceptanceCache, missingRequiredDocuments, normalizeAcceptance, notifyLegalChanged, pendingAcceptancesForMissing,
  queuePendingAcceptances, recordAnonymousAcceptances, removePendingAcceptances, saveCachedPublished, saveServerAcceptanceCache,
  type LegalAcceptance, type LegalDocument, type PendingAcceptance,
} from '../lib/legal'

type AcceptResult = { ok: boolean; pending?: boolean; error?: string }

type LegalContextValue = {
  ready: boolean
  docs: LegalDocument[]
  docsSource: 'supabase' | 'cache' | 'bundled' | 'none'
  docsUpdatedAt: string | null
  docsError: string
  refreshingDocs: boolean
  refreshDocs: () => Promise<void>
  session: CloudSession | null
  isAuthenticated: boolean
  acceptances: LegalAcceptance[]
  anonymousLocalAcceptances: LegalAcceptance[]
  pending: PendingAcceptance[]
  loadingAcceptances: boolean
  syncingPending: boolean
  syncError: string
  missingCore: LegalDocument[]
  missingCoreIncludingPending: LegalDocument[]
  missingBeta: LegalDocument[]
  pendingCore: PendingAcceptance[]
  readyForGate: boolean
  acceptDocuments: (docs: LegalDocument[]) => Promise<AcceptResult>
  syncPending: () => Promise<AcceptResult>
  refreshAcceptances: () => Promise<void>
  hasAccepted: (doc: LegalDocument) => LegalAcceptance | null
  hasPendingFor: (doc: LegalDocument) => PendingAcceptance | null
}

const LegalContext = createContext<LegalContextValue | null>(null)

function isLikelyNetworkError(err: unknown): boolean {
  const msg = String((err as Error)?.message || err || '')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return /failed to fetch|networkerror|network error|fetch failed|load failed|timed out|temporarily unavailable|http 5\d\d|bad gateway|service unavailable/i.test(msg)
}

export function LegalProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [docs, setDocs] = useState<LegalDocument[]>([])
  const [docsSource, setDocsSource] = useState<LegalContextValue['docsSource']>('none')
  const [docsUpdatedAt, setDocsUpdatedAt] = useState<string | null>(null)
  const [docsError, setDocsError] = useState('')
  const [refreshingDocs, setRefreshingDocs] = useState(false)
  const [session, setSession] = useState<CloudSession | null>(() => {
    try { return loadStoredSession() } catch { return null }
  })
  const [serverAcceptances, setServerAcceptances] = useState<LegalAcceptance[]>([])
  const [anonymousLocalAcceptances, setAnonymousLocalAcceptances] = useState<LegalAcceptance[]>([])
  const [pending, setPending] = useState<PendingAcceptance[]>([])
  const [loadingAcceptances, setLoadingAcceptances] = useState(false)
  const [syncingPending, setSyncingPending] = useState(false)
  const [syncError, setSyncError] = useState('')
  const docsRef = useRef<LegalDocument[]>([])
  const sessionRef = useRef<CloudSession | null>(session)
  const pendingRef = useRef<PendingAcceptance[]>([])
  const serverRef = useRef<LegalAcceptance[]>([])
  const syncingRef = useRef(false)
  docsRef.current = docs
  sessionRef.current = session
  pendingRef.current = pending
  serverRef.current = serverAcceptances

  const reloadLocal = useCallback(() => {
    const local = loadLocalLegalState()
    setAnonymousLocalAcceptances(local.anonymous)
    setPending(local.pending)
  }, [])

  const refreshDocs = useCallback(async () => {
    if (refreshingDocs) return
    setRefreshingDocs(true)
    setDocsError('')
    try {
      let next: LegalDocument[] = []
      let source: LegalContextValue['docsSource'] = 'none'
      if (isCloudConfigured()) {
        try {
          next = await fetchPublishedLegalDocuments(CLOUD_CONFIG.supabaseUrl, CLOUD_CONFIG.supabaseAnonKey)
          source = 'supabase'
          const now = new Date().toISOString()
          saveCachedPublished(next, now)
          setDocsUpdatedAt(now)
        } catch (err) {
          const cached = loadCachedPublished()
          if (cached.fetchedAt) {
            next = cached.documents
            source = 'cache'
            setDocsUpdatedAt(cached.fetchedAt)
            setDocsError(`Online legal document service unavailable (${(err as Error)?.message || 'network error'}); showing last verified published documents.`)
          } else {
            next = await fetchBundledPublishedDocuments()
            source = next.length ? 'bundled' : 'none'
            setDocsUpdatedAt(null)
            setDocsError(`Online legal document service unavailable (${(err as Error)?.message || 'network error'}) and no cached published documents are available.`)
          }
        }
      } else {
        next = await fetchBundledPublishedDocuments()
        source = next.length ? 'bundled' : 'none'
        setDocsUpdatedAt(null)
      }
      setDocs(next)
      setDocsSource(source)
    } finally {
      setRefreshingDocs(false)
    }
  }, [refreshingDocs])

  const applyServerRows = useCallback((rows: Awaited<ReturnType<typeof fetchMyLegalAcceptances>>, userId: string) => {
    const mapped = rows.map((r) => normalizeAcceptance({ ...r, document_hash: r.content_hash }, 'authenticated-server')).filter((a): a is LegalAcceptance => !!a)
    serverRef.current = mapped
    setServerAcceptances(mapped)
    saveServerAcceptanceCache(userId, mapped)
    return mapped
  }, [])

  const refreshAcceptances = useCallback(async () => {
    const active = sessionRef.current
    if (!active) { setServerAcceptances([]); return }
    setLoadingAcceptances(true)
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const cached = loadServerAcceptanceCache(active.user.id)
        const mapped = cached.acceptances.map((a) => ({ ...a, origin: 'authenticated-cached' as const }))
        setServerAcceptances(mapped)
        return
      }
      const rows = await fetchMyLegalAcceptances(active)
      applyServerRows(rows, active.user.id)
    } catch {
      const cached = loadServerAcceptanceCache(active.user.id)
      const mapped = cached.acceptances.map((a) => ({ ...a, origin: 'authenticated-cached' as const }))
      setServerAcceptances(mapped)
    } finally {
      setLoadingAcceptances(false)
    }
  }, [applyServerRows])

  const syncPending = useCallback(async (): Promise<AcceptResult> => {
    const active = sessionRef.current
    const queue = pendingRef.current
    if (!active) {
      return queue.length ? { ok: false, error: 'Sign in again to sync pending legal acceptances.' } : { ok: true }
    }
    if (!queue.length) return { ok: true }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: true, pending: true }
    if (syncingRef.current) return { ok: true, pending: true }
    syncingRef.current = true
    setSyncingPending(true)
    setSyncError('')
    let hadPending = false
    let lastError = ''
    try {
      for (const item of queue) {
        try {
          const rows = await recordLegalAcceptances([{ document_key: item.document_key, document_version: item.document_version, content_hash: item.content_hash }], LEGAL_INTERFACE_VERSION, active)
          const mappedRows = rows.map((r) => normalizeAcceptance({ ...r, document_hash: r.content_hash }, 'authenticated-server')).filter((a): a is LegalAcceptance => !!a)
          if (mappedRows.length) {
            const nextServer = [...serverRef.current.filter((a) => !mappedRows.some((m) => acceptanceMatches(m, { document_key: a.document_key, version: a.document_version, content_hash: a.content_hash }))), ...mappedRows]
            serverRef.current = nextServer
            setServerAcceptances(nextServer)
            saveServerAcceptanceCache(active.user.id, nextServer)
          }
          removePendingAcceptances([{ document_key: item.document_key, document_version: item.document_version, content_hash: item.content_hash }])
          pendingRef.current = pendingRef.current.filter((p) => !(p.document_key === item.document_key && p.document_version === item.document_version && p.content_hash === item.content_hash))
          setPending(pendingRef.current)
        } catch (err) {
          const msg = (err as Error)?.message || 'Could not sync pending legal acceptance.'
          if (isLikelyNetworkError(err)) { hadPending = true; lastError = msg; break }
          // Server rejected this specific record (e.g., version superseded): discard stale queue item and surface error.
          removePendingAcceptances([{ document_key: item.document_key, document_version: item.document_version, content_hash: item.content_hash }])
          pendingRef.current = pendingRef.current.filter((p) => !(p.document_key === item.document_key && p.document_version === item.document_version && p.content_hash === item.content_hash))
          setPending(pendingRef.current)
          lastError = msg
        }
      }
      if (lastError) setSyncError(lastError)
      if (lastError) {
        // Refresh published documents and server records so the gate can request updated consent.
        await refreshDocs().catch(() => {})
        const rows = await fetchMyLegalAcceptances(active).catch(() => null)
        if (rows) applyServerRows(rows, active.user.id)
      }
      return hadPending ? { ok: true, pending: true, error: lastError } : lastError ? { ok: false, error: lastError } : { ok: true }
    } finally {
      syncingRef.current = false
      setSyncingPending(false)
    }
  }, [applyServerRows, refreshDocs])

  const acceptDocuments = useCallback(async (targets: LegalDocument[]): Promise<AcceptResult> => {
    if (!targets.length) return { ok: true }
    const active = sessionRef.current
    if (!active) {
      const next = recordAnonymousAcceptances(targets)
      setAnonymousLocalAcceptances(next)
      notifyLegalChanged()
      return { ok: true }
    }
    try {
      const rows = await recordLegalAcceptances(entriesForAcceptance(targets), LEGAL_INTERFACE_VERSION, active)
      const mapped = rows.map((r) => normalizeAcceptance({ ...r, document_hash: r.content_hash }, 'authenticated-server')).filter((a): a is LegalAcceptance => !!a)
      const merged = [...serverRef.current.filter((a) => !mapped.some((m) => m.document_key === a.document_key && m.document_version === a.document_version)), ...mapped]
      serverRef.current = merged
      setServerAcceptances(merged)
      saveServerAcceptanceCache(active.user.id, merged)
      const keys = entriesForAcceptance(targets)
      removePendingAcceptances(keys)
      const nextPending = pendingRef.current.filter((p) => !keys.some((k) => k.document_key === p.document_key && k.document_version === p.document_version && k.content_hash === p.content_hash))
      pendingRef.current = nextPending
      setPending(nextPending)
      setSyncError('')
      notifyLegalChanged()
      return { ok: true }
    } catch (err) {
      const msg = (err as Error)?.message || 'Could not record legal acceptance.'
      if (isLikelyNetworkError(err)) {
        const next = queuePendingAcceptances(targets)
        pendingRef.current = next
        setPending(next)
        setSyncError('Offline acceptance saved on this device and pending server verification. It will sync when you reconnect.')
        notifyLegalChanged()
        return { ok: true, pending: true }
      }
      await refreshDocs().catch(() => {})
      return { ok: false, error: msg }
    }
  }, [refreshDocs])

  // Initial load: local state + cached documents, then server refresh.
  useEffect(() => {
    reloadLocal()
    const cached = loadCachedPublished()
    if (cached.fetchedAt) {
      setDocs(cached.documents)
      setDocsSource('cache')
      setDocsUpdatedAt(cached.fetchedAt)
    }
    const active = sessionRef.current
    if (active) {
      const cachedAcc = loadServerAcceptanceCache(active.user.id)
      if (cachedAcc.acceptances.length) setServerAcceptances(cachedAcc.acceptances.map((a) => ({ ...a, origin: 'authenticated-cached' as const })))
    }
    void refreshDocs().finally(() => setReady(true))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // React to auth changes (sign-in/out), reconnect, visibility.
  useEffect(() => {
    let alive = true
    const syncSession = async (force = false) => {
      if (!isCloudConfigured()) {
        if (alive) { setSession(null); setServerAcceptances([]) }
        return
      }
      const next = await getValidSession().catch(() => null)
      if (!alive) return
      sessionRef.current = next
      setSession(next)
      if (next) {
        const cached = loadServerAcceptanceCache(next.user.id)
        if (cached.acceptances.length) setServerAcceptances(cached.acceptances.map((a) => ({ ...a, origin: 'authenticated-cached' as const })))
        if (force || (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          await refreshAcceptances()
          await syncPending()
        }
      } else {
        serverRef.current = []
        setServerAcceptances([])
        setSyncError('')
      }
    }
    const onAuth = () => { void syncSession(true) }
    const onOnline = () => { void syncSession(true); void refreshDocs() }
    const onVisible = () => { if (!document.hidden) void syncSession(false) }
    const onLegalChanged = () => reloadLocal()
    window.addEventListener('ksa-auth-changed', onAuth)
    window.addEventListener('online', onOnline)
    window.addEventListener(LEGAL_CHANGED_EVENT, onLegalChanged)
    document.addEventListener('visibilitychange', onVisible)
    void syncSession(true)
    return () => {
      alive = false
      window.removeEventListener('ksa-auth-changed', onAuth)
      window.removeEventListener('online', onOnline)
      window.removeEventListener(LEGAL_CHANGED_EVENT, onLegalChanged)
      document.removeEventListener('visibilitychange', onVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const acceptances = session ? serverAcceptances : anonymousLocalAcceptances
  const missingCore = useMemo(() => missingRequiredDocuments(docs, LEGAL_CORE_CONTEXT, acceptances, pending, false), [docs, acceptances, pending])
  const missingCoreIncludingPending = useMemo(() => missingRequiredDocuments(docs, LEGAL_CORE_CONTEXT, acceptances, session ? pending : [], true), [docs, acceptances, pending, session])
  const missingBeta = useMemo(() => missingRequiredDocuments(docs, LEGAL_BETA_CONTEXT, acceptances, pending, false), [docs, acceptances, pending])
  const pendingCore = useMemo(() => pendingAcceptancesForMissing(docs, LEGAL_CORE_CONTEXT, acceptances, pending), [docs, acceptances, pending])
  const hasAccepted = useCallback((doc: LegalDocument) => acceptances.find((a) => acceptanceMatches(a, doc)) ?? null, [acceptances])
  const hasPendingFor = useCallback((doc: LegalDocument) => pending.find((p) => p.document_key === doc.document_key && p.document_version === doc.version && p.content_hash === doc.content_hash) ?? null, [pending])

  const value: LegalContextValue = {
    ready, docs, docsSource, docsUpdatedAt, docsError, refreshingDocs, refreshDocs,
    session, isAuthenticated: !!session, acceptances, anonymousLocalAcceptances, pending, loadingAcceptances,
    syncingPending, syncError, missingCore, missingCoreIncludingPending, missingBeta, pendingCore,
    readyForGate: ready && !loadingAcceptances,
    acceptDocuments, syncPending, refreshAcceptances, hasAccepted, hasPendingFor,
  }
  return <LegalContext.Provider value={value}>{children}</LegalContext.Provider>
}

export function useLegal(): LegalContextValue {
  const ctx = useContext(LegalContext)
  if (!ctx) throw new Error('useLegal must be used inside LegalProvider')
  return ctx
}

export function isLegalAcceptancePending(origin?: string): boolean {
  return origin === 'pending-sync'
}

export function legalEnvForRequest(): 'beta' | 'production' {
  return legalEnvironment()
}
