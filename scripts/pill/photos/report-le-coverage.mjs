// Generate law-enforcement-specific Pill Photograph coverage statistics and a
// Markdown report from the published dataset and approved photo catalog.
// Usage: node scripts/pill/photos/report-le-coverage.mjs [--audit-date=YYYY-MM-DD]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const AUDIT_DATE = args.find((a) => a.startsWith('--audit-date='))?.slice('--audit-date='.length) || '2027-01-02'
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const records = decodeIndex(JSON.parse(read('public/pill-identifier/search-index.json')))
const manifest = JSON.parse(read('public/pill-identifier/manifest.json'))
const catalog = JSON.parse(read('public/pill-identifier/photos/catalog.json'))
const photoById = new Map(catalog.photos.map((p) => [p.id, p]))
const photoByNdc = new Map(catalog.photos.map((p) => [p.productNdc, { ...p, sourceProductNdc: p.productNdc, sharedPhotograph: false }]))
for (const assoc of Array.isArray(catalog.associations) ? catalog.associations : []) {
  const src = photoById.get(assoc.photoId)
  if (!src) continue
  photoByNdc.set(assoc.productNdc, {
    ...src,
    id: assoc.id,
    productNdc: assoc.productNdc,
    name: assoc.name || src.name,
    labelerName: assoc.labelerName || src.labelerName,
    continuityStatus: assoc.continuityStatus || src.continuityStatus,
    verifiedAt: assoc.verifiedAt,
    sourceProductNdc: assoc.sourceProductNdc,
    sourceLabelerName: assoc.sourceLabelerName,
    relationship: assoc.relationship,
    matchedFields: assoc.matchedFields,
    sharedPhotograph: true,
  })
}

const isSearchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
const isOralTabletCapsule = (r) => /^(?:TABLET|CAPSULE|CAPLET|PILL)\b/i.test(String(r.dosageForm || ''))
const searchable = records.filter(isSearchable)
const searchableOral = searchable.filter(isOralTabletCapsule)
const searchableOtherForms = searchable.filter((r) => !isOralTabletCapsule(r))

