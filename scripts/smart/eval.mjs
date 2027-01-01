// Runs the large source-validated Smart Lookup evaluation suite + held-out set.
// Reports actual metrics and unresolved failures; does not use engine output as ground truth.
import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildEngine } from '../../lib/smart/engine.mjs'
import { buildMainDataset, buildHeldOutDataset, datasetSummary } from './eval-dataset.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const index = JSON.parse(readFileSync(path.join(ROOT, 'public/smart-index.json'), 'utf8'))
const engine = buildEngine(index)

export function matches(res, ident, docs) {
  if (ident.startsWith('c:')) return res.code === ident.slice(2)
  if (ident.startsWith('t:')) return docs[res.docIndex]?.doc.title === ident.slice(2)
  if (ident.startsWith('id:')) return docs[res.docIndex]?.id === ident.slice(3)
  if (ident.startsWith('prefix:')) return String(docs[res.docIndex]?.id ?? res.id ?? '').startsWith(ident.slice(7))
  throw new Error(`bad identifier ${ident}`)
}
function pct(n, d) { return d ? `${((n / d) * 100).toFixed(1)}%` : 'n/a' }

export function evaluateDataset(cases) {
  const rows = []
  const latency = []
  for (const c of cases) {
    const t0 = performance.now()
    const r = engine.search(c.q, { limit: 10 })
    latency.push(performance.now() - t0)
    const results = r.results ?? []
    const row = { c, r, results, ok: true, reasons: [], rank: null, duplicates: 0 }
    const ids = results.map((x) => x.id)
    row.duplicates = ids.length - new Set(ids).size
    if (c.none) {
      if (results.length) { row.ok = false; row.reasons.push(`expected no result, got ${results.slice(0, 3).map((x) => x.code || x.title).join(' | ')}`) }
    } else if (c.ambiguous) {
      // Ambiguous queries are measured only for non-empty handling / duplication, never assigned a fake top1.
      row.ambiguous = true
      if (row.duplicates) { row.ok = false; row.reasons.push(`duplicate results ${row.duplicates}`) }
    } else if (c.top1?.length) {
      const expected = [...(c.top1 ?? []), ...((c.top1Prefix ?? []).map((p) => `prefix:${p}`))]
      const idx = results.findIndex((x) => expected.some((ident) => matches(x, ident, engine.docs)))
      row.rank = idx >= 0 ? idx + 1 : null
      if (idx !== 0) {
        row.ok = false
        row.reasons.push(`top1 was ${results[0] ? `${results[0].code || 'ref'} ${results[0].title}` : '(none)'}; expected ${c.top1.join(' | ')}`)
      }
      if (c.top5) for (const ident of c.top5) if (!results.slice(0, 5).some((x) => matches(x, ident, engine.docs))) { row.ok = false; row.reasons.push(`missing top5 ${ident}`) }
      if (c.subsection && !results.some((x) => (x.matchedSubsections ?? []).includes(c.subsection))) { row.ok = false; row.reasons.push(`subsection ${c.subsection} not matched`) }
      if (c.subsectionMissing && (!results.length || results[0].subsectionExists !== false)) { row.ok = false; row.reasons.push('expected subsectionExists=false') }
      if (c.exactUnknown && !r.unknownCitation) { row.ok = false; row.reasons.push('expected unknownCitation=true') }
      if (row.duplicates) { row.ok = false; row.reasons.push(`duplicate results ${row.duplicates}`) }
    }
    // Incremental / prefix-search expectations (available on any scenario).
    if (c.incomplete !== undefined && !!r.incomplete !== c.incomplete) {
      row.ok = false
      row.reasons.push(`expected incomplete=${c.incomplete}, got ${!!r.incomplete}`)
    }
    if (c.expectSuggestions && !(r.suggestions ?? []).length) {
      row.ok = false
      row.reasons.push('expected suggested completions')
    }
    for (const s of c.suggestionsInclude ?? []) {
      if (!(r.suggestions ?? []).some((x) => String(x).toLowerCase().includes(String(s).toLowerCase()))) {
        row.ok = false
        row.reasons.push(`suggestions missing ${JSON.stringify(s)} (got ${JSON.stringify(r.suggestions ?? [])})`)
      }
    }
    if (c.expectNonEmpty && !results.length) {
      row.ok = false
      row.reasons.push('expected at least one result')
    }
    if (c.top5Any && !results.slice(0, 5).some((x) => c.top5Any.some((ident) => matches(x, ident, engine.docs)))) {
      row.ok = false
      row.reasons.push(`top5 lacked any of ${c.top5Any.join(' | ')}`)
    }
    if (c.allCodePrefix) {
      if (!results.length || !results.every((x) => String(x.code ?? '').startsWith(c.allCodePrefix))) {
        row.ok = false
        row.reasons.push(`expected all results with code prefix ${c.allCodePrefix}`)
      }
    }
    if (c.allRefIdPrefix) {
      if (!results.length || !results.every((x) => String(engine.docs[x.docIndex]?.id ?? x.id ?? '').startsWith(c.allRefIdPrefix))) {
        row.ok = false
        row.reasons.push(`expected all results with reference id prefix ${c.allRefIdPrefix}`)
      }
    }
    if (c.allCity) {
      const okCity = results.length > 0 && results.every((x) => {
        const doc = engine.docs[x.docIndex]?.doc ?? {}
        if (!doc.citySection) return false
        if (c.allCity.ordinance && !String(doc.ordinance ?? '').toLowerCase().includes(c.allCity.ordinance.toLowerCase())) return false
        if (c.allCity.sectionPrefix && !String(doc.citySection ?? '').toLowerCase().startsWith(c.allCity.sectionPrefix.toLowerCase())) return false
        return true
      })
      if (!okCity) {
        row.ok = false
        row.reasons.push(`expected all results to be city ordinances matching ${JSON.stringify(c.allCity)}`)
      }
    }
    if (row.duplicates && !c.top1?.length) {
      row.ok = false
      row.reasons.push(`duplicate results ${row.duplicates}`)
    }
    rows.push(row)
  }
  const scorable = rows.filter((r) => !r.c.ambiguous && !r.c.none && r.c.top1?.length)
  const exact = rows.filter((r) => ['exact', 'subsection', 'exact-citation-all', 'exact-reference-citation', 'exact-federal-citation'].includes(r.c.cat) && !r.c.ambiguous && !r.c.none)
  const negatives = rows.filter((r) => r.c.none)
  const ambiguous = rows.filter((r) => r.c.ambiguous)
  const top1 = scorable.filter((r) => r.rank === 1).length
  const top3 = scorable.filter((r) => r.rank !== null && r.rank <= 3).length
  const top5 = scorable.filter((r) => r.rank !== null && r.rank <= 5).length
  const mrr = scorable.length ? scorable.reduce((a, r) => a + (r.rank ? 1 / r.rank : 0), 0) / scorable.length : 0
  const exactTop1 = exact.filter((r) => r.rank === 1).length
  const falsePositives = negatives.filter((r) => r.results.length > 0).length
  const falseNegatives = scorable.filter((r) => r.rank === null).length
  const dupRows = rows.filter((r) => r.duplicates > 0).length
  const lat = latency.slice().sort((a, b) => a - b)
  const cats = {}
  for (const r of rows) {
    const cat = r.c.cat ?? 'uncategorized'
    const c = (cats[cat] ??= { total: 0, pass: 0, scorable: 0, top1: 0 })
    c.total++
    if (r.ok) c.pass++
    if (!r.c.ambiguous && !r.c.none && r.c.top1?.length) { c.scorable++; if (r.rank === 1) c.top1++ }
  }
  return {
    summary: datasetSummary(cases), rows, scorable: scorable.length, top1, top3, top5, mrr, exactTotal: exact.length, exactTop1,
    falsePositives, falseNegatives, dupRows, ambiguousTotal: ambiguous.length,
    ambiguousNonEmpty: ambiguous.filter((r) => r.results.length > 0).length,
    latencyMs: { mean: lat.reduce((a, b) => a + b, 0) / (lat.length || 1), p50: lat[Math.floor(lat.length * 0.5)] ?? 0, p95: lat[Math.floor(lat.length * 0.95)] ?? 0 },
    cats,
  }
}

