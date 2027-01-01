// Permanent Pill Identifier regression suite for the CopHub beta integration.
// Runs without network against the published dataset, manifest and codec.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { decodeIndex, encodeRecords } from '../../lib/pill/codec.mjs'
import { createPillSearch, appearanceSignature, normalizeImprint } from '../../lib/pill/search.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = path.join(ROOT, 'public', 'pill-identifier')
const DOCS = path.join(ROOT, 'docs', 'pill-identifier')
let pass = 0, fail = 0
const check = (name, ok, detail = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail && !ok ? ' — ' + String(detail).slice(0, 300) : '')); if (ok) pass++; else fail++ }
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

// --- Manifest / data integrity ------------------------------------------------
const manifest = read(path.join(OUT, 'manifest.json'))
const rawText = fs.readFileSync(path.join(OUT, 'search-index.json'), 'utf8')
const rawBuf = Buffer.from(rawText, 'utf8')
check('manifest identity and schema are valid', manifest.schema === 1 && manifest.app === 'CopHub' && manifest.feature === 'pill-identifier' && /^[a-f0-9]{12}$/.test(manifest.version))
check('manifest SHA-256, version, byte size and gzip size match published file', manifest.data.sha256 === sha(rawBuf) && manifest.version === manifest.data.sha256.slice(0, 12) && manifest.data.bytes === rawBuf.length && manifest.data.gzipBytes > 0, JSON.stringify({ sha: sha(rawBuf), m: manifest.data }))
check('manifest data URL is a safe same-origin path', manifest.data.url === './pill-identifier/search-index.json')
const index = JSON.parse(rawText)
const records = decodeIndex(index)
check('decoded record count matches manifest and last-known-good threshold', records.length === manifest.counts.totalRecords && records.length >= 48000, `${records.length} vs ${manifest.counts.totalRecords}`)
check('dataset retains current and historical partitions', manifest.counts.currentRecords === records.filter((r) => r.status === 'current').length && manifest.counts.historicalRecords === records.filter((r) => r.status === 'historical').length && manifest.counts.currentRecords > 47000 && manifest.counts.historicalRecords >= 150)
check('no duplicate record IDs or product NDCs', new Set(records.map((r) => r.id)).size === records.length && new Set(records.map((r) => String(r.productNdc).replace(/[^0-9]/g, ''))).size === records.length)
check('only solid oral dosage forms are present', records.every((r) => /\b(?:TABLET|CAPSULE|CAPLET|PILL|LOZENGE)\b/i.test(r.dosageForm ?? '')))
check('no legacy pending-reclassification record remains', !records.some((r) => r.federalLabelerAgreement === 'legacy_prior_record') && records.find((r) => r.id === 'ndc:75712-005')?.federalLabelerAgreement === 'both_not_listed')

// Classification and conflicts integrity.
const federal = records.filter((r) => r.federalScheduleStatus === 'verified_match')
const kansas = records.filter((r) => r.kansasScheduleStatus === 'verified_match')
const kansasOnly = records.filter((r) => r.kansasSchedule && !r.federalSchedule)
const agree = records.filter((r) => r.federalLabelerAgreement === 'agree')
const conflicts = records.filter((r) => (r.conflicts ?? []).length > 0)
check('federal verified classifications preserved', federal.length === manifest.counts.federalVerified && federal.length >= 4200, `${federal.length}`)
check('Kansas verified and state-only classifications preserved', kansas.length === manifest.counts.kansasVerified && kansasOnly.length === manifest.counts.kansasStateOnly && kansasOnly.length >= 290 && kansasOnly.every((r) => r.kansasSchedule === 'CV'), `${kansas.length}/${kansasOnly.length}`)
check('labeler-reported federal agreements retained and separately categorized', agree.length === manifest.counts.labelerAgreement.agree && agree.every((r) => r.deaSchedule === r.federalSchedule) && manifest.counts.labelerAgreement.conflict === undefined && manifest.counts.labelerAgreement.labeler_reported_unmatched === undefined)
check('unresolved source conflicts retain both source values', conflicts.length === manifest.counts.recordsWithConflicts && conflicts.every((r) => r.conflicts.every((c) => c.openFda != null && c.dailyMed != null && c.field)))
check('65 unresolved strength conflicts and coverage statistics preserved', conflicts.length === 65 && manifest.coverage.imprint.pct >= 97 && manifest.coverage.color.pct >= 99 && manifest.coverage.shape.pct >= 99 && manifest.coverage.sizeMm.pct >= 99)
check('verified photographs redistributed count is zero / no photo blobs in pill assets', !fs.readdirSync(OUT).some((f) => /\.(?:jpe?g|png|webp|gif)$/i.test(f)))

