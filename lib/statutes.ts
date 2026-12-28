import statutes from '../data/statutes.json'
import syncStatus from '../data/sync-status.json'
import legislative from '../data/legislative.json'
import type { NewsItem } from './news'

export type Statute = {
  code: string
  title: string
  text: string
  history: string
  repealed: boolean
  effective: string | null
  effectiveDate?: string | null
  effectiveCertain?: boolean
  warningUntil?: string | null
  upcoming?: boolean
  notes?: string[]
  sourceUrl: string
}

export const statutesByCode = statutes as Record<string, Statute>

export const sync = syncStatus as {
  lastSyncedAt: string
  tracked: number
  fetched: number
  amended: string[]
  repealed: string[]
  errors: { code: string; reason: string }[]
}

export const legislativeItems = (legislative as { updated?: string; items?: NewsItem[] }).items ?? []

export function statuteFor(code: string | null | undefined): Statute | undefined {
  if (!code) return undefined
  return statutesByCode[code]
}

export function lastSyncedLabel(): string {
  const t = sync.lastSyncedAt
  if (!t) return 'never'
  const d = new Date(t)
  return isNaN(d.getTime()) ? t : d.toISOString().slice(0, 10) + ' ' + d.toISOString().slice(11, 16) + ' UTC'
}
