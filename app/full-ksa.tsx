'use client'

import { useEffect, useRef, useState } from 'react'
import { APP_ENV } from '../lib/app-env'
import { LookupAccuracyNotice } from './feature-notice'

const CACHE_NAME = `ksa-full-${APP_ENV}-v1`

type FullResult = {
  code: string
  title: string
  chapter: string
  status: string
  sourceUrl: string
  history?: string
  text?: string
  snippet?: string
  score?: number
}

type FullCounts = { records?: number; active?: number; repealed?: number; metadataRecords?: number }

function FullCard({ r }: { r: FullResult }) {
  const repealed = r.status !== 'active'
  return (
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3" data-full-ksa={r.code}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 text-[11px] text-blue-200">
          <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">K.S.A.</span>
          <span className="font-mono font-semibold">{r.code}</span>
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">Official text</span>
        {repealed && <span className="rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 text-[10px] font-semibold text-red-300">Repealed / inactive</span>}
      </div>
      <h3 className="text-[16px] font-bold leading-snug">{r.title}</h3>
      {!repealed && r.snippet && <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{r.snippet}</p>}
      <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2">
        <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-slate-500">Official statute text · history · source</summary>
        <p className="mt-1.5 max-h-80 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-400">{r.text || r.snippet}</p>
        {r.history && <p className="mt-1.5 text-[11px] text-slate-500"><span className="font-semibold uppercase tracking-wide">History:</span> {r.history}</p>}
        {r.sourceUrl && (
          <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200">
            {r.code} on ksrevisor.gov ↗
          </a>
        )}
      </details>
    </li>
  )
}

