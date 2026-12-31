// Local-only fine-schedule extraction from CSV, Excel, PDF and image files.
// Heavy parsers are loaded lazily from bundled/dev assets; OCR assets are
// served from this app's own /vendor/tesseract path (never a CDN). No camera,
// microphone, network inference or upload is used.
import type { DraftFineRow, FineRowSourceType } from './fine-schedule'
import { extractStatuteCitation, formatMoney, formatSurcharge, moneyValue } from './fine-schedule'

type RawTableRow = unknown[]
const MAX_ROWS_PER_FILE = 1200

function dynamicImport<T>(url: string): Promise<T> {
  // eslint-disable-next-line no-new-func
  return (new Function('u', 'return import(u)') as (u: string) => Promise<T>)(url)
}

function localAsset(path: string): string {
  return new URL(`./${path}`, document.baseURI).href
}

function cleanCell(value: unknown): string {
  return String(value ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ').trim()
}

function decodeText(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const utf8 = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '')
  if (utf8.includes('\uFFFD')) {
    try { return new TextDecoder('windows-1252').decode(bytes) } catch {}
  }
  return utf8
}

function detectDelimiter(text: string): string {
  const first = text.split(/\r?\n/).find((l) => l.trim()) ?? ''
  const counts = [',', '\t', ';', '|'].map((d) => ({ d, n: first.split(d).length - 1 }))
  counts.sort((a, b) => b.n - a.n)
  return counts[0].n > 0 ? counts[0].d : ','
}

export function parseDelimited(text: string, delimiter?: string): string[][] {
  const d = delimiter || detectDelimiter(text)
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else inQuotes = false
      } else cell += ch
      continue
    }
    if (ch === '"') { inQuotes = true; continue }
    if (ch === d) { row.push(cell); cell = ''; continue }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim())) rows.push(row)
      row = []
      continue
    }
    cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim())) rows.push(row)
  return rows
}

type ColumnMap = {
  statute: number
  ordinance: number
  offense: number
  tier: number
  fine: number
  surcharge: number
  courtCost: number
  mustAppear: number
  noCourtCost: number
  speedBand: number
  notes: number
}
const NO_COLUMNS: ColumnMap = { statute: -1, ordinance: -1, offense: -1, tier: -1, fine: -1, surcharge: -1, courtCost: -1, mustAppear: -1, noCourtCost: -1, speedBand: -1, notes: -1 }

