// Fetch the official KDWP Hunting & Furharvesting, Fishing, and Boating
// Regulations Summaries linked from the KDWP Regulations & Statutes page.
// Extracts their full text and stores it as legal-reference documents with
// source URLs and SHA-256 hashes. Only writes after every linked summary PDF
// downloads and extracts successfully.
import { createHash } from 'node:crypto'
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'
import { extractPdfText } from './pdftotext.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const LANDING = 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes'
const HTML_HEADERS = { 'user-agent': 'KSA-Lookup/1.0 (KDWP reference sync)' }

function clean(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}

function kindFor(title) {
  if (/hunting|furharvest/i.test(title)) return 'hunting'
  if (/fishing/i.test(title)) return 'fishing'
  if (/boating/i.test(title)) return 'boating'
  return 'other'
}

async function main() {
  const html = await fetchWithTimeout(LANDING, { timeoutMs: 25000, retries: 2, headers: HTML_HEADERS })
  const docs = []
  const seen = new Set()
  const re = /<a[^>]+href="([^"]*showpublisheddocument[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi
  let m
  while ((m = re.exec(html))) {
    const href = m[1].startsWith('http') ? m[1] : new URL(m[1], LANDING).href
    const title = clean(m[2])
    if (!title || !/regulations summary/i.test(title)) continue
    const key = href.replace(/^https?:\/\/(www\.)?/, '')
    if (seen.has(key)) continue
    seen.add(key)
    docs.push({ title, url: href, kind: kindFor(title) })
  }
  console.log(`KDWP landing page: ${docs.length} regulation summary PDFs`)
  if (!docs.length) throw new Error('no KDWP regulation summary links found')

  const output = []
  for (const doc of docs) {
    console.log(`  fetching ${doc.kind}: ${doc.title}`)
    const bytes = await fetchWithTimeout(doc.url, { type: 'bytes', timeoutMs: 45000, retries: 2, headers: HTML_HEADERS })
    const hash = createHash('sha256').update(bytes).digest('hex')
    const text = (await extractPdfText(bytes)).replace(/\r/g, '').trim()
    if (text.length < 5000) throw new Error(`extracted text too short for ${doc.title} (${text.length})`)
    const fetchedAt = new Date().toISOString()
    output.push({
      id: `kdwp-${doc.kind}`,
      kind: doc.kind,
      title: doc.title,
      publisher: 'Kansas Department of Wildlife and Parks',
      sourceUrl: LANDING,
      documentUrl: doc.url,
      contentHashSha256: hash,
      bytes: bytes.length,
      textLength: text.length,
      text,
      fetchedAt,
      contentUpdatedAt: null,
      freshnessNote: `Official KDWP regulation summary PDF snapshot fetched ${fetchedAt.slice(0, 10)}; seasons, limits and emergency closures can change—verify ksoutdoors.gov before enforcement.`,
    })
  }

  const dataset = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: {
      name: 'Kansas Department of Wildlife and Parks Regulations Summaries',
      publisher: 'Kansas Department of Wildlife and Parks',
      url: LANDING,
      note: 'Official KDWP regulation summaries are legal references, not offenses. Check season dates and current notices before enforcement.',
    },
    counts: { documents: output.length, characters: output.reduce((n, d) => n + d.textLength, 0) },
    documents: output.sort((a, b) => a.kind.localeCompare(b.kind)),
  }
  mkdirSync(P('data'), { recursive: true })
  writeFileSync(P('data/kdwp.json'), JSON.stringify(dataset) + '\n')
  writeFileSync(P('data/kdwp-status.json'), JSON.stringify({
    generatedAt: dataset.generatedAt,
    counts: dataset.counts,
    documents: output.map((d) => ({ id: d.id, kind: d.kind, title: d.title, bytes: d.bytes, textLength: d.textLength, hash: d.contentHashSha256 })),
    failures: 0,
    source: dataset.source,
  }, null, 1) + '\n')
  console.log(`KDWP saved: ${output.length} documents, ${dataset.counts.characters} characters`)
}

main().catch((err) => { console.error('KDWP sync crashed:', err?.message ?? err); process.exit(1) })
