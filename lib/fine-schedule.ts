// Local fine-schedule models, validation, statute matching, persistence and
// integration helpers. No network inference: matching runs against data
// bundled with this app (tracked offenses plus the official KSA metadata).
import { APP_ENV } from './app-env'
import { offenses } from './search'
import type { FineTier, Offense } from './types'

export const FINE_SCHEDULE_STORAGE_KEY = `ksa.fines.${APP_ENV}`
export const FINE_DRAFT_STORAGE_KEY = `ksa.fines.draft.${APP_ENV}`

export type FineRowSourceType = 'csv' | 'excel' | 'pdf' | 'image' | 'manual'
export type FineMatchType = 'citation' | 'title' | 'ordinance' | 'none'

export type FineScheduleRow = {
  id: string
  statute: string
  statuteTitle: string
  ordinance: string
  tier: string
  offense: string
  fine: string
  surcharge: string
  courtCost: string
  mustAppear: boolean
  noCourtCost: boolean
  speedBand: string
  notes: string
  sourceName: string
  sourceType: FineRowSourceType
  rawText: string
  ocrConfidence: number | null
  matchType: FineMatchType
  matchedCitation: string
  matchedStatus: string
  matchedTitle: string
  flags: string[]
  reviewed: boolean
  rejected: boolean
}

export type ActiveFine = {
  id: string
  statute: string
  statuteTitle: string
  ordinance: string
  tier: string
  offense: string
  fine: string
  surcharge: string
  courtCost: string
  mustAppear: boolean
  noCourtCost: boolean
  speedBand: string
  notes: string
  sourceName: string
  sourceType: FineRowSourceType
  flaggedAtActivation: string[]
  activatedAt: string
}

export type DraftFineRow = Partial<FineScheduleRow> & {
  offense?: string
  statute?: string
  ordinance?: string
  tier?: string
  fine?: string
  surcharge?: string
  courtCost?: string
  mustAppear?: boolean
  noCourtCost?: boolean
  speedBand?: string
  notes?: string
  sourceName?: string
  sourceType?: FineRowSourceType
  rawText?: string
  ocrConfidence?: number | null
}

type KsaMetaRecord = { c: string; ch: string; t: string; s: string; u: string }
type FineOffense = { ksa_code?: string | null; city_ordinance?: string | null; city_section?: string | null; title: string; reference_type?: string }

const citationPattern = /(?:K\.?\s*S\.?\s*A\.?\s*)?\b(\d{1,3}[a-z]?)\s*[-\u2010-\u2015]\s*(\d{1,3}[0-9,]*(?:[a-z]?)(?:\s*\([a-z0-9]+\))*)\b/gi
const karPattern = /\bK\.?\s*A\.?\s*R\.?\s*\d+\s*[-\u2010-\u2015]\s*\d+\s*[-\u2010-\u2015]\s*\d+\b/i
const census = new Map<string, KsaMetaRecord>()
let censusPromise: Promise<Map<string, KsaMetaRecord>> | null = null

export function normalizeCitation(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\bK\.?\s*S\.?\s*A\.?\s*/gi, '')
    .replace(/\bK\.?\s*A\.?\s*R\.?\s*/gi, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, '')
    .replace(/^[.;:]+|[.;:]+$/g, '')
    .replace(/^section/i, '')
    .toLowerCase()
}

export function normalizeOrdinance(value: string | null | undefined): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/\b(?:ordinance|ord|city\s+code|municipal\s+code|code|section|sec|no)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, '')
}

function titleKey(value: string | null | undefined): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function extractStatuteCitation(text: string): string {
  const raw = String(text ?? '')
  const matches = [...raw.matchAll(citationPattern)]
  if (!matches.length) return ''
  const m = matches[0]
  return `${m[1]}-${String(m[2]).replace(/\s+/g, '')}`.replace(/,+$/, '')
}

export function moneyValue(value: string): number | null {
  const m = String(value ?? '').match(/\$?\s*(\d[\d,]*(?:\.\d{1,2})?)/)
  if (!m) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

export function formatMoney(value: string): string {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  if (/^m\/a\b|mandatory appearance/i.test(trimmed)) return 'M/A'
  const n = moneyValue(trimmed)
  return n === null ? trimmed.slice(0, 40) : `$${n.toFixed(2)}`
}

export function formatSurcharge(value: string): string {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) return ''
  const pct = trimmed.match(/^(\d+(?:\.\d+)?)\s*%$/)
  if (pct) return Number(pct[1]) === 0 ? '' : `${Number(pct[1])}%`
  if (moneyValue(trimmed) === 0) return ''
  return formatMoney(trimmed).slice(0, 40)
}

