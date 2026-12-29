'use client'

import { useEffect, useState, type FormEvent } from 'react'
import {
  centralDateTimeInput,
  chargeCodeLabel,
  citationLabel,
  citationSummary,
  formatIssuedAt,
  totalDisplay,
  totalsForCharges,
  type CitationCharge,
  type CitationDetails,
  type CitationRecord,
} from '../lib/citations'

const TYPE_SHORT: Record<string, string> = {
  I: 'Infraction',
  M: 'Misdemeanor',
  'M/F': 'Misdemeanor / Felony',
  F: 'Felony',
  '?': 'New law',
}

const fieldClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'

export function SaveCitationDialog({
  charges,
  onCancel,
  onSave,
}: {
  charges: CitationCharge[]
  onCancel: () => void
  onSave: (details: CitationDetails) => Promise<void>
}) {
  const [citationNumber, setCitationNumber] = useState('')
  const [issuedAt, setIssuedAt] = useState(() => centralDateTimeInput())
  const [subject, setSubject] = useState('')
  const [vehicle, setVehicle] = useState('')
  const [location, setLocation] = useState('')
  const [officer, setOfficer] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const totals = totalsForCharges(charges)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onCancel, saving])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await onSave({
        citationNumber: citationNumber.trim(),
        issuedAt,
        subject: subject.trim(),
        vehicle: vehicle.trim(),
        location: location.trim(),
        officer: officer.trim(),
        notes: notes.trim(),
      })
    } catch {
      setSaving(false)
      setError('Could not save this citation on this device. Your charges are still in the citation bar.')
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center overflow-y-auto bg-black/60 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onCancel()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="saveCitationTitle"
        className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-slate-700 bg-slate-900/95 p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] shadow-[0_10px_40px_rgba(0,0,0,0.6)] sm:rounded-2xl sm:pb-4"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 id="saveCitationTitle" className="text-lg font-bold">Save citation</h2>
            <p className="text-[11px] text-slate-500">Stored on this device and available offline.</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            aria-label="Close save citation"
            className="rounded-full px-2 py-1 text-slate-400 disabled:opacity-50"
          >
            ✕
          </button>
        </div>

        <div className="mb-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {charges.length} {charges.length === 1 ? 'charge' : 'charges'}
          </p>
          <ul className="mt-1.5 space-y-1">
            {charges.map((c) => (
              <li key={c.key} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 text-slate-300">{c.title}</span>
                <span className="shrink-0 font-mono text-[12px] text-slate-400">{c.fine}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex items-baseline justify-between border-t border-slate-800 pt-2 text-sm">
            <span className="text-slate-400">
              Fines ${totals.sum.toFixed(2)} · court ${totals.court.toFixed(2)}
              {totals.appear ? ` · ${totals.appear} M/A` : ''}
            </span>
            <span className="font-mono font-bold text-slate-100">{totalDisplay(totals.total)}</span>
          </div>
          {totals.hard && (
            <p className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-300">
              Must appear — reference only; leave fine total off the citation.
            </p>
          )}
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Citation number</span>
              <input
                id="citation-number"
                value={citationNumber}
                onChange={(e) => setCitationNumber(e.target.value)}
                placeholder="e.g. 2026-0001"
                autoComplete="off"
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Date &amp; time (Central)</span>
              <input
                id="citation-issued-at"
                type="datetime-local"
                value={issuedAt}
                onChange={(e) => setIssuedAt(e.target.value)}
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Subject</span>
              <input
                id="citation-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Name"
                autoComplete="off"
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vehicle / plate</span>
              <input
                id="citation-vehicle"
                value={vehicle}
                onChange={(e) => setVehicle(e.target.value)}
                placeholder="Plate or vehicle"
                autoComplete="off"
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Location</span>
              <input
                id="citation-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Street / location"
                autoComplete="off"
                className={fieldClass}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Officer</span>
              <input
                id="citation-officer"
                value={officer}
                onChange={(e) => setOfficer(e.target.value)}
                placeholder="Name / badge"
                autoComplete="off"
                className={fieldClass}
              />
            </label>
          </div>
          <label className="block">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Notes</span>
            <textarea
              id="citation-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Optional notes"
              className={fieldClass}
            />
          </label>

          {error && (
            <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              disabled={saving}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-semibold text-slate-100 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || charges.length === 0}
              className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save citation'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function CitationDetail({
  record,
  onBack,
  onDelete,
}: {
  record: CitationRecord
  onBack: () => void
  onDelete: (id: string) => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [shareNote, setShareNote] = useState('')
  const totals = totalsForCharges(record.charges)

  async function remove() {
    if (deleting) return
    setDeleting(true)
    setError('')
    try {
      await onDelete(record.id)
    } catch {
      setDeleting(false)
      setError('Could not delete this citation. Try again.')
    }
  }

  async function shareOrCopy() {
    setShareNote('')
    const text = citationSummary(record)
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: citationLabel(record), text })
        setShareNote('Summary shared.')
        return
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return
    }
    try {
      await navigator.clipboard.writeText(text)
      setShareNote('Summary copied.')
      return
    } catch {}
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      setShareNote(ok ? 'Summary copied.' : 'Could not copy summary.')
    } catch {
      setShareNote('Could not copy summary.')
    }
  }

  const meta: Array<[string, string]> = [
    ['Issued', record.issuedAt ? `${formatIssuedAt(record.issuedAt)} Central` : ''],
    ['Subject', record.subject],
    ['Vehicle / plate', record.vehicle],
    ['Location', record.location],
    ['Officer', record.officer],
  ]

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200"
        >
          Back to citations
        </button>
        <button
          type="button"
          onClick={() => void shareOrCopy()}
          className="rounded-full border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-200"
        >
          Share / copy summary
        </button>
      </div>
      {shareNote && <p className="text-[11px] text-slate-500">{shareNote}</p>}

      <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Saved citation</p>
        <h2 className="mt-0.5 text-lg font-bold leading-snug">{citationLabel(record)}</h2>

        <dl className="mt-3 space-y-1.5 text-sm">
          {meta.filter(([, v]) => v && v.trim()).map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="min-w-0 break-words text-slate-300">{value}</dd>
            </div>
          ))}
        </dl>

        {record.notes.trim() && (
          <div className="mt-3 rounded-xl bg-slate-800/70 p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Notes</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{record.notes}</p>
          </div>
        )}

        <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Charges · {record.charges.length}
        </p>
        <ul className="mt-1.5 space-y-2">
          {record.charges.map((c) => (
            <li key={c.key} className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[15px] font-bold leading-snug">{c.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{chargeCodeLabel(c)}</p>
                </div>
                <span className="shrink-0 rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-white">
                  {c.fine}
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
                <span className="rounded-full border border-slate-700 px-2 py-0.5 text-slate-300">{TYPE_SHORT[c.offense_type] ?? c.offense_type}</span>
                {c.must_appear && (
                  <span className="rounded-full border border-red-500/50 bg-red-500/10 px-2 py-0.5 font-semibold text-red-300">
                    Must appear — no fine
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-slate-400">
              Fines ${totals.sum.toFixed(2)} · court ${totals.court.toFixed(2)}
              {totals.appear ? ` · ${totals.appear} M/A` : ''}
            </span>
            <span className="font-mono text-lg font-extrabold text-slate-100">{totalDisplay(totals.total)}</span>
          </div>
          {totals.hard && (
            <p className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-300">
              Must appear — reference only; leave fine total off the citation.
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">
            {error}
          </p>
        )}

        <div className="mt-4 border-t border-slate-800 pt-3">
          {!confirming ? (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="w-full rounded-xl border border-red-500/40 bg-red-500/10 py-2.5 text-sm font-semibold text-red-300"
            >
              Delete citation
            </button>
          ) : (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3">
              <p className="text-sm font-semibold text-red-200">Delete this citation? This cannot be undone.</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50"
                >
                  Keep citation
                </button>
                <button
                  type="button"
                  onClick={() => void remove()}
                  disabled={deleting}
                  className="flex-1 rounded-xl border border-red-500 bg-red-600 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {deleting ? 'Deleting...' : 'Delete permanently'}
                </button>
              </div>
            </div>
          )}
        </div>
      </article>
    </div>
  )
}

export function SavedCitationsPanel({
  records,
  loaded,
  storageError,
  selectedId,
  onSelect,
  onBack,
  onDelete,
  onLookup,
}: {
  records: CitationRecord[]
  loaded: boolean
  storageError: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  onBack: () => void
  onDelete: (id: string) => Promise<void>
  onLookup: () => void
}) {
  const selected = selectedId ? records.find((r) => r.id === selectedId) ?? null : null
  if (selected) {
    return <CitationDetail record={selected} onBack={onBack} onDelete={onDelete} />
  }

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[15px] font-bold">Saved citations</h2>
        <span className="text-[11px] text-slate-500">{records.length} saved</span>
      </div>
      <p className="text-[11px] leading-snug text-slate-500">
        Stored on this device only and available offline.
      </p>

      {storageError && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
          Saved citations are unavailable on this device.
        </p>
      )}

      {!loaded && !storageError && (
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
          Loading saved citations...
        </p>
      )}

      {loaded && !records.length && !storageError && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-sm font-semibold text-slate-300">No saved citations yet.</p>
          <p className="mt-1 text-sm text-slate-400">
            Add charges in Lookup, then tap Save in the citation bar.
          </p>
          <button
            type="button"
            onClick={onLookup}
            className="mt-3 rounded-xl border border-blue-500 bg-blue-600 px-3 py-2 text-sm font-semibold text-white"
          >
            Go to Lookup
          </button>
        </div>
      )}

      {!!records.length && (
        <ul className="space-y-3">
          {records.map((r) => {
            const t = totalsForCharges(r.charges)
            const bits = [r.subject, r.vehicle].filter((x) => x && x.trim())
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onSelect(r.id)}
                  className="w-full rounded-2xl border border-slate-800 bg-slate-900/70 p-3 text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold leading-snug">{citationLabel(r)}</p>
                      {r.issuedAt && (
                        <p className="text-[11px] text-slate-500">{formatIssuedAt(r.issuedAt)} Central</p>
                      )}
                    </div>
                    <span className="shrink-0 font-mono text-sm font-bold text-slate-100">{totalDisplay(t.total)}</span>
                  </div>
                  {!!bits.length && (
                    <p className="mt-1.5 truncate text-sm text-slate-300">{bits.join(' · ')}</p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span>{r.charges.length} {r.charges.length === 1 ? 'charge' : 'charges'}</span>
                    {t.appear > 0 && <span>· {t.appear} M/A</span>}
                    {t.hard && <span className="font-semibold text-red-300">· Must appear</span>}
                  </div>
                  <p className="mt-1 text-[12px] text-slate-400">
                    {r.charges.slice(0, 2).map((c) => c.title).join(' · ')}
                    {r.charges.length > 2 ? ` +${r.charges.length - 2} more` : ''}
                  </p>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