const groups = [
  { id: 'oxycodone', label: 'Oxycodone', test: (names) => names.some((n) => /^OXYCODONE\b/.test(n)) },
  { id: 'hydrocodone', label: 'Hydrocodone', test: (names) => names.some((n) => /^HYDROCODONE\b/.test(n)) },
  { id: 'alprazolam', label: 'Alprazolam', test: (names) => names.some((n) => /^ALPRAZOLAM\b/.test(n)) },
  { id: 'clonazepam', label: 'Clonazepam', test: (names) => names.some((n) => /^CLONAZEPAM\b/.test(n)) },
  { id: 'diazepam', label: 'Diazepam', test: (names) => names.some((n) => /^DIAZEPAM\b/.test(n)) },
  { id: 'lorazepam', label: 'Lorazepam', test: (names) => names.some((n) => /^LORAZEPAM\b/.test(n)) },
  { id: 'amphetamine_dextroamphetamine', label: 'Amphetamine / dextroamphetamine (including mixed salts)', test: (names) => names.some((n) => /^(?:DEXTRO)?AMPHETAMINE\b/.test(n)) },
  { id: 'lisdexamfetamine', label: 'Lisdexamfetamine', test: (names) => names.some((n) => /^LISDEXAMFETAMINE\b/.test(n)) },
  { id: 'methylphenidate', label: 'Methylphenidate (including dexmethylphenidate)', test: (names) => names.some((n) => /^(?:DEX)?METHYLPHENIDATE\b/.test(n)) },
  { id: 'methamphetamine', label: 'Prescription methamphetamine products', test: (names) => names.some((n) => /^METHAMPHETAMINE\b/.test(n)) },
  { id: 'morphine', label: 'Morphine', test: (names) => names.some((n) => /^MORPHINE\b/.test(n)) },
  { id: 'hydromorphone', label: 'Hydromorphone', test: (names) => names.some((n) => /^HYDROMORPHONE\b/.test(n)) },
  { id: 'codeine', label: 'Codeine', test: (names) => names.some((n) => /^CODEINE\b/.test(n)) },
  { id: 'tramadol', label: 'Tramadol', test: (names) => names.some((n) => /^TRAMADOL\b/.test(n)) },
  { id: 'buprenorphine', label: 'Buprenorphine', test: (names) => names.some((n) => /^BUPRENORPHINE\b/.test(n)) },
  { id: 'methadone', label: 'Methadone', test: (names) => names.some((n) => /^METHADONE\b/.test(n)) },
  { id: 'fentanyl', label: 'Pharmaceutical fentanyl products', test: (names) => names.some((n) => /^FENTANYL\b/.test(n)) },
  { id: 'zolpidem', label: 'Zolpidem', test: (names) => names.some((n) => /^ZOLPIDEM\b/.test(n)) },
  { id: 'carisoprodol', label: 'Carisoprodol', test: (names) => names.some((n) => /^CARISOPRODOL\b/.test(n)) },
  { id: 'gabapentin', label: 'Gabapentin', test: (names) => names.some((n) => /^GABAPENTIN\b/.test(n)) },
  { id: 'pregabalin', label: 'Pregabalin', test: (names) => names.some((n) => /^PREGABALIN\b/.test(n)) },
  { id: 'phenobarbital', label: 'Phenobarbital', test: (names) => names.some((n) => /^PHENOBARBITAL\b/.test(n)) },
]
const ingredientNames = (r) => (r.activeIngredients || []).map((i) => String(i.name || '').toUpperCase().trim()).filter(Boolean)
const assignGroup = (r) => {
  const names = ingredientNames(r)
  return groups.find((g) => g.test(names))?.id || null
}
const inNamedGroup = new Set()
for (const r of searchable) {
  const id = assignGroup(r)
  if (id) inNamedGroup.add(r.productNdc)
}
const controlledSearchable = searchable.filter((r) => r.federalSchedule || r.kansasSchedule)
const otherControlled = controlledSearchable.filter((r) => !inNamedGroup.has(r.productNdc))

function pct(n, d) { return d ? Math.round((n / d) * 10000) / 100 : 0 }
function uniqueList(values) { return [...new Set(values.filter((v) => v !== null && v !== undefined && String(v).trim() !== ''))] }