/** Dollar value of a flat or percentage surcharge for a characteristic fine. */
export function surchargeValue(surcharge: string | undefined, fine: string | undefined): number {
  const s = String(surcharge ?? '').trim()
  if (!s) return 0
  const pct = s.match(/^(\d+(?:\.\d+)?)\s*%$/)
  if (pct) {
    const base = fine && fine.startsWith('$') ? moneyValue(fine) ?? 0 : 0
    return Math.round(base * (Number(pct[1]) / 100) * 100) / 100
  }
  return moneyValue(s) ?? 0
}

function tokens(value: string): string[] {
  const stop = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'or', 'in', 'on', 'for', 'with', 'by', 'from', 'at', 'as', 'is', 'are', 'shall', 'any', 'person', 'who'])
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 2 && !stop.has(t))
}

function titleScore(query: string, candidate: string): number {
  const q = tokens(query)
  const c = new Set(tokens(candidate))
  if (!q.length || !c.size) return 0
  let hits = 0
  for (const t of q) if (c.has(t)) hits++
  return hits / q.length
}

function decodeGzip(buffer: ArrayBuffer): Promise<string> {
  if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('This browser cannot decompress the statute index.'))
  return new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

async function loadCensus(): Promise<Map<string, KsaMetaRecord>> {
  if (census.size) return census
  if (censusPromise) return censusPromise
  censusPromise = (async () => {
    try {
      const url = new URL('./ksa-full/meta.json.gz', document.baseURI).href
      const res = await fetch(url, { cache: 'force-cache' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const doc = JSON.parse(await decodeGzip(await res.arrayBuffer())) as { records?: KsaMetaRecord[] }
      for (const rec of doc.records ?? []) {
        const key = normalizeCitation(rec.c)
        if (key && !census.has(key)) census.set(key, rec)
      }
    } catch {
      // Offline before the full KSA dataset was fetched: fall back to tracked laws.
    }
    return census
  })()
  return censusPromise
}

export async function matchStatute(row: Pick<FineScheduleRow, 'statute' | 'offense'> & { ordinance?: string }): Promise<Pick<FineScheduleRow, 'matchType' | 'matchedCitation' | 'matchedStatus' | 'matchedTitle' | 'statuteTitle'>> {
  const official = await loadCensus()
  const fromStatute = normalizeCitation(row.statute)
  const embedded = normalizeCitation(extractStatuteCitation(`${row.statute} ${row.offense}`))
  const code = fromStatute && official.has(fromStatute) ? fromStatute : embedded && official.has(embedded) ? embedded : fromStatute || embedded
  if (code) {
    const rec = official.get(code)
    if (rec) {
      return {
        matchType: 'citation',
        matchedCitation: rec.c,
        matchedStatus: rec.s === 'active' ? 'Active' : 'Repealed / inactive',
        matchedTitle: rec.t,
        statuteTitle: rec.t,
      }
    }
    const tracked = (offenses as FineOffense[]).find((o) => o.ksa_code && normalizeCitation(o.ksa_code) === code)
    if (tracked && !/^\d+-\d+-\d+$/.test(code)) {
      return { matchType: 'citation', matchedCitation: String(tracked.ksa_code), matchedStatus: 'Tracked statute', matchedTitle: tracked.title, statuteTitle: tracked.title }
    }
  }

  const ordinance = String(row.ordinance ?? '').trim()
  // Local ordinances are not K.S.A. sections; never pretend a fuzzy K.S.A.
  // title suggestion verified a local ordinance.
  if (!String(row.statute ?? '').trim() && ordinance) {
    return { matchType: 'ordinance', matchedCitation: ordinance, matchedStatus: 'Local ordinance — verify city code', matchedTitle: String(row.offense ?? ''), statuteTitle: '' }
  }

  const query = String(row.offense || row.statute || '').trim()
  if (!query) {
    if (ordinance) return { matchType: 'ordinance', matchedCitation: ordinance, matchedStatus: 'Local ordinance — verify city code', matchedTitle: String(row.offense ?? ''), statuteTitle: '' }
    return { matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '', statuteTitle: '' }
  }

  const normQuery = titleKey(query)
  const trackedExact = (offenses as FineOffense[]).find((o) => titleKey(o.title) === normQuery)
  if (trackedExact) {
    return {
      matchType: 'title', matchedCitation: String(trackedExact.ksa_code ?? trackedExact.city_ordinance ?? ''),
      matchedStatus: trackedExact.ksa_code ? 'Tracked statute (title match)' : 'Local ordinance (title match)',
      matchedTitle: trackedExact.title, statuteTitle: trackedExact.title,
    }
  }

  let best: { rec: KsaMetaRecord; score: number } | null = null
  for (const rec of official.values()) {
    if (rec.s !== 'active') continue
    const score = titleScore(query, rec.t)
    if (!best || score > best.score) best = { rec, score }
  }
  if (best && best.score >= 0.8) {
    return { matchType: 'title', matchedCitation: best.rec.c, matchedStatus: `Title suggestion (${Math.round(best.score * 100)}%)`, matchedTitle: best.rec.t, statuteTitle: best.rec.t }
  }
  if (ordinance) return { matchType: 'ordinance', matchedCitation: ordinance, matchedStatus: 'Local ordinance — verify city code', matchedTitle: String(row.offense ?? ''), statuteTitle: '' }
  return { matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '', statuteTitle: '' }
}

export function computeFlags(row: FineScheduleRow): string[] {
  const flags: string[] = []
  if (!row.offense.trim()) flags.push('Missing offense description')
  if (!row.statute.trim() && !row.ordinance.trim()) flags.push('Missing statute or ordinance citation')
  if (row.statute.trim() && row.matchType === 'citation') {
    if (row.matchedStatus === 'Repealed / inactive') flags.push('Matched statute is repealed/inactive')
  } else if (row.statute.trim()) {
    flags.push('Statute not verified in official corpus')
  }
  if (row.matchType === 'title') flags.push('Statute matched by title — verify citation')
  if (row.matchType === 'ordinance') flags.push('Local ordinance — verify against city code')
  if (!row.mustAppear && !row.fine.trim()) flags.push('Missing fine amount')
  else if (!row.mustAppear && row.fine.trim() && !/\$/.test(formatMoney(row.fine)) && !/^M\/A$/i.test(formatMoney(row.fine))) flags.push('Unrecognized fine value — verify')
  if (row.mustAppear && row.fine.trim() && row.fine.trim().toUpperCase() !== 'M/A') flags.push('Mandatory appearance overrides fine amount')
  if (row.surcharge.trim() && surchargeValue(row.surcharge, row.fine) === 0 && !/^0+(?:\.0+)?%?$/.test(row.surcharge.trim())) flags.push('Unrecognized surcharge — verify')
  if (row.noCourtCost && row.courtCost.trim()) flags.push('Court cost exception enabled — amount ignored')
  else if (!row.noCourtCost && row.courtCost.trim() && moneyValue(row.courtCost) === null) flags.push('Unrecognized court cost — verify')
  if (row.speedBand.trim() && !/\d/.test(row.speedBand)) flags.push('Speed band has no numeric range')
  if (row.sourceType === 'image') flags.push('OCR source — verify every character')
  if (row.sourceType === 'pdf') flags.push('PDF extraction — verify table alignment')
  if (row.ocrConfidence !== null && row.ocrConfidence < 75) flags.push('Low OCR confidence')
  return flags
}

export async function prepareFineRow(input: DraftFineRow, index = 0): Promise<FineScheduleRow> {
  let mustAppear = !!input.mustAppear
  let fine = formatMoney(String(input.fine ?? ''))
  if (mustAppear || /^m\/a$/i.test(fine)) { mustAppear = true; fine = 'M/A' }
  const rawCourt = String(input.courtCost ?? '').trim()
  let noCourtCost = !!input.noCourtCost
  if (/^(?:none|no|n\/a|waived|exempt|no court cost)$/i.test(rawCourt)) { noCourtCost = true }
  if (rawCourt && moneyValue(rawCourt) === 0) noCourtCost = true
  const courtCost = noCourtCost ? '' : formatMoney(rawCourt)
  const row: FineScheduleRow = {
    id: input.id || `fine-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    statute: String(input.statute ?? '').trim().slice(0, 120),
    statuteTitle: String(input.statuteTitle ?? '').trim().slice(0, 300),
    ordinance: String(input.ordinance ?? '').trim().slice(0, 120),
    tier: String(input.tier ?? '').trim().slice(0, 80),
    offense: String(input.offense ?? '').trim().slice(0, 300),
    fine: fine.slice(0, 40),
    surcharge: formatSurcharge(String(input.surcharge ?? '')).slice(0, 40),
    courtCost: courtCost.slice(0, 40),
    mustAppear,
    noCourtCost,
    speedBand: String(input.speedBand ?? '').trim().slice(0, 60),
    notes: String(input.notes ?? '').trim().slice(0, 500),
    sourceName: String(input.sourceName ?? '').trim().slice(0, 200),
    sourceType: (input.sourceType ?? 'manual') as FineRowSourceType,
    rawText: String(input.rawText ?? '').replace(/\s+/g, ' ').trim().slice(0, 1000),
    ocrConfidence: typeof input.ocrConfidence === 'number' && Number.isFinite(input.ocrConfidence) ? Math.max(0, Math.min(100, Math.round(input.ocrConfidence))) : null,
    matchType: 'none',
    matchedCitation: '',
    matchedStatus: '',
    matchedTitle: '',
    flags: [],
    reviewed: false,
    rejected: false,
  }
  return rematchFineRow(row)
}

export async function rematchFineRow(row: FineScheduleRow): Promise<FineScheduleRow> {
  let next = { ...row }
  if (next.mustAppear) next.fine = 'M/A'
  if (next.noCourtCost) next.courtCost = ''
  const match = await matchStatute(next)
  next = { ...next, ...match }
  next.flags = computeFlags(next)
  return next
}

export function parseActiveFines(raw: string | null): ActiveFine[] {
  try {
    const parsed = JSON.parse(raw ?? 'null')
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.fines)) return []
    return parsed.fines
      .filter((f: unknown) => f && typeof f === 'object')
      .map((f: Record<string, unknown>, i: number) => ({
        id: String(f.id ?? `fine-${i}`),
        statute: String(f.statute ?? '').slice(0, 120),
        statuteTitle: String(f.statuteTitle ?? '').slice(0, 300),
        ordinance: String(f.ordinance ?? '').slice(0, 120),
        tier: String(f.tier ?? '').slice(0, 80),
        offense: String(f.offense ?? '').slice(0, 300),
        fine: String(f.fine ?? '').slice(0, 40),
        surcharge: String(f.surcharge ?? '').slice(0, 40),
        courtCost: String(f.courtCost ?? '').slice(0, 40),
        mustAppear: !!f.mustAppear || String(f.fine ?? '').toUpperCase() === 'M/A',
        noCourtCost: !!f.noCourtCost,
        speedBand: String(f.speedBand ?? '').slice(0, 60),
        notes: String(f.notes ?? '').slice(0, 500),
        sourceName: String(f.sourceName ?? '').slice(0, 200),
        sourceType: String(f.sourceType ?? 'manual') as FineRowSourceType,
        flaggedAtActivation: Array.isArray(f.flaggedAtActivation) ? f.flaggedAtActivation.map(String) : [],
        activatedAt: String(f.activatedAt ?? ''),
      }))
  } catch {
    return []
  }
}

export function loadActiveFines(): ActiveFine[] {
  try { return parseActiveFines(localStorage.getItem(FINE_SCHEDULE_STORAGE_KEY)) } catch { return [] }
}

export type SharedFineScheduleResult = { ok: true; rows: ActiveFine[] } | { ok: false; error: string }

/** Strictly validate fine-schedule rows embedded in a shared department profile. */
export function parseSharedFineSchedule(raw: unknown, importedAt = new Date().toISOString()): SharedFineScheduleResult {
  if (!Array.isArray(raw)) return { ok: false, error: 'Shared fine schedule must be a list.' }
  if (raw.length > 5000) return { ok: false, error: 'Shared fine schedule is too large (maximum 5000 entries).' }
  const moneyRe = /^\$\d[\d,]*(?:\.\d{1,2})?$/
  const out: ActiveFine[] = []
  const seen = new Set<string>()
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object' || Array.isArray(item)) return { ok: false, error: `Fine schedule row ${i + 1} is malformed.` }
    const o = item as Record<string, unknown>
    const txt = (key: string, max: number) => (typeof o[key] === 'string' ? (o[key] as string).trim().slice(0, max) : '')
    const statute = txt('statute', 120)
    const ordinance = txt('ordinance', 120)
    const offense = txt('offense', 300)
    if (!statute && !ordinance && !offense) return { ok: false, error: `Fine schedule row ${i + 1} has no statute, ordinance or offense description.` }
    const mustAppear = !!o.mustAppear
    const noCourtCost = !!o.noCourtCost
    let fine = txt('fine', 40)
    if (mustAppear) fine = 'M/A'
    if (fine && fine !== 'M/A' && !moneyRe.test(fine)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid fine amount.` }
    if (!fine) return { ok: false, error: `Fine schedule row ${i + 1} is missing a fine amount or M/A.` }
    let surcharge = txt('surcharge', 40)
    if (surcharge && !moneyRe.test(surcharge) && !/^\d+(?:\.\d+)?%$/.test(surcharge)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid surcharge.` }
    if (surcharge && (/^0(?:\.0+)?%$/.test(surcharge) || /^\$0(?:\.0+)?$/.test(surcharge))) surcharge = ''
    let courtCost = noCourtCost ? '' : txt('courtCost', 40)
    if (courtCost && !moneyRe.test(courtCost)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid court cost.` }
    let id = txt('id', 120) || `shared-fine-${i + 1}`
    if (seen.has(id)) id = `${id}-${i + 1}`
    seen.add(id)
    const sourceType = ['csv', 'excel', 'pdf', 'image', 'manual'].includes(String(o.sourceType)) ? String(o.sourceType) as FineRowSourceType : 'manual'
    out.push({
      id, statute, statuteTitle: txt('statuteTitle', 300), ordinance, tier: txt('tier', 80), offense, fine,
      surcharge, courtCost, mustAppear, noCourtCost, speedBand: txt('speedBand', 60), notes: txt('notes', 500),
      sourceName: txt('sourceName', 200), sourceType,
      flaggedAtActivation: Array.isArray(o.flaggedAtActivation) ? o.flaggedAtActivation.slice(0, 20).map((x) => String(x).slice(0, 120)) : [],
      activatedAt: txt('activatedAt', 40) || importedAt,
    })
  }
  return { ok: true, rows: out }
}

export function saveActiveFines(fines: ActiveFine[]): void {
  localStorage.setItem(FINE_SCHEDULE_STORAGE_KEY, JSON.stringify({ schema: 1, environment: APP_ENV, updatedAt: new Date().toISOString(), fines }))
}

export function loadFineDraft(): { rows: FineScheduleRow[]; importSummary: string } | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(FINE_DRAFT_STORAGE_KEY) ?? 'null')
    if (!parsed || !Array.isArray(parsed.rows)) return null
    const rows = parsed.rows.filter((r: unknown) => r && typeof r === 'object').map((r: Record<string, unknown>, i: number) => ({
      id: String(r.id ?? `fine-${i}`), statute: String(r.statute ?? ''), statuteTitle: String(r.statuteTitle ?? ''), ordinance: String(r.ordinance ?? ''),
      tier: String(r.tier ?? ''), offense: String(r.offense ?? ''), fine: String(r.fine ?? ''), surcharge: String(r.surcharge ?? ''),
      courtCost: String(r.courtCost ?? ''), mustAppear: !!r.mustAppear || String(r.fine ?? '').toUpperCase() === 'M/A', noCourtCost: !!r.noCourtCost,
      speedBand: String(r.speedBand ?? ''), notes: String(r.notes ?? ''), sourceName: String(r.sourceName ?? ''),
      sourceType: String(r.sourceType ?? 'manual') as FineRowSourceType, rawText: String(r.rawText ?? ''),
      ocrConfidence: typeof r.ocrConfidence === 'number' ? r.ocrConfidence : null,
      matchType: (r.matchType === 'citation' || r.matchType === 'title' || r.matchType === 'ordinance' ? r.matchType : 'none') as FineMatchType,
      matchedCitation: String(r.matchedCitation ?? ''), matchedStatus: String(r.matchedStatus ?? ''), matchedTitle: String(r.matchedTitle ?? ''),
      flags: Array.isArray(r.flags) ? r.flags.map(String) : [], reviewed: !!r.reviewed, rejected: !!r.rejected,
    }))
    return { rows, importSummary: String(parsed.importSummary ?? '') }
  } catch { return null }
}

