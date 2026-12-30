import offenses from '../data/offenses.json'
import discovered from '../data/discovered.json'
import stateLaws from '../data/state-laws.json'
import type { Offense } from './types'

// Deterministic, offline matching of typed citation charges to the verified
// lookup cards. No model or network is involved: matches come from the exact
// K.S.A./city code, the official sheet title, aliases and conservative token
// overlap. Unmatched free text is preserved unchanged.

const ALL_DOCS = [
  ...(offenses as Offense[]),
  ...(discovered as Offense[]),
  ...(stateLaws as Offense[]),
]

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'at', 'be', 'been', 'being', 'by', 'for', 'from', 'in', 'into', 'is',
  'it', 'of', 'on', 'onto', 'or', 'that', 'the', 'this', 'to', 'was', 'were', 'with',
])

const CANONICAL: Record<string, string> = {
  failure: 'fail',
  failures: 'fail',
  failed: 'fail',
  fails: 'fail',
  failing: 'fail',
  driving: 'drive',
  drives: 'drive',
  drove: 'drive',
  expiring: 'expire',
  expires: 'expire',
  expired: 'expire',
  parking: 'park',
  parked: 'park',
  passing: 'pass',
  passed: 'pass',
  turning: 'turn',
  turned: 'turn',
  lights: 'light',
  lamps: 'lamp',
  plates: 'plate',
  tags: 'tag',
}

