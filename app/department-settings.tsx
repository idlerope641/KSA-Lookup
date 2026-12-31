'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import {
  DEFAULT_DEPARTMENT,
  clearDepartmentProfile,
  departmentMatchesDefault,
  departmentProfileFile,
  parseDepartmentProfile,
  saveDepartmentProfile,
  type DepartmentProfile,
} from '../lib/departments'

const fieldClass =
  'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'

export function DepartmentProfileSettings({
  department,
  onChange,
}: {
  department: DepartmentProfile
  onChange: (profile: DepartmentProfile) => void
}) {
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const isDefault = departmentMatchesDefault(department)

  function exportProfile() {
    setError('')
    setStatus('')
    try {
      const blob = new Blob([JSON.stringify(department, null, 2) + '\n'], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = departmentProfileFile(department)
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setStatus(`Exported ${department.name} profile.`)
    } catch {
      setError('Could not export this profile.')
    }
  }

  async function importProfile(e: ChangeEvent<HTMLInputElement>) {
    setError('')
    setStatus('')
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      if (text.length > 200_000) throw new Error('Profile file is too large.')
      const parsed = parseDepartmentProfile(JSON.parse(text))
      if (!parsed.ok) {
        setError(parsed.error)
        return
      }
      saveDepartmentProfile(parsed.profile)
      onChange(parsed.profile)
      setStatus(`Imported ${parsed.profile.name} profile.`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not import this department profile.')
    }
  }

  function resetDefault() {
    setError('')
    clearDepartmentProfile()
    onChange(DEFAULT_DEPARTMENT)
    setStatus('Restored the default Atchison PD profile.')
  }

  return (
    <div className="mt-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Department profile</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        <div className="space-y-1 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Active profile</span>
            <span className="text-right font-semibold text-slate-100">{department.shortName || department.name}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Court cost</span>
            <span className="font-mono text-slate-100">${department.courtCost.toFixed(2)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">School-zone add</span>
            <span className="font-mono text-slate-100">+${department.schoolZoneAdd.toFixed(2)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Speeding bands</span>
            <span className="text-slate-300">{department.speedBands.length} configured</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-400">Ordinances</span>
            <span className="text-right text-slate-300">
              {department.ordinances.traffic || '—'} traffic
              {department.ordinances.criminal ? ` · ${department.ordinances.criminal} criminal` : ''}
            </span>
          </div>
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={exportProfile}
            className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white"
          >
            Export Profile
          </button>
          <button
            type="button"
            onClick={() => {
              setError('')
              setStatus('')
              inputRef.current?.click()
            }}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-sm font-semibold text-slate-100"
          >
            Import Profile
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          aria-label="Choose department profile file"
          className="hidden"
          onChange={(e) => void importProfile(e)}
        />
        {!isDefault && (
          <button
            type="button"
            onClick={resetDefault}
            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-200"
          >
            Restore Atchison PD Default
          </button>
        )}
        <p className="mt-3 text-[11px] leading-snug text-slate-500">
          Profiles set the court cost, school-zone add, speeding bands, ordinances and labels used by the Speeding calculator
          and citation totals. Imported profiles stay on this device. Validate a profile against the issuing department before
          using it in the field.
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
