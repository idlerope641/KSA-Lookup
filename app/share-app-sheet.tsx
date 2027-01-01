'use client'

import { useEffect, useState } from 'react'
import { createDepartmentShareFile } from '../lib/department-backup'
import { ToggleSwitch } from './toggle-switch'
import { saveBackupFile } from '../lib/citations-backup'
import type { DepartmentProfile } from '../lib/departments'
import type { ActiveFine } from '../lib/fine-schedule'
import { appShareUrl, copyText, shareAppAndDepartment, shareAppOnly } from '../lib/share-app'
import { BRAND } from '../lib/branding'
import { ExportNotice } from './feature-notice'

type Step = 'choose' | 'combined' | 'result'

function PhoneIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-7 w-7 shrink-0 fill-none stroke-blue-500 stroke-[1.8]">
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M11 18.5h2" strokeLinecap="round" />
    </svg>
  )
}

function BoxIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-7 w-7 shrink-0 fill-none stroke-blue-500 stroke-[1.8]">
      <path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4l8-4.6Z" strokeLinejoin="round" />
      <path d="m4.3 7.5 7.7 4.4 7.7-4.4M12 11.9v9.1" strokeLinejoin="round" />
    </svg>
  )
}

function Chevron() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 shrink-0 fill-none stroke-slate-400 stroke-2">
      <path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Field({ label, id, value, onChange, autoComplete = 'new-password' }: { label: string; id: string; value: string; onChange: (value: string) => void; autoComplete?: string }) {
  return (
    <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
      {label}
      <input
        id={id}
        type="password"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[16px] text-slate-100 outline-none placeholder:text-slate-500"
        placeholder={autoComplete === 'off' ? 'Password from the sharing officer' : 'At least 8 characters'}
      />
    </label>
  )
}

