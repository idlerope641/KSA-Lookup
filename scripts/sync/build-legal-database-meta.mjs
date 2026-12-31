// Build verified Legal Database metadata for the Settings UI:
// all 89 official KSA chapters (titles fetched from ksrevisor.gov chapter
// indexes) and all 117 published KAR agencies from the full KAR dataset.
// Usage: node scripts/sync/build-legal-database-meta.mjs [--force]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const OUT = P('data/legal-database.json')
const FORCE = process.argv.includes('--force')

function decodeEntities(s) {
  return String(s ?? '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&mdash;|&#8212;/gi, '—')
    .replace(/&ndash;|&#8211;/gi, '–')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim()
}

function titleCase(value) {
  const small = new Set(['and', 'or', 'of', 'the', 'a', 'an', 'for', 'in', 'on', 'to', 'by', 'at', 'as', 'with', 'from'])
  const s = decodeEntities(value).replace(/[.;]+$/, '').trim()
  if (!s) return ''
  return s.toLowerCase().split(' ').map((word, i) => {
    if (!word) return word
    if (i > 0 && small.has(word)) return word
    return word.replace(/^([^a-z0-9]*)([a-z])/, (_, pre, ch) => pre + ch.toUpperCase())
  }).join(' ').replace(/\bk\.s\.a\.?\b/gi, 'K.S.A.').replace(/\bus\b/g, 'U.S.')
}

async function fetchChapterTitle(chapter) {
  const url = `https://www.ksrevisor.gov/statutes/ksa_ch${chapter}.html`
  const html = await fetchWithTimeout(url, { timeoutMs: 25000, retries: 2 })
  const titleTag = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  const clean = decodeEntities(titleTag.replace(/<[^>]+>/g, ''))
  const m = clean.match(/^Chapter\s+([A-Za-z0-9-]+)\s*[.—–-]\s*(.*)$/i)
  const official = m ? m[2].trim().replace(/^[.—–\-\s]+/, '') : ''
  if (!official) throw new Error(`no official chapter title parsed: ${clean.slice(0, 120)}`)
  return { number: chapter, officialTitle: official, title: titleCase(official), sourceUrl: url }
}

function compareChapter(a, b) {
  const an = Number.parseInt(String(a).replace(/[^0-9].*$/, ''), 10)
  const bn = Number.parseInt(String(b).replace(/[^0-9].*$/, ''), 10)
  return an - bn || String(a).localeCompare(String(b))
}

async function main() {
  const ksaCov = JSON.parse(readFileSync(P('data/ksa-full/coverage.json'), 'utf8'))
  const chapterIds = Object.keys(ksaCov.chapters ?? {}).sort(compareChapter)
  if (chapterIds.length !== 89) throw new Error(`expected 89 KSA chapters, found ${chapterIds.length}`)
  const cached = !FORCE && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  const cachedByNumber = new Map((cached?.chapters ?? []).map((c) => [c.id, c]))
  const chapters = []
  let cursor = 0
  const fetched = []
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (true) {
      const i = cursor++
      if (i >= chapterIds.length) break
      const id = chapterIds[i]
      const info = ksaCov.chapters[id] ?? {}
      let meta = cachedByNumber.get(id)
      if (!meta || !meta.title || !meta.officialTitle || meta.sourceUrl !== `https://www.ksrevisor.gov/statutes/ksa_ch${id}.html`) {
        try { meta = await fetchChapterTitle(id); fetched.push(id) } catch (err) { console.error(`chapter ${id} title fetch failed:`, err?.message ?? err); throw err }
      }
      chapters.push({
        id,
        officialTitle: meta.officialTitle,
        title: meta.title,
        sourceUrl: meta.sourceUrl,
        sections: info.fetched ?? 0,
        active: info.active ?? info.verifiedActive ?? 0,
        repealed: info.repealed ?? 0,
        inactive: (info.fetched ?? 0) - (info.active ?? 0),
        bytes: info.bytes ?? 0,
      })
    }
  }))
  chapters.sort((a, b) => compareChapter(a.id, b.id))

  const karCov = JSON.parse(readFileSync(P('data/kar-full/coverage.json'), 'utf8'))
  const agencies = Object.values(karCov.agencies ?? {}).map((a) => ({
    id: String(a.id),
    name: a.name,
    policies: a.policies ?? 0,
    effective: a.effective ?? 0,
    inactive: (a.policies ?? 0) - (a.effective ?? 0),
    bytes: a.bytes ?? 0,
  })).sort((a, b) => Number.parseInt(a.id, 10) - Number.parseInt(b.id, 10) || a.id.localeCompare(b.id))
  if (agencies.length !== 117) throw new Error(`expected 117 KAR agencies, found ${agencies.length}`)

  const dataset = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: {
      ksa: 'Kansas Office of the Revisor of Statutes chapter indexes (ksrevisor.gov/statutes/ksa_chNN.html)',
      kar: 'Kansas Secretary of State public policy library (rules.ks.gov), all published agencies',
    },
    chapters,
    agencies,
  }
  const text = JSON.stringify(dataset, null, 1) + '\n'
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== text) writeFileSync(OUT, text)
  console.log(`legal database metadata: ${chapters.length} KSA chapters (${fetched.length} titles refreshed), ${agencies.length} KAR agencies`)
}

main().catch((err) => { console.error('legal database metadata failed:', err?.stack ?? err); process.exit(1) })
