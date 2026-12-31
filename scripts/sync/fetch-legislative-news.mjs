// Fetch verified Kansas legislative events from the official Kansas Legislature
// REST API (kslegislature.gov/api/v1) and write data/legislative-news.json.
//
// The script is deliberately conservative:
//  - every item comes from an official API response;
//  - proposed bills are never presented as enforceable law;
//  - the effective-date wording is preserved and only explicit calendar dates
//    are converted to ISO dates;
//  - if the API fails, previously verified items are preserved untouched and
//    only the failure metadata is recorded.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'
import { extractPdfText } from './pdftotext.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.join(ROOT, 'data', 'legislative-news.json')
const API = 'https://kslegislature.gov/api/v1'
const WEB = 'https://kslegislature.gov'
const TODAY = new Date().toISOString().slice(0, 10)

const RELEVANT = /law enforcement|peace officer|criminal|crime|offense|felony|misdemeanor|traffic|motor vehicle|driving|driver|license plate|vehicle registration|alcohol|liquor|drug|controlled substance|firearm|weapon|hunt|fish|wildlife|game|boating|juvenile|minor|child|protection order|protective order|domestic|arrest|search warrant|bail|sentencing|probation|parole|jail|prison|correction|DUI|DWI|evidence|forfeit|breath|test refusal|cannabis|marijuana|fentanyl|opioid|smoking|tobacco|guardian|protective proceeding|expung|school zone|school bus|seat belt|safety restraint|emergency|extradition|victim/i

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function clean(value, max = 2000) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function parseExplicitEffectiveDate(text) {
  const s = clean(text, 2000)
  const m = s.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),\s*(\d{4})\b/i)
  if (!m) return null
  const month = MONTHS.indexOf(m[1].toLowerCase()) + 1
  const day = Number(m[2])
  const year = Number(m[3])
  const d = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(d.getTime())) return null
  return d.toISOString().slice(0, 10)
}

export function classifyBill(r, today = TODAY) {
  const rawStatus = clean(r.STATUS)
  const history = Array.isArray(r.HISTORY)
    ? [...r.HISTORY].sort((a, b) => String(b.occurred_datetime ?? b.session_date ?? '').localeCompare(String(a.occurred_datetime ?? a.session_date ?? '')))
    : []
  const last = clean(history[0]?.status, 500)
  const allStatuses = history.map((h) => clean(h.status, 500)).join(' | ')
  const state = clean(r.measure_state).toLowerCase()
  const effectiveText = clean(r.EFFECTIVEDATE, 800)
  const explicitEffective = parseExplicitEffectiveDate(effectiveText)
  const lower = `${rawStatus} ${last} ${allStatuses}`.toLowerCase()

  if (/approved by governor|vetoes overridden|partial line-item overrides/i.test(rawStatus) || (state === 'enacted' && !/vetoed/i.test(rawStatus))) {
    if (explicitEffective && explicitEffective > today) {
      return { statusCode: 'enacted-not-effective', statusLabel: 'Enacted—Not Yet Effective', effectiveDate: explicitEffective, proposed: false, enforceable: false, group: 'enacted' }
    }
    if (explicitEffective) {
      return { statusCode: 'currently-effective', statusLabel: 'Currently Effective', effectiveDate: explicitEffective, proposed: false, enforceable: true, group: 'enacted' }
    }
    return { statusCode: 'enacted-verify', statusLabel: 'Enacted—Effective Date Pending Verification', effectiveDate: null, proposed: false, enforceable: false, group: 'enacted' }
  }
  if (/^vetoed$/i.test(rawStatus) || (/veto/i.test(rawStatus) && state === 'dead')) {
    return { statusCode: 'vetoed', statusLabel: 'Vetoed', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'failed' }
  }
  if (/dead\s*\/\s*failed/i.test(rawStatus) || /died|stricken|failed|withdrawn|no motion to reconsider/i.test(last)) {
    return { statusCode: 'failed', statusLabel: 'Failed / Withdrawn', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'failed' }
  }
  if (/enrolled and presented to governor|presented to governor/i.test(last)) {
    return { statusCode: 'awaiting-governor', statusLabel: 'Awaiting Governor', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'pending' }
  }
  const passedActions = history.filter((h) => /final action\s*-\s*passed|\bpassed\b/i.test(clean(h.status, 500)))
  const housePass = passedActions.some((h) => /house/i.test(`${clean(h.chamber)} ${clean(h.status)}`))
  const senatePass = passedActions.some((h) => /senate/i.test(`${clean(h.chamber)} ${clean(h.status)}`))
  if (/passed|concurred|conference committee report was adopted|adopted by both/i.test(last) && (housePass || senatePass)) {
    if (housePass && senatePass) {
      return { statusCode: 'passed-legislature', statusLabel: 'Passed Legislature', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'pending' }
    }
    return { statusCode: 'under-consideration', statusLabel: 'Under Consideration', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'pending' }
  }
  if (/hearing|committee|referred|first reading|re-referred|conference/i.test(lower) && !/approved|enacted|vetoed/i.test(rawStatus)) {
    return { statusCode: 'under-consideration', statusLabel: 'Under Consideration', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'pending' }
  }
  return { statusCode: 'proposed', statusLabel: 'Proposed—Not Law', effectiveDate: explicitEffective, proposed: true, enforceable: false, group: 'proposed' }
}

