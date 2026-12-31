// Full inventory-based integrity audit (not just trusting headline counts).
// Scans every compressed K.S.A. chapter and K.A.R. agency file and cross-checks
// legal-database metadata, references, KDWP, case law and federal datasets.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const read = (rel, fallback = null) => { try { return JSON.parse(readFileSync(P(rel), 'utf8')) } catch { return fallback } }
const issues = []
const fail = (msg) => { issues.push(msg) }
const summary = {}
const now = new Date().toISOString()

// --- K.S.A. full corpus ---
const ksaCoverage = read('data/ksa-full/coverage.json')
const legalDb = read('data/legal-database.json')
if (!ksaCoverage) fail('missing KSA full coverage')
else {
  const count = ksaCoverage.counts ?? {}
  const files = readdirSync(P('data/ksa-full')).filter((f) => /^ch.+\.json\.gz$/.test(f))
  const seenCodes = new Set()
  let records = 0, active = 0, repealed = 0, duplicateCodes = 0, emptyText = 0, chapterMismatch = 0, badRecords = 0
  const chaptersSeen = new Set()
  const countsByChapter = {}
  for (const file of files) {
    let doc
    try { doc = JSON.parse(gunzipSync(readFileSync(P('data/ksa-full', file))).toString()) } catch { fail(`unreadable KSA file ${file}`); continue }
    const chapter = String(doc.chapter ?? '')
    chaptersSeen.add(chapter)
    const recs = doc.records ?? []
    if (doc.count !== recs.length) fail(`KSA ${file} count mismatch ${doc.count} != ${recs.length}`)
    countsByChapter[chapter] = recs.length
    for (const r of recs) {
      records++
      if (r.chapter && String(r.chapter) !== chapter) chapterMismatch++
      if (!r.code || !r.title || !r.text || r.text.length < 5) badRecords++
      if (r.text === 'Repealed' || r.text === 'Reserved') { /* valid short historical markers */ }
      if (r.repealed === true) repealed++; else active++
      if (seenCodes.has(r.code)) duplicateCodes++; else seenCodes.add(r.code)
      if (r.repealed !== true && (!r.text || r.text.length < 20)) emptyText++
    }
  }
  summary.ksa = { chaptersScanned: chaptersSeen.size, files: files.length, records, active, repealed, uniqueCodes: seenCodes.size, duplicateCodes, chapterMismatch, badRecords, emptyActiveText: emptyText }
  if (chaptersSeen.size !== 89) fail(`KSA chapters scanned ${chaptersSeen.size} != 89`)
  if (records !== count.fetched || records !== (count.active + count.repealed)) fail(`KSA scanned records ${records} != coverage counts ${count.fetched}`)
  if (active !== count.active || repealed !== count.repealed) fail(`KSA active/repealed scan ${active}/${repealed} != coverage ${count.active}/${count.repealed}`)
  if (duplicateCodes) fail(`KSA duplicate codes: ${duplicateCodes}`)
  if (chapterMismatch) fail(`KSA records with wrong chapter field: ${chapterMismatch}`)
  if (badRecords) fail(`KSA records missing core fields: ${badRecords}`)
  if (count.unverifiedActiveIndex || count.inactiveUnexpectedActive || count.failed) fail(`KSA coverage counts report unverified/failed records: ${JSON.stringify(count)}`)
  if (count.fullyCoveredChapters !== 89 || count.totalChapters !== 89) fail('KSA coverage not all 89 chapters complete')
}