export function saveFineDraft(rows: FineScheduleRow[], importSummary: string): void {
  try { localStorage.setItem(FINE_DRAFT_STORAGE_KEY, JSON.stringify({ schema: 1, environment: APP_ENV, savedAt: new Date().toISOString(), importSummary, rows })) } catch {}
}

export function clearFineDraft(): void {
  try { localStorage.removeItem(FINE_DRAFT_STORAGE_KEY) } catch {}
}

export function activationBlockers(rows: FineScheduleRow[], finalConfirmation: boolean): string[] {
  const blockers: string[] = []
  const pending = rows.filter((r) => !r.rejected && !r.reviewed)
  if (!rows.length) blockers.push('Import or add at least one fine row.')
  if (rows.length && rows.every((r) => r.rejected)) blockers.push('At least one reviewed row must remain for activation.')
  if (pending.length) blockers.push(`${pending.length} row${pending.length === 1 ? '' : 's'} must be reviewed or rejected.`)
  if (!finalConfirmation) blockers.push('Confirm you reviewed every field against the official source.')
  return blockers
}

// ---------- integration with lookup, citation basket and speeding -----------

function tierRank(label: string): number {
  const l = label.toLowerCase()
  if (!l.trim() || l.includes('default')) return 0
  if (/\b(?:1st|first)\b/.test(l)) return 1
  if (/\b(?:2nd|second)\b/.test(l)) return 2
  if (/\b(?:3rd|third)\b/.test(l)) return 3
  if (/\b(?:4th|fourth)\b/.test(l)) return 4
  if (/\b(?:5th|fifth)\b/.test(l)) return 5
  return 9
}