function printReport(label, m, failLimit = 25) {
  console.log(`\n== ${label} ==`)
  console.log(`Dataset: ${m.summary.total} scenarios; ${Object.entries(m.summary.categories).map(([k, v]) => `${k}:${v}`).join(', ')}`)
  console.log(`Top-1 accuracy (unambiguous): ${m.top1}/${m.scorable} (${pct(m.top1, m.scorable)})`)
  console.log(`Top-3 accuracy: ${m.top3}/${m.scorable} (${pct(m.top3, m.scorable)})`)
  console.log(`Top-5 recall: ${m.top5}/${m.scorable} (${pct(m.top5, m.scorable)})`)
  console.log(`MRR: ${m.mrr.toFixed(4)}`)
  console.log(`Exact citation accuracy: ${m.exactTop1}/${m.exactTotal} (${pct(m.exactTop1, m.exactTotal)})`)
  console.log(`No-match false positives: ${m.falsePositives}/${m.rows.filter((r) => r.c.none).length}; false negatives: ${m.falseNegatives}; duplicate-result queries: ${m.dupRows}`)
  console.log(`Ambiguous non-empty: ${m.ambiguousNonEmpty}/${m.ambiguousTotal}`)
  console.log(`Latency ms: mean ${m.latencyMs.mean.toFixed(2)}, p50 ${m.latencyMs.p50.toFixed(2)}, p95 ${m.latencyMs.p95.toFixed(2)}`)
  console.log('Category breakdown:')
  for (const [cat, v] of Object.entries(m.cats).sort((a, b) => b[1].total - a[1].total)) {
    console.log(`  ${cat.padEnd(28)} total ${String(v.total).padStart(4)}  pass ${String(v.pass).padStart(4)}  top1 ${v.scorable ? `${v.top1}/${v.scorable} (${pct(v.top1, v.scorable)})` : 'n/a'}`)
  }
  const fails = m.rows.filter((r) => !r.ok)
  if (fails.length) {
    console.log(`\nUnresolved failures (${fails.length}; showing first ${Math.min(failLimit, fails.length)}):`)
    for (const f of fails.slice(0, failLimit)) {
      console.log(`- [${f.c.cat}] ${JSON.stringify(f.c.q)}: ${f.reasons.join('; ')} | got: ${f.results.slice(0, 3).map((x) => `${x.code || 'ref'} ${x.title}`).join(' || ') || '(none)'}`)
    }
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const statsRaw = JSON.parse(readFileSync(path.join(ROOT, 'data/statutes.json'), 'utf8'))
  const mainCases = buildMainDataset(index, statsRaw)
  const main = evaluateDataset(mainCases)
  printReport('MAIN EVALUATION SET (source-validated)', main)
  const heldCases = buildHeldOutDataset(index)
  const held = evaluateDataset(heldCases)
  printReport('HELD-OUT EVALUATION SET', held)

  // Critical headlight regression + coverage gate.
  const criticalQueries = ['fail to use headlights', 'failed to use headlights', 'failure to use headlights', 'driving without headlights', 'driving at night without lights', 'headlights not turned on', 'headlamps not activated', 'driving after sunset without lights', 'driving without headlights in reduced visibility', 'windshield wipers on but headlights off']
  const criticalFailures = []
  for (const q of criticalQueries) {
    const r = engine.search(q, { limit: 10 }).results
    if (!r.length || r[0].code !== '8-1703') criticalFailures.push(`${q} => ${r[0]?.code ?? '(none)'}`)
  }
  console.log(`\nCritical K.S.A. 8-1703 headlight regression: ${criticalQueries.length - criticalFailures.length}/${criticalQueries.length} pass`)
  for (const f of criticalFailures) console.log(`  FAIL ${f}`)

  const incCats = Object.entries(main.cats).filter(([k]) => k.startsWith('incremental-'))
  const incTotal = incCats.reduce((n, [, v]) => n + v.total, 0)
  const incPass = incCats.reduce((n, [, v]) => n + v.pass, 0)
  console.log(`Incremental typing suite: ${incPass}/${incTotal} pass`)
  const incFailures = main.rows.filter((r) => r.c.cat?.startsWith('incremental-') && !r.ok)
  for (const f of incFailures.slice(0, 10)) console.log(`  FAIL ${JSON.stringify(f.c.q)}: ${f.reasons.join('; ')}`)

  // CI gate based on required engineering targets (main set only; held-out is reported transparently).
  const ok = criticalFailures.length === 0 &&
    incFailures.length === 0 &&
    main.top1 / main.scorable >= 0.95 &&
    main.top5 / main.scorable >= 0.98 &&
    main.exactTop1 === main.exactTotal
  process.exitCode = ok ? 0 : 1
}

export { engine }
