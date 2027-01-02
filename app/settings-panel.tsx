'use client'

import { useEffect, useState } from 'react'
import { CitationStorageSettings } from './citation-ui'
import { DepartmentProfileSettings } from './department-settings'
import { ShareAppSheet } from './share-app-sheet'
import { ToggleSwitch } from './toggle-switch'
import { AccountAccessSection, readInviteTokenFromLocation } from './account-settings'
import { FullKsaOfflineSettings } from './full-ksa'
import { FullKarOfflineSettings } from './full-kar'
import { legalPrefsSummary, presetDefinition, type LegalPreferences } from '../lib/legal-database'
import { newsPrefsSummary, type NewsPreferences } from '../lib/news-preferences'
import { getCachedKarAgencies, getCachedKsaChapters } from '../lib/offline-datasets'
import type { ActiveFine } from '../lib/fine-schedule'
import type { DepartmentProfile } from '../lib/departments'
import type { CitationRecord } from '../lib/citations'
import { APP_META, formatUpdateDate, isBetaDeployment, type RuntimeBuildInfo } from '../lib/app-version'
import { BRAND } from '../lib/branding'
import { DESKTOP_INSTALL_GUIDE } from '../lib/desktop-ui.mjs'
import { formatMonthDayYear } from '../lib/dates'
import { applySourceStatusEvent, buildStatusRows, loadInitialSourceStatusState, refreshSourceStatusFromR2, SOURCE_STATUS_UPDATED_EVENT, type SourceStatusState } from '../lib/source-status'
import { CLOUD_CONFIG, isR2Configured } from '../lib/cloud'
import { LegalPrivacySection } from './legal-privacy-section'

type AppSettings = { theme: string; size: string; aliases: boolean; compact: boolean }

