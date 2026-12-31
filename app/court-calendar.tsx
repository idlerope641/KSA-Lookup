'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  APPOINTMENT_TYPES,
  REMINDER_OPTIONS,
  STATUS_LABELS,
  appointmentTypeLabel,
  blankAppointmentDraft,
  buildIcs,
  calendarExportWarning,
  centralDateInput,
  daysInMonth,
  deleteAppointment,
  exportFileName,
  formatYmd,
  listAppointments,
  makeOccurrenceOverride,
  monthWindow,
  occurrencesBetween,
  parseAppointment,
  parseYmd,
  saveAppointment,
  saveIcsFile,
  splitSeriesAt,
  upcomingOccurrences,
  weekWindow,
  weekdayYmd,
  type AppointmentOccurrence,
  type AppointmentStatus,
  type AppointmentType,
  type CalendarExportOptions,
  type CourtAppointment,
  type CourtRecurrence,
  type RecurrenceFrequency,
} from '../lib/calendar'
import type { CitationRecord } from '../lib/citations'
import { BRAND } from '../lib/branding'

export type CalendarViewMode = 'month' | 'week'

type EditContext = {
  record: CourtAppointment
  occurrence: AppointmentOccurrence | null
}

type ExportContext = {
  appointment: CourtAppointment
  occurrenceDate: string | null
  allowSeries: boolean
}

