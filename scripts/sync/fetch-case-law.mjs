// Kansas case-law metadata refresh using accessible authoritative sources.
// The official Kansas Judicial Branch decisions page blocks automated access
// (Cloudflare HTTP 403), so this script preserves existing official metadata
// and enriches/extends it from the Free Law Project's CourtListener Published
// opinion search feed. CourtListener is a transparent legal-archive mirror,
// not an official Kansas government site; every entry links to its source and
// users are reminded to verify subsequent history on official Kansas records.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.join(ROOT, 'data', 'case-law.json')
const STATUS_OUT = path.join(ROOT, 'data', 'case-law-status.json')
const OFFICIAL_URL = 'https://kscourts.gov/Cases-Decisions/Decisions'
const FEED = 'https://www.courtlistener.com/feed/search/'
const TODAY = new Date().toISOString().slice(0, 10)

const QUERIES = [
  '',
  'search and seizure',
  'traffic stop',
  'probable cause',
  'reasonable suspicion',
  'criminal',
  'law enforcement',
  'arrest',
  'evidence',
]
const COURTS = [
  { id: 'kan', label: 'Supreme Court' },
  { id: 'kanctapp', label: 'Court of Appeals' },
]
const RELEVANT = /(?:^|\b)(State v\.|Kansas v\.|City of .+ v\.|criminal|crime|search|seizure|traffic|stop|arrest|evidence|Fourth Amendment|Fifth Amendment|Sixth Amendment|due process|constitutional|prosecut|sentenc|probable cause|reasonable suspicion|warrant|drug|DUI|DWI|firearm|weapon|theft|assault|battery|probation|parole|jury|speedy trial|confrontation|plea|guilty|K\.S\.A\.)/i