function lastActionDate(r) {
  const h = Array.isArray(r.HISTORY) ? r.HISTORY : []
  const dates = h.map((x) => clean(x.occurred_datetime ?? x.session_date).slice(0, 10)).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))
  if (r.__govDate && /^\d{4}-\d{2}-\d{2}$/.test(r.__govDate) && (!dates.length || r.__govDate > dates.sort().pop())) return r.__govDate
  if (dates.length) return dates.sort().pop()
  return TODAY
}

function billUrl(billNo, biennium = 'b2025_26') {
  return `${WEB}/${biennium}/bills/${encodeURIComponent(billNo)}/`
}

function makeItem(r, meta = {}) {
  const cls = classifyBill(r)
  const bill = clean(r.BILLNO, 20)
  const date = lastActionDate(r)
  const title = clean(r.SHORTTITLE || r.LONGTITLE || r.NAME || bill, 220)
  const history = Array.isArray(r.HISTORY) ? r.HISTORY : []
  const action = clean(history[0]?.status, 300)
  const effectiveText = clean(r.EFFECTIVEDATE, 800)
  const summaryParts = []
  if (action) summaryParts.push(`Official last action: ${action}.`)
  summaryParts.push(title + (title.endsWith('.') ? '' : '.'))
  if (effectiveText) summaryParts.push(`Effective-date text: ${effectiveText}`)
  if (cls.proposed) summaryParts.push('This measure is not currently enforceable law. Verify final enrolled text, gubernatorial action and effective date before relying on it.')
  const id = `bill-${bill}-${cls.statusCode}-${date}`
  return {
    id,
    date,
    title: `${cls.statusLabel}: ${bill} — ${title}`.slice(0, 260),
    summary: clean(summaryParts.join(' '), 1600),
    status: cls.statusCode,
    statusCode: cls.statusCode,
    statusLabel: cls.statusLabel,
    category: cls.group === 'enacted' ? (cls.effectiveDate && cls.effectiveDate > TODAY ? 'upcoming' : 'new') : cls.group === 'failed' ? 'repealed' : 'new',
    proposed: cls.proposed,
    enforceable: cls.enforceable,
    bill,
    effective: cls.effectiveDate ?? effectiveText,
    effectiveDate: cls.effectiveDate ?? undefined,
    lastAction: action,
    lastActionAt: date,
    sourceUrl: billUrl(bill, clean(meta.biennium) || 'b2025_26'),
    sourceName: 'Kansas Legislature',
    verifiedAt: meta.generatedAt,
    severity: cls.proposed || cls.statusCode === 'enacted-not-effective' ? 'watch' : 'info',
    versions: (Array.isArray(r.versions) ? r.versions : []).slice(0, 8).map((v) => ({
      version: clean(v.VERSION, 120),
      amendedStatus: clean(v.AMENDEDSTATUS, 120),
      document: v.document ? `${WEB}${v.document}` : '',
    })),
  }
}

