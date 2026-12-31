// Local fine-schedule models, validation, statute matching and persistence.
// No network inference: matching runs against data bundled with this app
// (tracked offenses plus the official KSA metadata snapshot).
import { APP_ENV } from './app-env'
import { offenses } from './search'

export const FINE_SCHEDULE_STORAGE_KEY = `ksa.fines.${APP_ENV}`
export const FINE_DRAFT_STORAGE_KEY = `ksa.fines.draft.${APP_ENV}`

export type FineRowSourceType = 'csv' | 'excel' | 'pdf' | 'image' | 'manual'

export type FineScheduleRow = {
  id: string
  statute: string
  statuteTitle: string
  offense: string
  fine: string
  courtCost: string
  notes: string
  sourceName: string
  sourceType: FineRowSourceType
  rawText: string
  ocrConfidence: number | null
  matchType: 'citation' | 'title' | 'none'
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
  offense: string
  fine: string
  courtCost: string
  notes: string
  sourceName: string
  sourceType: FineRowSourceType
  flaggedAtActivation: string[]
  activatedAt: string
}

export type DraftFineRow = Partial<FineScheduleRow> & {
  offense?: string
  statute?: string
  fine?: string
  courtCost?: string
  notes?: string
  sourceName?: string
  sourceType?: FineRowSourceType
  rawText?: string
  ocrConfidence?: number | null
}

type KsaMetaRecord = { c: string; ch: string; t: string; s: string; u: string }
type FineOffense = { ksa_code?: string | null; city_ordinance?: string | null; title: string }

const citationPattern = /(?:K\.?\s*S\.?\s*A\.?\s*)?\b(\d{1,3}[a-z]?)\s*[-\u2010-\u2015]\s*(\d{1,3}[0-9,]*(?:[a-z]?)(?:\s*\([a-z0-9]+\))*)\b/gi
const karPattern = /\bK\.?\s*A\.?\s*R\.?\s*\d+\s*[-\u2010-\u2015]\s*\d+\s*[-\u2010-\u2015]\s*\d+\b/i
const census = new Map<string, KsaMetaRecord>()
let censusPromise: Promise<Map<string, KsaMetaRecord>> | null = null

export function normalizeCitation(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\bK\.?\s*S\.?\s*A\.?\b/gi, '')
    .replace(/\bK\.?\s*A\.?\s*R\.?\b/gi, '')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, '')
    .replace(/[.;:]+$/g, '')
    .replace(/^section/i, '')
    .toLowerCase()
}

export function extractStatuteCitation(text: string): string {
  const raw = String(text ?? '')
  const matches = [...raw.matchAll(citationPattern)]
  if (!matches.length) return ''
  // Prefer the first non-suffixed citation, then preserve subsection syntax.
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

export async function matchStatute(row: Pick<FineScheduleRow, 'statute' | 'offense'>): Promise<Pick<FineScheduleRow, 'matchType' | 'matchedCitation' | 'matchedStatus' | 'matchedTitle' | 'statuteTitle'>> {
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
    // A clearly formatted K.S.A./K.A.R. citation that is not in the official corpus
    // is never silently treated as verified.
    const tracked = (offenses as FineOffense[]).find((o) => o.ksa_code && normalizeCitation(o.ksa_code) === code)
    if (tracked && !/^\d+-\d+-\d+$/.test(code)) {
      return { matchType: 'citation', matchedCitation: String(tracked.ksa_code), matchedStatus: 'Tracked statute', matchedTitle: tracked.title, statuteTitle: tracked.title }
    }
  }

  const query = String(row.offense || row.statute || '').trim()
  if (!query) return { matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '', statuteTitle: '' }

  // Exact normalized title against tracked offenses first.
  const normQuery = query.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const trackedExact = (offenses as FineOffense[]).find((o) => o.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === normQuery)
  if (trackedExact) {
    return {
      matchType: 'title', matchedCitation: String(trackedExact.ksa_code ?? trackedExact.city_ordinance ?? ''),
      matchedStatus: trackedExact.ksa_code ? 'Tracked statute (title match)' : 'Local ordinance (title match)',
      matchedTitle: trackedExact.title, statuteTitle: trackedExact.title,
    }
  }

  // Conservative fuzzy title match across active official sections.
  let best: { rec: KsaMetaRecord; score: number } | null = null
  for (const rec of official.values()) {
    if (rec.s !== 'active') continue
    const score = titleScore(query, rec.t)
    if (!best || score > best.score) best = { rec, score }
  }
  if (best && best.score >= 0.8) {
    return { matchType: 'title', matchedCitation: best.rec.c, matchedStatus: `Title suggestion (${Math.round(best.score * 100)}%)`, matchedTitle: best.rec.t, statuteTitle: best.rec.t }
  }
  return { matchType: 'none', matchedCitation: '', matchedStatus: '', matchedTitle: '', statuteTitle: '' }
}

