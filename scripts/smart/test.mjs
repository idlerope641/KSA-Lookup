// Runs the Smart Lookup evaluation set plus synthetic effective-date / update
// checks. Reads only local verified data and the built index.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  buildEngine,
  chicagoToday,
  isFutureEffective,
  parseSubsections,
} from '../../lib/smart/engine.mjs'
import { TEST_CASES } from './test-cases.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const index = JSON.parse(readFileSync(path.join(ROOT, 'public/smart-index.json'), 'utf8'))
const engine = buildEngine(index)

function matches(res, ident, docs) {
  if (ident.startsWith('c:')) return res.code === ident.slice(2)
  if (ident.startsWith('t:')) return docs[res.docIndex]?.doc.title === ident.slice(2)
  if (ident.startsWith('id:')) return docs[res.docIndex]?.id === ident.slice(3)
  throw new Error(`bad identifier ${ident}`)
}

export function evaluateSuite(engine, cases = TEST_CASES) {
  const rows = []
  for (const c of cases) {
    const r = engine.search(c.q, { limit: 10 })
    const reasons = []
    if (c.none) {
      if (r.results.length || !r.noRelevant) reasons.push(`expected none, got ${r.results.slice(0, 3).map((x) => x.title).join(' / ') || r.results.length}`)
    } else {
      if (!r.results.length) reasons.push('no results')
      else if (c.top1 && !c.top1.some((id) => matches(r.results[0], id, engine.docs))) {
        reasons.push(`top1 was ${r.results[0].code || 'city'} ${r.results[0].title}; expected ${c.top1.join(' | ')}`)
      }
      if (c.top5) {
        const top = r.results.slice(0, 5)
        for (const id of c.top5) if (!top.some((x) => matches(x, id, engine.docs))) reasons.push(`missing top5 ${id}`)
      }
      if (c.subsection) {
        const hit = r.results.some((x) => (x.matchedSubsections ?? []).includes(c.subsection))
        if (!hit) reasons.push(`subsection ${c.subsection} not matched`)
      }
      if (c.subsectionMissing) {
        if (!r.results.length || r.results[0].subsectionExists !== false) reasons.push('expected subsectionExists=false')
      }
      if (c.exactUnknown) {
        if (!r.unknownCitation) reasons.push('expected unknownCitation=true')
      }
    }
    rows.push({ ...c, ok: reasons.length === 0, reasons, got: r })
  }
  return rows
}

function syntheticChecks() {
  const checks = []
  const check = (name, cond, detail = '') => checks.push({ name, ok: !!cond, detail })
  // Kansas Central boundary: 2026-12-30 00:00 CST == 06:00 UTC.
  const beforeMidnightCentral = Date.parse('2026-12-30T05:59:00Z')
  const atMidnightCentral = Date.parse('2026-12-30T06:00:00Z')
  check('Kansas Central: still previous day before 06:00Z', chicagoToday(beforeMidnightCentral) === '2026-12-29', chicagoToday(beforeMidnightCentral))
  check('Kansas Central: date rolls at 06:00Z in CST', chicagoToday(atMidnightCentral) === '2026-12-30', chicagoToday(atMidnightCentral))
  check('future effective true on 2026-12-29 Central', isFutureEffective('2026-12-30', beforeMidnightCentral) === true)
  check('future effective false on 2026-12-30 Central', isFutureEffective('2026-12-30', atMidnightCentral) === false)
  // Summer DST: midnight CDT == 05:00 UTC.
  const summerBefore = Date.parse('2026-07-01T04:59:00Z')
  const summerAt = Date.parse('2026-07-01T05:00:00Z')
  check('Kansas Central: CDT date rolls at 05:00Z', chicagoToday(summerBefore) === '2026-06-30' && chicagoToday(summerAt) === '2026-07-01')

  // Synthetic future-effective statute: metadata must flag current vs upcoming.
  const fixture = JSON.parse(JSON.stringify(index))
  const base = fixture.docs.find((d) => d.ksaCode === '8-1528')
  const futureDoc = {
    ...base,
    id: 'synthetic|8-9998|Failure to yield at stop sign (future)',
    ksaCode: '8-9998',
    title: 'Failure to yield at stop sign (future)',
    aliases: ['ran a stop sign', 'future stop sign rule'],
    contentHash: 'synthetic',
  }
  fixture.docs.push(futureDoc)
  fixture.statutes['8-9998'] = {
    ...fixture.statutes['8-1528'],
    code: '8-9998',
    title: 'Stop signs; future effective test',
    effectiveDate: '2099-01-01',
    upcoming: true,
    text: 'Synthetic future-effective text for testing only.',
  }
  const fe = buildEngine(fixture)
  const fr = fe.search('KSA 8-9998', { now: atMidnightCentral })
  check('synthetic future statute searchable by citation', fr.results.length === 1 && fr.results[0].futureEffective === true && fr.results[0].effectiveDate === '2099-01-01')
  const fr2 = fe.search('future stop sign rule', { now: atMidnightCentral })
  check('synthetic future statute reachable by phrase', fr2.results.some((x) => x.title === 'Failure to yield at stop sign (future)' && x.futureEffective === true))
  check('current statute not flagged future', fe.search('KSA 8-1528', { now: atMidnightCentral }).results[0]?.futureEffective === false)

  // Synthetic amendment: changed statute text becomes searchable immediately
  // when an index is rebuilt (same engine, fresh index payload).
  const amended = JSON.parse(JSON.stringify(index))
  amended.statutes['21-5801'].text += '\n\n(z) Synthetic amendment marker: purple turnip clause for index-update test.'
  const ae = buildEngine(amended)
  const ar = ae.search('purple turnip clause')
  check('synthetic amendment text searchable after index rebuild', ar.results.some((x) => x.code === '21-5801'))

  // Subsection parser sanity on official text.
  const subs = parseSubsections(index.statutes['8-1567'].text, '8-1567')
  check('8-1567 parses subsection (a)(1)', subs.some((s) => s.label === '8-1567(a)(1)'))
  check('8-1567 parses subsection (c)', subs.some((s) => s.label === '8-1567(c)'))
  check('8-1567 does not parse nonexistent (a)(9)', !subs.some((s) => s.label === '8-1567(a)(9)'))
  return checks
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const rows = evaluateSuite(engine)
  const cats = new Map()
  for (const r of rows) {
    const c = cats.get(r.cat) ?? { total: 0, pass: 0 }
    c.total++
    if (r.ok) c.pass++
    cats.set(r.cat, c)
  }
  const failed = rows.filter((r) => !r.ok)
  console.log(`Smart Lookup eval: ${rows.length - failed.length}/${rows.length} passed`)
  for (const [cat, v] of cats) console.log(`  ${cat.padEnd(14)} ${v.pass}/${v.total}`)
  if (failed.length) {
    console.log('\nFAILURES:')
    for (const f of failed) {
      console.log(`- [${f.cat}] ${JSON.stringify(f.q)}`)
      for (const reason of f.reasons) console.log(`    ${reason}`)
      if (f.got.results.length) {
        console.log('    got: ' + f.got.results.slice(0, 4).map((x) => `${x.code || 'city'} ${x.title} (${x.score.toFixed(1)})`).join(' | '))
      }
    }
  }
  const syn = syntheticChecks()
  const sf = syn.filter((x) => !x.ok)
  console.log(`\nSynthetic / date checks: ${syn.length - sf.length}/${syn.length} passed`)
  for (const f of sf) console.log(`- FAIL ${f.name} ${f.detail}`)
  process.exitCode = failed.length || sf.length ? 1 : 0
}

export { engine, syntheticChecks }