function summarizeGroup(label, id, members) {
  const all = members.filter(isSearchable)
  const oral = all.filter(isOralTabletCapsule)
  const other = all.filter((r) => !isOralTabletCapsule(r))
  const withPhoto = (r) => photoByNdc.get(r.productNdc) || null
  const approved = oral.filter((r) => withPhoto(r))
  const approvedAllForms = all.filter((r) => withPhoto(r))
  const strengths = new Map()
  const labelers = new Map()
  const forms = new Map()
  const imprints = new Map()
  const federal = new Map()
  const kansas = new Map()
  for (const r of oral) {
    const s = r.strength || 'Unknown'
    const l = r.labelerName || 'Unknown'
    const f = r.dosageForm || 'Unknown'
    const i = r.imprintCompact || r.imprint || ''
    const p = withPhoto(r)
    for (const [map, key] of [[strengths, s], [labelers, l], [forms, f]]) {
      if (!map.has(key)) map.set(key, { key, total: 0, approved: 0 })
      const e = map.get(key); e.total++; if (p) e.approved++
    }
    if (i) {
      if (!imprints.has(i)) imprints.set(i, { key: i, total: 0, approved: 0 })
      const e = imprints.get(i); e.total++; if (p) e.approved++
    }
    const fs = r.federalSchedule || 'Not verified/not scheduled'; federal.set(fs, (federal.get(fs) || 0) + 1)
    const ks = r.kansasSchedule || 'Not verified/not scheduled'; kansas.set(ks, (kansas.get(ks) || 0) + 1)
  }
  const providers = {}
  const archiveDates = uniqueList(approved.map((r) => withPhoto(r).archiveDate || withPhoto(r).sourceDate || ''))
  const sourceDates = uniqueList(approved.map((r) => {
    const p = withPhoto(r)
    if (p.provider === 'github_nlm_pillbox') return '2020-08 (NLM Pillbox final archive)'
    if (p.provider === 'wikimedia_nlm') return '2010/2011 (Wikimedia Commons PD US NIH upload)'
    return p.sourceDate || p.archiveDate || ''
  }))
  const verifiedDates = uniqueList(approved.map((r) => String(withPhoto(r).verifiedAt || '').slice(0, 10)))
  const continuity = {}
  for (const r of approved) {
    const c = withPhoto(r).continuityStatus || 'unknown'
    continuity[c] = (continuity[c] || 0) + 1
    const p = withPhoto(r).provider || 'unknown'
    providers[p] = (providers[p] || 0) + 1
  }
  const labelerChanged = approved.filter((r) => withPhoto(r).labelerChanged === true).length
  const sharedPhotoAssociations = approved.filter((r) => withPhoto(r).sharedPhotograph === true).length
  const asMap = (m) => [...m.values()].sort((a, b) => b.total - a.total || String(a.key).localeCompare(String(b.key)))
  return {
    id,
    label,
    totalSearchableRecordsAllForms: all.length,
    currentSearchableRecordsAllForms: all.filter((r) => r.historical !== true).length,
    historicalSearchableRecordsAllForms: all.filter((r) => r.historical === true).length,
    notPresentInPublishedOralSolidDataset: all.length === 0,
    notPresentNote: all.length === 0 ? 'No matching records exist in the published 48,514-record oral solid dosage-form Pill Identifier dataset. Patches, injections, liquids and other non-oral-solid dosage forms are outside this dataset and are not reported as missing tablet photographs.' : '',
    oralTabletCapsuleSearchableRecords: oral.length,
    currentOralTabletCapsuleRecords: oral.filter((r) => r.historical !== true).length,
    historicalOralTabletCapsuleRecords: oral.filter((r) => r.historical === true).length,
    approvedPhotographsOralTabletCapsule: approved.length,
    approvedPhotographsAllForms: approvedAllForms.length,
    coveragePctOralTabletCapsule: pct(approved.length, oral.length),
    coveragePctAllForms: pct(approvedAllForms.length, all.length),
    verifiedCurrentProductAssociations: continuity.verified_current_product || 0,
    verifiedHistoricalProductAssociations: continuity.verified_historical_product || 0,
    labelerChangedAssociations: labelerChanged,
    sharedVerifiedPhotoAssociations: sharedPhotoAssociations,
    outsidePillIdentifierScope: {
      searchableRecords: other.length,
      approvedPhotographs: approvedAllForms.length - approved.length,
      dosageForms: [...new Set(other.map((r) => r.dosageForm || 'Unknown'))].sort(),
    },
    availableStrengths: asMap(strengths).map((x) => x.key),
    strengthsWithPhotographCoverage: asMap(strengths).filter((x) => x.approved > 0).map((x) => x.key),
    strengthDetails: asMap(strengths),
    manufacturerLabelerCoverage: {
      uniqueLabelers: labelers.size,
      labelersWithPhotoCoverage: asMap(labelers).filter((x) => x.approved > 0).length,
      labelerCoveragePct: pct(asMap(labelers).filter((x) => x.approved > 0).length, labelers.size),
      details: asMap(labelers),
    },
    dosageForms: asMap(forms),
    uniqueImprints: imprints.size,
    imprintsWithPhotographCoverage: asMap(imprints).filter((x) => x.approved > 0).length,
    imprintCoveragePct: pct(asMap(imprints).filter((x) => x.approved > 0).length, imprints.size),
    imprintDetails: asMap(imprints),
    federalScheduleBreakdown: Object.fromEntries([...federal.entries()].sort()),
    kansasScheduleBreakdown: Object.fromEntries([...kansas.entries()].sort()),
    photographSource: providers,
    photographSourceDates: sourceDates,
    photographArchiveDates: archiveDates,
    photographVerificationDates: verifiedDates,
    photographAgeNote: approved.length === 0 ? 'No approved historical photograph' : (archiveDates.includes('2020-08') ? 'NLM Pillbox final archive date 2020-08 (capture date not recorded); approximately 6.4 years old at audit date 2027-01-02' : 'Source dates listed; capture dates not recorded in archive metadata'),
  }
}

