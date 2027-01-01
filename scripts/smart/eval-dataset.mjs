// Structured, source-validated Smart Lookup evaluation dataset.
// Expectations are tied to official statute/regulation/reference records in
// the local verified data. This is automated source validation, not a claim
// of independent human legal review.
import { TEST_CASES } from './test-cases.mjs'

const A = (cat, queries, top1, extra = {}) => queries.map((q) => ({ q, cat, top1: Array.isArray(top1) ? top1 : [top1], ...extra }))

const AUTHORED = [
  ...A('headlights', [
    'fail to use headlights', 'failed to use headlights', 'failure to use headlights', 'failing to use headlights',
    'driving without headlights', 'driving at night without lights', 'headlights not turned on', 'headlamps not activated',
    'driving after sunset without lights', 'driving without headlights in reduced visibility', 'windshield wipers on but headlights off',
    'no headlights on at night', 'did not turn on headlights when wipers running', 'headlights off while driving in rain',
  ], 'c:8-1703'),
  ...A('headlights', [
    'failure to dim headlights', 'failed to dim headlights', 'did not dim high beams', 'high beams oncoming traffic',
    'did not dim lights for oncoming car', 'left high beams on behind another vehicle', 'failure to dim headlamps',
  ], 'c:8-1725'),
  ...A('headlights', [
    'defective headlamps', 'defective headlights', 'headlight out', 'one headlight not working', 'burnt out headlight',
    'inoperative headlamp', 'missing headlight', 'broken headlight',
  ], 'c:8-1705'),
  ...A('license', ['suspended license', 'driving while suspended', 'DWS', 'driving with a suspended license', 'license revoked while driving', 'DWLS'], 'c:8-262'),
  ...A('impaired', ['DUI', 'DWI', 'driving under the influence', 'impaired driving', 'drunk driving', 'driving high on drugs', 'operating vehicle over legal limit'], 'c:8-1567'),
  ...A('license', ['driving without ever having a license', 'never obtained a driver license', 'no valid drivers license', 'unlicensed driver', 'no DL'], 'c:8-235'),
  ...A('insurance', ['no insurance', 'uninsured vehicle', 'driving without insurance', 'failure to maintain insurance', 'no liability coverage'], 'c:40-3104'),
  ...A('traffic', ['ran a stop sign', 'rolled through stop sign', 'failed to stop at stop sign', 'blew through stop sign'], 'c:8-1528'),
  ...A('traffic', ['ran a red light', 'blew through red traffic signal', 'failed to obey red light', 'went through red signal'], 'c:8-1508'),
  ...A('traffic', ['speeding', 'exceeding maximum speed limit', 'driving too fast', 'over the speed limit'], 'c:8-1558'),
  ...A('seatbelt', ['no seatbelt', 'not wearing seat belt', 'failure to use seatbelt', 'unbuckled passenger'], 'c:8-2503'),
  ...A('theft', ['theft', 'shoplifting', 'stole merchandise', 'took items from store without paying', 'walked out without paying'], 'c:21-5801'),
  ...A('violent', ['battery', 'punched someone', 'hit another person', 'slapped someone'], 'c:21-5413'),
  ...A('violent', ['assault', 'threatened to hit someone', 'put someone in fear of immediate harm', 'raised fist at another person'], 'c:21-5412'),
  ...A('violent', ['criminal threat', 'threatened to kill someone', 'made threat of violence'], 'c:21-5415'),
  ...A('property', ['trespass', 'criminal trespass', 'entered private property without permission', 'remained on property after being told to leave'], 'c:21-5808'),
  ...A('property', ['vandalism', 'criminal damage to property', 'broke a window at a business', 'damaged someone else car'], 'c:21-5813'),
  ...A('wildlife', ['fishing without a license', 'no fishing license', 'fishing without a permit', 'caught fish without fishing license', 'angler has no license'], 'id:ref|kdwp:kdwp-fishing:9'),
  ...A('wildlife', ['exceeding creel limit', 'over the daily creel limit', 'too many fish kept', 'possession limit exceeded', 'over bag limit fishing'], ['id:ref|kdwp:kdwp-fishing:19', 'id:ref|kdwp:kdwp-fishing:16', 'id:ref|kdwp:kdwp-fishing:20'], { top1Prefix: ['ref|kdwp:kdwp-fishing:'] }),
  ...A('wildlife', ['hunting without a license', 'no hunting license', 'hunting without permit', 'hunter has no license'], 'id:ref|kdwp:kdwp-hunting:8'),
  ...A('wildlife', ['hunting out of season', 'hunting outside authorized season', 'closed season hunting', 'hunting during closed season'], ['id:ref|kdwp:kdwp-web-when-hunt:1', 'id:ref|kdwp:kdwp-web-when-hunt:9', 'id:ref|kdwp:kdwp-web-when-hunt:10', 'id:ref|kdwp:kdwp-hunting:103'], { top1Prefix: ['ref|kdwp:kdwp-web-when-hunt:'] }),
  ...A('boating', ['boating without life jacket', 'no personal flotation device', 'no PFD on boat', 'operating boat without required safety equipment', 'boat missing life jackets'], ['id:ref|kdwp:kdwp-boating:13', 'id:ref|kdwp:kdwp-boating:14', 'id:ref|kdwp:kdwp-boating:15', 'id:ref|kdwp:kdwp-boating:1', 'id:ref|kar:115-30-3', 'id:ref|kdwp:kdwp-web-boating-equipment:1']),
  ...A('boating', ['boating under the influence', 'BUI', 'operating boat while impaired', 'drunk boating'], ['c:32-1131']),
  ...A('traffic', ['driving too fast for rainy conditions', 'unsafe speed for weather', 'too fast for road conditions'], 'c:8-1557'),
  ...A('traffic', ['following too closely', 'tailgating', 'rear-ended another car'], 'c:8-1523'),
  ...A('traffic', ['improper lane change', 'crossed solid white line', 'weaving between lanes'], 'c:8-1524'),
  ...A('traffic', ['texting while driving', 'using cell phone while driving', 'distracted driving with phone'], ['c:8-15,111', 't:Use of a wireless communication device']),
  ...A('traffic', ['passing a stopped school bus', 'passed school bus with stop arm out'], 'c:8-1556'),
  ...A('traffic', ['failed to yield to ambulance', 'did not move over for emergency vehicle'], ['c:8-1530', 'c:8-1520a']),
  ...A('alcohol', ['minor in possession of alcohol', 'MIP', 'underage drinking'], 'c:21-5607'),
  ...A('alcohol', ['open container in vehicle', 'open beer in car', 'open liquor while driving'], 'c:8-1599'),
  ...A('criminal', ['possession of marijuana', 'weed possession', 'marijuana possession'], ['c:21-5706', 'c:21-36(a)06(b)(1)']),
  ...A('criminal', ['possession of methamphetamine', 'meth possession', 'crystal meth possession'], ['c:21-5706', 'c:65-4160(a)']),
  ...A('criminal', ['disorderly conduct', 'fighting in public', 'causing a public disturbance'], ['c:21-6203']),
  ...A('criminal', ['obstructing arrest', 'resisting arrest', 'interfered with police officer'], ['c:21-5229', 'c:21-5913', 'c:21-5904']),
  ...A('criminal', ['criminal damage to property', 'keyed a car', 'spray painted building'], 'c:21-5813'),
  ...A('procedure', ['failure to appear', 'FTA', 'missed court date'], ['c:21-5915']),
  ...A('negative', ['what is the weather tomorrow', 'best pizza in town', 'no crime was committed', 'not a crime', 'officer just asked directions'], [], { none: true }),
  ...A('ambiguous', ['dog', 'license', 'lights', 'threat', 'boat'], ['c:8-?' ]),
]

