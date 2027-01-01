import Fuse from 'fuse.js'
import type { Offense } from './types'
import data from '../data/offenses.json'
import discovered from '../data/discovered.json'
import stateLaws from '../data/state-laws.json'
import statutesRaw from '../data/statutes.json'
import { legalReferences, isReferenceQuery } from './references'

export { legalReferences }
export const offenseCards = [...(data as Offense[]), ...(discovered as Offense[]), ...(stateLaws as Offense[])]
const representedStatuteCodes = new Set(offenseCards.map((o) => o.ksa_code).filter(Boolean))
const officialOnlyStatutes: Offense[] = Object.entries(statutesRaw as Record<string, { title?: string }>)
  .filter(([code]) => !representedStatuteCodes.has(code))
  .map(([code, s]) => {
    const title = s.title || code
    const chapter = code.toLowerCase().split('-')[0]
    return {
      ksa_code: code, city_ordinance: null, city_section: null, title, aliases: [],
      category: chapter === '8' || chapter === '40' ? 'Traffic' : 'Criminal', sub_category: 'Official statute',
      fine: 'State law', court_cost: '', no_court_cost: true, state_law: true, offense_type: '?', elements: [],
      quick_notes: `K.S.A. ${code}. Official statute text available; no curated local offense mapping.`,
    } as Offense
  })
export const offenses = [...offenseCards, ...officialOnlyStatutes, ...legalReferences]

export const fuse = new Fuse(offenses, {
  includeScore: true,
  threshold: 0.34,
  ignoreLocation: true,
  minMatchCharLength: 2,
  keys: [
    { name: 'ksa_code', weight: 0.4 },
    { name: 'city_section', weight: 0.35 },
    { name: 'aliases', weight: 0.3 },
    { name: 'title', weight: 0.2 },
    { name: 'sub_category', weight: 0.08 },
    { name: 'elements', weight: 0.05 },
    { name: 'reference_citation', weight: 0.35 },
    { name: 'reference_heading', weight: 0.2 },
    { name: 'reference_text', weight: 0.25 },
  ],
})

// Street words for the same thing. A person says "illegal parking"; the sheet
// says "improper parking". Both have to land.
const SYNS: Record<string, string[]> = {
  illegal: ['improper', 'unlawful', 'prohibited'],
  improper: ['illegal', 'unlawful', 'wrong'],
  unlawful: ['illegal', 'improper'],
  parking: ['park', 'parked', 'standing', 'stopping'],
  parked: ['parking'],
  tag: ['plate', 'registration', 'tags'],
  plate: ['tag', 'registration'],
  license: ['licence', 'dl', 'drivers'],
  insurance: ['insured', 'coverage', 'uninsured'],
  speeding: ['speed', 'fast', 'over'],
  speed: ['speeding', 'fast'],
  dui: ['dwi', 'drunk', 'impaired'],
  dwi: ['dui', 'drunk', 'impaired'],
  dws: ['suspended', 'revoked'],
  suspended: ['dws', 'revoked'],
  light: ['lamp', 'lights', 'headlight', 'headlamp'],
  lamp: ['light'],
  belt: ['seatbelt', 'restraint'],
  seatbelt: ['belt', 'restraint'],
  wreck: ['accident', 'collision', 'crash'],
  crash: ['accident', 'wreck'],
  fight: ['battery', 'disorderly'],
  steal: ['theft', 'stole', 'shoplifting'],
  theft: ['steal', 'stole', 'shoplifting'],
  weed: ['marijuana', 'thc', 'pot'],
  meth: ['methamphetamine', 'cocaine'],
  // slow driving: the sheet says "minimum speed", officers say "too slow".
  slow: ['minimum speed', 'impede', 'impeding', 'blocking', 'too slow'],
  driving: ['drive', 'driving'],
  drive: ['driving'],
}

