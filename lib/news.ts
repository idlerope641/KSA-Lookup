export type NewsItem = {
  id: string
  date: string
  title: string
  summary: string
  ksa?: string[]
  severity?: 'info' | 'watch'
}

const KEY = 'ksa.news'
const SEEN = 'ksa.news.seen'

export function cached(): NewsItem[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

export function seenIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN) ?? '[]')
  } catch {
    return []
  }
}

export function markSeen(ids: string[]) {
  const merged = Array.from(new Set([...seenIds(), ...ids]))
  localStorage.setItem(SEEN, JSON.stringify(merged))
}

/** Bundled copy first, then anything newer when the network answers. */
export async function load(): Promise<NewsItem[]> {
  let base: NewsItem[] = cached()
  try {
    const res = await fetch(`./news.json?t=${Date.now()}`, { cache: 'no-store' })
    if (res.ok) {
      const doc = (await res.json()) as { items?: NewsItem[] }
      const incoming = (doc.items ?? []).filter((i) => i.id && i.title)
      const map = new Map([...base, ...incoming].map((i) => [i.id, i]))
      base = Array.from(map.values()).sort((a, b) => (a.date < b.date ? 1 : -1))
      localStorage.setItem(KEY, JSON.stringify(base))
    } else if (!base.length) {
      const res2 = await fetch('./news.json')
      if (res2.ok) base = (((await res2.json()) as { items?: NewsItem[] }).items ?? [])
    }
  } catch {
    /* offline: cached only */
  }
  return base
}

/** Statutory citations inside an item, so a search can bridge to the sheet. */
export function codesFor(item: NewsItem): string[] {
  return item.ksa?.length ? item.ksa : (item.summary.match(/\b\d{1,2}-\d{1,4}[a-z]?\b/g) ?? [])
}
