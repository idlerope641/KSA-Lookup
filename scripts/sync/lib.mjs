// Shared primitives for the legislative-sync pipeline: K.S.A. URL resolution,
// Revisor page parsing, and the law-enforcement relevance classifier.
const BASE = 'https://www.ksrevisor.gov/statutes/chapters/'
const norm = (s) => (s ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase()
const leading = (s) => (s.match(/^[0-9]+/) ?? [''])[0]

// Government servers can stall from datacenter IPs; every fetch in the
// pipeline uses a hard timeout plus a couple of retries so a single hung
// connection can never wedge a scheduled run.
export async function fetchWithTimeout(url, { timeoutMs = 15000, retries = 1, type = 'text', headers = {} } = {}) {
  let lastErr
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': 'CopHub/2.1 (legislative sync)', ...headers },
        signal: ctrl.signal,
      })
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} (${url})`)
        lastErr.status = res.status
      } else {
        return type === 'bytes' ? new Uint8Array(await res.arrayBuffer()) : await res.text()
      }
    } catch (e) {
      lastErr = e
    } finally {
      clearTimeout(timer)
    }
    if (attempt < retries) {
      // Exponential backoff with jitter; rate-limit/blocked responses wait longer.
      const status = Number(lastErr?.status)
      const base = status === 429 || status === 403 || status === 405 ? 1800 : 700
      await new Promise((r) => setTimeout(r, Math.round(base * 2 ** attempt + Math.random() * 350)))
    }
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
  const histBlocks = [...html.matchAll(/<p class="ksa_stat_hist">([\s\S]*?)<\/p>/g)].map((m) => htmlToText(m[1]).trim())
  const histRaw = histBlocks.find((t) => /History:/i.test(t)) ?? histBlocks[histBlocks.length - 1] ?? ''
  const history = histRaw.replace(/^\s*History:\s*/i, '').trim()
  const historyRepealed = /(?:^|;)\s*Repealed\b/i.test(history)
  if (start < 0) {
    if (historyRepealed) {
      return { ok: true, caption: 'Repealed', text: 'Repealed', history, repealed: true, effective: effectiveFrom(history) }
    }
    return { ok: false, reason: 'no ksa_stat block' }
  }
  const histStart = html.search(/<p class="ksa_stat_hist">/)
  const region = html.slice(start, histStart >= 0 ? histStart : html.length)
  const cap = (region.match(/<span class="stat_caption">([\s\S]*?)<\/span>/) ?? [, ''])[1]
  let caption = htmlToText(cap).replace(/\s+/g, ' ').trim()
  const body = htmlToText(region.replace(/<span class="stat_number">[\s\S]*?<\/span>/, '').replace(/<span class="stat_caption">[\s\S]*?<\/span>/, ''))
  const repealed = historyRepealed || /^(?:Repealed|Reserved)\.?$/i.test(caption)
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

// ---------------------------------------------------------------------------
// Law-enforcement relevance: a keyword classifier over the official caption,
// used across every chapter (not a fixed chapter whitelist). Anything the
// classifier cannot call confidently goes to 'review' (quarantine).
// ---------------------------------------------------------------------------
// High-precision enforce-duty anchors. These words almost never appear in
// administrative, commemorative or civil captions; anything less certain is
// quarantined for review rather than auto-imported.
const STRONG_PAT =
  /unlawful|\btheft\b|burglar|\brobbery\b|robb|\bbattery\b|\bassault\b|stalking|harass|indecent|obscen|smuggl|coercion|suicide|retail crime|controlled substance|narcotic|intoxicat|\bdrug\b|\bdui\b|driving under|drunk driving|reckless driving|speeding|pedestrian|seat ?belt|helmet|trespass|desecration|interference|eluding|fleeing|human smuggling|search warrant|search and seizure|probation|parole|pretrial|indigency|law enforcement officer|endangering a child|sexual exploitation|domestic battery|vehicular homicide|manslaughter|aggravated/

// Generic penal vocabulary: only decisive when the chapter is a criminal,
// traffic or procedure code; elsewhere it is quarantined for review.
const GENERIC_PAT =
  /criminal|penalt|sentenc|\boffense\b|offence|felony|misdemeanor|arrest|detention|detain|incarcerat|punish|guilty|\bviolation\b|forfeit|protection order/

export const LE_CHAPTERS = new Set(['8', '21', '22', '22a', '41'])

const EXCLUDE_PAT =
  /citation of act|; citation|act; citation|policy of state|construction of code|insurance act|welfare act|employee status|donor|risk and needs|access to services|; purpose\b|juvenile|; procedure|notice; hearing|hearing; procedure|presumption|rebuttable|child custody|parental|paternity|support order|maintenance order|annulment|divorce|family (law|court)|adoption|foster|distinctive plate|special plate|license plate;|plates? fund|plates?;|commemorative|registration fee|registration;|\bfund\b|appropriat|deposit|transfer of|credited to|\bboard\b|commission|council|committee|salary|per diem|\bdefinition\b|may be cited as|\bdealer\b|\bmanufacturers?\b|independent contractor|\bemployment\b|fingerprint|background check|\brecord check\b|retirement|pension|\btax\b|bond issue|\bbudget\b|election|agricultur|\bwater\b|irrigation|drainage|public utility|telecomm|cemetery|airport|\bprobate\b|real estate|mineral|oil and gas|livestock|veterinary|pesticide|\bnurs\b|physician|hospital|licensure|continuing education|practice act|occupation|banking|securities|repealed|\bjurisdiction\b|annual report|cause of action|damages;|limitations;|anonymity|; limitation\b|board of|amendment to|appropr|suits, actions|proceedings or criminal actions not ab|born alive|obligation to report|duty to preserve|report failure/

export function classifyCaption(caption, code) {
  if (!caption) return { decision: 'review', why: 'no caption' }
  const low = caption.toLowerCase()
  const ch = (code.match(/^(\d+)/) ?? [''])[1]
  // Military justice is not civil-police business.
  if (ch === '48' || /kcmj|military justice|code of military/i.test(low)) return { decision: 'exclude', why: 'military code' }
  // Only chapters that are fundamentally criminal, traffic, procedure or
  // intoxicants are auto-imported. Everything outside them (welfare, labor,
  // civil procedure, medicine, banking, commemorations) is quarantined for
  // review rather than risked as a false offense.
  if (!LE_CHAPTERS.has(ch)) return { decision: 'review', why: 'outside criminal/traffic chapters — review' }
  if (EXCLUDE_PAT.test(low)) return { decision: 'exclude', why: 'administrative' }
  if (STRONG_PAT.test(low)) return { decision: 'include', why: 'enforcement' }
  if (GENERIC_PAT.test(low)) return { decision: 'include', why: 'penal chapter' }
  return { decision: 'review', why: 'uncertain — review' }
}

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

// ---------------------------------------------------------------------------
// Effective-date extraction: delayed enforcement, temporary warning periods,
// and future amendments. Returns only what the text states explicitly; when
// nothing is clear, `effectiveCertain` stays false so the UI never presents a
// guess as verified.
// ---------------------------------------------------------------------------
const MONTH_NAMES = [
  null, 'january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december',
]

export function parseDateToISO(raw) {
  if (!raw) return null
  let m = raw.match(/^\s*(january|february|march|april|may|june|july|august|september|october|november|december)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\s*$/i)
  if (m) {
    const mo = MONTH_NAMES.indexOf(m[1].toLowerCase())
    const yr = m[3] ? Number(m[3]) : new Date().getUTCFullYear()
    const d = Number(m[2])
    if (mo >= 1 && d >= 1 && d <= 31) return `${yr}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    return null
  }
  m = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/)
  if (m) {
    const mo = Number(m[1])
    const d = Number(m[2])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }
  return null
}

