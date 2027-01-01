'use client'

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { FineSchedulePanel } from './fine-schedule'
import { ToggleSwitch } from './toggle-switch'
import { BRAND } from '../lib/branding'
import {
  DEFAULT_DEPARTMENT,
  clearDepartmentProfile,
  markDepartmentPromptSeen,
  parseDepartmentProfile,
  saveDepartmentProfile,
  type CourthousePreset,
  type DepartmentProfile,
  type SpeedBand,
  DEFAULT_COURT_TIMEZONE,
} from '../lib/departments'
import { createDepartmentShareFile, parseDepartmentShareFile, type ParsedDepartmentShare } from '../lib/department-backup'
import { saveBackupFile } from '../lib/citations-backup'
import { loadActiveFines, saveActiveFines, type ActiveFine } from '../lib/fine-schedule'
import { APPOINTMENT_TYPES, REMINDER_OPTIONS, type AppointmentType } from '../lib/calendar'
import { WEEKDAY_NAMES, formatDateTime, formatMonthDayYear, formatTime12 } from '../lib/dates'
import { FeatureNote, ExportNotice, DEPARTMENT_WARNING } from './feature-notice'

const inputClass = 'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'
const inlineInput = 'w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-[14px] text-slate-100 outline-none placeholder:text-slate-500'
const primaryButton = 'min-h-11 w-full rounded-xl border border-blue-500 bg-blue-600 px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-40'
const secondaryButton = 'min-h-10 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 disabled:opacity-40'

type SectionKey = 'name' | 'courtCost' | 'courtScheduling' | 'fineSchedule' | 'speeding' | 'schoolZone' | 'ordinances' | 'additional' | 'share' | 'import' | 'remove'
const SECTIONS: Array<{ key: SectionKey; label: string }> = [
  { key: 'name', label: 'Department Name' },
  { key: 'courtCost', label: 'Court Costs' },
  { key: 'courtScheduling', label: 'Court Scheduling Defaults' },
  { key: 'fineSchedule', label: 'Fine Schedule' },
  { key: 'speeding', label: 'Speeding Fines' },
  { key: 'schoolZone', label: 'School-Zone Penalties' },
  { key: 'ordinances', label: 'Local Ordinances' },
  { key: 'additional', label: 'Additional Fees & Exceptions' },
  { key: 'share', label: 'Share Department Profile' },
  { key: 'import', label: 'Import Department Profile' },
  { key: 'remove', label: 'Remove Department Profile' },
]

type DraftBand = { band: string; fine: string }
type DepartmentDraft = {
  name: string
  shortName: string
  city: string
  state: string
  courtCost: string
  schoolZoneAdd: string
  ordinancesTraffic: string
  ordinancesCriminal: string
  notes: string
  speedBands: DraftBand[]
  courtPresets: CourthousePreset[]
}

function draftFromDepartment(p: DepartmentProfile | null): DepartmentDraft {
  if (!p) return { name: '', shortName: '', city: '', state: 'KS', courtCost: '', schoolZoneAdd: '0', ordinancesTraffic: '', ordinancesCriminal: '', notes: '', speedBands: [], courtPresets: [] }
  return {
    name: p.name, shortName: p.shortName, city: p.city, state: p.state, courtCost: String(p.courtCost), schoolZoneAdd: String(p.schoolZoneAdd),
    ordinancesTraffic: p.ordinances.traffic, ordinancesCriminal: p.ordinances.criminal, notes: p.notes,
    speedBands: p.speedBands.map((b) => ({ band: b.band, fine: b.fine })),
    courtPresets: (p.courtPresets ?? []).map((c) => ({ ...c, courtDays: [...c.courtDays] })),
  }
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'department'
}

function revisionLabel(value?: string): string {
  if (!value) return 'Original profile'
  return formatDateTime(value, { fallback: value })
}

function formatCheckSummary(profile: DepartmentProfile, fines: ActiveFine[]): string[] {
  const surcharges = fines.filter((f) => f.surcharge).length
  const mandatory = fines.filter((f) => f.mustAppear).length
  const exceptions = fines.filter((f) => f.noCourtCost).length
  const overrides = fines.filter((f) => !f.noCourtCost && f.courtCost).length
  return [
    `Court costs: ${profile.courtCost.toFixed(2)}`,
    `Courthouse presets: ${profile.courtPresets?.length ?? 0} configured`,
    `Fine schedules: ${fines.length} ${fines.length === 1 ? 'entry' : 'entries'}${surcharges ? ` · ${surcharges} surcharge${surcharges === 1 ? '' : 's'}` : ''}${mandatory ? ` · ${mandatory} mandatory appearance${mandatory === 1 ? '' : 's'}` : ''}${exceptions ? ` · ${exceptions} court-cost exception${exceptions === 1 ? '' : 's'}` : ''}${overrides ? ` · ${overrides} override${overrides === 1 ? '' : 's'}` : ''}`,
    `Speeding fines: ${profile.speedBands.length} ${profile.speedBands.length === 1 ? 'band' : 'bands'}`,
    `School-zone penalties: +$${profile.schoolZoneAdd.toFixed(2)}`,
    `Local ordinances: ${[profile.ordinances.traffic, profile.ordinances.criminal].filter(Boolean).join(' · ') || 'None configured'}`,
    'Excludes personal citations, drafts, citizen information and unrelated personal settings',
  ]
}