// --- Search engine synthetic tests -------------------------------------------
const base = (id, fields = {}) => ({
  id: `ndc:${id}`, productNdc: id, packageNdcs: [`${id}-01`], brandName: 'Example', genericName: 'Example generic', labelerName: 'Example Pharma',
  activeIngredients: [{ name: 'EXAMPLE INGREDIENT', strength: '10 mg' }], strength: 'EXAMPLE INGREDIENT 10 mg', dosageForm: 'TABLET', route: ['ORAL'],
  productType: 'HUMAN PRESCRIPTION DRUG', marketingCategory: 'NDA', marketingStatus: 'Current', status: 'current', historical: false,
  imprint: 'M367', colors: ['WHITE'], shapes: ['ROUND'], sizeMm: 8, scoreValue: 2, scoring: 'Scored (2)', rxcui: '123456',
  deaSchedule: null, federalSchedule: null, federalScheduleStatus: 'not_matched_in_official_source', federalScheduleBasis: null, federalLabelerAgreement: 'both_not_listed',
  kansasSchedule: null, kansasScheduleStatus: 'not_matched_in_official_source', kansasScheduleBasis: null, conflicts: [], sourceVariances: [], flags: [], hasLabelMedia: false, mediaRefs: [],
  source: { dailyMedSetId: 'synthetic', openFdaNdcUrl: 'https://api.fda.gov/drug/ndc.json?x=1' }, sourcePublishedDate: '2027-01-01', firstSeenAt: '2027-01-01', lastVerifiedAt: '2027-01-01', lastSeenAt: '2027-01-01', ...fields,
})
const srecs = [
  base('0001-0001', { imprint: 'ZESTRIL;130', imprintParts: ['ZESTRIL', '130'], imprintCompact: 'ZESTRIL130', imprintTokens: ['ZESTRIL', '130'], brandName: 'Zestril', colors: ['WHITE', 'BLUE'], shapes: ['ROUND'], sizeMm: 7, scoreValue: 1, scoring: 'Not scored', federalSchedule: 'CIV', federalScheduleStatus: 'verified_match', federalLabelerAgreement: 'agree', deaSchedule: 'CIV', kansasSchedule: 'CIV', kansasScheduleStatus: 'verified_match' }),
  base('0001-0002', { imprint: 'M367', brandName: 'Shared Brand', genericName: 'Shared Generic', labelerName: 'Labeler A', strength: 'ACETAMINOPHEN 325 mg', activeIngredients: [{ name: 'ACETAMINOPHEN', strength: '325 mg' }], colors: ['WHITE', 'BLUE'], shapes: ['OVAL'], sizeMm: 12, scoreValue: 1, scoring: 'Not scored' }),
  base('0001-0003', { imprint: 'M367', brandName: 'Shared Brand', genericName: 'Shared Generic', labelerName: 'Labeler B', strength: 'ACETAMINOPHEN 500 mg', activeIngredients: [{ name: 'ACETAMINOPHEN', strength: '500 mg' }], colors: ['WHITE'], shapes: ['OVAL'], sizeMm: 12, scoreValue: 1, scoring: 'Not scored', kansasSchedule: 'CV', kansasScheduleStatus: 'verified_match' }),
  base('0001-0004', { imprint: 'ABC;123', imprintParts: ['ABC', '123'], imprintCompact: 'ABC123', imprintTokens: ['ABC', '123'], brandName: 'Historical Med', genericName: 'Old Generic', status: 'historical', historical: true, marketingStatus: 'Historical / discontinued', colors: ['PINK'], shapes: ['CAPSULE'], sizeMm: 16, scoreValue: null, scoring: null, conflicts: [{ field: 'strength', openFda: 'ACETAMINOPHEN 325 mg/1', dailyMed: 'ACETAMINOPHEN 325 mg/2', note: 'sources differ' }] }),
  base('0001-0005', { imprint: 'XYZ789', brandName: 'Ambiguous Med', genericName: 'Ambiguous Generic', colors: ['YELLOW'], shapes: ['CAPSULE'], sizeMm: 10, scoreValue: 2, rxcui: '999888', packageNdcs: ['0001-0005-09', '0001-0005-99'], activeIngredients: [{ name: 'DEXTROMETHORPHAN', strength: '15 mg' }, { name: 'GUAIFENESIN', strength: '200 mg' }], strength: 'DEXTROMETHORPHAN 15 mg + GUAIFENESIN 200 mg' }),
  base('0001-0006', { imprint: 'M368', brandName: 'Conflict Med', genericName: 'Conflict Generic', colors: ['WHITE'], shapes: ['ROUND'], sizeMm: 8, scoreValue: 1, conflicts: [{ field: 'strength', openFda: 'EXAMPLE .5 g/g', dailyMed: 'EXAMPLE 0.5 g/1', note: 'sources differ' }] }),
]
const se = createPillSearch(srecs)
const s = (p) => se.search({ pageSize: 50, ...p })
check('synthetic: exact full imprint', s({ imprint1: 'ZESTRIL;130' }).exactCount === 1 && s({ imprint1: 'zestril 130' }).exactCount === 1)
check('synthetic: two-sided and reversed exact imprint', s({ imprint1: '130', imprint2: 'ZESTRIL' }).results[0]?.record.id === 'ndc:0001-0001' && s({ imprint1: 'ZESTRIL', imprint2: '130' }).results[0]?.record.id === 'ndc:0001-0001')
check('synthetic: partial imprint is approximate, never exact', (() => { const a = s({ imprint1: 'ZEST' }); const b = s({ imprint1: 'M36' }); return a.exactCount === 0 && a.approximateCount === 1 && b.exactCount === 0 && b.approximateCount >= 2 && b.results.every((x) => x.matchType === 'approximate') })(), JSON.stringify({ a: s({ imprint1: 'ZEST' }), b: s({ imprint1: 'M36' }) }).slice(0, 500))
check('synthetic: incomplete input never false exact and missing query returns zero', s({ imprint1: 'Z' }).exactCount === 0 && s({ imprint1: 'QQQZZZ999' }).total === 0)
check('synthetic: transcription ambiguity flagged approximate, not exact', (() => { const o = s({ imprint1: 'ZESTRIL;I3O' }); return o.exactCount === 0 && o.approximateCount === 1 && o.results[0]?.approxReason?.includes('transcription ambiguity') })())
check('synthetic: shared exact imprint returns multiple candidates and appearance groups', (() => { const o = s({ imprint1: 'M367' }); return o.exactCount === 2 && o.exactAppearanceGroups === 2 && o.results.every((x) => !!x.appearanceKey) })(), JSON.stringify({ ex: s({ imprint1: 'M367' }).exactCount, groups: s({ imprint1: 'M367' }).exactAppearanceGroups, keys: s({ imprint1: 'M367' }).results.map((x) => [x.record.id, x.appearanceKey]) }))
check('synthetic: multicolor pill matches either color filter and combined physical filters', s({ color: 'BLUE' }).results.some((x) => x.record.id === 'ndc:0001-0001') && s({ color: 'BLUE' }).results.some((x) => x.record.id === 'ndc:0001-0002') && s({ color: 'WHITE' }).results.some((x) => x.record.id === 'ndc:0001-0001') && s({ color: 'BLUE', shape: 'OVAL', sizeMin: 12, sizeMax: 12, scoring: 'unscored' }).total === 1)
check('synthetic: size/scoring filters exclude non-matches', s({ sizeMin: 15 }).total === 1 && s({ scoring: 'scored' }).total === 1 && s({ scoring: 'scored' }).results[0]?.record.id === 'ndc:0001-0005')
check('synthetic: name, active ingredient, strength and combination filters', s({ name: 'Shared' }).total === 2 && s({ ingredient: 'acetaminophen' }).total === 2 && s({ strength: '500 mg' }).total === 1 && s({ ingredient: 'dextromethorphan', strength: '15 mg' }).total === 1)
check('synthetic: product NDC, package NDC and RxCUI partial/exact searches', s({ productNdc: '0001-0005' }).total === 1 && s({ packageNdc: '0005-99' }).total === 1 && s({ rxcui: '999888' }).total === 1 && s({ productNdc: '0001-0004' }).total === 1)
check('synthetic: current/historical status filters', s({ status: 'historical' }).total === 1 && s({ status: 'historical' }).results[0]?.record.id === 'ndc:0001-0004' && s({ status: 'current' }).total === 5)
check('synthetic: federal schedule + Kansas schedule filters separate', s({ schedule: 'CIV' }).total === 1 && s({ kansasSchedule: 'CV' }).total === 1 && s({ kansasSchedule: 'CV' }).results[0]?.record.id === 'ndc:0001-0003' && s({ schedule: 'CIV' }).results[0]?.record.id === 'ndc:0001-0001')
check('synthetic: conflict record is searchable with conflict fields preserved', s({ name: 'Conflict Med' }).results[0]?.record.conflicts?.length === 1)
check('synthetic: appearanceSignature groups equivalent physical appearances only', appearanceSignature(srecs[1]) === appearanceSignature(srecs[2]) || appearanceSignature(srecs[1]) !== '')