export function computeFlags(row: FineScheduleRow): string[] {
  const flags: string[] = []
  if (!row.offense.trim()) flags.push('Missing offense description')
  if (!row.statute.trim()) flags.push('Missing statute citation')
  else if (row.matchType === 'none') flags.push('Statute not verified in official corpus')
  if (row.matchType === 'title') flags.push('Statute matched by title — verify citation')
  if (row.matchedStatus === 'Repealed / inactive') flags.push('Matched statute is repealed/inactive')
  if (!row.fine.trim()) flags.push('Missing fine amount')
  else if (row.matchType === 'citation' && row.fine.trim() && !/\$/.test(formatMoney(row.fine)) && !/^M\/A$/i.test(formatMoney(row.fine))) flags.push('Unrecognized fine value — verify')
  if (row.courtCost.trim() && moneyValue(row.courtCost) === null) flags.push('Unrecognized court cost — verify')
  if (row.sourceType === 'image') flags.push('OCR source — verify every character')
  if (row.sourceType === 'pdf') flags.push('PDF extraction — verify table alignment')
  if (row.ocrConfidence !== null && row.ocrConfidence < 75) flags.push('Low OCR confidence')
  return flags
}

export async function prepareFineRow(input: DraftFineRow, index = 0): Promise<FineScheduleRow> {
  const row: FineScheduleRow = {
    id: input.id || `fine-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    statute: String(input.statute ?? '').trim().slice(0, 120),
    statuteTitle: String(input.statuteTitle ?? '').trim().slice(0, 300),
    offense: String(input.offense ?? '').trim().slice(0, 300),
    fine: formatMoney(String(input.fine ?? '')).slice(0, 40),
    courtCost: formatMoney(String(input.courtCost ?? '')).slice(0, 40),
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
  if (next.statute.trim() && !extractStatuteCitation(next.statute) && !/^[a-z]/i.test(next.statute.trim()) && !karPattern.test(next.statute)) {
    // keep free-form local ordinance text; matching will flag it as unverified
  }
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
        offense: String(f.offense ?? '').slice(0, 300),
        fine: String(f.fine ?? '').slice(0, 40),
        courtCost: String(f.courtCost ?? '').slice(0, 40),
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

export function saveActiveFines(fines: ActiveFine[]): void {
  localStorage.setItem(FINE_SCHEDULE_STORAGE_KEY, JSON.stringify({ schema: 1, environment: APP_ENV, updatedAt: new Date().toISOString(), fines }))
}

export function loadFineDraft(): { rows: FineScheduleRow[]; importSummary: string } | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(FINE_DRAFT_STORAGE_KEY) ?? 'null')
    if (!parsed || !Array.isArray(parsed.rows)) return null
    const rows = parsed.rows.filter((r: unknown) => r && typeof r === 'object').map((r: Record<string, unknown>, i: number) => ({
      id: String(r.id ?? `fine-${i}`), statute: String(r.statute ?? ''), statuteTitle: String(r.statuteTitle ?? ''), offense: String(r.offense ?? ''),
      fine: String(r.fine ?? ''), courtCost: String(r.courtCost ?? ''), notes: String(r.notes ?? ''), sourceName: String(r.sourceName ?? ''),
      sourceType: String(r.sourceType ?? 'manual') as FineRowSourceType, rawText: String(r.rawText ?? ''),
      ocrConfidence: typeof r.ocrConfidence === 'number' ? r.ocrConfidence : null,
      matchType: (r.matchType === 'citation' || r.matchType === 'title' ? r.matchType : 'none') as FineScheduleRow['matchType'],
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