function sortedByTier(rows: ActiveFine[]): ActiveFine[] {
  return rows.map((row, i) => ({ row, i })).sort((a, b) => tierRank(a.row.tier) - tierRank(b.row.tier) || a.i - b.i).map((x) => x.row)
}

export function parseFineTiers(fine: string): FineTier[] | null {
  const out: FineTier[] = []
  const re = /\b(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth)\b(?:\s+offense)?\s*:\s*(\$[\d,]+(?:\.\d{2})?|M\/A)\b/gi
  for (const m of String(fine ?? '').matchAll(re)) {
    const n = tierRank(m[1])
    const label = n === 1 ? 'First offense' : n === 2 ? 'Second offense' : n === 3 ? 'Third offense' : n === 4 ? 'Fourth offense' : n === 5 ? 'Fifth offense' : m[1]
    out.push({ label, fine: m[2], mustAppear: /^M\/A$/i.test(m[2]) })
  }
  return out.length >= 2 ? out : null
}

function optionsFromGroup(group: ActiveFine[]): { tiers: FineTier[]; primary: FineTier } {
  const sorted = sortedByTier(group)
  const multiple = sorted.length > 1
  const tiers: FineTier[] = sorted.map((r, i) => ({
    label: r.tier.trim() || (multiple ? `Tier ${i + 1}` : 'Default'),
    fine: r.mustAppear ? 'M/A' : (r.fine.trim() || 'M/A'),
    surcharge: r.surcharge.trim() || undefined,
    mustAppear: r.mustAppear || /^M\/A$/i.test(r.fine),
    noCourtCost: r.noCourtCost,
    courtCost: r.noCourtCost ? undefined : (r.courtCost.trim() || undefined),
  }))
  return { tiers, primary: tiers[0] }
}

