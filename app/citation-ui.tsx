'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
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
  totalsForCharges,
  type CitationCharge,
  type CitationFields,
  type CitationRecord,
} from '../lib/citations'
import { caseNumberPlaceholderForYear } from '../lib/calendar-year.mjs'
import { useLocalCalendarYear } from '../lib/use-local-calendar-year'
import {
  CITATIONS_BACKUP_MIN_PASSWORD,
  decryptCitationsBackup,
  encryptCitationsBackup,
  saveBackupFile,
} from '../lib/citations-backup'
import { importCitationRecords, listCitationRecords } from '../lib/citations'
import { collectPersonalExtras, restorePersonalExtras } from '../lib/personal-backup'
import { COURT_COST } from '../lib/types'
import { enrichChargesText } from '../lib/citation-statutes'
import { formatMonthDayYear, formatTime12 } from '../lib/dates'
import { appointmentTypeLabel, listAppointments, type CourtAppointment } from '../lib/calendar'
import { FirstUseNotice, NOTICE_KEYS, CITATION_WARNING, ExportNotice } from './feature-notice'

const fieldClass = 'cit-field'

const FIELD_LABELS: Record<keyof CitationFields, string> = {
  caseNumber: 'Case number',
  personName: "Person's name",
  date: 'Incident Date',
  infractions: 'Charges',
  officerNotes: 'Officer notes',
}

type DraftState = 'idle' | 'saving' | 'saved' | 'error'
type CitationView = 'new' | 'history'
type DateFilter = 'all' | '7d' | '30d' | 'year'

const DATE_FILTERS: Array<{ id: DateFilter; label: string }> = [
  { id: 'all', label: 'All dates' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'year', label: 'This year' },
]

const SWIPE_DELETE_WIDTH = 88

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-icon">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 20 20" strokeLinecap="round" />
    </svg>
  )
}

function FilterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-icon">
      <path d="M4 7h16M7 12h10M10 17h4" strokeLinecap="round" />
    </svg>
  )
}

function ChevronRightIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-chevron">
      <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ChevronLeftIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-chevron">
      <path d="m15 5-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-icon">
      <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  )
}

function DocumentIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-doc-svg">
      <path d="M7 3.75h6.4L17.75 8v11.25a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.75a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
      <path d="M13.25 4v4.25h4.25M9 12h6M9 15.5h4.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="cit-shield-svg">
      <path d="M12 3.2 19 6v5.25c0 4.35-2.85 7.6-7 9.55-4.15-1.95-7-5.2-7-9.55V6l7-2.8Z" strokeLinejoin="round" />
      <path d="m8.7 12.1 2.15 2.15 4.45-4.45" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function parseYmd(value: string): Date | null {
  const m = (value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return Number.isNaN(d.getTime()) ? null : d
}

type RecordDate = { date: Date | null; ymd: string; monthKey: string }

function recordDate(record: Pick<CitationRecord, 'date' | 'createdAt'>): RecordDate {
  const fromField = (record.date ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (fromField) {
    const d = parseYmd(fromField[0])
    if (d) return { date: d, ymd: `${fromField[1]}-${fromField[2]}-${fromField[3]}`, monthKey: `${fromField[1]}-${fromField[2]}` }
  }
  const fromCreated = (record.createdAt ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (fromCreated) {
    const d = parseYmd(fromCreated[0])
    if (d) return { date: d, ymd: `${fromCreated[1]}-${fromCreated[2]}-${fromCreated[3]}`, monthKey: `${fromCreated[1]}-${fromCreated[2]}` }
  }
  return { date: null, ymd: '', monthKey: 'unknown' }
}

function compareCitationsNewestFirst(a: CitationRecord, b: CitationRecord): number {
  const da = recordDate(a)
  const db = recordDate(b)
  if (da.ymd !== db.ymd) {
    if (!da.ymd) return 1
    if (!db.ymd) return -1
    return da.ymd < db.ymd ? 1 : -1
  }
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
}

function monthLabel(monthKey: string): string {
  if (monthKey === 'unknown') return 'Unknown date'
  const [year, month] = monthKey.split('-').map(Number)
  if (!year || !month) return 'Unknown date'
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)))
}

function abbreviatedDate(record: Pick<CitationRecord, 'date' | 'createdAt'>): string {
  const info = recordDate(record)
  if (!info.ymd) return ''
  return formatMonthDayYear(info.ymd)
}

function stripInfractionCode(value: string): string {
  return value.replace(/\s*\((?:K\.S\.A\.|Ord\.)[^)]*\)\s*$/i, '').trim()
}

function cardInfractionText(record: CitationRecord): string {
  const lines = enrichChargesText(record.infractions)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length) return [...new Set(lines)].join(' · ')
  const fallback = enrichChargesText(
    record.charges
      .map((c) => c.title.trim())
      .filter(Boolean)
      .join('\n'),
  )
  return [...new Set(fallback.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))].join(' · ')
}