const HEADER_PATTERNS: Array<[keyof ColumnMap, RegExp]> = [
  ['noCourtCost', /no\s*court\s*cost|court\s*cost\s*(?:exception|exempt|waiver)|costs?\s*waived|exempt\s*(?:from\s*)?costs?/i],
  ['courtCost', /court\s*cost|costs?\b/i],
  ['surcharge', /surcharge|assessment|add[\s-]?on|additional\s*(?:fee|penalty)/i],
  ['speedBand', /\b(?:speed\s*band|mph|miles?\s*per\s*hour|speed\s*over|speed\s*range)\b/i],
  ['ordinance', /ordinance|city\s*(?:code|ord)|municipal\s*(?:code|ord)|\bord\.?\b/i],
  ['statute', /statute|k\.?\s*s\.?\s*a|section|citation|law\s*#?|^law$|^code$/i],
  ['fine', /\bfine\b|amount|penalty|bond/i],
  ['offense', /offense|title|charge|description|violation|crime|offence|item/i],
  ['tier', /tier|offense\s*(?:level|#|number)|penalty\s*level|conviction\s*level/i],
  ['mustAppear', /mandatory|must\s*appear|appear\b|\bm\/a\b/i],
  ['notes', /note|comment|remark|detail|explanation/i],
]

function recognizeHeader(row: RawTableRow): ColumnMap {
  const map = { ...NO_COLUMNS }
  const cells = row.map(cleanCell)
  cells.forEach((cell, i) => {
    if (!cell || cell.length > 80) return
    for (const [key, re] of HEADER_PATTERNS) {
      if (map[key] === -1 && re.test(cell)) { map[key] = i; break }
    }
  })
  const recognized = Object.values(map).filter((v) => v >= 0).length
  return recognized >= 2 || (recognized === 1 && (map.offense >= 0 || map.statute >= 0 || map.ordinance >= 0)) ? map : { ...NO_COLUMNS }
}

function isCitation(value: string): boolean {
  return /(?:^|\b)(?:K\.?\s*S\.?\s*A\.?\s*)?\d{1,3}[a-z]?\s*[-\u2010-\u2015]\s*\d+[0-9,a-z().-]*\b/i.test(value) || /\bK\.?\s*A\.?\s*R\.?\b/i.test(value)
}

function looksOrdinance(value: string): boolean {
  return /^\s*(?:ord(?:inance)?\.?|city\s+code|municipal\s+code)\b/i.test(value)
}

function isMoneyish(value: string): boolean {
  return /\$\s*\d/.test(value) || /^\d[\d,]*(?:\.\d{1,2})?$/.test(value.trim()) || /^M\/A$|mandatory appearance/i.test(value.trim())
}

function extractOrdinance(value: string): string {
  const m = value.match(/\b(?:Ord(?:inance)?\.?|City\s+Code|Municipal\s+Code)\s*(?:No\.?\s*)?[A-Za-z0-9-]+(?:\s*(?:§|Sec\.?|Section)\s*[0-9A-Za-z./-]+)?/i)
  return m ? m[0].trim() : ''
}

function inferColumns(rows: string[][]): ColumnMap {
  if (!rows.length) return { ...NO_COLUMNS }
  const width = Math.max(...rows.map((r) => r.length), 1)
  const map: ColumnMap = { ...NO_COLUMNS }
  const stats = Array.from({ length: width }, (_, col) => {
    const vals = rows.map((r) => cleanCell(r[col])).filter(Boolean)
    return {
      col,
      count: vals.length,
      citation: vals.filter(isCitation).length / Math.max(1, vals.length),
      ordinance: vals.filter(looksOrdinance).length / Math.max(1, vals.length),
      money: vals.filter(isMoneyish).length / Math.max(1, vals.length),
      avgLen: vals.reduce((n, v) => n + v.length, 0) / Math.max(1, vals.length),
      alpha: vals.filter((v) => /[a-z]{3}/i.test(v)).length / Math.max(1, vals.length),
    }
  })
  const used = new Set<number>()
  const pick = (fn: (s: typeof stats[number]) => number, threshold = 0) => {
    const sorted = [...stats].filter((s) => !used.has(s.col) && s.count > 0).sort((a, b) => fn(b) - fn(a))
    if (sorted[0] && fn(sorted[0]) > threshold) { used.add(sorted[0].col); return sorted[0].col }
    return -1
  }
  map.ordinance = pick((s) => s.ordinance, 0.35)
  map.statute = pick((s) => s.citation, 0.35)
  map.fine = pick((s) => s.money * 2 + (s.avgLen < 18 ? 0.2 : 0), 0.45)
  map.offense = pick((s) => s.avgLen + s.alpha * 30, 15)
  const leftovers = stats.filter((s) => !used.has(s.col) && s.count > 0)
  const note = leftovers.filter((s) => s.alpha > 0.3 && s.avgLen < 60).sort((a, b) => a.avgLen - b.avgLen)[0]
  if (note && map.offense !== -1) map.notes = note.col
  return map
}

type TierColumn = { col: number; label: string }

function detectTierColumns(header: string[]): TierColumn[] {
  const out: TierColumn[] = []
  header.forEach((cell, col) => {
    const m = cleanCell(cell).match(/\b(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth)\b(?:\s+(?:offense|violation|conviction))?(?:\s+(?:fine|penalty|amount|tier))?/i)
    if (!m) return
    // Do not treat a normal "Offense" title column as a tier just because another
    // word appears far away; require the ordinal near the start or a fine/penalty word.
    if (!/\b(?:offense|violation|conviction|fine|penalty|amount|tier)\b/i.test(cell)) return
    const lower = m[1].toLowerCase()
    const n = lower === '1st' || lower === 'first' ? 1 : lower === '2nd' || lower === 'second' ? 2 : lower === '3rd' || lower === 'third' ? 3 : lower === '4th' || lower === 'fourth' ? 4 : 5
    const label = n === 1 ? 'First offense' : n === 2 ? 'Second offense' : n === 3 ? 'Third offense' : n === 4 ? 'Fourth offense' : 'Fifth offense'
    out.push({ col, label })
  })
  return out
}

function truthy(value: string): boolean {
  return /^(?:y|yes|true|1|x|mandatory|required|m\/a|applies|app)$/i.test(value.trim())
}

function parseRowFields(row: string[], columns: ColumnMap, sourceName: string, sourceType: FineRowSourceType, ocrConfidence: number | null): DraftFineRow | null {
  const get = (idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '')
  const cells = row.map(cleanCell)
  const all = cells.join(' ')
  let statute = get(columns.statute)
  let ordinance = get(columns.ordinance)
  let offense = get(columns.offense)
  let tier = get(columns.tier)
  let fine = get(columns.fine)
  let surcharge = get(columns.surcharge)
  let courtCost = get(columns.courtCost)
  let mustAppear = truthy(get(columns.mustAppear))
  let noCourtCost = truthy(get(columns.noCourtCost))
  const speedBand = get(columns.speedBand)
  const notes = get(columns.notes)
  const header = recognizeHeader(cells)
  if (header.offense >= 0 && !moneyValue(fine) && !/^m\/a$/i.test(fine.trim()) && !extractStatuteCitation(all) && !extractOrdinance(all)) return null
  if (looksOrdinance(statute)) {
    if (!ordinance) ordinance = statute
    statute = ''
  }
  if (!statute && !ordinance) statute = extractStatuteCitation(all)
  if (!ordinance) ordinance = extractOrdinance(all)
  if (columns.fine < 0 && !fine) {
    const candidate = cells.find((c) => c !== statute && c !== offense && c !== courtCost && isMoneyish(c) && moneyValue(c) !== null)
    if (candidate) fine = candidate
  }
  const cleanPunct = (s: string) => s.replace(/^[\s:;,.•\-–—]+|[\s:;,•\-–—]+$/g, '').replace(/\s+/g, ' ').trim()
  offense = cleanPunct(offense)
  statute = cleanPunct(statute)
  ordinance = cleanPunct(ordinance)
  tier = cleanPunct(tier)
  if (/^m\/a$|mandatory appearance/i.test(fine)) mustAppear = true
  if (mustAppear) fine = 'M/A'
  else fine = formatMoney(fine)
  surcharge = formatSurcharge(surcharge)
  if (/^(?:none|no|n\/a|waived|exempt|no court cost)$/i.test(courtCost.trim()) || (courtCost.trim() && moneyValue(courtCost) === 0)) noCourtCost = true
  if (noCourtCost) courtCost = ''
  else courtCost = formatMoney(courtCost)
  if (!offense && !statute && !ordinance && !fine) return null
  if (!statute && !ordinance && !fine && !mustAppear && !moneyValue(courtCost)) {
    if (offense.length < 6 || /^(?:fine schedule|city of|effective|page \d|appendix|table of)/i.test(offense)) return null
  }
  return { statute, ordinance, offense, tier, fine, surcharge, courtCost, mustAppear, noCourtCost, speedBand, notes, sourceName, sourceType, rawText: all.slice(0, 1000), ocrConfidence }
}

function rowsFromTable(rawRows: RawTableRow[], sourceName: string, sourceType: FineRowSourceType, ocrConfidence: number | null = null): DraftFineRow[] {
  const rows = rawRows.map((r) => (Array.isArray(r) ? r.map(cleanCell) : [cleanCell(r)])).filter((r) => r.some(Boolean))
  if (!rows.length) return []
  let headerIndex = -1
  let columns = { ...NO_COLUMNS }
  let headerCells: string[] = []
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const recognized = recognizeHeader(rows[i])
    const tierCols = detectTierColumns(rows[i])
    const recognizedCount = Object.values(recognized).filter((v) => v >= 0).length
    const tierHeader = tierCols.length > 0 && (recognized.offense >= 0 || recognized.statute >= 0 || recognized.ordinance >= 0 || recognized.fine >= 0 || recognizedCount >= 2)
    if (tierHeader || recognized.offense >= 0 || recognizedCount >= 2) {
      columns = recognized; headerIndex = i; headerCells = rows[i]; break
    }
  }
  let data = rows
  if (headerIndex >= 0) data = rows.slice(headerIndex + 1)
  if (headerIndex < 0 || Object.values(columns).filter((v) => v >= 0).length < 2) {
    let best: { start: number; map: ColumnMap; score: number } | null = null
    for (let start = 0; start < Math.min(rows.length, 12); start++) {
      const sample = rows.slice(start, start + 25).filter((r) => r.filter(Boolean).length >= 2)
      if (sample.length < 2) continue
      const map = inferColumns(sample)
      const score = [map.statute, map.ordinance, map.fine, map.offense].filter((v) => v >= 0).length
      if (!best || score > best.score) best = { start, map, score }
    }
    if (best && best.score >= 2) { columns = best.map; data = rows.slice(best.start) }
    else { columns = inferColumns(rows); data = rows }
    headerCells = []
  }
  const tierColumns = detectTierColumns(headerCells)
  const out: DraftFineRow[] = []
  for (const row of data) {
    if (out.length >= MAX_ROWS_PER_FILE) break
    const cells = row.map(cleanCell)
    if (!cells.some(Boolean)) continue
    if (tierColumns.length) {
      // Wide tables: one column per offense tier. Emit one normalized row per
      // populated tier so matching/review/activation all handle tiers uniformly.
      for (const tc of tierColumns) {
        if (out.length >= MAX_ROWS_PER_FILE) break
        const tierFine = cleanCell(cells[tc.col])
        if (!tierFine) continue
        const base = cells.slice()
        base[tc.col] = tierFine
        const parsed = parseRowFields(base, { ...columns, fine: tc.col }, sourceName, sourceType, ocrConfidence)
        if (parsed) out.push({ ...parsed, tier: tc.label })
      }
      continue
    }
    const parsed = parseRowFields(cells, columns, sourceName, sourceType, ocrConfidence)
    if (parsed) out.push(parsed)
  }
  return out
}

function extractCourtCost(line: string): { amount: string; noCourtCost: boolean } {
  if (/\b(?:no\s+court\s+cost|no\s+costs?|court\s+cost[s]?\s+(?:waived|exempt|none)|court\s+costs?\s*[:=]?\s*\$?0(?:\.00)?)\b/i.test(line)) return { amount: '', noCourtCost: true }
  const m = line.match(/court(?:\s+cost[s]?)?(?:\s+fee)?\s*[:=]?\s*\$?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)
  return m ? { amount: `$${Number(m[1].replace(/,/g, '')).toFixed(2)}`, noCourtCost: false } : { amount: '', noCourtCost: false }
}

function rowsFromLines(text: string, sourceName: string, sourceType: FineRowSourceType, ocrConfidence: number | null = null): DraftFineRow[] {
  const out: DraftFineRow[] = []
  const lines = String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
  for (const line of lines) {
    if (out.length >= MAX_ROWS_PER_FILE) break
    if (line.length < 6 || line.length > 600) continue
    const citation = extractStatuteCitation(line)
    const ordinance = extractOrdinance(line)
    const baseMoney = [...line.matchAll(/\$\s*\d[\d,]*(?:\.\d{1,2})?/g)]
    const hasMA = /\b(?:M\/A|mandatory appearance)\b/i.test(line)
    if (!citation && !ordinance && !baseMoney.length && !hasMA) continue
    if (!citation && !ordinance && /(?:page\s+\d+|table of contents|revision date|effective date|published by)/i.test(line)) continue
    let working = line.replace(/^\s*(?:page\s*)?\d{1,3}\s*[|•·]\s*/i, '').replace(/\s*[|•·]\s*$/g, '')
    let mustAppear = hasMA
    let noCourtCost = false
    let courtCost = ''
    let surcharge = ''
    let tier = ''
    let speedBand = ''
    const tierMatch = working.match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\s+(?:offense|conviction|violation)\b/i)
    if (tierMatch) {
      const t = tierMatch[1].toLowerCase()
      const n = t.startsWith('1') || t === 'first' ? 1 : t.startsWith('2') || t === 'second' ? 2 : t.startsWith('3') || t === 'third' ? 3 : t.startsWith('4') || t === 'fourth' ? 4 : 5
      tier = n === 1 ? 'First offense' : n === 2 ? 'Second offense' : n === 3 ? 'Third offense' : n === 4 ? 'Fourth offense' : 'Fifth offense'
      working = working.replace(tierMatch[0], ' ')
    }
    const bandMatch = working.match(/\b(\d{1,3}\s*(?:-|–|—|to)\s*\d{1,3}\s*mph(?:\s+over)?|\d{1,3}\s*\+\s*mph)\b/i)
    if (bandMatch) { speedBand = bandMatch[1].replace(/\s+/g, ' '); working = working.replace(bandMatch[0], ' ') }
    const surchargeMatch = working.match(/\bsurcharge\s*[:=]?\s*(\$\s*\d[\d,]*(?:\.\d{1,2})?|\d+(?:\.\d+)?\s*%)/i)
    if (surchargeMatch) { surcharge = formatSurcharge(surchargeMatch[1].replace(/\s+/g, '')); working = working.replace(surchargeMatch[0], ' ') }
    const court = extractCourtCost(working)
    if (court.noCourtCost) {
      noCourtCost = true
      working = working.replace(/\b(?:no\s+court\s+cost[s]?|no\s+costs?|court\s+cost[s]?\s+(?:waived|exempt|none)|court\s+costs?\s*[:=]?\s*\$?0(?:\.00)?)\b/gi, ' ')
    } else if (court.amount) {
      courtCost = court.amount
      const cAt = working.search(/court(?:\s+cost[s]?)?(?:\s+fee)?\s*[:=]?\s*\$?\s*\d/i)
      if (cAt >= 0) working = working.slice(0, cAt)
    }
    if (ordinance) working = working.replace(new RegExp(ordinance.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
    if (citation) {
      working = working.replace(new RegExp(citation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-–—]/g, '[-\\u2010-\\u2015]'), 'i'), ' ')
    }
    let fine = ''
    const moneyMatches = [...working.matchAll(/\$\s*\d[\d,]*(?:\.\d{1,2})?/g)]
    const fineLabel = working.match(/\b(?:fine|penalty|amount)\b[^$]{0,18}(\$\s*\d[\d,]*(?:\.\d{1,2})?|M\/A)/i)
    if (mustAppear) {
      fine = 'M/A'
      working = working.replace(/\b(?:M\/A|mandatory appearance)\b/gi, ' ')
    } else if (fineLabel) {
      fine = fineLabel[1]
      working = working.replace(fineLabel[0], ' ')
    } else if (moneyMatches.length) {
      const candidate = moneyMatches[0][0]
      fine = candidate
      const at = working.indexOf(candidate)
      if (at >= 0) working = `${working.slice(0, at)} ${working.slice(at + candidate.length)}`
    }
    let offense = working
      .replace(/\bK\.?\s*S\.?\s*A\.?(?=\s|$)/gi, ' ')
      .replace(/\bK\.?\s*A\.?\s*R\.?(?=\s|$)/gi, ' ')
      .replace(/[|]+/g, ' ')
      .replace(/\s+[.\-–—_]{3,}\s+/g, ' ')
      .replace(/\b(?:class\s+[a-z]\s+(?:misdemeanor|felony)|fine|court\s+cost[s]?|plus\s+costs?)\b/gi, (m) => ` ${m} `)
      .replace(/\s+/g, ' ')
      .replace(/^[\s:;,.•\-–—]+|[\s:;,•\-–—]+$/g, '')
      .trim()
    if (offense.length > 300) offense = `${offense.slice(0, 297)}…`
    if (!offense && !citation && !ordinance) offense = fine ? 'Unlabeled fine row' : ''
    if (!offense && !citation && !ordinance && !fine) continue
    out.push({ statute: citation, ordinance, offense, tier, fine, surcharge, courtCost, mustAppear, noCourtCost, speedBand, notes: '', sourceName, sourceType, rawText: line.slice(0, 1000), ocrConfidence })
  }
  return out
}

function parseCsvText(text: string, sourceName: string, sourceType: FineRowSourceType = 'csv'): DraftFineRow[] {
  const rows = parseDelimited(text)
  const tabular = rowsFromTable(rows, sourceName, sourceType)
  if (tabular.length) return tabular
  return rowsFromLines(rows.map((r) => r.join(' ')).join('\n'), sourceName, sourceType)
}

async function parseWorkbookFile(buffer: ArrayBuffer, sourceName: string): Promise<DraftFineRow[]> {
  const XLSX = await dynamicImport<typeof import('xlsx')>(localAsset('vendor/xlsx/xlsx.mjs'))
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false })
  const out: DraftFineRow[] = []
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName]
    if (!sheet) continue
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false }) as RawTableRow[]
    out.push(...rowsFromTable(rows, `${sourceName} — ${sheetName}`, 'excel'))
    if (out.length >= MAX_ROWS_PER_FILE) break
  }
  return out.slice(0, MAX_ROWS_PER_FILE)
}

