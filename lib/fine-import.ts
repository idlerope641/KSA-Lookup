// Local-only fine-schedule extraction from CSV, Excel, PDF and image files.
// Heavy parsers are loaded lazily from bundled/dev assets; OCR assets are
// served from this app's own /vendor/tesseract path (never a CDN). No camera,
// microphone, network inference or upload is used.
import type { DraftFineRow, FineRowSourceType } from './fine-schedule'
import { extractStatuteCitation, formatMoney, moneyValue } from './fine-schedule'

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

const HEADER_PATTERNS: Array<[keyof ColumnMap, RegExp]> = [
  ['courtCost', /court\s*cost|costs?\b/i],
  ['statute', /statute|k\.?\s*s\.?\s*a|code|section|citation|ordinance|law\s*#?|^law$/i],
  ['fine', /\bfine\b|amount|penalty|bond|fee\b/i],
  ['offense', /offense|title|charge|description|violation|crime|offence|item/i],
  ['notes', /note|comment|remark|detail|explanation/i],
]
type ColumnMap = { statute: number; offense: number; fine: number; courtCost: number; notes: number }
const NO_COLUMNS: ColumnMap = { statute: -1, offense: -1, fine: -1, courtCost: -1, notes: -1 }

function recognizeHeader(row: RawTableRow): ColumnMap {
  const map = { ...NO_COLUMNS }
  const cells = row.map(cleanCell)
  cells.forEach((cell, i) => {
    if (!cell || cell.length > 60) return
    for (const [key, re] of HEADER_PATTERNS) {
      if (map[key] === -1 && re.test(cell)) { map[key] = i; break }
    }
  })
  const recognized = Object.values(map).filter((v) => v >= 0).length
  return recognized >= 2 || (recognized === 1 && map.offense >= 0) ? map : { ...NO_COLUMNS }
}

function isCitation(value: string): boolean {
  return /(?:^|\b)(?:K\.?\s*S\.?\s*A\.?\s*)?\d{1,3}[a-z]?\s*[-\u2010-\u2015]\s*\d+[0-9,a-z().-]*\b/i.test(value) || /\bK\.?\s*A\.?\s*R\.?\b/i.test(value)
}

function isMoneyish(value: string): boolean {
  return /\$\s*\d/.test(value) || /^\d[\d,]*(?:\.\d{1,2})?$/.test(value.trim()) || /^M\/A$|mandatory appearance/i.test(value.trim())
}

function inferColumns(rows: string[][]): ColumnMap {
  if (!rows.length) return { ...NO_COLUMNS }
  const width = Math.max(...rows.map((r) => r.length), 1)
  const map: ColumnMap = { statute: -1, offense: -1, fine: -1, courtCost: -1, notes: -1 }
  const stats = Array.from({ length: width }, (_, col) => {
    const vals = rows.map((r) => cleanCell(r[col])).filter(Boolean)
    return {
      col,
      count: vals.length,
      citation: vals.filter(isCitation).length / Math.max(1, vals.length),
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
  map.statute = pick((s) => s.citation, 0.35)
  map.fine = pick((s) => s.money * 2 + (s.avgLen < 18 ? 0.2 : 0), 0.45)
  map.offense = pick((s) => s.avgLen + s.alpha * 30, 15)
  // Any extra mostly-alpha column becomes notes only if offense was found; avoid
  // swallowing meaningful description columns into notes.
  const leftovers = stats.filter((s) => !used.has(s.col) && s.count > 0)
  const note = leftovers.filter((s) => s.alpha > 0.3 && s.avgLen < 60).sort((a, b) => a.avgLen - b.avgLen)[0]
  if (note && map.offense !== -1) map.notes = note.col
  return map
}

function rowsFromTable(rawRows: RawTableRow[], sourceName: string, sourceType: FineRowSourceType, ocrConfidence: number | null = null): DraftFineRow[] {
  const rows = rawRows.map((r) => (Array.isArray(r) ? r.map(cleanCell) : [cleanCell(r)])).filter((r) => r.some(Boolean))
  if (!rows.length) return []
  let headerIndex = -1
  let columns = { ...NO_COLUMNS }
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const recognized = recognizeHeader(rows[i])
    if (recognized.offense >= 0 || Object.values(recognized).filter((v) => v >= 0).length >= 2) { columns = recognized; headerIndex = i; break }
  }
  let data = rows
  if (headerIndex >= 0) data = rows.slice(headerIndex + 1)
  if (headerIndex < 0 || Object.values(columns).filter((v) => v >= 0).length < 2) {
    // Some sheets have title rows before the actual data. Try inference on the
    // suffix starting at each plausible multi-cell row and keep the best.
    let best: { start: number; map: ColumnMap; score: number } | null = null
    for (let start = 0; start < Math.min(rows.length, 12); start++) {
      const sample = rows.slice(start, start + 25).filter((r) => r.filter(Boolean).length >= 2)
      if (sample.length < 2) continue
      const map = inferColumns(sample)
      const score = [map.statute, map.fine, map.offense].filter((v) => v >= 0).length
      if (!best || score > best.score) best = { start, map, score }
    }
    if (best && best.score >= 2) { columns = best.map; data = rows.slice(best.start) }
    else { columns = inferColumns(rows); data = rows }
  }
  const out: DraftFineRow[] = []
  for (const row of data) {
    if (out.length >= MAX_ROWS_PER_FILE) break
    const cells = row.map(cleanCell)
    if (!cells.some(Boolean)) continue
    const get = (idx: number) => (idx >= 0 && idx < cells.length ? cells[idx] : '')
    let statute = get(columns.statute)
    let offense = get(columns.offense)
    let fine = get(columns.fine)
    let courtCost = get(columns.courtCost)
    const notes = get(columns.notes)
    // Header rows that repeat mid-table (page breaks, repeated <thead>) are skipped.
    if (recognizeHeader(cells).offense >= 0 && !moneyValue(fine) && !extractStatuteCitation(cells.join(' '))) continue
    const all = cells.join(' ')
    if (!statute) statute = extractStatuteCitation(all)
    if (columns.fine < 0 && !fine) {
      // No usable fine column: use an explicit dollar amount/M/A cell.
      const candidate = cells.find((c) => c !== statute && c !== offense && isMoneyish(c) && moneyValue(c) !== null)
      if (candidate) fine = candidate
    }
    // Drop trailing punctuation from PDF/OCR descriptions.
    offense = offense.replace(/^[•\-–—\s]+/, '').replace(/\s+/g, ' ').trim()
    statute = statute.replace(/^[•\-–—\s]+/, '').trim()
    fine = formatMoney(fine)
    courtCost = formatMoney(courtCost)
    if (!offense && !statute && !fine) continue
    // Skip obvious table title/header pieces with no usable data.
    if (!statute && !fine && !moneyValue(courtCost)) {
      if (offense.length < 6 || /^(?:fine schedule|city of|effective|page \d|appendix|table of)/i.test(offense)) continue
    }
    out.push({ statute, offense, fine, courtCost, notes, sourceName, sourceType, rawText: all.slice(0, 1000), ocrConfidence })
  }
  return out
}

function extractCourtCost(line: string): string {
  const m = line.match(/court(?:\s+cost[s]?)?(?:\s+fee)?\s*[:=]?\s*\$?\s*(\d[\d,]*(?:\.\d{1,2})?)/i)
  return m ? `$${Number(m[1].replace(/,/g, '')).toFixed(2)}` : ''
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
    const moneyMatches = [...line.matchAll(/\$\s*\d[\d,]*(?:\.\d{1,2})?/g)]
    const hasMA = /\b(?:M\/A|mandatory appearance)\b/i.test(line)
    if (!citation && !moneyMatches.length && !hasMA) continue
    if (!citation && /(?:page\s+\d+|table of contents|revision date|effective date|published by)/i.test(line)) continue
    // Remove page numbers and obvious header noise before extracting the title.
    let working = line.replace(/^\s*(?:page\s*)?\d{1,3}\s*[|•·]\s*/i, '').replace(/\s*[|•·]\s*$/g, '')
    let fine = ''
    let courtCost = extractCourtCost(working)
    if (citation) {
      working = working.replace(new RegExp(citation.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[-–—]/g, '[-\\u2010-\\u2015]'), 'i'), ' ')
    }
    // Prefer a money value after an explicit "fine" label, otherwise the first
    // non-court-cost money value.
    const fineLabel = working.match(/\b(?:fine|penalty|amount)\b[^$]{0,18}(\$\s*\d[\d,]*(?:\.\d{1,2})?|M\/A)/i)
    if (fineLabel) {
      fine = fineLabel[1]
      working = working.replace(fineLabel[0], ' ')
    } else if (moneyMatches.length) {
      const courtNum = courtCost ? moneyValue(courtCost) : null
      const candidate = moneyMatches.map((m) => m[0]).find((m) => courtNum === null || moneyValue(m) !== courtNum) ?? moneyMatches[0][0]
      fine = candidate
      // Remove only the chosen occurrence from the title text.
      const at = working.indexOf(candidate)
      if (at >= 0) working = `${working.slice(0, at)} ${working.slice(at + candidate.length)}`
    } else if (hasMA) {
      fine = 'M/A'
      working = working.replace(/\b(?:M\/A|mandatory appearance)\b/gi, ' ')
    }
    if (courtCost) {
      const cAt = working.search(/court(?:\s+cost[s]?)?(?:\s+fee)?\s*[:=]?\s*\$?\s*\d/i)
      if (cAt >= 0) working = working.slice(0, cAt)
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
    if (!offense && !citation) offense = fine ? 'Unlabeled fine row' : ''
    if (!offense && !citation && !fine) continue
    out.push({ statute: citation, offense, fine, courtCost, notes: '', sourceName, sourceType, rawText: line.slice(0, 1000), ocrConfidence })
  }
  return out
}

function parseCsvText(text: string, sourceName: string, sourceType: FineRowSourceType = 'csv'): DraftFineRow[] {
  const rows = parseDelimited(text)
  const tabular = rowsFromTable(rows, sourceName, sourceType)
  if (tabular.length) return tabular
  // If a CSV is actually one textual column of lines, fall back to line parsing.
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
      // Reconstruct reading lines from text-item coordinates.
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