function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r/g, '')
    .replace(/Session of 20\d\d\s+/gi, ' ')
    .replace(/SENATE BILL\s+No\.?\s*\d+[^\n]*/gi, ' ')
    .replace(/HOUSE BILL\s+No\.?\s*\d+[^\n]*/gi, ' ')
    .replace(/Be it enacted by the Legislature of the State of Kansas:?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokens(text) {
  return normalizeText(text).match(/[A-Za-z0-9§.,;:()'\-]+/g) ?? []
}

/** Word-level LCS diff, trimmed to short readable chunks for News display. */
function wordDiff(beforeText, afterText) {
  const a = tokens(beforeText)
  const b = tokens(afterText)
  if (!a.length || !b.length || a.length > 4500 || b.length > 4500) return { added: [], removed: [] }
  const n = a.length
  const m = b.length
  const width = m + 1
  const dp = new Uint16Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] = a[i].toLowerCase() === b[j].toLowerCase()
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1])
    }
  }
  const ops = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i].toLowerCase() === b[j].toLowerCase()) { i++; j++; continue }
    if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) { ops.push(['-', a[i++]]); }
    else { ops.push(['+', b[j++]]); }
  }
  while (i < n) ops.push(['-', a[i++]])
  while (j < m) ops.push(['+', b[j++]])
  const added = []
  const removed = []
  let cur = null
  const flush = () => {
    if (!cur) return
    const text = clean(cur.words.join(' '), 240)
    if (text.length >= 4) (cur.kind === '+' ? added : removed).push(text)
    cur = null
  }
  for (const [kind, word] of ops) {
    if (!cur || cur.kind !== kind) { flush(); cur = { kind, words: [] } }
    cur.words.push(word)
    if (cur.words.length >= 34) flush()
  }
  flush()
  return { added: added.slice(0, 6), removed: removed.slice(0, 6) }
}