export async function extractPdfText(buffer: ArrayBuffer, onProgress?: (message: string) => void): Promise<string> {
  const pdfjs = await dynamicImport<{
    GlobalWorkerOptions: { workerSrc: string }
    getDocument: (opts: { data: Uint8Array }) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: Array<{ str?: string; transform?: number[]; hasEOL?: boolean }> }> }>; destroy: () => Promise<void> }> }
  }>(localAsset('vendor/pdf/pdf.mjs'))
  pdfjs.GlobalWorkerOptions.workerSrc = localAsset('vendor/pdf/pdf.worker.min.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise
  const pages: string[] = []
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress?.(`Extracting PDF text: page ${n}/${doc.numPages}`)
      const page = await doc.getPage(n)
      const content = await page.getTextContent()
      const spaced = content.items.filter((i) => i.str && i.str.trim()).map((i) => ({ str: i.str as string, x: i.transform?.[4] ?? 0, y: i.transform?.[5] ?? 0 }))
      const grouped: Array<{ y: number; items: Array<{ str: string; x: number }> }> = []
      for (const item of spaced) {
        let g = grouped.find((line) => Math.abs(line.y - item.y) <= 2.5)
        if (!g) { g = { y: item.y, items: [] }; grouped.push(g) }
        g.items.push({ str: item.str, x: item.x })
      }
      grouped.sort((a, b) => b.y - a.y)
      const text = grouped.map((line) => line.items.sort((a, b) => a.x - b.x).map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
      pages.push(text)
    }
  } finally {
    await doc.destroy().catch(() => undefined)
  }
  return pages.join('\n')
}