function recordSearchHaystack(record: CitationRecord): string {
  return [
    record.caseNumber,
    record.personName,
    record.date,
    abbreviatedDate(record),
    formatMonthDayYear(record.date),
    record.infractions,
    enrichChargesText(record.infractions),
    record.officerNotes,
    ...record.charges.map((c) => `${c.title} ${chargeCodeLabel(c)} ${c.fine}`),
  ]
    .join(' ')
    .toLowerCase()
}

function matchesDateFilter(record: CitationRecord, filter: DateFilter, todayYmd: string): boolean {
  if (filter === 'all') return true
  const info = recordDate(record)
  if (!info.date || !info.ymd) return false
  if (filter === 'year') return info.ymd.slice(0, 4) === todayYmd.slice(0, 4)
  const today = parseYmd(todayYmd)
  if (!today) return false
  const diff = Math.round((today.getTime() - info.date.getTime()) / 86400000)
  if (diff < 0) return false
  return filter === '7d' ? diff <= 7 : diff <= 30
}

function matchesInfractionFilter(record: CitationRecord, filter: string): boolean {
  if (!filter || filter === 'all') return true
  const haystack = [record.infractions, ...record.charges.map((c) => c.title)].join('\n').toLowerCase()
  return haystack.includes(filter.toLowerCase())
}

function infractionFilterOptions(records: CitationRecord[]): string[] {
  const out = new Set<string>()
  for (const record of records) {
    for (const line of record.infractions.split(/\r?\n/)) {
      const cleaned = stripInfractionCode(line)
      if (cleaned) out.add(cleaned)
    }
    for (const charge of record.charges) {
      const title = charge.title.trim()
      if (title) out.add(title)
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b))
}

function CitationFieldsInputs({
  values,
  onChange,
  idPrefix,
  chargesLink,
  afterCharges,
}: {
  values: CitationFields
  onChange: (next: CitationFields) => void
  idPrefix: string
  chargesLink?: { label: string; onClick: () => void }
  afterCharges?: ReactNode
}) {
  const set = (key: keyof CitationFields, value: string) => onChange({ ...values, [key]: value })
  const localYear = useLocalCalendarYear()
  const caseNumberPlaceholder = localYear == null ? 'e.g. YYYY-0001' : caseNumberPlaceholderForYear(localYear)
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className="cit-field-label">Case number</span>
          <input
            id={`${idPrefix}-case-number`}
            value={values.caseNumber}
            onChange={(e) => set('caseNumber', e.target.value)}
            placeholder={caseNumberPlaceholder}
            data-case-number-placeholder="local-calendar-year"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className="block min-w-0">
          <span className="cit-field-label">Person&apos;s name</span>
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
      <label className="block min-w-0 overflow-hidden">
        <span className="cit-field-label">Incident Date</span>
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={values.date}
          onChange={(e) => set('date', e.target.value)}
          className={`${fieldClass} cit-date-field`}
        />
      </label>
      <div>
        <label className="block min-w-0">
          <span className="cit-field-label">Charges</span>
          <textarea
            id={`${idPrefix}-infractions`}
            value={values.infractions}
            onChange={(e) => set('infractions', e.target.value)}
            rows={2}
            placeholder="Charges"
            className={`${fieldClass} cit-textarea`}
            onBlur={() => {
              const enriched = enrichChargesText(values.infractions)
              if (enriched !== values.infractions) onChange({ ...values, infractions: enriched })
            }}
          />
        </label>
        {chargesLink && (
          <div className="mt-1.5 flex justify-end">
            <button type="button" onClick={chargesLink.onClick} className="cit-link-btn" data-edit-charges-link>
              {chargesLink.label}
            </button>
          </div>
        )}
      </div>
      {afterCharges}
      <label className="block min-w-0">
        <span className="cit-field-label">Officer notes</span>
        <textarea
          id={`${idPrefix}-officer-notes`}
          value={values.officerNotes}
          onChange={(e) => set('officerNotes', e.target.value)}
          rows={6}
          placeholder="Officer notes"
          className={`${fieldClass} cit-textarea min-h-[140px] resize-y`}
        />
      </label>
    </div>
  )
}