function sourceForGroup(group: ActiveFine[]): string {
  const names = [...new Set(group.map((r) => r.sourceName.trim()).filter(Boolean))]
  return names.length ? names.join(', ') : 'Imported fine schedule'
}

export function parseOrdinance(value: string): { city_ordinance: string; city_section: string } {
  const raw = String(value ?? '').trim()
  if (!raw) return { city_ordinance: '', city_section: '' }
  const m = raw.match(/(?:ord(?:inance)?\.?|city\s+code|municipal\s+code|code)\s*(?:no\.?\s*)?([a-z0-9-]+)/i)
  if (m) {
    const rest = raw.slice((m.index ?? 0) + m[0].length)
    const sec = rest.match(/(?:§|sec(?:tion)?\.?|article)?\s*([0-9]+[a-z]?(?:[./-][0-9a-z]+)*)/i)
    return { city_ordinance: `Ord. ${m[1]}`, city_section: sec ? sec[1] : '' }
  }
  const bits = raw.split(/\s+/)
  const sec = raw.match(/(?:§|sec(?:tion)?\.?)\s*([0-9][0-9a-z./-]*)/i)
  return { city_ordinance: bits[0] ? `Ord. ${bits[0].replace(/^no\.?/i, '')}` : '', city_section: sec ? sec[1] : '' }
}

