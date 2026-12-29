'use client'

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { APP_ENV } from '../lib/app-env'
import {
  centralDateInput,
  chargeCodeLabel,
  citationLabel,
  citationSummary,
  clearCitationDraft,
  formatTimestamp,
  infractionsFromCharges,
  loadCitationDraft,
  saveCitationDraft,
  totalDisplay,
  totalsForCharges,
  type CitationCharge,
  type CitationFields,
  type CitationRecord,
} from '../lib/citations'
import {
  CITATIONS_BACKUP_MIN_PASSWORD,
  decryptCitationsBackup,
  encryptCitationsBackup,
  saveBackupFile,
} from '../lib/citations-backup'
import { importCitationRecords, listCitationRecords } from '../lib/citations'

const TYPE_SHORT: Record<string, string> = {
  I: 'Infraction',
  M: 'Misdemeanor',
  'M/F': 'Misdemeanor / Felony',
  F: 'Felony',
  '?': 'New law',
}

const fieldClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'

const FIELD_LABELS: Record<keyof CitationFields, string> = {
  caseNumber: 'Case number',
  personName: "Person's name",
  date: 'Date',
  infractions: 'Infraction(s)',
  officerNotes: 'Officer notes',
}

type DraftState = 'idle' | 'saving' | 'saved' | 'error'