function Icon({ kind }: { kind: 'book' | 'bell' | 'sun' | 'storage' | 'shield' | 'guide' | 'share' | 'info' | 'envelope' }) {
  const paths: Record<string, string> = {
    book: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5A2.5 2.5 0 0 1 20 21.5v-16Z',
    bell: 'M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6ZM10 19a2 2 0 0 0 4 0',
    sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.93 4.93l1.42 1.42M17.65 17.65l1.42 1.42M2 12h2M20 12h2M4.93 19.07l1.42-1.42M17.65 6.35l1.42-1.42',
    storage: 'M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3v10c0 1.7-3.6 3-8 3s-8-1.3-8-3V7ZM4 7c0 1.7 3.6 3 8 3s8-1.3 8-3M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
    shield: 'M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3ZM9 12l2 2 4-4',
    guide: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5A2.5 2.5 0 0 1 20 21.5v-16Z',
    share: 'M12 15V3M8 7l4-4 4 4M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5',
    info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 10v6M12 7h.01',
    envelope: 'M3.5 6.5h17v11h-17zM4.5 7.5l7.5 5.5 7.5-5.5',
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 shrink-0 fill-none stroke-blue-400 stroke-[1.7]"><path d={paths[kind]} strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function Chevron({ open }: { open?: boolean }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2 transition-transform ${open ? 'rotate-90' : ''}`}><path d={open ? 'm9 5 7 7-7 7' : 'm9 5 7 7-7 7'} strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <div className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-1.5">
      <button type="button" onClick={onChange} className="min-w-0 grow text-left text-[14px] text-slate-200">{label}</button>
      <ToggleSwitch checked={checked} onChange={onChange} label={label} />
    </div>
  )
}
export function SettingsPanel({
  settings,
  setSettings,
  department,
  onDepartmentChange,
  activeFines,
  onActiveFinesChange,
  initialDepartmentExpand,
  onConsumedDepartmentExpand,
  legalPrefs,
  onOpenLegalDatabase,
  newsPrefs,
  onOpenNewsPreferences,
  onOpenWelcome,
  onBack,
  favoritesCount,
  onToggleFavoriteShortcut,
  onResetAppearance,
  citationRecordCount,
  citationsLoaded,
  citationStorageError,
  lastExportAt,
  persistState,
  onCitationsImported,
  onCitationsExported,
  trackedStatutes,
  offenseCount,
  legalReferenceCount,
  lastSyncedLabel,
  lastSyncAt,
  syncErrors,
  syncWarnings,
  proAccess,
  sharedComputerMode,
  onToggleSharedComputer,
  onEndSharedSession,
}: {
  settings: AppSettings
  setSettings: (updater: (value: AppSettings) => AppSettings) => void
  department: DepartmentProfile | null
  onDepartmentChange: (profile: DepartmentProfile | null) => void
  activeFines: ActiveFine[]
  onActiveFinesChange: (fines: ActiveFine[]) => void
  initialDepartmentExpand?: 'name' | 'import' | null
  onConsumedDepartmentExpand?: () => void
  legalPrefs: LegalPreferences
  onOpenLegalDatabase: () => void
  newsPrefs: NewsPreferences
  onOpenNewsPreferences: () => void
  onOpenWelcome: () => void
  onBack: () => void
  favoritesCount: number
  onToggleFavoriteShortcut: () => void
  onResetAppearance: () => void
  citationRecordCount: number
  citationsLoaded: boolean
  citationStorageError: boolean
  lastExportAt: string
  persistState: string
  onCitationsImported: (rows: CitationRecord[]) => void
  onCitationsExported: (iso: string) => void
  trackedStatutes: number
  offenseCount: number
  legalReferenceCount: number
  lastSyncedLabel: string
  lastSyncAt: string
  syncErrors: number
  syncWarnings?: string[]
  proAccess: boolean
  sharedComputerMode: boolean
  onToggleSharedComputer: (enabled: boolean) => void
  onEndSharedSession: () => void
}) {
  const [open, setOpen] = useState({ appearance: false, account: false, offline: false, citation: false, about: false })
  const [cached, setCached] = useState<{ ksa: number; kar: number } | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [buildInfo, setBuildInfo] = useState<RuntimeBuildInfo | null>(null)
  const [sourceState, setSourceState] = useState<SourceStatusState>(() => loadInitialSourceStatusState())
  const [statusRefreshing, setStatusRefreshing] = useState(false)
  const sourceStatus = sourceState.status
  const sourceMeta = sourceState.meta

  async function refreshLegalSourceStatus() {
    if (statusRefreshing) return
    if (!isR2Configured()) {
      setSourceState((prev) => ({ ...prev, meta: { ...prev.meta, error: 'The R2 legal database URL is not configured on this build.' } }))
      return
    }
    setStatusRefreshing(true)
    try { await refreshSourceStatusFromR2(CLOUD_CONFIG.r2BaseUrl) } finally { setStatusRefreshing(false) }
  }
  const [supportCopied, setSupportCopied] = useState(false)

  async function copySupportEmail() {
    const email = 'support@cophub.app'
    try {
      if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(email); setSupportCopied(true); return }
    } catch { /* fall back below */ }
    try {
      const ta = document.createElement('textarea')
      ta.value = email; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); setSupportCopied(ok)
    } catch { setSupportCopied(false) }
  }

  useEffect(() => {
    if (readInviteTokenFromLocation()) setOpen((v) => (v.account ? v : { ...v, account: true }))
  }, [])

  useEffect(() => {
    let alive = true
    fetch(new URL('./version.json', document.baseURI).href, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((v) => { if (alive && v) setBuildInfo(v as RuntimeBuildInfo) }).catch(() => {})
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent).detail
      setSourceState((prev) => applySourceStatusEvent(prev, detail))
    }
    window.addEventListener(SOURCE_STATUS_UPDATED_EVENT, onUpdate)
    return () => window.removeEventListener(SOURCE_STATUS_UPDATED_EVENT, onUpdate)
  }, [])

  useEffect(() => {
    if (!open.about) return
    const fetchedMs = sourceMeta.fetchedAt ? Date.parse(sourceMeta.fetchedAt) : 0
    if (sourceMeta.source === 'r2' && Date.now() - fetchedMs < 5 * 60 * 1000) return
    void refreshLegalSourceStatus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.about])

  useEffect(() => {
    if (!open.offline) return
    let alive = true
    Promise.all([getCachedKsaChapters(), getCachedKarAgencies()]).then(([k, a]) => { if (alive) setCached({ ksa: k.size, kar: a.size }) }).catch(() => {})
    return () => { alive = false }
  }, [open.offline])

  const summary = legalPrefsSummary(legalPrefs)
  const presetLabel = legalPrefs.preset === 'custom'
    ? `Custom${legalPrefs.basePreset ? ` (from ${presetDefinition(legalPrefs.basePreset)?.label ?? 'preset'})` : ''}`
    : (presetDefinition(legalPrefs.preset)?.label ?? 'Custom')
  const themeLabel = settings.theme === 'light' ? 'Light' : settings.theme === 'dark' ? 'Dark' : 'Auto'
  const sizeLabel = settings.size === 'large' ? 'Large text' : 'Normal text'


  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+28px)]" data-settings-redesign="open">
      <header className="mb-4 flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-2"><path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <h1 className="text-[22px] font-bold text-slate-50">Settings</h1>
      </header>

      <p className="mb-2 px-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Configuration</p>
      <div className="space-y-2.5">
        <DepartmentProfileSettings
          department={department}
          onChange={onDepartmentChange}
          activeFines={activeFines}
          onActiveFinesChange={onActiveFinesChange}
          initialExpand={initialDepartmentExpand}
          onConsumedInitialExpand={onConsumedDepartmentExpand}
          proAccess={proAccess}
        />

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 divide-y divide-slate-800">
          <button type="button" aria-label="Legal Database" onClick={onOpenLegalDatabase} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
            <Icon kind="book" />
            <span className="min-w-0 grow">
              <span className="block text-[16px] font-semibold text-slate-100">Legal Database</span>
              <span className="mt-0.5 block truncate text-[13px] text-slate-400">{presetLabel} · {summary.chapters}/{summary.totalChapters} chapters · {summary.agencies}/{summary.totalAgencies} agencies</span>
            </span>
            <Chevron />
          </button>
          <button type="button" aria-label="News Preferences" onClick={onOpenNewsPreferences} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
            <Icon kind="bell" />
            <span className="min-w-0 grow">
              <span className="block text-[16px] font-semibold text-slate-100">News Preferences</span>
              <span className="mt-0.5 block truncate text-[13px] text-slate-400">{newsPrefsSummary(newsPrefs)}</span>
            </span>
            <Chevron />
          </button>

          <div>
            <button type="button" aria-label="Appearance" aria-expanded={open.appearance} onClick={() => setOpen((v) => ({ ...v, appearance: !v.appearance }))} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
              <Icon kind="sun" />
              <span className="min-w-0 grow">
                <span className="block text-[16px] font-semibold text-slate-100">Appearance</span>
                <span className="mt-0.5 block truncate text-[13px] text-slate-400">{themeLabel} · {sizeLabel}{settings.compact ? ' · Compact cards' : ''}</span>
              </span>
              <Chevron open={open.appearance} />
            </button>
            <div hidden={!open.appearance} className="settings-expanded appearance-expanded" data-appearance-panel>
              <p className="settings-section-label">Theme</p>
              <div className="segmented-control" role="radiogroup" aria-label="Theme">
                {(['system', 'light', 'dark'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={settings.theme === t}
                    onClick={() => setSettings((v) => ({ ...v, theme: t }))}
                    className="segment-button"
                  >
                    {t === 'system' ? 'Auto' : t === 'light' ? 'Light' : 'Dark'}
                  </button>
                ))}
              </div>
              <p className="settings-section-label mt-4">Text Size</p>
              <div className="segmented-control" role="radiogroup" aria-label="Text size">
                {(['normal', 'large'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    role="radio"
                    aria-checked={settings.size === sz}
                    onClick={() => setSettings((v) => ({ ...v, size: sz }))}
                    className="segment-button"
                  >
                    {sz === 'normal' ? 'Normal' : 'Large'}
                  </button>
                ))}
              </div>
              <div className="settings-inset-card mt-4 divide-y">
                <ToggleRow label="Show Street Aliases" checked={settings.aliases} onChange={() => setSettings((v) => ({ ...v, aliases: !v.aliases }))} />
                <ToggleRow label="Compact Cards" checked={settings.compact} onChange={() => setSettings((v) => ({ ...v, compact: !v.compact }))} />
              </div>
              <div className="settings-inset-card mt-3 overflow-hidden divide-y">
                <button type="button" onClick={onToggleFavoriteShortcut} className="settings-action-row">
                  <span>{favoritesCount ? 'Clear Starred Offenses' : 'Star 8 Common Offenses'}</span>
                  <Chevron />
                </button>
                <button type="button" onClick={onResetAppearance} className="settings-action-row destructive">
                  <span>Reset Appearance Settings</span>
                </button>
              </div>
            </div>
          </div>

          <div data-account-settings>
            <button type="button" aria-label="Account and Access" aria-expanded={open.account} onClick={() => setOpen((v) => ({ ...v, account: !v.account }))} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
              <Icon kind="shield" />
              <span className="min-w-0 grow">
                <span className="block text-[16px] font-semibold text-slate-100">Account &amp; Access</span>
                <span className="mt-0.5 block truncate text-[13px] text-slate-400">Optional account, beta invitation and membership</span>
              </span>
              <Chevron open={open.account} />
            </button>
            <div hidden={!open.account} className="settings-expanded-white settings-pad-sm">
              <AccountAccessSection />
            </div>
          </div>

          <div>
            <button type="button" aria-label="Offline Storage" aria-expanded={open.offline} onClick={() => setOpen((v) => ({ ...v, offline: !v.offline }))} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
              <Icon kind="storage" />
              <span className="min-w-0 grow">
                <span className="block text-[16px] font-semibold text-slate-100">Offline Storage</span>
                <span className="mt-0.5 block truncate text-[13px] text-slate-400">{cached ? `K.S.A. ${cached.ksa}/${summary.totalChapters} chapters · K.A.R. ${cached.kar}/${summary.totalAgencies} agencies cached` : 'Selective and complete offline databases'}</span>
              </span>
              <Chevron open={open.offline} />
            </button>
            <div hidden={!open.offline} className="settings-expanded-white settings-pad-sm">
              <p className="mt-3 px-1 text-[12px] leading-snug text-slate-400">Use Legal Database to choose exactly which chapters and agencies to download for offline use, or download the complete database. Downloads are staged so interrupted downloads preserve existing data.</p>
              <FullKsaOfflineSettings />
              <FullKarOfflineSettings />
            </div>
          </div>

          <div>
            <button type="button" aria-label="Citation Backup" aria-expanded={open.citation} onClick={() => setOpen((v) => ({ ...v, citation: !v.citation }))} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
              <Icon kind="shield" />
              <span className="min-w-0 grow">
                <span className="block text-[16px] font-semibold text-slate-100">Citation Backup</span>
                <span className="mt-0.5 block truncate text-[13px] text-slate-400">{citationRecordCount} saved citation{citationRecordCount === 1 ? '' : 's'} · encrypted backup stays separate from department profiles</span>
              </span>
              <Chevron open={open.citation} />
            </button>
            <div hidden={!open.citation} className="settings-expanded-white settings-pad-sm">
              <CitationStorageSettings recordCount={citationRecordCount} loaded={citationsLoaded} storageError={citationStorageError} lastExportAt={lastExportAt} persistState={persistState} onRecordsImported={onCitationsImported} onExported={onCitationsExported} />
            </div>
          </div>
        </div>
      </div>

      <p className="mb-2 mt-5 px-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Shared Computer Privacy</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4" data-shared-computer-settings>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[16px] font-semibold text-slate-100">Temporary shared-computer session</p>
            <p className="mt-1 text-[13px] leading-snug text-slate-400">Optional mode for shared department computers. When enabled, new citation drafts and records stay in memory for this tab session only and are not saved to IndexedDB. Previously stored citations are preserved but hidden until you end the session. Closing a browser does not guarantee secure deletion; sign out and follow agency device procedures.</p>
          </div>
          <ToggleSwitch checked={sharedComputerMode} onChange={() => onToggleSharedComputer(!sharedComputerMode)} label="Temporary shared-computer session" />
        </div>
        {sharedComputerMode && (
          <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-[13px] text-amber-100" role="status">
            <b>Temporary session active.</b> New citations/drafts will not persist beyond this session. Existing stored records were not deleted and are hidden.
            <button type="button" className="mt-2 block rounded-xl border border-amber-400/50 bg-amber-500/20 px-3 py-2 font-semibold text-amber-100" onClick={onEndSharedSession} data-shared-computer-end>End temporary session and clear temporary data</button>
          </div>
        )}
      </div>

      <p className="mb-2 mt-5 px-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">Install CopHub</p>
      <details className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4" data-desktop-install-guide>
        <summary className="cursor-pointer text-[15px] font-semibold text-slate-100">Install on desktop or Home Screen</summary>
        <p className="mt-2 text-[13px] leading-snug text-slate-400">Installing is optional and never required for Lookup. CopHub avoids repeated install prompts once dismissed.</p>
        <ul className="mt-2 space-y-1.5 text-[13px] leading-snug text-slate-300">
          {DESKTOP_INSTALL_GUIDE.map((line) => <li key={line}>{line}</li>)}
          <li>iPhone/iPad Safari: Share &rarr; Add to Home Screen. Android Chrome: menu &rarr; Install app / Add to Home screen.</li>
        </ul>
      </details>

      <p className="mb-2 mt-5 px-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500">About &amp; Support</p>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 divide-y divide-slate-800">
        <button type="button" aria-label="Welcome Guide" onClick={onOpenWelcome} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
          <Icon kind="guide" />
          <span className="min-w-0 grow">
            <span className="block text-[16px] font-semibold text-slate-100">Welcome Guide</span>
            <span className="mt-0.5 block truncate text-[13px] text-slate-400">Review legal database, News, department setup and installation help</span>
          </span>
          <Chevron />
        </button>
        <div>
          <button type="button" aria-label="Share App" onClick={() => setShareOpen(true)} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
            <Icon kind="share" />
            <span className="min-w-0 grow">
              <span className="block text-[16px] font-semibold text-blue-300">Share App</span>
              <span className="mt-0.5 block truncate text-[13px] text-slate-400">Invite another officer to use {BRAND.productName}.</span>
            </span>
            <Chevron />
          </button>
        </div>
        <div data-support-section>
          <a
            href="mailto:support@cophub.app?subject=CopHub%20Support%20Request"
            aria-label="Contact Support by email at support@cophub.app"
            className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left"
            data-support-link
          >
            <Icon kind="envelope" />
            <span className="min-w-0 grow">
              <span className="block text-[16px] font-semibold text-blue-300">Contact Support</span>
              <span className="mt-0.5 block truncate text-[13px] text-slate-400">support@cophub.app · Opens your email app</span>
            </span>
            <Chevron />
          </a>
          <div className="border-t border-slate-800 px-4 pb-3 pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-[12px] leading-snug text-slate-400">Opens your default email app with the subject <b className="text-slate-300">CopHub Support Request</b>. No citation, case, account or device information is attached automatically.</p>
              <button type="button" onClick={() => void copySupportEmail()} className="min-h-9 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-[13px] font-semibold text-slate-100" data-support-copy>{supportCopied ? 'Copied' : 'Copy Email Address'}</button>
            </div>
            {supportCopied && <p role="status" className="mt-1.5 text-[12px] text-slate-400" data-support-copied>Email address copied: support@cophub.app</p>}
            <p role="note" className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[12px] leading-snug text-amber-200"><b>Do not include confidential law enforcement information</b> in support email — no case numbers, citations, personal records, passwords, sign-in codes or sensitive agency data. Support email is not a secure records channel.</p>
          </div>
        </div>
        <LegalPrivacySection />
        <div>
          <button type="button" aria-label={`About ${BRAND.productName}`} aria-expanded={open.about} onClick={() => setOpen((v) => ({ ...v, about: !v.about }))} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left">
            <Icon kind="info" />
            <span className="min-w-0 grow">
              <span className="block text-[16px] font-semibold text-slate-100">About {BRAND.productName}</span>
              <span className="mt-0.5 block truncate text-[13px] text-slate-400">Coverage, legal reference disclaimer and sync status</span>
            </span>
            <Chevron open={open.about} />
          </button>
          <div hidden={!open.about} className="settings-expanded-white settings-pad-sm about-panel" data-about-panel>
            <div className="about-hero">
              <div className="about-mark about-mark-brand" aria-hidden="true">
                <img src="./icons/icon.svg" alt="" width={48} height={48} />
              </div>
              <div className="min-w-0">
                <p className="about-app-name">{BRAND.displayName}</p>
                <p className="about-slogan">{BRAND.slogan}</p>
                <p className="about-version-line"><span className="about-version">Version {buildInfo?.appVersion || APP_META.version}</span>{isBetaDeployment(buildInfo) && <span className="about-beta-badge">Beta</span>}</p>
                <p className="about-build-line">Build <span className="font-mono">{buildInfo?.v || 'unavailable offline'}</span> · Updated {formatUpdateDate(buildInfo?.builtAt || APP_META.releaseDate)}</p>
              </div>
            </div>

            <details className="about-details" open>
              <summary>What&apos;s New</summary>
              <div className="about-details-body">
                {APP_META.releases.map((release) => (
                  <section key={release.version} className="about-release">
                    <p className="about-release-head"><b>{release.title}</b><span>Version {release.version} · {formatMonthDayYear(release.date)}</span></p>
                    <ul>
                      {release.items.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </section>
                ))}
                <p className="about-note">{BRAND.displayName} {APP_META.version}. Routine legal-database synchronization updates build and source timestamps without incrementing the application version.</p>
              </div>
            </details>

            <details className="about-details">
              <summary>Legal Database Status</summary>
              <div className="about-details-body">
                <div className="flex flex-wrap items-start justify-between gap-2" data-source-status-header>
                  <div className="min-w-0 grow">
                    <p className="about-note" data-source-status-meta data-source-status-origin={sourceMeta.source}>
                      {sourceMeta.source === 'r2'
                        ? `Latest verified status from R2 release ${sourceMeta.releaseId || 'unknown'} · data generated ${formatUpdateDate(sourceMeta.generatedAt)} · checked ${formatUpdateDate(sourceMeta.fetchedAt)}`
                        : sourceMeta.source === 'cache'
                          ? `Cached verified status from R2 release ${sourceMeta.releaseId || 'unknown'} · data generated ${formatUpdateDate(sourceMeta.generatedAt)} · cached ${formatUpdateDate(sourceMeta.fetchedAt)}`
                          : `Bundled app snapshot · data generated ${formatUpdateDate(sourceStatus.generatedAt || null)} · online R2 status not yet verified`}
                    </p>
                  </div>
                  <button type="button" disabled={statusRefreshing} onClick={() => void refreshLegalSourceStatus()} className="about-refresh-status" data-source-status-refresh>{statusRefreshing ? 'Refreshing…' : 'Refresh legal status'}</button>
                </div>
                {sourceMeta.error && (
                  <p role="status" className="about-warning" data-source-status-refresh-error>
                    Online refresh unavailable: {sourceMeta.error}. Showing {sourceMeta.source === 'cache' ? 'the last verified cached R2 status' : 'the bundled app snapshot'} — stale sources are never shown as current.
                  </p>
                )}
                {sourceStatus.overall && (
                  <p className={sourceStatus.overall.ok ? 'about-status-overall ok' : 'about-status-overall warn'} data-source-status-overall={sourceStatus.overall.ok ? 'ok' : 'partial'}>
                    {sourceStatus.overall.ok
                      ? `All ${sourceStatus.overall.sourcesTotal ?? 0} legal sources current`
                      : `Partial synchronization: ${sourceStatus.overall.sourcesOk ?? 0} of ${sourceStatus.overall.sourcesTotal ?? 0} sources current. Stale/unavailable: ${(sourceStatus.overall.failedSources || []).join(', ') || 'unknown'}. Prior verified legal data is preserved and stale sources are not shown as current.`}
                  </p>
                )}
                {buildStatusRows(sourceStatus).map((row) => (
                  <div key={row.id} className="about-status-row" data-status-source={row.id}>
                    <div className="about-status-head">
                      <p><b>{row.label}</b><span>{row.kind}</span></p>
                      <span className={`about-status-pill ${row.ok ? 'ok' : 'warn'}`}>{row.ok ? (row.kind === 'Verified snapshot' ? 'Snapshot verified' : 'Current') : 'Source issue — prior data kept'}</span>
                    </div>
                    <p className="about-status-detail">{row.detail}</p>
                    <p className="about-status-summary">{row.ok ? row.note : `Last successful sync: ${formatUpdateDate(row.lastSuccessAt)} — ${row.note}`}</p>
                  </div>
                ))}
                {sourceStatus.sources && Object.keys(sourceStatus.sources).length > 0 && (
                  <details className="about-individual-sources" data-source-status-individual>
                    <summary>Individual source freshness ({Object.values(sourceStatus.sources).filter((v) => v?.ok).length}/{Object.keys(sourceStatus.sources).length} current)</summary>
                    <ul>
                      {Object.entries(sourceStatus.sources).map(([key, entry]) => (
                        <li key={key} data-source-entry={key} data-source-ok={entry?.ok ? 'true' : 'false'}>
                          <b>{entry?.name || key}</b>
                          <span className={`about-status-pill ${entry?.ok ? 'ok' : 'warn'}`}>{entry?.ok ? 'Current' : 'Stale / unavailable — prior data kept'}</span>
                          <p>Last successful sync: {formatUpdateDate(entry?.lastSuccessAt || null)} · Last attempt: {formatUpdateDate(entry?.lastAttemptAt || null)}{entry?.detail ? ` · ${entry.detail}` : ''}{!entry?.ok && entry?.error ? ` · ${entry.error}` : ''}</p>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                <p className="about-note">Legal database status refreshes from the active verified R2 release on app launch, reconnect, manual refresh and periodically during active use; the last verified status is cached for offline viewing. Failed refreshes never replace valid data or appear as successful updates. Last statute sync: {formatUpdateDate(lastSyncAt || null)}{syncErrors ? ` · ${syncErrors} fetch error(s)` : ''}.</p>
                {!!syncWarnings?.length && <p className="about-warning">Source warning: {syncWarnings.slice(0, 2).join(' · ')}</p>}
              </div>
            </details>

            <details className="about-details">
              <summary>Legal Reference Disclaimer</summary>
              <div className="about-details-body about-copy">
                <p>{BRAND.displayName} — {BRAND.slogan} {BRAND.legalDisclaimer}</p>
                <p>{BRAND.privacyBrandNote}</p>
                <p>Versioned complete legal documents, publication status and acceptance records are available under <b>Legal &amp; Privacy</b> in this Settings screen. Unpublished drafts are not exposed here.</p>
                <p>{trackedStatutes} tracked K.S.A. sections · {offenseCount} offense cards · {legalReferenceCount} legal references · full 45,013 unique official K.S.A. records (45,014 inventory entries, including one duplicate index link) and 18,934-policy K.A.R. corpora available. Proposed legislation and future-effective provisions are labeled and are never treated as currently enforceable law.</p>
                <p>Official sources: <a href="https://www.ksrevisor.gov/statutes/" target="_blank" rel="noopener noreferrer">ksrevisor.gov</a>, <a href="https://rules.ks.gov/" target="_blank" rel="noopener noreferrer">rules.ks.gov</a>, <a href="https://www.kslegislature.gov/" target="_blank" rel="noopener noreferrer">kslegislature.gov</a>, <a href="https://www.kscourts.gov/Cases-Decisions/Decisions" target="_blank" rel="noopener noreferrer">kscourts.gov</a> and <a href="https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes" target="_blank" rel="noopener noreferrer">ksoutdoors.gov</a>.</p>
              </div>
            </details>

            <details className="about-details">
              <summary>Privacy and Data Storage</summary>
              <div className="about-details-body about-copy">
                <p>Citations, drafts, favorites, saved Legal Database preferences, department profiles, fine schedules, Court Calendar appointments, backups and News read/dismissed state stay on this device (browser storage / IndexedDB); they are not uploaded to CopHub account servers. Local browser/device storage is not encrypted at rest by CopHub itself. Encrypted backups are encrypted on-device with your password and cannot be recovered if forgotten. No analytics, advertising, external AI inference, paid API or cloud sync of officer records is used.</p>
                <p>Optional accounts use Supabase for email sign-in, membership/entitlement, invitation, registered-device and security records, plus versioned legal acceptance records. Technical request logs (such as IP address, browser/device information, timestamps and requested URLs) may be processed by Cloudflare, Supabase and email providers to deliver and protect the service; public legal data is served via Cloudflare Pages/R2. Support email is processed through Cloudflare Email Routing and Gmail. See the versioned Privacy Policy under Legal &amp; Privacy for the complete description and provider details.</p>
                <p>Background push notifications are intentionally excluded — {BRAND.productName} does not request notification permission or run push servers. Legislative updates, News badges and unread indicators are available while using the application; News checks on open, periodically during active sessions and on manual Refresh News. Legal sources can be temporarily unavailable; prior verified data is kept and marked stale.</p>
              </div>
            </details>

            <button type="button" onClick={() => setOpen((v) => ({ ...v, offline: true }))} className="settings-action-row about-offline-action">
              <span>Open Offline Storage</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </div>
      </div>
      <p className="mt-4 px-1 text-[11px] leading-snug text-slate-500">Settings are stored locally on this device for this deployment environment. Existing citations, drafts, favorites and department data are preserved across upgrades.</p>
      <ShareAppSheet open={shareOpen} onClose={() => setShareOpen(false)} department={department} activeFines={activeFines} canShareDepartment={proAccess} />
    </div>
  )
}