function rowOrdinanceMatches(row: ActiveFine, offense: FineOffense): boolean {
  const rawOrd = row.ordinance.trim() || (/^(?:ord|ordinance|city\s+code|municipal\s+code)\b/i.test(row.statute) ? row.statute : '')
  if (!rawOrd) return false
  const importFull = normalizeOrdinance(rawOrd)
  const offenseFull = normalizeOrdinance(`${offense.city_ordinance ?? ''} ${offense.city_section ?? ''}`)
  const offenseBase = normalizeOrdinance(offense.city_ordinance ?? '')
  const importParsed = parseOrdinance(rawOrd)
  const importBase = normalizeOrdinance(importParsed.city_ordinance)
  if (importFull && offenseFull && importFull === offenseFull) return true
  const sameTitle = !!row.offense.trim() && titleKey(row.offense) === titleKey(offense.title)
  if (importBase && offenseBase && importBase === offenseBase && (sameTitle || !importParsed.city_section || !offense.city_section)) return true
  if (importFull && offenseBase && importFull === offenseBase && sameTitle) return true
  return false
}

export function fineRowsForOffense(offense: FineOffense, active: ActiveFine[]): ActiveFine[] {
  if (!active.length) return []
  const ksa = normalizeCitation(offense.ksa_code ?? '')
  if (ksa) {
    const byStatute = active.filter((r) => r.statute.trim() && normalizeCitation(r.statute) === ksa)
    if (byStatute.length) return byStatute
  }
  const byOrdinance = active.filter((r) => rowOrdinanceMatches(r, offense))
  if (byOrdinance.length) return byOrdinance
  const t = titleKey(offense.title)
  if (!t) return []
  return active.filter((r) => !r.ordinance.trim() && !r.statute.trim() && titleKey(r.offense) === t)
}

