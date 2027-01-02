// Full: appearance-level photograph coverage audit + gap diagnosis.
// Measures coverage by unique physical pill appearance (imprint, colors, shapes,
// size, score, dosage form) rather than NDC count, and classifies uncovered
// records/appearances by missing vs broken vs licensing vs association failure.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import { appearanceSignature } from '../../../lib/pill/search.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const readJson = (rel, fb = null) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')) } catch { return fb } }
const writeJson = (rel, value) => { fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true }); fs.writeFileSync(path.join(ROOT, rel), JSON.stringify(value) + '\n') }
const manifest = readJson('public/pill-identifier/manifest.json') || {}
const records = decodeIndex(readJson('public/pill-identifier/search-index.json'))
const catalog = readJson('public/pill-identifier/photos/catalog.json')
const maintenance = readJson('data/pill-identifier/photo-maintenance.json') || {}
const rejections = readJson('data/pill-identifier/photo-rejections.json') || {}
const repack = readJson('data/pill-identifier/photo-repackaging-report.json') || {}
const taiwan = readJson('data/pill-identifier/photo-taiwan-audit.json') || {}
const dailyMed = readJson('data/pill-identifier/photo-dailymed-audit.json') || {}
const evidence = readJson('data/pill-identifier/photo-dailymed-evidence.json') || { sets: {} }
const archiveGap = readJson('data/pill-identifier/photo-archive-gap-report.json') || {}

const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
const searchableRecords = records.filter(searchable)
const directNdcs = new Set(catalog.photos.map((p) => p.productNdc))
const sharedNdcs = new Set((catalog.associations || []).map((a) => a.productNdc))
const covered = new Set([...directNdcs, ...sharedNdcs])

const brokenNdcs = new Set()
for (const q of maintenance.quarantined || []) {
  if (/remote_photo_(removed|changed)|duplicate_photo_url/.test(q.reason || '')) {
    if (q.productNdc) brokenNdcs.add(q.productNdc)
  }
}
const failedAssocNdcs = new Set()
for (const r of rejections.nlmCharacteristicRejections || []) if (r.productNdc) failedAssocNdcs.add(r.productNdc)
for (const r of repack.rejections || []) if (r.productNdc) failedAssocNdcs.add(r.productNdc)
for (const r of repack.quarantined || []) if (r.productNdc) failedAssocNdcs.add(r.productNdc)
for (const r of taiwan.quarantined || []) if (r.productNdc) failedAssocNdcs.add(r.productNdc)

const dmSets = evidence.sets || {}
function dailyMedInfo(record) {
  const sid = record.source?.dailyMedSetId || null
  const set = sid ? dmSets[sid] : null
  const mediaRefs = Array.isArray(record.mediaRefs) ? record.mediaRefs : []
  let candidate = false, descriptions = []
  if (set?.status === 'ok' && set.media) {
    for (const name of mediaRefs) {
      const d = set.media[name]?.descriptions || []
      descriptions.push(...d)
      if (d.some((x) => /\b(pill|tablet|capsule|caplet|softgel|gelcap|obverse|reverse|front|back|imprint)\b/i.test(x))) candidate = true
    }
  }
  return { setId: sid, mediaCount: mediaRefs.length, candidate, descriptions: [...new Set(descriptions)] }
}

function classifyGap(record) {
  if (covered.has(record.productNdc)) return { reasonCode: 'covered', reasonDetail: 'Approved photograph available.' }
  if (brokenNdcs.has(record.productNdc)) return { reasonCode: 'broken_link', reasonDetail: 'Remote photograph removed/changed; quarantined by maintenance.' }
  if (failedAssocNdcs.has(record.productNdc)) {
    return { reasonCode: 'failed_association', reasonDetail: 'Candidate photograph association failed strict physical/evidence verification.' }
  }
  const dm = dailyMedInfo(record)
  if (dm.mediaCount > 0) {
    if (dm.candidate) return { reasonCode: 'licensing_restriction', reasonDetail: 'DailyMed/SPL candidate pill media exists but reuse/embedding permission is unresolved.' }
    return { reasonCode: 'licensing_restriction', reasonDetail: 'DailyMed/SPL label media exists but provider is locked off pending per-image provenance/reuse permission.' }
  }
  return { reasonCode: 'missing_photograph', reasonDetail: 'No approved photograph source or media reference available.' }
}