type OcrWorker = {
  recognize: (image: Blob | File) => Promise<{ data: { text?: string; confidence?: number } }>
  terminate: () => Promise<unknown>
}

async function createOcrWorker(onProgress?: (message: string) => void): Promise<OcrWorker> {
  const mod = await dynamicImport<{ default?: { createWorker?: unknown }; createWorker?: unknown }>(localAsset('vendor/tesseract/tesseract.esm.min.js'))
  const api = (mod.default ?? mod) as { createWorker?: unknown }
  const createWorker = (mod.createWorker ?? api.createWorker) as ((langs: string, oem: number, opts: Record<string, unknown>) => Promise<OcrWorker>) | undefined
  if (typeof createWorker !== 'function') throw new Error('Local OCR engine could not be loaded.')
  return createWorker('eng', 1, {
    workerPath: localAsset('vendor/tesseract/worker.min.js'),
    corePath: localAsset('vendor/tesseract/core'),
    langPath: localAsset('vendor/tesseract/lang'),
    workerBlobURL: false,
    gzip: true,
    cacheMethod: 'none',
    logger: (m: { status?: string; progress?: number }) => {
      if (m?.status) onProgress?.(`Local OCR: ${m.status}${typeof m.progress === 'number' ? ` ${Math.round(m.progress * 100)}%` : ''}`)
    },
  })
}

