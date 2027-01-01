'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { formatDateTime } from '../lib/dates'
import { importFineFiles } from '../lib/fine-import'
import {
  activationBlockers,
  clearFineDraft,
  computeFlags,
  loadActiveFines,
  loadFineDraft,
  prepareFineRow,
  rematchFineRow,
  saveActiveFines,
  saveFineDraft,
  type ActiveFine,
  type FineScheduleRow,
} from '../lib/fine-schedule'
import { FeatureNote, DEPARTMENT_WARNING } from './feature-notice'

const inputClass = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-[13px] text-slate-100 outline-none placeholder:text-slate-500'
const smallButton = 'rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40'

function sourceLabel(row: { sourceType: string; sourceName: string }): string {
  const kind = row.sourceType === 'image' ? 'OCR' : row.sourceType === 'pdf' ? 'PDF' : row.sourceType === 'excel' ? 'Excel' : row.sourceType === 'csv' ? 'CSV' : 'Manual'
  return `${kind}${row.sourceName ? ` · ${row.sourceName}` : ''}`
}

function draftFromActive(f: ActiveFine): FineScheduleRow {
  return {
    id: f.id, statute: f.statute, statuteTitle: f.statuteTitle, ordinance: f.ordinance, tier: f.tier, offense: f.offense,
    fine: f.fine, surcharge: f.surcharge, courtCost: f.courtCost, mustAppear: f.mustAppear, noCourtCost: f.noCourtCost,
    speedBand: f.speedBand, notes: f.notes, sourceName: f.sourceName, sourceType: f.sourceType, rawText: '',
    ocrConfidence: null, matchType: f.ordinance && !f.statute ? 'ordinance' : 'citation', matchedCitation: '', matchedStatus: '',
    matchedTitle: '', flags: f.flaggedAtActivation, reviewed: true, rejected: false,
  }
}