export function FullKsaResults({ query, only = false, exactOnly = false, onSearchAll, enabledChapters, searchAllOverride = false, hideSearchAll = false }: { query: string; only?: boolean; exactOnly?: boolean; onSearchAll?: () => void; enabledChapters?: string[]; searchAllOverride?: boolean; hideSearchAll?: boolean }) {
  const [results, setResults] = useState<FullResult[]>([])
  const [counts, setCounts] = useState<FullCounts | null>(null)
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle')
  const [message, setMessage] = useState('')
  const [restriction, setRestriction] = useState<{ restricted?: boolean; searchedChapters?: number; totalChapters?: number } | null>(null)
  const [showAll, setShowAll] = useState(false)
  const workerRef = useRef<Worker | null>(null)
  const reqRef = useRef(0)
  const readyRef = useRef(false)
  const pendingRef = useRef<{ id: number; q: string; exactOnly: boolean; enabledChapters: string[] | null } | null>(null)
  const enabledKey = searchAllOverride ? null : (enabledChapters ?? null)
  const enabledSignature = enabledKey ? enabledKey.join(',') : 'all'

  useEffect(() => {
    if (typeof Worker === 'undefined') { setStatus('unavailable'); setMessage('Web Workers are unavailable in this browser.'); return }
    let worker: Worker
    try {
      const base = new URL('./ksa-full/', document.baseURI).href
      worker = new Worker(`${base}worker.mjs`, { type: 'module' })
    } catch {
      setStatus('unavailable'); setMessage('Full KSA search worker could not start.')
      return
    }
    workerRef.current = worker
    worker.onmessage = (event) => {
      const msg = event.data
      if (!msg || typeof msg !== 'object') return
      if (msg.type === 'ready') {
        readyRef.current = true
        setCounts(msg.counts ?? null)
        setStatus('ready')
        const pending = pendingRef.current
        if (pending) worker.postMessage({ type: 'search', id: pending.id, q: pending.q, limit: 30, exactOnly: pending.exactOnly, enabledChapters: pending.enabledChapters })
        return
      }
      if (msg.type === 'unavailable') { setStatus('unavailable'); setMessage(String(msg.reason ?? 'Full KSA dataset unavailable.')); return }
      if (msg.type === 'progress') { setProgress({ loaded: msg.loaded, total: msg.total }); return }
      if (msg.type === 'search-error') { setStatus('ready'); setMessage(String(msg.reason ?? 'Search failed.')); return }
      if (msg.type === 'result') {
        if (msg.id !== reqRef.current) return
        setResults(msg.results ?? [])
        setCounts(msg.counts ?? null)
        setRestriction({ restricted: !!msg.restricted, searchedChapters: msg.searchedChapters ?? msg.totalChapters, totalChapters: msg.totalChapters })
        setProgress(null)
        setStatus('ready')
        setMessage('')
      }
    }
    worker.onerror = () => { setStatus('unavailable'); setMessage('Full KSA search worker failed.') }
    worker.postMessage({ type: 'init', baseUrl: new URL('./ksa-full/', document.baseURI).href, cacheName: CACHE_NAME })
    return () => { workerRef.current = null; worker.terminate() }
  }, [])

  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) { reqRef.current++; setResults([]); setMessage(''); setProgress(null); setRestriction(null); return }
    const id = ++reqRef.current
    const timer = window.setTimeout(() => {
      const w = workerRef.current
      if (!w) return
      if (readyRef.current) w.postMessage({ type: 'search', id, q: term, limit: 30, exactOnly, enabledChapters: enabledKey })
      else pendingRef.current = { id, q: term, exactOnly, enabledChapters: enabledKey }
    }, 220)
    return () => window.clearTimeout(timer)
    // enabledSignature captures enabledChapters contents without relying on array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, exactOnly, enabledSignature])

  const term = query.trim()
  const restrictedNotice = !searchAllOverride && restriction?.restricted
  if (term.length < 2) {
    return (
      <section className={only ? '' : 'mt-4 border-t border-slate-800 pt-3'} aria-label="Full Kansas Statutes">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">
          <p className="font-semibold text-slate-200">Official Kansas Statutes — complete verified corpus</p>
          <p className="mt-1 text-[12px] leading-snug">
            {counts ? `${counts.active ?? 0} active and ${counts.repealed ?? 0} repealed/inactive sections across 89 chapters.` : 'Loading the official K.S.A. index…'}
          </p>
          <p className="mt-1 text-[12px] leading-snug">
            {searchAllOverride ? 'All Laws mode is ON: all 89 chapters are searched.' : enabledKey ? `Searching your enabled Legal Database chapters (${enabledKey.length} of 89). Exact citations always resolve from the global citation index.` : 'All 89 chapters are enabled.'}
          </p>
          <p className="mt-1 text-[12px] leading-snug">Search by exact citation (for example <span className="font-mono text-blue-200">K.S.A. 21-5801</span>), title/caption, keywords, or full statute text. Repealed sections resolve by exact citation and are clearly labeled inactive.</p>
          <LookupAccuracyNotice compact />
        </div>
      </section>
    )
  }
  const visible = showAll ? results : results.slice(0, 8)

  return (
    <section className={only ? '' : 'mt-4 border-t border-slate-800 pt-3'} aria-label="Full Kansas Statutes">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-slate-400">Full Kansas Statutes</h2>
        <span className="text-[11px] text-slate-500">
          {counts ? `${counts.active ?? 0} active · ${counts.repealed ?? 0} repealed` : 'Official corpus'}
        </span>
      </div>
      <LookupAccuracyNotice compact />
      {!only && !searchAllOverride && enabledKey && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-500/30 bg-blue-600/10 p-2 text-[11px] text-blue-200" role="status">
          <span>Search restricted to your enabled K.S.A. chapters. Exact citations still resolve globally.</span>
          {onSearchAll && !hideSearchAll && <button type="button" onClick={onSearchAll} className="rounded-full border border-blue-400/60 bg-blue-600/30 px-2.5 py-1 text-[11px] font-semibold text-white">Search All Kansas Laws</button>}
        </div>
      )}
      {!only && searchAllOverride && (
        <div className="mb-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-200" role="status">All Laws mode is ON — searching all 89 chapters and ignoring your Legal Database preferences for this search.</div>
      )}
      {restrictedNotice && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-[11px] text-amber-200" role="status">
          <span>Results restricted to {restriction?.searchedChapters ?? 0} of {restriction?.totalChapters ?? 89} enabled K.S.A. chapters.</span>
          {onSearchAll && !hideSearchAll && <button type="button" onClick={onSearchAll} className="rounded-full border border-amber-400/60 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-white">Search All Kansas Laws</button>}
        </div>
      )}
      {status === 'loading' && <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">Loading full KSA search…</p>}
      {status === 'unavailable' && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">Full KSA text search unavailable: {message}</p>}
      {progress && <p className="mb-2 text-[11px] text-slate-500">Loading enabled compressed chapter data {progress.loaded}/{progress.total}…</p>}
      {status === 'ready' && !results.length && !message && (exactOnly ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">
          <p>No exact K.S.A. citation match. To search all 30,981 official active statutes by title, keyword, or full text, use the Search all official Kansas Statutes action below a Lookup query.</p>
          {onSearchAll && !hideSearchAll && <button type="button" onClick={onSearchAll} className="mt-2 rounded-xl border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-200">Search all Kansas Statutes for “{term}”</button>}
        </div>
      ) : restriction?.restricted ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">
          <p>No matches in your enabled K.S.A. chapters. Disabled chapters were not loaded or scanned.</p>
          {onSearchAll && !hideSearchAll && <button type="button" onClick={onSearchAll} className="mt-2 rounded-xl border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-200">Search All Kansas Laws</button>}
        </div>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">No full-text matches in the official KSA corpus.</p>
      ))}
      {message && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{message}</p>}
      {!!visible.length && (
        <ul className="ksa-full-list space-y-2.5">
          {visible.map((r) => <FullCard key={r.code} r={r} />)}
        </ul>
      )}
      {results.length > visible.length && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-200">
          Show more full KSA matches ({results.length})
        </button>
      )}
    </section>
  )
}