async function amendmentDiffs(selectedItems, meta) {
  const out = []
  // The list endpoint omits bill version documents, so fetch details for the
  // newest relevant enacted bills until two usable PDF pairs are found.
  const candidates = []
  const seen = new Set()
  for (const item of selectedItems) {
    if (!item.bill || seen.has(item.bill)) continue
    if (!['currently-effective', 'enacted-not-effective', 'enacted-verify'].includes(item.statusCode)) continue
    if (item.bill.startsWith('HR') || item.bill.startsWith('SR') || item.bill.startsWith('HCR') || item.bill.startsWith('SCR')) continue
    seen.add(item.bill)
    candidates.push(item.bill)
    if (candidates.length >= 14) break
  }
  const bills = []
  for (const bill of candidates) {
    try {
      // Pace detail requests; the official API rate-limits bursty clients.
      await new Promise((r) => setTimeout(r, 350))
      const detail = await getJson(`${API}/bill_status/${encodeURIComponent(bill)}/`, 30000)
      const row = detail?.results?.[0] ?? detail
      if (row?.BILLNO) bills.push(row)
    } catch (err) {
      console.warn(`detail fetch skipped for ${bill}: ${err?.message ?? err}`)
    }
  }
  const usable = bills
    .filter((r) => (r.versions ?? []).some((v) => /^As introduced/i.test(v.VERSION)) && (r.versions ?? []).some((v) => /^Enrolled/i.test(v.VERSION)))
    .slice(0, 2)
  for (const r of usable) {
    const intro = r.versions.find((v) => /^As introduced/i.test(v.VERSION))
    const enrolled = r.versions.find((v) => /^Enrolled/i.test(v.VERSION))
    if (!intro?.document || !enrolled?.document) continue
    try {
      const [aBytes, bBytes] = await Promise.all([
        fetchWithTimeout(`${WEB}${intro.document}`, { timeoutMs: 45000, retries: 1, type: 'bytes' }),
        fetchWithTimeout(`${WEB}${enrolled.document}`, { timeoutMs: 45000, retries: 1, type: 'bytes' }),
      ])
      const [aText, bText] = await Promise.all([extractPdfText(aBytes), extractPdfText(bBytes)])
      const diff = wordDiff(aText, bText)
      if (!diff.added.length && !diff.removed.length) continue
      const bill = clean(r.BILLNO, 20)
      const cls = classifyBill(r)
      const date = lastActionDate(r)
      out.push({
        id: `amend-${bill}-introduced-to-enrolled-${date}`,
        date,
        title: `Amended: ${bill} — introduced vs. enrolled text`,
        summary: `Official Kansas Legislature versions show ${diff.removed.length} removed passage${diff.removed.length === 1 ? '' : 's'} and ${diff.added.length} added passage${diff.added.length === 1 ? '' : 's'} between "As introduced" and "Enrolled". ${clean(r.SHORTTITLE, 300)}`,
        status: 'amended',
        statusCode: 'amended',
        statusLabel: 'Amended',
        category: 'amended',
        proposed: cls.proposed,
        enforceable: cls.enforceable,
        bill,
        lastActionAt: date,
        effective: cls.effectiveDate ?? clean(r.EFFECTIVEDATE, 300),
        sourceUrl: billUrl(bill, clean(meta.biennium) || 'b2025_26'),
        sourceName: 'Kansas Legislature',
        verifiedAt: meta.generatedAt,
        severity: 'watch',
        amendment: {
          fromVersion: clean(intro.VERSION, 80) || 'As introduced',
          toVersion: clean(enrolled.VERSION, 80) || 'Enrolled',
          fromUrl: `${WEB}${intro.document}`,
          toUrl: `${WEB}${enrolled.document}`,
          added: diff.added,
          removed: diff.removed,
          note: 'Punctuation and formatting normalized. Open the official version PDFs to verify exact wording.',
        },
      })
      console.log(`amendment diff ${bill}: -${diff.removed.length} +${diff.added.length}`)
    } catch (err) {
      console.warn(`amendment diff skipped for ${r.BILLNO}: ${err?.message ?? err}`)
    }
  }
  return out
}

async function getJson(url, timeoutMs = 45000) {
  const text = await fetchWithTimeout(url, { timeoutMs, retries: 2 })
  return JSON.parse(text)
}

async function fetchAllBills(biennium) {
  const all = []
  for (let offset = 0; offset < 4000; offset += 200) {
    const page = await getJson(`${API}/bill_status/?biennium=${encodeURIComponent(biennium)}&limit=200&offset=${offset}`)
    const rows = Array.isArray(page.results) ? page.results : []
    all.push(...rows)
    if (!page.next || !rows.length) break
  }
  return all
}