function CitationFieldsInputs({
  values,
  onChange,
  idPrefix,
}: {
  values: CitationFields
  onChange: (next: CitationFields) => void
  idPrefix: string
}) {
  const set = (key: keyof CitationFields, value: string) => onChange({ ...values, [key]: value })
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Case number</span>
          <input
            id={`${idPrefix}-case-number`}
            value={values.caseNumber}
            onChange={(e) => set('caseNumber', e.target.value)}
            placeholder="e.g. 2026-0001"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className="block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Person&apos;s name</span>
          <input
            id={`${idPrefix}-person-name`}
            value={values.personName}
            onChange={(e) => set('personName', e.target.value)}
            placeholder="Name"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
      </div>
      <label className="block">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Date (Central)</span>
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={values.date}
          onChange={(e) => set('date', e.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Infraction(s)</span>
        <textarea
          id={`${idPrefix}-infractions`}
          value={values.infractions}
          onChange={(e) => set('infractions', e.target.value)}
          rows={2}
          placeholder="Infraction(s) / charges"
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Officer notes</span>
        <textarea
          id={`${idPrefix}-officer-notes`}
          value={values.officerNotes}
          onChange={(e) => set('officerNotes', e.target.value)}
          rows={6}
          placeholder="Officer notes"
          className={`${fieldClass} min-h-[140px] resize-y`}
        />
      </label>
    </div>
  )
}

function CitationTemplateForm({
  charges,
  hasLinkedGroup,
  onSave,
  onBasket,
}: {
  charges: CitationCharge[]
  hasLinkedGroup: boolean
  onSave: (fields: CitationFields) => Promise<void>
  onBasket: () => void
}) {
  const [values, setValues] = useState<CitationFields>(() => ({
    caseNumber: '',
    personName: '',
    date: centralDateInput(),
    infractions: '',
    officerNotes: '',
  }))
  const [hydrated, setHydrated] = useState(false)
  const [draftState, setDraftState] = useState<DraftState>('idle')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedNote, setSavedNote] = useState('')
  const totals = totalsForCharges(charges)
  const autoInfractions = charges.length ? infractionsFromCharges(charges) : ''
  const displayValues: CitationFields = {
    ...values,
    infractions: values.infractions || autoInfractions,
  }
  const hasContent = !!(
    values.caseNumber.trim() ||
    values.personName.trim() ||
    displayValues.infractions.trim() ||
    values.officerNotes.trim() ||
    charges.length
  )

  // Restore an unfinished auto-saved draft.
  useEffect(() => {
    let alive = true
    loadCitationDraft()
      .then((d) => {
        if (!alive) return
        if (d) setValues(d)
        setHydrated(true)
      })
      .catch(() => {
        if (alive) setHydrated(true)
      })
    return () => {
      alive = false
    }
  }, [])

  // Automatic IndexedDB draft saving while the officer types.
  useEffect(() => {
    if (!hydrated) return
    let cancelled = false
    const timer = window.setTimeout(async () => {
      if (cancelled) return
      const hasDraftContent = !!(
        values.caseNumber.trim() ||
        values.personName.trim() ||
        values.infractions.trim() ||
        values.officerNotes.trim() ||
        autoInfractions.trim() ||
        (values.date && values.date !== centralDateInput())
      )
      if (!hasDraftContent) {
        try {
          await clearCitationDraft()
        } catch {}
        if (!cancelled) setDraftState('idle')
        return
      }
      setDraftState('saving')
      try {
        const draft: CitationFields = {
          ...values,
          infractions: values.infractions || autoInfractions,
        }
        await saveCitationDraft(draft)
        if (!cancelled) setDraftState('saved')
      } catch {
        if (!cancelled) setDraftState('error')
      }
    }, 450)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [hydrated, values, autoInfractions])

  function update(next: CitationFields) {
    setValues(next)
    if (savedNote) setSavedNote('')
    if (error) setError('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    if (!hasContent) {
      setError('Enter citation details or link charges first.')
      return
    }
    setSaving(true)
    setError('')
    setSavedNote('')
    try {
      await onSave({
        caseNumber: values.caseNumber.trim(),
        personName: values.personName.trim(),
        date: values.date,
        infractions: displayValues.infractions.trim(),
        officerNotes: values.officerNotes.trim(),
      })
      setValues({ caseNumber: '', personName: '', date: centralDateInput(), infractions: '', officerNotes: '' })
      setDraftState('idle')
      try {
        await clearCitationDraft()
      } catch {}
      setSavedNote('Citation saved to history.')
    } catch {
      setError('Could not save this citation on this device. Your entry is preserved.')
    } finally {
      setSaving(false)
    }
  }

  const draftLabel =
    draftState === 'saving'
      ? 'Saving draft...'
      : draftState === 'saved'
        ? 'Draft auto-saved'
        : draftState === 'error'
          ? 'Draft auto-save unavailable'
          : hydrated
            ? 'Draft saves automatically'
            : ''

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-bold">New citation</h2>
          <p className="text-[11px] text-slate-500">Five-field template · saved offline in IndexedDB</p>
        </div>
        {draftLabel && (
          <span role="status" className={`text-right text-[10.5px] ${draftState === 'error' ? 'text-red-300' : 'text-slate-500'}`}>
            {draftLabel}
          </span>
        )}
      </div>

      <CitationFieldsInputs values={displayValues} onChange={update} idPrefix="citation" />

      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            {charges.length ? `Linked charges · ${charges.length}` : 'Linked charges · none'}
          </p>
          <button type="button" onClick={onBasket} className="text-[11px] font-semibold text-blue-300 underline">
            {charges.length ? 'Edit in Lookup' : 'Add charges in Lookup'}
          </button>
        </div>
        {charges.length > 0 ? (
          <>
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
            {hasLinkedGroup && (
              <p className="mt-1.5 text-[10.5px] text-slate-500">Saving clears these charges from the citation bar.</p>
            )}
          </>
        ) : (
          <p className="mt-1.5 text-[12px] text-slate-400">
            You can save the five-field citation without charges, or add charges in Lookup first.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">
          {error}
        </p>
      )}
      {savedNote && (
        <p role="status" className="mt-3 rounded-xl border border-blue-500/40 bg-blue-600/10 p-2 text-sm text-blue-200">
          {savedNote}
        </p>
      )}

      <button
        type="submit"
        disabled={saving || !hasContent}
        className="mt-3 w-full rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
      >
        {saving ? 'Saving...' : 'Save Citation'}
      </button>
    </form>
  )
}