export function applyActiveFine(offense: Offense, active: ActiveFine[]): Offense {
  const group = fineRowsForOffense(offense, active)
  if (!group.length) return offense
  const { tiers, primary } = optionsFromGroup(group)
  const importedOrdinance = parseOrdinance(sortedByTier(group)[0]?.ordinance || '')
  return {
    ...offense,
    // An imported local schedule row with a verified local ordinance takes
    // precedence over a default sheet ordinance for that state statute.
    ...(importedOrdinance.city_ordinance ? { city_ordinance: importedOrdinance.city_ordinance, city_section: importedOrdinance.city_section || offense.city_section } : {}),
    fine: primary.fine || offense.fine,
    fine_tiers: tiers,
    surcharge: primary.surcharge,
    must_appear: !!primary.mustAppear,
    no_court_cost: !!primary.noCourtCost,
    court_cost_override: primary.courtCost,
    imported_fine: sourceForGroup(group),
    // An imported local schedule supplies the local fine even for a card that
    // previously only linked a state statute without a local amount.
    state_law: false,
  }
}

function baseLookup(active: ActiveFine[]): {
  codes: Set<string>
  ordFull: Set<string>
  ordBase: Set<string>
  titles: Set<string>
} {
  const codes = new Set<string>()
  const ordFull = new Set<string>()
  const ordBase = new Set<string>()
  const titles = new Set<string>()
  for (const o of offenses as FineOffense[]) {
    if (o.reference_type) continue
    if (o.ksa_code) codes.add(normalizeCitation(o.ksa_code))
    if (o.city_ordinance || o.city_section) {
      ordFull.add(normalizeOrdinance(`${o.city_ordinance ?? ''} ${o.city_section ?? ''}`))
      ordBase.add(normalizeOrdinance(o.city_ordinance ?? ''))
    }
    titles.add(titleKey(o.title))
  }
  return { codes, ordFull, ordBase, titles }
}

function groupKey(row: ActiveFine): string {
  const cite = row.statute.trim() ? `s:${normalizeCitation(row.statute)}` : row.ordinance.trim() ? `o:${normalizeOrdinance(row.ordinance)}` : 't:'
  return `${cite}|${titleKey(row.offense)}`
}

