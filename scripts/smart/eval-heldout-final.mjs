import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEngine } from '../../lib/smart/engine.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const index = JSON.parse(readFileSync(path.join(ROOT, 'public/smart-index.json'), 'utf8'))
const statutes = JSON.parse(readFileSync(path.join(ROOT, 'data/statutes.json'), 'utf8'))
const engine = buildEngine(index)
const cases = []
const seen = new Set()
const norm = (q) => String(q).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const add = (q, cat, top1 = [], extra = {}) => { const k = norm(q); if (!k || seen.has(k)) return; seen.add(k); cases.push({ q, cat, top1, ...extra }) }

const codes = Object.keys(statutes).sort()
// Alternate citation forms (different subset/format from tuned sets).
for (let i = 1; i < codes.length; i += 3) {
  const c = codes[i]; const n = c.replace(/,/g, '')
  add(i % 2 ? `KSA ${n.replace('-', ' ')}` : `K.S.A. ${n}`, 'final-alt-citation', [`c:${c}`])
}
// Reference citation variations not used before.
const refs = index.docs.filter((d) => d.referenceType && d.referenceCitation)
const uniqueRefs = refs.filter((d, _, arr) => arr.filter((x) => x.referenceCitation === d.referenceCitation).length === 1)
let countRef = 0
for (let i = 0; i < uniqueRefs.length && countRef < 50; i += Math.max(1, Math.floor(uniqueRefs.length / 50))) {
  const d = uniqueRefs[i]
  add(String(d.referenceCitation).toLowerCase().replace(/·/g, '-'), 'final-reference-variant', [`id:${d.id}`])
  countRef++
}
// New plain-language scenarios not present in tuning datasets.
const nl = [
  ['vehicle driving at night with lamps turned off', 'c:8-1703'],
  ['operator failed to lower bright headlights for approaching traffic', 'c:8-1725'],
  ['car only has one headlight working', 'c:8-1705'],
  ['driver operating while revoked or suspended', 'c:8-262'],
  ['person drove without ever getting a driver license', 'c:8-235'],
  ['owner allowed uninsured vehicle to be driven', 'c:40-3104'],
  ['rolled past the stop line without stopping', 'c:8-1528'],
  ['entered intersection against steady red signal', 'c:8-1508'],
  ['motorist exceeded the posted highway maximum', 'c:8-1558'],
  ['occupant age 16 not properly restrained by seat belt', 'c:8-2503'],
  ['took store merchandise intending never to pay', 'c:21-5801'],
  ['struck another person in an angry manner', 'c:21-5413'],
  ['placed victim in reasonable fear of immediate harm', 'c:21-5412'],
  ['communicated threat to cause building evacuation', 'c:21-5415'],
  ['entered locked property knowing not authorized', 'c:21-5808'],
  ['defaced another person vehicle without consent', 'c:21-5813'],
  ['angling without a valid fishing license', 'id:ref|kdwp:kdwp-fishing:9'],
  ['hunter had no required hunting license', 'id:ref|kdwp:kdwp-hunting:8'],
  ['vessel missing personal flotation devices', 'id:ref|kar:115-30-3'],
  ['operator intoxicated while operating boat', 'c:32-1131'],
]
for (const [q, top] of nl) add(q, 'final-plain-language', [top])
// Partial official captions (first clause only) — genuine held-out phrasing test.
let titleCount = 0
for (const [code, s] of Object.entries(statutes)) {
  if (titleCount >= 60) break
  const title = String(s.title || '').trim().replace(/\.$/, '')
  const clause = title.split(/[;:]/)[0].trim()
  if (clause.length < 18 || clause === title) continue
  const same = Object.values(statutes).filter((x) => String(x.title || '').toLowerCase().startsWith(clause.toLowerCase())).length
  if (same !== 1) continue
  add(clause, 'final-partial-caption', [`c:${code}`])
  titleCount++
}
// Negative/non-legal queries.
for (const q of ['chocolate chip cookie recipe', 'who won the football game last night', 'what is the population of Paris', 'no law was violated today']) add(q, 'final-negative', [], { none: true })

const rows = []
for (const c of cases) {
  const r = engine.search(c.q, { limit: 10 })
  let ok = true, rank = null
  if (c.none) ok = r.results.length === 0
  else if (c.top1.length) {
    const hit = (x, id) => id.startsWith('c:') ? x.code === id.slice(2) : id.startsWith('id:') ? engine.docs[x.docIndex]?.id === id.slice(3) : false
    const idx = r.results.findIndex((x) => c.top1.some((id) => hit(x, id)))
    rank = idx >= 0 ? idx + 1 : null
    ok = rank === 1
  }
  rows.push({ c, ok, rank, got: r.results.slice(0, 3).map((x) => `${x.code || 'ref'} ${x.title}`).join(' || ') })
}
const scorable = rows.filter((x) => x.c.top1.length)
const top1 = scorable.filter((x) => x.rank === 1).length
const top5 = scorable.filter((x) => x.rank && x.rank <= 5).length
const mrr = scorable.reduce((a, x) => a + (x.rank ? 1 / x.rank : 0), 0) / scorable.length
const cats = {}
for (const x of rows) { const c = (cats[x.c.cat] ??= { total: 0, pass: 0 }); c.total++; if (x.ok) c.pass++ }
console.log(`FINAL HELD-OUT SET (created after tuning, run once for reporting): ${cases.length} scenarios`)
console.log(`Top-1: ${top1}/${scorable.length} (${(top1 / scorable.length * 100).toFixed(1)}%)  Top-5: ${top5}/${scorable.length} (${(top5 / scorable.length * 100).toFixed(1)}%)  MRR: ${mrr.toFixed(4)}`)
console.log('Categories: ' + Object.entries(cats).map(([k, v]) => `${k}:${v.pass}/${v.total}`).join(', '))
const fails = rows.filter((x) => !x.ok)
if (fails.length) { console.log(`Unresolved failures (${fails.length}):`); for (const f of fails.slice(0, 40)) console.log(`- [${f.c.cat}] ${JSON.stringify(f.c.q)} -> ${f.got || '(none)'}`) }
