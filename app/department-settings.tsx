'use client'

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { DEFAULT_DEPARTMENT, clearDepartmentProfile, departmentProfileFile, saveDepartmentProfile, type DepartmentProfile } from '../lib/departments'
import { DEPARTMENT_BACKUP_MIN_PASSWORD, decryptDepartmentBackup, encryptDepartmentBackup } from '../lib/department-backup'
import { saveBackupFile } from '../lib/citations-backup'
import { saveLegalPreferences, type LegalPreferences } from '../lib/legal-database'

const fieldClass = 'mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500'

export function DepartmentProfileSettings({ department, onChange, legalPrefs, onLegalPrefsChange }: { department: DepartmentProfile | null; onChange: (profile: DepartmentProfile | null) => void; legalPrefs?: LegalPreferences; onLegalPrefsChange?: (prefs: LegalPreferences) => void }) {
  const [exportPassword, setExportPassword] = useState('')
  const [exporting, setExporting] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importPassword, setImportPassword] = useState('')
  const [importing, setImporting] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  async function exportProfile(e: FormEvent) {
    e.preventDefault()
    if ((!department && !legalPrefs) || exporting) return
    setError(''); setStatus('')
    if (exportPassword.length < DEPARTMENT_BACKUP_MIN_PASSWORD) {
      setError(`Backup password must be at least ${DEPARTMENT_BACKUP_MIN_PASSWORD} characters.`)
      return
    }
    setExporting(true)
    try {
      const { fileName, content } = await encryptDepartmentBackup(department, exportPassword, new Date().toISOString(), legalPrefs)
      const result = await saveBackupFile(content, fileName)
      if (result === 'cancelled') { setStatus('Export cancelled.'); return }
      setExportPassword('')
      const what = department ? 'department profile' : 'settings'
      setStatus(result === 'shared' ? `Shared encrypted ${what} ${fileName}.` : `Exported encrypted ${what} to ${fileName}.`)
    } catch (err) {
      setError((err as Error)?.message || 'Could not export department profile.')
    } finally { setExporting(false) }
  }

  function chooseFile(e: ChangeEvent<HTMLInputElement>) {
    setError(''); setStatus('')
    setImportFile(e.target.files?.[0] ?? null)
    setImportPassword('')
    e.target.value = ''
  }

  async function importProfile(e: FormEvent) {
    e.preventDefault()
    if (!importFile || importing) return
    setError(''); setStatus('')
    if (!importPassword) { setError('Enter the backup password.'); return }
    setImporting(true)
    try {
      const text = await importFile.text()
      if (text.length > 200_000) throw new Error('Backup file is too large.')
      const backup = await decryptDepartmentBackup(text, importPassword)
      if (backup.profile) {
        saveDepartmentProfile(backup.profile)
        onChange(backup.profile)
      }
      if (backup.legalPreferences) {
        const saved = saveLegalPreferences(backup.legalPreferences)
        onLegalPrefsChange?.(saved)
      }
      setImportFile(null); setImportPassword('')
      setStatus(backup.profile ? `Imported encrypted department profile: ${backup.profile.name}.${backup.legalPreferences ? ' Legal Database preferences restored.' : ''}` : 'Imported encrypted Legal Database preferences.')
    } catch (err) {
      setError((err as Error)?.message || 'Could not import department profile. Existing profile was not changed.')
    } finally { setImporting(false) }
  }

  function useAtchison() {
    setError(''); setStatus('')
    saveDepartmentProfile(DEFAULT_DEPARTMENT)
    onChange(DEFAULT_DEPARTMENT)
    setStatus('Atchison PD profile selected.')
  }

  function removeProfile() {
    setError(''); setStatus('')
    clearDepartmentProfile()
    onChange(null)
    setStatus('Department profile removed. No Atchison defaults are active.')
  }

  return (
    <div className="mt-4">
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Department profile</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
        {department ? (
          <div className="space-y-1 text-sm">
            <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Active profile</span><span className="text-right font-semibold text-slate-100">{department.shortName || department.name}</span></div>
            <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Court cost</span><span className="font-mono text-slate-100">${department.courtCost.toFixed(2)}</span></div>
            <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">School-zone add</span><span className="font-mono text-slate-100">+${department.schoolZoneAdd.toFixed(2)}</span></div>
            <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Speeding bands</span><span className="text-slate-300">{department.speedBands.length} configured</span></div>
            <div className="flex items-baseline justify-between gap-2"><span className="text-slate-400">Ordinances</span><span className="text-right text-slate-300">{department.ordinances.traffic || '—'} traffic{department.ordinances.criminal ? ` · ${department.ordinances.criminal} criminal` : ''}</span></div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">
            <p className="font-semibold">No department configured for this new profile.</p>
            <p className="mt-1 text-[12px] text-amber-200/80">Choose Atchison PD explicitly or import an encrypted department backup. No department defaults are active.</p>
          </div>
        )}

        {(department || legalPrefs) && (
          <form onSubmit={exportProfile} className="mt-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
            <label className="block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Encrypted export password (min {DEPARTMENT_BACKUP_MIN_PASSWORD} characters)</span>
              <input id="department-export-password" type="password" value={exportPassword} onChange={(e) => setExportPassword(e.target.value)} autoComplete="new-password" className={fieldClass} />
            </label>
            <button type="submit" disabled={exporting} className="mt-2 w-full rounded-xl border border-blue-500 bg-blue-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {exporting ? 'Encrypting...' : department ? 'Encrypt & Export Profile' : 'Encrypt & Export Settings'}
            </button>
          </form>
        )}

        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900/50 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Import encrypted department backup</p>
          <button type="button" onClick={() => { setError(''); setStatus(''); inputRef.current?.click() }} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-sm font-semibold text-slate-100">
            Import Department Backup
          </button>
          <input ref={inputRef} type="file" accept=".ksa-dept-backup,application/json" aria-label="Choose encrypted department backup file" className="hidden" onChange={chooseFile} />
          {importFile && (
            <form onSubmit={importProfile} className="mt-2">
              <p className="break-all text-xs text-slate-300">{importFile.name}</p>
              <label className="mt-2 block">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Backup password</span>
                <input id="department-import-password" type="password" value={importPassword} onChange={(e) => setImportPassword(e.target.value)} autoComplete="current-password" className={fieldClass} />
              </label>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => { setImportFile(null); setImportPassword(''); setError('') }} disabled={importing} className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100 disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={importing} className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-2 text-sm font-semibold text-white disabled:opacity-50">{importing ? 'Decrypting...' : 'Decrypt & Import'}</button>
              </div>
            </form>
          )}
        </div>

        <div className="mt-3 flex gap-2">
          {!department && (
            <button type="button" onClick={useAtchison} className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-sm font-semibold text-slate-100">Use Atchison PD</button>
          )}
          {department && (
            <button type="button" onClick={removeProfile} className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-2 text-xs font-semibold text-slate-200">Remove Department Profile</button>
          )}
        </div>
        <p className="mt-3 text-[11px] leading-snug text-slate-500">
          Encrypted settings backups use AES-GCM/PBKDF2 on this device and include the department profile (when configured) plus your Legal Database search preferences. Keep the password safe (it cannot be recovered). Imported profiles stay on this device. Validate a profile against the issuing department before field use.
        </p>
        {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2 text-sm text-red-200">{error}</p>}
        {status && <p role="status" className="mt-3 rounded-xl border border-blue-500/40 bg-blue-600/10 p-2 text-sm text-blue-200">{status}</p>}
      </div>
    </div>
  )
}