// --- K.A.R. full corpus ---
const karCoverage = read('data/kar-full/coverage.json')
const karFiles = readdirSync(P('data/kar-full')).filter((f) => /^agency-.+\.json\.gz$/.test(f))
if (!karCoverage) fail('missing KAR coverage')
else {
  const agencies = karCoverage.agencies ?? {}
  const seenIds = new Set()
  let records = 0, effective = 0, inactive = 0, duplicateCitationIds = 0, badRecords = 0, agencyMismatch = 0
  const citationsGlobal = new Set()
  let duplicateGlobal = 0
  for (const file of karFiles) {
    let doc
    try { doc = JSON.parse(gunzipSync(readFileSync(P('data/kar-full', file))).toString()) } catch { fail(`unreadable KAR file ${file}`); continue }
    const aid = String(doc.agency?.id ?? doc.agencyId ?? file.replace(/^agency-|\.json\.gz$/g, ''))
    seenIds.add(aid)
    const cov = agencies[aid]
    const recs = doc.records ?? []
    records += recs.length
    if (doc.count !== recs.length) fail(`KAR ${file} count mismatch`)
    if (cov && (cov.policies !== recs.length)) fail(`KAR agency ${aid} count mismatch with coverage`)
    let eff = 0, ina = 0
    const localCites = new Set()
    for (const r of recs) {
      if (r.effectiveStatus === 'EFFECTIVE') eff++; else ina++
      if (!r.id || !r.citation || !r.title || !r.text || r.text.length < 5 || !r.agency) badRecords++
      if (r.agency && String(r.agency) !== aid) agencyMismatch++
      if (localCites.has(r.citation)) duplicateCitationIds++; else localCites.add(r.citation)
      if (citationsGlobal.has(r.citation)) duplicateGlobal++; else citationsGlobal.add(r.citation)
    }
    effective += eff; inactive += ina
    if (cov && (cov.effective !== eff || (cov.policies - cov.effective) !== ina)) fail(`KAR agency ${aid} effective/inactive mismatch`)
  }
  const covIds = Object.keys(agencies)
  const missingFiles = covIds.filter((id) => !seenIds.has(id))
  const extraFiles = [...seenIds].filter((id) => !covIds.includes(id))
  summary.kar = { agenciesIndexed: covIds.length, agencyFiles: karFiles.length, records, effective, inactive, uniqueCitations: citationsGlobal.size, duplicateCitationsWithinAgency: duplicateCitationIds, duplicateCitationsAcrossAgencies: duplicateGlobal, badRecords, agencyMismatch, missingFiles, extraFiles }
  if (covIds.length !== 117) fail(`KAR authoritative agency count ${covIds.length} != 117`)
  if (karFiles.length !== 117 || missingFiles.length || extraFiles.length) fail(`KAR agency file mismatch missing=${missingFiles.slice(0, 5)} extra=${extraFiles.slice(0, 5)}`)
  if (records !== karCoverage.counts.policies || effective !== karCoverage.counts.effective || inactive !== karCoverage.counts.inactive) fail('KAR totals do not match coverage')
  if (badRecords) fail(`KAR records missing core fields: ${badRecords}`)
  if (agencyMismatch) fail(`KAR records with wrong agency: ${agencyMismatch}`)
  const dbAgencies = legalDb?.agencies ?? []
  const dbIds = new Set(dbAgencies.map((a) => String(a.id)))
  const missingInDb = covIds.filter((id) => !dbIds.has(String(id)))
  const extraInDb = [...dbIds].filter((id) => !covIds.includes(String(id)))
  const nameMismatch = dbAgencies.filter((a) => agencies[String(a.id)] && agencies[String(a.id)].name !== a.name).map((a) => a.id)
  summary.kar.legalDbAgencies = dbAgencies.length
  if (dbAgencies.length !== 117 || missingInDb.length || extraInDb.length) fail(`Legal Database agency IDs mismatch full KAR corpus: missing=${missingInDb.slice(0, 5)} extra=${extraInDb.slice(0, 5)}`)
  if (nameMismatch.length) fail(`Legal Database agency names differ from official corpus: ${nameMismatch.slice(0, 5)}`)
}

// --- Legal Database chapters ---
if (legalDb) {
  const chapters = legalDb.chapters ?? []
  const ids = chapters.map((c) => String(c.id))
  const bad = chapters.filter((c) => !c.id || !c.title || !c.officialTitle || !/^https:\/\/www\.ksrevisor\.gov\/statutes\/ksa_ch/i.test(c.sourceUrl || ''))
  summary.legalDatabase = { chapters: chapters.length, agencies: (legalDb.agencies ?? []).length, duplicateChapters: ids.length - new Set(ids).size, badChapterMetadata: bad.length }
  if (chapters.length !== 89) fail(`Legal Database chapters ${chapters.length} != 89`)
  if (new Set(ids).size !== chapters.length) fail('Legal Database duplicate chapter IDs')
  if (bad.length) fail(`Legal Database chapters missing official metadata: ${bad.length}`)
  if (summary.ksa && chapters.length !== summary.ksa.chaptersScanned) fail('Legal Database chapter count differs from scanned KSA chapters')
} else fail('missing legal-database.json')