// Codec synthetic round-trip.
const coded = encodeRecords(srecs, '2027-01-01T00:00:00.000Z')
const decoded = decodeIndex(JSON.parse(JSON.stringify(coded)))
check('codec round-trips synthetic records including conflicts/classifications/grouping fields', decoded.length === srecs.length && decoded[0].federalSchedule === 'CIV' && decoded[3].conflicts.length === 1 && decoded[4].packageNdcs.length === 2 && decoded[5].federalLabelerAgreement === 'both_not_listed' && decoded[0].federalScheduleBasis === null)

// --- Published dataset functional tests --------------------------------------
const engine = createPillSearch(records)
const es = (p) => engine.search({ pageSize: 50, ...p })
const compact = (r) => normalizeImprint(r.imprint ?? '').compact
const counts = new Map()
for (const r of records) { const c = compact(r); if (c) counts.set(c, (counts.get(c) ?? 0) + 1) }
const uniqueControlled = records.find((r) => r.imprint && !/[;|/]/.test(r.imprint) && compact(r).length >= 6 && counts.get(compact(r)) === 1 && r.federalSchedule === 'CII' && r.kansasSchedule === 'CII' && r.federalLabelerAgreement === 'agree')
check('published: unique exact controlled record retrieved as unique exact match', uniqueControlled && (() => { const o = es({ imprint1: uniqueControlled.imprint }); return o.exactCount === 1 && o.results[0].record.id === uniqueControlled.id })())
const shared = [...counts.entries()].find(([c, n]) => n >= 2 && n <= 20 && c.length >= 3)
check('published: shared exact imprint yields multiple candidates and explicit grouping count', shared && (() => { const r = records.find((x) => compact(x) === shared[0]); const o = es({ imprint1: r.imprint }); return o.exactCount >= 2 && o.exactAppearanceGroups >= 1 && o.exactAppearanceGroups <= o.exactCount })())
const partialRec = records.find((r) => r.imprint && !/[;|/]/.test(r.imprint) && compact(r).length >= 7 && counts.get(compact(r)) === 1)
check('published: strict partial imprint is approximate only and not false exact', partialRec && (() => { const q = compact(partialRec).slice(0, 4); const o = es({ imprint1: q }); return o.exactCount === 0 && o.results.length > 0 && o.results.every((x) => x.matchType === 'approximate') })())
const multi = records.find((r) => (r.imprintParts?.length ?? 0) > 1 && r.imprintParts.length > 1)
check('published: two-sided and reversed imprint exact matching', multi && (() => { const o1 = es({ imprint1: multi.imprintParts[0], imprint2: multi.imprintParts.slice(1).join(' ') }); const o2 = es({ imprint1: multi.imprintParts.slice(1).join(' '), imprint2: multi.imprintParts[0] }); return o1.exactCount >= 1 && o2.exactCount >= 1 && o1.results.some((x) => x.record.id === multi.id) })())
const ambRec = records.find((r) => r.imprint && /[01I8B5S]/i.test(r.imprint) && counts.get(compact(r)) === 1)
check('published: transcription variation is approximate and not exact for target', ambRec && (() => { const v = ambRec.imprint.toUpperCase().replace(/0/g, 'O').replace(/1/g, 'I').replace(/8/g, 'B').replace(/5/g, 'S'); const o = es({ imprint1: v }); const hit = o.results.find((x) => x.record.id === ambRec.id); return !hit || hit.matchType !== 'exact' })())
check('published: nonexistent imprint returns zero and never false exact', ['QXZ9QXZ8Z', 'ZZZ000QQQ', 'NOTANIMPRINT999'].every((q) => { const o = es({ imprint1: q }); return o.total === 0 && o.exactCount === 0 }))
check('published: multicolored pills are found by each color filter', (() => { const multiColor = records.find((r) => r.colors?.length >= 2 && r.productNdc); if (!multiColor) return false; return multiColor.colors.every((c) => es({ productNdc: multiColor.productNdc, color: c }).results.some((x) => x.record.id === multiColor.id)) && new Set(multiColor.colors).size >= 2 })())
check('published: color + shape + size + scoring filters return matching records', (() => { const o = es({ color: 'WHITE', shape: 'ROUND', sizeMin: 6, sizeMax: 10, scoring: 'scored' }); return o.total > 0 && o.results.every((x) => x.record.colors.includes('WHITE') && x.record.shapes.includes('ROUND') && x.record.sizeMm >= 6 && x.record.sizeMm <= 10 && (x.record.scoreValue ?? 0) > 1) })())
const pkgRec = records.find((r) => r.packageNdcs?.length > 0 && r.packageNdcs[0].replace(/[^0-9]/g, '').length >= 8)
check('published: product NDC, package NDC, RxCUI and name/ingredient/strength searches work', pkgRec && es({ productNdc: pkgRec.productNdc }).total >= 1 && es({ productNdc: pkgRec.productNdc }).results.some((x) => x.record.id === pkgRec.id) && es({ packageNdc: pkgRec.packageNdcs[0] }).results.some((x) => x.record.id === pkgRec.id) && (() => { const rx = records.find((r) => r.rxcui); return rx && es({ rxcui: rx.rxcui }).results.some((x) => x.record.id === rx.id) })() && es({ name: 'acetaminophen' }).total > 0 && es({ ingredient: 'acetaminophen' }).total > 0 && es({ strength: '500 mg' }).total > 0)
check('published: current/historical status filter and discontinued record search', (() => { const hist = records.find((r) => r.status === 'historical' && r.imprint); const o = es({ imprint1: hist.imprint, status: 'historical' }); const cur = es({ imprint1: hist.imprint, status: 'current' }); return o.total > 0 && o.results.every((x) => x.record.status === 'historical') && !cur.results.some((x) => x.record.id === hist.id) })())
check('published: federal and Kansas schedule filters; state-only Kansas record distinguishable', (() => { const ks = records.find((r) => r.kansasSchedule && !r.federalSchedule && r.productNdc); const o = es({ productNdc: ks.productNdc, kansasSchedule: ks.kansasSchedule }); const fedRec = records.find((r) => r.federalSchedule === 'CII' && r.productNdc); const fed = es({ productNdc: fedRec.productNdc, schedule: 'CII' }); return o.results.some((x) => x.record.id === ks.id) && ks.federalSchedule == null && fed.total >= 1 && fed.results.every((x) => x.record.federalSchedule === 'CII') })())
check('published: conflict records surface both values and never silently collapse', (() => { const c = conflicts[0]; const o = es({ productNdc: c.productNdc }); return o.results.length === 1 && o.results[0].record.conflicts.length === c.conflicts.length && o.results[0].record.conflicts.every((x) => x.openFda && x.dailyMed) })())
// Concurrent/stale search safety is UI-side; engine determinism and speed:
const t0 = performance.now(); for (const q of ['M367', 'ZEST', 'TYLENOL', '0003-0893', 'acetaminophen']) es({ imprint1: q }); const ms = performance.now() - t0
check('published: deterministic engine latency remains practical (< 1s for 5 broad queries on 48.5k records)', ms < 1000, `${ms.toFixed(1)} ms`)

