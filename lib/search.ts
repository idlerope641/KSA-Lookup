import Fuse from 'fuse.js'
import type { Offense } from './types'
import data from '../data/offenses.json'

export const offenses = data as Offense[]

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

export function search(q: string, filter: string, favourites: string[]): Offense[] {
  const pool =
    filter === 'Favorites'
      ? offenses.filter((o) => favourites.includes(keyOf(o)))
      : filter === 'Traffic' || filter === 'Criminal'
        ? offenses.filter((o) => o.category === filter)
        : filter === 'City Ordinances'
          ? offenses.filter((o) => o.sub_category === 'Atchison City Ordinances')
          : offenses

  const term = q.trim()
  if (!term) return pool.slice(0, 60)

  const rel = (o: Offense) => `${o.ksa_code ?? ''} ${o.city_ordinance ?? ''} ${o.city_section ?? ''} ${o.title} ${o.aliases.join(' ')}`.toLowerCase()
  const tokens = term.toLowerCase().split(/\s+/).filter(Boolean)

  // Exact-ish substring first ("6667 194", "8-262"), then fuzzy per token.
  const direct = pool.filter((o) => tokens.every((t) => rel(o).includes(t)))
  const fuzzy: Offense[] = []
  for (const t of tokens) for (const hit of fuse.search(t)) if (!fuzzy.includes(hit.item)) fuzzy.push(hit.item)

  const merged = [...direct, ...fuzzy.filter((o) => !direct.includes(o))]
  return filter === 'All' || !pool.length ? merged : merged.filter((o) => pool.includes(o))
}

export const keyOf = (o: Offense) => `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`