export function FullKsaOfflineSettings() {
  const [manifest, setManifest] = useState<{ counts?: { active?: number; repealed?: number; records?: number }; chapters?: Array<{ file: string; bytes: number }>; metaFile?: string; metaBytes?: number; bytes?: number; version?: string } | null>(null)
  const [cached, setCached] = useState<{ chapters: number; bytes: number }>({ chapters: 0, bytes: 0 })
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [estimate, setEstimate] = useState('')

  async function refreshCache() {
    try {
      if (typeof caches === 'undefined') return
      const cache = await caches.open(CACHE_NAME)
      const keys = await cache.keys()
      let bytes = 0
      let chapters = 0
      for (const req of keys) {
        const res = await cache.match(req)
        const len = Number(res?.headers.get('X-Dataset-Bytes') ?? 0)
        bytes += len
        if (req.url.includes('/ksa-full/ch')) chapters++
      }
      setCached({ chapters, bytes })
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate()
        setEstimate(est.usage ? `${(est.usage / 1048576).toFixed(1)} MB used` : '')
      }
    } catch {}
  }

  useEffect(() => {
    let alive = true
    fetch(new URL('./ksa-full/manifest.json', document.baseURI).href, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => { if (alive) setManifest(m) })
      .catch(() => {})
    void refreshCache()
    return () => { alive = false }
  }, [])

  async function downloadAll() {
    if (!manifest?.chapters?.length || progress) return
    setError(''); setStatus('')
    const stagingName = `${CACHE_NAME}-staging`
    try {
      if (typeof caches === 'undefined') throw new Error('This browser does not support offline dataset storage.')
      const required = manifest.bytes ?? 0
      if (navigator.storage?.estimate && required) {
        const est = await navigator.storage.estimate()
        if (est.quota && est.usage !== undefined && est.usage + required * 1.15 > est.quota) {
          throw new Error(`Not enough device storage: this offline dataset needs about ${(required / 1048576).toFixed(1)} MB plus headroom. Free space or remove another offline dataset first.`)
        }
      }
      const base = new URL('./ksa-full/', document.baseURI).href
      const files = ['manifest.json', manifest.metaFile || 'meta.json.gz', ...manifest.chapters.map((item) => item.file)]
      let done = 0
      let cursor = 0
      setProgress({ done: 0, total: files.length })
      // Download to a staging cache first. If the connection drops or the app
      // is interrupted, the last complete offline dataset remains untouched.
      await caches.delete(stagingName)
      const staging = await caches.open(stagingName)
      try {
        await Promise.all(Array.from({ length: 5 }, async () => {
          while (true) {
            const i = cursor++
            if (i >= files.length) break
            const res = await fetch(base + files[i], { cache: 'no-cache' })
            if (!res.ok) throw new Error(`HTTP ${res.status} for ${files[i]}`)
            const buf = await res.arrayBuffer()
            const headers: Record<string, string> = { 'Content-Type': files[i].endsWith('.gz') ? 'application/gzip' : 'application/json', 'X-Dataset-Bytes': String(buf.byteLength) }
            await staging.put(base + files[i], new Response(buf, { headers }))
            done++
            setProgress({ done, total: files.length })
          }
        }))
      } catch (err) {
        await caches.delete(stagingName).catch(() => undefined)
        throw new Error(`Download interrupted: ${(err as Error)?.message || 'network error'}. Existing offline dataset was preserved; retry when online.`)
      }
      // Swap only after every file is staged. Recreate the active cache to
      // avoid the WebKit overwrite issue for entries a worker preloaded.
      await caches.delete(CACHE_NAME)
      const cache = await caches.open(CACHE_NAME)
      const keys = await staging.keys()
      await Promise.all(keys.map(async (req) => {
        const res = await staging.match(req)
        if (res) await cache.put(req, res)
      }))
      await caches.delete(stagingName)
      await refreshCache()
      setStatus(`Downloaded full KSA offline dataset (${files.length} files).`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not download full KSA offline dataset.')
    } finally { setProgress(null) }
  }

  async function removeAll() {
    setError(''); setStatus('')
    try { await caches.delete(CACHE_NAME) } catch {}
    await refreshCache()
    setStatus('Removed offline full KSA dataset from this device.')
  }

  return (
    <div className="mt-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Full KSA offline dataset</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Official active statutes</span><span className="font-mono text-slate-100">{manifest?.counts?.active ?? '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Repealed/inactive index records</span><span className="font-mono text-slate-100">{manifest?.counts?.repealed ?? '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Compressed dataset size</span><span className="font-mono text-slate-100">{manifest?.bytes ? `${(manifest.bytes / 1048576).toFixed(2)} MB` : '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Downloaded chapters</span><span className="font-mono text-slate-100">{cached.chapters} / {manifest?.chapters?.length ?? '…'}</span></div>
          {estimate && <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Device storage usage</span><span className="text-slate-300">{estimate}</span></div>}
        </div>
        {progress && <p className="mt-2 text-[12px] text-slate-400">Downloading {progress.done}/{progress.total} files…</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={!!progress || !manifest} onClick={() => void downloadAll()} className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {progress ? 'Downloading…' : 'Download Full KSA Offline'}
          </button>
          <button type="button" disabled={!!progress} onClick={() => void removeAll()} className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-sm font-semibold text-slate-100 disabled:opacity-50">
            Remove Offline Dataset
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-slate-500">
          Compressed official chapter files power full-text search across the complete active KSA corpus. Exact citations and titles resolve from compact metadata, and a chapter is fetched on demand. Download while online for complete offline full-text search.
        </p>
        {error && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-2 rounded-xl border border-blue-500/40 bg-blue-600/10 p-2 text-sm text-blue-200">{status}</p>}
      </div>
    </div>
  )
}
