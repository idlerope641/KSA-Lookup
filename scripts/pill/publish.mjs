// Validate and publish the upstream CopHub Pill Identifier dataset into the
// CopHub static app tree. Runs in GitHub Actions cloud runners only.
//
// - Reads compact normalized upstream data (no raw pharmaceutical archives).
// - Re-validates integrity, coverage, classifications, conflicts and benchmark gates.
// - Applies reliable source-evidence reclassification to the one legacy record.
// - Preserves record timestamps for unchanged records so the 20 MB search index only
//   changes when data materially changes; writes a versioned SHA-256 manifest.
// - Fail-closed: any validation failure leaves the last known good published files intact.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { encodeRecords, decodeIndex } from '../../lib/pill/codec.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = path.join(ROOT, 'public', 'pill-identifier')
const DOCS = path.join(ROOT, 'docs', 'pill-identifier')
const STATE = path.join(ROOT, 'data', 'pill-identifier')
const INDEX_FILE = path.join(OUT, 'search-index.json')
const MANIFEST_FILE = path.join(OUT, 'manifest.json')
const STATUS_FILE = path.join(STATE, 'status.json')
const args = process.argv.slice(2)
const arg = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
const UPSTREAM = path.resolve(arg('--source', process.env.PILL_UPSTREAM_DIR || '../pill-id-poc'))
const ALLOW_DECLINE = Math.max(0, Number(arg('--max-decline-pct', process.env.PILL_MAX_DECLINE_PCT || '2')))
const MIN_RECORDS = Number(process.env.PILL_MIN_RECORDS || 45000)
const MIN_FEDERAL = Number(process.env.PILL_MIN_FEDERAL_VERIFIED || 4000)
const MIN_KANSAS = Number(process.env.PILL_MIN_KANSAS_VERIFIED || 4300)

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, file)
}
function fail(message) { console.error('PILL PUBLISH VALIDATION FAILED: ' + message); process.exit(1) }
function requireFile(p, label) { if (!fs.existsSync(p)) fail(`missing ${label}: ${p}`) }