export function ShareAppSheet({
  open,
  onClose,
  department,
  activeFines,
  canShareDepartment = true,
}: {
  open: boolean
  onClose: () => void
  department: DepartmentProfile | null
  activeFines: ActiveFine[]
  canShareDepartment?: boolean
}) {
  const [step, setStep] = useState<Step>('choose')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [fallbackUrl, setFallbackUrl] = useState('')
  const [fallbackText, setFallbackText] = useState('')
  const [passwordEnabled, setPasswordEnabled] = useState(false)
  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')

  useEffect(() => {
    if (!open) return
    setStep('choose')
    setBusy(false)
    setStatus('')
    setError('')
    setFallbackUrl('')
    setFallbackText('')
    setPasswordEnabled(false)
    setPassword('')
    setPasswordConfirm('')
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  if (!open) return null

  async function shareOnly() {
    if (busy) return
    setBusy(true); setError(''); setStatus('')
    try {
      const result = await shareAppOnly()
      setStep('result')
      setStatus(result.message)
      setFallbackUrl(result.url)
      setFallbackText(result.mode === 'manual' ? 'Copy the app link below.' : '')
      if (result.mode === 'cancelled') setError(result.message)
    } catch (err) {
      setStep('result')
      setError((err as Error)?.message || 'Could not open the share sheet. Copy the app link below.')
      setFallbackUrl(appShareUrl())
    } finally { setBusy(false) }
  }

  function chooseCombined() {
    if (!department || !canShareDepartment) return
    setError(''); setStatus(''); setFallbackUrl(''); setFallbackText('')
    setPasswordEnabled(false); setPassword(''); setPasswordConfirm('')
    setStep('combined')
  }

  async function shareCombined() {
    if (!department || busy || !canShareDepartment) return
    setError(''); setStatus('')
    if (passwordEnabled) {
      if (password.length < 8) { setError('Password must be at least 8 characters. Leave password protection off to share without a password.'); return }
      if (password !== passwordConfirm) { setError('Passwords do not match.'); return }
    }
    setBusy(true)
    try {
      const file = await createDepartmentShareFile(department, activeFines, { password: passwordEnabled ? password : undefined })
      const result = await shareAppAndDepartment({
        profileFile: { fileName: file.fileName, content: file.content },
        departmentName: department.shortName || department.name,
        encrypted: file.encrypted,
        saveFile: saveBackupFile,
      })
      setStep('result')
      setStatus(result.message)
      setFallbackUrl(result.url)
      setFallbackText(result.mode === 'fallback' ? result.message : '')
      if (result.mode === 'cancelled') setError(result.message)
      setPassword(''); setPasswordConfirm('')
    } catch (err) {
      setError((err as Error)?.message || 'Could not create the department profile file.')
      setStep('combined')
    } finally { setBusy(false) }
  }

  async function copyFallbackLink() {
    const text = fallbackText || `${BRAND.displayName}\n${BRAND.slogan}\n${fallbackUrl || appShareUrl()}`
    const copied = await copyText(text)
    setStatus(copied ? 'App link and sharing instructions copied to the clipboard.' : 'Clipboard unavailable — select and copy the link below.')
  }

  const url = fallbackUrl || appShareUrl()

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/65 p-3 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+12px)] sm:items-center" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }}>
      <div role="dialog" aria-modal="true" aria-labelledby="shareAppSheetTitle" className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-slate-700 bg-slate-900 p-4 text-slate-100 shadow-2xl" data-share-app-sheet={step}>
        <h2 id="shareAppSheetTitle" className="px-2 pb-2 pt-1 text-center text-[22px] font-bold tracking-tight text-slate-50">Share {BRAND.productName}</h2>

        {step === 'choose' && (
          <>
            <div className="mt-1 divide-y divide-slate-700/80 border-y border-slate-700/80">
              <button type="button" disabled={busy} onClick={() => void shareOnly()} className="flex min-h-[92px] w-full items-center gap-4 px-2 py-4 text-left disabled:opacity-50" aria-label="Share App Only">
                <PhoneIcon />
                <span className="min-w-0 grow">
                  <span className="block text-[18px] font-bold leading-snug text-slate-50">Share App Only</span>
                  <span className="mt-1 block text-[14px] leading-snug text-slate-400">Share {BRAND.productName} with another officer.</span>
                </span>
                <Chevron />
              </button>
              <button
                type="button"
                disabled={busy || !department || !canShareDepartment}
                onClick={chooseCombined}
                className="flex min-h-[92px] w-full items-center gap-4 px-2 py-4 text-left disabled:opacity-45"
                aria-label="Share App & Department Profile"
                aria-describedby={(!department || !canShareDepartment) ? 'shareCombinedDisabledReason' : undefined}
              >
                <BoxIcon />
                <span className="min-w-0 grow">
                  <span className="block text-[18px] font-bold leading-snug text-slate-50">Share App &amp; Department Profile</span>
                  <span className="mt-1 block text-[14px] leading-snug text-slate-400">Share the app along with your department&apos;s fines, court costs and ordinances.</span>
                </span>
                <Chevron />
              </button>
            </div>
            {!canShareDepartment ? (
              <p id="shareCombinedDisabledReason" className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[12px] leading-snug text-amber-100">
                CopHub Pro is required to share a department profile. Share App Only still works and never transfers membership or premium access.
              </p>
            ) : !department && (
              <p id="shareCombinedDisabledReason" className="mt-2 rounded-xl border border-slate-700 bg-slate-800/60 p-2.5 text-[12px] leading-snug text-slate-400">
                No department profile is configured on this device. Set up or import a department profile under Settings → Department Profile before sharing the app and profile together. Share App Only still works.
              </p>
            )}
            <button type="button" disabled={busy} onClick={onClose} className="mt-3 min-h-12 w-full rounded-xl px-4 py-3 text-[17px] font-semibold text-slate-300 disabled:opacity-40">Cancel</button>
          </>
        )}

        {step === 'combined' && department && (
          <div className="mt-2">
            <button type="button" onClick={() => { if (!busy) { setStep('choose'); setError('') } }} className="text-[13px] font-semibold text-blue-300">‹ Back</button>
            <div className="mt-2 rounded-2xl border border-slate-700 bg-slate-800/50 p-3">
              <p className="text-[15px] font-semibold text-slate-100">{department.shortName || department.name}</p>
              <p className="mt-0.5 text-[12px] leading-snug text-slate-400">
                Shares the {appShareUrl()} app link, installation and import instructions, and one department profile file containing court costs (${department.courtCost.toFixed(2)}), {activeFines.length} fine schedule {activeFines.length === 1 ? 'entry' : 'entries'}, {department.speedBands.length} speeding {department.speedBands.length === 1 ? 'band' : 'bands'}, school-zone penalties, local ordinances and department configuration.
              </p>
              <p className="mt-1.5 text-[12px] leading-snug text-slate-400">Personal citations, drafts, citizen information and unrelated personal settings are never included.</p>
            </div>
            <ExportNotice dataKind="share-app-department">Sharing this department profile does not certify it or imply agency endorsement. Do not include confidential law enforcement information.</ExportNotice>

            <div className="mt-3 flex items-start justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
              <div>
                <p className="text-[14px] font-semibold text-slate-100">Password protection</p>
                <p className="mt-0.5 text-[12px] leading-snug text-slate-400">Off by default. Optional password protects only the exported file; it is not an app login and cannot be recovered if forgotten.</p>
              </div>
              <ToggleSwitch checked={passwordEnabled} onChange={() => { setPasswordEnabled((v) => !v); setPassword(''); setPasswordConfirm(''); setError('') }} label="Combined share password protection" className="mt-1" />
            </div>

            {passwordEnabled && (
              <div className="mt-2 grid gap-2">
                <Field label="Export password (min 8 characters)" id="combined-share-password" value={password} onChange={setPassword} />
                <Field label="Confirm export password" id="combined-share-password-confirm" value={passwordConfirm} onChange={setPasswordConfirm} />
                <p className="text-[11px] leading-snug text-amber-200/80">This password protects the exported department profile file only. Share the password separately from the file; it cannot be recovered.</p>
              </div>
            )}

            {error && <p role="alert" className="mt-3 rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-[13px] text-red-200">{error}</p>}
            <button
              type="button"
              disabled={busy}
              onClick={() => void shareCombined()}
              className="mt-3 min-h-12 w-full rounded-xl border border-blue-500 bg-blue-600 px-4 py-3 text-[15px] font-semibold text-white disabled:opacity-40"
            >
              {busy ? 'Preparing…' : passwordEnabled ? 'Share App & Password-Protected Profile' : 'Share App & Department Profile'}
            </button>
            <button type="button" disabled={busy} onClick={onClose} className="mt-2 min-h-11 w-full rounded-xl px-4 py-2.5 text-[15px] font-semibold text-slate-400 disabled:opacity-40">Cancel</button>
            <p className="mt-2 text-center text-[11px] leading-snug text-slate-500">Requires a sharing app that supports attaching a file with text. If that is unavailable, the app invitation is copied and the profile file is shared/downloaded separately with a clear explanation.</p>
          </div>
        )}

        {step === 'result' && (
          <div className="mt-2">
            {status && <p role="status" className={`rounded-2xl border p-3 text-[13px] leading-relaxed ${error ? 'border-amber-500/40 bg-amber-500/10 text-amber-100' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'}`}>{status}</p>}
            {error && error !== status && <p role="alert" className="mt-2 rounded-2xl border border-red-500/40 bg-red-500/10 p-3 text-[13px] text-red-200">{error}</p>}
            <div className="mt-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">App link</p>
              <p className="mt-1 break-all font-mono text-[12px] text-blue-200">{url}</p>
              <button type="button" onClick={() => void copyFallbackLink()} className="mt-2 min-h-10 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-[13px] font-semibold text-slate-100">Copy App Link &amp; Instructions</button>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-slate-500">Receiving officers can import the profile during first-run setup or later in Settings → Department Profile → Import Department Profile. Imported copies stay independent and do not synchronize automatically.</p>
            <button type="button" disabled={busy} onClick={onClose} className="mt-3 min-h-12 w-full rounded-xl border border-blue-500 bg-blue-600 px-4 py-3 text-[15px] font-semibold text-white">Done</button>
            <button type="button" disabled={busy} onClick={() => { setStep('choose'); setError(''); setStatus(''); setFallbackUrl(''); setFallbackText('') }} className="mt-2 min-h-11 w-full rounded-xl px-4 py-2.5 text-[14px] font-semibold text-slate-300">Share Another Way</button>
          </div>
        )}
      </div>
    </div>
  )
}