function schedulePriority(record) {
  const f = record.federalSchedule || ''
  const k = record.kansasSchedule || ''
  if (f === 'CII') return 50
  if (f === 'CIII') return 40
  if (f === 'CIV') return 30
  if (f === 'CV') return 20
  if (k) return 15
  return 0
}
function priorityLabel(score) {
  return score >= 60 ? 'high' : score >= 30 ? 'medium' : 'normal'
}

const groups = new Map()
for (const r of searchableRecords) {
  const key = appearanceSignature(r)
  if (!key) continue
  if (!groups.has(key)) groups.set(key, [])
  groups.get(key).push(r)
}
let coveredAppearances = 0
const reasonRecords = {}
const reasonAppearances = {}
const scheduleCoverage = {}
const uncovered = []
for (const [key, list] of groups) {
  const anyCovered = list.some((r) => covered.has(r.productNdc))
  if (anyCovered) coveredAppearances++
  const reasons = new Set()
  for (const r of list) {
    const gap = classifyGap(r)
    if (gap.reasonCode === 'covered') continue
    reasons.add(gap.reasonCode)
    reasonRecords[gap.reasonCode] = (reasonRecords[gap.reasonCode] || 0) + 1
    for (const sched of [r.federalSchedule || 'none', r.kansasSchedule ? `ks:${r.kansasSchedule}` : null].filter(Boolean)) {
      if (!scheduleCoverage[sched]) scheduleCoverage[sched] = { records: 0, covered: 0, appearances: 0, appearancesCovered: 0 }
      scheduleCoverage[sched].records++
      if (covered.has(r.productNdc)) scheduleCoverage[sched].covered++
    }
  }
  if (!anyCovered) {
    const rep = list[0]
    const gap = classifyGap(rep)
    const reasonsKey = [...reasons].sort().join('+') || gap.reasonCode
    reasonAppearances[reasonsKey] = (reasonAppearances[reasonsKey] || 0) + 1
    // Re-check schedule appearance counts deterministically.
    for (const sched of new Set(list.map((r) => r.federalSchedule || 'none').filter(Boolean))) {
      if (!scheduleCoverage[sched]) scheduleCoverage[sched] = { records: 0, covered: 0, appearances: 0, appearancesCovered: 0 }
    }
    const dm = dailyMedInfo(rep)
    const priorityScore = 10 + schedulePriority(rep) + (dm.mediaCount > 0 ? 15 : 0) + (reasons.has('failed_association') ? 10 : 0)
    uncovered.push({ key, rep, list, gap, reasons, dm, priorityScore })
  }
  for (const sched of new Set(list.map((r) => r.federalSchedule || 'none').filter(Boolean))) {
    if (!scheduleCoverage[sched]) scheduleCoverage[sched] = { records: 0, covered: 0, appearances: 0, appearancesCovered: 0 }
    scheduleCoverage[sched].appearances++
    if (anyCovered) scheduleCoverage[sched].appearancesCovered++
  }
}
const totalAppearances = groups.size
const pct = (n, d) => d ? Math.round((n / d) * 10000) / 100 : 0
const coveredRecords = searchableRecords.filter((r) => covered.has(r.productNdc)).length
const targetNdc = '72578-008'
const targetRecord = records.find((r) => r.productNdc === targetNdc) || null
const targetDm = targetRecord ? dailyMedInfo(targetRecord) : null
const targetGap = targetRecord ? classifyGap(targetRecord) : null
const targetKey = targetRecord ? appearanceSignature(targetRecord) : null
const targetGroup = targetKey ? groups.get(targetKey) || [] : []