function semanticRecord(r) {
  return JSON.stringify({
    id: r.id, productNdc: r.productNdc, packageNdcs: [...(r.packageNdcs ?? [])].sort(), brandName: r.brandName ?? null, genericName: r.genericName ?? null,
    labelerName: r.labelerName ?? null, activeIngredients: r.activeIngredients ?? [], strength: r.strength ?? null, dosageForm: r.dosageForm ?? null,
    route: r.route ?? [], productType: r.productType ?? null, marketingCategory: r.marketingCategory ?? null, marketingStatus: r.marketingStatus ?? null,
    status: r.status, historical: !!r.historical, historicalReason: r.historicalReason ?? null, marketingStartDate: r.marketingStartDate ?? null,
    marketingEndDate: r.marketingEndDate ?? null, listingExpirationDate: r.listingExpirationDate ?? null, imprint: r.imprint ?? null, colors: r.colors ?? [],
    shapes: r.shapes ?? [], sizeMm: r.sizeMm ?? null, scoreValue: r.scoreValue ?? null, rxcui: r.rxcui ?? null, unii: r.unii ?? [], deaSchedule: r.deaSchedule ?? null,
    federalSchedule: r.federalSchedule ?? null, federalScheduleStatus: r.federalScheduleStatus ?? null, federalScheduleBasis: r.federalScheduleBasis ?? null,
    federalLabelerAgreement: r.federalLabelerAgreement ?? null, kansasSchedule: r.kansasSchedule ?? null, kansasScheduleStatus: r.kansasScheduleStatus ?? null,
    kansasScheduleBasis: r.kansasScheduleBasis ?? null, hasLabelMedia: !!r.hasLabelMedia, mediaRefs: r.mediaRefs ?? [], conflicts: r.conflicts ?? [],
    sourceVariances: r.sourceVariances ?? [], flags: r.flags ?? [], source: { ...(r.source ?? {}), sourceRetrievedAt: undefined }, sourcePublishedDate: r.sourcePublishedDate ?? null,
  })
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  fs.mkdirSync(DOCS, { recursive: true })
  fs.mkdirSync(STATE, { recursive: true })
  const upstreamIndexPath = path.join(UPSTREAM, 'site', 'data', 'search-index.json')
  const upstreamMetaPath = path.join(UPSTREAM, 'site', 'data', 'meta.json')
  const upstreamBenchPath = path.join(UPSTREAM, 'docs', 'benchmark-report.json')
  const upstreamControlledPath = path.join(UPSTREAM, 'docs', 'controlled-sources.json')
  const upstreamPopulationPath = path.join(UPSTREAM, 'docs', 'corpus-population-analysis.json')
  for (const [p, l] of [[upstreamIndexPath, 'upstream search index'], [upstreamMetaPath, 'upstream meta'], [upstreamBenchPath, 'upstream benchmark report']]) requireFile(p, l)

  const meta = readJson(upstreamMetaPath)
  const upstreamIndexRaw = fs.readFileSync(upstreamIndexPath, 'utf8')
  const upstreamIndex = JSON.parse(upstreamIndexRaw)
  const records = decodeIndex(upstreamIndex)
  if (!Array.isArray(records) || records.length === 0) fail('decoded upstream dataset is empty')
  if (records.length < MIN_RECORDS) fail(`record count ${records.length} below minimum ${MIN_RECORDS}`)
  if (meta?.counts?.totalRecords !== records.length) fail(`meta totalRecords ${meta?.counts?.totalRecords} != decoded ${records.length}`)
  if (upstreamIndex.schema !== 2) fail(`unsupported upstream index schema ${upstreamIndex.schema}`)

  // Integrity checks.
  const ids = new Set()
  const ndcs = new Set()
  let current = 0, historical = 0, federal = 0, kansas = 0, kansasOnly = 0, conflicts = 0, variances = 0, missingImprint = 0, duplicateNdc = 0, legacy = 0, searchable = 0
  for (const r of records) {
    if (!r.id || ids.has(r.id)) fail(`duplicate/missing id ${r.id || '(none)'}`)
    ids.add(r.id)
    if (!r.productNdc || !/^[0-9A-Za-z-]+$/.test(r.productNdc)) fail(`invalid productNdc on ${r.id}`)
    const d = String(r.productNdc).replace(/[^0-9]/g, '')
    if (ndcs.has(d)) duplicateNdc++
    ndcs.add(d)
    if (!r.brandName && !r.genericName) fail(`missing medication name on ${r.id}`)
    if (!/\b(?:TABLET|CAPSULE|CAPLET|PILL|LOZENGE)\b/i.test(r.dosageForm ?? '')) fail(`non-solid dosage form on ${r.id}: ${r.dosageForm}`)
    if (r.federalLabelerAgreement === 'legacy_prior_record') legacy++
    if (r.status === 'historical' || r.historical) historical++
    else current++
    if (!r.imprint) missingImprint++
    if (r.imprint || (r.colors?.length && r.shapes?.length)) searchable++
    if (r.federalScheduleStatus === 'verified_match') federal++
    if (r.kansasScheduleStatus === 'verified_match') kansas++
    if (r.kansasSchedule && !r.federalSchedule) kansasOnly++
    conflicts += (r.conflicts ?? []).length
    variances += (r.sourceVariances ?? []).length
  }
  if (duplicateNdc) fail(`duplicate NDC records: ${duplicateNdc}`)
  if (legacy > 1) fail(`unexpected legacy records pending reclassification: ${legacy}`)
  if (federal < MIN_FEDERAL) fail(`federal verified classification count ${federal} below gate ${MIN_FEDERAL}`)
  if (kansas < MIN_KANSAS) fail(`Kansas verified classification count ${kansas} below gate ${MIN_KANSAS}`)
  if (childCoverage(records, 'imprint') < 90) fail(`imprint coverage unexpectedly low: ${childCoverage(records, 'imprint')}%`)
  if (childCoverage(records, 'color') < 95 || childCoverage(records, 'shape') < 95 || childCoverage(records, 'sizeMm') < 95) fail('physical characteristic coverage unexpectedly low')

  // Reliable source-evidence reclassification of the retained legacy sample record:
  // MENTHOL 5.8 mg/1 OTC lozenge, no labeler DEA schedule, menthol is not in 21 CFR 1308
  // or K.S.A. 65-4105..65-4113. Apply only when the record's evidence is exactly as audited.
  const legacyRec = records.find((r) => r.id === 'ndc:75712-005')
  if (legacyRec && legacyRec.federalLabelerAgreement === 'legacy_prior_record') {
    const onlyMenthol = (legacyRec.activeIngredients ?? []).length === 1 && /^MENTHOL$/i.test(legacyRec.activeIngredients[0].name ?? '')
    if (!onlyMenthol || legacyRec.deaSchedule) fail('legacy record evidence changed; refusing automatic reclassification')
    legacyRec.federalSchedule = null
    legacyRec.federalScheduleStatus = 'not_matched_in_official_source'
    legacyRec.federalScheduleBasis = null
    legacyRec.federalLabelerAgreement = 'both_not_listed'
    legacyRec.kansasSchedule = null
    legacyRec.kansasScheduleStatus = 'not_matched_in_official_source'
    legacyRec.kansasScheduleBasis = null
  }
  if (records.some((r) => r.federalLabelerAgreement === 'legacy_prior_record')) fail('legacy record reclassification did not resolve')

  // Benchmark source gates (upstream automated benchmark, same search logic).
  const bench = readJson(upstreamBenchPath)
  if (!bench?.metrics || !bench?.holdout) fail('upstream benchmark report missing metrics/holdout')
  if ((bench.metrics.total ?? bench.metrics.benchmarkRecords ?? 0) < 1000) fail('benchmark fewer than 1,000 records')
  if ((bench.holdout.total ?? 0) < 500) fail('benchmark holdout fewer than 500 records')
  if (Number(bench.metrics.exactMatchAccuracy) < 0.99) fail(`exact-match accuracy regression: ${bench.metrics.exactMatchAccuracy}`)
  if (Number(bench.metrics.falsePositiveExactMatches) !== 0) fail(`false-positive exact matches detected: ${bench.metrics.falsePositiveExactMatches}`)
  if (Number(bench.holdout.exactMatchAccuracy) < 0.99) fail(`holdout exact-match accuracy regression: ${bench.holdout.exactMatchAccuracy}`)

  // Preserve timestamps for unchanged records so data is published only when material fields change.
  let previousRaw = null
  let previousIndex = null
  try { previousRaw = fs.readFileSync(INDEX_FILE, 'utf8'); previousIndex = JSON.parse(previousRaw) } catch {}
  const previousRecords = previousIndex ? decodeIndex(previousIndex) : []
  const prevById = new Map(previousRecords.map((r) => [r.id, r]))
  for (const r of records) {
    const prev = prevById.get(r.id)
    if (!prev) continue
    if (semanticRecord(prev) === semanticRecord(r)) {
      r.firstSeenAt = prev.firstSeenAt ?? r.firstSeenAt
      r.lastVerifiedAt = prev.lastVerifiedAt ?? r.lastVerifiedAt
      r.lastSeenAt = prev.lastSeenAt ?? r.lastSeenAt
      r.sourcePublishedDate = prev.sourcePublishedDate ?? r.sourcePublishedDate
    }
  }

  const previousManifest = fs.existsSync(MANIFEST_FILE) ? readJson(MANIFEST_FILE) : null
  // Coverage-decline guard versus previously published manifest.
  if (previousManifest?.counts) {
    const prevTotal = Number(previousManifest.counts.totalRecords || 0)
    const prevCoverage = previousManifest.coverage || {}
    const nextCoverage = { imprint: coveragePct(records, 'imprint'), color: coveragePct(records, 'color'), shape: coveragePct(records, 'shape'), sizeMm: coveragePct(records, 'sizeMm'), strength: coveragePct(records, 'strength') }
    if (prevTotal && ((prevTotal - records.length) / prevTotal) * 100 > ALLOW_DECLINE) fail(`record count declined more than ${ALLOW_DECLINE}% (${prevTotal} -> ${records.length})`)
    for (const key of Object.keys(nextCoverage)) {
      const prev = Number(prevCoverage[key]?.pct)
      if (Number.isFinite(prev) && prev - nextCoverage[key] > ALLOW_DECLINE) fail(`${key} coverage declined more than ${ALLOW_DECLINE}% (${prev}% -> ${nextCoverage[key]}%)`)
    }
  }

  const generatedAt = previousIndex && previousRaw ? previousIndex.generatedAt : meta.generatedAt
  let nextRaw = JSON.stringify(encodeRecords(records, generatedAt))
  let dataChanged = nextRaw !== previousRaw
  if (dataChanged) nextRaw = JSON.stringify(encodeRecords(records, new Date().toISOString()))
  const nextBytes = Buffer.byteLength(nextRaw)
  const nextSha = sha256(Buffer.from(nextRaw, 'utf8'))
  const version = nextSha.slice(0, 12)
  const now = new Date().toISOString()
  const counts = {
    totalRecords: records.length, currentRecords: current, historicalRecords: historical,
    searchablePillRecords: searchable, uniqueImprints: new Set(records.filter((r) => r.imprint).map((r) => String(r.imprint).toUpperCase().replace(/[^A-Z0-9]+/g, '')).filter(Boolean)).size,
    uniquePhysicalAppearances: new Set(records.filter((r) => r.imprint || r.colors?.length || r.shapes?.length || r.sizeMm != null || r.scoreValue != null).map((r) => JSON.stringify([r.imprint ?? null, [...(r.colors ?? [])].map((x) => String(x).toUpperCase()).sort(), [...(r.shapes ?? [])].map((x) => String(x).toUpperCase()).sort(), r.sizeMm ?? null, r.scoreValue ?? null, String(r.dosageForm ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()]))).size,
    duplicateNdcs: duplicateNdc, recordsWithConflicts: records.filter((r) => (r.conflicts ?? []).length > 0).length, totalUnresolvedConflicts: conflicts,
    resolvedSourceVariances: variances, federalVerified: federal, kansasVerified: kansas, kansasStateOnly: kansasOnly,
    labelerAgreement: records.reduce((m, r) => { const k = r.federalLabelerAgreement || 'unknown'; m[k] = (m[k] ?? 0) + 1; return m }, {}),
    unresolvedConflictsByField: records.reduce((m, r) => { for (const c of r.conflicts ?? []) m[c.field] = (m[c.field] ?? 0) + 1; return m }, {}),
  }
  const coverage = {
    imprint: { count: records.filter((r) => r.imprint).length, pct: coveragePct(records, 'imprint') },
    color: { count: records.filter((r) => r.colors?.length).length, pct: coveragePct(records, 'color') },
    shape: { count: records.filter((r) => r.shapes?.length).length, pct: coveragePct(records, 'shape') },
    sizeMm: { count: records.filter((r) => r.sizeMm != null).length, pct: coveragePct(records, 'sizeMm') },
    strength: { count: records.filter((r) => r.strength).length, pct: coveragePct(records, 'strength') },
    labelMediaMetadata: { count: records.filter((r) => r.hasLabelMedia).length, pct: coveragePct(records, 'labelMediaMetadata') },
  }
  const manifest = {
    schema: 1, app: 'CopHub', feature: 'pill-identifier', version, updatedAt: previousManifest && !dataChanged ? previousManifest.updatedAt : now,
    lastSuccessfulSync: previousManifest && !dataChanged ? previousManifest.lastSuccessfulSync : now,
    data: { file: 'search-index.json', url: './pill-identifier/search-index.json', bytes: nextBytes, gzipBytes: zlib.gzipSync(Buffer.from(nextRaw), { level: 9 }).length, sha256: nextSha },
    counts, coverage,
    sources: {
      upstreamSyncGeneratedAt: meta.generatedAt, upstreamSyncDate: meta.syncDate, upstreamRunId: meta.cloud?.runId ?? null,
      openFdaExportDate: meta.population?.exportDate ?? null, controlledIssueDate: meta.controlledSources?.issueDate ?? null,
      controlledSources: readJsonSafe(upstreamControlledPath),
    },
    attribution: meta.attribution,
    limitations: [
      'Reference tool only: visual appearance and imprint cannot confirm chemical composition, laboratory identity or lawful possession.',
      'Eligible current openFDA NDC oral solid-dose population plus ended listings present and retained prior historical records; not a complete historical Pillbox archive.',
      'Photographs and logos are not redistributed; official DailyMed links/imagery are provided externally.',
      'Federal and Kansas classifications are automated official-source matches with explicit rules, not legal advice; unresolved source conflicts are retained with both values.',
    ],
  }
  const manifestText = JSON.stringify(manifest, null, 2) + '\n'
  let manifestChanged = false
  const previousManifestText = fs.existsSync(MANIFEST_FILE) ? fs.readFileSync(MANIFEST_FILE, 'utf8') : null
  if (dataChanged) {
    atomicWrite(INDEX_FILE, nextRaw)
  }
  if (dataChanged || previousManifestText !== manifestText) {
    atomicWrite(MANIFEST_FILE, manifestText)
    manifestChanged = true
  }
  // Copy supporting provenance/report artifacts (small) for auditability.
  for (const [src, dest] of [
    [upstreamMetaPath, 'source-meta.json'], [upstreamBenchPath, 'benchmark-report.json'],
    [upstreamControlledPath, 'controlled-sources.json'], [upstreamPopulationPath, 'corpus-population-analysis.json'],
  ]) {
    const target = path.join(DOCS, dest)
    if (fs.existsSync(src) && (dataChanged || manifestChanged || !fs.existsSync(target))) atomicWrite(target, fs.readFileSync(src))
  }
  const status = {
    schema: 1, lastCheckedAt: now, dataChanged, manifestChanged, version, bytes: nextBytes, gzipBytes: manifest.data.gzipBytes, sha256: nextSha,
    upstream: { generatedAt: meta.generatedAt, syncDate: meta.syncDate, runId: meta.cloud?.runId ?? null, upstreamCommit: process.env.PILL_UPSTREAM_COMMIT || null, records: records.length },
    counts, coverage, validation: { passed: true, benchmarkRecords: bench.metrics.total ?? bench.metrics.benchmarkRecords, holdoutRecords: bench.holdout.total, exactMatchAccuracy: bench.metrics.exactMatchAccuracy, falsePositiveExactMatches: bench.metrics.falsePositiveExactMatches },
    note: 'Published files are replaced only after all validation and integrity gates pass; unchanged semantic data keeps the existing published version.',
  }
  const statusText = JSON.stringify(status, null, 2) + '\n'
  const previousStatusText = fs.existsSync(STATUS_FILE) ? fs.readFileSync(STATUS_FILE, 'utf8') : null
  const statusMaterial = (() => { try { const prev = JSON.parse(previousStatusText || 'null'); const next = JSON.parse(statusText); if (!prev) return true; return JSON.stringify({...prev, lastCheckedAt:''}) !== JSON.stringify({...next, lastCheckedAt:''}) } catch { return true } })()
  if (dataChanged || manifestChanged || statusMaterial) atomicWrite(STATUS_FILE, statusText)
  console.log(JSON.stringify({ dataChanged, manifestChanged, version, bytes: nextBytes, gzipBytes: manifest.data.gzipBytes, counts, coverage, validation: status.validation }, null, 2))
}
function coveragePct(records, field) {
  if (!records.length) return 0
  let n = 0
  for (const r of records) {
    if (field === 'imprint' && r.imprint) n++
    else if (field === 'color' && r.colors?.length) n++
    else if (field === 'shape' && r.shapes?.length) n++
    else if (field === 'sizeMm' && r.sizeMm != null) n++
    else if (field === 'strength' && r.strength) n++
    else if (field === 'labelMediaMetadata' && r.hasLabelMedia) n++
  }
  return Math.round((n / records.length) * 1000) / 10
}
function childCoverage(records, field) {
  return coveragePct(records, field === 'sizeMm' ? 'sizeMm' : field)
}
function readJsonSafe(p) { try { return readJson(p) } catch { return null } }
main().catch((err) => { console.error('PILL PUBLISH FAILED (previous validated data left unchanged):', err); process.exit(1) })
