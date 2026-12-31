'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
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

const inputClass = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-[13px] text-slate-100 outline-none placeholder:text-slate-500'
const smallButton = 'rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-40'

function sourceLabel(row: { sourceType: string; sourceName: string }): string {
  const kind = row.sourceType === 'image' ? 'OCR' : row.sourceType === 'pdf' ? 'PDF' : row.sourceType === 'excel' ? 'Excel' : row.sourceType === 'csv' ? 'CSV' : 'Manual'
  return `${kind}${row.sourceName ? ` · ${row.sourceName}` : ''}`
}

function draftFromActive(f: ActiveFine): FineScheduleRow {
  const row: FineScheduleRow = {
    id: f.id, statute: f.statute, statuteTitle: f.statuteTitle, offense: f.offense, fine: f.fine, courtCost: f.courtCost,
    notes: f.notes, sourceName: f.sourceName, sourceType: f.sourceType, rawText: '', ocrConfidence: null,
    matchType: 'citation', matchedCitation: '', matchedStatus: '', matchedTitle: '', flags: f.flaggedAtActivation,
    reviewed: true, rejected: false,
  }
  return row
}

export function FineSchedulePanel() {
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

  useEffect(() => {
    setActive(loadActiveFines())
    const draft = loadFineDraft()
    if (draft) { setRows(draft.rows); setSummary(draft.importSummary) }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (!loaded) return
    saveFineDraft(rows, summary)
  }, [rows, summary, loaded])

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
        // Statute/title changes invalidate the prior match/suggestion.
        if ('statute' in patch || 'offense' in patch) {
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
      statute: '', statuteTitle: '', offense: '', fine: '', courtCost: '', notes: '', sourceName: 'Manual entry', sourceType: 'manual',
      rawText: '', ocrConfidence: null, matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '',
      flags: ['Missing offense description', 'Missing statute citation', 'Missing fine amount'], reviewed: false, rejected: false,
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
        setError('No candidate fine rows were found. Check that the file contains statute citations, offense descriptions, or dollar amounts, or add rows manually.')
        return
      }
      const prepared: FineScheduleRow[] = []
      for (let i = 0; i < result.rows.length; i++) {
        setProgress(`Matching statutes and flagging uncertainty: ${i + 1}/${result.rows.length}`)
        prepared.push(await prepareFineRow(result.rows[i], i))
      }
      const next = [...rows, ...prepared]
      setRows(next)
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
      id: r.id, statute: r.statute, statuteTitle: r.statuteTitle, offense: r.offense, fine: r.fine, courtCost: r.courtCost,
      notes: r.notes, sourceName: r.sourceName, sourceType: r.sourceType, flaggedAtActivation: r.flags, activatedAt: now,
    }))
    const key = (f: ActiveFine) => [f.statute.trim().toLowerCase(), f.offense.trim().toLowerCase(), f.fine.trim().toLowerCase(), f.courtCost.trim().toLowerCase()].join('|')
    const existing = new Set(active.map(key))
    const merged = [...active, ...additions.filter((a) => !existing.has(key(a)))]
    try {
      saveActiveFines(merged)
      setActive(merged)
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
    saveActiveFines(next); setActive(next)
    setStatus('Removed row from the active local fine schedule.')
  }

  function clearActive() {
    saveActiveFines([]); setActive([])
    setStatus('Cleared the active local fine schedule.')
  }

  function discardQueue() {
    setRows([]); setSummary(''); setFinalConfirm(false); setMessages([]); clearFineDraft()
    setStatus('Discarded the unreviewed import queue. Active schedule was not changed.')
  }

  function reopenActive(f: ActiveFine) {
    const row = draftFromActive(f)
    replaceRows([...rows.filter((r) => r.id !== row.id), { ...row, reviewed: false }])
    setStatus('Copied an active row into the review queue. Review edits before activating.')
  }

  const filteredActive = active.filter((f) => {
    const q = activeQuery.trim().toLowerCase()
    return !q || `${f.statute} ${f.offense} ${f.fine} ${f.courtCost} ${f.sourceName}`.toLowerCase().includes(q)
  })

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3" aria-label="Fine schedule import">
        <h2 className="text-[15px] font-bold text-slate-100">Fine schedule import &amp; review</h2>
        <p className="mt-1 text-[12px] leading-snug text-slate-400">
          Import a local photo or PDF, CSV, TSV, XLSX or XLS fine schedule. Text extraction, OCR and parsing happen entirely on this device — no upload, camera, or cloud inference. Nothing becomes active until every row is reviewed or rejected and you confirm the activation.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()} className="rounded-xl border border-blue-500 bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? 'Processing locally…' : 'Import Fine Schedule Files'}
          </button>
          <button type="button" disabled={busy} onClick={addManualRow} className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">
            Add Row Manually
          </button>
          {!!rows.length && (
            <>
              <button type="button" disabled={matching || busy} onClick={() => void matchAll()} className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">
                {matching ? 'Matching…' : 'Match All Statutes'}
              </button>
              <button type="button" disabled={busy || matching} onClick={discardQueue} className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200 disabled:opacity-50">
                Discard Queue
              </button>
            </>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,.xlsx,.xls,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,.pdf,application/pdf,image/*"
          aria-label="Choose fine schedule files or photos"
          className="hidden"
          onChange={(e) => void chooseFiles(e)}
        />
        <p className="mt-2 text-[11px] text-slate-500">Supported: CSV/TSV/TXT, Excel workbooks, PDFs, and photos/screenshots (PNG/JPEG/WebP). First OCR use needs the local OCR assets available; no camera is opened.</p>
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
            Compare each row with the official source. Edit any field, use Match to refresh statute matching, then check “Reviewed” (or Reject). Mandatory review gates activation.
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
                      Statute / citation
                      <input aria-label={`Row ${n} statute`} value={row.statute} onChange={(e) => updateRow(row.id, { statute: e.target.value })} className={inputClass} placeholder="e.g. K.S.A. 21-5801 or Ord. 123" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Fine
                      <input aria-label={`Row ${n} fine`} value={row.fine} onChange={(e) => updateRow(row.id, { fine: e.target.value })} onBlur={(e) => updateRow(row.id, { fine: e.target.value }, false)} className={inputClass} placeholder="$0.00 or M/A" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">
                      Offense description
                      <input aria-label={`Row ${n} offense`} value={row.offense} onChange={(e) => updateRow(row.id, { offense: e.target.value })} className={inputClass} placeholder="Offense title exactly as printed" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Court cost
                      <input aria-label={`Row ${n} court cost`} value={row.courtCost} onChange={(e) => updateRow(row.id, { courtCost: e.target.value })} onBlur={(e) => updateRow(row.id, { courtCost: e.target.value }, false)} className={inputClass} placeholder="$0.00" />
                    </label>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Notes
                      <input aria-label={`Row ${n} notes`} value={row.notes} onChange={(e) => updateRow(row.id, { notes: e.target.value })} className={inputClass} placeholder="Optional review note" />
                    </label>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    {row.matchType !== 'none' && (
                      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                        {row.matchType === 'citation' ? 'Citation match' : 'Title suggestion'}: {row.matchedCitation || '—'}{row.matchedStatus ? ` · ${row.matchedStatus}` : ''}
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
          <h2 className="text-[15px] font-bold text-slate-100">Active local fine schedule</h2>
          <span className="text-[11px] text-slate-400">{active.length} activated row(s)</span>
        </div>
        <p className="mt-1 text-[11px] leading-snug text-slate-500">Stored only in this environment on this device. Activating a reviewed queue adds reviewed rows here; flagged rows are shown with their acknowledged flags.</p>
        {!!active.length && (
          <>
            <input aria-label="Search active fine schedule" value={activeQuery} onChange={(e) => setActiveQuery(e.target.value)} placeholder="Search active fine schedule" className={`${inputClass} mt-2`} />
            <div className="mt-2 space-y-2">
              {filteredActive.map((f) => (
                <div key={f.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-[12px]">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="font-semibold text-slate-100">{f.offense || 'Unlabeled offense'}</span>
                    <span className="font-mono text-slate-200">{f.fine || 'No fine'}{f.courtCost ? ` + ${f.courtCost}` : ''}</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-blue-200">{f.statute || 'No citation'}{f.statuteTitle ? ` · ${f.statuteTitle}` : ''}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{sourceLabel(f)} · activated {f.activatedAt.slice(0, 10)}</p>
                  {!!f.flaggedAtActivation.length && <p className="mt-1 text-[11px] text-amber-200/80">Flags at activation: {f.flaggedAtActivation.join('; ')}</p>}
                  <div className="mt-1.5 flex gap-2">
                    <button type="button" onClick={() => reopenActive(f)} className={smallButton}>Copy to queue</button>
                    <button type="button" onClick={() => removeActive(f.id)} className={smallButton} aria-label={`Remove ${f.offense || f.statute || 'row'} from active fine schedule`}>Remove</button>
                  </div>
                </div>
              ))}
              {!filteredActive.length && <p className="text-[12px] text-slate-500">No active rows match that search.</p>}
            </div>
            <button type="button" onClick={clearActive} className={`${smallButton} mt-2`}>Clear Active Fine Schedule</button>
          </>
        )}
        {!active.length && <p className="mt-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2 text-[12px] text-slate-500">No active fine schedule yet. Import or add rows, review them, and activate.</p>}
      </section>
    </div>
  )
}