const report = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  dataset: {
    totalRecords: records.length,
    searchableRecords: searchableRecords.length,
    uniquePhysicalAppearances: totalAppearances,
    manifestUniquePhysicalAppearances: manifest?.counts?.uniquePhysicalAppearances ?? null,
    appearancesCovered: coveredAppearances,
    appearancesUncovered: totalAppearances - coveredAppearances,
    appearanceCoveragePct: pct(coveredAppearances, totalAppearances),
    recordsWithApprovedPhoto: coveredRecords,
    recordsUncovered: searchableRecords.length - coveredRecords,
    recordCoveragePct: pct(coveredRecords, searchableRecords.length),
    directRecordAssociations: directNdcs.size,
    sharedRepackagedAssociations: sharedNdcs.size,
  },
  scheduleAppearanceCoverage: scheduleCoverage,
  reasonCounts: { records: reasonRecords, appearances: reasonAppearances },
  specificCase: {
    requested: { imprint: '851', color: 'White', shape: 'Oval', sizeMm: 17, medication: 'Metronidazole 500 mg', originalManufacturer: 'Zydus Lifesciences', sourceNdc: '72578-008', additionalNdc: '68382-851', fdaApplication: 'ANDA206560', dailyMedSetId: '0f108035-d2ab-49c1-9f8d-daae11f0efe0', referencePhotoUrl: 'https://www.drugs.com/imprints/851-25584.html' },
    recordPresent: !!targetRecord,
    record: targetRecord ? { productNdc: targetRecord.productNdc, brandName: targetRecord.brandName, genericName: targetRecord.genericName, labelerName: targetRecord.labelerName, strength: targetRecord.strength, dosageForm: targetRecord.dosageForm, imprint: targetRecord.imprint, colors: targetRecord.colors, shapes: targetRecord.shapes, sizeMm: targetRecord.sizeMm, scoreValue: targetRecord.scoreValue, scoring: targetRecord.scoring, marketingCategory: targetRecord.marketingCategory, marketingStatus: targetRecord.marketingStatus } : null,
    additionalNdcPresent: records.some((r) => r.productNdc === '68382-851'),
    additionalNdcNote: 'NDC 68382-851 is not present in the published 48,514-record dataset; DailyMed SPL 0f108035-d2ab-49c1-9f8d-daae11f0efe0 has no asEquivalentEntity source NDC relationship to 68382-851. SPL author/manufacturer shows Viona Pharmaceuticals Inc (Zydus Lifesciences Limited).',
    dailyMedMediaCount: targetDm?.mediaCount ?? 0,
    dailyMedSetId: targetDm?.setId ?? null,
    dailyMedObservationDescriptions: targetDm?.descriptions ?? [],
    nlmArchiveRowsForNdc: 0,
    nlmArchiveNote: 'NLM Pillbox 2020 archive has no row for 72578-008 or 68382-851; only unrelated imprint 851 row 0228-2851 (orange oval 12 mm guanfacine) exists.',
    approved: targetRecord ? covered.has(targetRecord.productNdc) : false,
    reasonCode: targetGap?.reasonCode || null,
    reasonDetail: targetGap?.reasonDetail || null,
    appearanceKey: targetKey,
    sameAppearanceRecords: targetGroup.map((r) => ({ productNdc: r.productNdc, labelerName: r.labelerName, brandName: r.brandName, covered: covered.has(r.productNdc) })),
    rootCause: 'An actual medication photograph exists in DailyMed label media (3 images), but CopHub\'s DailyMed provider is locked off because per-image provenance/reuse permission is unresolved; the photograph also exists on a restricted commercial site that must not be copied. No NLM Pillbox archive or verified repackager/Spl-equivalent source photograph exists for this record.',
  },
  gapDiagnosis: {
    categories: ['missing_photograph', 'broken_link', 'disabled_provider', 'licensing_restriction', 'failed_association'],
    note: 'disabled_provider also covers approved catalog entries dynamically excluded by server/provider/photo kill switches in admin/config; static audit counts missing vs broken vs licensing vs failed associations.',
  },
}
// Searchable queue of uncovered physical appearances for admin review and
// automated discovery prioritization. Optional admin report export can boost NDC priority.
const priorityFile = readJson('data/pill-identifier/photo-missing-report-priorities.json', null)
const reportedNdcs = new Map()
if (priorityFile) {
  const entries = Array.isArray(priorityFile) ? priorityFile : Array.isArray(priorityFile.items) ? priorityFile.items : Object.entries(priorityFile).map(([ndc, count]) => ({ productNdc: ndc, count }))
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue
    const ndc = String(e.productNdc || e.ndc || '').trim()
    if (ndc) reportedNdcs.set(ndc, Number(e.count || e.reports || 1) || 1)
  }
}
const queueEntries = uncovered.map((u) => {
  const list = u.list
  const ndcs = [...new Set(list.map((r) => r.productNdc))]
  const adminReported = ndcs.reduce((n, x) => n + (reportedNdcs.get(x) || 0), 0)
  const priorityScore = u.priorityScore + (adminReported > 0 ? 100 + Math.min(50, adminReported * 5) : 0)
  const rep = u.rep
  return {
    id: crypto.createHash('sha256').update(u.key).digest('hex').slice(0, 16),
    imprint: rep.imprint || rep.imprintCompact || '',
    colors: rep.colors || [],
    shapes: rep.shapes || [],
    sizeMm: rep.sizeMm ?? null,
    scoreValue: rep.scoreValue ?? null,
    dosageForm: rep.dosageForm || '',
    names: [...new Set(list.map((r) => r.brandName || r.genericName).filter(Boolean))].slice(0, 2),
    ndcs: ndcs.slice(0, 30),
    recordCount: list.length,
    labelers: [...new Set(list.map((r) => r.labelerName).filter(Boolean))].slice(0, 2),
    federalSchedules: [...new Set(list.map((r) => r.federalSchedule).filter(Boolean))],
    kansasSchedules: [...new Set(list.map((r) => r.kansasSchedule).filter(Boolean))],
    reasonCode: u.gap.reasonCode,
    dailyMedMediaCount: Math.max(0, ...list.map((r) => (r.mediaRefs || []).length)),
    adminReported,
    priorityScore,
    priority: priorityLabel(priorityScore),
  }
}).sort((a, b) => b.priorityScore - a.priorityScore || b.recordCount - a.recordCount || String(a.imprint).localeCompare(String(b.imprint)))
const queueStats = {
  totalUncoveredAppearances: queueEntries.length,
  totalUncoveredRecords: queueEntries.reduce((n, e) => n + e.recordCount, 0),
  reasonCounts: reasonAppearances,
  reasonRecordCounts: reasonRecords,
  priorityCounts: queueEntries.reduce((m, e) => { m[e.priority] = (m[e.priority] || 0) + 1; return m }, {}),
  controlledSubstanceAppearances: queueEntries.filter((e) => e.federalSchedules.length || e.kansasSchedules.length).length,
  adminReportedAppearances: queueEntries.filter((e) => e.adminReported > 0).length,
  specificCase851Index: queueEntries.findIndex((e) => e.ndcs.includes('72578-008')),
}
const queue = { schema: 1, generatedAt: report.generatedAt, stats: queueStats, entries: queueEntries }
writeJson('public/pill-identifier/photos/missing-queue.json', queue)
report.queue = { file: 'public/pill-identifier/photos/missing-queue.json', stats: queueStats }
writeJson('data/pill-identifier/photo-appearance-coverage.json', report)
const fmt = (n) => Number(n).toLocaleString('en-US')
const md = `# Photograph coverage by unique physical appearance\n\nGenerated: ${report.generatedAt}\n\n| Metric | Value |\n|---|---:|\n| Searchable records | ${fmt(report.dataset.searchableRecords)} |\n| Unique physical appearances | ${fmt(totalAppearances)} |\n| Appearances with approved photograph | ${fmt(coveredAppearances)} |\n| Appearances without approved photograph | ${fmt(totalAppearances - coveredAppearances)} |\n| Appearance coverage | ${report.dataset.appearanceCoveragePct}% |\n| Records with approved photograph | ${fmt(coveredRecords)} |\n| Record coverage | ${report.dataset.recordCoveragePct}% |\n\n## Uncovered reasons (records / appearances)\n\n${Object.entries(reasonRecords).map(([k, v]) => `- ${k}: ${fmt(v)} records / ${fmt(reasonAppearances[k] || 0)} pure-reason appearances`).join('\n')}\n\n## Case 851 (Metronidazole 500 mg, NDC 72578-008)\n\n- Reason: **${report.specificCase.reasonCode}** — ${report.specificCase.reasonDetail}\n- Record: ${targetRecord ? `${targetRecord.brandName} / ${targetRecord.labelerName} / ${targetRecord.strength} / ${targetRecord.imprint} / ${targetRecord.colors?.join(';')} / ${targetRecord.shapes?.join(';')} / ${targetRecord.sizeMm} mm` : 'absent'}\n- DailyMed media: ${report.specificCase.dailyMedMediaCount} images in set ${report.specificCase.dailyMedSetId}\n- 68382-851 present in dataset: ${report.specificCase.additionalNdcPresent}\n- Approved: ${report.specificCase.approved}\n`
fs.mkdirSync(path.join(ROOT, 'docs/pill-identifier'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'docs/pill-identifier/PHOTO-APPEARANCE-COVERAGE.md'), md)
console.log(JSON.stringify({ dataset: report.dataset, reasonCounts: report.reasonCounts, specificCase: { present: report.specificCase.recordPresent, approved: report.specificCase.approved, reasonCode: report.specificCase.reasonCode, dailyMedMediaCount: report.specificCase.dailyMedMediaCount, additionalNdcPresent: report.specificCase.additionalNdcPresent } }, null, 2))