const namedReports = groups.map((g) => {
  const members = searchable.filter((r) => assignGroup(r) === g.id)
  return summarizeGroup(g.label, g.id, members)
})
const otherControlledReport = summarizeGroup('Other relevant controlled substances not listed above', 'other_controlled', otherControlled)

function scheduleStats(label, predicate) {
  const all = searchableOral.filter(predicate)
  const approved = all.filter((r) => photoByNdc.has(r.productNdc))
  const current = all.filter((r) => r.historical !== true)
  const historical = all.filter((r) => r.historical === true)
  const currentApproved = current.filter((r) => photoByNdc.has(r.productNdc))
  return {
    label,
    searchableOralTabletCapsuleRecords: all.length,
    currentRecords: current.length,
    historicalRecords: historical.length,
    approvedPhotographs: approved.length,
    coveragePct: pct(approved.length, all.length),
    currentRecordsWithPhoto: currentApproved.length,
    historicalRecordsWithPhoto: approved.length - currentApproved.length,
  }
}
const hasFederal = (r, s) => r.federalSchedule === s
const hasKansasAny = (r) => Boolean(r.kansasSchedule)
const hasKansas = (r, s) => r.kansasSchedule === s
const scheduleCoverage = [
  scheduleStats('Federal Schedule II', (r) => hasFederal(r, 'CII')),
  scheduleStats('Federal Schedule III', (r) => hasFederal(r, 'CIII')),
  scheduleStats('Federal Schedule IV', (r) => hasFederal(r, 'CIV')),
  scheduleStats('Federal Schedule V', (r) => hasFederal(r, 'CV')),
  scheduleStats('Kansas-controlled substances (any Kansas schedule)', hasKansasAny),
  scheduleStats('Kansas Schedule II', (r) => hasKansas(r, 'CII')),
  scheduleStats('Kansas Schedule III', (r) => hasKansas(r, 'CIII')),
  scheduleStats('Kansas Schedule IV', (r) => hasKansas(r, 'CIV')),
  scheduleStats('Kansas Schedule V', (r) => hasKansas(r, 'CV')),
  scheduleStats('Noncontrolled prescription medications (no verified federal or Kansas schedule)', (r) => r.prescriptionStatus === 'Prescription' && !r.federalSchedule && !r.kansasSchedule),
  scheduleStats('Over-the-counter medications', (r) => r.prescriptionStatus === 'OTC' || r.productType === 'HUMAN OTC DRUG'),
]