export function FineSchedulePanel({ onActiveChange }: { onActiveChange?: (fines: ActiveFine[]) => void } = {}) {
  const [rows, setRows] = useState<FineScheduleRow[]>([])
  const [active, setActive] = useState<ActiveFine[]>([])
  const [summary, setSummary] = useState('')
  const [messages, setMessages] = useState<string[]>([])
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [finalConfirm, setFinalConfirm] = useState(false)
  const [matching, setMatching] = useState(false)
  const [activeQuery, setActiveQuery] = useState('')
  const [loaded, setLoaded] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const initial = loadActiveFines()
    setActive(initial)
    onActiveChange?.(initial)
    const draft = loadFineDraft()
    if (draft) { setRows(draft.rows); setSummary(draft.importSummary) }
    setLoaded(true)
    // Parent callback identity is not a data dependency; load once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!loaded) return
    saveFineDraft(rows, summary)
  }, [rows, summary, loaded])

  function publishActive(next: ActiveFine[]) {
    setActive(next)
    onActiveChange?.(next)
  }

  const blockers = useMemo(() => activationBlockers(rows, finalConfirm), [rows, finalConfirm])
  const reviewedCount = rows.filter((r) => r.reviewed && !r.rejected).length
  const rejectedCount = rows.filter((r) => r.rejected).length
  const flagCount = rows.filter((r) => !r.rejected && r.flags.length).length

  function replaceRows(next: FineScheduleRow[]) {
    setRows(next)
    setFinalConfirm(false)
    setStatus('')
  }
  function updateRow(id: string, patch: Partial<FineScheduleRow>, markUnreviewed = true) {
    setFinalConfirm(false)
    setStatus('')
    setRows((prev) => prev.map((row) => {
      if (row.id !== id) return row
      const next = { ...row, ...patch }
      if (markUnreviewed) {
        next.reviewed = false
        if ('statute' in patch || 'offense' in patch || 'ordinance' in patch) {
          next.matchType = 'none'
          next.matchedCitation = ''
          next.matchedStatus = ''
          next.matchedTitle = ''
        }
        next.flags = computeFlags(next)
      }
      return next
    }))
  }

  function addManualRow() {
    const row: FineScheduleRow = {
      id: `fine-manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      statute: '', statuteTitle: '', ordinance: '', tier: '', offense: '', fine: '', surcharge: '', courtCost: '',
      mustAppear: false, noCourtCost: false, speedBand: '', notes: '', sourceName: 'Manual entry', sourceType: 'manual',
      rawText: '', ocrConfidence: null, matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '',
      flags: ['Missing offense description', 'Missing statute or ordinance citation', 'Missing fine amount'], reviewed: false, rejected: false,
    }
    replaceRows([...rows, row])
  }

  async function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length || busy) return
    setError(''); setStatus(''); setMessages([]); setProgress(''); setBusy(true)
    try {
      const result = await importFineFiles(files, (p) => setProgress(`${p.fileCount > 1 ? `File ${p.fileIndex + 1}/${p.fileCount}: ` : ''}${p.message}`))
      setMessages(result.messages)
      if (!result.rows.length) {
        setError('No candidate fine rows were found. Check that the file contains statute/ordinance citations, offense descriptions, or dollar amounts, or add rows manually.')
        return
      }
      const prepared: FineScheduleRow[] = []
      for (let i = 0; i < result.rows.length; i++) {
        setProgress(`Matching statutes and flagging uncertainty: ${i + 1}/${result.rows.length}`)
        prepared.push(await prepareFineRow(result.rows[i], i))
      }
      setRows([...rows, ...prepared])
      setSummary(`${prepared.length} row(s) imported from ${files.map((f) => f.name).join(', ')}. Every row requires review before activation.`)
      setFinalConfirm(false)
      setStatus(`${prepared.length} row(s) added to the review queue.`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not import fine schedule files.')
    } finally {
      setBusy(false); setProgress('')
    }
  }

  async function matchOne(id: string) {
    const row = rows.find((r) => r.id === id)
    if (!row) return
    setFinalConfirm(false)
    const next = await rematchFineRow(row)
    setRows((prev) => prev.map((r) => (r.id === id ? { ...next, reviewed: false } : r)))
  }

  async function matchAll() {
    if (matching || !rows.length) return
    setMatching(true); setError(''); setStatus('')
    try {
      const out: FineScheduleRow[] = []
      for (let i = 0; i < rows.length; i++) {
        setProgress(`Matching statutes: ${i + 1}/${rows.length}`)
        const matched = await rematchFineRow(rows[i])
        out.push({ ...matched, reviewed: false })
      }
      setRows(out)
      setFinalConfirm(false)
      setStatus('Statute matching and uncertainty flags refreshed for every row. Review each row again.')
    } finally {
      setMatching(false); setProgress('')
    }
  }

  function activate() {
    setError(''); setStatus('')
    const currentBlockers = activationBlockers(rows, finalConfirm)
    if (currentBlockers.length) { setError(currentBlockers.join(' ')); return }
    const now = new Date().toISOString()
    const additions: ActiveFine[] = rows.filter((r) => !r.rejected).map((r) => ({
      id: r.id, statute: r.statute, statuteTitle: r.statuteTitle, ordinance: r.ordinance, tier: r.tier, offense: r.offense,
      fine: r.mustAppear ? 'M/A' : r.fine, surcharge: r.surcharge, courtCost: r.noCourtCost ? '' : r.courtCost,
      mustAppear: r.mustAppear, noCourtCost: r.noCourtCost, speedBand: r.speedBand, notes: r.notes,
      sourceName: r.sourceName, sourceType: r.sourceType, flaggedAtActivation: r.flags, activatedAt: now,
    }))
    const key = (f: ActiveFine) => [f.statute.trim().toLowerCase(), f.ordinance.trim().toLowerCase(), f.tier.trim().toLowerCase(), f.offense.trim().toLowerCase(), f.fine.trim().toLowerCase(), f.surcharge.trim().toLowerCase(), f.courtCost.trim().toLowerCase(), f.mustAppear ? 'ma' : '', f.noCourtCost ? 'ncc' : ''].join('|')
    const existing = new Set(active.map(key))
    const merged = [...active, ...additions.filter((a) => !existing.has(key(a)))]
    try {
      saveActiveFines(merged)
      publishActive(merged)
      const added = merged.length - active.length
      setRows([]); setSummary(''); setFinalConfirm(false); setMessages([]); setProgress('')
      clearFineDraft()
      setStatus(`Activated ${added} reviewed fine schedule row(s). ${additions.length - added} duplicate row(s) skipped.`)
    } catch {
      setError('Could not save the active fine schedule on this device.')
    }
  }

  function removeActive(id: string) {
    const next = active.filter((f) => f.id !== id)
    saveActiveFines(next); publishActive(next)
    setStatus('Removed row from the active local fine schedule.')
  }

  function clearActive() {
    saveActiveFines([]); publishActive([])
    setStatus('Cleared the active local fine schedule.')
  }

  function discardQueue() {
    setRows([]); setSummary(''); setFinalConfirm(false); setMessages([]); clearFineDraft()
    setStatus('Discarded the unreviewed import queue. Active schedule was not changed.')
  }

  function reopenActive(f: ActiveFine) {
    const row = draftFromActive(f)
    replaceRows([...rows.filter((r) => r.id !== row.id), { ...row, reviewed: false }])
    setStatus('Copied an active row into the review queue. Review edits before activating; the active row is unchanged until you remove it or activate a different key.')
  }

  const filteredActive = active.filter((f) => {
    const q = activeQuery.trim().toLowerCase()
    return !q || `${f.statute} ${f.ordinance} ${f.tier} ${f.offense} ${f.fine} ${f.surcharge} ${f.courtCost} ${f.speedBand} ${f.sourceName}`.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-4">
      <FeatureNote dataKind="fine-schedule">{DEPARTMENT_WARNING} Imported or OCR-reviewed fine schedules, court costs and surcharges are not officially certified; verify against the current official schedule before citing or collecting.</FeatureNote>
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3" aria-label="Fine schedule import">
        <div className="divide-y divide-slate-800/80">
          <button type="button" disabled={busy} onClick={() => photoInputRef.current?.click()} className="flex min-h-11 w-full items-center gap-3 px-1 py-2.5 text-left text-[15px] font-medium text-blue-300 disabled:opacity-50">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current stroke-[1.8]"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="8.5" cy="9" r="1.5" /><path d="m21 15-5-5L5 20" /></svg>
            <span className="grow">{busy ? 'Processing locally…' : 'Photo Library'}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button type="button" disabled={busy} onClick={() => cameraRef.current?.click()} className="flex min-h-11 w-full items-center gap-3 px-1 py-2.5 text-left text-[15px] font-medium text-blue-300 disabled:opacity-50">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current stroke-[1.8]"><path d="M4 7h3l1.5-2h7L17 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" /><circle cx="12" cy="13" r="4" /></svg>
            <span className="grow">Take Photo</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="flex min-h-11 w-full items-center gap-3 px-1 py-2.5 text-left text-[15px] font-medium text-blue-300 disabled:opacity-50">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current stroke-[1.8]"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>
            <span className="grow">Choose File</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button type="button" disabled={busy} onClick={addManualRow} className="flex min-h-11 w-full items-center gap-3 px-1 py-2.5 text-left text-[15px] font-medium text-blue-300 disabled:opacity-50">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-current stroke-[1.8]"><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" strokeLinecap="round" /></svg>
            <span className="grow">Add Entry Manually</span>
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        {!!rows.length && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={matching || busy} onClick={() => void matchAll()} className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">
              {matching ? 'Matching…' : 'Match All Statutes'}
            </button>
            <button type="button" disabled={busy || matching} onClick={discardQueue} className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">
              Discard Queue
            </button>
          </div>
        )}
        <input ref={photoInputRef} type="file" multiple accept="image/*" aria-label="Choose photos from photo library" className="hidden" onChange={(e) => void chooseFiles(e)} />
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,.xlsx,.xls,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,.pdf,application/pdf,image/*"
          aria-label="Choose fine schedule files or photos"
          className="hidden"
          onChange={(e) => void chooseFiles(e)}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          aria-label="Take fine schedule document photo"
          className="hidden"
          onChange={(e) => void chooseFiles(e)}
        />
        <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/50 p-2 text-[11px] text-slate-400">
          <summary className="cursor-pointer font-semibold text-slate-300">Supported files, photos &amp; privacy</summary>
          <p className="mt-1.5 leading-snug">Choose existing photos or screenshots from your camera roll, or tap Take Photo to open your device camera only when you choose to. You can also import PDF, Excel/ODS, CSV/TSV/TXT and image files. OCR, PDF and spreadsheet parsing happen entirely on this device; no upload, live media stream, automatic camera access, external AI or paid service is used. Camera resources are released immediately after each photo. First OCR/PDF/Excel use needs the local parser assets available.</p>
          <p className="mt-1.5 leading-snug">Nothing becomes active until every row is reviewed or rejected and you confirm activation. Supported fields: tiers, surcharges, mandatory appearances, court-cost exceptions/overrides, speed bands and local ordinances.</p>
        </details>
        {(busy || progress) && <p role="status" className="mt-2 rounded-lg border border-blue-500/30 bg-blue-600/10 p-2 text-[12px] text-blue-200">{progress || 'Processing locally…'}</p>}
        {!!messages.length && (
          <ul className="mt-2 space-y-1 rounded-lg border border-slate-800 bg-slate-900/60 p-2 text-[11px] text-slate-400">
            {messages.map((m, i) => <li key={i}>• {m}</li>)}
          </ul>
        )}
        {summary && <p className="mt-2 text-[12px] text-slate-300">{summary}</p>}
        {error && <p role="alert" className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-sm text-emerald-200">{status}</p>}
      </section>

      {!!rows.length && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3" aria-label="Fine schedule review queue">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[15px] font-bold text-slate-100">Review queue</h2>
            <span className="text-[11px] text-slate-400">{rows.length} row(s) · {reviewedCount} reviewed · {rejectedCount} rejected · {flagCount} with flags</span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-amber-200/80">
            Compare each row with the official source. Edit any field, use Match to refresh statute/ordinance matching, then check “Reviewed” (or Reject). Mandatory review gates activation.
          </p>
          <div className="mt-3 space-y-3">
            {rows.map((row, index) => {
              const n = index + 1
              return (
                <article key={row.id} data-fine-row={n} className={`rounded-xl border p-3 ${row.rejected ? 'border-slate-800 bg-slate-900/40 opacity-60' : row.reviewed ? 'border-emerald-600/50 bg-emerald-950/20' : 'border-slate-700 bg-slate-900/70'}`}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Row {n} · {sourceLabel(row)}</span>
                    <div className="flex items-center gap-2">
                      <button type="button" onClick={() => void matchOne(row.id)} disabled={matching || busy} className={smallButton} aria-label={`Match statute for row ${n}`}>Match</button>
                      <button type="button" onClick={() => replaceRows(rows.filter((r) => r.id !== row.id))} className={smallButton} aria-label={`Remove row ${n}`}>Remove</button>
                    </div>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Statute / K.S.A. citation
                      <input aria-label={`Row ${n} statute`} value={row.statute} onChange={(e) => updateRow(row.id, { statute: e.target.value })} className={inputClass} placeholder="e.g. K.S.A. 21-5801" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Local ordinance (optional)
                      <input aria-label={`Row ${n} ordinance`} value={row.ordinance} onChange={(e) => updateRow(row.id, { ordinance: e.target.value })} className={inputClass} placeholder="e.g. Ord. 6667 § 7/40" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">
                      Offense description
                      <input aria-label={`Row ${n} offense`} value={row.offense} onChange={(e) => updateRow(row.id, { offense: e.target.value })} className={inputClass} placeholder="Offense title exactly as printed" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Fine tier
                      <input aria-label={`Row ${n} tier`} value={row.tier} onChange={(e) => updateRow(row.id, { tier: e.target.value })} className={inputClass} placeholder="e.g. First offense" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Fine
                      <input aria-label={`Row ${n} fine`} value={row.mustAppear ? 'M/A' : row.fine} disabled={row.mustAppear} onChange={(e) => updateRow(row.id, { fine: e.target.value })} className={inputClass} placeholder="$0.00 or M/A" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Surcharge (optional)
                      <input aria-label={`Row ${n} surcharge`} value={row.surcharge} onChange={(e) => updateRow(row.id, { surcharge: e.target.value })} className={inputClass} placeholder="$25.00 or 10%" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Court cost override (optional)
                      <input aria-label={`Row ${n} court cost`} value={row.courtCost} disabled={row.noCourtCost} onChange={(e) => updateRow(row.id, { courtCost: e.target.value })} className={inputClass} placeholder="$0.00; blank uses department" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Speeding band (optional)
                      <input aria-label={`Row ${n} speed band`} value={row.speedBand} onChange={(e) => updateRow(row.id, { speedBand: e.target.value })} className={inputClass} placeholder="e.g. 11-15 mph over" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Notes
                      <input aria-label={`Row ${n} notes`} value={row.notes} onChange={(e) => updateRow(row.id, { notes: e.target.value })} className={inputClass} placeholder="Optional review note" />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-4 text-[12px]">
                    <label className="inline-flex items-center gap-1.5 text-slate-200">
                      <input type="checkbox" aria-label={`Row ${n} mandatory appearance`} checked={row.mustAppear} onChange={(e) => updateRow(row.id, { mustAppear: e.target.checked, fine: e.target.checked ? 'M/A' : (row.fine === 'M/A' ? '' : row.fine) })} className="h-4 w-4" />
                      Mandatory appearance (M/A)
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-slate-200">
                      <input type="checkbox" aria-label={`Row ${n} no court cost`} checked={row.noCourtCost} onChange={(e) => updateRow(row.id, { noCourtCost: e.target.checked, courtCost: e.target.checked ? '' : row.courtCost })} className="h-4 w-4" />
                      No court cost (exception)
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    {row.matchType !== 'none' && (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                        {row.matchType === 'citation' ? 'Citation match' : row.matchType === 'ordinance' ? 'Local ordinance' : 'Title suggestion'}: {row.matchedCitation || '—'}{row.matchedStatus ? ` · ${row.matchedStatus}` : ''}
                      </span>
                    )}
                    {row.matchType === 'none' && <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-slate-300">No verified statute match</span>}
                    {row.flags.map((flag) => (
                      <span key={flag} className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">⚠ {flag}</span>
                    ))}
                  </div>
                  {row.statuteTitle && <p className="mt-1.5 text-[11px] text-slate-400">Matched official title: {row.statuteTitle}</p>}
                  {row.ocrConfidence !== null && <p className="mt-1 text-[11px] text-slate-500">Local OCR image confidence: {row.ocrConfidence}%</p>}
                  {row.rawText && <p className="mt-1 line-clamp-2 text-[10px] text-slate-600">Raw extracted: {row.rawText}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px]">
                    <label className="inline-flex items-center gap-1.5 text-slate-200">
                      <input type="checkbox" aria-label={`Row ${n} reviewed`} checked={row.reviewed} disabled={row.rejected} onChange={(e) => updateRow(row.id, { reviewed: e.target.checked }, false)} className="h-4 w-4" />
                      Reviewed against source{row.flags.length ? ' (flags acknowledged)' : ''}
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-slate-400">
                      <input type="checkbox" aria-label={`Row ${n} rejected`} checked={row.rejected} onChange={(e) => updateRow(row.id, { rejected: e.target.checked, reviewed: false }, false)} className="h-4 w-4" />
                      Reject row
                    </label>
                  </div>
                </article>
              )
            })}
          </div>
          <div className="mt-3 rounded-xl border border-slate-700 bg-slate-900/70 p-3">
            <label className="flex items-start gap-2 text-[12px] text-slate-200">
              <input id="fine-final-confirm" type="checkbox" checked={finalConfirm} onChange={(e) => setFinalConfirm(e.target.checked)} className="mt-0.5 h-4 w-4" />
              <span>I reviewed every activated field and uncertainty flag against the official source and accept responsibility for the activated local schedule.</span>
            </label>
            <button type="button" disabled={blockers.length > 0 || busy || matching} onClick={activate} className="mt-2 w-full rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              Activate Reviewed Fine Schedule ({rows.filter((r) => !r.rejected && r.reviewed).length} row{rows.filter((r) => !r.rejected && r.reviewed).length === 1 ? '' : 's'})
            </button>
            {!!blockers.length && (
              <ul className="mt-2 space-y-0.5 text-[11px] text-amber-200/80" aria-label="Activation requirements">
                {blockers.map((b) => <li key={b}>• {b}</li>)}
              </ul>
            )}
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3" aria-label="Active local fine schedule">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-bold text-slate-100">Active Fine Schedule</h2>
          <span className="text-[11px] text-slate-400">{active.length} activated row(s)</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-slate-500">Stored only on this device. Activated rows update matching legal cards, citation baskets, court costs and speeding fines. You can copy a row back to the review queue to edit or remove it.</p>
        {!!active.length && (
          <>
            <input aria-label="Search active fine schedule" value={activeQuery} onChange={(e) => setActiveQuery(e.target.value)} placeholder="Search active fine schedule" className={`${inputClass} mt-2`} />
            <div className="mt-2 space-y-2">
              {filteredActive.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-[12px]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-slate-100">{f.tier ? `${f.tier} · ` : ''}{f.offense || 'Unlabeled offense'}</span>
                    <span className="font-mono text-slate-200">{f.mustAppear ? 'M/A' : (f.fine || 'No fine')}{f.surcharge ? ` + surcharge ${f.surcharge}` : ''}{!f.noCourtCost && f.courtCost ? ` + court ${f.courtCost}` : f.noCourtCost ? ' · no court cost' : ''}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-blue-200">{f.statute || f.ordinance || 'No citation'}{f.statute && f.ordinance ? ` · ${f.ordinance}` : ''}{f.statuteTitle ? ` · ${f.statuteTitle}` : ''}{f.speedBand ? ` · ${f.speedBand}` : ''}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{sourceLabel(f)} · activated {formatDateTime(f.activatedAt)}</p>
                  {!!f.flaggedAtActivation.length && <p className="mt-1 text-[11px] text-amber-200/80">Flags at activation: {f.flaggedAtActivation.join('; ')}</p>}
                  <div className="mt-1.5 flex gap-2">
                    <button type="button" onClick={() => reopenActive(f)} className={smallButton}>Copy to queue</button>
                    <button type="button" onClick={() => removeActive(f.id)} className={smallButton} aria-label={`Remove ${f.offense || f.statute || f.ordinance || 'row'} from active fine schedule`}>Remove</button>
                  </div>
                </div>
              ))}
              {!filteredActive.length && <p className="text-[12px] text-slate-500">No active rows match that search.</p>}
            </div>
            <button type="button" onClick={clearActive} className={`${smallButton} mt-2`}>Clear Active Fine Schedule</button>
          </>
        )}
        {!active.length && <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[12px] text-slate-500"><p className="font-semibold text-slate-300">No imported fine schedule</p><p className="mt-1">All document processing takes place on your device.</p></div>}
      </section>
    </div>
  )
}
