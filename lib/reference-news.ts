import raw from '../data/reference-news.json'
import type { NewsItem } from './news'

type ReferenceNewsFile = { generatedAt: string; items: NewsItem[] }

const data = raw as unknown as ReferenceNewsFile

export const referenceNews: NewsItem[] = Array.isArray(data.items) ? data.items : []