// --- References / KDWP / federal / case law / KAR monitor ---
const refs = read('data/references.json')
const kdwp = read('data/kdwp.json')
const federal = read('data/federal.json')
const caseLaw = read('data/case-law.json')
const karMonitor = read('data/kar-monitor.json')
const legislative = read('data/legislative-news.json')
if (refs) {
  const list = refs.references ?? []
  const ids = list.map((r) => r.reference_id)
  summary.references = { total: list.length, duplicateIds: ids.length - new Set(ids).size, kar: list.filter((r) => r.reference_type === 'kar').length, kdwp: list.filter((r) => r.reference_type === 'kdwp').length, caseLaw: list.filter((r) => r.reference_type === 'case_law').length, federal: list.filter((r) => r.reference_type === 'federal').length }
  if (summary.references.duplicateIds) fail(`Duplicate legal reference IDs: ${summary.references.duplicateIds}`)
  const badNotes = list.filter((r) => !/reference only/i.test(r.quick_notes || '') || !/not an offense/i.test(r.quick_notes || ''))
  if (badNotes.length) fail(`References missing reference-only/not-offense notes: ${badNotes.length}`)
} else fail('missing references.json')
if (kdwp) {
  const docs = kdwp.documents ?? []
  const ids = docs.map((d) => d.id)
  const stale = docs.filter((d) => d.stale)
  const fresh = docs.filter((d) => d.freshnessNote)
  summary.kdwp = { documents: docs.length, pdf: docs.filter((d) => !String(d.kind).endsWith('-web')).length, web: docs.filter((d) => String(d.kind).endsWith('-web')).length, stalePreserved: stale.length, withFreshnessNote: fresh.length, officialHost: docs.every((d) => /^https?:\/\/(www\.)?ksoutdoors\.gov\//.test(d.documentUrl || d.sourceUrl || '')) }
  if (new Set(ids).size !== ids.length) fail('KDWP duplicate document ids')
  if (!summary.kdwp.officialHost) fail('KDWP document URL not on official ksoutdoors.gov host')
  if (fresh.length !== docs.length) fail(`KDWP documents without freshness/verification note: ${docs.length - fresh.length}`)
} else fail('missing kdwp.json')
if (federal) {
  const items = federal.items ?? []
  summary.federal = { sources: items.length, usc: items.filter((i) => String(i.id).startsWith('usc-')).length, cfr: items.filter((i) => String(i.id).startsWith('cfr-')).length, allOfficialHosts: items.every((i) => /(govinfo\.gov|ecfr\.gov|uscode\.house\.gov)/i.test(i.sourceUrl || i.url || '')) }
  if (!items.length) fail('federal.json has no sources')
  if (!summary.federal.allOfficialHosts) fail('Federal references include a non-official host')
} else fail('missing federal.json')
if (caseLaw) {
  const cases = caseLaw.cases ?? []
  const ids = cases.map((c) => c.id)
  const mirror = cases.filter((c) => c.sourceKind === 'courtlistener-feed')
  summary.caseLaw = { cases: cases.length, officialMetadata: cases.length - mirror.length, mirrorAdded: mirror.length, uniqueIds: new Set(ids).size, withExcerpt: cases.filter((c) => c.summaryExcerpt).length, withHistoryWarning: cases.filter((c) => /Subsequent history/i.test(c.historyNote || '')).length, officialSourceStatus: caseLaw.officialSource?.status ?? null }
  if (summary.caseLaw.uniqueIds !== cases.length) fail('Case law duplicate ids')
  if (cases.length < 34) fail('Case law count shrank below preserved official metadata')
  const badMirror = mirror.filter((c) => !c.summaryExcerpt || !/Subsequent history/i.test(c.historyNote || '') || !/^https:\/\/www\.courtlistener\.com\/opinion\//.test(c.sourceUrl || ''))
  if (badMirror.length) fail(`Mirror case-law entries missing excerpt/history warning/source: ${badMirror.length}`)
} else fail('missing case-law.json')
if (karMonitor) {
  const docs = karMonitor.documents ?? []
  const proposed = docs.filter((d) => d.type === 'proposed' || d.type === 'hearing')
  summary.karMonitor = { documents: docs.length, byType: docs.reduce((a, d) => { a[d.type] = (a[d.type] || 0) + 1; return a }, {}), complete: !!karMonitor.complete, sourceOk: Object.fromEntries(Object.entries(karMonitor.sources ?? {}).map(([k, v]) => [k, !!v?.ok])), proposedMarkedEnforceable: proposed.filter((d) => d.enforceable === true).length, futureMarkedEnforceable: docs.filter((d) => d.effectiveDate && d.effectiveDate > (karMonitor.today || now.slice(0, 10)) && d.enforceable === true).length }
  if (summary.karMonitor.proposedMarkedEnforceable || summary.karMonitor.futureMarkedEnforceable) fail('Proposed or future-effective KAR documents incorrectly marked enforceable')
  if (new Set(docs.map((d) => d.id)).size !== docs.length) fail('KAR monitor duplicate document ids')
} else fail('missing kar-monitor.json')
if (legislative) {
  const items = legislative.items ?? []
  summary.legislative = { items: items.length, byStatus: legislative.counts?.byStatus, errors: (legislative.errors ?? []).length }
  const proposedEnforceable = items.filter((i) => i.proposed && i.enforceable)
  if (proposedEnforceable.length) fail(`Proposed legislative items marked enforceable: ${proposedEnforceable.length}`)
} else fail('missing legislative-news.json')

// Future-effective tracked statutes are historical/future metadata only.
const statutes = read('data/statutes.json', {})
const futureStatutes = Object.values(statutes).filter((s) => s && typeof s === 'object' && s.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(s.effectiveDate) && s.effectiveDate > now.slice(0, 10))
summary.ksaTracked = { tracked: Object.keys(statutes).length, futureEffectiveDateMetadata: futureStatutes.length, repealedHistoryPreserved: Object.values(statutes).filter((s) => s?.repealed).length }

const report = {
  schema: 1,
  generatedAt: now,
  ok: issues.length === 0,
  note: 'Inventory-level integrity audit that scans every compressed KSA chapter and KAR agency file for duplicates, missing fields, count reconciliation, classification/enforceability invariants, and official-source metadata.',
  issues,
  summary,
}
writeFileSync(P('data/coverage-audit.json'), JSON.stringify(report, null, 1) + '\n')
console.log(JSON.stringify(summary, null, 1))
console.log(issues.length ? `\nCOVERAGE AUDIT FAILED (${issues.length}):\n- ${issues.join('\n- ')}` : '\nCOVERAGE AUDIT OK — all scanned inventories reconcile; see data/coverage-audit.json')
process.exitCode = issues.length ? 1 : 0
