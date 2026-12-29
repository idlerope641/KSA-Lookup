// Accuracy + performance benchmark: conventional search (frozen snapshot of
// the pre-Smart implementation) vs Smart Lookup deterministic keyword, fuzzy,
// synonym and citation search. No models, embeddings or network calls.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { buildEngine } from '../../lib/smart/engine.mjs'
import { TEST_CASES } from './test-cases.mjs'
import * as baseline from './baseline.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, f), 'utf8'))

// Unseen paraphrases written to stress generalization. They are not used
// by the engine or lexicon tuning; kept separate from the main 180-case suite.
export const CHALLENGE = [
  { q: 'operator was under the influence of alcohol while driving', top1: ['c:8-1567'] },
  { q: 'individual concealed merchandise and walked out without payment', top1: ['c:21-5801'] },
  { q: 'subject struck another person with a closed fist', top1: ['c:21-5413'] },
  { q: 'motorist failed to come to a complete stop at a stop sign', top1: ['c:8-1528'] },
  { q: 'driver was traveling well above the posted speed limit', top1: ['c:8-1558'] },
  { q: "person knowingly entered someone else's land without permission", top1: ['c:21-5808'] },
  { q: 'individual fired a handgun inside the city', top1: ['c:21-6308'] },
  { q: 'driver failed to yield the right of way to a person in a crosswalk', top1: ['c:8-1533'] },
  { q: 'vehicle was being operated without required liability coverage', top1: ['c:40-3104'] },
  { q: 'motorist was driving after their license had been revoked', top1: ['c:8-262'] },
  { q: 'person threatened to strike another individual', top1: ['c:21-5412'] },
  { q: 'operator of a vehicle was impaired by drugs', top1: ['c:8-1567'] },
  { q: 'person took clothing from a retail store without paying', top1: ['c:21-5801'] },
  { q: 'driver sped through a red traffic signal', top1: ['c:8-1508'] },
  { q: 'driver refused to stop when police tried to pull them over', top1: ['c:8-1568'] },
  { q: 'dog was roaming the neighborhood without a leash', top1: ['t:Dog at large'] },
  { q: 'individual used a cell phone while operating a car', top1: ['t:Use of a wireless communication device'] },
  { q: 'person left trash on the side of the road', top1: ['c:21-5815'] },
  { q: 'driver struck a parked vehicle', top1: ['c:8-1605'] },
  { q: 'someone broke a window at a business', top1: ['c:21-5813'] },
  { q: 'driver wove in and out of traffic', top1: ['c:8-1524'] },
  { q: 'passenger was not wearing a seat belt', top1: ['c:8-2503'] },
  { q: 'person was walking down the street drunk', top1: ['c:8-1543'] },
]

const index = read('public/smart-index.json')
const engine = buildEngine(index)
const docs = engine.docs

function smartMatch(res, ident) {
  if (ident.startsWith('c:')) return res.code === ident.slice(2)
  return docs[res.docIndex]?.doc.title === ident.slice(2)
}
function baseMatch(o, ident) {
  if (ident.startsWith('c:')) return (o.ksa_code ?? '') === ident.slice(2)
  return o.title === ident.slice(2)
}
function expandAccept(idents) {
  const codes = new Set()
  for (const id of idents) if (id.startsWith('c:')) codes.add(id.slice(2))
  const docTitles = []
  for (const id of idents) {
    if (id.startsWith('t:')) docTitles.push(id.slice(2))
    if (id.startsWith('c:')) for (const d of docs) if (d.code === id.slice(2)) codes.add(d.code)
  }
  const out = new Set(idents)
  for (const d of docs) {
    if (d.code && codes.has(d.code)) {
      out.add(`c:${d.code}`)
      out.add(`t:${d.doc.title}`)
    }
  }
  for (const t of docTitles) out.add(`t:${t}`)
  return out
}