// Function words that must not sink a whole phrase. "driving too slow" has to
// match on "driving" and "slow", not die on "too".
const STOP = new Set(['in', 'on', 'at', 'the', 'a', 'an', 'of', 'for', 'to', 'with', 'no', 'too', 'very', 'much', 'so', 'just', 'how', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be', 'been'])

// Very light stemmer: "driving" and "drive" both become "driv", so a phrase
// typed loosely still matches the sheet's wording.
const stem = (w: string) => w.replace(/(ing|edly|ies|ied|es|ed|ly|s|e)$/, '')

const expand = (t: string) => {
  const s = stem(t)
  const out = new Set<string>([t, s])
  for (const k of [t, s]) for (const v of SYNS[k] ?? []) {
    out.add(v)
    out.add(stem(v))
  }
  return [...out]
}

// Looser second pass: finds near matches and powers the "did you mean" list.
const loose = new Fuse(offenses, {
  includeScore: true,
  threshold: 0.62,
  ignoreLocation: true,
  minMatchCharLength: 3,
  keys: [
    { name: 'title', weight: 0.5 },
    { name: 'aliases', weight: 0.4 },
    { name: 'ksa_code', weight: 0.3 },
    { name: 'reference_citation', weight: 0.4 },
    { name: 'reference_heading', weight: 0.3 },
  ],
})

export function search(q: string, filter: string, favorites: string[]): Offense[] {
  const pool =
    filter === 'K.A.R.' || filter === 'KDWP' || filter === 'Case Law' || filter === 'Federal'
      ? offenses.filter((o) => o.reference_type === ({ 'K.A.R.': 'kar', KDWP: 'kdwp', 'Case Law': 'case_law', Federal: 'federal' } as Record<string, string>)[filter])
      : filter === 'Favorites'
      ? offenses.filter((o) => favorites.includes(keyOf(o)))
      : filter === 'Traffic' || filter === 'Criminal'
        ? offenses.filter((o) => o.category === filter)
        : filter === 'City Ordinances'
          ? offenses.filter((o) => o.sub_category === 'Atchison City Ordinances')
          : offenses

  const term = q.trim()
  const searchPool = ['K.A.R.', 'KDWP', 'Case Law', 'Federal', 'Favorites'].includes(filter) || isReferenceQuery(term) ? pool : pool.filter((o) => !o.reference_type)
  if (!term) return searchPool.slice(0, 20)

  // Exact statute citation fast path (also the offline/no-worker fallback):
  // "8-1567", "KSA 8-1528", "K.S.A. 8-15,110", "8-1567(a)(1)".
  const cite = term.match(/^(?:k\.?\s*s\.?\s*a\.?\s*)?(\d+\s*[-–—]\s*\d[\d,]*(?:\([a-z0-9]+\))*)\s*\.?$/i)
  if (cite) {
    const want = cite[1]
      .toLowerCase()
      .replace(/\s*[-–—]\s*/, '-')
      .replace(/\([a-z0-9]+\)/gi, '')
      .replace(/,/g, '')
    const exact = searchPool.filter((o) => (o.ksa_code ?? '').toLowerCase().replace(/,/g, '') === want)
    if (exact.length) return exact
    // Incremental partial statute number ("8-17" -> 8-1703, 8-1704, ...).
    if (/^\d{1,3}[a-z]?-\d/.test(want)) {
      const prefixMatches = searchPool
        .filter((o) => (o.ksa_code ?? '').toLowerCase().replace(/,/g, '').startsWith(want))
        .sort((a, b) => String(a.ksa_code ?? '').localeCompare(String(b.ksa_code ?? ''), undefined, { numeric: true }))
      if (prefixMatches.length) return prefixMatches
    }
  }

  // Published case-law docket fast path: "128942" / "No. 128942".
  const caseNo = term.match(/^(?:no\.?\s*)?(\d{4,6})\s*\.?$/i)
  if (caseNo) {
    const exactCase = searchPool.filter((o) => o.reference_type === 'case_law' && o.reference_id === `case:${caseNo[1]}`)
    if (exactCase.length) return exactCase
  }

  // Administrative regulation citation fast path: "115-25-9" / "K.A.R. 115-25-9".
  const kar = term.match(/^(?:k\.?\s*a\.?\s*r\.?\s*)?(115-\d+[a-z]?-\d+[a-z]?)\s*\.?$/i)
  if (kar) {
    const exactRef = searchPool.filter((o) => o.reference_type === 'kar' && String(o.reference_id ?? '').toLowerCase() === `kar:${kar[1].toLowerCase()}`)
    if (exactRef.length) return exactRef
  }
  // Incremental partial K.A.R. number ("115-30" -> 115-30-1 ... 115-30-13).
  const karPrefix = term.match(/^(?:k\.?\s*a\.?\s*r\.?\s*)?(\d{1,3}-\d{1,3}(?:-\d{1,4})?)\s*\.?$/i)
  if (karPrefix) {
    const want = `kar:${karPrefix[1].toLowerCase()}`
    const refMatches = searchPool
      .filter((o) => o.reference_type === 'kar' && String(o.reference_id ?? '').toLowerCase().startsWith(want))
      .sort((a, b) => String(a.reference_citation ?? '').localeCompare(String(b.reference_citation ?? ''), undefined, { numeric: true }))
    if (refMatches.length) return refMatches
  }

  const rel = (o: Offense) => `${o.ksa_code ?? ''} ${o.city_ordinance ?? ''} ${o.city_section ?? ''} ${o.title} ${o.reference_citation ?? ''} ${o.reference_heading ?? ''} ${o.reference_text ?? ''} ${o.aliases.join(' ')}`.toLowerCase()
  const tokens = term
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .map(expand)

  // Exact-ish substring first ("6667 194", "8-262"), then fuzzy per token.
  const score = (o: Offense) => {
    const title = o.title.toLowerCase()
    const al = o.aliases.join(' ').toLowerCase()
    let n = 0
    for (const group of tokens) {
      if (group.some((t) => title.includes(t))) n += 3
      else if (group.some((t) => al.includes(t))) n += 2
      else if (group.some((t) => rel(o).includes(t))) n += 1
    }
    return n
  }
  const direct = searchPool
    .filter((o) => tokens.every((group) => group.some((t) => rel(o).includes(t))))
    .sort((a, b) => score(b) - score(a))
  const fuzzy: Offense[] = []
  for (const group of tokens)
    for (const t of group)
      for (const hit of fuse.search(t)) if (!fuzzy.includes(hit.item)) fuzzy.push(hit.item)

  const merged = [...direct, ...fuzzy.filter((o) => !direct.includes(o))]

  // Never hand back an empty list for a real query: fall back to near matches
  // so "driving too slow" (or a mis-typed number) still surfaces something.
  if (!merged.length && tokens.length) {
    const seen = new Set<string>()
    for (const group of tokens)
      for (const t of group)
        for (const hit of loose.search(t)) {
          const k = keyOf(hit.item)
          if (!seen.has(k)) { seen.add(k); merged.push(hit.item) }
        }
  }

  // Category/favorites filters must never fall back to the entire offense pool
  // (the fuzzy fallback is only intended for All/search-reference pools).
  return filter === 'All' ? merged : merged.filter((o) => searchPool.includes(o))
}

export function suggestions(q: string, limit = 3): Offense[] {
  if (q.trim().length < 3) return []
  const s = q.trim().toLowerCase()
  const base = loose.search(s)
  if (base.length) return base.slice(0, limit).map((h) => h.item)
  // Last resort: search each stemmed word, so a single odd word still gets a pick.
  const found: Offense[] = []
  for (const w of s.split(/\s+/).filter(Boolean).map(stem)) for (const h of loose.search(w)) if (!found.includes(h.item)) found.push(h.item)
  return found.slice(0, limit)
}

export const keyOf = (o: Offense) => o.reference_id ? `ref|${o.reference_id}` : `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`