// Remove placeholder expectations from authored list; ambiguous/negative cases are
// handled explicitly so the dataset never encodes a fake citation expectation.
for (const c of AUTHORED) {
  if (c.top1?.some((x) => x.includes('?'))) {
    c.ambiguous = true
    c.top1 = []
  }
}

// Incremental typed-query dataset: each meaningful intermediate stage is
// checked. Early stages may legitimately return suggestions or broader
// results; once a query is specific enough the directly relevant law must be
// top-ranked. Expectations are tied to the official records in the index.
function buildIncrementalCases() {
  const cases = []
  const add = (cat, q, extra = {}) => cases.push({ q, cat: `incremental-${cat}`, source: 'incremental-typing', ...extra })
  const top = (cat, qs, top1, extra = {}) => qs.forEach((q) => add(cat, q, { top1: Array.isArray(top1) ? top1 : [top1], ...extra }))
  const phase = (cat, qs, extra = {}) => qs.forEach((q) => add(cat, q, extra))

  // Insurance — the original field failure and every intermediate keystroke.
  phase('insurance', ['no'], { incomplete: true, expectSuggestions: true })
  for (const q of ['no i', 'no in']) add('insurance', q, { incomplete: true, expectSuggestions: true, suggestionsInclude: ['no insurance'] })
  for (const q of ['no ins', 'no insu', 'no insur', 'no insura', 'no insuran', 'no insuranc']) {
    add('insurance', q, { top1: ['c:40-3104'], incomplete: true, suggestionsInclude: ['no insurance'] })
  }
  add('insurance', 'no insurance', { top1: ['c:40-3104'], incomplete: false })

  // License — suspended and no-valid-license stages.
  add('license', 'susp', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['suspended license'] })
  add('license', 'susp l', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['suspended license'] })
  top('license', ['susp li', 'susp lic', 'susp lice', 'susp licen', 'susp licens', 'susp license'], 'c:8-262', { incomplete: true })
  top('license', ['suspended license'], 'c:8-262')
  top('license', ['no va', 'no val', 'no vali', 'no valid'], 'c:8-235')
  top('license', ['no valid d', 'no valid dr', 'no valid driver', 'no valid drivers license', 'no valid driver license'], 'c:8-235')

  // Traffic headlights / signals / DUI.
  add('traffic', 'fail', { expectNonEmpty: true, expectSuggestions: true, suggestionsInclude: ['failed to signal'] })
  add('traffic', 'fail to', { incomplete: true, expectSuggestions: true })
  add('traffic', 'fail to s', { expectNonEmpty: true, suggestionsInclude: ['failed to signal'] })
  top('traffic', ['fail to si', 'fail to sig', 'fail to sign', 'fail to signa', 'fail to signal'], 'c:8-1548', { incomplete: true })
  top('traffic', ['failure to signal'], 'c:8-1548')
  top('traffic', ['fail to dim'], 'c:8-1725', { incomplete: true, suggestionsInclude: ['failure to dim headlights'] })
  top('traffic', ['failure to dim', 'failure to dim head'], 'c:8-1725', { incomplete: true })
  top('traffic', ['failure to dim headlights'], 'c:8-1725')
  add('traffic', 'headl', { incomplete: true, expectSuggestions: true, top5Any: ['c:8-1801', 'c:8-1705', 'c:8-1726', 'c:8-1725'] })
  add('traffic', 'headli', { incomplete: true, expectSuggestions: true, top5Any: ['c:8-1801', 'c:8-1705', 'c:8-1726', 'c:8-1725'] })
  top('traffic', ['headlight'], 'c:8-1726', { expectSuggestions: true })
  add('traffic', 'drunk', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['drunk driving'] })
  add('traffic', 'drunk d', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['drunk driving'] })
  add('traffic', 'drunk dr', { incomplete: true, expectSuggestions: true, suggestionsInclude: ['drunk driving'] })
  top('traffic', ['drunk driv', 'driving under', 'driving under the infl'], 'c:8-1567', { incomplete: true })
  top('traffic', ['driving under the influence'], 'c:8-1567')
  top('traffic', ['driving while susp'], 'c:8-262')
  top('traffic', ['driving without head'], 'c:8-1703')

  // Criminal conduct.
  add('criminal', 'crim', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['criminal trespass'] })
  add('criminal', 'crim t', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['criminal trespass'] })
  top('criminal', ['crim tr', 'crim tre', 'crim tres', 'criminal tres'], 'c:21-5808', { incomplete: true })
  top('criminal', ['criminal trespass'], 'c:21-5808')
  top('criminal', ['disord', 'disord c', 'disord co', 'disord con', 'disorderly con'], 'c:21-6203')
  top('criminal', ['disorderly conduct'], 'c:21-6203')
  top('criminal', ['shop lif', 'shop lift'], 'c:21-5801')
  add('criminal', 'shop', { incomplete: true, expectSuggestions: true })
  add('criminal', 'shop l', { incomplete: true, expectSuggestions: true })
  top('criminal', ['shoplifting'], 'c:21-5801')
  // Seatbelts (traffic) and alcohol conduct.
  top('traffic', ['no se', 'no seat', 'no seatb', 'no seatbe', 'no seatbel'], 'c:8-2503', { incomplete: true, expectSuggestions: true })
  top('traffic', ['no seatbelt'], 'c:8-2503')
  top('alcohol', ['open con'], 'c:8-1599', { incomplete: true })
  top('alcohol', ['open container'], 'c:8-1599')
  top('alcohol', ['minor in poss'], 'c:21-5607', { incomplete: true, suggestionsInclude: ['minor in possession'] })

  // Property, procedure and violent-conduct incomplete phrases.
  add('property', 'crim dam', { incomplete: true, expectNonEmpty: true, top5Any: ['c:21-5813'] })
  top('property', ['criminal damage', 'criminal damage to prop', 'criminal damage to property'], 'c:21-5813')
  top('property', ['one-way gla'], 'c:8-1749a', { incomplete: true })
  top('procedure', ['fail to app'], 'c:21-5915', { incomplete: true })
  top('procedure', ['failure to appear'], 'c:21-5915')
  top('violent', ['crim thr'], 'c:21-5415', { incomplete: true })
  top('violent', ['criminal threat'], 'c:21-5415')
  top('violent', ['assa', 'assau'], 'c:21-5412', { incomplete: true })
  top('violent', ['batt', 'batte', 'battery'], 'c:21-5413')

  // Wildlife / boating references.
  add('wildlife', 'fish', { expectNonEmpty: true, expectSuggestions: true })
  add('wildlife', 'fish l', { expectNonEmpty: true, suggestionsInclude: ['fishing license required'] })
  add('wildlife', 'fish li', { expectNonEmpty: true, incomplete: true, suggestionsInclude: ['fishing license required'] })
  top('wildlife', ['fish lic'], ['id:ref|kdwp:kdwp-fishing:9'], { incomplete: true, suggestionsInclude: ['fishing license required'] })
  top('wildlife', ['fishing lic', 'fishing license'], ['id:ref|kdwp:kdwp-web-fishing-licenses:1', 'id:ref|kdwp:kdwp-fishing:9'], { top5Any: ['id:ref|kdwp:kdwp-fishing:9'] })
  top('wildlife', ['fishing license requirements'], 'id:ref|kdwp:kdwp-fishing:9')
  top('wildlife', ['hunt lic', 'hunting license'], 'id:ref|kdwp:kdwp-hunting:8')
  add('boating', 'boat r', { expectNonEmpty: true, incomplete: true })
  add('boating', 'boat re', { expectNonEmpty: true, incomplete: true })
  top('boating', ['boat reg'], ['id:ref|kdwp:kdwp-boating:11', 'id:ref|kdwp:kdwp-boating:7'], { incomplete: true, suggestionsInclude: ['boat registration'] })
  top('boating', ['boat registration', 'boat registration requirements'], ['id:ref|kdwp:kdwp-boating:11', 'id:ref|kdwp:kdwp-boating:7'])

  // Partial statute / regulation / ordinance numbers.
  add('numbers', '8-17', { top1: ['c:8-1701'], top5Any: ['c:8-1703'], allCodePrefix: '8-17' })
  add('numbers', 'K.S.A. 8-17', { top1: ['c:8-1701'], allCodePrefix: '8-17' })
  add('numbers', '8-170', { top1: ['c:8-1701'], top5Any: ['c:8-1703', 'c:8-1705'], allCodePrefix: '8-170' })
  add('numbers', '8-1703', { top1: ['c:8-1703'] })
  add('numbers', '115-30', { top1: ['id:ref|kar:115-30-1'], allRefIdPrefix: 'ref|kar:115-30' })
  add('numbers', 'K.A.R. 115-30', { top1: ['id:ref|kar:115-30-1'], allRefIdPrefix: 'ref|kar:115-30' })
  add('numbers', '115-30-3', { top1: ['id:ref|kar:115-30-3'] })
  add('numbers', 'ord 666', { expectNonEmpty: true, allCity: { ordinance: '666' } })
  add('numbers', 'ord 6667 14', { expectNonEmpty: true, allCity: { ordinance: '6667', sectionPrefix: '14' } })
  add('numbers', '6667 14', { expectNonEmpty: true, allCity: { ordinance: '6667', sectionPrefix: '14' } })
  add('numbers', '6667', { expectNonEmpty: true, allCity: { ordinance: '6667' } })

  return cases
}

