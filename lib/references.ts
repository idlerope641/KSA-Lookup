import raw from '../data/references.json'
import type { Offense } from './types'

type ReferenceData = {
  schema: number
  generatedAt: string
  counts: { total: number; karEffective: number; kdwpChunks: number; kdwpDocuments: number }
  references: Offense[]
}

const data = raw as unknown as ReferenceData

export const legalReferences: Offense[] = data.references

export const legalReferenceCounts = data.counts

export function isLegalReference(o: Offense): boolean {
  return !!o.reference_type
}

export const legalReferenceKey = (o: Pick<Offense, 'reference_id'>): string => `ref|${o.reference_id ?? ''}`

export function isReferenceQuery(q: string): boolean {
  return /\b(?:hunt(?:ing)?|fish(?:ing)?|boating?|wildlife|deer|turkey|elk|antelope|quail|pheasant|prairie chicken|rabbit|squirrel|furbear\w*|furharvest\w*|trapping|season|bag limit|creel|possession limit|license|permit|k\.?\s*a\.?\s*r|kar|regulation|administrative|kdwp|kansas department of wildlife)\b/i.test(q) || /\b115-\d+[a-z]?-\d+[a-z]?\b/.test(q)
}
