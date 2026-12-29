// Snapshot of the conventional search engine before Smart Lookup, kept for
// benchmark comparison only. Mirrors lib/search.ts behaviour at commit
// 3949597 (pre-smart-lookup).
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import Fuse from 'fuse.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'))
const data = read('data/offenses.json')
const discovered = read('data/discovered.json')

export const offenses = [...data, ...discovered]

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
  ],
})

const SYNS = {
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
  slow: ['minimum speed', 'impede', 'impeding', 'blocking', 'too slow'],
  driving: ['drive', 'driving'],
  drive: ['driving'],
}

const STOP = new Set(['in', 'on', 'at', 'the', 'a', 'an', 'of', 'for', 'to', 'with', 'no', 'too', 'very', 'much', 'so', 'just', 'how', 'do', 'does', 'did', 'is', 'are', 'was', 'were', 'be', 'been'])
const stem = (w) => w.replace(/(ing|edly|ies|ied|es|ed|ly|s|e)$/, '')
const expand = (t) => {
  const s = stem(t)
  const out = new Set([t, s])
  for (const k of [t, s]) for (const v of SYNS[k] ?? []) {
    out.add(v)
    out.add(stem(v))
  }
  return [...out]
}

const loose = new Fuse(offenses, {
  includeScore: true,
  threshold: 0.62,
  ignoreLocation: true,
  minMatchCharLength: 3,
  keys: [
    { name: 'title', weight: 0.5 },
    { name: 'aliases', weight: 0.4 },
    { name: 'ksa_code', weight: 0.3 },
  ],
})

export const keyOf = (o) => `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`

export function search(q, filter = 'All', favorites = []) {
  const pool =
    filter === 'Favorites'
      ? offenses.filter((o) => favorites.includes(keyOf(o)))
      : filter === 'Traffic' || filter === 'Criminal'
        ? offenses.filter((o) => o.category === filter)
        : filter === 'City Ordinances'
          ? offenses.filter((o) => o.sub_category === 'Atchison City Ordinances')
          : offenses

  const term = q.trim()
  if (!term) return pool.slice(0, 20)

  const rel = (o) => `${o.ksa_code ?? ''} ${o.city_ordinance ?? ''} ${o.city_section ?? ''} ${o.title} ${o.aliases.join(' ')}`.toLowerCase()
  const tokens = term
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t && !STOP.has(t))
    .map(expand)

  const score = (o) => {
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
  const direct = pool
    .filter((o) => tokens.every((group) => group.some((t) => rel(o).includes(t))))
    .sort((a, b) => score(b) - score(a))
  const fuzzy = []
  for (const group of tokens)
    for (const t of group)
      for (const hit of fuse.search(t)) if (!fuzzy.includes(hit.item)) fuzzy.push(hit.item)

  const merged = [...direct, ...fuzzy.filter((o) => !direct.includes(o))]

  if (!merged.length && tokens.length) {
    const seen = new Set()
    for (const group of tokens)
      for (const t of group)
        for (const hit of loose.search(t)) {
          const k = keyOf(hit.item)
          if (!seen.has(k)) {
            seen.add(k)
            merged.push(hit.item)
          }
        }
  }

  return filter === 'All' || !pool.length ? merged : merged.filter((o) => pool.includes(o))
}

export function suggestions(q, limit = 3) {
  if (q.trim().length < 3) return []
  const s = q.trim().toLowerCase()
  const base = loose.search(s)
  if (base.length) return base.slice(0, limit).map((h) => h.item)
  const found = []
  for (const w of s.split(/\s+/).filter(Boolean).map(stem)) for (const h of loose.search(w)) if (!found.includes(h.item)) found.push(h.item)
  return found.slice(0, limit)
}
