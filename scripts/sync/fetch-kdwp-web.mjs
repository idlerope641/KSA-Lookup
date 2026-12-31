// Fetch current KDWP web regulation/season/license pages in addition to the
// official summary PDFs, preserving earlier verified PDF documents.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...p) => path.join(ROOT, ...p)
const pages = [
  ['kdwp-web-regulations', 'hunting-web', 'KDWP Regulations & Statutes', 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes'],
  ['kdwp-web-fishing-regs', 'fishing-web', 'KDWP Fishing Regulations', 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes/fishing-regulations'],
  ['kdwp-web-when-fish', 'fishing-web', 'KDWP Fishing Seasons — When to Fish', 'https://ksoutdoors.gov/outdoor-activities/fishing-in-kansas/when-to-fish'],
  ['kdwp-web-when-hunt', 'hunting-web', 'KDWP Hunting & Furharvesting Seasons — When to Hunt', 'https://ksoutdoors.gov/outdoor-activities/hunting-in-kansas/when-to-hunt'],
  ['kdwp-web-hunting-licenses', 'hunting-web', 'KDWP Hunting & Furharvester Licenses, Permits & Fees', 'https://ksoutdoors.gov/licenses-permits-fees/hunting-furharvester-licenses-permit-fees-280'],
  ['kdwp-web-fishing-licenses', 'fishing-web', 'KDWP Fishing Licenses & Permit Fees', 'https://ksoutdoors.gov/licenses-permits-fees/fishing-licenses-permit-fees'],
  ['kdwp-web-boating-equipment', 'boating-web', 'KDWP Required Boating Equipment', 'https://ksoutdoors.gov/licenses-permits-fees/boat-registrations/required-boating-equipment'],
  ['kdwp-web-fall-2026-faq', 'notices-web', 'KDWP Frequently Asked Questions About Fall 2026 Regulation Changes', 'https://www.ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes/september-2026-faqs'],
  ['kdwp-web-newsroom', 'notices-web', 'KDWP Newsroom - Official Notices', 'https://www.ksoutdoors.gov/about-kdwp/newsroom'],
  ['kdwp-web-waterfowl-reports', 'notices-web', 'KDWP Waterfowl Reports - Seasonal Conditions and Area Closures', 'https://www.ksoutdoors.gov/outdoor-activities/hunting-in-kansas/hunting-forecasts/waterfowl-reports'],
  ['kdwp-web-hunting-forecasts', 'hunting-web', 'KDWP Hunting Forecasts and Seasonal Reports', 'https://www.ksoutdoors.gov/outdoor-activities/hunting-in-kansas/hunting-forecasts'],
  ['kdwp-web-fishing-forecast', 'fishing-web', 'KDWP Fishing Forecast by Species', 'https://www.ksoutdoors.gov/outdoor-activities/fishing-in-kansas/fishing-forecast-by-species'],
  ['kdwp-web-fishing-reports', 'fishing-web', 'KDWP Fishing Reports by Reservoir', 'https://www.ksoutdoors.gov/outdoor-activities/fishing-in-kansas/fishing-reports-by-reservoir'],
  ['kdwp-web-boating', 'boating-web', 'KDWP Boating in Kansas', 'https://www.ksoutdoors.gov/outdoor-activities/boating-in-kansas'],
  ['kdwp-web-where-hunt', 'hunting-web', 'KDWP Where to Hunt — Wildlife Areas', 'https://www.ksoutdoors.gov/outdoor-activities/hunting-in-kansas/where-to-hunt'],
  ['kdwp-web-wildlife-areas', 'hunting-web', 'KDWP Wildlife Areas Directory', 'https://www.ksoutdoors.gov/about-kdwp/where-we-work/wildlife-areas'],
  ['kdwp-web-special-licenses', 'hunting-web', 'KDWP Special Licenses and Permits', 'https://www.ksoutdoors.gov/licenses-permits-fees/special-licenses-permits'],
]
function htmlToText(html) {
  return String(html ?? '').replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<nav[\s\S]*?<\/nav>/gi,' ').replace(/<header[\s\S]*?<\/header>/gi,' ').replace(/<footer[\s\S]*?<\/footer>/gi,' ').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(?:p|div|li|tr|h[1-6])>/gi,'\n').replace(/<li[^>]*>/gi,'• ').replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/gi,'&').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&#(\d+);/g,(_,n)=>String.fromCharCode(Number(n))).replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim()
}
function pageUpdatedAt(text) {
  const m = String(text ?? '').match(/(?:Last\s+)?Updated\s*:?\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i)
  if (!m) return null
  const year = Number(m[3].length === 2 ? (Number(m[3]) > 70 ? '19' + m[3] : '20' + m[3]) : m[3])
  const d = new Date(Date.UTC(year, Number(m[1]) - 1, Number(m[2])))
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}
const dataset = JSON.parse(readFileSync(P('data/kdwp.json'),'utf8'))
const keep = (dataset.documents ?? []).filter((d) => !String(d.id).includes('-web-'))
const previousWeb = (dataset.documents ?? []).filter((d) => String(d.id).includes('-web-'))
const added = []
for (const [id, kind, title, url] of pages) {
  try {
    const html = await fetchWithTimeout(url, { timeoutMs: 30000, retries: 2 })
    const text = htmlToText(html)
    if (text.length < 800) throw new Error('too short ' + text.length)
    const bytes = Buffer.from(html)
    const updatedAt = pageUpdatedAt(text)
    const fetchedAt = new Date().toISOString()
    const isSeasonal = /report|notice|forecast|waterfowl|closure/i.test(kind + ' ' + id + ' ' + title)
    added.push({ id, kind, title, publisher: 'Kansas Department of Wildlife and Parks', sourceUrl: url, documentUrl: url, contentHashSha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, textLength: text.length, text, fetchedAt, contentUpdatedAt: updatedAt, seasonalOrNotice: isSeasonal, freshnessNote: updatedAt ? `Official page reported Updated ${updatedAt}; snapshot fetched ${fetchedAt.slice(0, 10)}. Area conditions, seasons and closures can change; verify the official page or ksoutdoors.gov before enforcement.` : `Official page snapshot fetched ${fetchedAt.slice(0, 10)}; contentUpdatedAt was not published on the page. Seasonal restrictions and closures can change; verify the official page before enforcement.` })
    console.log('added', id, text.length)
  } catch (e) { console.log('skip', id, e.message) }
}
if (!added.length) throw new Error('no KDWP web pages fetched')
const addedIds = new Set(added.map((d) => d.id))
const preserved = previousWeb.filter((d) => !addedIds.has(d.id)).map((d) => ({ ...d, stale: true, freshnessNote: `Previously verified snapshot fetched ${String(d.fetchedAt || '').slice(0, 10)}; refresh failed or returned incomplete content on the last run. Verify the official page before relying on seasonal or closure information.` }))
const documents = [...keep, ...added, ...preserved]
dataset.documents = documents
dataset.generatedAt = new Date().toISOString()
dataset.counts = { documents: documents.length, characters: documents.reduce((n,d)=>n+d.textLength,0), webPages: added.length, preservedWebPages: preserved.length, pdfDocuments: keep.length }
dataset.source.note = 'Official KDWP regulation summaries and current web pages (seasons, licenses, restrictions, forecasts, reports); legal references, not offenses. Seasonal pages can change; the Kansas Migratory Bird Reports page returned HTTP 403 to automation and is not included. Always verify current notices, area closures and WMA restrictions on ksoutdoors.gov before enforcement.'
writeFileSync(P('data/kdwp.json'), JSON.stringify(dataset) + '\n')
const status = JSON.parse(readFileSync(P('data/kdwp-status.json'),'utf8'))
status.generatedAt = dataset.generatedAt; status.counts = dataset.counts; status.documents = documents.map(d=>({id:d.id,kind:d.kind,title:d.title,bytes:d.bytes,textLength:d.textLength,hash:d.contentHashSha256})); status.source = dataset.source
writeFileSync(P('data/kdwp-status.json'), JSON.stringify(status,null,1)+'\n')
console.log('KDWP documents', documents.length, 'web', added.length, 'chars', dataset.counts.characters)