const overall = {
  auditDate: AUDIT_DATE,
  dataset: {
    totalRecords: records.length,
    searchableRecords: searchable.length,
    searchableOralTabletCapsuleRecords: searchableOral.length,
    searchableOutsidePillScope: searchableOtherForms.length,
    allPublishedDosageForms: [...new Set(records.map((r) => r.dosageForm || 'Unknown'))].sort(),
    outsideScopeDosageForms: Object.fromEntries(Object.entries(searchableOtherForms.reduce((acc, r) => { const k = r.dosageForm || 'Unknown'; acc[k] = (acc[k] || 0) + 1; return acc }, {})).sort((a, b) => b[1] - a[1])),
    approvedPhotographs: catalog.photos.length,
    approvedPhotoAssociations: catalog.stats.approvedPhotoReferences,
    uniqueApprovedPhotographs: catalog.stats.uniqueApprovedPhotographs,
    repackagedSharedAssociations: catalog.stats.approvedRepackagedAssociations || 0,
    uniqueSourcePhotographsReused: catalog.stats.sourcePhotographsReused || 0,
    coveragePctOfSearchableRecords: catalog.stats.coveragePctOfSearchableRecords,
    coveragePctOfOralTabletCapsuleRecords: pct(searchableOral.filter((r) => photoByNdc.has(r.productNdc)).length, searchableOral.length),
    recordsWithApprovedVerifiedPhotograph: catalog.stats.recordsWithApprovedVerifiedPhotograph,
    currentProductAssociations: catalog.stats.recordsWithVerifiedCurrentProductAssociation,
    historicalProductAssociations: catalog.stats.recordsWithVerifiedHistoricalContinuity,
    labelerChangedAssociations: catalog.stats.recordsWithLabelerChange,
    sourceArchiveDates: uniqueList(catalog.photos.map((p) => p.archiveDate || p.sourceDate || '')),
    verificationDates: uniqueList([...catalog.photos, ...(catalog.associations || [])].map((p) => String(p.verifiedAt || '').slice(0, 10))),
    manifestCounts: manifest.counts,
  },
  scheduleCoverage,
  medications: [...namedReports, otherControlledReport],
  notes: [
    'Coverage percentages in medication rows use searchable oral tablet/capsule records as the denominator; all-form counts are retained so patches, liquids, injections and other out-of-scope forms are not presented as missing tablet photographs.',
    'Federal schedule and Kansas schedule are reported separately from the dataset fields federalSchedule/federalScheduleStatus and kansasSchedule/kansasScheduleStatus. “Not verified/not scheduled” means no verified match in the published dataset, not a legal determination.',
    'The published 48,514-record Pill Identifier dataset contains only oral dosage forms (tablets, capsules, pills and 825 searchable lozenges). Patches, liquids, injections, transdermal systems and other non-oral-solid forms are not present in this dataset and are not counted as missing tablet photographs. Fentanyl has zero matching records in this oral-solid dataset.',
    'Individual medication rows with zero records mean the medication class is absent from the published oral-solid dataset (for example pharmaceutical fentanyl products); they are not evidence of a missing tablet coverage gap.',
    'Kansas-controlled substances include federal scheduled products because Kansas adopts federal schedules plus state additions; schedule categories overlap and are therefore not additive.',
    'No law-enforcement encounter-frequency claims are made. No official Kansas-specific encounter-frequency dataset is bundled with CopHub; prioritization here follows the requested medication list and verified controlled-substance schedules only.',
    'All approved NLM photographs are historical reference images from the NLM Pillbox 2020-08 final archive (capture dates not recorded); current appearance may differ. Verified_current_product means the current published record still matches the archived NDC and characteristics; verified_historical_product means the record is historical/discontinued. It does not prove the historical photo shows medication currently in circulation.',
  ],
}
fs.mkdirSync(path.join(ROOT, 'data', 'pill-identifier'), { recursive: true })
fs.mkdirSync(path.join(ROOT, 'docs', 'pill-identifier'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'data', 'pill-identifier', 'photo-le-coverage-report.json'), JSON.stringify(overall, null, 2) + '\n')

