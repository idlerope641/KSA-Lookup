'use client'

import { ToggleSwitch } from './toggle-switch'
import { useEffect, useMemo, useState } from 'react'
import {
  ALL_AGENCY_IDS,
  ALL_CHAPTER_IDS,
  ENFORCEMENT_PRESETS,
  LEGAL_AGENCIES,
  LEGAL_CHAPTERS,
  defaultLegalPreferences,
  prefsForPreset,
  prefsWithAgencies,
  prefsWithChapters,
  type EnforcementPresetId,
  type LegalPreferences,
} from '../lib/legal-database'
import {
  datasetStorageEstimate,
  downloadKsaSelection,
  downloadKarSelection,
  getCachedKarAgencies,
  getCachedKsaChapters,
  loadKarManifest,
  loadKsaManifest,
  removeKarOffline,
  removeKsaOffline,
  type DatasetProgress,
} from '../lib/offline-datasets'

type Tab = 'chapters' | 'agencies'

function DatabaseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 fill-none stroke-slate-100 stroke-[1.7]">
      <ellipse cx="12" cy="5.5" rx="7.5" ry="3" />
      <path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
      <path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" />
    </svg>
  )
}

export function LegalDatabaseSettings({ prefs, onChange, onBack }: { prefs: LegalPreferences; onChange: (prefs: LegalPreferences) => void; onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('chapters')
  const [pendingPreset, setPendingPreset] = useState<EnforcementPresetId | null>(null)
  const [query, setQuery] = useState('')
  const [offlineKsa, setOfflineKsa] = useState<Set<string>>(new Set())
  const [offlineKar, setOfflineKar] = useState<Set<string>>(new Set())
  const [fullBytes, setFullBytes] = useState(0)
  const [storage, setStorage] = useState<{ usageMB: number; quotaMB: number; requiredMB: number; fits: boolean; persistent: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const enabledChapters = useMemo(() => new Set(prefs.chapters), [prefs.chapters])
  const enabledAgencies = useMemo(() => new Set(prefs.agencies), [prefs.agencies])

  async function refreshOffline() {
    const [kc, ka] = await Promise.all([getCachedKsaChapters(), getCachedKarAgencies()])
    setOfflineKsa(kc)
    setOfflineKar(ka)
  }

  useEffect(() => {
    let alive = true
    void refreshOffline()
    ;(async () => {
      try {
        const [ksa, kar] = await Promise.all([loadKsaManifest(), loadKarManifest()])
        const bytes = (ksa.bytes ?? 0) + (kar.bytes ?? 0)
        if (!alive) return
        setFullBytes(bytes)
        const est = await datasetStorageEstimate(bytes)
        if (alive) setStorage(est)
      } catch {}
    })()
    const onStorage = () => { if (alive) void refreshOffline() }
    window.addEventListener('storage', onStorage)
    return () => { alive = false; window.removeEventListener('storage', onStorage) }
  }, [])

  const enabledOnTab = tab === 'chapters' ? prefs.chapters.length : prefs.agencies.length
  const totalOnTab = tab === 'chapters' ? ALL_CHAPTER_IDS.length : ALL_AGENCY_IDS.length
  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return LEGAL_CHAPTERS
    return LEGAL_CHAPTERS.filter((c) => `ksa chapter ${c.id} ${c.id} ${c.title} ${c.officialTitle}`.toLowerCase().includes(q))
  }, [query])
  const filteredAgencies = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return LEGAL_AGENCIES
    return LEGAL_AGENCIES.filter((a) => `kar agency ${a.id} ${a.id} ${a.name}`.toLowerCase().includes(q))
  }, [query])

  // Natural numerical order handles alphanumeric ids such as 22a and 26a
  // correctly (22 < 22a < 23).
  const naturalId = useMemo(() => new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }), [])
  const groupedChapters = useMemo(() => {
    const enabled = filteredChapters.filter((c) => enabledChapters.has(c.id)).sort((a, b) => naturalId.compare(a.id, b.id))
    const disabled = filteredChapters.filter((c) => !enabledChapters.has(c.id)).sort((a, b) => naturalId.compare(a.id, b.id))
    return { enabled, disabled }
  }, [filteredChapters, enabledChapters, naturalId])
  const groupedAgencies = useMemo(() => {
    const enabled = filteredAgencies.filter((a) => enabledAgencies.has(a.id)).sort((a, b) => naturalId.compare(a.id, b.id))
    const disabled = filteredAgencies.filter((a) => !enabledAgencies.has(a.id)).sort((a, b) => naturalId.compare(a.id, b.id))
    return { enabled, disabled }
  }, [filteredAgencies, enabledAgencies, naturalId])

  // Preserve the viewport position when a toggle or preset moves rows between
  // the Enabled and Disabled groups, avoiding disruptive screen jumping.
  function applyPrefs(next: LegalPreferences) {
    const y = typeof window !== 'undefined' ? window.scrollY : 0
    onChange(next)
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.scrollTo(0, y)))
    }
  }

  function requestPreset(id: EnforcementPresetId) {
    // Switching from a customized profile overwrites its selections, so require confirmation.
    if (prefs.preset === 'custom' && id !== 'custom') { setPendingPreset(id); return }
    setPendingPreset(null)
    applyPrefs(prefsForPreset(id, prefs))
  }

  function resetToPreset() {
    const target = prefs.preset === 'custom' ? prefs.basePreset : prefs.preset
    if (target) applyPrefs(prefsForPreset(target, prefs))
  }

  function selectAll() {
    if (tab === 'chapters') applyPrefs(prefsWithChapters(prefs, ALL_CHAPTER_IDS))
    else applyPrefs(prefsWithAgencies(prefs, ALL_AGENCY_IDS))
  }
  function clearAll() {
    if (tab === 'chapters') applyPrefs(prefsWithChapters(prefs, []))
    else applyPrefs(prefsWithAgencies(prefs, []))
  }
  function toggleChapter(id: string) {
    const next = new Set(enabledChapters)
    if (next.has(id)) next.delete(id); else next.add(id)
    applyPrefs(prefsWithChapters(prefs, [...next]))
  }
  function toggleAgency(id: string) {
    const next = new Set(enabledAgencies)
    if (next.has(id)) next.delete(id); else next.add(id)
    applyPrefs(prefsWithAgencies(prefs, [...next]))
  }

  async function runDownload(selection: 'enabled' | 'all') {
    if (busy) return
    setError(''); setStatus(''); setBusy(true)
    const handleProgress = (p: DatasetProgress) => setProgress(`${p.kind === 'ksa' ? 'K.S.A.' : 'K.A.R.'} — ${p.label} (${p.done}/${p.total})`)
    try {
      let files = 0
      if (selection === 'all' || prefs.chapters.length) {
        const r = await downloadKsaSelection(selection === 'all' ? 'all' : prefs.chapters, handleProgress)
        files += r.files
      }
      if (selection === 'all' || prefs.agencies.length) {
        const r = await downloadKarSelection(selection === 'all' ? 'all' : prefs.agencies, handleProgress)
        files += r.files
      }
      if (!files) throw new Error('No chapters or agencies are enabled. Select at least one item first.')
      await refreshOffline()
      const est = await datasetStorageEstimate(fullBytes)
      setStorage(est)
      setStatus(selection === 'all' ? `Complete legal database downloaded for offline use (${files} files).` : `Enabled legal categories downloaded for offline use (${files} files; previously downloaded categories preserved).`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not download offline data.')
    } finally {
      setBusy(false); setProgress('')
    }
  }

  async function removeOffline() {
    if (busy) return
    setError(''); setStatus(''); setBusy(true)
    try {
      await removeKsaOffline(); await removeKarOffline(); await refreshOffline()
      setStatus('Removed offline legal database files from this device. Search preferences were not changed.')
    } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+28px)]" data-legal-database="open">
      <header className="mb-4 flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to Settings" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-2"><path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div className="flex min-w-0 grow items-center gap-3">
          <DatabaseIcon />
          <div>
            <h1 className="text-[22px] font-bold leading-tight text-slate-50">Legal Database</h1>
            <p className="text-[13px] text-slate-400">Customize your default search coverage</p>
          </div>
        </div>
      </header>

      <section className="mb-4 rounded-[26px] border border-slate-700/80 bg-slate-900/80 p-4 shadow-xl">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Enforcement profile (optional)</p>
          <span className="text-[11px] text-slate-500">{prefs.preset === 'custom' ? `Custom${prefs.basePreset ? ` · from ${ENFORCEMENT_PRESETS.find((p) => p.id === prefs.basePreset)?.label ?? ''}` : ''}` : (ENFORCEMENT_PRESETS.find((p) => p.id === prefs.preset)?.label ?? 'Custom')}</span>
        </div>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]" role="group" aria-label="Enforcement profiles">
          {ENFORCEMENT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => requestPreset(p.id as EnforcementPresetId)}
              title={p.description}
              aria-pressed={prefs.preset === p.id}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[12px] font-semibold ${prefs.preset === p.id ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-800 text-slate-300'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {pendingPreset && (
          <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[12px] text-amber-100" role="alertdialog" aria-label="Confirm preset change">
            <p>Replace your custom chapter and agency selections with <b>{ENFORCEMENT_PRESETS.find((p) => p.id === pendingPreset)?.label}</b>? This will overwrite your current custom choices.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => { applyPrefs(prefsForPreset(pendingPreset, prefs)); setPendingPreset(null) }} className="min-h-9 rounded-lg border border-amber-400/60 bg-amber-500/20 px-3 py-1.5 font-semibold text-white">Confirm Switch to {ENFORCEMENT_PRESETS.find((p) => p.id === pendingPreset)?.label}</button>
              <button type="button" onClick={() => setPendingPreset(null)} className="min-h-9 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200">Keep Custom</button>
            </div>
          </div>
        )}
        <p className="mt-2 text-[11px] leading-snug text-slate-500">Profiles are optional starting presets. Every available chapter and agency is always shown and every switch remains individually customizable. Modifying a preset marks it as Custom while retaining the original preset for reset.</p>
      </section>

      <section className="rounded-[26px] border border-slate-700/80 bg-slate-900/80 p-4 shadow-xl">
        <div className="segmented-control legal-db-tabs" role="tablist" aria-label="Legal database sections">
          <button type="button" role="tab" aria-selected={tab === 'chapters'} onClick={() => { setTab('chapters'); setStatus(''); setError('') }} className="segment-button">Kansas Statutes</button>
          <button type="button" role="tab" aria-selected={tab === 'agencies'} onClick={() => { setTab('agencies'); setStatus(''); setError('') }} className="segment-button">Administrative Regulations</button>
        </div>

        <label className="mt-4 block">
          <span className="sr-only">Search chapters or agencies</span>
          <div className="flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-950/50 px-3.5 py-2.5">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 20 20" strokeLinecap="round" /></svg>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tab === 'chapters' ? 'Search chapters, numbers or titles' : 'Search agencies, numbers or titles'}
              aria-label={tab === 'chapters' ? 'Search Kansas Statutes chapters' : 'Search Administrative Regulations agencies'}
              className="w-full bg-transparent text-[16px] text-slate-100 outline-none placeholder:text-slate-500"
            />
          </div>
        </label>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[13px] text-slate-400">{enabledOnTab} of {totalOnTab} enabled</span>
          <div className="flex flex-wrap items-center gap-3 text-[13px] font-semibold text-blue-300">
            <button type="button" onClick={selectAll} className="min-h-8">Select All</button>
            <button type="button" onClick={clearAll} className="min-h-8">Clear All</button>
            <button type="button" disabled={!(prefs.preset === 'custom' ? prefs.basePreset : prefs.preset)} onClick={resetToPreset} className="min-h-8 text-slate-300 disabled:opacity-40">Reset to Preset</button>
            <button type="button" onClick={() => { setPendingPreset(null); applyPrefs(defaultLegalPreferences()) }} className="min-h-8 text-slate-300">Reset to Defaults</button>
          </div>
        </div>

        {tab === 'chapters' ? (
          <div className="mt-4 space-y-5" data-legal-groups="chapters">
            {(!query.trim() || groupedChapters.enabled.length > 0) && (
              <section aria-label="Enabled Chapters" data-group="enabled-chapters">
                <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-slate-400">Enabled Chapters ({groupedChapters.enabled.length})</h3>
                {groupedChapters.enabled.length ? (
                  <ul className="divide-y divide-slate-800/90" aria-label="Enabled Kansas Statutes chapters">
                    {groupedChapters.enabled.map((c) => (
                      <li key={c.id} data-chapter-id={c.id} className="flex items-center gap-3 py-3.5">
                        <div className="min-w-0 grow">
                          <p className="text-[16px] font-semibold leading-snug text-slate-50">K.S.A. Chapter {c.id}</p>
                          <p className="mt-0.5 text-[14px] leading-snug text-slate-400">{c.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{c.active.toLocaleString()} active · {c.repealed.toLocaleString()} repealed · {c.sections.toLocaleString()} official records{offlineKsa.has(c.id) ? ' · offline ✓' : ''}</p>
                        </div>
                        <ToggleSwitch checked onChange={() => toggleChapter(c.id)} label={`K.S.A. Chapter ${c.id} enabled`} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="py-2 text-[13px] text-slate-500">No chapters are enabled.</p>}
              </section>
            )}
            {(!query.trim() || groupedChapters.disabled.length > 0) && (
              <section aria-label="Disabled Chapters" data-group="disabled-chapters">
                <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-slate-400">Disabled Chapters ({groupedChapters.disabled.length})</h3>
                {groupedChapters.disabled.length ? (
                  <ul className="divide-y divide-slate-800/90" aria-label="Disabled Kansas Statutes chapters">
                    {groupedChapters.disabled.map((c) => (
                      <li key={c.id} data-chapter-id={c.id} className="flex items-center gap-3 py-3.5">
                        <div className="min-w-0 grow">
                          <p className="text-[16px] font-semibold leading-snug text-slate-50">K.S.A. Chapter {c.id}</p>
                          <p className="mt-0.5 text-[14px] leading-snug text-slate-400">{c.title}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{c.active.toLocaleString()} active · {c.repealed.toLocaleString()} repealed · {c.sections.toLocaleString()} official records{offlineKsa.has(c.id) ? ' · offline ✓' : ''}</p>
                        </div>
                        <ToggleSwitch checked={false} onChange={() => toggleChapter(c.id)} label={`K.S.A. Chapter ${c.id} enabled`} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="py-2 text-[13px] text-slate-500">Every chapter is enabled.</p>}
              </section>
            )}
            {!filteredChapters.length && <p className="py-6 text-center text-sm text-slate-500">No chapters match “{query}”.</p>}
          </div>
        ) : (
          <div className="mt-4 space-y-5" data-legal-groups="agencies">
            {(!query.trim() || groupedAgencies.enabled.length > 0) && (
              <section aria-label="Enabled Agencies" data-group="enabled-agencies">
                <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-slate-400">Enabled Agencies ({groupedAgencies.enabled.length})</h3>
                {groupedAgencies.enabled.length ? (
                  <ul className="divide-y divide-slate-800/90" aria-label="Enabled Administrative Regulations agencies">
                    {groupedAgencies.enabled.map((a) => (
                      <li key={a.id} data-agency-id={a.id} className="flex items-center gap-3 py-3.5">
                        <div className="min-w-0 grow">
                          <p className="text-[16px] font-semibold leading-snug text-slate-50">K.A.R. Agency {a.id}</p>
                          <p className="mt-0.5 text-[14px] leading-snug text-slate-400">{a.name}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{a.policies.toLocaleString()} policies · {a.effective.toLocaleString()} effective · {a.inactive.toLocaleString()} inactive{offlineKar.has(a.id) ? ' · offline ✓' : ''}</p>
                        </div>
                        <ToggleSwitch checked onChange={() => toggleAgency(a.id)} label={`K.A.R. Agency ${a.id} enabled`} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="py-2 text-[13px] text-slate-500">No agencies are enabled.</p>}
              </section>
            )}
            {(!query.trim() || groupedAgencies.disabled.length > 0) && (
              <section aria-label="Disabled Agencies" data-group="disabled-agencies">
                <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-slate-400">Disabled Agencies ({groupedAgencies.disabled.length})</h3>
                {groupedAgencies.disabled.length ? (
                  <ul className="divide-y divide-slate-800/90" aria-label="Disabled Administrative Regulations agencies">
                    {groupedAgencies.disabled.map((a) => (
                      <li key={a.id} data-agency-id={a.id} className="flex items-center gap-3 py-3.5">
                        <div className="min-w-0 grow">
                          <p className="text-[16px] font-semibold leading-snug text-slate-50">K.A.R. Agency {a.id}</p>
                          <p className="mt-0.5 text-[14px] leading-snug text-slate-400">{a.name}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500">{a.policies.toLocaleString()} policies · {a.effective.toLocaleString()} effective · {a.inactive.toLocaleString()} inactive{offlineKar.has(a.id) ? ' · offline ✓' : ''}</p>
                        </div>
                        <ToggleSwitch checked={false} onChange={() => toggleAgency(a.id)} label={`K.A.R. Agency ${a.id} enabled`} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="py-2 text-[13px] text-slate-500">Every agency is enabled.</p>}
              </section>
            )}
            {!filteredAgencies.length && <p className="py-6 text-center text-sm text-slate-500">No agencies match “{query}”.</p>}
          </div>
        )}
      </section>

      <section className="mt-4 rounded-[26px] border border-slate-700/80 bg-slate-900/80 p-4 shadow-xl" aria-label="Offline legal database downloads">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-slate-100">Offline databases</h2>
          <span className="text-[11px] text-slate-400">K.S.A. {offlineKsa.size}/{LEGAL_CHAPTERS.length} chapters · K.A.R. {offlineKar.size}/{LEGAL_AGENCIES.length} agencies</span>
        </div>
        <p className="mt-1 text-[12px] leading-snug text-slate-400">
          Selective download caches only the chapters and agencies enabled above, while keeping previously downloaded files. Complete download caches the entire official K.S.A. and K.A.R. databases. Downloads are staged first, so an interrupted download preserves existing offline data.
        </p>
        {storage && (
          <p className="mt-2 text-[11px] leading-snug text-slate-500">
            Complete database ≈ {(fullBytes / 1048576).toFixed(1)} MB compressed · device storage {storage.usageMB.toFixed(1)} MB used of {storage.quotaMB.toFixed(1)} MB{storage.quotaMB ? (storage.fits ? ' · enough space' : ' · low space') : ''}{storage.persistent ? ' · persistent storage granted' : ''}
          </p>
        )}
        {progress && <p role="status" className="mt-2 rounded-xl border border-blue-500/30 bg-blue-600/10 p-2 text-[12px] text-blue-200">{progress}</p>}
        {error && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2 text-sm text-emerald-200">{status}</p>}
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <button type="button" disabled={busy || (!prefs.chapters.length && !prefs.agencies.length)} onClick={() => void runDownload('enabled')} className="min-h-11 rounded-xl border border-blue-500 bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
            Download Enabled ({prefs.chapters.length} chapters · {prefs.agencies.length} agencies)
          </button>
          <button type="button" disabled={busy} onClick={() => void runDownload('all')} className="min-h-11 rounded-xl border border-slate-600 bg-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-100 disabled:opacity-40">
            Download Complete Database
          </button>
          <button type="button" disabled={busy || (!offlineKsa.size && !offlineKar.size)} onClick={() => void removeOffline()} className="min-h-11 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm font-semibold text-slate-300 disabled:opacity-40 sm:col-span-2">
            Remove Offline Legal Database Files
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-slate-500">Stored only for this environment on this device. Disabling a category never deletes it from the full synced database or from existing offline files; use Remove Offline Legal Database Files to reclaim storage.</p>
      </section>
    </div>
  )
}