function normQ(q) { return String(q).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() }

export function buildMainDataset(index, statutesRaw) {
  const cases = []
  const seen = new Set()
  const push = (c) => {
    const key = normQ(c.q)
    if (!key || seen.has(key)) return
    seen.add(key)
    cases.push(c)
  }
  for (const c of TEST_CASES) push({ ...c, source: 'curated-core' })
  for (const c of AUTHORED) {
    if (c.none || c.ambiguous) { push({ ...c, source: 'authored-intent' }); continue }
    if (c.top1?.length) push({ ...c, source: 'authored-intent' })
  }
  for (const c of buildIncrementalCases()) push(c)
  const statutes = statutesRaw ?? index.statutes
  // Exact statute citations for every indexed official statute.
  for (const code of Object.keys(statutes).sort()) {
    push({ q: `K.S.A. ${code}`, cat: 'exact-citation-all', top1: [`c:${code}`], rank: 1, source: 'official-statute' })
  }
  // Exact official statute captions (only where title is unique and meaningful).
  const titleMap = new Map()
  for (const [code, s] of Object.entries(statutes)) {
    const title = String(s.title ?? '').replace(/\s+/g, ' ').trim().replace(/\.$/, '')
    const key = normQ(title)
    if (!key || key.length < 12) continue
    const arr = titleMap.get(key) ?? []
    arr.push({ code, title })
    titleMap.set(key, arr)
  }
  for (const [, arr] of titleMap) {
    if (arr.length !== 1) continue
    push({ q: arr[0].title, cat: 'exact-title-all', top1: [`c:${arr[0].code}`], rank: 1, source: 'official-statute' })
  }
  // Exact reference citations (K.A.R., KDWP, federal, case law). Only unique citation strings.
  const refMap = new Map()
  for (const d of index.docs.filter((x) => x.referenceType)) {
    const cite = String(d.referenceCitation ?? '').trim()
    if (!cite) continue
    const arr = refMap.get(cite) ?? []
    arr.push(d)
    refMap.set(cite, arr)
  }
  for (const [cite, docs] of refMap) {
    if (docs.length !== 1) continue
    push({ q: cite, cat: 'exact-reference-citation', top1: [`id:${docs[0].id}`], rank: 1, source: 'official-reference' })
  }
  // Unique federal statute citations without the part suffix.
  const fedMap = new Map()
  for (const d of index.docs.filter((x) => x.referenceType === 'federal')) {
    const base = String(d.referenceId ?? '').split(':').slice(0, 2).join(':')
    const cite = String(d.referenceCitation ?? '').split(' · ')[0].trim()
    if (!base || !cite) continue
    const arr = fedMap.get(base) ?? { cite, ids: [] }
    arr.ids.push(d.id)
    fedMap.set(base, arr)
  }
  for (const [, v] of fedMap) {
    push({ q: v.cite, cat: 'exact-federal-citation', top1: v.ids.map((id) => `id:${id}`), rank: 1, source: 'official-reference' })
  }
  return cases
}