function selectItems(bills, governor, meta) {
  const govByBill = new Map()
  for (const g of governor) if (g?.bill_no) govByBill.set(clean(g.bill_no, 20), g)
  const items = new Map()
  const scored = []
  for (const r of bills) {
    const hay = `${r.SHORTTITLE ?? ''} ${r.LONGTITLE ?? ''}`
    if (!RELEVANT.test(hay)) continue
    const g = govByBill.get(clean(r.BILLNO, 20))
    const enriched = g ? { ...r, __govDate: clean(g.last_date).slice(0, 10) } : r
    const cls = classifyBill(enriched)
    if (!['currently-effective', 'enacted-not-effective', 'enacted-verify', 'vetoed', 'passed-legislature', 'awaiting-governor', 'under-consideration', 'failed', 'proposed'].includes(cls.statusCode)) continue
    const item = makeItem(enriched, meta)
    // Governor action label/date is authoritative when present.
    if (g) {
      item.governorAction = { status: clean(g.status, 40), label: clean(g.status_label, 80), date: clean(g.last_date, 10) }
      item.lastAction = `${clean(g.status_label, 80)}${g.last_date ? ` (${clean(g.last_date, 10)})` : ''}`
    }
    scored.push({ item, cls, date: lastActionDate(enriched), raw: enriched })
  }
  scored.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))

  // Balanced, readable selection: keep the newest relevant items from each
  // status group, then fill by recency. Avoid flooding the feed.
  const perStatus = {}
  const picked = []
  const byStatus = {}
  for (const row of scored) {
    const key = row.cls.statusCode
    byStatus[key] = byStatus[key] ?? []
    byStatus[key].push(row)
  }
  const caps = { 'currently-effective': 5, 'enacted-not-effective': 5, 'enacted-verify': 7, vetoed: 4, failed: 6, 'passed-legislature': 4, 'awaiting-governor': 4, 'under-consideration': 4, proposed: 4 }
  for (const [key, cap] of Object.entries(caps)) {
    for (const row of (byStatus[key] ?? []).slice(0, cap)) picked.push(row)
  }
  picked.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  for (const row of picked) items.set(row.item.id, row.item)
  return Array.from(items.values())
}

function previousFile() {
  try {
    if (!existsSync(OUT)) return null
    return JSON.parse(readFileSync(OUT, 'utf8'))
  } catch { return null }
}

async function main() {
  const now = new Date().toISOString()
  const previous = previousFile()
  try {
    const bienniumInfo = await getJson(`${API}/biennia/`, 20000)
    const biennium = clean(bienniumInfo?.active?.biennium) || 'b2025_26'
    const [bills, govDoc] = await Promise.all([
      fetchAllBills(biennium),
      getJson(`${API}/governor-actions/?limit=500`, 30000).catch(() => ({ results: [], count: 0 })),
    ])
    const governor = Array.isArray(govDoc.results) ? govDoc.results : []
    const meta = { generatedAt: now, biennium, sourceSession: clean(bienniumInfo?.active?.session) }
    const items = selectItems(bills, governor, meta)
    const diffs = await amendmentDiffs(items, meta)
    const allItems = [...items, ...diffs].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    const counts = {}
    for (const item of allItems) counts[item.statusCode] = (counts[item.statusCode] ?? 0) + 1
    const doc = {
      schema: 1,
      generatedAt: now,
      lastAttemptAt: now,
      status: 'ok',
      errors: [],
      source: {
        name: 'Kansas Legislature — official REST API',
        url: 'https://kslegislature.gov/b2025_26/',
        api: `${API}/`,
        note: 'Bills and governor actions are official Kansas Legislature API records. Proposed measures are not law. Effective dates are preserved as published wording; only explicit calendar dates are normalized.',
      },
      biennium,
      counts: { billsChecked: bills.length, governorActionsChecked: governor.length, items: allItems.length, byStatus: counts },
      items: allItems,
    }
    writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n')
    console.log(`legislative news: ${allItems.length} items from ${bills.length} bills, ${governor.length} governor actions (${biennium})`)
    console.log('status counts:', counts)
  } catch (err) {
    const message = err?.message ?? String(err)
    console.error(`legislative news fetch failed: ${message}; preserving previous verified items`)
    const kept = previous && Array.isArray(previous.items) ? previous : { schema: 1, generatedAt: now, source: { name: 'Kansas Legislature — official REST API', url: 'https://kslegislature.gov/b2025_26/', api: `${API}/` }, biennium: 'b2025_26', counts: { billsChecked: 0, governorActionsChecked: 0, items: 0, byStatus: {} }, items: [] }
    const doc = {
      ...kept,
      lastAttemptAt: now,
      status: kept.items?.length ? 'stale' : 'failed',
      errors: [{ at: now, message: clean(message, 400) }],
    }
    writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n')
    // Exit non-zero only when there is no previously verified data at all.
    if (!kept.items?.length) process.exitCode = 1
  }
}

if (process.argv[1] && process.argv[1].endsWith('fetch-legislative-news.mjs')) {
  await main()
}
