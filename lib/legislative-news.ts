import raw from '../data/legislative-news.json'
import type { NewsItem } from './news'

export type LegislativeNewsMeta = {
  generatedAt: string
  lastAttemptAt?: string
  status?: string
  errors?: Array<{ at?: string; message?: string }>
  source?: { name?: string; url?: string; api?: string; note?: string }
  biennium?: string
  counts?: { billsChecked?: number; governorActionsChecked?: number; items?: number; byStatus?: Record<string, number> }
}

type LegislativeNewsFile = LegislativeNewsMeta & { items?: NewsItem[] }

const data = raw as unknown as LegislativeNewsFile

export const legislativeNewsItems: NewsItem[] = Array.isArray(data.items) ? data.items : []
export const legislativeNewsMeta: LegislativeNewsMeta = {
  generatedAt: data.generatedAt,
  lastAttemptAt: data.lastAttemptAt,
  status: data.status,
  errors: data.errors ?? [],
  source: data.source,
  biennium: data.biennium,
  counts: data.counts,
}