function decodeXml(s) {
  return String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;|&#x27;/g, "'").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&')
}
function clean(s, max = 3000) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}
function stripHtml(s) {
  return clean(decodeXml(String(s ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(?:p|div|li|h[1-6])>/gi, ' ').replace(/<[^>]+>/g, ' ')))
}
function parseFeed(xml, court) {
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => m[1])
  const out = []
  for (const e of entries) {
    const link = clean(decodeXml((e.match(/<link href="([^"]+)"/) ?? [])[1] ?? ''), 400)
    const idMatch = link.match(/\/opinion\/(\d+)\//)
    if (!idMatch) continue
    const opinionId = idMatch[1]
    const title = clean(decodeXml((e.match(/<title>([\s\S]*?)<\/title>/) ?? [])[1] ?? ''), 220)
    const published = clean((e.match(/<published>([^<]+)/) ?? [])[1] ?? '').slice(0, 10)
    const author = clean(decodeXml((e.match(/<author>\s*<name>([\s\S]*?)<\/name>/) ?? [])[1] ?? ''), 100)
    const summaryRaw = decodeXml((e.match(/<summary[^>]*>([\s\S]*?)<\/summary>/) ?? [])[1] ?? '')
    const summary = stripHtml(summaryRaw).replace(/\s*Original document\s*$/i, '').trim().slice(0, 1600)
    const docketRaw = (summary.match(/\bNo\.?\s*([0-9][0-9,\-]{2,})/) ?? [])[1] ?? ''
    const docket = docketRaw.replace(/,/g, '').trim()
    if (!title || !published) continue
    out.push({
      id: `cl-${opinionId}`,
      opinionId,
      docket,
      title,
      date: published,
      court: /Court of Appeals/i.test(author) ? 'Court of Appeals' : /Supreme Court/i.test(author) ? 'Supreme Court' : court.label,
      status: 'Published',
      statusBasis: 'CourtListener Published search filter',
      sourceUrl: link,
      officialLookupUrl: OFFICIAL_URL,
      sourcePublisher: 'Free Law Project — CourtListener mirror',
      sourceKind: 'courtlistener-feed',
      summaryExcerpt: summary,
      statutes: extractStatutes(summary),
      historyNote: 'Subsequent history is not automatically verified. Check official Kansas appellate records before relying on this decision; an opinion may have been modified, reheard, or overturned.',
    })
  }
  return out
}
function extractStatutes(text) {
  const set = new Set()
  const re = /K\.S\.A\.\s*(?:\d{4}\s+Supp\.\s*)?(\d{1,3}-[0-9A-Za-z]+(?:-\d+[a-z]?)?)/g
  let m
  while ((m = re.exec(text))) if (Number(m[1].split('-')[0]) <= 150) set.add(m[1])
  return [...set].slice(0, 12)
}
function relevantText(c) {
  return `${c.title} ${c.summaryExcerpt ?? ''} ${c.court}`
}

async function fetchFeed(courtId, query) {
  const params = new URLSearchParams({ q: query, type: 'o', order_by: 'dateFiled desc', court: courtId, stat_Published: 'Published' })
  return await fetchWithTimeout(`${FEED}?${params.toString()}`, { timeoutMs: 30000, retries: 2 })
}

async function checkOfficial() {
  try {
    const res = await fetch(OFFICIAL_URL, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; KSA-Lookup/1.0 legislative sync)' } })
    return { ok: res.ok, status: res.status, checkedAt: new Date().toISOString(), url: OFFICIAL_URL }
  } catch (err) {
    return { ok: false, status: 0, error: clean(err?.message ?? err, 200), checkedAt: new Date().toISOString(), url: OFFICIAL_URL }
  }
}

function previous() {
  try { return existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null } catch { return null }
}

async function main() {
  const now = new Date().toISOString()
  const prev = previous()
  const prevCases = Array.isArray(prev?.cases) ? prev.cases : []
  const official = await checkOfficial()
  const fetched = []
  const errors = []
  let requests = 0
  for (const court of COURTS) {
    for (const q of QUERIES) {
      try {
        const xml = await fetchFeed(court.id, q)
        fetched.push(...parseFeed(xml, court))
        requests++
      } catch (err) {
        errors.push({ court: court.id, query: q, message: clean(err?.message ?? err, 240) })
      }
      await new Promise((r) => setTimeout(r, 180))
    }
  }
  if (!fetched.length) {
    // Preserve existing data and report failure; do not replace with partial data.
    if (prevCases.length) {
      const status = { schema: 1, lastAttemptAt: now, lastSuccessAt: prev?.generatedAt ?? null, status: 'stale', officialSource: official, mirrorSource: { name: 'CourtListener Published opinion search feed', ok: false, url: FEED, requests, errors }, counts: prev.counts, note: 'CourtListener refresh failed; previously verified metadata preserved.' }
      writeFileSync(STATUS_OUT, JSON.stringify(status, null, 1) + '\n')
      console.warn(`case-law refresh failed; preserving ${prevCases.length} verified case records: ${errors.slice(0, 2).map((e) => e.message).join('; ')}`)
    } else {
      const status = { schema: 1, lastAttemptAt: now, lastSuccessAt: null, status: 'failed', officialSource: official, mirrorSource: { name: 'CourtListener Published opinion search feed', ok: false, url: FEED, requests, errors } }
      writeFileSync(STATUS_OUT, JSON.stringify(status, null, 1) + '\n')
      console.error(`case-law refresh failed with no prior data: ${errors.slice(0, 3).map((e) => e.message).join('; ')}`)
      process.exitCode = 1
    }
    return
  }
  const normTitle = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  const caseKeys = (c) => {
    const keys = []
    if (c.docket) keys.push(`docket:${c.docket}`)
    keys.push(`title:${normTitle(c.title)}|${c.date}|${c.court}`)
    return keys
  }
  const matchesCase = (a, b) => caseKeys(a).some((k) => caseKeys(b).includes(k)) || a.id === b.id
  const byKey = new Map()
  for (const c of fetched) {
    const key = `cl:${c.opinionId}`
    const prior = byKey.get(key)
    if (!prior) { byKey.set(key, c); continue }
    // Prefer the copy that exposed a docket or a longer official excerpt.
    byKey.set(key, {
      ...prior,
      docket: prior.docket || c.docket || '',
      summaryExcerpt: (c.summaryExcerpt || '').length > (prior.summaryExcerpt || '').length ? c.summaryExcerpt : prior.summaryExcerpt,
      statutes: (prior.statutes?.length ? prior.statutes : c.statutes) || [],
    })
  }
  const merged = prevCases.map((c) => ({ ...c }))
  let added = 0
  let enriched = 0
  // Merge fetched mirror entries into existing official records by docket or id.
  for (const c of byKey.values()) {
    const idx = merged.findIndex((p) => matchesCase(p, c))
    if (idx >= 0) {
      const existing = merged[idx]
      merged[idx] = {
        ...existing,
        docket: existing.docket || c.docket || '',
        courtListenerId: c.opinionId,
        courtListenerUrl: c.sourceUrl,
        summaryExcerpt: existing.summaryExcerpt || c.summaryExcerpt || '',
        summaryBasis: c.summaryExcerpt ? 'Official opinion excerpt from CourtListener search feed; not an interpretation generated by KSA Lookup.' : existing.summaryBasis,
        statutes: (existing.statutes?.length ? existing.statutes : c.statutes) || [],
        sourceKind: existing.sourceKind || 'official-manual-snapshot',
        historyNote: existing.historyNote || c.historyNote,
      }
      enriched++
    }
  }
  // Add recent law-enforcement-relevant decisions not already present, capped
  // to a useful, reviewable set. Existing records are never removed.
  const fresh = [...byKey.values()]
    .filter((c) => RELEVANT.test(relevantText(c)))
    .filter((c) => !merged.some((p) => matchesCase(p, c)))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 36)
  for (const c of fresh) {
    merged.push(c)
    added++
  }
  merged.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  const counts = {
    cases: merged.length,
    supreme: merged.filter((c) => c.court === 'Supreme Court').length,
    appeals: merged.filter((c) => c.court === 'Court of Appeals').length,
    lawEnforcementRelevant: merged.filter((c) => RELEVANT.test(relevantText(c))).length,
    officialMetadataRecords: merged.filter((c) => /official-supplied|official-manual-snapshot/.test(c.sourceKind || '') || /kscourts\.gov/.test(c.sourceUrl || '')).length,
    mirrorAdded: added,
    updatedThisRun: enriched,
  }
  const dataset = {
    schema: 1,
    generatedAt: now,
    lastAttemptAt: now,
    status: 'ok',
    source: {
      name: 'Kansas Judicial Branch — Published Decisions (official metadata snapshot) + Free Law Project CourtListener Published opinion feed',
      publisher: 'Kansas Judicial Branch; Free Law Project (CourtListener mirror)',
      url: OFFICIAL_URL,
      mirrorUrl: FEED,
      note: 'Official Kansas Judicial Branch metadata is preserved. The official decisions page blocks automated Node sync (Cloudflare HTTP 403); recent law-enforcement-relevant published opinions are discovered through the CourtListener mirror feed. Summary excerpts are official opinion text excerpts, not holdings generated by KSA Lookup. Verify subsequent history and current controlling status with official Kansas appellate records before relying on any decision.',
    },
    officialSource: official,
    mirrorSource: { name: 'CourtListener Published opinion search feed', url: FEED, ok: true, requests, errors, queries: QUERIES, courts: COURTS.map((c) => c.id) },
    counts,
    cases: merged,
  }
  writeFileSync(OUT, JSON.stringify(dataset, null, 1) + '\n')
  writeFileSync(STATUS_OUT, JSON.stringify({ schema: 1, lastAttemptAt: now, lastSuccessAt: now, status: 'ok', officialSource: official, mirrorSource: dataset.mirrorSource, counts }, null, 1) + '\n')
  console.log(`case-law saved: ${merged.length} cases (${counts.supreme} Supreme, ${counts.appeals} Appeals), added ${added}, enriched ${enriched}; official source ok=${official.ok} status=${official.status}`)
}

if (process.argv[1] && process.argv[1].endsWith('fetch-case-law.mjs')) {
  await main()
}