const MONTH_ALT = '(?:jan\\.?|feb\\.?|mar\\.?|apr\\.?|may|jun\\.?|jul\\.?|aug\\.?|sep\\.?|sept\\.?|oct\\.?|nov\\.?|dec\\.?)'

export function extractSchedule(text, history) {
  const full = `${text ?? ''}\n${history ?? ''}`
  let warningUntil = null
  let effectiveDate = null
  let effectiveCertain = false
  let delayed = null
  const notes = []

  // Warning / temporary periods: "warning citation until <date>", "shall
  // expire and have no effect on and after <date>".
  const warn = full.match(/(?:warning\b|expire[s]?\b|have no effect)\b[\s\S]{0,80}?(?:on and after|until)\s+([A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/i)
  if (warn) {
    const iso = parseDateToISO(warn[1])
    if (iso) {
      warningUntil = iso
      notes.push(`warning/expiration ${warn[1].trim()}`)
    }
  }

  // Explicit delayed / prospective enforcement.
  const del = full.match(/(?:delayed effective date|delayed enforcement|effective on|takes? effect on and after|shall (?:become|take) effect on and after)\s+([A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/i)
  if (del) {
    const iso = parseDateToISO(del[1])
    if (iso) {
      effectiveDate = iso
      effectiveCertain = true
      if (/delayed/i.test(del[0])) {
        delayed = iso
        notes.push(`delayed ${iso}`)
      } else {
        notes.push(`effective ${iso}`)
      }
    }
  }

  // Any other dated future-amendment clause in the history tail.
  if (!effectiveDate) {
    const tail = (history ?? '').split(';').map((s) => s.trim()).filter(Boolean).pop() ?? ''
    const m = tail.match(/([A-Z][a-z]+\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{4})/)
    if (m) {
      const iso = parseDateToISO(m[1])
      if (iso) {
        effectiveDate = iso
        effectiveCertain = true
        notes.push(`history ${m[1].trim()}`)
      }
    }
  }

  return { effectiveDate, effectiveCertain, warningUntil, delayed, notes }
}

// Statutory dates are Kansas (Central) calendar dates. Compare on that
// calendar, not a UTC instant, so a boundary flips at local midnight and is
// unaffected by DST or where the machine runs.
const CHI_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' })
export function chicagoToday(now) {
  const d = now == null ? new Date() : now instanceof Date ? now : new Date(now)
  return CHI_FMT.format(d)
}

export function isFutureISO(iso, now) {
  if (!iso) return false
  return chicagoToday(now) < iso
}