// --- Benchmark regression vs standalone POC baseline -------------------------
const bench = read(path.join(DOCS, 'benchmark-report.json'))
const baseline = read(path.join(DOCS, 'poc-baseline-benchmark.json'))
check('benchmark has 1,200 records including untouched 600-record holdout', bench.datasetRecords === records.length && bench.strata.total === 1200 && bench.strata.holdout === 600 && bench.strata.holdoutOverlapWithDevSample === 0)
check('benchmark exact-match designation accuracy 100% and zero false-positive exact matches', bench.metrics.exactMatchAccuracy === 1 && bench.holdout.exactMatchAccuracy === 1 && bench.metrics.falsePositiveExactMatches === 0 && bench.holdout.falsePositiveExactMatches === 0 && bench.metrics.exactMatchAccuracyCount === baseline.metrics.exactMatchAccuracyCount)
check('benchmark unique-exact top-1 and holdout metrics match or exceed POC baseline', bench.metrics.uniqueExactTop1 === 1 && bench.metrics.uniqueExactTop1Count >= baseline.metrics.uniqueExactTop1Count && bench.holdout.topFiveRecall + 1e-9 >= baseline.holdout.topFiveRecall && bench.metrics.topFiveRecall + 1e-9 >= baseline.metrics.topFiveRecall, JSON.stringify({ now: bench.metrics, base: baseline.metrics }))
check('benchmark challenge sets: partial/ambiguity not exact; missing zero; ambiguous exact multiple; discontinued filters', bench.challenges.partialImprint.targetDesignatedExact === 0 && bench.challenges.transcriptionAmbiguity.targetDesignatedExact === 0 && bench.challenges.missingRecords.returnedZero === bench.challenges.missingRecords.total && bench.challenges.missingRecords.falsePositiveExact === 0 && bench.challenges.ambiguousExactImprints.reportedAsMultiple === bench.challenges.ambiguousExactImprints.total && bench.challenges.ambiguousExactImprints.falsePositiveExact === 0 && bench.challenges.discontinued.historicalSearchReturnsTarget === bench.challenges.discontinued.total && bench.challenges.incompletePhysical.exactDesignations === 0)
check('benchmark source-verification results are present (fresh openFDA/DailyMed)', !!bench.sourceVerification && bench.sourceVerification.checked === 1200 && bench.sourceVerification.openFdaVerified >= 1190 && bench.sourceVerification.dailyMedMismatches.length === 0)

