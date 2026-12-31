'use client'

import { useEffect, useRef, useState } from 'react'
import { APP_ENV } from '../lib/app-env'

const CACHE_NAME = `kar-full-${APP_ENV}-v1`

type KarResult = {
  id: string
  citation: string
  title: string
  agency: string
  agencyName: string
  articleId?: string
  articleName?: string
  effectiveStatus: string
  effectiveStart?: string
  effectiveEnd?: string
  sourceUrl: string
  contentUrl?: string
  text?: string
  snippet?: string
  score?: number
}

type KarCounts = { agencies?: number; policies?: number; effective?: number; inactive?: number; metadataRecords?: number }

function KarCard({ r }: { r: KarResult }) {
  const effective = r.effectiveStatus === 'EFFECTIVE'
  return (
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3" data-full-kar={r.citation}>
      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 text-[11px] text-blue-200">
          <span className="text-[9px] font-semibold uppercase tracking-wide opacity-70">K.A.R.</span>
          <span className="font-mono font-semibold">{r.citation}</span>
        </span>
        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${effective ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-amber-500/40 bg-amber-500/10 text-amber-300'}`}>
          {effective ? 'Effective' : r.effectiveStatus ? 'Ineffective' : 'Status unknown'}
        </span>
        <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">Agency {r.agency}{r.agencyName ? ` · ${r.agencyName}` : ''}{r.articleName ? ` · ${r.articleName}` : ''}</span>
      </div>
      <h3 className="text-[16px] font-bold leading-snug">{r.title}</h3>
      {r.snippet && <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{r.snippet}</p>}
      <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2">
        <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-slate-500">Official regulation text · source</summary>
        <p className="mt-1.5 max-h-80 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-slate-400">{r.text || r.snippet}</p>
        <p className="mt-1.5 text-[10px] text-slate-500">Administrative regulation reference only — not an offense. Verify current effective status and official text before enforcement.</p>
        {r.sourceUrl && (
          <a href={r.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200">
            K.A.R. {r.citation} on rules.ks.gov ↗
          </a>
        )}
      </details>
    </li>
  )
}

export function FullKarResults({ query, only = false }: { query: string; only?: boolean }) {
  const [results, setResults] = useState<KarResult[]>([])
  const [counts, setCounts] = useState<KarCounts | null>(null)
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle')
  const [message, setMessage] = useState('')
  const [showAll, setShowAll] = useState(false)
  const workerRef = useRef<Worker | null>(null)
  const reqRef = useRef(0)
  const readyRef = useRef(false)
  const pendingRef = useRef<{ id: number; q: string } | null>(null)

  useEffect(() => {
    if (typeof Worker === 'undefined') { setStatus('unavailable'); setMessage('Web Workers are unavailable in this browser.'); return }
    let worker: Worker
    try {
      const base = new URL('./kar-full/', document.baseURI).href
      worker = new Worker(`${base}worker.mjs`, { type: 'module' })
    } catch {
      setStatus('unavailable'); setMessage('Full K.A.R. search worker could not start.')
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
        if (pending) worker.postMessage({ type: 'search', id: pending.id, q: pending.q, limit: 30 })
        return
      }
      if (msg.type === 'unavailable') { setStatus('unavailable'); setMessage(String(msg.reason ?? 'Full K.A.R. dataset unavailable.')); return }
      if (msg.type === 'progress') { setProgress({ loaded: msg.loaded, total: msg.total }); return }
      if (msg.type === 'search-error') { setStatus('ready'); setMessage(String(msg.reason ?? 'Search failed.')); return }
      if (msg.type === 'result') {
        if (msg.id !== reqRef.current) return
        setResults(msg.results ?? [])
        setCounts(msg.counts ?? null)
        setProgress(null)
        setStatus('ready')
        setMessage('')
      }
    }
    worker.onerror = () => { setStatus('unavailable'); setMessage('Full K.A.R. search worker failed.') }
    worker.postMessage({ type: 'init', baseUrl: new URL('./kar-full/', document.baseURI).href, cacheName: CACHE_NAME })
    return () => { workerRef.current = null; worker.terminate() }
  }, [])

  useEffect(() => {
    setShowAll(false)
    const term = query.trim()
    if (term.length < 2) { reqRef.current++; setResults([]); setMessage(''); setProgress(null); return }
    const id = ++reqRef.current
    const timer = window.setTimeout(() => {
      const w = workerRef.current
      if (!w) return
      if (readyRef.current) w.postMessage({ type: 'search', id, q: term, limit: 30 })
      else pendingRef.current = { id, q: term }
    }, 220)
    return () => window.clearTimeout(timer)
  }, [query])

  const term = query.trim()
  if (term.length < 2) {
    return (
      <section className={only ? '' : 'mt-4 border-t border-slate-800 pt-3'} aria-label="Full Kansas Administrative Regulations">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">
          <p className="font-semibold text-slate-200">Kansas Administrative Regulations — all published agencies</p>
          <p className="mt-1 text-[12px] leading-snug">
            {counts ? `${counts.policies ?? 0} official policies across ${counts.agencies ?? 0} agencies (${counts.effective ?? 0} effective, ${counts.inactive ?? 0} inactive).` : 'Loading the official K.A.R. index…'}
          </p>
          <p className="mt-1 text-[12px] leading-snug">Search by citation (for example <span className="font-mono text-blue-200">K.A.R. 115-25-9</span>), policy title, agency, or full text. Regulations are legal references, not offenses.</p>
        </div>
      </section>
    )
  }
  const visible = showAll ? results : results.slice(0, 8)

  return (
    <section className={only ? '' : 'mt-4 border-t border-slate-800 pt-3'} aria-label="Full Kansas Administrative Regulations">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-bold uppercase tracking-wide text-slate-400">Full Kansas Administrative Regulations</h2>
        <span className="text-[11px] text-slate-500">
          {counts ? `${counts.effective ?? 0} effective · ${counts.inactive ?? 0} inactive · ${counts.agencies ?? 0} agencies` : 'Official K.A.R. corpus'}
        </span>
      </div>
      {status === 'loading' && <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">Loading all-agency K.A.R. search…</p>}
      {status === 'unavailable' && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">Full K.A.R. text search unavailable: {message}</p>}
      {progress && <p className="mb-2 text-[11px] text-slate-500">Loading compressed agency data {progress.loaded}/{progress.total}…</p>}
      {status === 'ready' && !results.length && !message && <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-sm text-slate-400">No matching official K.A.R. policy found.</p>}
      {message && <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{message}</p>}
      {!!visible.length && (
        <ul className="kar-full-list space-y-2.5">
          {visible.map((r) => <KarCard key={r.id} r={r} />)}
        </ul>
      )}
      {results.length > visible.length && (
        <button type="button" onClick={() => setShowAll(true)} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-200">
          Show more K.A.R. matches ({results.length})
        </button>
      )}
    </section>
  )
}

type KarManifest = {
  counts?: KarCounts & { bytes?: number }
  agencies?: Array<{ id: string; name: string; file: string; records: number; bytes: number }>
  metaFile?: string
  bytes?: number
  version?: string
}

export function FullKarOfflineSettings() {
  const [manifest, setManifest] = useState<KarManifest | null>(null)
  const [cached, setCached] = useState<{ agencies: number; bytes: number }>({ agencies: 0, bytes: 0 })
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
      let agencies = 0
      for (const req of keys) {
        const res = await cache.match(req)
        const len = Number(res?.headers.get('X-Dataset-Bytes') ?? 0)
        bytes += len
        if (req.url.includes('/kar-full/agency-') && len > 0) agencies++
      }
      setCached({ agencies, bytes })
      if (navigator.storage?.estimate) {
        const est = await navigator.storage.estimate()
        setEstimate(est.usage ? `${(est.usage / 1048576).toFixed(1)} MB used` : '')
      }
    } catch {}
  }

  useEffect(() => {
    let alive = true
    fetch(new URL('./kar-full/manifest.json', document.baseURI).href, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => { if (alive) setManifest(m) })
      .catch(() => {})
    void refreshCache()
    return () => { alive = false }
  }, [])

  async function downloadAll() {
    if (!manifest?.agencies?.length || progress) return
    setError(''); setStatus('')
    try {
      if (typeof caches === 'undefined') throw new Error('This browser does not support offline dataset storage.')
      const base = new URL('./kar-full/', document.baseURI).href
      // Start from a clean dataset cache: replacing entries that a worker
      // preloaded can drop them on some WebKit versions.
      await caches.delete(CACHE_NAME)
      const cache = await caches.open(CACHE_NAME)
      const files = ['manifest.json', manifest.metaFile || 'meta.json.gz', ...manifest.agencies.map((a) => a.file)]
      let done = 0
      let cursor = 0
      setProgress({ done: 0, total: files.length })
      await Promise.all(Array.from({ length: 5 }, async () => {
        while (true) {
          const i = cursor++
          if (i >= files.length) break
          const res = await fetch(base + files[i], { cache: 'no-cache' })
          if (!res.ok) throw new Error(`HTTP ${res.status} for ${files[i]}`)
          const buf = await res.arrayBuffer()
          const headers: Record<string, string> = { 'Content-Type': files[i].endsWith('.gz') ? 'application/gzip' : 'application/json', 'X-Dataset-Bytes': String(buf.byteLength) }
          await cache.put(base + files[i], new Response(buf, { headers }))
          done++
          setProgress({ done, total: files.length })
        }
      }))
      await refreshCache()
      setStatus(`Downloaded full K.A.R. offline dataset (${files.length} files).`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not download full K.A.R. offline dataset.')
    } finally { setProgress(null) }
  }

  async function removeAll() {
    setError(''); setStatus('')
    try { await caches.delete(CACHE_NAME) } catch {}
    await refreshCache()
    setStatus('Removed offline all-agency K.A.R. dataset from this device.')
  }

  return (
    <div className="mt-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Full K.A.R. offline dataset</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Published K.A.R. agencies</span><span className="font-mono text-slate-100">{manifest?.counts?.agencies ?? '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Official policies</span><span className="font-mono text-slate-100">{manifest?.counts?.policies ?? '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Effective / inactive</span><span className="font-mono text-slate-100">{manifest ? `${manifest.counts?.effective ?? 0} / ${manifest.counts?.inactive ?? 0}` : '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Compressed dataset size</span><span className="font-mono text-slate-100">{manifest?.bytes ? `${(manifest.bytes / 1048576).toFixed(2)} MB` : '…'}</span></div>
          <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Downloaded agency files</span><span className="font-mono text-slate-100">{cached.agencies} / {manifest?.agencies?.length ?? '…'}</span></div>
          {estimate && <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Device storage usage</span><span className="text-slate-300">{estimate}</span></div>}
        </div>
        {progress && <p className="mt-2 text-[12px] text-slate-400">Downloading {progress.done}/{progress.total} files…</p>}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={!!progress || !manifest} onClick={() => void downloadAll()} className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            {progress ? 'Downloading…' : 'Download Full K.A.R. Offline'}
          </button>
          <button type="button" disabled={!!progress} onClick={() => void removeAll()} className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-sm font-semibold text-slate-100 disabled:opacity-50">
            Remove Offline K.A.R.
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-slate-500">
          Citation matches resolve from compact metadata and load that agency on demand. Download while online for complete offline all-agency K.A.R. full-text search. Regulations are legal references, not offenses.
        </p>
        {error && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-2 rounded-xl border border-blue-500/40 bg-blue-600/10 p-2 text-sm text-blue-200">{status}</p>}
      </div>
    </div>
  )
}
