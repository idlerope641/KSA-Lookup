'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import { createPillSearch } from '../lib/pill/search.mjs'
import { decodeIndex } from '../lib/pill/codec.mjs'
import { PillPhotoViewerButton } from './pill-photo-viewer'
import {
  bytesLabel,
  downloadPillOffline,
  fetchOnlinePillDataset,
  fetchPillManifest,
  loadOfflinePointer,
  pillStorageEstimate,
  readOfflinePillDataset,
  removePillOffline,
  type PillDownloadProgress,
  type PillLoadResult,
  type PillManifest,
  type PillOfflinePointer,
} from '../lib/pill/storage'
import type { PillEngine, PillRecord, PillResultItem, PillSearchOutput, PillSearchParams } from '../lib/pill/types'

export const PILL_DISCLAIMER = 'Pill identification results are provided for preliminary reference only. Physical appearance and imprint information cannot establish the actual chemical composition of a substance. Counterfeit, altered, or illicitly manufactured pills may resemble legitimate medications. Verify results through appropriate official resources and agency-approved testing procedures.'

type FilterState = {
  imprint1: string
  imprint2: string
  name: string
  ingredient: string
  strength: string
  productNdc: string
  packageNdc: string
  rxcui: string
  color: string
  shape: string
  sizeMin: string
  sizeMax: string
  scoring: string
  manufacturer: string
  schedule: string
  kansasSchedule: string
  status: string
}

const EMPTY_FILTERS: FilterState = {
  imprint1: '', imprint2: '', name: '', ingredient: '', strength: '', productNdc: '', packageNdc: '', rxcui: '',
  color: '', shape: '', sizeMin: '', sizeMax: '', scoring: '', manufacturer: '', schedule: 'any', kansasSchedule: 'any', status: 'all',
}

const COLORS = [
  ['WHITE', 'White'], ['BLUE', 'Blue'], ['PINK', 'Pink'], ['YELLOW', 'Yellow'], ['ORANGE', 'Orange'], ['GREEN', 'Green'], ['BROWN', 'Brown'], ['OTHER', 'Other'],
] as const
const SHAPES = [
  ['ROUND', 'Round'], ['OVAL', 'Oval'], ['CAPSULE', 'Capsule'], ['OBLONG', 'Oblong'], ['SQUARE', 'Square'], ['TRIANGLE', 'Triangle'], ['DIAMOND', 'Diamond'], ['OTHER', 'Other'],
] as const

const OFFICIAL_LINKS = [
  { label: 'DailyMed official labels', url: 'https://dailymed.nlm.nih.gov/dailymed/', note: 'NLM official drug labeling' },
  { label: 'DailyMed advanced search', url: 'https://dailymed.nlm.nih.gov/dailymed/advanced-search.cfm', note: 'NLM label search' },
  { label: 'FDA NDC Directory', url: 'https://www.accessdata.fda.gov/scripts/cder/ndc/index.cfm', note: 'FDA product listings' },
  { label: 'NLM RxNav', url: 'https://mor.nlm.nih.gov/RxNav/', note: 'NLM drug/ingredient names' },
] as const
const THIRD_PARTY_LINKS = [
  { label: 'Drugs.com Pill Identifier', url: 'https://www.drugs.com/pill_identification.html', note: 'Third-party — not affiliated with CopHub' },
] as const