function CitationTemplateForm({
  charges,
  courtCost,
  onSave,
  onBasket,
  onViewHistory,
  temporaryMode = false,
}: {
  charges: CitationCharge[]
  courtCost: number
  onSave: (fields: CitationFields) => Promise<void>
  onBasket: () => void
  onViewHistory?: () => void
  temporaryMode?: boolean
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

  // Restore an unfinished auto-saved draft (skipped in shared temporary mode).
  useEffect(() => {
    let alive = true
    if (temporaryMode) { setHydrated(true); return () => { alive = false } }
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
    if (temporaryMode) { setDraftState('idle'); return }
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
  }, [hydrated, values, autoInfractions, temporaryMode])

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
      if (!temporaryMode) {
        try {
          await clearCitationDraft()
        } catch {}
      }
      setSavedNote(temporaryMode ? 'Citation saved to temporary session history only.' : 'Citation saved to history.')
    } catch {
      setError('Could not save this citation on this device. Your entry is preserved.')
    } finally {
      setSaving(false)
    }
  }

  const draftLabel =
    temporaryMode
      ? 'Temporary session — draft not saved'
      : draftState === 'saving'
      ? 'Saving draft...'
      : draftState === 'saved'
        ? 'Draft auto-saved'
        : draftState === 'error'
          ? 'Draft auto-save unavailable'
          : hydrated
            ? 'Draft saves automatically'
            : ''

  return (
    <form onSubmit={submit} className="cit-panel-card">
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 className="cit-form-title">New Citation</h2>
        {draftLabel && (
          <span role="status" className={`cit-draft-status${draftState === 'error' ? ' cit-draft-error' : ''}`}>
            {draftLabel}
          </span>
        )}
      </div>

      <CitationFieldsInputs
        values={displayValues}
        onChange={update}
        idPrefix="citation"
        chargesLink={{
          label: charges.length ? 'Edit charges in Lookup' : 'Add charges in Lookup',
          onClick: onBasket,
        }}
        afterCharges={charges.length > 0 ? (() => {
          const totals = totalsForCharges(charges, courtCost)
          return (
            <section className="cit-inline-summary" data-citation-inline-summary aria-label="Linked charges summary">
              <div className="cit-inline-summary-head">
                <span className="cit-inline-summary-title">
                  Linked charges · {charges.length}/4
                </span>
                <span className="cit-inline-summary-total" data-inline-total>
                  {totals.total === 0 ? 'Reference' : `$${totals.total.toFixed(2)}`}
                </span>
              </div>
              <p className="cit-inline-summary-meta">
                Fines ${totals.sum.toFixed(2)}
                {totals.surcharge ? ` + surcharge $${totals.surcharge.toFixed(2)}` : ''}
                {' · '}{totals.court ? `court $${totals.court.toFixed(2)}` : 'no court cost'}
                {totals.appear ? ` · ${totals.appear} must appear` : ''}
                {totals.hard ? ' · must-appear/reference' : ''}
              </p>
              <p className="cit-inline-summary-note">
                Inline summary only — no floating basket appears over this form. Select Edit charges in Lookup to change linked violations.
              </p>
            </section>
          )
        })() : null}
      />

      {error && (
        <p role="alert" className="cit-alert cit-alert-error">
          {error}
        </p>
      )}
      {savedNote && (
        <div role="status" className="cit-alert cit-alert-info">
          <span>{savedNote}</span>
          {onViewHistory && (
            <button type="button" onClick={onViewHistory} className="cit-link-btn">
              View History
            </button>
          )}
        </div>
      )}

      <button type="submit" disabled={saving || !hasContent} className="cit-primary-btn mt-3 w-full">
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
    <form onSubmit={submit} className="cit-panel-card">
      <div className="mb-3">
        <h2 className="cit-form-title">Edit Citation</h2>
        <p className="mt-0.5 text-[.75rem] text-[color:var(--cit-tertiary)]">Changes are added to the edit history.</p>
      </div>
      <CitationFieldsInputs values={values} onChange={setValues} idPrefix="edit-citation" />
      {record.charges.length > 0 && (
        <p className="mt-3 text-[.75rem] text-[color:var(--cit-tertiary)]">
          Linked charges and totals are preserved from the original citation.
        </p>
      )}
      {error && (
        <p role="alert" className="cit-alert cit-alert-error">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onCancel} disabled={saving} className="cit-secondary-btn flex-1">
          Cancel edit
        </button>
        <button type="submit" disabled={saving} className="cit-primary-btn flex-1">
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
  onAddToCalendar,
  onOpenAppointment,
  courtCost = COURT_COST,
}: {
  record: CitationRecord
  onBack: () => void
  onEdit: () => void
  onDelete: (id: string) => Promise<void>
  onAddToCalendar?: () => void
  onOpenAppointment?: (appointmentId: string) => void
  courtCost?: number
}) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const [shareNote, setShareNote] = useState('')
  const [linkedAppointments, setLinkedAppointments] = useState<CourtAppointment[]>([])

  useEffect(() => {
    let alive = true
    const load = () => {
      void listAppointments()
        .then((rows) => { if (alive) setLinkedAppointments(rows.filter((a) => a.citationIds.includes(record.id) && a.status !== 'cancelled')) })
        .catch(() => { if (alive) setLinkedAppointments([]) })
    }
    load()
    const onChange = () => load()
    const onVisible = () => { if (!document.hidden) load() }
    window.addEventListener('ksa-calendar-changed', onChange)
    document.addEventListener('visibilitychange', onVisible)
    return () => { alive = false; window.removeEventListener('ksa-calendar-changed', onChange); document.removeEventListener('visibilitychange', onVisible) }
  }, [record.id])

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
    const text = citationSummary(record, courtCost)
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
    ['Incident Date', record.date ? formatMonthDayYear(record.date) : ''],
  ]
  const chargesText = enrichChargesText(record.infractions) || (record.charges.length ? infractionsFromCharges(record.charges) : '')

  return (
    <div className="cit-detail">
      <div className="cit-detail-nav">
        <button type="button" onClick={onBack} className="cit-back-btn" aria-label="Back to Citation History">
          <ChevronLeftIcon />
          <span>History</span>
        </button>
        <div className="cit-detail-actions">
          {onAddToCalendar && (
            <button type="button" onClick={onAddToCalendar} className="cit-pill-btn" aria-label="Add court appearance for this citation">
              Court date
            </button>
          )}
          <button type="button" onClick={onEdit} className="cit-pill-btn">
            Edit citation
          </button>
          <button
            type="button"
            onClick={() => void shareOrCopy()}
            className="cit-pill-btn cit-pill-primary"
            aria-label="Share / copy summary"
          >
            Share
          </button>
        </div>
      </div>
      {shareNote && <p className="cit-share-note">{shareNote}</p>}

      <article className="cit-detail-card">
        <div className="cit-detail-head">
          <span className="cit-doc-icon cit-doc-icon-lg">
            <DocumentIcon />
          </span>
          <div className="min-w-0">
            <p className="cit-eyebrow">Saved citation</p>
            <h2 className="cit-detail-title">{citationLabel(record)}</h2>
            <p className="cit-detail-meta">
              Created {formatTimestamp(record.createdAt)}
              {record.updatedAt ? ` · Last edited ${formatTimestamp(record.updatedAt)}` : ''}
            </p>
          </div>
        </div>

        <dl className="cit-detail-grid">
          {meta
            .filter(([, v]) => v && v.trim())
            .map(([label, value]) => (
              <div key={label} className="cit-detail-row">
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
        </dl>

        {!!chargesText && (
          <div className="cit-detail-block">
            <p className="cit-detail-block-label">Charges</p>
            <p className="cit-detail-body whitespace-pre-wrap">{chargesText}</p>
          </div>
        )}

        {!!record.officerNotes.trim() && (
          <div className="cit-detail-block">
            <p className="cit-detail-block-label">Officer notes</p>
            <p className="cit-detail-body whitespace-pre-wrap">{record.officerNotes}</p>
          </div>
        )}

        {linkedAppointments.length > 0 && (
          <div className="cit-detail-block" data-linked-appointments>
            <p className="cit-detail-block-label">Linked court appearances</p>
            <ul className="mt-1 space-y-2">
              {linkedAppointments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--cit-border)] p-2 text-[.82rem]">
                  <span>
                    <b>{formatMonthDayYear(a.date)}</b>{a.startTime ? ' at ' + formatTime12(a.startTime) : ''} · {appointmentTypeLabel(a.type, a.customType)}{a.courthouse ? ' · ' + a.courthouse : ''}
                  </span>
                  {onOpenAppointment && <button type="button" className="cit-link-btn" onClick={() => onOpenAppointment(a.id)}>View court appearance</button>}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[.75rem] text-[color:var(--cit-tertiary)]">Selecting Court date still lets you intentionally schedule an additional appearance.</p>
          </div>
        )}

        <div className="cit-detail-history">
          <p className="cit-section-title">Edit history · {record.history.length}</p>
          {record.history.length ? (
            <ul className="mt-2 space-y-2">
              {record.history.map((h, i) => (
                <li key={`${h.editedAt}-${i}`} className="cit-history-entry">
                  <p className="text-[color:var(--cit-tertiary)]">{formatTimestamp(h.editedAt)}</p>
                  <ul className="mt-1 space-y-1 text-[color:var(--cit-text)]">
                    {h.changes.map((c, j) => (
                      <li key={`${c.field}-${j}`}>
                        <span className="font-semibold">{FIELD_LABELS[c.field] ?? c.field}:</span>{' '}
                        <span className="text-[color:var(--cit-tertiary)]">{c.field === 'date' ? (c.from ? formatMonthDayYear(c.from) : '(blank)') : (c.from || '(blank)')}</span> → {c.field === 'date' ? (c.to ? formatMonthDayYear(c.to) : '(blank)') : (c.to || '(blank)')}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[.78rem] text-[color:var(--cit-tertiary)]">No edits yet.</p>
          )}
        </div>

        {error && (
          <p role="alert" className="cit-alert cit-alert-error">
            {error}
          </p>
        )}

        <div className="cit-detail-delete">
          {!confirming ? (
            <button type="button" onClick={() => setConfirming(true)} className="cit-danger-ghost-btn w-full">
              Delete citation
            </button>
          ) : (
            <div className="cit-danger-confirm">
              <p className="text-[.82rem] font-semibold text-[color:var(--cit-danger-text)]">
                Delete this citation? This cannot be undone.
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  disabled={deleting}
                  className="cit-secondary-btn flex-1"
                >
                  Keep citation
                </button>
                <button type="button" onClick={() => void remove()} disabled={deleting} className="cit-danger-btn flex-1">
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
  onSave,
  onBasket,
  onSelect,
  onBack,
  onUpdate,
  onDelete,
  courtCost = COURT_COST,
  newCitationRequest = 0,
  onAddToCalendar,
  onOpenAppointment,
  temporaryMode = false,
}: {
  records: CitationRecord[]
  loaded: boolean
  storageError: boolean
  selectedId: string | null
  charges: CitationCharge[]
  onSave: (fields: CitationFields) => Promise<void>
  onBasket: () => void
  onSelect: (id: string | null) => void
  onBack: () => void
  onUpdate: (id: string, fields: CitationFields) => Promise<void>
  onDelete: (id: string) => Promise<void>
  courtCost?: number
  newCitationRequest?: number
  onAddToCalendar?: (citationId: string) => void
  onOpenAppointment?: (appointmentId: string) => void
  temporaryMode?: boolean
}) {
  const [view, setView] = useState<CitationView>('new')
  const [query, setQuery] = useState('')
  const [dateFilter, setDateFilter] = useState<DateFilter>('all')
  const [infractionFilter, setInfractionFilter] = useState('all')
  const [filterOpen, setFilterOpen] = useState(false)
  const [pendingDate, setPendingDate] = useState<DateFilter>('all')
  const [pendingInfraction, setPendingInfraction] = useState('all')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null)
  const [swipeDrag, setSwipeDrag] = useState<{ id: string; dx: number } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<CitationRecord | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const dragRef = useRef<{ id: string; x: number; base: number; dx: number; moved: boolean } | null>(null)
  const movedRef = useRef(false)
  const historyScrollRef = useRef(0)
  const restoreScrollRef = useRef<number | null>(null)
  const selectedRef = useRef(selectedId)
  const requestRef = useRef(newCitationRequest)

  const selected = selectedId ? records.find((r) => r.id === selectedId) ?? null : null

  const infractionOptions = useMemo(() => infractionFilterOptions(records), [records])

  useEffect(() => {
    if (newCitationRequest !== requestRef.current) {
      requestRef.current = newCitationRequest
      setView('new')
      setOpenSwipeId(null)
      setConfirmDelete(null)
    }
  }, [newCitationRequest])

  useEffect(() => {
    const previous = selectedRef.current
    selectedRef.current = selectedId
    if (selectedId) {
      setEditingId(null)
      setOpenSwipeId(null)
      const id = window.requestAnimationFrame(() => window.scrollTo(0, 0))
      return () => window.cancelAnimationFrame(id)
    }
    if (previous && view === 'history' && restoreScrollRef.current !== null) {
      const target = restoreScrollRef.current
      restoreScrollRef.current = null
      let second = 0
      const first = window.requestAnimationFrame(() => {
        second = window.requestAnimationFrame(() => window.scrollTo(0, target))
      })
      return () => {
        window.cancelAnimationFrame(first)
        window.cancelAnimationFrame(second)
      }
    }
  }, [selectedId, view])

  useEffect(() => {
    if (!filterOpen && !confirmDelete) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (deleting) return
      setFilterOpen(false)
      setConfirmDelete(null)
      setDeleteError('')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [filterOpen, confirmDelete, deleting])

  if (selected && editingId === selected.id) {
    return (
      <div className="cit-panel">
        <CitationEditForm
          record={selected}
          onCancel={() => setEditingId(null)}
          onSave={async (fields) => {
            await onUpdate(selected.id, fields)
            setEditingId(null)
          }}
        />
      </div>
    )
  }

  if (selected) {
    return (
      <div className="cit-panel">
        <CitationDetail
          record={selected}
          onBack={() => {
            if (view === 'history') restoreScrollRef.current = historyScrollRef.current
            onBack()
          }}
          onEdit={() => setEditingId(selected.id)}
          onAddToCalendar={onAddToCalendar ? () => onAddToCalendar(selected.id) : undefined}
          onOpenAppointment={onOpenAppointment}
          courtCost={courtCost}
          onDelete={async (id) => {
            restoreScrollRef.current = null
            await onDelete(id)
          }}
        />
      </div>
    )
  }

  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const todayYmd = centralDateInput()
  const filtered = records.filter((record) => {
    if (!matchesDateFilter(record, dateFilter, todayYmd)) return false
    if (!matchesInfractionFilter(record, infractionFilter)) return false
    if (!terms.length) return true
    const haystack = recordSearchHaystack(record)
    return terms.every((term) => haystack.includes(term))
  })
  const sorted = [...filtered].sort(compareCitationsNewestFirst)
  const groups: Array<{ key: string; label: string; items: CitationRecord[] }> = []
  for (const record of sorted) {
    const key = recordDate(record).monthKey
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(record)
    else groups.push({ key, label: monthLabel(key), items: [record] })
  }
  groups.sort((a, b) => {
    if (a.key === b.key) return 0
    if (a.key === 'unknown') return 1
    if (b.key === 'unknown') return -1
    return a.key < b.key ? 1 : -1
  })

  const activeFilterCount = (dateFilter !== 'all' ? 1 : 0) + (infractionFilter !== 'all' ? 1 : 0)
  const dateFilterLabel = DATE_FILTERS.find((f) => f.id === dateFilter)?.label ?? 'All dates'
  const clearSearchAndFilters = () => {
    setQuery('')
    setDateFilter('all')
    setInfractionFilter('all')
  }
  const openFilters = () => {
    setPendingDate(dateFilter)
    setPendingInfraction(infractionFilter)
    setFilterOpen(true)
  }
  const cardOffset = (id: string) => {
    if (swipeDrag?.id === id) return swipeDrag.dx
    if (openSwipeId === id) return -SWIPE_DELETE_WIDTH
    return 0
  }
  const startSwipe = (record: CitationRecord, clientX: number) => {
    if (confirmDelete || filterOpen) return
    movedRef.current = false
    dragRef.current = {
      id: record.id,
      x: clientX,
      base: openSwipeId === record.id ? -SWIPE_DELETE_WIDTH : 0,
      dx: openSwipeId === record.id ? -SWIPE_DELETE_WIDTH : 0,
      moved: false,
    }
  }
  const moveSwipe = (record: CitationRecord, clientX: number) => {
    const d = dragRef.current
    if (!d || d.id !== record.id) return
    const delta = clientX - d.x
    if (Math.abs(delta) > 5) d.moved = true
    const dx = Math.max(-SWIPE_DELETE_WIDTH, Math.min(0, d.base + delta))
    d.dx = dx
    if (d.moved) {
      movedRef.current = true
      setSwipeDrag({ id: record.id, dx })
    }
  }
  const endSwipe = (record: CitationRecord) => {
    const d = dragRef.current
    if (!d || d.id !== record.id) return
    dragRef.current = null
    setSwipeDrag(null)
    if (!d.moved) return
    setOpenSwipeId(d.dx <= -SWIPE_DELETE_WIDTH / 2 ? record.id : null)
  }
  const openDetail = (record: CitationRecord) => {
    if (movedRef.current) {
      movedRef.current = false
      return
    }
    if (openSwipeId === record.id) {
      setOpenSwipeId(null)
      return
    }
    setOpenSwipeId(null)
    historyScrollRef.current = window.scrollY
    onSelect(record.id)
  }
  const cancelSwipeDelete = () => {
    if (deleting) return
    setConfirmDelete(null)
    setDeleteError('')
  }
  const confirmSwipeDelete = async () => {
    if (!confirmDelete || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await onDelete(confirmDelete.id)
      if (openSwipeId === confirmDelete.id) setOpenSwipeId(null)
      setConfirmDelete(null)
    } catch {
      setDeleteError('Could not delete this citation. Try again.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="cit-panel">
      <FirstUseNotice storageKey={NOTICE_KEYS.citations} dataKind="citations" title="Citation confidentiality" message={CITATION_WARNING} policyKey="acceptable_use_policy" />
      <div className="cit-segmented" role="tablist" aria-label="Citations sections">
        <button
          type="button"
          id="cit-tab-new"
          role="tab"
          aria-selected={view === 'new'}
          aria-controls="cit-panel-new"
          className="cit-segment-btn"
          onClick={() => setView('new')}
        >
          New Citation
        </button>
        <button
          type="button"
          id="cit-tab-history"
          role="tab"
          aria-selected={view === 'history'}
          aria-controls="cit-panel-history"
          className="cit-segment-btn"
          onClick={() => {
            setOpenSwipeId(null)
            setView('history')
          }}
        >
          History
        </button>
      </div>

      <div id="cit-panel-new" role="tabpanel" aria-labelledby="cit-tab-new" hidden={view !== 'new'}>
        <CitationTemplateForm
          key={temporaryMode ? 'temporary-session-form' : 'persistent-form'}
          charges={charges}
          courtCost={courtCost}
          onSave={onSave}
          onBasket={onBasket}
          onViewHistory={() => setView('history')}
          temporaryMode={temporaryMode}
        />
      </div>

      <div id="cit-panel-history" role="tabpanel" aria-labelledby="cit-tab-history" hidden={view !== 'history'}>
        {temporaryMode && <p className="cit-alert cit-alert-info" role="status" data-cit-temporary-notice><b>Temporary shared-computer session:</b> citations shown here are in memory only for this tab session and are not saved to this device. Existing stored citations remain untouched and hidden.</p>}
        <div className="cit-history-head">
          <h2 className="cit-history-title">Citation History</h2>
          <span className="cit-history-count">{records.length} saved</span>
        </div>

        <div className="cit-search-shell">
          <SearchIcon />
          <div className="cit-search-input-wrap">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search citations."
              aria-label="Search citation history"
              className="cit-search-input"
              autoComplete="off"
              enterKeyHint="search"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear citation search"
                className="cit-search-clear"
              >
                <CloseIcon />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={openFilters}
            className="cit-filter-btn"
            aria-label="Filter citations"
            aria-expanded={filterOpen}
            aria-haspopup="dialog"
          >
            <FilterIcon />
            {activeFilterCount > 0 && <span className="cit-filter-badge">{activeFilterCount}</span>}
          </button>
        </div>

        {activeFilterCount > 0 && (
          <div className="cit-active-filters">
            <span>
              {dateFilter !== 'all' ? dateFilterLabel : ''}
              {dateFilter !== 'all' && infractionFilter !== 'all' ? ' · ' : ''}
              {infractionFilter !== 'all' ? infractionFilter : ''}
            </span>
            <button type="button" onClick={clearSearchAndFilters} className="cit-link-btn">
              Clear filters
            </button>
          </div>
        )}

        {storageError && (
          <p role="alert" className="cit-alert cit-alert-error">
            Saved citations are unavailable on this device.
          </p>
        )}

        {!loaded && !storageError && <p className="cit-empty-card">Loading saved citations...</p>}

        {loaded && !records.length && !storageError && (
          <div className="cit-empty-card cit-empty-state">
            <span className="cit-doc-icon">
              <DocumentIcon />
            </span>
            <p className="cit-empty-title">No saved citations yet.</p>
            <p className="cit-empty-text">Saved citations will appear here.</p>
            <button type="button" onClick={() => setView('new')} className="cit-primary-btn mt-1">
              New Citation
            </button>
          </div>
        )}

        {loaded && !!records.length && !filtered.length && (
          <div className="cit-empty-card cit-empty-state">
            <p className="cit-empty-title">No citations match your search.</p>
            <p className="cit-empty-text">Try a different search or clear the filters.</p>
            <button type="button" onClick={clearSearchAndFilters} className="cit-secondary-btn mt-1">
              {query.trim() ? 'Clear search' : 'Clear filters'}
            </button>
          </div>
        )}

        {loaded && !!filtered.length && (
          <div className="cit-history-groups">
            {groups.map((group) => (
              <section key={group.key} className="cit-month-group" aria-label={group.label}>
                <h3 className="cit-month-label">{group.label}</h3>
                <ul className="cit-citation-list">
                  {group.items.map((r) => {
                    const heading = r.caseNumber.trim() || citationLabel(r)
                    const infraction = cardInfractionText(r)
                    const offset = cardOffset(r.id)
                    const isOpen = openSwipeId === r.id || swipeDrag?.id === r.id
                    return (
                      <li key={r.id} className={`cit-swipe-row${isOpen ? ' open' : ''}`}>
                        <button
                          type="button"
                          className="cit-swipe-delete"
                          aria-label={`Delete citation ${heading}`}
                          onClick={() => {
                            setOpenSwipeId(null)
                            setDeleteError('')
                            setConfirmDelete(r)
                          }}
                        >
                          Delete
                        </button>
                        <div
                          className={`cit-swipe-face${swipeDrag?.id === r.id ? ' dragging' : ''}`}
                          style={{ transform: `translateX(${offset}px)` }}
                          onPointerDown={(e) => startSwipe(r, e.clientX)}
                          onPointerMove={(e) => moveSwipe(r, e.clientX)}
                          onPointerUp={() => endSwipe(r)}
                          onPointerCancel={() => endSwipe(r)}
                        >
                          <button type="button" className="cit-history-card" onClick={() => openDetail(r)}>
                            <span className="cit-doc-icon">
                              <DocumentIcon />
                            </span>
                            <span className="cit-history-main">
                              <span className="cit-history-case">{heading}</span>
                              <span className="cit-history-name">{r.personName.trim() || 'Unnamed'}</span>
                              <span className="cit-history-infraction">{infraction || 'No charges listed'}</span>
                            </span>
                            <span className="cit-history-side">
                              <span className="cit-history-date">{abbreviatedDate(r)}</span>
                              <span className="cit-history-chevron">
                                <ChevronRightIcon />
                              </span>
                            </span>
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {loaded && !storageError && (
          <p className="cit-stored-note">
            <ShieldIcon />
            <span>Stored on this device</span>
          </p>
        )}
      </div>

      {filterOpen && (
        <div
          className="cit-overlay"
          role="presentation"
          onClick={() => setFilterOpen(false)}
        >
          <div
            className="cit-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cit-filter-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cit-sheet-head">
              <h2 id="cit-filter-title" className="cit-sheet-title">
                Filter Citations
              </h2>
              <button type="button" onClick={() => setFilterOpen(false)} className="cit-sheet-close" aria-label="Close filters">
                <CloseIcon />
              </button>
            </div>

            <div className="cit-filter-section">
              <p className="cit-filter-label">Date</p>
              <div className="cit-filter-options" role="group" aria-label="Date filter">
                {DATE_FILTERS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={pendingDate === option.id}
                    className="cit-filter-chip"
                    onClick={() => setPendingDate(option.id)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="cit-filter-section">
              <label className="cit-filter-label" htmlFor="cit-infraction-filter">
                Charge
              </label>
              <select
                id="cit-infraction-filter"
                className="cit-select"
                value={pendingInfraction}
                onChange={(e) => setPendingInfraction(e.target.value)}
              >
                <option value="all">All charges</option>
                {infractionOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="cit-sheet-actions">
              <button
                type="button"
                className="cit-secondary-btn flex-1"
                onClick={() => {
                  setPendingDate('all')
                  setPendingInfraction('all')
                }}
              >
                Reset
              </button>
              <button
                type="button"
                className="cit-primary-btn flex-1"
                onClick={() => {
                  setDateFilter(pendingDate)
                  setInfractionFilter(pendingInfraction)
                  setFilterOpen(false)
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="cit-overlay" role="presentation" onClick={cancelSwipeDelete}>
          <div
            className="cit-sheet cit-confirm-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cit-delete-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="cit-delete-title" className="cit-sheet-title">
              Delete citation?
            </h2>
            <p className="cit-sheet-desc">
              {citationLabel(confirmDelete)} will be permanently removed from this device. This cannot be undone.
            </p>
            {deleteError && (
              <p role="alert" className="cit-alert cit-alert-error">
                {deleteError}
              </p>
            )}
            <div className="cit-sheet-actions">
              <button type="button" className="cit-secondary-btn flex-1" onClick={cancelSwipeDelete} disabled={deleting}>
                Cancel
              </button>
              <button type="button" className="cit-danger-btn flex-1" onClick={() => void confirmSwipeDelete()} disabled={deleting}>
                {deleting ? 'Deleting...' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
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
      const extras = await collectPersonalExtras()
      const exportedAt = new Date().toISOString()
      const { fileName, content } = await encryptCitationsBackup(rows, APP_ENV, exportPassword, exportedAt, extras)
      const result = await saveBackupFile(content, fileName)
      if (result === 'cancelled') {
        setStatus('Export cancelled.')
        return
      }
      onExported(exportedAt)
      setExportOpen(false)
      setExportPassword('')
      const appointmentCount = extras.appointments?.length ?? 0
      setStatus(
        result === 'shared'
          ? `Shared ${rows.length} citation${rows.length === 1 ? '' : 's'} and ${appointmentCount} court appointment${appointmentCount === 1 ? '' : 's'} as ${fileName}.`
          : `Exported ${rows.length} citation${rows.length === 1 ? '' : 's'} and ${appointmentCount} court appointment${appointmentCount === 1 ? '' : 's'} to ${fileName}.`,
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
      const text = (await importFile.text()).replace(/^\uFEFF/, '')
      const backup = await decryptCitationsBackup(text, importPassword)
      const result = await importCitationRecords(backup.records)
      const restored = await restorePersonalExtras(backup.extras)
      const rows = await listCitationRecords()
      onRecordsImported(rows)
      setImportFile(null)
      setImportPassword('')
      if (inputRef.current) inputRef.current.value = ''
      const extraBits: string[] = []
      if (restored.appointmentsAdded || restored.appointmentsUpdated || restored.appointmentsSkipped) {
        extraBits.push(`${restored.appointmentsAdded} new and ${restored.appointmentsUpdated} updated court appointment${restored.appointmentsAdded + restored.appointmentsUpdated === 1 ? '' : 's'} (${restored.appointmentsSkipped} existing kept)`)
      }
      if (restored.draftRestored) extraBits.push('citation draft')
      if (restored.preferencesRestored) extraBits.push(`${restored.preferencesRestored} preference${restored.preferencesRestored === 1 ? '' : 's'}`)
      const extraText = extraBits.length ? ` Also restored ${extraBits.join(', ')}.` : ''
      const invalidText = restored.appointmentsInvalid ? ` ${restored.appointmentsInvalid} invalid court appointment${restored.appointmentsInvalid === 1 ? '' : 's'} skipped.` : ''
      setStatus(
        (result.added || result.updated
          ? `Imported ${result.added} new and updated ${result.updated} citation${result.added + result.updated === 1 ? '' : 's'}.`
          : 'Backup contained no citations. Existing records were unchanged.') + extraText + invalidText,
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
          aria-label="Choose citations backup file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null
            setError('')
            setStatus('')
            setExportOpen(false)
            if (f && f.size > 25_000_000) {
              setImportFile(null)
              setError('Backup file is too large (maximum 25 MB).')
              e.target.value = ''
              return
            }
            setImportFile(f)
            setImportPassword('')
          }}
        />

        <ExportNotice dataKind="citation-backup">
          Citation backups are encrypted on this device with your password before export; local citations and drafts are not automatically uploaded to CopHub servers. Restoring a backup merges records and may restore preferences, appointments and draft data.
        </ExportNotice>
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
          Export creates one dated, password-encrypted backup of all saved citations plus court appointments, the citation
          draft, department/fine-schedule data and preferences. It is also the migration file for moving from GitHub Pages
          to Cloudflare Pages (importing merges records and keeps existing preferences). On iPhone, Export Citations opens
          the share sheet: choose <b>Save to Files</b> → <b>On My iPhone</b> → <b>Citations</b>. To restore on this or a
          future iPhone or on the new Cloudflare origin, tap Import Citations and choose the backup from that folder.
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