function normalizeText(input: string): string {
  return String(input ?? '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/&/g, ' and ')
    .replace(/\bseatbelts?\b/g, 'seat belt')
    .replace(/\bcell\s*phone\b/g, 'cell phone')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function stemToken(token: string): string {
  let w = CANONICAL[token] ?? token
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`
  if (w.endsWith('ing') && w.length > 4) w = w.slice(0, -3)
  else if (w.endsWith('ed') && w.length > 3) w = w.slice(0, -2)
  else if (w.endsWith('es') && w.length > 4) w = w.slice(0, -2)
  else if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) w = w.slice(0, -1)
  return w
}

function tokenize(input: string): string[] {
  return normalizeText(input)
    .split(' ')
    .filter(Boolean)
    .filter((token) => !STOP_WORDS.has(token))
    .map(stemToken)
    .filter(Boolean)
}

type IndexedDoc = {
  code: string | null
  citySection: string | null
  label: string
  title: string
  titleSeq: string[]
  aliasSeqs: string[][]
  order: number
}

const INDEX: IndexedDoc[] = ALL_DOCS.map((o, order) => {
  const code = (o.ksa_code ?? '').trim() || null
  const citySection = (o.city_section ?? '').trim() || null
  const cityLabel = citySection ? `${(o.city_ordinance ?? 'Ord.').trim()} ${citySection}`.trim() : null
  const label = code ? `K.S.A. ${code}` : cityLabel ?? ''
  return {
    code,
    citySection,
    label,
    title: o.title,
    titleSeq: tokenize(o.title),
    aliasSeqs: (o.aliases ?? []).map((alias) => tokenize(alias)).filter((seq) => seq.length > 0),
    order,
  }
}).filter((doc) => !!doc.label)

export type ChargeStatuteMatch = {
  code: string | null
  citySection: string | null
  label: string
  title: string
  matchType: 'code' | 'title-exact' | 'alias-exact' | 'alias-phrase' | 'tokens'
  score: number
}

function matchCode(input: string): IndexedDoc | null {
  const text = String(input ?? '')
  const codeMatch = text.match(/\b(?:k\.?\s*s\.?\s*a\.?\s*)?(\d{1,3}[a-z]?)\s*-\s*([0-9][0-9,]*[a-z]?(?:\s*\([a-z0-9]+\))*)/i)
  if (codeMatch) {
    const wanted = `${codeMatch[1]}-${codeMatch[2].replace(/\s+/g, '')}`.toLowerCase()
    const exact = INDEX.find((doc) => doc.code && doc.code.toLowerCase() === wanted)
    if (exact) return exact
    const base = wanted.replace(/\([^)]*\)/g, '')
    const baseMatch = INDEX.find((doc) => doc.code && doc.code.toLowerCase().replace(/\([^)]*\)/g, '') === base)
    if (baseMatch) return baseMatch
  }
  const cityMatch = text.match(/\b(?:ord\.?|ordinance)\s*(\d+)\s*[-\/ ]?\s*(\d+)\b/i) ?? text.match(/\b(\d{1,4})\s*\/\s*(\d{1,4})\b/)
  if (cityMatch) {
    const wanted = `${cityMatch[1]}/${cityMatch[2]}`
    const city = INDEX.find((doc) => doc.citySection && doc.citySection.replace(/\s+/g, '') === wanted)
    if (city) return city
  }
  return null
}

export function hasEmbeddedStatuteCode(input: string): boolean {
  if (matchCode(input)) return true
  return /\bk\.?\s*s\.?\s*a\.?\b/i.test(input) || /\bord\.?\s*\d+\b/i.test(input)
}

export function matchChargeToStatute(input: string): ChargeStatuteMatch | null {
  const text = String(input ?? '').trim()
  if (!text) return null

  const byCode = matchCode(text)
  if (byCode) {
    return {
      code: byCode.code,
      citySection: byCode.citySection,
      label: byCode.label,
      title: byCode.title,
      matchType: 'code',
      score: 10000,
    }
  }

  const qSeq = tokenize(text)
  if (!qSeq.length) return null
  const qSet = new Set(qSeq)
  const qPhrase = qSeq.join(' ')

  let best: { doc: IndexedDoc; score: number; matchType: ChargeStatuteMatch['matchType'] } | null = null

  for (const doc of INDEX) {
    if (!doc.titleSeq.length) continue
    let score = 0
    let matchType: ChargeStatuteMatch['matchType'] | null = null
    const titlePhrase = doc.titleSeq.join(' ')

    if (titlePhrase === qPhrase) {
      score = 1400
      matchType = 'title-exact'
    } else {
      let aliasExact = false
      let aliasPhraseHit = false
      let aliasAllTokens = false
      let aliasCoverage = 0
      for (const seq of doc.aliasSeqs) {
        const aliasPhrase = seq.join(' ')
        if (!aliasPhrase) continue
        if (aliasPhrase === qPhrase) {
          aliasExact = true
          break
        }
        if (seq.length >= 2 && ` ${qPhrase} `.includes(` ${aliasPhrase} `)) aliasPhraseHit = true
        const aliasSet = new Set(seq)
        let matches = 0
        for (const token of qSet) if (aliasSet.has(token)) matches++
        const cov = matches / qSet.size
        if (cov > aliasCoverage) aliasCoverage = cov
        if (matches === qSet.size) aliasAllTokens = true
      }

      if (aliasExact) {
        score = 1200
        matchType = 'alias-exact'
      } else if (aliasPhraseHit) {
        score = 900 + Math.min(30, doc.aliasSeqs.length)
        matchType = 'alias-phrase'
      } else {
        const titleSet = new Set(doc.titleSeq)
        let titleMatches = 0
        for (const token of qSet) if (titleSet.has(token)) titleMatches++
        const titleCov = titleMatches / qSet.size
        const cov = Math.max(titleCov, aliasCoverage)
        if (qSet.size < 2 || cov < 0.6) continue
        // Conservative partial match: require strong coverage and prefer the
        // shortest official caption when several share the same words.
        score = cov * 500 + (titleCov === 1 ? 90 : 0) + (aliasAllTokens ? 110 : 0) - Math.min(40, doc.titleSeq.length * 1.5)
        if (score < 300) continue
        matchType = 'tokens'
      }
    }

    if (matchType && (!best || score > best.score)) best = { doc, score, matchType }
  }

  if (!best) return null
  // Exact title/alias matches are always accepted. Partial token matches need
  // a meaningful score so arbitrary free text is not turned into a charge.
  if (best.matchType === 'tokens' && best.score < 300) return null
  return {
    code: best.doc.code,
    citySection: best.doc.citySection,
    label: best.doc.label,
    title: best.doc.title,
    matchType: best.matchType,
    score: best.score,
  }
}

/** Append the matched statute/ordinance to one charge line when missing. */
export function enrichChargeLine(line: string): string {
  const trimmed = String(line ?? '').trim()
  if (!trimmed) return ''
  if (hasEmbeddedStatuteCode(trimmed)) return trimmed
  const match = matchChargeToStatute(trimmed)
  return match ? `${trimmed} (${match.label})` : trimmed
}

/** Enrich every non-empty charge line; unmatched text is left untouched. */
export function enrichChargesText(value: string | null | undefined): string {
  const raw = String(value ?? '')
  if (!raw.trim()) return ''
  return raw
    .split(/\r?\n/)
    .map((line) => enrichChargeLine(line))
    .filter(Boolean)
    .join('\n')
}

export function enrichCitationRecordCharges<T extends { infractions: string }>(record: T): T {
  const next = enrichChargesText(record.infractions)
  return next === record.infractions ? record : { ...record, infractions: next }
}