export type FineImportProgress = { message: string; fileIndex: number; fileCount: number }
export type FineImportResult = { rows: DraftFineRow[]; messages: string[] }

export async function importFineFiles(files: File[], onProgress?: (p: FineImportProgress) => void): Promise<FineImportResult> {
  const rows: DraftFineRow[] = []
  const messages: string[] = []
  let ocr: OcrWorker | null = null
  const report = (fileIndex: number, message: string) => onProgress?.({ message, fileIndex, fileCount: files.length })
  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]
      const name = file.name || `file-${i + 1}`
      const ext = name.toLowerCase().split('.').pop() ?? ''
      const type = (file.type || '').toLowerCase()
      report(i, `Reading ${name}…`)
      if (ext === 'csv' || ext === 'tsv' || ext === 'txt' || type.startsWith('text/')) {
        const text = decodeText(await file.arrayBuffer())
        const parsed = ext === 'txt' ? rowsFromLines(text, name, 'csv') : parseCsvText(text, name, 'csv')
        rows.push(...parsed); messages.push(`${name}: ${parsed.length} row(s) extracted from text/CSV.`)
      } else if (ext === 'xlsx' || ext === 'xls' || ext === 'ods' || type.includes('spreadsheet')) {
        const parsed = await parseWorkbookFile(await file.arrayBuffer(), name)
        rows.push(...parsed); messages.push(`${name}: ${parsed.length} row(s) extracted from workbook.`)
      } else if (ext === 'pdf' || type === 'application/pdf') {
        const text = await extractPdfText(await file.arrayBuffer(), (msg) => report(i, `${name}: ${msg}`))
        const parsed = rowsFromLines(text, name, 'pdf')
        rows.push(...parsed); messages.push(`${name}: ${parsed.length} candidate row(s) extracted from PDF; verify alignment.`)
      } else if (type.startsWith('image/') || /\.(?:png|jpe?g|webp|bmp|gif|tiff?)$/i.test(name)) {
        if (!ocr) ocr = await createOcrWorker((msg) => report(i, `${name}: ${msg}`))
        report(i, `${name}: running local OCR on this device…`)
        const result = await ocr.recognize(file)
        const confidence = typeof result.data.confidence === 'number' ? result.data.confidence : null
        const parsed = rowsFromLines(result.data.text ?? '', name, 'image', confidence)
        rows.push(...parsed); messages.push(`${name}: ${parsed.length} candidate row(s) from local OCR${confidence !== null ? ` (${Math.round(confidence)}% confidence)` : ''}; verify every character.`)
      } else {
        messages.push(`${name}: unsupported file type; use CSV, TSV/TXT, XLSX/XLS, PDF, or an image.`)
      }
    }
  } finally {
    if (ocr) await ocr.terminate().catch(() => undefined)
  }
  return { rows: rows.slice(0, 5000), messages }
}