export function DepartmentProfileSettings({
  department,
  onChange,
  activeFines,
  onActiveFinesChange,
  initialExpand = null,
  onConsumedInitialExpand,
  proAccess = true,
}: {
  department: DepartmentProfile | null
  onChange: (profile: DepartmentProfile | null) => void
  activeFines: ActiveFine[]
  onActiveFinesChange: (fines: ActiveFine[]) => void
  initialExpand?: 'name' | 'import' | null
  onConsumedInitialExpand?: () => void
  proAccess?: boolean
}) {
  const [openMain, setOpenMain] = useState(false)
  const [open, setOpen] = useState<Record<SectionKey, boolean>>({
    name: false, courtCost: false, courtScheduling: false, fineSchedule: false, speeding: false, schoolZone: false, ordinances: false,
    additional: false, share: false, import: false, remove: false,
  })
  const [draft, setDraft] = useState<DepartmentDraft>(() => draftFromDepartment(department))
  const [validationError, setValidationError] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const lastEmittedRef = useRef(department ? JSON.stringify(department) : '')
  const [passwordEnabled, setPasswordEnabled] = useState(false)
  const [sharePassword, setSharePassword] = useState('')
  const [sharePasswordConfirm, setSharePasswordConfirm] = useState('')
  const [sharing, setSharing] = useState(false)
  const importInputRef = useRef<HTMLInputElement>(null)
  const [importFileName, setImportFileName] = useState('')
  const [importText, setImportText] = useState('')
  const [importPassword, setImportPassword] = useState('')
  const [importEncrypted, setImportEncrypted] = useState(false)
  const [imported, setImported] = useState<ParsedDepartmentShare | null>(null)
  const [importError, setImportError] = useState('')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [importing, setImporting] = useState(false)
  const [presetEditor, setPresetEditor] = useState<CourthousePreset | null>(null)
  const [presetError, setPresetError] = useState('')

  const summary = useMemo(() => formatCheckSummary(department ?? DEFAULT_DEPARTMENT, activeFines), [department, activeFines])
  const exceptionCount = activeFines.filter((f) => f.noCourtCost).length
  const surchargeCount = activeFines.filter((f) => f.surcharge).length
  const mandatoryCount = activeFines.filter((f) => f.mustAppear).length
  const overrideCount = activeFines.filter((f) => !f.noCourtCost && f.courtCost).length
  const tierCount = new Set(activeFines.map((f) => f.tier).filter(Boolean)).size

  useEffect(() => {
    const incoming = department ? JSON.stringify(department) : ''
    if (incoming === lastEmittedRef.current) return
    lastEmittedRef.current = incoming
    setDraft(draftFromDepartment(department))
  }, [department])

  useEffect(() => {
    if (!initialExpand) return
    setOpenMain(true)
    setOpen((prev) => ({ ...prev, [initialExpand]: true }))
    onConsumedInitialExpand?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialExpand])

  if (!proAccess) {
    return (
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70" aria-label="Department Profile" data-department-pro-locked>
        <div className="px-4 py-3">
          <p className="text-[16px] font-semibold text-slate-100">Department Profile</p>
          <p className="mt-0.5 text-[13px] text-slate-400">{department ? (department.shortName || department.name) : 'No Department Configured'}</p>
        </div>
        <div className="border-t border-slate-800 px-4 pb-4 pt-3">
          <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-[12px] leading-snug text-amber-100">
            <b>CopHub Pro required.</b> Creating, editing, importing, sharing or activating a department profile, fine schedule, speeding fines, school-zone penalties and local ordinances requires an active Pro membership. Your existing department profile and fine schedule are preserved and return when Pro is active.
          </p>
          {department && (
            <div className="mt-3 text-[12px] leading-snug text-slate-300" data-department-readonly-summary>
              <p><b>{department.name}</b>{department.shortName ? ` (${department.shortName})` : ''}</p>
              <p className="mt-1">Court costs: ${department.courtCost.toFixed(2)} · {activeFines.length} imported fine schedule {activeFines.length === 1 ? 'entry' : 'entries'} · {department.speedBands.length} speeding {department.speedBands.length === 1 ? 'band' : 'bands'}</p>
              <p className="mt-1 text-slate-400">Read-only while Pro is inactive. Existing citations, court appointments and profile data are not deleted.</p>
            </div>
          )}
        </div>
      </section>
    )
  }

  function toggle(key: SectionKey) {
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  function commit(next: DepartmentDraft) {
    setDraft(next)
    setStatus('')
    const name = next.name.trim()
    const courtCost = Number(next.courtCost)
    if (!name) {
      setValidationError(department ? 'Department name is required to save changes.' : 'Enter a department name to create a department profile.')
      return
    }
    if (next.courtCost.trim() === '' || !Number.isFinite(courtCost) || courtCost < 0 || courtCost > 2000) {
      setValidationError('Enter court costs as a number between 0 and 2000. Court costs are never invented automatically.')
      return
    }
    const schoolZoneAdd = next.schoolZoneAdd.trim() === '' ? 0 : Number(next.schoolZoneAdd)
    if (!Number.isFinite(schoolZoneAdd) || schoolZoneAdd < 0 || schoolZoneAdd > 2000) {
      setValidationError('School-zone penalty must be a number between 0 and 2000.')
      return
    }
    const bands: SpeedBand[] = []
    for (let i = 0; i < next.speedBands.length; i++) {
      const band = next.speedBands[i].band.trim()
      const fine = next.speedBands[i].fine.trim()
      if (!band && !fine) continue
      if (!band) { setValidationError(`Speeding band ${i + 1} needs a label.`); return }
      if (fine !== 'M/A' && !/^\$\d+(?:\.\d{1,2})?$/.test(fine)) { setValidationError(`Speeding fine for "${band}" must be a dollar amount like $75.00 or M/A.`); return }
      bands.push({ band, fine })
    }
    const profile: DepartmentProfile = {
      schema: 1,
      id: department?.id || slug(name),
      name,
      shortName: next.shortName.trim() || name,
      city: next.city.trim(),
      state: next.state.trim(),
      courtCost,
      schoolZoneAdd,
      speedBands: bands,
      ordinances: { traffic: next.ordinancesTraffic.trim(), criminal: next.ordinancesCriminal.trim() },
      notes: next.notes.trim().slice(0, 300),
      courtPresets: next.courtPresets.map((c) => ({ ...c, courtDays: [...c.courtDays] })),
      revision: new Date().toISOString(),
    }
    const parsed = parseDepartmentProfile(profile)
    if (!parsed.ok) { setValidationError(parsed.error); return }
    setValidationError('')
    const saved = { ...parsed.profile, revision: profile.revision }
    lastEmittedRef.current = JSON.stringify(saved)
    saveDepartmentProfile(saved)
    onChange(saved)
  }

  function updateDraft(patch: Partial<DepartmentDraft>) {
    commit({ ...draft, ...patch })
  }

  function setBand(index: number, patch: Partial<DraftBand>) {
    updateDraft({ speedBands: draft.speedBands.map((b, i) => (i === index ? { ...b, ...patch } : b)) })
  }

  async function shareProfile() {
    if (!department || sharing) return
    setError(''); setStatus('')
    if (passwordEnabled) {
      if (sharePassword.length < 8) { setError('Password must be at least 8 characters. Leave password protection off to share without a password.'); return }
      if (sharePassword !== sharePasswordConfirm) { setError('Passwords do not match.'); return }
    }
    setSharing(true)
    try {
      const file = await createDepartmentShareFile(department, activeFines, { password: passwordEnabled ? sharePassword : undefined })
      const result = await saveBackupFile(file.content, file.fileName)
      if (result === 'cancelled') { setStatus('Share cancelled. No file was sent or downloaded.'); return }
      setSharePassword(''); setSharePasswordConfirm('')
      setStatus(result === 'shared' ? `Shared ${file.fileName} with the device share sheet.` : `Downloaded ${file.fileName}. You can text, email or AirDrop the file to another officer.`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not share department profile.')
    } finally { setSharing(false) }
  }

  async function chooseImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    setImportError(''); setStatus(''); setConfirmReplace(false); setImported(null); setImportEncrypted(false); setImportPassword('')
    if (!file) return
    if (file.size === 0) { setImportError('The selected file is empty.'); setImportFileName(file.name); setImportText(''); return }
    if (file.size > 2_000_000) { setImportError('Department profile file is too large.'); setImportFileName(file.name); setImportText(''); return }
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '')
      setImportFileName(file.name); setImportText(text)
      try {
        const parsed = await parseDepartmentShareFile(text)
        if (parsed.profile) setImported(parsed)
        else setImportError('This file contains no department profile.')
      } catch (err) {
        const msg = (err as Error)?.message || 'Could not read department profile file.'
        if (/password protected/i.test(msg)) { setImportEncrypted(true); setImportError('This department profile is password protected. Enter the password from the officer who shared it.') }
        else setImportError(msg)
      }
    } catch {
      setImportError('Could not read the selected file.')
    }
  }

  async function unlockImport() {
    if (!importText || importing) return
    setImportError(''); setImporting(true)
    try {
      const parsed = await parseDepartmentShareFile(importText, importPassword)
      if (!parsed.profile) throw new Error('This file contains no department profile.')
      setImported(parsed); setImportEncrypted(false)
    } catch (err) {
      setImportError((err as Error)?.message || 'Incorrect password or corrupted backup.')
    } finally { setImporting(false) }
  }

  function applyImported() {
    if (!imported?.profile) return
    saveDepartmentProfile(imported.profile)
    onChange(imported.profile)
    if (imported.fineSchedule !== undefined) {
      saveActiveFines(imported.fineSchedule)
      onActiveFinesChange(imported.fineSchedule)
    }
    markDepartmentPromptSeen('import')
    setImported(null); setImportText(''); setImportFileName(''); setImportPassword(''); setConfirmReplace(false); setImportError('')
    setStatus(`Imported department profile: ${imported.profile.name}. This is an independent copy on this device and will not automatically synchronize with other officers.`)
  }

  function removeProfile() {
    clearDepartmentProfile()
    onChange(null)
    setOpenMain(false)
    setDraft(draftFromDepartment(null))
    setStatus('Department profile removed. No department defaults are active.')
  }

  function newPresetTemplate(): CourthousePreset {
    return { id: '', name: '', menuLabel: '', appointmentType: '', address: '', courtroom: '', courtDays: [], defaultStartTime: '', defaultEndTime: '', reminderMinutes: null, timezone: DEFAULT_COURT_TIMEZONE }
  }

  function savePresetEditor() {
    if (!presetEditor) return
    const name = presetEditor.name.trim()
    if (!name) { setPresetError('Enter a courthouse display name.'); return }
    const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/
    if (presetEditor.defaultStartTime && !timeRe.test(presetEditor.defaultStartTime)) { setPresetError('Enter a valid default start time or leave it blank.'); return }
    if (presetEditor.defaultEndTime && !timeRe.test(presetEditor.defaultEndTime)) { setPresetError('Enter a valid default end time or leave it blank.'); return }
    const tz = presetEditor.timezone.trim() || DEFAULT_COURT_TIMEZONE
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date()) } catch { setPresetError('Enter a valid IANA time zone, such as America/Chicago.'); return }
    const existing = draft.courtPresets.filter((p) => p.id !== presetEditor.id)
    let id = presetEditor.id || 'court-' + slug(name)
    let n = 2
    while (existing.some((p) => p.id === id)) id = 'court-' + slug(name) + '-' + (n++)
    const preset: CourthousePreset = {
      ...presetEditor, id, name, menuLabel: presetEditor.menuLabel.trim(),
      address: presetEditor.address.trim(), courtroom: presetEditor.courtroom.trim(),
      courtDays: Array.from(new Set(presetEditor.courtDays)).sort((a, b) => a - b), timezone: tz,
    }
    const next = presetEditor.id ? draft.courtPresets.map((p) => (p.id === presetEditor.id ? preset : p)) : [...draft.courtPresets, preset]
    updateDraft({ courtPresets: next })
    setPresetError('')
    setPresetEditor(null)
  }

  function removePreset(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Remove this courthouse preset? Saved court appointments and their addresses are not changed.')) return
    updateDraft({ courtPresets: draft.courtPresets.filter((p) => p.id !== id) })
    if (presetEditor?.id === id) setPresetEditor(null)
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/70" aria-label="Department Profile">
      <button
        type="button"
        aria-expanded={openMain}
        aria-label="Department Profile"
        onClick={() => setOpenMain((v) => !v)}
        className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 shrink-0 fill-none stroke-blue-400 stroke-[1.7]"><path d="M4 21V8l8-4 8 4v13" /><path d="M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01" strokeLinecap="round" /></svg>
        <span className="min-w-0 grow">
          <span className="block text-[16px] font-semibold text-slate-100">Department Profile</span>
          <span className="mt-0.5 block truncate text-[13px] text-slate-400">{department ? (department.shortName || department.name) : 'No Department Configured'}</span>
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2 transition-transform ${openMain ? 'rotate-90' : ''}`}><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>

      <div hidden={!openMain} className="border-t border-slate-800 px-4 pb-4">
        {validationError && <p role="alert" className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2 text-[12px] text-amber-200">{validationError}</p>}
        {!department && <p className="mt-3 text-[12px] leading-snug text-slate-400">Set up your department below. Department configuration is optional and never blocks statewide legal search.</p>}
        <FeatureNote dataKind="department-profile">{DEPARTMENT_WARNING} Department profiles are user-supplied/imported and are not certified by CopHub LLC or an agency. Sharing a department profile does not constitute agency endorsement. Do not include confidential law enforcement information, citizen records or restricted data in shared department profiles.</FeatureNote>
        <div className="mt-2 divide-y divide-slate-800/80">
          {SECTIONS.map(({ key, label }) => {
            const isOpen = open[key]
            const isDestructive = key === 'remove'
            return (
              <div key={key}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={label}
                  onClick={() => toggle(key)}
                  className={`flex min-h-[50px] w-full items-center justify-between gap-2 py-3 text-left text-[15px] font-semibold ${isDestructive ? 'text-red-300' : 'text-slate-100'}`}
                >
                  <span>{label}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2 transition-transform ${isOpen ? 'rotate-90' : ''}`}><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
                <div hidden={!isOpen} className="pb-4">
                  {key === 'name' && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">Department name
                        <input aria-label="Department name" value={draft.name} onChange={(e) => updateDraft({ name: e.target.value })} className={inputClass} placeholder="e.g. Atchison Police Department" />
                      </label>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Short name
                        <input aria-label="Department short name" value={draft.shortName} onChange={(e) => updateDraft({ shortName: e.target.value })} className={inputClass} placeholder="e.g. Atchison PD" />
                      </label>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">City
                        <input aria-label="Department city" value={draft.city} onChange={(e) => updateDraft({ city: e.target.value })} className={inputClass} placeholder="City" />
                      </label>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">State
                        <input aria-label="Department state" value={draft.state} onChange={(e) => updateDraft({ state: e.target.value })} className={inputClass} placeholder="KS" />
                      </label>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Notes
                        <input aria-label="Department notes" value={draft.notes} onChange={(e) => updateDraft({ notes: e.target.value })} className={inputClass} placeholder="Optional" />
                      </label>
                      {department?.revision && <p className="text-[11px] text-slate-500 sm:col-span-2">Profile revision: {revisionLabel(department.revision)}. Changes save automatically on this device.</p>}
                    </div>
                  )}
                  {key === 'courtCost' && (
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Manual court cost
                        <input aria-label="Court costs" type="number" inputMode="decimal" min="0" step="0.01" value={draft.courtCost} onChange={(e) => updateDraft({ courtCost: e.target.value })} className={inputClass} placeholder="e.g. 80.50" />
                      </label>
                      <p className="mt-2 text-[12px] leading-snug text-slate-400">Independent of imported fine sheets. Edit this any time without reimporting fines. Never invented automatically.</p>
                      <ul className="mt-2 space-y-1 text-[11px] text-slate-500">
                        <li><b className="text-slate-400">Base fine:</b> offense fine from the card or imported schedule.</li>
                        <li><b className="text-slate-400">Court costs:</b> this manual amount, or an imported per-offense override/exception.</li>
                        <li><b className="text-slate-400">Additional fees:</b> imported surcharges attached to fine-schedule entries.</li>
                        <li><b className="text-slate-400">Total payable:</b> base fine + additional fees + court costs; court costs are applied once per citation, never duplicated.</li>
                        <li><b className="text-slate-400">Mandatory court appearance (M/A):</b> no payable fine total; the card and basket flag it as reference-only.</li>
                      </ul>
                    </div>
                  )}
                  {key === 'courtScheduling' && (
                    <div data-court-scheduling-defaults>
                      <p className="mb-2 text-[12px] leading-snug text-slate-400">Configure this department&apos;s courthouse presets and court scheduling preferences. Values here are owner-provided department preferences, not independently verified official court information. Presets are included in profile sharing, import/export, encrypted backups and restore, and work offline.</p>
                      {presetError && <p role="alert" className="mb-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-[12px] text-red-200">{presetError}</p>}
                      {!draft.courtPresets.length && !presetEditor && <p className="mb-2 text-[12px] text-slate-500">No courthouse presets configured. Add a courthouse to make it available in the Court Appointment dropdown.</p>}
                      <div className="space-y-2">
                        {draft.courtPresets.map((p) => (
                          <div key={p.id} className="rounded-xl border border-slate-700 bg-slate-900/60 p-3" data-court-preset={p.id}>
                            <p className="text-[14px] font-semibold text-slate-100">{p.name}</p>
                            <p className="mt-0.5 text-[11px] leading-snug text-slate-400">
                              {p.menuLabel && p.menuLabel !== p.name ? 'Menu label: ' + p.menuLabel + ' · ' : ''}
                              {p.appointmentType ? APPOINTMENT_TYPES.find((t) => t.id === p.appointmentType)?.label || p.appointmentType : 'No default appointment type'}
                              {p.courtDays.length ? ' · ' + p.courtDays.map((d) => WEEKDAY_NAMES[d]).join(', ') : ''}
                              {p.defaultStartTime ? ' · ' + formatTime12(p.defaultStartTime) : ''}
                              {p.defaultEndTime ? '–' + formatTime12(p.defaultEndTime) : ''}
                              {p.reminderMinutes !== null ? ' · Reminder ' + (p.reminderMinutes === 1440 ? '1 day before' : p.reminderMinutes === 60 ? '1 hour before' : p.reminderMinutes + ' min before') : ''}
                              {' · ' + p.timezone}
                            </p>
                            {p.address && <p className="mt-0.5 text-[12px] text-slate-300">{p.address}{p.courtroom ? ' · ' + p.courtroom : ''}</p>}
                            <div className="mt-2 flex gap-2">
                              <button type="button" onClick={() => { setPresetError(''); setPresetEditor({ ...p, courtDays: [...p.courtDays] }) }} className={`${secondaryButton} min-h-9 flex-1 text-[13px]`}>Edit</button>
                              <button type="button" onClick={() => removePreset(p.id)} className="min-h-9 flex-1 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[13px] font-semibold text-red-200">Remove</button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {presetEditor && (
                        <div className="mt-2 rounded-xl border border-blue-500/40 bg-slate-900/70 p-3" data-preset-editor>
                          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-slate-400">{presetEditor.id ? 'Edit courthouse preset' : 'Add courthouse preset'}</p>
                          <div className="grid gap-2">
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Courthouse display name
                              <input aria-label="Courthouse display name" value={presetEditor.name} onChange={(e) => setPresetEditor({ ...presetEditor, name: e.target.value })} className={inputClass} placeholder="e.g. Atchison Municipal Court" />
                            </label>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Dropdown label (optional)
                              <input aria-label="Courthouse dropdown label" value={presetEditor.menuLabel} onChange={(e) => setPresetEditor({ ...presetEditor, menuLabel: e.target.value })} className={inputClass} placeholder="e.g. Municipal Court" />
                            </label>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Appointment type
                              <select aria-label="Courthouse appointment type" value={presetEditor.appointmentType} onChange={(e) => setPresetEditor({ ...presetEditor, appointmentType: e.target.value as AppointmentType | '' })} className={inputClass}>
                                <option value="">No default (keep officer&apos;s selection)</option>
                                {APPOINTMENT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                              </select>
                            </label>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Court address
                              <input aria-label="Courthouse address" value={presetEditor.address} onChange={(e) => setPresetEditor({ ...presetEditor, address: e.target.value })} className={inputClass} placeholder="Optional" />
                            </label>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Courtroom
                              <input aria-label="Courthouse courtroom" value={presetEditor.courtroom} onChange={(e) => setPresetEditor({ ...presetEditor, courtroom: e.target.value })} className={inputClass} placeholder="Optional" />
                            </label>
                            <fieldset className="rounded-xl border border-slate-800 p-2">
                              <legend className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Preferred court day(s)</legend>
                              <div className="flex flex-wrap gap-1.5">
                                {WEEKDAY_NAMES.map((name, idx) => {
                                  const checked = presetEditor.courtDays.includes(idx)
                                  return <label key={idx} className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-[12px] ${checked ? 'border-blue-500/60 bg-blue-500/15 text-blue-100' : 'border-slate-700 text-slate-300'}`}><input type="checkbox" checked={checked} onChange={() => setPresetEditor({ ...presetEditor, courtDays: checked ? presetEditor.courtDays.filter((d) => d !== idx) : [...presetEditor.courtDays, idx] })} />{name.slice(0, 3)}</label>
                                })}
                              </div>
                            </fieldset>
                            <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                              <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Default start time
                                <input aria-label="Courthouse default start time" type="time" value={presetEditor.defaultStartTime} onChange={(e) => setPresetEditor({ ...presetEditor, defaultStartTime: e.target.value })} className={inputClass} />
                              </label>
                              <label className="block min-w-0 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Default end time (optional)
                                <input aria-label="Courthouse default end time" type="time" value={presetEditor.defaultEndTime} onChange={(e) => setPresetEditor({ ...presetEditor, defaultEndTime: e.target.value })} className={inputClass} />
                              </label>
                            </div>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Default reminder (optional)
                              <select aria-label="Courthouse default reminder" value={presetEditor.reminderMinutes === null ? 'none' : String(presetEditor.reminderMinutes)} onChange={(e) => setPresetEditor({ ...presetEditor, reminderMinutes: e.target.value === 'none' ? null : Number(e.target.value) })} className={inputClass}>
                                {REMINDER_OPTIONS.map((r) => <option key={String(r.value)} value={r.value === null ? 'none' : String(r.value)}>{r.value === null ? 'No default reminder' : r.label}</option>)}
                              </select>
                            </label>
                            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Time zone
                              <input aria-label="Courthouse time zone" value={presetEditor.timezone} onChange={(e) => setPresetEditor({ ...presetEditor, timezone: e.target.value })} className={inputClass} placeholder="America/Chicago" />
                            </label>
                          </div>
                          <div className="mt-2 flex gap-2">
                            <button type="button" onClick={() => { setPresetError(''); setPresetEditor(null) }} className={`${secondaryButton} flex-1`}>Cancel</button>
                            <button type="button" onClick={savePresetEditor} className={`${primaryButton} flex-1`}>Save Courthouse Preset</button>
                          </div>
                        </div>
                      )}
                      {!presetEditor && (
                        <button type="button" onClick={() => { setPresetError(''); setPresetEditor(newPresetTemplate()) }} className={`${secondaryButton} mt-2 w-full`}>Add Courthouse Preset</button>
                      )}
                    </div>
                  )}
                  {key === 'fineSchedule' && (
                    <div>
                      <p className="mb-3 text-[12px] leading-snug text-slate-400">Import or manage your department&apos;s fine schedule.</p>
                      <FineSchedulePanel onActiveChange={onActiveFinesChange} />
                    </div>
                  )}
                  {key === 'speeding' && (
                    <div>
                      <p className="text-[12px] text-slate-400">Configure speeding brackets and fines for this department. Use M/A for mandatory appearance.</p>
                      <div className="mt-2 space-y-2">
                        {draft.speedBands.map((b, i) => (
                          <div key={i} className="grid grid-cols-[1fr_120px_auto] items-center gap-2">
                            <input aria-label={`Speeding band ${i + 1} label`} value={b.band} onChange={(e) => setBand(i, { band: e.target.value })} className={inlineInput} placeholder="e.g. 16–20 mph" />
                            <input aria-label={`Speeding fine ${i + 1}`} value={b.fine} onChange={(e) => setBand(i, { fine: e.target.value })} className={inlineInput} placeholder="$75.00 or M/A" />
                            <button type="button" aria-label={`Remove speeding band ${i + 1}`} onClick={() => updateDraft({ speedBands: draft.speedBands.filter((_, x) => x !== i) })} className="min-h-9 rounded-lg border border-slate-700 bg-slate-800 px-2 text-xs text-slate-300">Remove</button>
                          </div>
                        ))}
                        {!draft.speedBands.length && <p className="text-[12px] text-slate-500">No speeding bands configured.</p>}
                      </div>
                      <button type="button" onClick={() => updateDraft({ speedBands: [...draft.speedBands, { band: '', fine: '' }] })} className={`${secondaryButton} mt-2`}>Add Speeding Band</button>
                    </div>
                  )}
                  {key === 'schoolZone' && (
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">School-zone penalty add-on
                      <input aria-label="School-zone penalty" type="number" inputMode="decimal" min="0" step="0.01" value={draft.schoolZoneAdd} onChange={(e) => updateDraft({ schoolZoneAdd: e.target.value })} className={inputClass} placeholder="e.g. 10.00" />
                      <span className="mt-1 block text-[12px] font-normal normal-case tracking-normal text-slate-400">Added once when the school-zone option is selected in the speeding calculator.</span>
                    </label>
                  )}
                  {key === 'ordinances' && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Traffic ordinance
                        <input aria-label="Traffic ordinance" value={draft.ordinancesTraffic} onChange={(e) => updateDraft({ ordinancesTraffic: e.target.value })} className={inputClass} placeholder="e.g. Ord. 6667" />
                      </label>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Criminal ordinance
                        <input aria-label="Criminal ordinance" value={draft.ordinancesCriminal} onChange={(e) => updateDraft({ ordinancesCriminal: e.target.value })} className={inputClass} placeholder="e.g. Ord. 6666" />
                      </label>
                    </div>
                  )}
                  {key === 'additional' && (
                    <div className="text-[12px] text-slate-400">
                      <p>Surcharges, mandatory appearances, court-cost exceptions and overrides come from active fine-schedule entries.</p>
                      <div className="mt-2 grid grid-cols-2 gap-2 text-[12px]">
                        <div className="rounded-xl bg-slate-800/70 p-2"><b className="block text-slate-200">{surchargeCount}</b>Surcharge entries</div>
                        <div className="rounded-xl bg-slate-800/70 p-2"><b className="block text-slate-200">{mandatoryCount}</b>Mandatory appearances</div>
                        <div className="rounded-xl bg-slate-800/70 p-2"><b className="block text-slate-200">{exceptionCount}</b>Court-cost exceptions</div>
                        <div className="rounded-xl bg-slate-800/70 p-2"><b className="block text-slate-200">{overrideCount}</b>Court-cost overrides</div>
                      </div>
                      <p className="mt-2">{tierCount ? `${tierCount} named fine tier${tierCount === 1 ? '' : 's'} configured. ` : ''}Edit entries in Fine Schedule above. Total payable = base fine + additional fees + court costs; M/A is not a payable fine.</p>
                      <button type="button" onClick={() => setOpen((prev) => ({ ...prev, fineSchedule: true }))} className={`${secondaryButton} mt-2`}>Open Fine Schedule Manager</button>
                    </div>
                  )}
                  {key === 'share' && (
                    <div>
                      <p className="text-[13px] leading-snug text-slate-300">Share your department&apos;s configuration with other officers so they don&apos;t have to enter everything manually.</p>
                      {department ? (
                        <div className="mt-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
                          <p className="text-[15px] font-semibold text-slate-100">{department.shortName || department.name}</p>
                          <p className="text-[11px] text-slate-500">Profile revision {revisionLabel(department.revision)}</p>
                          <ul className="mt-2 space-y-1 text-[12px] text-slate-300">
                            <li>✓ Court costs</li>
                            <li>✓ Imported fine schedules ({activeFines.length} {activeFines.length === 1 ? 'entry' : 'entries'})</li>
                            <li>✓ Tiers, surcharges, mandatory appearances &amp; court-cost exceptions</li>
                            <li>✓ Speeding fines ({department.speedBands.length} bands)</li>
                            <li>✓ School-zone penalties</li>
                            <li>✓ Local ordinances</li>
                            <li>✓ Courthouse presets &amp; court scheduling defaults ({department.courtPresets?.length ?? 0})</li>
                          </ul>
                          <div className="mt-3 flex items-start justify-between gap-3 border-t border-slate-800 pt-3">
                            <div>
                              <p className="text-[14px] font-semibold text-slate-100">Password protection</p>
                              <p className="mt-0.5 text-[11px] leading-snug text-slate-400">Optional. Recipients need this password to import the file. It protects only the exported file and is not an app login password. A forgotten export password cannot be recovered.</p>
                            </div>
                            <ToggleSwitch checked={passwordEnabled} onChange={() => { setPasswordEnabled((v) => !v); setSharePassword(''); setSharePasswordConfirm('') }} label="Password protection" className="mt-1" />
                          </div>
                          {passwordEnabled && (
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Export password (min 8 characters)
                                <input id="department-share-password" type="password" autoComplete="new-password" value={sharePassword} onChange={(e) => setSharePassword(e.target.value)} className={fieldClassForShare} />
                              </label>
                              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Confirm export password
                                <input id="department-share-password-confirm" type="password" autoComplete="new-password" value={sharePasswordConfirm} onChange={(e) => setSharePasswordConfirm(e.target.value)} className={fieldClassForShare} />
                              </label>
                              <p className="text-[11px] text-amber-200/80 sm:col-span-2">This password protects the exported file only — it is not an app login. Forgotten export passwords cannot be recovered.</p>
                            </div>
                          )}
                          <ExportNotice dataKind="department-profile-share">Department profile files contain department configuration and fine schedules, not personal citations, drafts or citizen information. Do not include confidential agency information, and share any export password separately from the file.</ExportNotice>
                          <button type="button" disabled={sharing} onClick={() => void shareProfile()} className={`${primaryButton} mt-3`}>{sharing ? 'Preparing…' : 'Share Department Profile'}</button>
                          <p className="mt-2 text-[11px] leading-snug text-slate-500">Uses your device&apos;s share sheet (text, email, AirDrop and other apps) when supported, with a file download fallback. Personal citations, drafts, citizen information and unrelated personal settings are never included.</p>
                        </div>
                      ) : <p className="mt-2 text-[12px] text-amber-200/80">Set up or import a department profile before sharing.</p>}
                    </div>
                  )}
                  {key === 'import' && (
                    <div>
                      <p className="text-[13px] leading-snug text-slate-300">Received a department profile by text, email, AirDrop or another app? Save the file to your device, choose it below, preview the department name and configuration, then confirm the import. Any exported KSA Lookup or CopHub profile file is accepted (including .ksa-dept-profile, .ksa-dept-backup and .json); file contents are validated securely after selection.</p>
                      <ExportNotice dataKind="department-profile-import">Importing replaces or updates the department profile on this device. Verify the imported fines, court costs, ordinances and court defaults with your agency or court before use; imported profiles are not officially certified.</ExportNotice>
                      <button type="button" onClick={() => { setImportError(''); setStatus(''); importInputRef.current?.click() }} className={`${secondaryButton} mt-2 w-full`}>Choose Department Profile File</button>
                      <input ref={importInputRef} type="file" aria-label="Choose department profile file" className="hidden" onChange={(e) => void chooseImportFile(e)} />
                      {importFileName && <p className="mt-1 break-all text-[11px] text-slate-400">Selected: {importFileName}</p>}
                      {importError && <p role="alert" className="mt-2 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-[12px] text-red-200">{importError}</p>}
                      {importEncrypted && importText && (
                        <div className="mt-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3">
                          <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">Profile password
                            <input id="department-import-password" type="password" autoComplete="off" value={importPassword} onChange={(e) => setImportPassword(e.target.value)} className={fieldClassForShare} placeholder="Password from the sharing officer" />
                          </label>
                          <button type="button" disabled={importing} onClick={() => void unlockImport()} className={`${primaryButton} mt-2`}>{importing ? 'Unlocking…' : 'Unlock & Preview'}</button>
                        </div>
                      )}
                      {imported?.profile && (
                        <div className="mt-3 rounded-2xl border border-slate-700 bg-slate-900/80 p-3" aria-label="Imported department profile preview">
                          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Import preview</p>
                          <p className="mt-1 text-[18px] font-bold text-slate-100">{imported.profile.name}</p>
                          <p className="text-[11px] text-slate-500">Profile revision {revisionLabel(imported.revision || imported.profile.revision)}{imported.encrypted ? ' · Password protected' : ''}</p>
                          <ul className="mt-2 space-y-1 text-[12px] text-slate-300">
                            {formatCheckSummary(imported.profile, imported.fineSchedule ?? []).map((line) => <li key={line}>• {line}</li>)}
                          </ul>
                          {!department ? (
                            <button type="button" onClick={applyImported} className={`${primaryButton} mt-3`}>Import Department Profile</button>
                          ) : !confirmReplace ? (
                            <button type="button" onClick={() => setConfirmReplace(true)} className={`${primaryButton} mt-3`}>Replace Department Settings</button>
                          ) : (
                            <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2">
                              <p className="text-[12px] text-amber-200">Replace your current department settings ({department.shortName || department.name}){imported.fineSchedule !== undefined ? ' and active fine schedule' : ''}? Your personal citations and drafts are not affected.</p>
                              <div className="mt-2 flex gap-2">
                                <button type="button" onClick={() => setConfirmReplace(false)} className={`${secondaryButton} flex-1`}>Cancel</button>
                                <button type="button" onClick={applyImported} className="min-h-10 flex-1 rounded-xl border border-red-500 bg-red-600 px-3 py-2 text-sm font-semibold text-white">Confirm Replace</button>
                              </div>
                            </div>
                          )}
                          {!confirmReplace && <button type="button" onClick={() => { setImported(null); setImportText(''); setImportFileName(''); setImportPassword(''); setImportError('') }} className={`${secondaryButton} mt-2 w-full`}>Cancel</button>}
                          <p className="mt-2 text-[11px] leading-snug text-slate-500">Imported profiles are independent local copies and do not automatically synchronize with other officers. Distribute an updated profile whenever your department changes its fine schedule or court costs.</p>
                        </div>
                      )}
                      <details className="mt-2 rounded-xl border border-slate-800 bg-slate-900/50 p-2 text-[11px] text-slate-400">
                        <summary className="cursor-pointer font-semibold text-slate-300">Receiving a profile file</summary>
                        <ol className="mt-1.5 list-decimal space-y-1 pl-4"><li>Receive the file by text, email, AirDrop or another sharing method and save it to your device.</li><li>Open CopHub and go to Settings → Department Profile → Import Department Profile.</li><li>Choose the file, preview the configuration, enter a password only if encrypted, and confirm.</li></ol>
                      </details>
                    </div>
                  )}
                  {key === 'remove' && (
                    <div>
                      {department ? (
                        <>
                          <p className="text-[12px] text-slate-400">Removes the department profile and returns to no department-specific fines or court costs. Personal citations, drafts and statewide search are not affected.</p>
                          <button type="button" onClick={removeProfile} className="mt-2 min-h-10 w-full rounded-xl border border-red-500/50 bg-red-500/10 px-3 py-2 text-sm font-semibold text-red-200">Remove Department Profile</button>
                        </>
                      ) : <p className="text-[12px] text-slate-500">No department profile is configured.</p>}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-2 text-sm text-emerald-200">{status}</p>}
      </div>
    </section>
  )
}

const fieldClassForShare = 'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'