export function importedOffensesFromFines(active: ActiveFine[]): Offense[] {
  if (!active.length) return []
  const base = baseLookup(active)
  const groups = new Map<string, ActiveFine[]>()
  for (const row of active) {
    if (row.mustAppear && !row.fine) row.fine = 'M/A'
    const key = groupKey(row)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  const out: Offense[] = []
  for (const group of groups.values()) {
    const first = group[0]
    const ksa = extractStatuteCitation(first.statute)
    const statNorm = normalizeCitation(first.statute)
    const rawOrd = first.ordinance.trim() || (/^(?:ord|ordinance|city\s+code|municipal\s+code)\b/i.test(first.statute) ? first.statute : '')
    const ord = parseOrdinance(rawOrd)
    const importOrdFull = normalizeOrdinance(rawOrd)
    const tKey = titleKey(first.offense)
    // If this imported row already targets a bundled legal/offense card, the
    // card is enriched in place instead of creating a duplicate imported card.
    const importCity = normalizeOrdinance(ord.city_ordinance)
    const matchedBase =
      (!!ksa && base.codes.has(normalizeCitation(ksa))) ||
      (!!statNorm && !/[a-z]/i.test(statNorm) && base.codes.has(statNorm)) ||
      (!!importOrdFull && !!ord.city_section && base.ordFull.has(importOrdFull)) ||
      (!!importCity && !ord.city_section && base.ordBase.has(importCity) && !!tKey && base.titles.has(tKey)) ||
      (!!tKey && base.titles.has(tKey))
    if (matchedBase) continue
    const { tiers, primary } = optionsFromGroup(group)
    const hasOrdinance = !!ord.city_ordinance
    const title = first.offense.trim() || [first.tier, first.ordinance || first.statute].filter(Boolean).join(' ') || 'Imported local offense'
    out.push({
      ksa_code: ksa || null,
      city_ordinance: hasOrdinance ? ord.city_ordinance : null,
      city_section: hasOrdinance && ord.city_section ? ord.city_section : null,
      title,
      aliases: [],
      category: hasOrdinance ? 'City Ordinance' : 'Imported',
      sub_category: 'Imported local fine schedule',
      fine: primary.fine || 'M/A',
      court_cost: '',
      no_court_cost: !!primary.noCourtCost,
      must_appear: !!primary.mustAppear,
      state_law: false,
      offense_type: '?',
      elements: ['Imported local schedule entry — verify the ordinance/statute and classification before enforcement.'],
      quick_notes: `Imported from ${sourceForGroup(group)}. Local fine schedule reference; confirm against the official source.`,
      fine_tiers: tiers,
      surcharge: primary.surcharge,
      court_cost_override: primary.courtCost,
      imported_fine: sourceForGroup(group),
    })
  }
  return out
}

function importMatchesQuery(o: Offense, term: string): boolean {
  const t = term.trim()
  if (!t) return true
  const q = normalizeCitation(t)
  if (q && o.ksa_code) {
    const code = normalizeCitation(o.ksa_code)
    if (code === q) return true
    // Partial statute number prefix ("8-17" -> 8-1703, etc.).
    if (/^\d{1,3}[a-z]?-\d/.test(q) && code.startsWith(q)) return true
  }
  if (q && o.reference_citation && /^\d+-\d+(?:-\d+)?$/.test(q)) {
    const cite = normalizeCitation(o.reference_citation)
    if (cite.startsWith(q)) return true
  }
  if (o.city_ordinance || o.city_section) {
    const ord = normalizeOrdinance(`${o.city_ordinance ?? ''} ${o.city_section ?? ''}`)
    const ordQuery = normalizeOrdinance(t)
    if (q && o.city_section && normalizeCitation(o.city_section) === q) return true
    if (ordQuery.length >= 2 && ord.startsWith(ordQuery)) return true
  }
  const hayTokens = `${o.ksa_code ?? ''} ${o.city_ordinance ?? ''} ${o.city_section ?? ''} ${o.title} ${o.imported_fine ?? ''}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)
  const words = t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length > 1)
  return words.length > 0 && words.every((w) => hayTokens.some((h) => h === w || h.startsWith(w)))
}

export type ImportedSpeedBand = {
  band: string
  fine: string
  surcharge?: string
  mustAppear?: boolean
  noCourtCost?: boolean
  courtCost?: string
  sourceName: string
}

export function importedSpeedBands(active: ActiveFine[]): ImportedSpeedBand[] {
  const out: ImportedSpeedBand[] = []
  const seen = new Set<string>()
  for (const row of active) {
    let band = row.speedBand.trim()
    if (!band) {
      const hay = `${row.offense} ${row.notes} ${row.tier}`
      if (!/(?:speed|mph)/i.test(hay)) continue
      const range = hay.match(/\b(\d{1,3})\s*(?:-|–|—|to)\s*(\d{1,3})\s*mph\b/i)
      const plus = hay.match(/\b(\d{1,3})\s*\+\s*mph\b/i)
      band = range ? `${range[1]}-${range[2]} mph over` : plus ? `${plus[1]}+ mph over` : ''
    }
    if (!band || !/\d/.test(band)) continue
    const key = band.toLowerCase().replace(/\s+/g, ' ')
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      band,
      fine: row.mustAppear || /^M\/A$/i.test(row.fine) ? 'M/A' : (row.fine || 'M/A'),
      surcharge: row.surcharge || undefined,
      mustAppear: row.mustAppear || /^M\/A$/i.test(row.fine),
      noCourtCost: row.noCourtCost,
      courtCost: row.noCourtCost ? undefined : (row.courtCost || undefined),
      sourceName: row.sourceName || 'Imported fine schedule',
    })
  }
  return out
}

export function searchImportedOffenses(cards: Offense[], query: string, filter: string): Offense[] {
  if (!cards.length) return []
  if (filter !== 'All' && filter !== 'City Ordinances') return []
  const pool = filter === 'City Ordinances' ? cards.filter((o) => o.category === 'City Ordinance') : cards
  const matched = pool.filter((o) => importMatchesQuery(o, query))
  return matched.slice(0, 20)
}