const fmt = (n) => Number(n).toLocaleString('en-US')
const pctStr = (n) => `${Number(n).toFixed(2)}%`
const scheduleText = (map) => Object.entries(map).map(([k, v]) => `${k} (${v})`).join('; ')
const sourcesText = (obj) => Object.entries(obj).map(([k, v]) => `${k}: ${v}`).join('; ') || '—'
let md = `# Pill Photograph Coverage — Law-Enforcement Medication Audit\n\nAudit date: ${AUDIT_DATE}\n\n`
md += `This report separates searchable oral tablet/capsule records (current Pill Identifier scope) from patches, liquids, injections and other dosage forms outside the feature scope. Counts come from \`public/pill-identifier/search-index.json\` and \`public/pill-identifier/photos/catalog.json\` (${fmt(catalog.photos.length)} approved photographs).\n\n`
md += `## Overall\n\n`
md += `| Metric | Value |\n|---|---:|\n`
md += `| Total medication records | ${fmt(records.length)} |\n| Searchable records | ${fmt(searchable.length)} |\n| Searchable oral tablet/capsule records (scope) | ${fmt(searchableOral.length)} |\n| Searchable records outside Pill Identifier scope (other forms) | ${fmt(searchableOtherForms.length)} |\n| Approved photographs | ${fmt(catalog.photos.length)} |\n| Coverage of all searchable records | ${pctStr(catalog.stats.coveragePctOfSearchableRecords)} |\n| Coverage of searchable oral tablet/capsule records | ${pctStr(pct(searchableOral.filter((r) => photoByNdc.has(r.productNdc)).length, searchableOral.length))} |\n| Verified current product associations | ${fmt(catalog.stats.recordsWithVerifiedCurrentProductAssociation)} |\n| Verified historical/discontinued product associations | ${fmt(catalog.stats.recordsWithVerifiedHistoricalContinuity)} |\n| Approved associations where archived labeler differs | ${fmt(catalog.stats.recordsWithLabelerChanged)} |\n| Archive/source dates | ${uniqueList(catalog.photos.map((p) => p.archiveDate || p.sourceDate || '')).join(', ')} |\n| Verification dates | ${uniqueList(catalog.photos.map((p) => String(p.verifiedAt || '').slice(0, 10))).join(', ')} |\n\n`
md += `## Controlled-substance and prescription category coverage (searchable oral tablets/capsules)\n\n| Category | Records | Current | Historical | Approved | Coverage |\n|---|---:|---:|---:|---:|---:|\n`
for (const s of scheduleCoverage) md += `| ${s.label} | ${fmt(s.searchableOralTabletCapsuleRecords)} | ${fmt(s.currentRecords)} | ${fmt(s.historicalRecords)} | ${fmt(s.approvedPhotographs)} | ${pctStr(s.coveragePct)} |\n`
md += `\nCategories overlap (for example, a federal Schedule II product is also counted in Kansas-controlled substances if Kansas schedule is verified). They are not additive. “Not verified/not scheduled” means no verified controlled-substance match in the published dataset, not a legal determination.\n\n`
md += `## Medication coverage\n\n| Medication | Searchable oral tablet/capsule records | Current | Historical | Approved photos | Coverage | Current verified | Historical verified | Federal schedule (record count) | Kansas schedule (record count) | Source |\n|---|---:|---:|---:|---:|---:|---:|---:|---|---|---|\n`
for (const r of overall.medications) md += `| ${r.label} | ${fmt(r.oralTabletCapsuleSearchableRecords)} | ${fmt(r.currentOralTabletCapsuleRecords)} | ${fmt(r.historicalOralTabletCapsuleRecords)} | ${fmt(r.approvedPhotographsOralTabletCapsule)} | ${pctStr(r.coveragePctOralTabletCapsule)} | ${fmt(r.verifiedCurrentProductAssociations)} | ${fmt(r.verifiedHistoricalProductAssociations)} | ${scheduleText(r.federalScheduleBreakdown)} | ${scheduleText(r.kansasScheduleBreakdown)} | ${sourcesText(r.photographSource)} |\n`
md += `\nAll forms outside the current Pill Identifier scope are counted separately per medication below; they are not reported as missing tablet photographs.\n\n`
md += `## Strengths, labelers, dosage forms and imprints\n\n| Medication | Strengths total / with photo | Labelers total / with photo | Dosage forms | Unique imprints / with photo | Photo archive/source date | Verification dates |\n|---|---:|---:|---|---:|---|---|\n`
for (const r of overall.medications) {
  md += `| ${r.label} | ${r.availableStrengths.length} / ${r.strengthsWithPhotographCoverage.length} | ${r.manufacturerLabelerCoverage.uniqueLabelers} / ${r.manufacturerLabelerCoverage.labelersWithPhotoCoverage} | ${r.dosageForms.map((d) => `${d.key} (${d.approved}/${d.total})`).join('; ') || '—'} | ${r.uniqueImprints} / ${r.imprintsWithPhotographCoverage} | ${r.photographArchiveDates.join(', ') || '—'} | ${r.photographVerificationDates.join(', ') || '—'} |\n`
}
md += `\n## Detailed medication breakdown\n\n`
for (const r of overall.medications) {
  md += `### ${r.label}\n\n`
  md += `- Searchable all forms: ${fmt(r.totalSearchableRecordsAllForms)} (current ${fmt(r.currentSearchableRecordsAllForms)}, historical ${fmt(r.historicalSearchableRecordsAllForms)}); oral tablet/capsule: ${fmt(r.oralTabletCapsuleSearchableRecords)}; approved all forms: ${fmt(r.approvedPhotographsAllForms)}; approved oral tablet/capsule: ${fmt(r.approvedPhotographsOralTabletCapsule)} (${pctStr(r.coveragePctOralTabletCapsule)}).\n`
  md += `- Out-of-scope forms: ${fmt(r.outsidePillIdentifierScope.searchableRecords)} searchable records${r.outsidePillIdentifierScope.dosageForms.length ? ` (${r.outsidePillIdentifierScope.dosageForms.join(', ')})` : ''}; approved photographs in those forms: ${fmt(r.outsidePillIdentifierScope.approvedPhotographs)}.${r.notPresentInPublishedOralSolidDataset ? ` ${r.notPresentNote}` : ''}\n`
  md += `- Strengths available: ${r.availableStrengths.join('; ') || '—'}.\n`
  md += `- Strengths with photograph coverage: ${r.strengthsWithPhotographCoverage.join('; ') || '—'}.\n`
  md += `- Labelers with coverage (top): ${r.manufacturerLabelerCoverage.details.filter((x) => x.approved > 0).slice(0, 12).map((x) => `${x.key} (${x.approved}/${x.total})`).join('; ') || '—'}.\n`
  md += `- Dosage forms: ${r.dosageForms.map((d) => `${d.key} (${d.approved} photos / ${d.total} records)`).join('; ') || '—'}.\n`
  md += `- Unique imprints: ${r.uniqueImprints}; with photograph coverage: ${r.imprintsWithPhotographCoverage} (${pctStr(r.imprintCoveragePct)}).\n`
  md += `- Federal schedule: ${scheduleText(r.federalScheduleBreakdown)}. Kansas schedule: ${scheduleText(r.kansasScheduleBreakdown)}.\n`
  md += `- Photograph source: ${sourcesText(r.photographSource)}; archive/source date: ${r.photographArchiveDates.join(', ') || '—'}; ${r.photographAgeNote}; verified: ${r.photographVerificationDates.join(', ') || '—'}.\n\n`
}
md += `## Notes and limits\n\n${overall.notes.map((n) => `- ${n}`).join('\n')}\n`
fs.writeFileSync(path.join(ROOT, 'docs', 'pill-identifier', 'PHOTO-COVERAGE-LE.md'), md)
console.log(JSON.stringify({ report: 'data/pill-identifier/photo-le-coverage-report.json', markdown: 'docs/pill-identifier/PHOTO-COVERAGE-LE.md', auditDate: AUDIT_DATE, overall: overall.dataset, scheduleCoverage, namedMedicationCount: namedReports.length, otherControlled: { records: otherControlledReport.oralTabletCapsuleSearchableRecords, approved: otherControlledReport.approvedPhotographsOralTabletCapsule, coveragePct: otherControlledReport.coveragePctOralTabletCapsule } }, null, 2))
