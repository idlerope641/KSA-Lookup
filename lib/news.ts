export type NewsItem = {
  id: string
  date: string
  title: string
  summary: string
  ksa?: string[]
  severity?: 'info' | 'watch'
  sourceUrl?: string
  status?: string
}

const KEY = 'ksa.news'
const SEEN = 'ksa.news.seen'
const HIDDEN = 'ksa.news.hidden'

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

export function hiddenIds(): string[] {
  try {
    return JSON.parse(localStorage.getItem(HIDDEN) ?? '[]')
  } catch {
    return []
  }
}

export function hide(id: string) {
  localStorage.setItem(HIDDEN, JSON.stringify(Array.from(new Set([...hiddenIds(), id]))))
  try {
    localStorage.setItem(KEY, JSON.stringify(cached().filter((i) => i.id !== id)))
  } catch {}
}

/** "3 days ago", so an old item cannot pass for new. */
export function ago(date: string): string {
  const days = Math.floor((Date.now() - new Date(date + 'T12:00:00').getTime()) / 86400000)
  if (Number.isNaN(days)) return date
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  const months = Math.round(days / 30)
  return months <= 1 ? 'a month ago' : `${months} months ago`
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