function fmtDate(value?: string | null): string {
  if (!value) return 'Not available'
  const s = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const d = new Date(s)
  return Number.isFinite(d.getTime()) ? d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : s
}
function num(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString() : '—'
}
function titleCase(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).toLowerCase() : ''
}
function hasCriteria(f: FilterState): boolean {
  return !!(f.imprint1.trim() || f.imprint2.trim() || f.name.trim() || f.ingredient.trim() || f.strength.trim() || f.productNdc.trim() || f.packageNdc.trim() || f.rxcui.trim() || f.color || f.shape || f.sizeMin || f.sizeMax || f.scoring || f.manufacturer.trim() || (f.schedule && f.schedule !== 'any') || (f.kansasSchedule && f.kansasSchedule !== 'any') || (f.status && f.status !== 'all'))
}
function federalSummary(r: PillRecord): string {
  if (r.federalSchedule) return `${r.federalSchedule} — verified against 21 CFR 1308`
  if (r.deaSchedule) return `Labeler-reported ${r.deaSchedule} only — not independently matched`
  return 'No match in verified 21 CFR 1308 source or labeler data'
}
function kansasSummary(r: PillRecord): string {
  if (r.kansasSchedule) return `${r.kansasSchedule} — verified against Kansas statute`
  return 'No match in official Kansas source'
}
function agreementText(r: PillRecord): string {
  switch (r.federalLabelerAgreement) {
    case 'agree': return 'Agree — independent federal match equals labeler-reported FDA NDC schedule'
    case 'conflict': return `Discrepancy — labeler-reported ${r.deaSchedule || 'none'} vs independent federal ${r.federalSchedule || 'none'}; verify official sources`
    case 'labeler_reported_unmatched': return `Labeler-reported ${r.deaSchedule || 'schedule'} but no active-ingredient match in 21 CFR Part 1308; not independently verified`
    case 'labeler_missing': return `Independent federal match ${r.federalSchedule || ''}; labeler did not report a DEA schedule`
    default: return 'No controlled-substance listing in either the independent federal match or labeler-reported field'
  }
}
function conflictFields(r: PillRecord): string[] {
  return [...new Set((r.conflicts ?? []).map((c) => c.field))]
}
function strengthDisplay(r: PillRecord, compact = false): string {
  const strengthConflicts = (r.conflicts ?? []).filter((c) => c.field === 'strength')
  if (strengthConflicts.length) {
    if (compact) return `SOURCE CONFLICT — openFDA: ${strengthConflicts[0].openFda || 'see detail'} | DailyMed: ${strengthConflicts[0].dailyMed || 'see detail'}`
    return `${strengthConflicts.map((c) => `openFDA: ${c.openFda || 'not listed'} | DailyMed: ${c.dailyMed || 'not listed'}`).join('; ')} (sources disagree — neither value is silently selected)`
  }
  return r.strength || 'Not listed in source data'
}
function groupByAppearance(items: PillResultItem[]): PillResultItem[][] {
  const groups: PillResultItem[][] = []
  const byKey = new Map<string, PillResultItem[]>()
  for (const item of items) {
    const key = item.appearanceKey || ''
    if (!key) { groups.push([item]); continue }
    const existing = byKey.get(key)
    if (existing) existing.push(item)
    else { const group = [item]; byKey.set(key, group); groups.push(group) }
  }
  return groups
}
function DetailRow({ label, children, ...rest }: { label: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div className="pill-kv-row" {...rest}><dt>{label}</dt><dd>{children}</dd></div>
}

function ExternalFallbackCard({ reason, compact = false }: { reason: string; compact?: boolean }) {
  return (
    <section className="pill-card pill-fallback" aria-label="External verification resources" data-pill-fallback>
      <div className="pill-card-head">
        <div>
          <h3>External verification resources</h3>
          <p className="pill-muted">{reason} No search text, case information or identifiers are sent to external sites; links open in a new tab.</p>
        </div>
      </div>
      <div className={compact ? 'pill-link-grid compact' : 'pill-link-grid'}>
        <div>
          <p className="pill-link-group-label">Official government resources</p>
          <div className="pill-links">
            {OFFICIAL_LINKS.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="pill-ext-link" title={l.note}>{l.label} ↗</a>
            ))}
          </div>
        </div>
        <div>
          <p className="pill-link-group-label">Third-party resource (not affiliated)</p>
          <div className="pill-links">
            {THIRD_PARTY_LINKS.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="pill-ext-link secondary" title={l.note}>{l.label} ↗</a>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function PillPhotoPlaceholder({ record, large = false }: { record: PillRecord; large?: boolean }) {
  return (
    <div className={large ? 'pill-photo-placeholder large' : 'pill-photo-placeholder'} role="note" aria-label="Photographs are online-only and not stored offline; use View Pill Photograph in medication details">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="m5 16 4-4 3 3 2-2 5 5M8.5 9.5h.01" /></svg>
      <span>{large ? 'Photo not stored — online only' : 'Photo online only'}</span>
      {large && <PillPhotoViewerButton record={record} />}
      {large && record.source?.dailyMedLabelUrl && (
        <a href={record.source.dailyMedLabelUrl} target="_blank" rel="noopener noreferrer" className="pill-ext-link">View official DailyMed label ↗</a>
      )}
    </div>
  )
}

function PillResultCard({ item, onDetails }: { item: PillResultItem; onDetails: (item: PillResultItem) => void }) {
  const r = item.record
  const title = r.brandName || r.genericName || 'Unnamed medication'
  const subtitle = [r.genericName && r.brandName && r.genericName.toLowerCase() !== r.brandName.toLowerCase() ? r.genericName : null, r.strength && !conflictFields(r).includes('strength') ? r.strength : null, r.labelerName].filter(Boolean).join(' · ')
  const badgeText = item.matchType === 'exact' ? 'Exact imprint match' : item.matchType === 'approximate' ? 'Approximate — verify' : 'Name / characteristic — verify'
  const conflicts = conflictFields(r)
  const physical = [r.colors?.length ? r.colors.map(titleCase).join(' / ') : null, r.shapes?.length ? r.shapes.map(titleCase).join(' / ') : null, r.sizeMm != null ? `${r.sizeMm} mm` : null, r.scoring].filter(Boolean).join(' · ') || 'Physical details not listed'
  return (
    <article className="pill-card pill-result" data-pill-result data-result-id={r.id} data-match-type={item.matchType}>
      <PillPhotoPlaceholder record={r} />
      <div className="pill-result-main">
        <div className="pill-badges">
          <span className={`pill-badge ${item.matchType === 'exact' ? 'exact' : item.matchType === 'approximate' ? 'approx' : 'other'}`}>{badgeText}</span>
          <span className={`pill-badge ${r.status === 'historical' ? 'historical' : 'current'}`}>{r.status === 'historical' ? 'Historical / discontinued' : 'Current'}</span>
          {item.matchType === 'approximate' && item.approxReason && <span className="pill-badge approx">{item.approxReason}</span>}
          {conflicts.length > 0 && <span className="pill-badge conflict">Source conflict — verify</span>}
          {r.federalLabelerAgreement === 'conflict' && <span className="pill-badge conflict">Schedule discrepancy — verify</span>}
          {r.federalLabelerAgreement === 'labeler_reported_unmatched' && <span className="pill-badge conflict">Labeler schedule not independently matched</span>}
        </div>
        <h3 className="pill-result-title">{title}</h3>
        {subtitle && <p className="pill-result-sub">{subtitle}</p>}
        <p className="pill-result-line"><b>Imprint:</b> {r.imprint || 'Not listed in source'}</p>
        <p className="pill-result-line">{physical}</p>
        {conflicts.includes('strength') && <p className="pill-result-line conflict-text"><b>Strength source conflict:</b> {strengthDisplay(r, true)}</p>}
        {conflicts.length > 0 && <p className="pill-result-line conflict-text"><b>Unresolved source conflict ({conflicts.join(', ')}):</b> review both source values in details before relying on this record.</p>}
        <p className="pill-result-line muted"><b>Federal schedule:</b> {federalSummary(r)} · <b>Kansas:</b> {kansasSummary(r)}</p>
        <p className="pill-result-line muted">NDC {r.productNdc} · Source verified {fmtDate(r.lastVerifiedAt)} · Source published {fmtDate(r.sourcePublishedDate)}</p>
        <div className="pill-result-actions">
          <button type="button" className="pill-btn small" onClick={() => onDetails(item)}>View details</button>
          {r.source?.dailyMedLabelUrl && <a className="pill-ext-link" href={r.source.dailyMedLabelUrl} target="_blank" rel="noopener noreferrer">DailyMed source ↗</a>}
          {r.source?.openFdaNdcUrl && <a className="pill-ext-link" href={r.source.openFdaNdcUrl} target="_blank" rel="noopener noreferrer">openFDA NDC ↗</a>}
        </div>
      </div>
    </article>
  )
}

function PillDetail({ item, sharedExactCount, onBack, onCopy, onViewOfficial, copyLabel }: { item: PillResultItem; sharedExactCount: number; onBack: () => void; onCopy: () => void; onViewOfficial: () => void; copyLabel: string }) {
  const r = item.record
  const conflicts = r.conflicts ?? []
  const conflictFieldSet = new Set(conflicts.map((c) => c.field))
  const title = r.brandName || r.genericName || 'Unnamed medication'
  const matchLabel = item.matchType === 'exact' ? (sharedExactCount > 1 ? 'Exact imprint match — shared by multiple records' : 'Unique exact imprint match in the available database') : item.matchType === 'approximate' ? 'Approximate match — verify' : 'Name / characteristic match — verify'
  const links = [
    r.source?.openFdaNdcUrl ? { label: 'openFDA NDC record (official source)', url: r.source.openFdaNdcUrl } : null,
    r.source?.dailyMedLabelUrl ? { label: 'DailyMed official label page', url: r.source.dailyMedLabelUrl } : null,
    r.source?.dailyMedMediaApiUrl ? { label: 'DailyMed official media metadata / label imagery (external)', url: r.source.dailyMedMediaApiUrl } : null,
    r.source?.rxNormUrl ? { label: 'RxNav / RxNorm concept', url: r.source.rxNormUrl } : null,
    r.source?.federalScheduleUrl || r.source?.deaScheduleUrl ? { label: '21 CFR Part 1308 — federal controlled substance schedules (eCFR)', url: r.source.federalScheduleUrl || r.source.deaScheduleUrl || '' } : null,
    r.source?.kansasScheduleUrl ? { label: 'Kansas Revisor — K.S.A. Chapter 65 (65-4105 through 65-4113)', url: r.source.kansasScheduleUrl } : null,
  ].filter(Boolean) as Array<{ label: string; url: string }>
  return (
    <div className="pill-detail" data-pill-detail data-record-id={r.id}>
      <div className="pill-detail-top">
        <button type="button" className="pill-back" onClick={onBack}>‹ Back to results</button>
        <span className="pill-badge reference">Reference only — not laboratory confirmation</span>
      </div>
      <div className="pill-card">
        <div className="pill-detail-head">
          <PillPhotoPlaceholder record={r} large />
          <div>
            <div className="pill-badges">
              <span className={`pill-badge ${item.matchType === 'exact' ? 'exact' : item.matchType === 'approximate' ? 'approx' : 'other'}`}>{matchLabel}</span>
              <span className={`pill-badge ${r.status === 'historical' ? 'historical' : 'current'}`}>{r.status === 'historical' ? 'Historical / discontinued' : 'Current record'}</span>
              {conflicts.length > 0 && <span className="pill-badge conflict">Source conflict — verify</span>}
            </div>
            <h2 className="pill-detail-title">{title}</h2>
            <p className="pill-result-sub">{[r.genericName, r.labelerName, `NDC ${r.productNdc}`].filter(Boolean).join(' · ')}</p>
            {sharedExactCount > 1 && <p className="pill-note warning">This imprint is shared by {sharedExactCount} records in the available database. This record is one candidate, not a confirmed identification. Compare all candidates and narrow with physical characteristics.</p>}
            {item.matchType === 'approximate' && <p className="pill-note warning">Match basis: {item.approxReason || 'approximate/partial match'}. This is not an exact imprint match or a confirmed identification.</p>}
          </div>
        </div>
      </div>

      {conflicts.length > 0 && (
        <section className="pill-alert danger" role="alert" data-pill-conflict-warning>
          <h3>Unresolved source conflict — both values retained</h3>
          <p>The available official sources disagree. CopHub does not silently choose or verify one value. Confirm against the official source records before relying on this information.</p>
          <ul>
            {conflicts.map((c, i) => (
              <li key={`${c.field}-${i}`}>
                <b>{c.field}:</b> openFDA NDC = {c.openFda ?? JSON.stringify(c.previous ?? 'not listed')} | DailyMed SPL = {c.dailyMed ?? JSON.stringify(c.current ?? 'not listed')}. {c.note}
              </li>
            ))}
          </ul>
          <div className="pill-links">
            {links.filter((l) => /openFDA|DailyMed official/.test(l.label)).map((l) => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="pill-ext-link">{l.label} ↗</a>)}
          </div>
        </section>
      )}

      <div className="pill-disclaimer visible" role="note" data-pill-disclaimer>{PILL_DISCLAIMER}</div>

      <section className="pill-card">
        <h3>Identification</h3>
        <dl className="pill-kv">
          <DetailRow label="Imprint">{r.imprint || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Imprint parts">{(r.imprintParts ?? []).length ? r.imprintParts.join(' · ') : 'Not listed in source data'}</DetailRow>
          <DetailRow label="Color">{(r.colors ?? []).length ? r.colors.join(' / ') : 'Not listed in source data'}</DetailRow>
          <DetailRow label="Shape">{(r.shapes ?? []).length ? r.shapes.join(' / ') : 'Not listed in source data'}</DetailRow>
          <DetailRow label="Size">{r.sizeMm != null ? `${r.sizeMm} mm` : 'Not listed in source data'}</DetailRow>
          <DetailRow label="Scoring">{r.scoring || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Dosage form">{r.dosageForm || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Prescription status">{r.prescriptionStatus || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Product type">{r.productType || 'Not listed in source data'}</DetailRow>
        </dl>
        <p className="pill-help">SPL imprint text is semicolon-delimited; the source does not reliably identify which side of the pill each part appears on. “Not listed in source data” is unavailable information, not a verified negative finding.</p>
      </section>

      <section className="pill-card">
        <h3>Medication information</h3>
        <dl className="pill-kv">
          <DetailRow label="Brand name">{r.brandName || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Generic name">{r.genericName || 'Not listed in source data'}</DetailRow>
          <DetailRow label={conflictFieldSet.has('strength') ? 'Strength — sources conflict' : 'Strength'}>
            <span className={conflictFieldSet.has('strength') ? 'conflict-text' : undefined}>{strengthDisplay(r)}</span>
          </DetailRow>
          <DetailRow label="Active ingredients">
            {(r.activeIngredients ?? []).length ? (
              <ul className="pill-inline-list">
                {r.activeIngredients.map((x, i) => <li key={`${x.name}-${i}`}>{x.name}{x.strength ? ` — ${x.strength}` : ''}{conflictFieldSet.has('strength') ? ' (openFDA listing; see DailyMed conflict above)' : ''}</li>)}
              </ul>
            ) : 'Not listed in source data'}
          </DetailRow>
          <DetailRow label="Manufacturer / labeler">{r.labelerName || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Marketing category">{r.marketingCategory || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Marketing status">{r.marketingStatus || (r.status === 'historical' ? 'Historical / discontinued' : 'Current')}</DetailRow>
          <DetailRow label="Marketing start">{r.marketingStartDate || 'Not listed in source data'}</DetailRow>
          <DetailRow label="Marketing end">{r.marketingEndDate || r.status === 'historical' ? (r.marketingEndDate || 'Not listed') : 'Not listed (no end date in source)'}</DetailRow>
          <DetailRow label="Product NDC">{r.productNdc}</DetailRow>
          <DetailRow label="Package NDCs">{(r.packageNdcs ?? []).length ? r.packageNdcs.join(', ') : 'Not listed in source data'}</DetailRow>
          <DetailRow label="RxCUI">{r.rxcui || 'Not listed in source data'}</DetailRow>
          <DetailRow label="UNII identifiers">{(r.unii ?? []).length ? r.unii.join(', ') : 'Not listed in source data'}</DetailRow>
          <DetailRow label="Routes">{(r.route ?? []).length ? r.route.join(', ') : 'Not listed in source data'}</DetailRow>
        </dl>
      </section>

      <section className="pill-card" data-pill-controlled>
        <h3>Controlled substance classifications</h3>
        <dl className="pill-kv">
          <DetailRow label="Labeler-reported DEA schedule (FDA NDC)">{r.deaSchedule || 'Not reported by labeler'}</DetailRow>
          <DetailRow label="Federal — independent (21 CFR 1308)">{r.federalSchedule ? <><b>{r.federalSchedule}</b> — independently matched</> : 'No active-ingredient match in 21 CFR Part 1308 (not a legal determination)'}</DetailRow>
          <DetailRow label="Federal match basis / formulations">{r.federalScheduleBasis || 'No matched rule'}</DetailRow>
          <DetailRow label="Labeler / independent agreement">{agreementText(r)}</DetailRow>
          <DetailRow label="Kansas — independent (K.S.A. 65-4105 through 65-4113)">
            {r.kansasSchedule ? <><b>{r.kansasSchedule}</b> — independently matched{r.kansasSchedule && !r.federalSchedule ? ' (state-only classification; not matched federally)' : ''}</> : 'No match in official Kansas sources (not a legal determination)'}
          </DetailRow>
          <DetailRow label="Kansas match basis / exemptions">{r.kansasScheduleBasis || 'No matched rule'}</DetailRow>
        </dl>
        <p className="pill-help">Federal and Kansas classifications are automated official-source matches, not legal advice. Controlled status may depend on concentration, formulation, exemptions, isomers and statutory qualifications; labeler-reported schedules are not treated as independently verified. Verify current law before enforcement action.</p>
        <div className="pill-links">
          <a href="https://www.ecfr.gov/current/title-21/part-1308" target="_blank" rel="noopener noreferrer" className="pill-ext-link">21 CFR Part 1308 (eCFR) ↗</a>
          <a href="https://www.ksrevisor.org/statutes/chapters/ch65/" target="_blank" rel="noopener noreferrer" className="pill-ext-link">Kansas Revisor K.S.A. Chapter 65 ↗</a>
        </div>
      </section>

      {(r.sourceVariances ?? []).length > 0 && (
        <section className="pill-card">
          <h3>Resolved source variances</h3>
          <p className="pill-help">Both source values are retained. These variances were resolved only by explicit naming, formatting, completeness or unit-notation rules.</p>
          <ul className="pill-inline-list">
            {(r.sourceVariances ?? []).map((v, i) => <li key={`${v.field}-${i}`}><b>{v.field}:</b> openFDA NDC = {v.openFda ?? '—'} | DailyMed SPL = {v.dailyMed ?? '—'} — {v.note || v.resolution}</li>)}
          </ul>
        </section>
      )}

      <section className="pill-card">
        <h3>Source, verification and photographs</h3>
        <dl className="pill-kv">
          <DetailRow label="Record last verified">{fmtDate(r.lastVerifiedAt)}</DetailRow>
          <DetailRow label="First seen">{fmtDate(r.firstSeenAt)}</DetailRow>
          <DetailRow label="Source published">{fmtDate(r.sourcePublishedDate)}</DetailRow>
          <DetailRow label="Historical reason">{r.historicalReason ? String(r.historicalReason).replace(/_/g, ' ') : 'Not applicable'}</DetailRow>
          <DetailRow label="Data flags">{(r.flags ?? []).length ? r.flags.map((f) => f.replace(/_/g, ' ')).join(' · ') : 'None'}</DetailRow>
          <DetailRow label="Photograph status">Online-only, on request — not stored offline or redistributed by CopHub</DetailRow>
        </dl>
        <p className="pill-help">Approved public-domain photographs load directly from the external provider only when View Pill Photograph is selected. CopHub does not store, proxy or redistribute photograph files. Providers with unresolved reuse permissions (including DailyMed labeler-submitted imagery) remain unavailable. The official DailyMed label/media links open externally for reference.</p>
        <div className="pill-links">
          {links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="pill-ext-link">{l.label} ↗</a>)}
          {r.source?.dailyMedLabelUrl && <button type="button" className="pill-btn small" onClick={onViewOfficial}>Open official DailyMed label / imagery ↗</button>}
        </div>
      </section>

      <section className="pill-alert">
        <h3>Reference-only safeguards</h3>
        <ul>
          <li>Visual characteristics cannot confirm chemical composition; laboratory analysis may be necessary.</li>
          <li>Counterfeit medications may imitate legitimate pharmaceutical products.</li>
          <li>Controlled-substance classifications do not independently establish unlawful possession.</li>
          <li>Results do not establish reasonable suspicion, probable cause or grounds for enforcement.</li>
          <li>This feature does not provide medical dosing, treatment or consumption recommendations.</li>
        </ul>
      </section>

      <div className="pill-detail-actions">
        <button type="button" className="pill-btn primary" onClick={onCopy}>{copyLabel}</button>
        <button type="button" className="pill-btn" onClick={onBack}>Back to results</button>
      </div>

      <ExternalFallbackCard reason="Use these resources to independently verify this record or resolve source conflicts." compact />
    </div>
  )
}

export default function PillIdentifier({ onBack }: { onBack: () => void }) {
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [engine, setEngine] = useState<PillEngine | null>(null)
  const [manifest, setManifest] = useState<PillManifest | null>(null)
  const [remoteManifest, setRemoteManifest] = useState<PillManifest | null>(null)
  const [dataSource, setDataSource] = useState<'online' | 'offline' | null>(null)
  const [offlinePointer, setOfflinePointer] = useState<PillOfflinePointer | null>(null)
  const [estimate, setEstimate] = useState<{ usageMB: number; quotaMB: number; requiredMB: number; fits: boolean; persistent: boolean } | null>(null)
  const [offlineBusy, setOfflineBusy] = useState(false)
  const [progress, setProgress] = useState<PillDownloadProgress | null>(null)
  const [offlineNotice, setOfflineNotice] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS)
  const [page, setPage] = useState(1)
  const [searchNonce, setSearchNonce] = useState(0)
  const [out, setOut] = useState<PillSearchOutput | null>(null)
  const [searchingHint, setSearchingHint] = useState(false)
  const [selected, setSelected] = useState<PillResultItem | null>(null)
  const [copyLabel, setCopyLabel] = useState('Copy reference details')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchSeq = useRef(0)
  const searchInputRef = useRef<HTMLInputElement | null>(null)

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3600)
  }, [])

  const activate = useCallback((res: PillLoadResult) => {
    const decoded = decodeIndex(res.index) as PillRecord[]
    const nextEngine = createPillSearch(decoded) as PillEngine
    setEngine(nextEngine)
    setManifest(res.manifest)
    setDataSource(res.source)
    setLoadState('ready')
    setLoadError('')
    setSelected(null)
  }, [])

  useEffect(() => {
    let alive = true
    void (async () => {
      setLoadState('loading')
      setLoadError('')
      const pointer = loadOfflinePointer()
      if (alive) setOfflinePointer(pointer)
      let remote: PillManifest | null = null
      try {
        remote = await fetchPillManifest()
        if (alive) setRemoteManifest(remote)
      } catch { /* offline or manifest unavailable; cached copy may still work */ }
      try {
        if (pointer) {
          const cached = await readOfflinePillDataset(pointer)
          if (!alive) return
          activate(cached)
          return
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('No internet connection and no offline pill database is saved on this device. Connect to the internet, or open Settings/Pill Identifier and download the optional offline database while online.')
        const target = remote ?? await fetchPillManifest()
        if (alive) setRemoteManifest(target)
        const online = await fetchOnlinePillDataset(target)
        if (!alive) return
        activate(online)
      } catch (err) {
        if (!alive) return
        setLoadError((err as Error)?.message || 'Unable to load the pill database.')
        setLoadState('error')
      }
    })()
    return () => { alive = false; abortRef.current?.abort() }
  }, [reloadKey, activate])

  useEffect(() => {
    const m = manifest || remoteManifest
    if (!m) return
    void pillStorageEstimate(m.data.bytes + 16384).then(setEstimate).catch(() => undefined)
  }, [manifest, remoteManifest])

  // Search as you type with debounce and stale-result protection.
  useEffect(() => {
    if (!engine) { setOut(null); return }
    if (!hasCriteria(filters)) { setOut(null); setSearchingHint(false); return }
    const imprintOnly = !!(filters.imprint1.trim() || filters.imprint2.trim()) && !filters.name.trim() && !filters.ingredient.trim() && !filters.strength.trim() && !filters.productNdc.trim() && !filters.packageNdc.trim() && !filters.rxcui.trim() && !filters.color && !filters.shape && !filters.sizeMin && !filters.sizeMax && !filters.scoring && !filters.manufacturer.trim() && (!filters.schedule || filters.schedule === 'any') && (!filters.kansasSchedule || filters.kansasSchedule === 'any') && (!filters.status || filters.status === 'all')
    const imprintInput = `${filters.imprint1} ${filters.imprint2}`.replace(/[^A-Za-z0-9]+/g, '')
    if (imprintOnly && imprintInput.length < 2) {
      setOut(null)
      setSearchingHint(true)
      return
    }
    const seq = ++searchSeq.current
    setSearchingHint(true)
    const timer = setTimeout(() => {
      if (seq !== searchSeq.current) return
      try {
        const next = engine.search({ ...(filters as unknown as PillSearchParams), page, pageSize: 12 })
        if (seq !== searchSeq.current) return
        setOut(next)
        setSearchingHint(false)
      } catch (err) {
        if (seq !== searchSeq.current) return
        setSearchingHint(false)
        showToast(`Search failed: ${(err as Error)?.message || 'invalid criteria'}`)
      }
    }, 140)
    return () => clearTimeout(timer)
  }, [engine, filters, page, searchNonce, showToast])

  const setField = useCallback(<K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
    setSelected(null)
  }, [])

  const clearFilters = useCallback(() => {
    setFilters(EMPTY_FILTERS)
    setPage(1)
    setSelected(null)
    setOut(null)
    setSearchingHint(false)
    searchSeq.current++
  }, [])

  const toggleColor = (value: string) => setField('color', filters.color === value ? '' : value)
  const toggleShape = (value: string) => setField('shape', filters.shape === value ? '' : value)

  const startDownload = useCallback(async (isUpdate = false) => {
    const target = remoteManifest || manifest
    if (!target || offlineBusy) return
    const controller = new AbortController()
    abortRef.current = controller
    setOfflineBusy(true)
    setProgress({ phase: 'checking', received: 0, total: target.data.bytes, percent: 0 })
    setOfflineNotice('')
    try {
      const pointer = await downloadPillOffline(target, {
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      })
      setOfflinePointer(pointer)
      setRemoteManifest(target)
      if (dataSource === 'offline' || !engine) {
        const cached = await readOfflinePillDataset(pointer)
        activate(cached)
      }
      setOfflineNotice(isUpdate ? `Offline pill database updated to ${pointer.version}.` : `Offline pill database saved (version ${pointer.version}).`)
      showToast(isUpdate ? 'Offline pill database updated.' : 'Offline pill database downloaded.')
    } catch (err) {
      setOfflineNotice((err as Error)?.message || 'Offline download failed.')
      setProgress(null)
    } finally {
      abortRef.current = null
      setOfflineBusy(false)
    }
  }, [remoteManifest, manifest, offlineBusy, dataSource, engine, activate, showToast])

  const cancelDownload = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  const removeOffline = useCallback(async () => {
    if (offlineBusy) return
    try {
      await removePillOffline()
      setOfflinePointer(null)
      setProgress(null)
      setOfflineNotice('Offline pill database removed from this device. Legal statutes, citations, favorites and settings were not changed.')
      showToast('Offline pill database removed.')
      if (dataSource === 'offline') {
        setEngine(null); setSelected(null); setOut(null); setDataSource(null); setLoadState('loading')
        setReloadKey((n) => n + 1)
      }
    } catch (err) {
      setOfflineNotice(`Could not remove offline pill database: ${(err as Error)?.message || 'unknown error'}`)
    }
  }, [offlineBusy, dataSource, showToast])

  const refreshRemote = useCallback(async () => {
    try {
      const m = await fetchPillManifest()
      setRemoteManifest(m)
      setOfflineNotice('Checked for pill database updates.')
    } catch (err) {
      setOfflineNotice(`Update check failed: ${(err as Error)?.message || 'network error'}. The current database remains usable.`)
    }
  }, [])

  const copyReference = useCallback(() => {
    if (!selected) return
    const r = selected.record
    const matchLabel = selected.matchType === 'exact' ? (out && out.exactCount > 1 ? `Exact imprint match — shared by ${out.exactCount} records` : 'Unique exact imprint match in available database') : selected.matchType === 'approximate' ? `Approximate match — verify (${selected.approxReason || 'not exact'})` : 'Name/characteristic match — verify'
    const lines = [
      'CopHub Pill Identifier — POTENTIAL REFERENCE MATCH, NOT A CONFIRMED CHEMICAL IDENTIFICATION OR LABORATORY RESULT',
      PILL_DISCLAIMER,
      '',
      `Match designation: ${matchLabel}`,
      `Record status: ${r.marketingStatus || (r.status === 'historical' ? 'Historical / discontinued' : 'Current')}`,
      `Medication: ${r.brandName || r.genericName || 'Unnamed medication'}${r.genericName && r.genericName !== r.brandName ? ` (${r.genericName})` : ''}`,
      `Strength: ${strengthDisplay(r)}`,
      `Active ingredients: ${(r.activeIngredients ?? []).map((x) => `${x.name}${x.strength ? ` ${x.strength}` : ''}`).join('; ') || 'Not listed in source data'}`,
      `Manufacturer/labeler: ${r.labelerName || 'Not listed in source data'}`,
      `Imprint: ${r.imprint || 'Not listed in source data'}`,
      `Color: ${(r.colors ?? []).join(' / ') || 'Not listed in source data'}`,
      `Shape: ${(r.shapes ?? []).join(' / ') || 'Not listed in source data'}`,
      `Size: ${r.sizeMm != null ? `${r.sizeMm} mm` : 'Not listed in source data'}`,
      `Scoring: ${r.scoring || 'Not listed in source data'}`,
      `Dosage form: ${r.dosageForm || 'Not listed in source data'}`,
      `Federal schedule (labeler-reported FDA NDC): ${r.deaSchedule || 'Not reported by labeler'}`,
      `Federal schedule (independent 21 CFR 1308 match): ${r.federalSchedule || 'No match in verified source'}`,
      `Labeler/independent agreement: ${agreementText(r)}`,
      `Kansas classification (independent K.S.A. match): ${r.kansasSchedule || 'No match in official Kansas source'}${r.kansasSchedule && !r.federalSchedule ? ' (state-only)' : ''}`,
      `Product NDC: ${r.productNdc}`,
      `Package NDCs: ${(r.packageNdcs ?? []).join(', ') || 'Not listed in source data'}`,
      `RxCUI: ${r.rxcui || 'Not listed in source data'}`,
      `Source verification date: ${fmtDate(r.lastVerifiedAt)}`,
      `Primary source: ${r.source?.dailyMedLabelUrl || r.source?.openFdaNdcUrl || 'Official source link unavailable'}`,
      r.conflicts?.length ? `UNRESOLVED SOURCE CONFLICTS: ${r.conflicts.map((c) => `${c.field} (openFDA: ${c.openFda || 'not listed'} | DailyMed: ${c.dailyMed || 'not listed'})`).join('; ')}` : null,
      '',
      'Reference only: results do not establish probable cause, unlawful possession or grounds for enforcement. Verify through official resources and agency-approved testing procedures.',
    ].filter((x): x is string => x !== null)
    const text = lines.join('\n')
    const done = () => {
      showToast('Reference details copied — potential reference match only, not a confirmed identification.')
      setCopyLabel('Copied — potential reference only')
      setTimeout(() => setCopyLabel('Copy reference details'), 2200)
    }
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => { fallbackCopy(text); done() })
    } else { fallbackCopy(text); done() }
  }, [selected, out, showToast])

  const openOfficial = useCallback(() => {
    if (selected?.record.source?.dailyMedLabelUrl) window.open(selected.record.source.dailyMedLabelUrl, '_blank', 'noopener,noreferrer')
  }, [selected])

  const targetManifest = remoteManifest || manifest
  const updateAvailable = !!(offlinePointer && targetManifest && targetManifest.version !== offlinePointer.version)
  const offlineSyncedWithTarget = !!(offlinePointer && targetManifest && offlinePointer.version === targetManifest.version)
  const downloadBytes = targetManifest?.data.bytes || 0
  const estimatedStorage = targetManifest ? targetManifest.data.bytes + 16384 : 0

  const selectedAppearanceGroups = out?.exactAppearanceGroups ?? 0
  const conflictCountOnPage = out?.results.filter((x) => (x.record.conflicts ?? []).length > 0).length ?? 0
  const approximateOnly = !!(out && out.criteria.hasImprint && out.total > 0 && out.exactCount === 0 && out.approximateCount > 0)
  const ambiguousExact = !!(out && out.criteria.hasImprint && out.exactCount > 1)
  const uniqueExact = !!(out && out.criteria.hasImprint && out.exactCount === 1)
  const fallbackReason = !out
    ? 'Use these independent options to verify a medication.'
    : out.total === 0
      ? 'No matching records were found in the available database.'
      : ambiguousExact
        ? `${out.exactCount} records share this exact imprint, so the imprint alone is insufficient to distinguish them.`
        : approximateOnly
          ? 'No exact imprint match was found; approximate candidates are not confirmed matches.'
          : conflictCountOnPage > 0
            ? 'One or more shown records contain unresolved source conflicts.'
            : 'Verify any candidate against official labeling and other authoritative resources.'
  const exactItems = out?.results.filter((x) => x.matchType === 'exact') ?? []
  const approximateItems = out?.results.filter((x) => x.matchType === 'approximate') ?? []
  const otherItems = out?.results.filter((x) => x.matchType !== 'exact' && x.matchType !== 'approximate') ?? []
  const exactGroups = useMemo(() => groupByAppearance(exactItems), [exactItems])
  const totalPages = out ? Math.max(1, Math.ceil(out.total / out.pageSize)) : 1

  return (
    <div className="app-shell pill-shell" data-pill-shell>
      <div className="app-main pill-main mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+28px)]">
        <header className="pill-header">
          <button type="button" onClick={onBack} aria-label="Back to Lookup" className="pill-back-icon">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <div className="min-w-0">
            <h1 className="pill-title">Pill Identifier</h1>
            <p className="pill-subtitle">CopHub Quick Tools · Reference only</p>
          </div>
          <span className="pill-badge reference">Beta</span>
        </header>

        <div className="pill-disclaimer visible" role="note" data-pill-disclaimer>{PILL_DISCLAIMER}</div>

        <div className={`pill-workspace${selected ? ' has-detail' : ''}`} data-pill-workspace>
        <div className={`pill-search-pane${selected ? ' pill-search-pane-mobile-hidden' : ''}`} data-pill-search-pane>
          <>
            {loadState === 'error' && (
              <div className="pill-alert danger" role="alert" data-pill-load-error>
                <h3>Pill database unavailable</h3>
                <p>{loadError}</p>
                <div className="pill-links">
                  <button type="button" className="pill-btn small" onClick={() => setReloadKey((n) => n + 1)}>Retry loading</button>
                  {offlinePointer && <button type="button" className="pill-btn small" onClick={() => void removeOffline()}>Remove saved offline pill database</button>}
                </div>
              </div>
            )}
            {loadState === 'loading' && (
              <div className="pill-card pill-loading" role="status" data-pill-loading>
                <div className="pill-spinner" aria-hidden="true" /> Loading verified pill database…
              </div>
            )}

            <section className="pill-card pill-search-card" aria-label="Pill search filters">
              <div className="pill-field-row">
                <label className="pill-field">
                  <span>Imprint (Side 1)</span>
                  <input ref={searchInputRef} type="text" value={filters.imprint1} onChange={(e) => setField('imprint1', e.target.value)} placeholder="e.g. M367" maxLength={80} autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search" />
                </label>
                <label className="pill-field">
                  <span>Imprint (Side 2 — optional)</span>
                  <input type="text" value={filters.imprint2} onChange={(e) => setField('imprint2', e.target.value)} placeholder="e.g. 10" maxLength={80} autoComplete="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="search" />
                </label>
              </div>
              <p className="pill-help">Search updates as you type. Spaces, punctuation, case and side order are normalized; O/0, I/1, B/8 and S/5 transcription differences are flagged approximate, never exact.</p>

              <div className="pill-chip-section">
                <p className="pill-chip-label">Color <span>· multicolored pills match any listed color</span></p>
                <div className="pill-chips" role="group" aria-label="Filter by color">
                  {COLORS.map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={filters.color === value} className={`pill-chip color-${value.toLowerCase()}`} onClick={() => toggleColor(value)}>
                      <span className="pill-swatch" aria-hidden="true" />{label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pill-chip-section">
                <p className="pill-chip-label">Shape</p>
                <div className="pill-chips" role="group" aria-label="Filter by shape">
                  {SHAPES.map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={filters.shape === value} className="pill-chip" onClick={() => toggleShape(value)}>{label}</button>
                  ))}
                </div>
              </div>

              <details className="pill-more" open={undefined}>
                <summary><span>More filters</span><small>Name, ingredient, strength, NDC/package NDC, RxCUI, size, scoring, schedules, status</small></summary>
                <div className="pill-more-grid">
                  <label className="pill-field"><span>Medication name</span><input type="text" value={filters.name} onChange={(e) => setField('name', e.target.value)} placeholder="Brand or generic name" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Active ingredient</span><input type="text" value={filters.ingredient} onChange={(e) => setField('ingredient', e.target.value)} placeholder="e.g. acetaminophen" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Strength</span><input type="text" value={filters.strength} onChange={(e) => setField('strength', e.target.value)} placeholder="e.g. 10 mg" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Manufacturer / labeler</span><input type="text" value={filters.manufacturer} onChange={(e) => setField('manufacturer', e.target.value)} placeholder="e.g. Teva" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Product NDC</span><input type="text" inputMode="numeric" value={filters.productNdc} onChange={(e) => setField('productNdc', e.target.value)} placeholder="e.g. 0003-0893" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Package NDC</span><input type="text" inputMode="numeric" value={filters.packageNdc} onChange={(e) => setField('packageNdc', e.target.value)} placeholder="e.g. 0003-0893-21" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>RxCUI</span><input type="text" inputMode="numeric" value={filters.rxcui} onChange={(e) => setField('rxcui', e.target.value)} placeholder="e.g. 1366347" autoComplete="off" spellCheck={false} /></label>
                  <label className="pill-field"><span>Scoring</span><select value={filters.scoring} onChange={(e) => setField('scoring', e.target.value)}><option value="">Any</option><option value="scored">Scored</option><option value="unscored">Not scored</option></select></label>
                  <label className="pill-field"><span>Size min (mm)</span><input type="number" inputMode="decimal" min={0} max={80} step="0.5" value={filters.sizeMin} onChange={(e) => setField('sizeMin', e.target.value)} placeholder="e.g. 5" /></label>
                  <label className="pill-field"><span>Size max (mm)</span><input type="number" inputMode="decimal" min={0} max={80} step="0.5" value={filters.sizeMax} onChange={(e) => setField('sizeMax', e.target.value)} placeholder="e.g. 10" /></label>
                  <label className="pill-field"><span>Federal schedule</span>
                    <select value={filters.schedule} onChange={(e) => setField('schedule', e.target.value)}>
                      <option value="any">Any / not filtered</option><option value="scheduled">Scheduled (verified or labeler-reported)</option><option value="CII">Schedule II</option><option value="CIII">Schedule III</option><option value="CIV">Schedule IV</option><option value="CV">Schedule V</option><option value="none">Not listed as scheduled</option>
                    </select>
                  </label>
                  <label className="pill-field"><span>Kansas schedule</span>
                    <select value={filters.kansasSchedule} onChange={(e) => setField('kansasSchedule', e.target.value)}>
                      <option value="any">Any / not filtered</option><option value="scheduled">Matched in Kansas sources</option><option value="CII">Schedule II</option><option value="CIII">Schedule III</option><option value="CIV">Schedule IV</option><option value="CV">Schedule V</option><option value="none">No match in Kansas sources</option>
                    </select>
                  </label>
                  <label className="pill-field"><span>Marketing status</span>
                    <select value={filters.status} onChange={(e) => setField('status', e.target.value)}>
                      <option value="all">Current and historical</option><option value="current">Current only</option><option value="historical">Historical / discontinued only</option>
                    </select>
                  </label>
                </div>
              </details>

              <div className="pill-form-actions">
                <button type="button" className="pill-btn primary" onClick={() => setSearchNonce((n) => n + 1)} disabled={!engine}>Search now</button>
                <button type="button" className="pill-btn" onClick={clearFilters} disabled={!hasCriteria(filters)}>Clear filters</button>
                {(filters.color || filters.shape) && <span className="pill-filter-summary">Active physical filters: {[filters.color, filters.shape].filter(Boolean).join(' · ')}</span>}
              </div>
              <p className="pill-status-line" role="status" aria-live="polite">
                {loadingText(loadState, searchingHint, dataSource, manifest)}
              </p>
            </section>

            {!hasCriteria(filters) && loadState === 'ready' && (
              <section className="pill-card pill-intro">
                <h3>Search by imprint, physical characteristics or identifiers</h3>
                <p>Enter all or part of an imprint, select a color or shape, or open <b>More filters</b> for name, active ingredient, strength, NDC, package NDC, RxCUI, size, scoring, schedules and marketing status.</p>
                <p className="pill-help">Pill identification results are for preliminary reference only. Search runs locally on this device after the database loads; no search history, case information or personal information is sent anywhere.</p>
              </section>
            )}

            {searchingHint && !out && hasCriteria(filters) && (
              <div className="pill-card pill-hint" role="status">Keep typing — enter at least 2 characters for an imprint-only search.</div>
            )}

            {out && (
              <div className="pill-results" data-pill-results>
                <div className="pill-results-head">
                  <h2>{out.total === 0 ? 'No matching records' : `${out.total} potential reference ${out.total === 1 ? 'match' : 'matches'}`}</h2>
                  <p className="pill-muted" data-pill-summary>
                    {out.total > 0 ? `${out.exactCount} exact imprint · ${out.approximateCount} approximate · ${out.nameFilterCount} name/characteristic · page ${out.page} of ${totalPages}` : 'Check the spelling, try fewer filters, or use the official verification resources below.'}
                  </p>
                </div>

                {out.total > 0 && ambiguousExact && (
                  <div className="pill-alert warning" role="status" data-pill-ambiguity>
                    <h3>{out.exactCount} products share this exact imprint</h3>
                    <p>The imprint alone is insufficient to distinguish these candidates; {selectedAppearanceGroups} distinct physical appearance {selectedAppearanceGroups === 1 ? 'group exists' : 'groups exist'} among the exact matches. No single candidate is designated as the confirmed medication. Narrow with color, shape, size, scoring, strength, name, labeler, NDC/RxCUI or schedule.</p>
                  </div>
                )}
                {out.total > 0 && uniqueExact && (
                  <div className="pill-alert info" role="status" data-pill-unique-exact>
                    <h3>Unique exact imprint match in the available database</h3>
                    <p>One record matches this imprint exactly in the available database. This is a database match only — it is not a definitive identification of the physical substance. Verify color, shape, size, scoring, marking, official labeling and, where needed, laboratory analysis.</p>
                  </div>
                )}
                {out.total > 0 && out.criteria.hasImprint && out.exactCount === 0 && (
                  <div className="pill-alert warning" role="status" data-pill-no-exact>
                    <h3>No exact imprint match found</h3>
                    <p>{out.approximateCount > 0 ? 'The candidates below are approximate or characteristic-based matches only. They are not exact imprint matches and are not confirmed identifications.' : 'No record matched the entered imprint under exact or approximate rules.'}</p>
                  </div>
                )}
                {out.total > 0 && !out.criteria.hasImprint && (
                  <div className="pill-alert info" role="status"><p>No imprint was entered, so these are name/characteristic matches only — not exact imprint matches. Verify all physical characteristics and official labeling.</p></div>
                )}
                {conflictCountOnPage > 0 && (
                  <div className="pill-alert danger" role="status" data-pill-conflict-summary>
                    <h3>Source conflict warning</h3>
                    <p>{conflictCountOnPage} shown {conflictCountOnPage === 1 ? 'record has' : 'records have'} unresolved openFDA/DailyMed source conflicts. Both values are retained and displayed; no unverified value is silently selected.</p>
                  </div>
                )}
                {out.total === 0 && <div className="pill-empty" data-pill-empty>No reference matches were found for the current criteria.</div>}

                {exactItems.length > 0 && (
                  <section className="pill-section" aria-label="Exact imprint matches">
                    <h3 className="pill-section-label exact">Exact imprint matches{out.exactCount > 1 ? ` — ${out.exactCount} candidates` : ''}</h3>
                    {out.exactCount > 1 && <p className="pill-section-help">These records match the imprint exactly. Equivalent physical appearances are grouped visually, but every distinct medication, strength, labeler and product identifier remains listed separately.</p>}
                    {exactGroups.map((group, gi) => {
                      const groupMulti = group.length > 1 && !!group[0].appearanceKey
                      return (
                        <div key={`eg-${gi}`} className={groupMulti ? 'pill-group' : 'pill-group single'} data-pill-appearance-group={groupMulti ? 'multi' : 'single'}>
                          {groupMulti && <p className="pill-group-label">Equivalent physical appearance — {group.length} records on this page share imprint, color, shape, size, scoring and dosage form; distinct medications/strengths/labelers/NDCs follow.</p>}
                          {group.map((item) => <PillResultCard key={item.record.id} item={item} onDetails={setSelected} />)}
                        </div>
                      )
                    })}
                  </section>
                )}
                {approximateItems.length > 0 && (
                  <section className="pill-section" aria-label="Approximate matches">
                    <h3 className="pill-section-label approx">Approximate matches — verify, not confirmed</h3>
                    <p className="pill-section-help">Partial imprint or common transcription ambiguity (O/0, I/1, B/8, S/5). These are never exact matches.</p>
                    {approximateItems.map((item) => <PillResultCard key={item.record.id} item={item} onDetails={setSelected} />)}
                  </section>
                )}
                {otherItems.length > 0 && (
                  <section className="pill-section" aria-label="Name and characteristic matches">
                    <h3 className="pill-section-label">Name / characteristic matches</h3>
                    {otherItems.map((item) => <PillResultCard key={item.record.id} item={item} onDetails={setSelected} />)}
                  </section>
                )}
                {out.total > 12 && (
                  <nav className="pill-pagination" aria-label="Result pages">
                    <button type="button" className="pill-btn small" disabled={out.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>‹ Previous</button>
                    <span>Page {out.page} of {totalPages}</span>
                    <button type="button" className="pill-btn small" disabled={!out.hasMore} onClick={() => setPage((p) => p + 1)}>Next ›</button>
                  </nav>
                )}
              </div>
            )}

            <ExternalFallbackCard reason={fallbackReason} compact />

            <section className="pill-card pill-offline-card" aria-label="Offline pill database" data-pill-offline>
              <div className="pill-card-head">
                <div>
                  <h3>Offline pill database</h3>
                  <p className="pill-muted">Optional, explicit download. Opening CopHub or this tool never automatically downloads or saves the full pill database. The pill database is stored separately from legal statutes, regulations, citations, favorites and settings; removing it never removes those items.</p>
                </div>
              </div>
              {targetManifest ? (
                <>
                  <dl className="pill-kv compact">
                    <DetailRow label="Database version">{targetManifest.version}{offlinePointer ? ` · saved offline: ${offlinePointer.version}` : ''}</DetailRow>
                    <DetailRow label="Last updated">{fmtDate(targetManifest.updatedAt)}</DetailRow>
                    <DetailRow label="Last successful sync">{fmtDate(targetManifest.lastSuccessfulSync)}</DetailRow>
                    <DetailRow label="Dataset">{num(targetManifest.counts.totalRecords)} records ({num(targetManifest.counts.currentRecords)} current, {num(targetManifest.counts.historicalRecords)} historical) · version {targetManifest.version}</DetailRow>
                    <DetailRow label="Exact download size">{num(targetManifest.data.bytes)} bytes ({bytesLabel(targetManifest.data.bytes)}){targetManifest.data.gzipBytes ? ` · compressed transfer ~${bytesLabel(targetManifest.data.gzipBytes)}` : ''}</DetailRow>
                    <DetailRow label="Estimated local storage">~{bytesLabel(estimatedStorage)} (database plus manifest/cache overhead; low-storage check reserves 15% free-space headroom)</DetailRow>
                    <DetailRow label="Offline status" data-offline-status>
                      {offlineBusy ? (progress?.phase === 'verifying' ? 'Verifying download…' : progress?.phase === 'finalizing' ? 'Finalizing offline database…' : 'Downloading…') : offlinePointer ? (updateAvailable ? `Saved v${offlinePointer.version} · update available v${targetManifest.version}` : `Available offline — version ${offlinePointer.version} saved on this device`) : 'Not downloaded — online search only'}
                    </DetailRow>
                    {estimate && <DetailRow label="Device storage estimate">{estimate.quotaMB ? `${estimate.usageMB.toFixed(1)} MB used of ${estimate.quotaMB.toFixed(1)} MB available${estimate.persistent ? ' · persistent storage granted' : ''}` : 'Browser storage estimate unavailable'}</DetailRow>}
                  </dl>
                  {offlineBusy && progress && (
                    <div className="pill-progress-wrap" role="status" aria-live="polite" data-pill-download-progress>
                      <div className="pill-progress-bar"><span style={{ width: `${Math.max(2, progress.percent)}%` }} /></div>
                      <p className="pill-help">{progress.phase === 'downloading' ? `Downloading ${bytesLabel(progress.received)} of ${bytesLabel(progress.total)} (${progress.percent}%)` : progress.phase === 'verifying' ? 'Verifying SHA-256 checksum and record count before activation…' : progress.phase === 'finalizing' ? 'Activating verified offline database…' : 'Preparing download…'}</p>
                    </div>
                  )}
                  {offlineNotice && <p className="pill-note" role="status" data-pill-offline-notice>{offlineNotice}</p>}
                  <div className="pill-form-actions">
                    {!offlineBusy && !offlinePointer && <button type="button" className="pill-btn primary" onClick={() => void startDownload(false)} disabled={loadState !== 'ready'} data-pill-download>Download offline database ({bytesLabel(downloadBytes)})</button>}
                    {!offlineBusy && offlinePointer && !updateAvailable && <button type="button" className="pill-btn" onClick={() => void startDownload(false)} data-pill-redownload>Re-download offline database</button>}
                    {!offlineBusy && updateAvailable && <button type="button" className="pill-btn primary" onClick={() => void startDownload(true)} data-pill-update>Update offline database to v{targetManifest.version} ({bytesLabel(downloadBytes)})</button>}
                    {!offlineBusy && <button type="button" className="pill-btn" onClick={() => void refreshRemote()} data-pill-check-update>Check for updates</button>}
                    {offlineBusy && <button type="button" className="pill-btn danger" onClick={cancelDownload} data-pill-cancel-download>Cancel download</button>}
                    {offlinePointer && !offlineBusy && <button type="button" className="pill-btn danger" onClick={() => void removeOffline()} data-pill-remove>Remove offline database</button>}
                  </div>
                </>
              ) : (
                <p className="pill-muted">Database manifest unavailable{loadState === 'error' ? `: ${loadError}` : loadState === 'loading' ? ' while loading…' : '.'} Online search is unavailable until a verified database can be loaded.</p>
              )}
            </section>
          </>
        </div>
        {selected && (
          <aside className="pill-detail-pane" data-pill-detail-pane aria-label="Selected medication details">
            <PillDetail item={selected} sharedExactCount={out?.exactCount ?? 0} onBack={() => setSelected(null)} onCopy={copyReference} onViewOfficial={openOfficial} copyLabel={copyLabel} />
          </aside>
        )}
        </div>

        {toast && <div className="pill-toast" role="status" aria-live="polite">{toast}</div>}
      </div>
    </div>
  )
}

function loadingText(loadState: string, searching: boolean, source: 'online' | 'offline' | null, manifest: PillManifest | null): string {
  if (loadState === 'loading') return 'Loading pill database…'
  if (loadState === 'error') return 'Pill database could not be loaded. Use the verification resources below or retry.'
  if (searching) return 'Searching locally…'
  if (source === 'offline') return `Searching locally — offline database v${manifest?.version || ''} active`
  return 'Searching locally on this device — no search data is transmitted.'
}

function fallbackCopy(text: string) {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  } catch {}
}

