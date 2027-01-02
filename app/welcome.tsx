'use client'

import { useEffect, useRef, useState } from 'react'
import { ENFORCEMENT_PRESETS, type EnforcementPresetId, type LegalPreferences } from '../lib/legal-database'
import { DepartmentSetupStep } from './department-setup-step'
import { BRAND } from '../lib/branding'

type Choice = 'general' | 'specialized' | 'all' | 'custom'
const SPECIALIZED_IDS: EnforcementPresetId[] = ['patrol', 'sheriff', 'kdwp', 'abc', 'highway-patrol', 'criminal-investigator']

function initialChoice(prefs?: LegalPreferences): Choice {
  if (!prefs) return 'general'
  if (prefs.preset === 'general') return 'general'
  if (prefs.preset === 'all') return 'all'
  if (prefs.preset === 'custom') return 'custom'
  return 'specialized'
}

export function WelcomeDialog({
  onDismiss,
  onOpenSettings,
  legalPrefs,
  onSelectPreset,
  shouldOfferDepartment = false,
  onSetUpDepartment,
  onImportDepartment,
  onSkipDepartment,
}: {
  onDismiss: () => void
  onOpenSettings: () => void
  legalPrefs?: LegalPreferences
  onSelectPreset?: (preset: EnforcementPresetId) => void
  shouldOfferDepartment?: boolean
  onSetUpDepartment?: () => void
  onImportDepartment?: () => void
  onSkipDepartment?: () => void
}) {
  const [step, setStep] = useState<'welcome' | 'department'>('welcome')
  const cardRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (cardRef.current) cardRef.current.scrollTop = 0 }, [step])
  const [choice, setChoice] = useState<Choice>(() => initialChoice(legalPrefs))
  const [specialty, setSpecialty] = useState<EnforcementPresetId>(() => {
    if (legalPrefs && SPECIALIZED_IDS.includes(legalPrefs.preset)) return legalPrefs.preset
    if (legalPrefs?.preset === 'custom' && legalPrefs.basePreset && SPECIALIZED_IDS.includes(legalPrefs.basePreset)) return legalPrefs.basePreset
    return 'patrol'
  })

  function pick(next: Choice) {
    setChoice(next)
    if (next === 'general') onSelectPreset?.('general')
    else if (next === 'all') onSelectPreset?.('all')
    else if (next === 'specialized') onSelectPreset?.(specialty)
    else onSelectPreset?.('custom')
  }

  function pickSpecialty(next: EnforcementPresetId) {
    setSpecialty(next)
    setChoice('specialized')
    onSelectPreset?.(next)
  }

  const radio = (id: Choice, title: string, description: string) => {
    const checked = choice === id
    return (
      <label key={id} className="flex cursor-pointer items-start gap-3 py-3">
        <input type="radio" name="welcome-legal-profile" value={id} checked={checked} onChange={() => pick(id)} className="mt-1 h-5 w-5 accent-blue-600" aria-label={title} />
        <span className="min-w-0">
          <span className="block text-[16px] font-semibold leading-snug text-slate-100">{title}</span>
          <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-400">{description}</span>
          {id === 'specialized' && checked && (
            <span className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Specialized enforcement profiles">
              {SPECIALIZED_IDS.map((id) => {
                const def = ENFORCEMENT_PRESETS.find((p) => p.id === id)
                if (!def) return null
                return (
                  <button key={id} type="button" aria-pressed={specialty === id} onClick={(e) => { e.preventDefault(); pickSpecialty(id) }} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${specialty === id ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-700 bg-slate-800 text-slate-300'}`}>{def.label}</button>
                )
              })}
            </span>
          )}
        </span>
      </label>
    )
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <div ref={cardRef} role="dialog" aria-modal="true" aria-labelledby={step === 'department' ? 'departmentSetupTitle' : 'welcomeTitle'} className={`max-h-[92dvh] w-full overflow-y-auto rounded-[30px] border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl ${step === 'department' ? 'max-w-md' : 'max-w-lg'}`}>
        {step === 'department' ? (
          <DepartmentSetupStep
            onSetUp={() => (onSetUpDepartment ? onSetUpDepartment() : onDismiss())}
            onImport={() => (onImportDepartment ? onImportDepartment() : onDismiss())}
            onSkip={() => (onSkipDepartment ? onSkipDepartment() : onDismiss())}
          />
        ) : (
          <>
        <div className="flex items-center gap-3">
          <img src="./icons/icon.svg" alt="" className="welcome-brand-mark" width={52} height={52} />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[color:var(--accent)]">Welcome</p>
            <h2 id="welcomeTitle" className="mt-0.5 text-2xl font-extrabold tracking-tight">{BRAND.displayName}</h2>
          </div>
        </div>
        <p className="mt-1.5 text-sm font-semibold text-[color:var(--accent)]">{BRAND.slogan}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-300">Kansas law reference and officer productivity tools for the field. Works offline from your Home Screen, with your citations, Court Calendar, drafts and optional department profile stored on this device.</p>

        <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-800/50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Customize your legal database</p>
          <p className="mt-1 text-[13px] leading-snug text-slate-300">Customize your legal database to prioritize the laws most relevant to your duties. You can change these preferences anytime in Settings.</p>
          <div className="mt-1 divide-y divide-slate-800/80" role="radiogroup" aria-label="Legal database starting coverage">
            {radio('general', 'General Law Enforcement', 'Recommended for patrol officers and deputies: core motor vehicle, criminal, family, protective-order, public-health and related regulations.')}
            {radio('specialized', 'Specialized Enforcement', 'Wildlife, ABC, Highway Patrol, investigations and other specialized duties.')}
            {radio('all', 'All Kansas Laws', 'Search the complete statewide legal database by default.')}
            {radio('custom', 'Customize My Database', 'Individually select statutory chapters and regulatory agencies.')}
          </div>
          <p className="mt-2 border-t border-slate-800 pt-2 text-[11.5px] leading-snug text-slate-400">Every preset is fully customizable — enable or disable any chapter or agency later in Settings → Legal Database. Disabled chapters stay available through exact citation searches and the Search All Laws option. Press Get Started now without configuring any toggles.</p>
        </div>

        <ul className="mt-3 space-y-2 text-[12.5px] leading-snug text-slate-300">
          <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-3"><b className="text-slate-100">News &amp; alerts.</b> The News tab provides legislative and regulatory updates, including proposed legislation, amendments, repeals and upcoming effective dates. Proposed bills are never treated as enforceable law.</li>
          <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-3"><b className="text-slate-100">Department profile (optional).</b> Set up your department&apos;s court costs, speeding fines, school-zone penalties and local ordinances, import a fine sheet photo/PDF/spreadsheet, or import a department profile shared by another officer. Nothing is required to begin, and no Atchison defaults are applied to new users.</li>
          <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-3"><b className="text-slate-100">Private and offline.</b> Citations, Court Calendar appointments, drafts and settings stay on this device. Department fine-schedule OCR and parsing run locally. No account is required; optional accounts are only for memberships and invitations. No cloud sync of officer records, external AI or paid OCR service is used.</li>
        </ul>

        <details className="mt-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-[12px] text-slate-300">
          <summary className="cursor-pointer font-semibold text-slate-100">Install CopHub (desktop &amp; mobile)</summary>
          <p className="mt-2"><b>iPhone/iPad:</b> Open this page in Safari, tap the Share button, then choose <b>Add to Home Screen</b>.</p>
          <p className="mt-1"><b>Android:</b> Open this page in Chrome, tap the menu (⋮), then choose <b>Add to Home screen</b> or <b>Install app</b>.</p>
          <p className="mt-2"><b>Windows / macOS Chrome or Edge:</b> use the install icon in the address bar, or open the browser menu and choose <b>Install CopHub</b>.</p>
          <p className="mt-1"><b>macOS Safari (Sonoma or later):</b> choose <b>File &rarr; Add to Dock</b>.</p>
          <p className="mt-1"><b>Firefox desktop:</b> install is not supported; use Chrome, Edge, or Safari Add to Dock, or keep CopHub open in a tab.</p>
          <p className="mt-1">After the first load, the app and downloaded legal databases work offline.</p>
        </details>

        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => (shouldOfferDepartment ? setStep('department') : onDismiss())} className="min-h-12 flex-1 rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white">Get Started</button>
          <button type="button" onClick={onOpenSettings} className="min-h-12 flex-1 rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-semibold text-slate-100">Settings</button>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">You can reopen this Welcome guide from Settings without resetting your preferences or department profile.</p>
          </>
        )}
      </div>
    </div>
  )
}
