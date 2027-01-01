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
import * as term from '../../lib/smart/terminology.mjs'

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
  // Permanent critical headlight regression (K.S.A. 8-1703/8-1725/8-1705).
  const headlightRequired = [
    'fail to use headlights', 'failed to use headlights', 'failure to use headlights', 'driving without headlights',
    'driving at night without lights', 'headlights not turned on', 'headlamps not activated',
    'driving after sunset without lights', 'driving without headlights in reduced visibility', 'windshield wipers on but headlights off',
  ]
  check('K.S.A. 8-1703 leads all failure-to-use/required-headlights searches', headlightRequired.every((q) => engine.search(q, { limit: 5 }).results[0]?.code === '8-1703'), headlightRequired.filter((q) => engine.search(q, { limit: 5 }).results[0]?.code !== '8-1703').join(', '))
  check('K.S.A. 8-1725 leads failure-to-dim/high-beam searches', ['failure to dim headlights', 'failed to dim headlights', 'did not dim high beams', 'high beams oncoming traffic'].every((q) => engine.search(q, { limit: 5 }).results[0]?.code === '8-1725'))
  check('K.S.A. 8-1705 leads defective/inoperative headlamp searches', ['defective headlamps', 'defective headlights', 'headlight out', 'inoperative headlamp', 'broken head light'].every((q) => engine.search(q, { limit: 5 }).results[0]?.code === '8-1705'))
  // Conduct distinctions: other object matches must not hijack the primary conduct.
  check('Fishing/hunting/boating licensing distinguishes license from limits/season/safety', engine.search('fishing without a license', { limit: 5 }).results[0]?.id === 'ref|kdwp:kdwp-fishing:9' && engine.search('hunting without a license', { limit: 5 }).results[0]?.id === 'ref|kdwp:kdwp-hunting:8' && engine.search('boating under the influence', { limit: 5 }).results[0]?.code === '32-1131')
  check('Expired registration and wrong-plate concepts remain distinct', (() => { const r = engine.search('expired registration', { limit: 5 }); return r.concepts.includes('expired_tag') && !r.concepts.includes('wrong_plate') })())
  // Incremental prefix matching / autocomplete regressions.
  const insuranceStages = ['no ins', 'no insu', 'no insur', 'no insura', 'no insuran', 'no insuranc']
  check('Incremental "no ins" / "no insur" stages return no-insurance statute 40-3104', insuranceStages.every((q) => {
    const r = engine.search(q, { limit: 10 })
    return r.results[0]?.code === '40-3104' && r.concepts.includes('no_insurance') && (r.suggestions ?? []).some((s) => /no insurance/i.test(s))
  }), insuranceStages.map((q) => `${q}:${engine.search(q, { limit: 3 }).results[0]?.code ?? 'none'}`).join(', '))
  check('Incremental search preserves negation for "no insur" (no_insurance concept only)', (() => {
    const r = engine.search('no insur', { limit: 10 })
    return r.results.length > 0 && r.results.every((x) => engine.docs[x.docIndex].concepts.has('no_insurance'))
  })())
  check('Very short incomplete prefixes return suggestions instead of definitive no-results', ['no', 'no i', 'no in'].every((q) => {
    const r = engine.search(q, { limit: 5 })
    return r.incomplete === true && (r.suggestions ?? []).length > 0
  }))
  check('Incremental examples across categories rank directly relevant law', (() => {
    const cases = [
      ['fail to sig', 'code', '8-1548'],
      ['susp lic', 'code', '8-262'],
      ['fail to dim', 'code', '8-1725'],
      ['crim tres', 'code', '21-5808'],
      ['disord con', 'code', '21-6203'],
      ['fish lic', 'id', 'ref|kdwp:kdwp-fishing:9'],
      ['hunt lic', 'id', 'ref|kdwp:kdwp-hunting:8'],
      ['no valid', 'code', '8-235'],
      ['no seat', 'code', '8-2503'],
      ['open con', 'code', '8-1599'],
      ['fail to app', 'code', '21-5915'],
      ['driving without head', 'code', '8-1703'],
    ]
    return cases.every(([q, kind, expected]) => {
      const first = engine.search(q, { limit: 3 }).results[0]
      return first && (kind === 'code' ? first.code === expected : engine.docs[first.docIndex]?.id === expected)
    })
  })(), 'one or more incremental category examples failed')
  check('Short prefix "headl" surfaces headlight-related statutes', (() => {
    const r = engine.search('headl', { limit: 5 })
    return r.incomplete === true && r.results.slice(0, 5).some((x) => ['8-1801', '8-1705', '8-1726', '8-1725'].includes(x.code))
  })())
  check('Abbreviated "boat reg" ranks boat registration requirements and suggests completion', (() => {
    const r = engine.search('boat reg', { limit: 5 })
    return ['ref|kdwp:kdwp-boating:11', 'ref|kdwp:kdwp-boating:7'].includes(engine.docs[r.results[0]?.docIndex]?.id ?? '') &&
      (r.suggestions ?? []).some((s) => /boat registration/i.test(s))
  })())
  check('Partial statute number "8-17" returns only statutes beginning with 8-17', (() => {
    const r = engine.search('8-17', { limit: 10 })
    return r.results.length >= 5 && r.results.every((x) => String(x.code ?? '').startsWith('8-17')) && r.results[0]?.code === '8-1701' && !r.unknownCitation
  })())
  check('Partial K.A.R. number "115-30" returns 115-30-x regulations', (() => {
    const r = engine.search('115-30', { limit: 10 })
    return r.results.length >= 5 && r.results.every((x) => String(engine.docs[x.docIndex]?.id ?? '').startsWith('ref|kar:115-30'))
  })())
  check('Partial ordinance numbers match city sections without duplicating ids', (() => {
    const r = engine.search('ord 6667 14', { limit: 10 })
    const ids = r.results.map((x) => x.id)
    return r.results.length > 0 && new Set(ids).size === ids.length && r.results.every((x) => {
      const doc = engine.docs[x.docIndex]?.doc ?? {}
      return /6667/.test(doc.ordinance ?? '') && String(doc.citySection ?? '').startsWith('14')
    })
  })())
  check('Prefix matching does not override exact citation or complete exact keyword intent', engine.search('8-1703', { limit: 3 }).results[0]?.code === '8-1703' && engine.search('insurance', { limit: 3 }).results[0]?.code === '40-3104' && engine.search('no seatbelt', { limit: 3 }).results[0]?.code === '8-2503' && !engine.search('no insurance', { limit: 3 }).incomplete)
  check('Unknown full citations are still reported unknown', engine.search('8-9999', { limit: 3 }).unknownCitation === true && engine.search('KSA 99-1234', { limit: 3 }).unknownCitation === true)
  // Index completeness/integrity: every official statute and reference must be indexed exactly once by id.
  const statuteCodes = Object.keys(index.statutes ?? {})
  const docCodes = new Set(index.docs.map((d) => d.ksaCode).filter(Boolean))
  const missingStatuteDocs = statuteCodes.filter((c) => !docCodes.has(c))
  const docIds = index.docs.map((d) => d.id)
  check('Index contains a searchable document for every official statute (512)', missingStatuteDocs.length === 0 && statuteCodes.length === 512, `missing=${missingStatuteDocs.slice(0, 5).join(',')}`)
  check('Index contains every official reference document and no duplicate doc ids', (() => { const refIds = new Set(index.docs.map((d) => d.referenceId).filter(Boolean)); const refs = index.docs.filter((d) => d.referenceType); return refs.length === index.counts.references && refIds.size === refs.length && new Set(docIds).size === docIds.length })())
  // Structured terminology + reviewed statute guide integrity.
  check('Structured legal terminology dictionary has all supported categories and concepts', Object.keys(term.LEGAL_TERMINOLOGY).length >= 8 && term.TERMINOLOGY_CONCEPTS.length >= 8 && Object.keys(term.CONCEPT_EXCLUSIONS).length >= 8)
  const guides = JSON.parse(readFileSync(path.join(ROOT, 'data/statute-guides.json'), 'utf8')).guides
  check('Reviewed statute guides are source-shaped and do not label generic advice as statutory elements', Object.keys(guides).length >= 15 && Object.values(guides).every((g) => Array.isArray(g.requirements) && g.requirements.length > 0 && Array.isArray(g.documentation)) && !JSON.stringify(guides).includes('Establish:') && !JSON.stringify(guides).includes('Identify the vehicle, location and time in your report'))
  check('K.S.A. 8-1703 guide distinguishes warning-only subsection (a)(3)', guides['8-1703'] && /warning citation/i.test(JSON.stringify(guides['8-1703'])))
  // Scoped focus styling: parent container keeps the single rounded indicator; inner input loses outline/shadow; global focus-visible remains for accessibility.
  const brandCss = readFileSync(path.join(ROOT, 'app/brand.css'), 'utf8')
  const globalsCss = readFileSync(path.join(ROOT, 'app/globals.css'), 'utf8')
  check('Search input focus styles remove duplicate inner outline/shadow without disabling global focus-visible', /\.search-input:focus,\s*\.search-input:focus-visible\s*\{[^}]*outline:\s*none/.test(brandCss) && /\.search-bar:focus-within\s*\{[^}]*border-color/.test(brandCss) && /html\[data-theme='dark'\] \.search-bar:focus-within/.test(brandCss) && /:focus-visible\s*\{\s*outline:\s*2px solid var\(--accent\)/.test(brandCss) && !/^:focus-visible\s*\{\s*outline:\s*none/m.test(globalsCss) && !/^:focus-visible\s*\{\s*outline:\s*none/m.test(brandCss))
  check('Other composite search inputs keep a single visible focus indicator', /\.cal-search-wrap:focus-within\s*\{[^}]*box-shadow/.test(globalsCss) && /\.cal-search:focus,\s*\.cal-search:focus-visible\s*\{[^}]*outline:\s*none/.test(globalsCss) && /\.cit-field:focus,\s*\.cit-field:focus-visible/.test(globalsCss) && /\.admin-input:focus-visible/.test(brandCss))
  check('Reviewed statute guides match official captions and cite only indexed or in-text related laws', (() => { const statutes = JSON.parse(readFileSync(path.join(ROOT, 'data/statutes.json'), 'utf8')); return Object.entries(guides).every(([code, g]) => { if (!statutes[code]) return false; if (g.title && g.title.replace(/\.$/, '') !== String(statutes[code].title || '').replace(/\.$/, '')) return false; return (g.related || []).every((r) => statutes[r] || new RegExp(`\\b${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(statutes[code].text || '')) }) })())
  // Profile scope suggestion: relevant law outside My Profile is suggested, never silently included/changed.
  const scoped = engine.search('fail to use headlights', { scope: { chapters: ['21'], agencies: [] }, limit: 10 })
  check('Outside-profile relevant result is suggested without silently changing profile scope', !scoped.results.some((r) => r.code === '8-1703') && (scoped.outsideScope ?? []).some((r) => r.code === '8-1703'))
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
