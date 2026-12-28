// Shared primitives for the legislative-sync pipeline: K.S.A. URL resolution,
// Revisor page parsing, and the law-enforcement relevance classifier.
const BASE = 'https://www.ksrevisor.gov/statutes/chapters/'
const norm = (s) => (s ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase()
const leading = (s) => (s.match(/^[0-9]+/) ?? [''])[0]

// Government servers can stall from datacenter IPs; every fetch in the
// pipeline uses a hard timeout plus a couple of retries so a single hung
// connection can never wedge a scheduled run.
export async function fetchWithTimeout(url, { timeoutMs = 25000, retries = 2, type = 'text' } = {}) {
  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'KSA-Lookup/1.0 (legislative sync)' },
        signal: ctrl.signal,
      })
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`)
      } else {
        return type === 'bytes' ? new Uint8Array(await res.arrayBuffer()) : await res.text()
      }
    } catch (e) {
      lastErr = e
    } finally {
      clearTimeout(timer)
    }
    if (attempt < retries) await new Promise((r) => setTimeout(r, 600 * (attempt + 1)))
  }
  throw lastErr ?? new Error(`failed to fetch ${url}`)
}

function candidates(rest) {
  const comma = rest.indexOf(',')
  if (comma >= 0) {
    const article = leading(rest.slice(0, comma))
    const after = rest.slice(comma + 1)
    const section = leading(after)
    return [{ article, section }]
  }
  const digits = leading(rest)
  const out = []
  for (const aLen of [1, 2]) if (digits.length > aLen) out.push({ article: digits.slice(0, aLen), section: digits.slice(aLen) })
  return out
}

export async function resolveCode(code) {
  const [ch, rest] = code.split('-')
  if (!ch || !rest) return { ok: false, reason: 'malformed' }
  const chD2 = ch.padStart(2, '0')
  const chD3 = ch.padStart(3, '0')
  for (const { article, section } of candidates(rest)) {
    const lookFor = norm(`${ch}${article}${section}`)
    const url = `${BASE}ch${chD2}/${chD3}_${article.padStart(3, '0')}_${section.padStart(4, '0')}.html`
    try {
      const text = await fetchWithTimeout(url)
      const m = text.match(new RegExp(`${ch}-[0-9][0-9,\\-]*[a-z]?\\s*\\.`))
      if (!m) continue
      if (norm(m[0]) === lookFor) return { ok: true, url, article, section }
    } catch {}
  }
  return { ok: false, reason: 'no matching statute page' }
}

const htmlToText = (s) =>
  s
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&sect;/g, '§')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

function effectiveFrom(history) {
  if (!history) return null
  const tail = history.trim().replace(/[.;]+$/, '')
  const lastClause = tail.split(';').map((s) => s.trim()).filter(Boolean).pop() ?? ''
  if (/^[a-z]+\.?\s+\d{1,2}(,\s*\d{4})?$/i.test(lastClause) || /^(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(lastClause)) return lastClause
  return null
}

export function parseStatute(html) {
  const start = html.search(/<p class="ksa_stat">/)
  const histStart = html.search(/<p class="ksa_stat_hist">/)
  if (start < 0) return { ok: false, reason: 'no ksa_stat block' }
  const region = html.slice(start, histStart >= 0 ? histStart : html.length)
  const cap = (region.match(/<span class="stat_caption">([\s\S]*?)<\/span>/) ?? [, ''])[1]
  let caption = htmlToText(cap).replace(/\s+/g, ' ').trim()
  const body = htmlToText(region.replace(/<span class="stat_number">[\s\S]*?<\/span>/, '').replace(/<span class="stat_caption">[\s\S]*?<\/span>/, ''))
  const hist = html.match(/<p class="ksa_stat_hist">([\s\S]*?)<\/p>/)
  const history = hist ? htmlToText(hist[1]).replace(/^\s*History:\s*/, '').trim() : ''
  const repealed = /^[;,]\s*repealed\b/i.test(history) || /repealed\s*,\s*L\.\s/i.test(history) || /(?:^|\(|\s)repealed?(?:\.|\)|\s|$)/i.test(caption + ' ' + body)
  if (!caption && repealed) caption = 'Repealed'
  return {
    ok: true,
    caption,
    text: repealed && !body.trim() ? (caption.startsWith('Repealed') ? caption : `Repealed — ${caption}`) : `${caption}${body ? '\n\n' + body : ''}`,
    history,
    repealed,
    effective: effectiveFrom(history),
  }
}

export function isFuture(dateStr, nowTs = Date.now()) {
  const m = dateStr?.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\.?\s+(\d{1,2})(?:[, ]+(\d{4}))?/i)
  if (!m) return false
  const mm = dateStr.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (mm) return new Date(`${mm[3]}-${mm[1].padStart(2, '0')}-${mm[2].padStart(2, '0')}T00:00:00Z`).getTime() > nowTs
  if (!m[3]) return false
  const months = [null, 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf(m[1].toLowerCase())
  return new Date(Date.UTC(Number(m[3]), months - 1, Number(m[2]))).getTime() > nowTs
}

// Chapters whose schedule is criminal / traffic / procedure / intoxicants. A
// controlled-substance article (65-41xx) also qualifies; 65 elsewhere does not.
const LE_CHAPTERS = new Set(['8', '21', '22', '22a', '41'])
export function isLERelevant(code) {
  const ch = (code.match(/^(\d+)/) ?? [''])[1]
  if (LE_CHAPTERS.has(ch)) return true
  if (ch === '65') return /^65-41/.test(code)
  return false
}

// Within an enforcement chapter, some "new" sections are administrative
// (specialty license plates, fee/fund/board provisions). Those are not
// citeable offenses; they are quarantined for review rather than imported.
export function looksAdministrative(caption) {
  if (!caption) return true
  const low = caption.toLowerCase()
  return /license plate|distinctive plate|\bplates?\b|registration fee|\bfund\b|appropriation|deposit|transfer of|credited to|\bboard\b|commission|council|committee|salary|\bper diem\b|definition of terms|may be cited as|repealed|\bexemption\b|\bdealer\b|\bmanufactur\b|independent contractor|\bemployment\b|fingerprint|background check|\brecord check\b|records; use|\brecords;\s*use|registration system;/.test(low)
}

// A parse must look like a real statute title: several words, not a stray
// fragment such as "1 st" that a malformed caption span can leave behind.
export function isGarbledCaption(caption) {
  const words = (caption ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length < 2) return true
  if (/^\d+\s*(st|nd|rd|th)\b/i.test((caption ?? '').trim())) return true
  return false
}

export function chapterOfCode(code) {
  const m = code.match(/^(\d+)[a-z]?-/)
  return m ? m[1] : ''
}