function CitationEditForm({
  record,
  onCancel,
  onSave,
}: {
  record: CitationRecord
  onCancel: () => void
  onSave: (fields: CitationFields) => Promise<void>
}) {
  const [values, setValues] = useState<CitationFields>({
    caseNumber: record.caseNumber,
    personName: record.personName,
    date: record.date,
    infractions: record.infractions,
    officerNotes: record.officerNotes,
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await onSave({
        caseNumber: values.caseNumber.trim(),
        personName: values.personName.trim(),
        date: values.date,
        infractions: values.infractions.trim(),
        officerNotes: values.officerNotes.trim(),
      })
    } catch {
      setSaving(false)
      setError('Could not save changes on this device. Try again.')
    }
  }

  return (
    <form onSubmit={submit} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-2">
        <h2 className="text-[15px] font-bold">Edit citation</h2>
        <p className="text-[11px] text-slate-500">Changes are added to the edit history.</p>
      </div>
      <CitationFieldsInputs values={values} onChange={setValues} idPrefix="edit-citation" />
      {record.charges.length > 0 && (
        <p className="mt-3 text-[11px] text-slate-500">
          Linked charges and totals are preserved from the original citation.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-semibold text-slate-100 disabled:opacity-50"
        >
          Cancel edit
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}

function CitationDetail({
  record,
  onBack,
  onEdit,
  onDelete,
}: {
  record: CitationRecord
  onBack: () => void
  onEdit: () => void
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
    ['Case number', record.caseNumber],
    ["Person's name", record.personName],
    ['Date', record.date],
  ]

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200"
        >
          Back to citations
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1.5 text-xs font-semibold text-slate-200"
          >
            Edit citation
          </button>
          <button
            type="button"
            onClick={() => void shareOrCopy()}
            className="rounded-full border border-blue-500/50 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-200"
          >
            Share / copy summary
          </button>
        </div>
      </div>
      {shareNote && <p className="text-[11px] text-slate-500">{shareNote}</p>}

      <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Saved citation</p>
        <h2 className="mt-0.5 text-lg font-bold leading-snug">{citationLabel(record)}</h2>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Created {formatTimestamp(record.createdAt)}
          {record.updatedAt ? ` · Last edited ${formatTimestamp(record.updatedAt)}` : ''}
        </p>

        <dl className="mt-3 space-y-1.5 text-sm">
          {meta.filter(([, v]) => v && v.trim()).map(([label, value]) => (
            <div key={label} className="flex gap-2">
              <dt className="w-28 shrink-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
              <dd className="min-w-0 break-words text-slate-300">{value}</dd>
            </div>
          ))}
        </dl>

        {!!record.infractions.trim() && (
          <div className="mt-3 rounded-xl bg-slate-800/70 p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Infraction(s)</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-slate-300">{record.infractions}</p>
          </div>
        )}

        {!!record.officerNotes.trim() && (
          <div className="mt-3 rounded-xl bg-slate-800/70 p-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Officer notes</p>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{record.officerNotes}</p>
          </div>
        )}

        <p className="mt-4 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Linked charges · {record.charges.length}
        </p>
        {record.charges.length ? (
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
        ) : (
          <p className="mt-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 text-sm text-slate-400">
            No charges linked to this citation.
          </p>
        )}

        {record.charges.length > 0 && (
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
        )}

        <div className="mt-4 border-t border-slate-800 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Edit history · {record.history.length}
          </p>
          {record.history.length ? (
            <ul className="mt-1.5 space-y-2">
              {record.history.map((h, i) => (
                <li key={`${h.editedAt}-${i}`} className="rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 text-[12px]">
                  <p className="text-slate-400">{formatTimestamp(h.editedAt)}</p>
                  <ul className="mt-1 space-y-1 text-slate-300">
                    {h.changes.map((c, j) => (
                      <li key={`${c.field}-${j}`}>
                        <span className="font-semibold">{FIELD_LABELS[c.field] ?? c.field}:</span>{' '}
                        <span className="text-slate-500">{c.from || '(blank)'}</span> → {c.to || '(blank)'}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[12px] text-slate-500">No edits yet.</p>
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

export function CitationsPanel({
  records,
  loaded,
  storageError,
  selectedId,
  charges,
  hasLinkedGroup,
  onSave,
  onBasket,
  onSelect,
  onBack,
  onUpdate,
  onDelete,
}: {
  records: CitationRecord[]
  loaded: boolean
  storageError: boolean
  selectedId: string | null
  charges: CitationCharge[]
  hasLinkedGroup: boolean
  onSave: (fields: CitationFields) => Promise<void>
  onBasket: () => void
  onSelect: (id: string | null) => void
  onBack: () => void
  onUpdate: (id: string, fields: CitationFields) => Promise<void>
  onDelete: (id: string) => Promise<void>
}) {
  const [query, setQuery] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const selected = selectedId ? records.find((r) => r.id === selectedId) ?? null : null

  if (selected && editingId === selected.id) {
    return (
      <CitationEditForm
        record={selected}
        onCancel={() => setEditingId(null)}
        onSave={async (fields) => {
          await onUpdate(selected.id, fields)
          setEditingId(null)
        }}
      />
    )
  }

  if (selected) {
    return (
      <CitationDetail
        record={selected}
        onBack={onBack}
        onEdit={() => setEditingId(selected.id)}
        onDelete={onDelete}
      />
    )
  }

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const filtered = terms.length
    ? records.filter((r) => {
        const hay = [
          r.caseNumber,
          r.personName,
          r.date,
          r.infractions,
          r.officerNotes,
          ...r.charges.map((c) => `${c.title} ${chargeCodeLabel(c)} ${c.fine}`),
        ]
          .join(' ')
          .toLowerCase()
        return terms.every((t) => hay.includes(t))
      })
    : records
  const countLabel = terms.length ? `${filtered.length} of ${records.length}` : `${records.length} saved`

  return (
    <div className="space-y-4">
      <CitationTemplateForm
        charges={charges}
        hasLinkedGroup={hasLinkedGroup}
        onSave={onSave}
        onBasket={onBasket}
      />

      <div className="border-t border-slate-800 pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-bold">Citation history</h2>
          <span className="text-[11px] text-slate-500">{countLabel}</span>
        </div>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
          Search saved citations by name, case number, date or infraction. Stored on this device only.
        </p>

        {records.length > 0 && (
          <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/80 px-3">
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 fill-none stroke-slate-400 stroke-2">
              <circle cx="10.5" cy="10.5" r="7" />
              <path d="M16 16l5 5" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, case number, date or infraction"
              aria-label="Search citation history"
              className="h-10 min-w-0 grow bg-transparent text-[16px] outline-none placeholder:text-slate-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear citation search"
                className="text-slate-400"
              >
                ✕
              </button>
            )}
          </div>
        )}

        {storageError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200">
            Saved citations are unavailable on this device.
          </p>
        )}

        {!loaded && !storageError && (
          <p className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
            Loading saved citations...
          </p>
        )}

        {loaded && !records.length && !storageError && (
          <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-sm font-semibold text-slate-300">No saved citations yet.</p>
            <p className="mt-1 text-sm text-slate-400">
              Fill in the five-field template above and tap Save Citation.
            </p>
          </div>
        )}

        {loaded && !!records.length && !filtered.length && (
          <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-sm font-semibold text-slate-300">No citations match your search.</p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200"
            >
              Clear search
            </button>
          </div>
        )}

        {!!filtered.length && (
          <ul className="mt-3 space-y-3">
            {filtered.map((r) => {
              const t = totalsForCharges(r.charges)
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
                        <p className="text-[11px] text-slate-500">{r.date || 'No date'}</p>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-bold text-slate-100">{totalDisplay(t.total)}</span>
                    </div>
                    {r.personName && <p className="mt-1.5 truncate text-sm text-slate-300">{r.personName}</p>}
                    {r.infractions && (
                      <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12px] text-slate-400">{r.infractions}</p>
                    )}
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                      {r.charges.length > 0 && <span>{r.charges.length} {r.charges.length === 1 ? 'charge' : 'charges'}</span>}
                      {t.appear > 0 && <span>· {t.appear} M/A</span>}
                      {t.hard && <span className="font-semibold text-red-300">· Must appear</span>}
                      {r.history.length > 0 && <span>· Edited {r.history.length}×</span>}
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

export function CitationStorageSettings({
  recordCount,
  loaded,
  storageError,
  lastExportAt,
  persistState,
  onRecordsImported,
  onExported,
}: {
  recordCount: number
  loaded: boolean
  storageError: boolean
  lastExportAt: string
  persistState: string
  onRecordsImported: (rows: CitationRecord[]) => void
  onExported: (iso: string) => void
}) {
  const [exportOpen, setExportOpen] = useState(false)
  const [exportPassword, setExportPassword] = useState('')
  const [exporting, setExporting] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPassword, setImportPassword] = useState('')
  const [importing, setImporting] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const persistLabel =
    persistState === 'granted'
      ? 'Granted'
      : persistState === 'denied'
        ? 'Not granted'
        : persistState === 'unsupported'
          ? 'Not supported'
          : 'Requesting...'

  async function exportBackup(e: FormEvent) {
    e.preventDefault()
    if (exporting) return
    setError('')
    setStatus('')
    if (exportPassword.length < CITATIONS_BACKUP_MIN_PASSWORD) {
      setError(`Backup password must be at least ${CITATIONS_BACKUP_MIN_PASSWORD} characters.`)
      return
    }
    setExporting(true)
    try {
      const rows = await listCitationRecords()
      const exportedAt = new Date().toISOString()
      const { fileName, content } = await encryptCitationsBackup(rows, APP_ENV, exportPassword, exportedAt)
      const result = await saveBackupFile(content, fileName)
      if (result === 'cancelled') {
        setStatus('Export cancelled.')
        return
      }
      onExported(exportedAt)
      setExportOpen(false)
      setExportPassword('')
      setStatus(
        result === 'shared'
          ? `Shared ${rows.length} citation${rows.length === 1 ? '' : 's'} as ${fileName}.`
          : `Exported ${rows.length} citation${rows.length === 1 ? '' : 's'} to ${fileName}.`,
      )
    } catch (err) {
      setError((err as Error)?.message || 'Could not export citations.')
    } finally {
      setExporting(false)
    }
  }

  async function importBackup(e: FormEvent) {
    e.preventDefault()
    if (importing || !importFile) return
    setError('')
    setStatus('')
    if (!importPassword) {
      setError('Enter the backup password.')
      return
    }
    setImporting(true)
    try {
      const text = await importFile.text()
      const backup = await decryptCitationsBackup(text, importPassword)
      const result = await importCitationRecords(backup.records)
      const rows = await listCitationRecords()
      onRecordsImported(rows)
      setImportFile(null)
      setImportPassword('')
      if (inputRef.current) inputRef.current.value = ''
      setStatus(
        result.added || result.updated
          ? `Imported ${result.added} new and updated ${result.updated} citation${result.added + result.updated === 1 ? '' : 's'}.`
          : 'Backup contained no citations. Existing records were unchanged.',
      )
    } catch (err) {
      setError((err as Error)?.message || 'Could not import backup. Existing citations were not changed.')
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="mt-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Citation storage</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Saved citations</span>
            <span className="font-mono text-slate-100">{storageError ? 'Unavailable' : loaded ? recordCount : 'Loading...'}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Persistent storage</span>
            <span className="text-slate-300">{persistLabel}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Last export</span>
            <span className="text-slate-300">{lastExportAt ? formatTimestamp(lastExportAt) : 'Never'}</span>
          </div>
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={exporting || importing}
            onClick={() => {
              setError('')
              setStatus('')
              setImportFile(null)
              setExportOpen(true)
            }}
            className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            Export Citations
          </button>
          <button
            type="button"
            disabled={exporting || importing}
            onClick={() => {
              setError('')
              setStatus('')
              setExportOpen(false)
              inputRef.current?.click()
            }}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-sm font-semibold text-slate-100 disabled:opacity-50"
          >
            Import Citations
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".ksa-backup,.json,application/json,application/octet-stream,*/*"
          aria-label="Choose citations backup file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null
            setError('')
            setStatus('')
            setExportOpen(false)
            setImportFile(f)
            setImportPassword('')
          }}
        />

        {exportOpen && (
          <form onSubmit={exportBackup} className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                Backup password (min {CITATIONS_BACKUP_MIN_PASSWORD} characters)
              </span>
              <input
                id="citation-export-password"
                type="password"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                autoComplete="new-password"
                className={fieldClass}
              />
            </label>
            <p className="mt-2 text-[11px] leading-snug text-slate-500">
              The backup is encrypted on this device (AES-GCM, PBKDF2). Keep the password safe; it cannot be recovered.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setExportOpen(false)
                  setExportPassword('')
                  setError('')
                }}
                disabled={exporting}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={exporting}
                className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {exporting ? 'Encrypting...' : 'Encrypt & export'}
              </button>
            </div>
          </form>
        )}

        {importFile && (
          <form onSubmit={importBackup} className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Selected backup</p>
            <p className="mt-0.5 break-all text-sm text-slate-300">{importFile.name}</p>
            <label className="mt-2 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Backup password</span>
              <input
                id="citation-import-password"
                type="password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                autoComplete="current-password"
                className={fieldClass}
              />
            </label>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportFile(null)
                  setImportPassword('')
                  setError('')
                  if (inputRef.current) inputRef.current.value = ''
                }}
                disabled={importing}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={importing}
                className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {importing ? 'Importing...' : 'Decrypt & import'}
              </button>
            </div>
          </form>
        )}

        <p className="mt-3 text-[11px] leading-snug text-slate-500">
          Export creates one dated, password-encrypted backup of all saved citations. On iPhone, Export Citations opens the
          share sheet: choose <b>Save to Files</b> → <b>On My iPhone</b> → <b>Citations</b>. To restore on this or a future
          iPhone, tap Import Citations and choose the backup from that folder.
        </p>

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">
            {error}
          </p>
        )}
        {status && (
          <p role="status" className="mt-3 rounded-xl border border-blue-500/40 bg-blue-600/10 p-2 text-sm text-blue-200">
            {status}
          </p>
        )}
      </div>
    </div>
  )
}