function monthTitle(ymd: string): string {
  const { y, m } = parseYmd(ymd)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

function longDate(ymd: string): string {
  const { y, m, d } = parseYmd(ymd)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}
function shortDate(ymd: string): string {
  const { y, m, d } = parseYmd(ymd)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
function time12(hm: string): string {
  if (!hm || !hm.includes(':')) return ''
  const [h, m] = hm.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`
}
function reminderLabel(v: number | null): string {
  if (v === null) return 'No reminder'
  if (v === 1440) return '1 day before'
  if (v === 60) return '1 hour before'
  return `${v} minutes before`
}
function citationLabel(c: CitationRecord): string {
  const who = c.personName ? ` — ${c.personName}` : ''
  const num = c.caseNumber ? `#${c.caseNumber}` : 'No case #'
  return `${num}${who} · ${c.date}`
}
function notifyCalendarChanged() {
  try { window.dispatchEvent(new CustomEvent('ksa-calendar-changed')) } catch {}
}

function statusBadgeClass(status: AppointmentStatus): string {
  if (status === 'completed') return 'cal-badge completed'
  if (status === 'cancelled') return 'cal-badge cancelled'
  if (status === 'rescheduled') return 'cal-badge rescheduled'
  return 'cal-badge scheduled'
}

export function CourtCalendarPanel({
  citations,
  onOpenCitation,
  initialCitationId,
  onConsumedInitialCitation,
}: {
  citations: CitationRecord[]
  onOpenCitation?: (id: string) => void
  initialCitationId?: string | null
  onConsumedInitialCitation?: () => void
}) {
  const today = centralDateInput()
  const [appointments, setAppointments] = useState<CourtAppointment[]>([])
  const [loaded, setLoaded] = useState(false)
  const [storeError, setStoreError] = useState('')
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month')
  const [selectedDate, setSelectedDate] = useState(today)
  const [monthAnchor, setMonthAnchor] = useState(today.slice(0, 7))
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editContext, setEditContext] = useState<EditContext | null>(null)
  const [editScope, setEditScope] = useState<'occurrence' | 'future' | 'series'>('occurrence')
  const [draft, setDraft] = useState<CourtAppointment>(() => blankAppointmentDraft({ date: today }))
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [exportContext, setExportContext] = useState<ExportContext | null>(null)
  const [exportOptions, setExportOptions] = useState<CalendarExportOptions>({ includeTitle: true, includeCaseNumber: false, includeCitationIds: false, includeContact: false, includePrivateNotes: false })
  const [exportSeries, setExportSeries] = useState(false)
  const [exportWarningAck, setExportWarningAck] = useState(false)
  const [exportStatus, setExportStatus] = useState('')
  const dialogRef = useRef<HTMLDivElement>(null)

  async function refresh() {
    try {
      const rows = await listAppointments()
      setAppointments(rows)
      setStoreError('')
    } catch (err) {
      setStoreError((err as Error)?.message || 'Could not load court appointments.')
    } finally { setLoaded(true) }
  }

  useEffect(() => {
    void refresh()
    const onChange = () => void refresh()
    window.addEventListener('ksa-calendar-changed', onChange)
    return () => window.removeEventListener('ksa-calendar-changed', onChange)
  }, [])

  useEffect(() => {
    if (!initialCitationId || !loaded) return
    openNew({ citationIds: [initialCitationId] })
    onConsumedInitialCitation?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCitationId, loaded])

  useEffect(() => {
    if (!formOpen && !exportContext) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (exportContext) closeExport(); else if (!saving) closeForm() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, exportContext, saving])

  const monthOccurrences = useMemo(() => {
    const { start, end } = monthWindow(monthAnchor)
    return occurrencesBetween(appointments, start, end)
  }, [appointments, monthAnchor])

  const week = useMemo(() => weekWindow(selectedDate), [selectedDate])
  const weekOccurrences = useMemo(() => occurrencesBetween(appointments, week.start, week.end), [appointments, week.start, week.end])
  const dayOccurrences = useMemo(() => occurrencesBetween(appointments, selectedDate, selectedDate), [appointments, selectedDate])
  const upcoming = useMemo(() => upcomingOccurrences(appointments, today, 18).slice(0, 30), [appointments, today])
  const upcomingForBanner = useMemo(() => upcomingOccurrences(appointments, today, 2).slice(0, 1), [appointments, today])
  const searchResults = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return appointments
      .filter((a) => {
        const hay = [a.title, appointmentTypeLabel(a.type, a.customType), a.date, a.startTime, a.courthouse, a.courtroom, a.address, a.caseNumber, a.contact, a.privateNotes, a.citationIds.join(' '), a.status, a.jurisdiction].join(' ').toLowerCase()
        return terms.every((t) => hay.includes(t))
      })
      .sort((a, b) => (b.date + b.startTime).localeCompare(a.date + a.startTime))
  }, [appointments, query])

  const citationsById = useMemo(() => new Map(citations.map((c) => [c.id, c])), [citations])
  const upcomingByCitation = useMemo(() => {
    const map = new Map<string, AppointmentOccurrence[]>()
    const all = upcomingOccurrences(appointments, today, 12)
    for (const occ of all) {
      for (const id of occ.appointment.citationIds) {
        const list = map.get(id) ?? []
        list.push(occ)
        map.set(id, list)
      }
    }
    return map
  }, [appointments, today])

  function changeMonth(delta: number) {
    const { y, m } = parseYmd(`${monthAnchor}-01`)
    const d = new Date(Date.UTC(y, m - 1 + delta, 1))
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    setMonthAnchor(ym)
    // Keep a sensible selected date in the visible month.
    const day = Math.min(parseYmd(selectedDate).d, daysInMonth(d.getUTCFullYear(), d.getUTCMonth() + 1))
    setSelectedDate(formatYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, day))
  }
  function goToday() {
    const t = centralDateInput()
    setSelectedDate(t); setMonthAnchor(t.slice(0, 7))
  }
  function selectDate(ymd: string) {
    setSelectedDate(ymd); setMonthAnchor(ymd.slice(0, 7))
  }
  function stepSelected(deltaDays: number) {
    const { y, m, d } = parseYmd(selectedDate)
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
    selectDate(formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()))
  }

  function openNew(partial: Partial<CourtAppointment> = {}) {
    setEditContext(null); setEditScope('occurrence'); setFormError('')
    setDraft(blankAppointmentDraft({ date: selectedDate, ...partial }))
    setFormOpen(true)
  }

  function openEdit(occ: AppointmentOccurrence) {
    const a = occ.appointment
    setEditContext({ record: a, occurrence: occ })
    setEditScope(a.recurrence && !occ.isOverride && occ.occurrenceDate !== a.date ? 'occurrence' : 'series')
    setDraft({ ...a, date: occ.date, exceptions: undefined })
    setFormError('')
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false); setEditContext(null); setFormError('')
  }

  function patchDraft(patch: Partial<CourtAppointment>) { setDraft((d) => ({ ...d, ...patch })) }

  function recurrenceFromDraft(): CourtRecurrence | null {
    const rec = draft.recurrence
    if (!rec) return null
    return { frequency: rec.frequency, interval: rec.frequency === 'biweekly' ? 2 : Math.max(1, Math.min(12, Number(rec.interval) || 1)), ...(rec.endDate ? { endDate: rec.endDate } : {}) }
  }

  function normalizedDraft(): CourtAppointment {
    const rec = recurrenceFromDraft()
    const type = draft.type
    return {
      ...draft,
      title: (draft.title || '').trim() || appointmentTypeLabel(type, draft.customType),
      recurrence: rec,
      state: 'ks',
      timezone: 'America/Chicago',
      endTime: draft.endTime || '',
      reminderMinutes: draft.reminderMinutes,
    }
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    setFormError(''); setStatusMessage('')
    const candidate = normalizedDraft()
    if (candidate.recurrence?.endDate && candidate.recurrence.endDate < candidate.date) { setFormError('Recurrence end date cannot be before the appointment date.'); return }
    const parsed = parseAppointment(candidate)
    if (!parsed.ok) { setFormError(parsed.error); return }
    setSaving(true)
    try {
      const now = new Date().toISOString()
      let saved: CourtAppointment = parsed.appointment
      if (!editContext) {
        saved = await saveAppointment({ ...saved, id: candidate.id, createdAt: now, updatedAt: now })
      } else {
        const record = editContext.record
        const occ = editContext.occurrence
        const rescheduled = !!record.date && record.date !== candidate.date && record.status !== 'cancelled'
        const baseFields: CourtAppointment = {
          ...candidate,
          id: record.id,
          createdAt: record.createdAt,
          updatedAt: now,
          status: record.status === 'completed' ? 'completed' : (rescheduled ? 'rescheduled' : (record.status === 'cancelled' ? 'scheduled' : record.status)),
          ...(rescheduled ? { originalDate: record.originalDate || record.date } : record.originalDate ? { originalDate: record.originalDate } : {}),
          ...(record.completedAt ? { completedAt: record.completedAt } : {}),
          seriesId: record.seriesId,
          occurrenceDate: record.occurrenceDate,
        }
        if (record.recurrence && occ && occ.isRecurring && !occ.isOverride) {
          // Editing a base occurrence of a recurring series.
          if (editScope === 'occurrence') {
            const existingOverride = record.exceptions?.[occ.occurrenceDate]?.overrideId ? appointments.find((a) => a.id === record.exceptions?.[occ.occurrenceDate]?.overrideId) : undefined
            if (existingOverride) {
              saved = await saveAppointment({ ...existingOverride, ...candidate, id: existingOverride.id, seriesId: record.id, occurrenceDate: occ.occurrenceDate, recurrence: null, createdAt: existingOverride.createdAt, updatedAt: now })
            } else {
              const made = makeOccurrenceOverride(record, occ.occurrenceDate, { ...candidate, recurrence: null })
              await saveAppointment(made.series)
              saved = await saveAppointment(made.override)
            }
          } else if (editScope === 'future' && occ.occurrenceDate > record.date) {
            const split = splitSeriesAt(record, occ.occurrenceDate, { ...candidate, recurrence: recurrenceFromDraft() })
            await saveAppointment(split.previous)
            saved = await saveAppointment(split.future)
          } else {
            // Entire series (or selected occurrence is the first occurrence).
            // Preserve existing per-occurrence cancellations and overrides.
            saved = await saveAppointment({ ...baseFields, id: record.id, date: record.date, recurrence: recurrenceFromDraft(), exceptions: record.exceptions })
          }
        } else {
          // Standalone appointment or existing occurrence override.
          saved = await saveAppointment({ ...baseFields, recurrence: record.seriesId ? null : recurrenceFromDraft() })
        }
      }
      await refresh()
      notifyCalendarChanged()
      setStatusMessage(editContext ? 'Court appearance updated on this device.' : 'Court appearance added on this device.')
      closeForm()
    } catch (err) {
      setFormError((err as Error)?.message || 'Could not save court appearance.')
    } finally { setSaving(false) }
  }

  async function addExceptionAndRefresh(series: CourtAppointment, date: string, exception: { cancelled?: boolean }) {
    const now = new Date().toISOString()
    const exact = appointments.find((a) => a.seriesId === series.id && a.occurrenceDate === date)
    const existing = series.exceptions?.[date] ?? {}
    const next = parseAppointment({ ...series, exceptions: { ...(series.exceptions ?? {}), [date]: { ...existing, ...exception } }, updatedAt: now })
    if (!next.ok) throw new Error(next.error)
    if (exact && exception.cancelled) await saveAppointment({ ...exact, status: 'cancelled', updatedAt: now })
    await saveAppointment(next.appointment)
  }

  async function completeOccurrence(occ: AppointmentOccurrence) {
    setStatusMessage('')
    try {
      const now = new Date().toISOString()
      const a = occ.appointment
      if (a.recurrence && occ.isRecurring && !occ.isOverride) {
        const existing = appointments.find((x) => x.id === a.exceptions?.[occ.occurrenceDate]?.overrideId)
        if (existing) await saveAppointment({ ...existing, status: 'completed', completedAt: now, updatedAt: now })
        else {
          const made = makeOccurrenceOverride(a, occ.occurrenceDate, { status: 'completed', completedAt: now })
          await saveAppointment(made.series); await saveAppointment(made.override)
        }
      } else {
        await saveAppointment({ ...a, status: 'completed', completedAt: now, updatedAt: now })
      }
      await refresh(); notifyCalendarChanged(); setStatusMessage('Court appearance marked completed.')
    } catch (err) { setStatusMessage((err as Error)?.message || 'Could not mark completed.') }
  }

  async function cancelOccurrence(occ: AppointmentOccurrence) {
    setStatusMessage('')
    try {
      const now = new Date().toISOString()
      const a = occ.appointment
      if (a.recurrence && occ.isRecurring && !occ.isOverride) {
        await addExceptionAndRefresh(a, occ.occurrenceDate, { cancelled: true })
      } else {
        await saveAppointment({ ...a, status: 'cancelled', updatedAt: now })
      }
      await refresh(); notifyCalendarChanged(); setStatusMessage(occ.isRecurring ? 'This occurrence was cancelled; other recurring dates are unchanged.' : 'Court appearance cancelled. Any linked citations were not changed.')
    } catch (err) { setStatusMessage((err as Error)?.message || 'Could not cancel court appearance.') }
  }

  async function restoreOccurrence(occ: AppointmentOccurrence) {
    try {
      await saveAppointment({ ...occ.appointment, status: 'scheduled', updatedAt: new Date().toISOString() })
      await refresh(); notifyCalendarChanged(); setStatusMessage('Court appearance restored as upcoming.')
    } catch (err) { setStatusMessage((err as Error)?.message || 'Could not restore court appearance.') }
  }

  async function removeRecord() {
    if (!editContext) return
    if (typeof window !== 'undefined' && !window.confirm('Delete this court appearance? Linked citations will be kept; a recurring series will be deleted for all dates.')) return
    try {
      await deleteAppointment(editContext.record.id)
      await refresh(); notifyCalendarChanged(); setStatusMessage('Court appearance deleted. Linked citations were not deleted.')
      closeForm()
    } catch (err) { setFormError((err as Error)?.message || 'Could not delete court appearance.') }
  }

  function openExport(occ: AppointmentOccurrence | { appointment: CourtAppointment; date: string; isRecurring?: boolean; isOverride?: boolean }) {
    const a = occ.appointment
    const hasSeries = !!a.recurrence
    setExportContext({ appointment: a, occurrenceDate: hasSeries ? occ.date : null, allowSeries: hasSeries })
    setExportSeries(false)
    setExportOptions({ includeTitle: true, includeCaseNumber: false, includeCitationIds: false, includeContact: false, includePrivateNotes: false })
    setExportWarningAck(false); setExportStatus('')
  }
  function closeExport() { setExportContext(null); setExportStatus(''); setExportWarningAck(false) }

  async function exportIcs() {
    if (!exportContext) return
    let appts: CourtAppointment[] = []
    const base = exportContext.appointment
    if (exportContext.allowSeries && exportSeries) {
      appts = [base, ...appointments.filter((a) => a.seriesId === base.id)]
    } else if (exportContext.allowSeries && exportContext.occurrenceDate) {
      appts = [{ ...base, date: exportContext.occurrenceDate, recurrence: null, exceptions: undefined }]
    } else appts = [base]
    const content = buildIcs(appts, exportOptions)
    try {
      const result = await saveIcsFile(content, exportFileName(base))
      setExportStatus(result === 'shared' ? 'Calendar file sent to the device share sheet.' : result === 'downloaded' ? 'Calendar file downloaded. Open it in Apple Calendar, Google Calendar or Outlook to import.' : 'Calendar export cancelled.')
    } catch { setExportStatus('Calendar export failed. Please try again or download the file from a supported browser.') }
  }

  function exportUpcoming() {
    const list = upcoming.slice(0, 25).map((o) => o.appointment.recurrence ? { ...o.appointment, date: o.date } : o.appointment)
    const content = buildIcs(list, { includeTitle: true })
    void saveIcsFile(content, `cophub-upcoming-court-${today}.ics`).then((r) => setStatusMessage(r === 'shared' ? 'Upcoming court calendar sent to the share sheet.' : r === 'downloaded' ? 'Upcoming court calendar downloaded (.ics).' : 'Export cancelled.'))
  }

  function exportAppointmentsForSeries(seriesId: string) {
    const base = appointments.find((a) => a.id === seriesId)
    if (!base) return
    setExportContext({ appointment: base, occurrenceDate: null, allowSeries: true })
    setExportSeries(true); setExportOptions({ includeTitle: true, includeCaseNumber: false, includeCitationIds: false, includeContact: false, includePrivateNotes: false }); setExportWarningAck(false); setExportStatus('')
  }

  // Calendar grid helpers
  const monthStart = `${monthAnchor}-01`
  const monthPrefix = weekdayYmd(monthStart)
  const monthDays = daysInMonth(parseYmd(monthStart).y, parseYmd(monthStart).m)
  const monthCells = Array.from({ length: monthPrefix + monthDays }, (_, i) => i < monthPrefix ? null : formatYmd(parseYmd(monthStart).y, parseYmd(monthStart).m, i - monthPrefix + 1))
  const monthDots = new Map<string, AppointmentOccurrence[]>()
  for (const o of monthOccurrences) { const list = monthDots.get(o.date) ?? []; list.push(o); monthDots.set(o.date, list) }
  const weekDots = new Map<string, AppointmentOccurrence[]>()
  for (const o of weekOccurrences) { const list = weekDots.get(o.date) ?? []; list.push(o); weekDots.set(o.date, list) }

  return (
    <div className="cal-panel" data-court-calendar>
      {storeError && <p role="alert" className="cal-alert error">{storeError}</p>}
      {statusMessage && <p role="status" className="cal-alert info">{statusMessage}</p>}

      {upcomingForBanner.length > 0 && (
        <p className="cal-upcoming-indicator" data-upcoming-indicator>
          <span className="cal-dot" aria-hidden="true" /> Next court: <b>{upcomingForBanner[0].appointment.title}</b> · {shortDate(upcomingForBanner[0].date)} at {time12(upcomingForBanner[0].appointment.startTime)}
        </p>
      )}

      <div className="cal-toolbar">
        <div className="cal-view-switch segmented-control" role="tablist" aria-label="Court calendar view">
          <button type="button" role="tab" aria-selected={viewMode === 'month'} onClick={() => setViewMode('month')} className="segment-button">Month</button>
          <button type="button" role="tab" aria-selected={viewMode === 'week'} onClick={() => setViewMode('week')} className="segment-button">Week</button>
        </div>
        <button type="button" onClick={goToday} className="cal-today-btn">Today</button>
      </div>

      {viewMode === 'month' ? (
        <section className="cal-card" aria-label="Monthly court calendar">
          <div className="cal-month-head">
            <button type="button" onClick={() => changeMonth(-1)} aria-label="Previous month" className="cal-nav-btn">‹</button>
            <h2 className="cal-month-title">{monthTitle(monthAnchor)}</h2>
            <button type="button" onClick={() => changeMonth(1)} aria-label="Next month" className="cal-nav-btn">›</button>
          </div>
          <div className="cal-weekdays" aria-hidden="true">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
          <div className="cal-grid" role="grid" aria-label={monthTitle(monthAnchor)}>
            {monthCells.map((ymd, idx) => {
              if (!ymd) return <span key={`blank-${idx}`} className="cal-cell blank" />
              const dots = monthDots.get(ymd) ?? []
              const selected = ymd === selectedDate
              const isToday = ymd === today
              return (
                <button key={ymd} type="button" role="gridcell" aria-label={`${longDate(ymd)}${dots.length ? `, ${dots.length} court appearance${dots.length === 1 ? '' : 's'}` : ''}`} aria-selected={selected} onClick={() => selectDate(ymd)} className={`cal-cell ${selected ? 'selected' : ''} ${isToday ? 'today' : ''} ${ymd < today ? 'past' : ''}`}>
                  <span className="cal-day-num">{parseYmd(ymd).d}</span>
                  {dots.length > 0 && <span className="cal-dots" aria-hidden="true">{dots.slice(0, 3).map((d, i) => <span key={i} className={`cal-dot ${d.appointment.status}`} />)}</span>}
                </button>
              )
            })}
          </div>
        </section>
      ) : (
        <section className="cal-card" aria-label="Weekly court calendar">
          <div className="cal-month-head">
            <button type="button" onClick={() => stepSelected(-7)} aria-label="Previous week" className="cal-nav-btn">‹</button>
            <h2 className="cal-month-title">{shortDate(week.start)} – {shortDate(week.end)}</h2>
            <button type="button" onClick={() => stepSelected(7)} aria-label="Next week" className="cal-nav-btn">›</button>
          </div>
          <div className="cal-week-grid">
            {week.dates.map((ymd) => {
              const occ = weekDots.get(ymd) ?? []
              const selected = ymd === selectedDate
              const isToday = ymd === today
              return (
                <button key={ymd} type="button" onClick={() => selectDate(ymd)} className={`cal-week-day ${selected ? 'selected' : ''} ${isToday ? 'today' : ''}`}>
                  <span className="cal-week-dow">{new Date(parseYmd(ymd).y, parseYmd(ymd).m - 1, parseYmd(ymd).d).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                  <span className="cal-week-date">{parseYmd(ymd).d}</span>
                  {occ.length > 0 && <span className="cal-week-count">{occ.length}</span>}
                </button>
              )
            })}
          </div>
          <div className="cal-week-list">
            {weekOccurrences.length === 0 ? <p className="cal-empty">No court appearances this week.</p> : weekOccurrences.map((occ) => renderOccurrence(occ, false))}
          </div>
        </section>
      )}

      <section className="cal-section" aria-label="Selected date court appearances">
        <div className="cal-section-head">
          <h2 className="cal-section-title">{selectedDate === today ? 'Today' : longDate(selectedDate)}</h2>
          <button type="button" onClick={() => openNew({ date: selectedDate })} className="cal-add-link">+ Add Court Appearance</button>
        </div>
        {dayOccurrences.length === 0 ? <p className="cal-empty compact">No court appearances on this date. Officer-entered dates only — verify official court schedules.</p> : <ul className="cal-list">{dayOccurrences.map((occ) => renderOccurrence(occ, true))}</ul>}
      </section>

      <section className="cal-section" aria-label="Upcoming court appearances">
        <div className="cal-section-head">
          <h2 className="cal-section-title">Upcoming court appearances</h2>
          {upcoming.length > 0 && <button type="button" onClick={exportUpcoming} className="cal-add-link">Export Upcoming (.ics)</button>}
        </div>
        {upcoming.length === 0 ? <p className="cal-empty compact">No upcoming court appearances.</p> : <ul className="cal-list">{upcoming.slice(0, 8).map((occ) => renderOccurrence(occ, true))}</ul>}
      </section>

      <section className="cal-section" aria-label="Court appointment history">
        <div className="cal-section-head">
          <h2 className="cal-section-title">Appointment History</h2>
          <span className="cal-count">{appointments.length} saved</span>
        </div>
        <label className="cal-search-wrap">
          <span className="sr-only">Search court appointment history</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="7" /><path d="m16 16 5 5" strokeLinecap="round" /></svg>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search history by title, type, court, case, citation or status" aria-label="Search court appointment history" className="cal-search" />
        </label>
        {query.trim() ? (
          searchResults.length ? (
            <ul className="cal-list history">
              {searchResults.slice(0, 50).map((a) => (
                <li key={a.id} className={`cal-history-row ${a.status}`}>
                  <button type="button" onClick={() => { const occ = a.recurrence ? { key: `${a.id}:${a.date}`, appointment: a, date: a.date, occurrenceDate: a.date, isRecurring: true, isOverride: false } : { key: `${a.id}:${a.date}`, appointment: a, date: a.date, occurrenceDate: a.date, isRecurring: false, isOverride: false }; openEdit(occ) }} className="cal-history-btn">
                    <span className="cal-history-main"><b>{a.title}</b><span>{longDate(a.date)} · {time12(a.startTime)} · {a.recurrence ? 'Recurring' : appointmentTypeLabel(a.type, a.customType)}</span></span>
                    <span className={statusBadgeClass(a.status)}>{STATUS_LABELS[a.status]}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="cal-empty compact">No appointments match your search.</p>
        ) : <p className="cal-empty compact">Search by title, type, courthouse, case number, citation link or status.</p>}
      </section>

      <div className="cal-footer-actions">
        <button type="button" onClick={() => openNew({ date: selectedDate })} className="cal-primary-btn">+ Add Court Appearance</button>
      </div>

      <p className="cal-storage-note">Court appointments, notes and citation links stay on this device in IndexedDB. They are not uploaded to cloud storage and are not a substitute for official court scheduling records. Exporting to an external calendar is a one-way snapshot; later changes here do not automatically update imported events.</p>

      {formOpen && (
        <div className="cal-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) closeForm() }}>
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="calFormTitle" className="cal-modal">
            <div className="cal-modal-head">
              <h2 id="calFormTitle" className="cal-modal-title">{editContext ? 'Edit Court Appearance' : 'Add Court Appearance'}</h2>
              <button type="button" onClick={closeForm} aria-label="Close court appearance form" className="cal-close-btn">✕</button>
            </div>
            {formError && <p role="alert" className="cal-alert error">{formError}</p>}
            <form onSubmit={(e) => void submitForm(e)} className="cal-form">
              <div className="cal-field-grid">
                <label className="cal-field"><span>Appointment type</span>
                  <select value={draft.type} onChange={(e) => { const type = e.target.value as AppointmentType; patchDraft({ type, title: draft.title || appointmentTypeLabel(type, draft.customType) }) }} className="cal-input">
                    {APPOINTMENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </label>
                {draft.type === 'custom' && <label className="cal-field"><span>Custom type</span><input value={draft.customType} onChange={(e) => patchDraft({ customType: e.target.value })} placeholder="e.g. Diversion review" className="cal-input" /></label>}
                <label className="cal-field cal-span-2"><span>Appointment title</span><input value={draft.title} onChange={(e) => patchDraft({ title: e.target.value })} placeholder={appointmentTypeLabel(draft.type, draft.customType)} className="cal-input" /></label>
                <label className="cal-field"><span>Date</span><input type="date" required value={draft.date} onChange={(e) => patchDraft({ date: e.target.value })} className="cal-input" /></label>
                <label className="cal-field"><span>Start time</span><input type="time" required value={draft.startTime} onChange={(e) => patchDraft({ startTime: e.target.value })} className="cal-input" /></label>
                <label className="cal-field"><span>End time (optional)</span><input type="time" value={draft.endTime} onChange={(e) => patchDraft({ endTime: e.target.value })} className="cal-input" /></label>
                <label className="cal-field"><span>Reminder</span>
                  <select value={draft.reminderMinutes === null ? 'none' : String(draft.reminderMinutes)} onChange={(e) => patchDraft({ reminderMinutes: e.target.value === 'none' ? null : Number(e.target.value) })} className="cal-input">
                    {REMINDER_OPTIONS.map((r) => <option key={String(r.value)} value={r.value === null ? 'none' : String(r.value)}>{r.label}</option>)}
                  </select>
                </label>
                <label className="cal-field"><span>Courthouse</span><input value={draft.courthouse} onChange={(e) => patchDraft({ courthouse: e.target.value })} placeholder="e.g. Atchison County Courthouse" className="cal-input" /></label>
                <label className="cal-field"><span>Courtroom</span><input value={draft.courtroom} onChange={(e) => patchDraft({ courtroom: e.target.value })} placeholder="Optional" className="cal-input" /></label>
                <label className="cal-field cal-span-2"><span>Court address</span><input value={draft.address} onChange={(e) => patchDraft({ address: e.target.value })} placeholder="Optional" className="cal-input" /></label>
                <label className="cal-field"><span>Case number (optional)</span><input value={draft.caseNumber} onChange={(e) => patchDraft({ caseNumber: e.target.value })} placeholder="Optional — excluded from exports by default" className="cal-input" /></label>
                <label className="cal-field"><span>Contact (optional)</span><input value={draft.contact} onChange={(e) => patchDraft({ contact: e.target.value })} placeholder="Court clerk / phone" className="cal-input" /></label>
                <label className="cal-field cal-span-2"><span>Private notes (optional)</span><textarea value={draft.privateNotes} onChange={(e) => patchDraft({ privateNotes: e.target.value })} rows={2} placeholder="Stored only on this device; excluded from calendar exports by default" className="cal-input cal-textarea" /></label>
                <label className="cal-field"><span>Recurrence</span>
                  <select value={draft.recurrence?.frequency ?? 'none'} onChange={(e) => {
                    const f = e.target.value as RecurrenceFrequency | 'none'
                    patchDraft({ recurrence: f === 'none' ? null : { frequency: f, interval: f === 'biweekly' ? 2 : 1 } })
                  }} className="cal-input">
                    <option value="none">Does not repeat</option>
                    <option value="weekly">Weekly</option>
                    <option value="biweekly">Every 2 weeks</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </label>
                {draft.recurrence && <>
                  {draft.recurrence.frequency !== 'biweekly' && <label className="cal-field"><span>Repeat every ({draft.recurrence.frequency === 'monthly' ? 'months' : 'weeks'})</span><input type="number" min={1} max={12} value={draft.recurrence.interval} onChange={(e) => patchDraft({ recurrence: { ...draft.recurrence!, interval: Math.max(1, Math.min(12, Number(e.target.value) || 1)) } })} className="cal-input" /></label>}
                  <label className="cal-field"><span>Repeat until (optional — blank = no expiration)</span><input type="date" value={draft.recurrence.endDate ?? ''} onChange={(e) => patchDraft({ recurrence: { ...draft.recurrence!, ...(e.target.value ? { endDate: e.target.value } : { endDate: undefined }) } })} className="cal-input" /></label>
                </>}
              </div>

              <fieldset className="cal-fieldset">
                <legend>Linked citations (optional)</legend>
                {citations.length === 0 ? <p className="cal-empty compact">No saved citations yet. You can create a standalone court appointment.</p> : (
                  <div className="cal-citation-options">
                    {citations.slice(0, 60).map((c) => {
                      const checked = draft.citationIds.includes(c.id)
                      return (
                        <label key={c.id} className="cal-check-row">
                          <input type="checkbox" checked={checked} onChange={() => patchDraft({ citationIds: checked ? draft.citationIds.filter((x) => x !== c.id) : [...draft.citationIds, c.id] })} />
                          <span>{citationLabel(c)}</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </fieldset>

              {editContext?.record.recurrence && editContext.occurrence?.isRecurring && !editContext.occurrence.isOverride && (
                <fieldset className="cal-fieldset">
                  <legend>Apply changes to</legend>
                  <label className="cal-radio-row"><input type="radio" name="cal-edit-scope" checked={editScope === 'occurrence'} onChange={() => setEditScope('occurrence')} /><span>This occurrence only</span></label>
                  {editContext.occurrence.occurrenceDate > editContext.record.date && <label className="cal-radio-row"><input type="radio" name="cal-edit-scope" checked={editScope === 'future'} onChange={() => setEditScope('future')} /><span>This and future occurrences</span></label>}
                  <label className="cal-radio-row"><input type="radio" name="cal-edit-scope" checked={editScope === 'series'} onChange={() => setEditScope('series')} /><span>Entire recurring series</span></label>
                </fieldset>
              )}

              <div className="cal-form-note">State: Kansas · {appointmentTypeLabel(draft.type, draft.customType)} · Dates are officer-entered; verify with the court before relying on them.</div>
              <div className="cal-form-actions">
                {editContext && <button type="button" onClick={() => void removeRecord()} className="cal-danger-btn">Delete</button>}
                <button type="button" onClick={closeForm} disabled={saving} className="cal-secondary-btn">Cancel</button>
                <button type="submit" disabled={saving} className="cal-primary-btn">{saving ? 'Saving…' : editContext ? 'Save Changes' : 'Add Appearance'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {exportContext && (
        <div className="cal-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) closeExport() }}>
          <div role="dialog" aria-modal="true" aria-labelledby="calExportTitle" className="cal-modal">
            <div className="cal-modal-head">
              <h2 id="calExportTitle" className="cal-modal-title">Add to Calendar (.ics)</h2>
              <button type="button" onClick={closeExport} aria-label="Close calendar export" className="cal-close-btn">✕</button>
            </div>
            <p className="cal-export-lead"><b>{exportContext.appointment.title}</b> · {time12(exportContext.appointment.startTime)}</p>
            {exportContext.allowSeries && (
              <fieldset className="cal-fieldset">
                <legend>Recurring appointment</legend>
                <label className="cal-radio-row"><input type="radio" name="cal-export-scope" checked={!exportSeries} onChange={() => setExportSeries(false)} /><span>Selected occurrence only</span></label>
                <label className="cal-radio-row"><input type="radio" name="cal-export-scope" checked={exportSeries} onChange={() => setExportSeries(true)} /><span>Entire recurring series (RRULE + exceptions)</span></label>
              </fieldset>
            )}
            <fieldset className="cal-fieldset">
              <legend>Information to include</legend>
              <p className="cal-empty compact">Default: scheduling information only. Sensitive details are excluded unless you explicitly select them.</p>
              <label className="cal-check-row"><input type="checkbox" checked={exportOptions.includeTitle !== false} onChange={(e) => setExportOptions((o) => ({ ...o, includeTitle: e.target.checked }))} /><span>Appointment title</span></label>
              <label className="cal-check-row"><input type="checkbox" checked={!!exportOptions.includeCaseNumber} onChange={(e) => setExportOptions((o) => ({ ...o, includeCaseNumber: e.target.checked }))} /><span>Case number (sensitive identifier)</span></label>
              <label className="cal-check-row"><input type="checkbox" checked={!!exportOptions.includeCitationIds} onChange={(e) => setExportOptions((o) => ({ ...o, includeCitationIds: e.target.checked }))} /><span>Linked citation identifiers</span></label>
              <label className="cal-check-row"><input type="checkbox" checked={!!exportOptions.includeContact} onChange={(e) => setExportOptions((o) => ({ ...o, includeContact: e.target.checked }))} /><span>Contact information</span></label>
              <label className="cal-check-row"><input type="checkbox" checked={!!exportOptions.includePrivateNotes} onChange={(e) => setExportOptions((o) => ({ ...o, includePrivateNotes: e.target.checked }))} /><span>Private notes (sensitive case narrative)</span></label>
            </fieldset>
            <p className="cal-warning">{calendarExportWarning({ ...exportOptions, ...(exportContext.allowSeries ? { includeCaseNumber: exportOptions.includeCaseNumber, includeCitationIds: exportOptions.includeCitationIds, includeContact: exportOptions.includeContact, includePrivateNotes: exportOptions.includePrivateNotes } : {}) })}</p>
            <p className="cal-export-guide"><b>Apple Calendar:</b> tap Share/Download, then open the .ics in Calendar. <b>Google Calendar:</b> download and import via Settings → Import & export, or open the file on a supported device. <b>Outlook:</b> open the .ics or import from Calendar settings. Direct opening varies by browser; the downloaded file is the fallback.</p>
            <label className="cal-check-row cal-ack"><input type="checkbox" checked={exportWarningAck} onChange={(e) => setExportWarningAck(e.target.checked)} /><span>I understand exported events are one-way snapshots and may sync to my calendar provider.</span></label>
            {exportStatus && <p role="status" className="cal-alert info">{exportStatus}</p>}
            <div className="cal-form-actions">
              <button type="button" onClick={closeExport} className="cal-secondary-btn">Cancel</button>
              <button type="button" disabled={!exportWarningAck} onClick={() => void exportIcs()} className="cal-primary-btn">Share / Download .ics</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  function renderOccurrence(occ: AppointmentOccurrence, showActions: boolean) {
    const a = occ.appointment
    const linked = a.citationIds.map((id) => ({ id, citation: citationsById.get(id) }))
    const missing = linked.filter((x) => !x.citation).length
    return (
      <li key={occ.key} className={`cal-item status-${a.status}`} data-calendar-occurrence={occ.key}>
        <div className="cal-item-main">
          <div className="cal-date-chip"><span>{shortDate(occ.date).split(' ')[0]}</span><b>{parseYmd(occ.date).d}</b></div>
          <div className="min-w-0 grow">
            <div className="cal-item-title-row">
              <button type="button" onClick={() => openEdit(occ)} className="cal-item-title">{a.title}</button>
              <span className={statusBadgeClass(a.status)}>{STATUS_LABELS[a.status]}</span>
              {occ.isRecurring && <span className="cal-badge recurring">{occ.isOverride ? 'Recurring · edited' : 'Recurring'}</span>}
            </div>
            <p className="cal-item-meta">{time12(a.startTime)}{a.endTime ? `–${time12(a.endTime)}` : ''}{a.courthouse ? ` · ${a.courthouse}` : ''}{a.courtroom ? ` · ${a.courtroom}` : ''}</p>
            <p className="cal-item-sub">{appointmentTypeLabel(a.type, a.customType)}{a.recurrence ? ` · ${a.recurrence.frequency === 'monthly' ? `Every ${a.recurrence.interval} month${a.recurrence.interval === 1 ? '' : 's'}` : a.recurrence.frequency === 'biweekly' || (a.recurrence.frequency === 'weekly' && a.recurrence.interval > 1) ? `Every ${a.recurrence.interval === 2 ? '2 weeks' : `${a.recurrence.interval} weeks`}` : 'Weekly'}${a.recurrence.endDate ? ` until ${a.recurrence.endDate}` : ''}` : ''}{a.reminderMinutes !== null ? ` · ${reminderLabel(a.reminderMinutes)}` : ''}</p>
            {linked.length > 0 && (
              <div className="cal-linked">
                {linked.slice(0, 3).map(({ id, citation }) => citation && onOpenCitation ? (
                  <button key={id} type="button" onClick={() => onOpenCitation(id)} className="cal-citation-chip">{citation.caseNumber || 'Citation'} · {citation.date}</button>
                ) : <span key={id} className="cal-citation-chip missing">{citation ? (citation.caseNumber || 'Citation') : 'Linked citation unavailable'}</span>)}
                {linked.length > 3 && <span className="cal-citation-chip">+{linked.length - 3} more</span>}
                {missing > 0 && <span className="cal-citation-chip missing">{missing} unavailable citation link{missing === 1 ? '' : 's'}</span>}
              </div>
            )}
            {showActions && (
              <div className="cal-item-actions">
                {a.status === 'scheduled' || a.status === 'rescheduled' ? (
                  <>
                    <button type="button" onClick={() => openEdit({ ...occ, appointment: { ...a, date: occ.date }, date: occ.date })} className="cal-mini-btn">Reschedule / Edit</button>
                    <button type="button" onClick={() => void completeOccurrence(occ)} className="cal-mini-btn">Mark Completed</button>
                    <button type="button" onClick={() => void cancelOccurrence(occ)} className="cal-mini-btn danger">Cancel</button>
                  </>
                ) : a.status === 'completed' ? (
                  <button type="button" onClick={() => void restoreOccurrence(occ)} className="cal-mini-btn">Restore Upcoming</button>
                ) : a.status === 'cancelled' ? (
                  <button type="button" onClick={() => void restoreOccurrence(occ)} className="cal-mini-btn">Restore</button>
                ) : null}
                <button type="button" onClick={() => openExport(occ)} className="cal-mini-btn primary">Add to Calendar</button>
                {a.recurrence && <button type="button" onClick={() => exportAppointmentsForSeries(a.id)} className="cal-mini-btn">Export Series</button>}
              </div>
            )}
          </div>
        </div>
      </li>
    )
  }
}