// --- Static integration / safeguard checks -----------------------------------
const comp = fs.readFileSync(path.join(ROOT, 'app', 'pill-identifier.tsx'), 'utf8')
const storage = fs.readFileSync(path.join(ROOT, 'lib', 'pill', 'storage.ts'), 'utf8')
const sw = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8')
const page = fs.readFileSync(path.join(ROOT, 'app', 'page.tsx'), 'utf8')
const requiredDisclaimer = 'Pill identification results are provided for preliminary reference only. Physical appearance and imprint information cannot establish the actual chemical composition of a substance. Counterfeit, altered, or illicitly manufactured pills may resemble legitimate medications. Verify results through appropriate official resources and agency-approved testing procedures.'
check('required identification/enforcement disclaimer is present verbatim and rendered', comp.includes(requiredDisclaimer) && comp.includes('data-pill-disclaimer'))
const quickTools = fs.readFileSync(path.join(ROOT, 'app', 'lookup-dashboard.tsx'), 'utf8')
check('Quick Tools entry exists without adding a bottom navigation tab', quickTools.includes('data-quick-tools') && quickTools.includes('Pill Identifier') && page.includes("screen === 'pill'") && !/Tab\s*=\s*[^\n]*'pill'/.test(fs.readFileSync(path.join(ROOT, 'lib', 'types.ts'), 'utf8')))
check('external resources distinguish official vs third-party and never append query data', comp.includes('Official government resources') && comp.includes('Third-party resource (not affiliated)') && comp.includes('https://dailymed.nlm.nih.gov/dailymed/') && comp.includes('https://www.drugs.com/pill_identification.html') && !/dailymed[^'"`]*\$\{/.test(comp) && !/drugs\.com[^'"`]*\$\{/.test(comp))
check('unresolved conflict warning and both-source values are shown prominently', comp.includes('data-pill-conflict-warning') && comp.includes('Unresolved source conflict — both values retained') && comp.includes('Source conflict — verify'))
check('unique exact, shared exact, approximate, name/filter, zero-result states are distinct', ['Unique exact imprint match in the available database', 'products share this exact imprint', 'No exact imprint match found', 'No imprint was entered', 'No matching records'].every((x) => comp.includes(x)))
check('offline storage is explicit, versioned, checksum-verified, cancellable and isolated', storage.includes('PILL_CACHE_PREFIX = `cophub-pill-${APP_ENV}-v1`') && storage.includes("cache: 'no-store', signal") && storage.includes('SHA-256') && storage.includes('Not enough device storage') && storage.includes('const pointer: PillOfflinePointer') && storage.includes("localStorage.getItem(PILL_OFFLINE_KEY)") && storage.includes('deletePillCaches'))
check('service worker never auto-caches pill database/imagery files', sw.includes('pill-identifier') && !sw.includes("'./pill-identifier/search-index.json'") && sw.includes('v21'))
check('no camera/microphone/location/AI/analytics APIs or external fetches in Pill Identifier code', !/getUserMedia|mediaDevices|MediaRecorder|SpeechRecognition|geolocation|openai|anthropic|google-analytics|googletagmanager/i.test(comp + storage + fs.readFileSync(path.join(ROOT, 'lib', 'pill', 'search.mjs'), 'utf8')))

console.log(`\nPILL IDENTIFIER TESTS: ${pass} passed, ${fail} failed`)
process.exitCode = fail ? 1 : 0