function adjusted(r) {
  // Engine result list trimmed to at most 5 for comparison.
  const top = (r.results ?? []).slice(0, 5)
  return { results: top, noRelevant: !!r.noRelevant }
}

function runBaseline(q) {
  const res = baseline.search(q)
  return { results: res.slice(0, 5).map((o) => ({ code: o.ksa_code ?? '', title: o.title, raw: o })), noRelevant: res.length === 0 }
}

function runSmartLex(q) {
  return adjusted(engine.search(q, { limit: 10 }))
}

function evaluate(cases, run, matcher) {
  let scorable = 0
  let top1 = 0
  let top5 = 0
  let returned = 0
  let irrelevant = 0
  let noMatchTotal = 0
  let noMatchFP = 0
  const cats = {}
  const misses = []
  for (const c of cases) {
    const r = run(c.q)
    if (c.none) {
      noMatchTotal++
      if (r.results.length) noMatchFP++
      continue
    }
    if (!c.top1?.length) continue
    scorable++
    const key = c.cat ?? 'challenge'
    const cat = (cats[key] ??= { total: 0, top1: 0, top5: 0, irrelevant: 0, returned: 0 })
    cat.total++
    const accept = expandAccept(c.top1)
    const isHit = (x) => [...accept].some((id) => matcher(x, id))
    if (r.results[0] && isHit(r.results[0])) {
      top1++
      cat.top1++
    } else misses.push(`${c.q} -> ${r.results[0]?.code || ''} ${r.results[0]?.title || 'none'}`)
    if (r.results.slice(0, 5).some(isHit)) {
      top5++
      cat.top5++
    }
    for (const x of r.results) {
      returned++
      cat.returned++
      if (!isHit(x)) {
        irrelevant++
        cat.irrelevant++
      }
    }
  }
  return { scorable, top1, top5, returned, irrelevant, noMatchTotal, noMatchFP, cats, misses }
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a')

function printEval(label, m) {
  console.log(
    `${label.padEnd(30)} top1 ${String(m.top1).padStart(3)}/${m.scorable} (${pct(m.top1, m.scorable).padStart(5)})  top5 ${String(m.top5).padStart(3)}/${m.scorable} (${pct(m.top5, m.scorable).padStart(5)})  irrelevant@5 ${m.irrelevant}/${m.returned} (${pct(m.irrelevant, m.returned)})  no-match FP ${m.noMatchFP}/${m.noMatchTotal}`,
  )
}

function latency(fn, cases, rounds = 8) {
  for (const c of cases) fn(c.q) // warm
  const samples = []
  for (let r = 0; r < rounds; r++) {
    for (const c of cases) {
      const t0 = performance.now()
      fn(c.q)
      samples.push(performance.now() - t0)
    }
  }
  samples.sort((a, b) => a - b)
  const sum = samples.reduce((a, b) => a + b, 0)
  return {
    n: samples.length,
    mean: sum / samples.length,
    p50: samples[Math.floor(samples.length * 0.5)],
    p95: samples[Math.floor(samples.length * 0.95)],
    max: samples[samples.length - 1],
  }
}

function printLatency(label, l) {
  console.log(`${label.padEnd(30)} mean ${l.mean.toFixed(3)} ms  p50 ${l.p50.toFixed(3)} ms  p95 ${l.p95.toFixed(3)} ms  max ${l.max.toFixed(3)} ms  (n=${l.n})`)
}

const allCases = [...TEST_CASES, ...CHALLENGE]
const uniqueQueries = [...new Map(allCases.map((c) => [c.q, c])).values()]

function main() {
  console.log('Smart Lookup benchmark — deterministic, local, offline\n')
  console.log('== Main evaluation set (180 cases: exact, subsections, NL, abbreviations, typos, paraphrase, distinct offenses, no-match, negated) ==')
  const baseMain = evaluate(TEST_CASES, runBaseline, baseMatch)
  const smartMain = evaluate(TEST_CASES, runSmartLex, smartMatch)
  printEval('Conventional (pre-Smart)', baseMain)
  printEval('Smart deterministic', smartMain)

  console.log('\n== Category breakdown (Smart top-1) ==')
  for (const [cat, v] of Object.entries(smartMain.cats)) {
    const b = baseMain.cats[cat] ?? { top1: 0, total: v.total, irrelevant: 0, returned: 0 }
    console.log(`  ${cat.padEnd(14)} conventional ${String(b.top1).padStart(2)}/${b.total}  smart ${String(v.top1).padStart(2)}/${v.total}  smart links ${v.irrelevant}/${v.returned} marked unrelated`)
  }

  console.log('\n== Unseen paraphrase challenge (23 cases, not tuned into lexicon) ==')
  const baseCh = evaluate(CHALLENGE, runBaseline, baseMatch)
  const smartCh = evaluate(CHALLENGE, runSmartLex, smartMatch)
  printEval('Conventional (pre-Smart)', baseCh)
  printEval('Smart deterministic', smartCh)

  console.log('\n== Exact citations (must not regress) ==')
  const exactCases = TEST_CASES.filter((c) => c.cat === 'exact' || c.cat === 'subsection')
  const baseExact = evaluate(exactCases, runBaseline, baseMatch)
  const smartExact = evaluate(exactCases, runSmartLex, smartMatch)
  printEval('Conventional (pre-Smart)', baseExact)
  printEval('Smart deterministic', smartExact)

  console.log('\n== Latency on this machine (Node, warm; identical query mix) ==')
  printLatency('Conventional (pre-Smart)', latency(runBaseline, uniqueQueries))
  printLatency('Smart deterministic', latency(runSmartLex, uniqueQueries))

  console.log('\n== Cold start / resources ==')
  const t0 = performance.now()
  const cold = buildEngine(index)
  const coldMs = performance.now() - t0
  console.log(`  Smart engine build from cached index JSON: ${coldMs.toFixed(1)} ms (docs ${cold.docs.length})`)
  const sz = (f) => (existsSync(path.join(ROOT, f)) ? statSync(path.join(ROOT, f)).size : 0)
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`
  console.log(`  smart-index.json: ${kb(sz('public/smart-index.json'))} (docs + verified statute text, cached by SW)`)
  console.log(`  smart runtime mjs: ${kb(sz('public/smart/engine.mjs') + sz('public/smart/lexicon.mjs') + sz('public/smart/worker.mjs'))}`)
  console.log(`  Node heap after benchmark: ${(process.memoryUsage().heapUsed / 1048576).toFixed(0)} MB`)

  console.log('\n== Filters / favorites parity ==')
  const dui = docs.find((d) => d.code === '8-1567')
  const favKey = dui.id
  const smartTraffic = engine.search('driving under the influence', { filter: 'Traffic', limit: 20 }).results
  const smartFav = engine.search('driving under the influence', { filter: 'Favorites', favorites: [favKey], limit: 20 }).results
  const smartCity = engine.search('dog', { filter: 'City Ordinances', limit: 20 }).results
  const check = (name, ok) => console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}`)
  check(
    'Traffic filter only returns Traffic records',
    smartTraffic.length > 0 && smartTraffic.every((r) => docs[r.docIndex].doc.category === 'Traffic'),
  )
  check('Favorites filter only returns favorite records', smartFav.length > 0 && smartFav.every((r) => r.id === favKey))
  check(
    'City Ordinances filter only returns city records',
    smartCity.length > 0 && smartCity.every((r) => docs[r.docIndex].doc.subCategory === 'Atchison City Ordinances'),
  )

  console.log('\n== Notable Smart misses (main suite) ==')
  if (!smartMain.misses.length) console.log('  none — all scorable main cases matched top-1')
  else for (const m of smartMain.misses) console.log(`  ${m}`)
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) main()