// Held-out set: authored before final tuning, never used for ranking weights.
export function buildHeldOutDataset(index) {
  const cases = []
  const seen = new Set()
  const push = (c) => { const k = normQ(c.q); if (k && !seen.has(k)) { seen.add(k); cases.push(c) } }
  const add = (cat, qs, top1, extra = {}) => qs.forEach((q) => push({ q, cat: `held-${cat}`, top1: Array.isArray(top1) ? top1 : [top1], ...extra }))
  add('headlights', ['driver forgot to turn on headlights after dark', 'vehicle traveling at night with no lights on', 'car lights not on in fog', 'windshield wipers going but no headlights', 'drove after sunset with headlamps off'], 'c:8-1703')
  add('headlights', ['driver kept high beams on approaching oncoming car', 'did not switch to low beams within 500 feet', 'bright lights glaring into oncoming driver eyes'], 'c:8-1725')
  add('headlights', ['car has only one working head lamp', 'headlamp burned out', 'broken head light'], 'c:8-1705')
  add('traffic', ['motorist did not come to a full stop at the stop sign', 'yielded to traffic after stop sign failure'], 'c:8-1528')
  add('traffic', ['motorist drove through a steady red signal', 'failed to stop for red traffic light'], 'c:8-1508')
  add('traffic', ['vehicle exceeding posted maximum speed', 'driver going over limit'], 'c:8-1558')
  add('traffic', ['tailgating another driver', 'following vehicle too close'], 'c:8-1523')
  add('traffic', ['used smartphone while operating vehicle', 'texting behind the wheel'], ['c:8-15,111', 't:Use of a wireless communication device'])
  add('license', ['operating motor vehicle with suspended driving privileges', 'driving after license revocation'], 'c:8-262')
  add('license', ['person driving who never had drivers license', 'operated car unlicensed'], 'c:8-235')
  add('license', ['operating uninsured automobile', 'driver could not show liability insurance'], 'c:40-3104')
  add('impaired', ['driver appeared intoxicated behind wheel', 'operating car under influence of drugs', 'motorist with BAC above .08'], ['c:8-1567', 'c:8-1567a'])
  add('seatbelt', ['driver not buckled up', 'occupant without seat belt'], 'c:8-2503')
  add('criminal', ['person took merchandise without paying', 'shop lifter concealed items', 'took money from someone'], 'c:21-5801')
  add('criminal', ['person struck another with fist', 'fight resulted in physical contact'], 'c:21-5413')
  add('criminal', ['person threatened immediate harm', 'threatened to punch someone'], 'c:21-5412')
  add('criminal', ['subject damaged another person property', 'broke car window'], 'c:21-5813')
  add('criminal', ['person entered land after being told not to enter', 'remaining on posted property'], 'c:21-5808')
  add('criminal', ['possession of controlled substance marijuana', 'had cannabis'], ['c:21-5706', 'c:21-36(a)06(b)(1)'])
  add('wildlife', ['person fishing without valid license', 'no fishing permit while angling'], 'id:ref|kdwp:kdwp-fishing:9')
  add('wildlife', ['person hunting without required hunting license', 'hunter lacked license'], 'id:ref|kdwp:kdwp-hunting:8')
  add('boating', ['boat operator without personal flotation devices aboard', 'no life jackets on vessel'], ['id:ref|kdwp:kdwp-boating:13', 'id:ref|kdwp:kdwp-boating:14', 'id:ref|kdwp:kdwp-boating:15', 'id:ref|kar:115-30-3', 'id:ref|kdwp:kdwp-web-boating-equipment:1'])
  add('boating', ['operator intoxicated while boating', 'boat BUI'], ['c:32-1131'])
  add('negative', ['recipe for banana bread', 'capital of France', 'what time is sunset', 'no offense occurred'], [], { none: true })
  add('ambiguous', ['lights', 'license', 'registration', 'dog', 'threat'], [], { ambiguous: true })
  // Alternate citation formatting for a deterministic subset of statutes.
  const codes = Object.keys(index.statutes ?? {}).sort()
  for (let i = 0; i < codes.length; i += 3) {
    const code = codes[i]
    const numeric = code.replace(/,/g, '')
    push({ q: i % 2 ? `KSA ${numeric}` : `ksa ${numeric}`, cat: 'held-alt-citation', top1: [`c:${code}`], source: 'official-statute' })
  }
  return cases
}

export function datasetSummary(cases) {
  const cats = {}
  for (const c of cases) cats[c.cat] = (cats[c.cat] ?? 0) + 1
  return { total: cases.length, categories: cats, sources: [...new Set(cases.map((c) => c.source ?? 'curated'))] }
}
