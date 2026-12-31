// CI gate: fail loudly instead of publishing bad legal data. Runs after the
// sync steps, before the build and deploy. Exits non-zero when anything is
// incomplete, duplicated, or would shrink the tracked set — so the workflow
// halts and the previous production build stays in place.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'

const load = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)))
const sections = load('../../data/sections.json')
const statutes = load('../../data/statutes.json')
const status = load('../../data/sync-status.json')
const quarantine = load('../../data/quarantine.json')
const offenses = load('../../data/offenses.json')
const discovered = (() => {
  try {
    return load('../../data/discovered.json')
  } catch {
    return []
  }
})()
const stateLaws = (() => {
  try {
    return load('../../data/state-laws.json')
  } catch {
    return []
  }
})()

let fail = false
const warn = (m) => {
  console.log('VERIFY: ' + m)
  fail = true
}

const codes = Object.keys(sections)
const missing = codes.filter((c) => !statutes[c] || !statutes[c].text || !statutes[c].title)
if (missing.length) warn(`missing/empty statute data for ${missing.length} code(s): ${missing.slice(0, 10).join(', ')}`)
if (!status.lastSyncedAt) warn('no lastSyncedAt')
if (status.errors?.length) warn(`${status.errors.length} fetch error(s)`)
if (status.fetched !== codes.length) warn(`fetched ${status.fetched}/${codes.length}`)
for (const q of quarantine.parse ?? []) warn(`quarantined parse failure: ${q.code}`)

// Duplicate prevention: a discovered statute must not collide with a sheet
// offense or with another discovered entry (keyed by K.S.A. code).
const sheetCodes = new Set(offenses.filter((o) => o.ksa_code).map((o) => o.ksa_code))
const discCodes = discovered.map((d) => d.ksa_code)
if (new Set(discCodes).size !== discCodes.length) warn('duplicate codes within discovered.json')
for (const c of discCodes) if (sheetCodes.has(c)) warn(`discovered code also in offenses.json: ${c}`)
const stateLawCodes = stateLaws.map((d) => d.ksa_code)
if (new Set(stateLawCodes).size !== stateLawCodes.length) warn('duplicate codes within state-laws.json')
for (const c of stateLawCodes) {
  if (sheetCodes.has(c)) warn(`state-law code also in offenses.json: ${c}`)
  if (discCodes.includes(c)) warn(`state-law code also in discovered.json: ${c}`)
  if (!sections[c]) warn(`state-law code missing from sections.json: ${c}`)
  if (!statutes[c]?.text || !statutes[c]?.title) warn(`state-law code missing verified text: ${c}`)
}

// Full KSA inventory reconciliation (all 89 official chapters).
const inventory = (() => { try { return load('../../data/ksa-inventory.json') } catch { return null } })()
if (!inventory) warn('missing data/ksa-inventory.json')
else {
  const ic = inventory.counts ?? {}
  const ir = inventory.reconciliation ?? {}
  if (!ir.xmlEqualsActivePlusInactive) warn('KSA inventory XML does not reconcile to active + inactive')
  if (ic.xmlSections !== (ic.activeIndexed ?? 0) + (ic.inactiveXmlOnly ?? 0)) warn('KSA inventory section counts do not add up')
  if (ic.tracked !== codes.length) warn(`KSA inventory tracked count ${ic.tracked} != sections.json ${codes.length}`)
  if ((ic.trackedNotInXml ?? 0) !== 0) warn(`KSA tracked codes missing from official XML: ${ic.trackedNotInXml}`)
  if ((ic.trackedUrlMismatch ?? 0) !== 0) warn(`KSA tracked URL mismatches: ${ic.trackedUrlMismatch}`)
  if ((ic.trackedCaptionMismatch ?? 0) !== 0) warn(`KSA tracked caption mismatches: ${ic.trackedCaptionMismatch}`)
  if ((ir.chapterFailures ?? []).length) warn(`KSA inventory chapter failures: ${ir.chapterFailures.length}`)
}

// Administrative regulations: KAR Agency 115 (KDWP) reference dataset.
const kar = (() => { try { return load('../../data/kar.json') } catch { return null } })()
if (!kar) warn('missing data/kar.json')
else {
  const policies = kar.policies ?? []
  if (!policies.length) warn('kar.json has no policies')
  const karCodes = policies.map((p) => p.citation)
  if (new Set(karCodes).size !== karCodes.length) warn('duplicate KAR citations in kar.json')
  const badKar = policies.filter((p) => !p.citation || !p.title || !p.text || p.text.length < 30 || !p.sourceUrl || !p.id)
  if (badKar.length) warn(`KAR policies missing verified content/fields: ${badKar.length} (${badKar.slice(0, 4).map((p) => p.citation || p.id).join(', ')})`)
  const activeKar = policies.filter((p) => p.effectiveStatus === 'EFFECTIVE').length
  if (kar.counts?.policies !== policies.length || kar.counts?.effective !== activeKar) warn('kar.json counts do not match policy records')
}

// KDWP official regulations summaries.
const kdwp = (() => { try { return load('../../data/kdwp.json') } catch { return null } })()
if (!kdwp) warn('missing data/kdwp.json')
else {
  const docs = kdwp.documents ?? []
  if (docs.length < 3) warn(`kdwp.json has only ${docs.length} regulation documents`)
  const badDocs = docs.filter((d) => !d.id || !d.title || !d.text || d.text.length < (String(d.kind).endsWith('-web') ? 800 : 5000) || !d.documentUrl || !/^[0-9a-f]{64}$/i.test(d.contentHashSha256 ?? ''))
  if (badDocs.length) warn(`KDWP documents missing verified content/fields: ${badDocs.length}`)
  if (kdwp.counts?.documents !== docs.length) warn('kdwp.json document count mismatch')
}

// Official KAR monitoring (SOS proposed notices + Kansas Register).
const karMonitor = (() => { try { return load('../../data/kar-monitor.json') } catch { return null } })()
if (!karMonitor) warn('missing data/kar-monitor.json')
else {
  const docs = karMonitor.documents ?? []
  if (!docs.length) warn('kar-monitor.json has no documents')
  if (new Set(docs.map((d) => d.id)).size !== docs.length) warn('duplicate document ids in kar-monitor.json')
  const badDocs = docs.filter((d) => !d.id || !d.type || !d.url || !/^https:\/\/(sos\.ks\.gov|rules\.ks\.gov)\//.test(d.url) || !d.statusLabel)
  if (badDocs.length) warn(`kar-monitor entries missing source/status metadata: ${badDocs.length}`)
  const badProposed = docs.filter((d) => (d.type === 'proposed' || d.type === 'hearing') && (d.enforceable === true || d.proposed !== true))
  if (badProposed.length) warn(`proposed/hearing KAR documents incorrectly marked enforceable: ${badProposed.length}`)
  const futureLeak = docs.filter((d) => d.effectiveDate && d.effectiveDate > karMonitor.today && d.enforceable === true && d.type !== 'index')
  if (futureLeak.length) warn(`future-effective KAR documents marked enforceable: ${futureLeak.length}`)
  if (karMonitor.counts?.documents !== docs.length) warn('kar-monitor.json document count mismatch')
  if (!karMonitor.sources?.sosProposed || !karMonitor.sources?.ksRegister) warn('kar-monitor.json missing per-source status metadata')
  for (const [key, src] of Object.entries(karMonitor.sources ?? {})) {
    if (src && src.ok === false && src.lastSuccessAt === undefined) warn(`kar-monitor source ${key} has no lastSuccessAt metadata`)
  }
}

// Case law metadata index.
const caseLaw = (() => { try { return load('../../data/case-law.json') } catch { return null } })()
if (!caseLaw) warn('missing data/case-law.json')
else {
  const cases = caseLaw.cases ?? []
  if (!cases.length) warn('case-law.json has no cases')
  if (new Set(cases.map((c) => c.id)).size !== cases.length) warn('duplicate case ids in case-law.json')
  const dockets = cases.map((c) => c.docket).filter(Boolean)
  if (new Set(dockets).size !== dockets.length) warn('duplicate docket numbers in case-law.json')
  const badCases = cases.filter((c) => !c.id || !c.title || !c.court || c.status !== 'Published' || !c.sourceUrl)
  if (badCases.length) warn(`case-law entries missing metadata: ${badCases.length}`)
  const missingSummary = cases.filter((c) => c.sourceKind === 'courtlistener-feed' && !c.summaryExcerpt)
  if (missingSummary.length) warn(`mirror case-law entries missing official excerpt: ${missingSummary.length}`)
  const badHistory = cases.filter((c) => c.sourceKind === 'courtlistener-feed' && !/Subsequent history/i.test(c.historyNote ?? ''))
  if (badHistory.length) warn(`mirror case-law entries missing subsequent-history warning: ${badHistory.length}`)
  if (caseLaw.counts?.cases !== cases.length) warn('case-law.json counts do not match records')
  if (caseLaw.counts?.supreme !== cases.filter((c) => c.court === 'Supreme Court').length) warn('case-law supreme count mismatch')
  if (caseLaw.counts?.appeals !== cases.filter((c) => c.court === 'Court of Appeals').length) warn('case-law appeals count mismatch')
}

// Legal-reference search dataset.
const references = (() => { try { return load('../../data/references.json') } catch { return null } })()
if (!references) warn('missing data/references.json')
else {
  const refs = references.references ?? []
  if (!refs.length) warn('references.json has no references')
  if (new Set(refs.map((r) => r.reference_id)).size !== refs.length) warn('duplicate reference ids in references.json')
  const badRefs = refs.filter((r) => !r.reference_id || !r.reference_citation || !r.reference_text || r.reference_text.length < 40 || !r.reference_url || r.category !== 'Legal Reference')
  if (badRefs.length) warn(`references missing required reference fields: ${badRefs.length}`)
  const badNotes = refs.filter((r) => !/reference only/i.test(r.quick_notes ?? '') || !/not an offense/i.test(r.quick_notes ?? ''))
  if (badNotes.length) warn(`references missing accurate reference-only/not-an-offense notes: ${badNotes.length}`)
  const expectedKar = (kar?.policies ?? []).filter((p) => p.effectiveStatus === 'EFFECTIVE').length
  const refKar = refs.filter((r) => r.reference_type === 'kar').length
  const refKdwp = refs.filter((r) => r.reference_type === 'kdwp').length
  const refCases = refs.filter((r) => r.reference_type === 'case_law').length
  const refFederal = refs.filter((r) => r.reference_type === 'federal').length
  if (refFederal < 1) warn('references.json has no federal references')
  const expectedCases = (caseLaw?.cases ?? []).length
  if (refCases !== expectedCases) warn(`references case-law count ${refCases} != case-law cases ${expectedCases}`)
  if (refKar !== expectedKar) warn(`references KAR count ${refKar} != effective KAR policies ${expectedKar}`)
  if (references.counts?.total !== refs.length || references.counts?.karEffective !== refKar || references.counts?.kdwpChunks !== refKdwp || references.counts?.caseLaw !== refCases || references.counts?.federal !== refFederal) warn('references.json counts do not match records')
}

const federal = (() => { try { return load('../../data/federal.json') } catch { return null } })()
if (!federal) warn('missing data/federal.json')
else {
  const items = federal.items ?? []
  if (items.length < 10) warn(`federal.json has only ${items.length} references`)
  const bad = items.filter((x) => !x.id || !x.citation || !x.text || x.text.length < 150 || !x.sourceUrl)
  if (bad.length) warn(`federal references missing content/fields: ${bad.length}`)
  if (federal.counts?.sections !== items.length) warn('federal.json counts do not match records')
}

// Full official KSA corpus (all active-index pages + XML-only inactive pages).
const ksaFull = (() => { try { return load('../../data/ksa-full/coverage.json') } catch { return null } })()
if (!ksaFull) warn('missing data/ksa-full/coverage.json')
else {
  const c = ksaFull.counts ?? {}
  if (c.activeIndexRecords !== inventory?.counts?.activeIndexed) warn(`full KSA active-index count ${c.activeIndexRecords} != inventory ${inventory?.counts?.activeIndexed}`)
  if (c.xmlOnlyInactivePages !== inventory?.counts?.inactiveXmlOnly) warn(`full KSA XML-only page count ${c.xmlOnlyInactivePages} != inventory ${inventory?.counts?.inactiveXmlOnly}`)
  if (c.fetched !== (c.active ?? 0) + (c.repealed ?? 0)) warn('full KSA fetched count does not equal active + repealed')
  if (c.failed !== 0 || (c.unverifiedActiveIndex ?? 0) !== 0) warn(`full KSA has unverified/failed active-index records: ${c.failed ?? '?'}/${c.unverifiedActiveIndex ?? '?'}`)
  if (c.inactiveVerified !== c.inactiveXmlOnly) warn(`full KSA inactive pages not all independently verified: ${c.inactiveVerified}/${c.inactiveXmlOnly}`)
  if ((c.inactiveUnexpectedActive ?? 0) !== 0) warn(`full KSA inactive pages unexpectedly active and unresolved: ${c.inactiveUnexpectedActive}`)
  if (c.fullyCoveredChapters !== c.totalChapters || !c.totalChapters) warn(`full KSA chapters incomplete: ${c.fullyCoveredChapters}/${c.totalChapters}`)
  if ((c.active ?? 0) < 30000 || (c.repealed ?? 0) < 14000) warn('full KSA verified active/repealed counts look incomplete')
  if ((c.verifiedActive ?? -1) !== c.active || (c.verifiedRepealedInActiveIndex ?? -1) !== c.repealed) warn('full KSA verified status totals do not reconcile')
  const cp = (() => { try { return load('../../data/ksa-full/checkpoint.json') } catch { return null } })()
  if (!cp) warn('missing data/ksa-full/checkpoint.json')
  else {
    if (Object.keys(cp.failures ?? {}).length) warn(`full KSA checkpoint has ${Object.keys(cp.failures).length} recorded failures`)
    const done = Object.values(cp.chapters ?? {}).filter((x) => x.status === 'done' && x.inventoryHash)
    if (done.length !== (c.totalChapters ?? 0)) warn(`full KSA checkpoint done chapters ${done.length} != ${c.totalChapters}`)
  }
  const dir = new URL('../../data/ksa-full/', import.meta.url)
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^ch.*\.json\.gz$/.test(f)) : []
  if (files.length !== c.totalChapters) warn(`full KSA chapter dataset files ${files.length} != ${c.totalChapters}`)
  const diskBytes = files.reduce((n, f) => n + statSync(new URL(f, dir)).size, 0)
  if (diskBytes !== c.bytes) warn(`full KSA dataset bytes ${diskBytes} != coverage ${c.bytes}`)
}

// All-agency K.A.R. corpus (Secretary of State public policy library).
const karFull = (() => { try { return load('../../data/kar-full/coverage.json') } catch { return null } })()
if (!karFull) warn('missing data/kar-full/coverage.json')
else {
  const c = karFull.counts ?? {}
  if (!c.agenciesListed || c.agenciesComplete !== c.agenciesListed) warn(`all-agency KAR incomplete: ${c.agenciesComplete}/${c.agenciesListed}`)
  if ((c.agenciesListed ?? 0) < 117) warn(`all-agency KAR has only ${c.agenciesListed} agencies`)
  if ((c.policies ?? 0) < 18000) warn(`all-agency KAR has only ${c.policies} policies`)
  if (c.policiesListed !== c.policies) warn(`all-agency KAR policies ${c.policies} != listed ${c.policiesListed}`)
  if (c.failed !== 0 || Object.keys(karFull.failures ?? {}).length) warn(`all-agency KAR has ${c.failed ?? '?'} policy failures`)
  if (c.effective + c.inactive !== c.policies) warn('all-agency KAR effective/inactive totals do not add up')
  const statusSum = Object.values(c.statuses ?? {}).reduce((n, v) => n + v, 0)
  if (statusSum !== c.policies) warn('all-agency KAR status breakdown does not match policies')
  if ((c.effective ?? 0) < 1 || (c.inactive ?? 0) < 1) warn('all-agency KAR is missing effective or inactive classified policies')
  const cp = (() => { try { return load('../../data/kar-full/checkpoint.json') } catch { return null } })()
  if (!cp) warn('missing data/kar-full/checkpoint.json')
  else {
    if (Object.keys(cp.failures ?? {}).length) warn(`all-agency KAR checkpoint has ${Object.keys(cp.failures).length} recorded failures`)
    const done = Object.values(cp.agencies ?? {}).filter((x) => x.status === 'done' && x.policyMetasSignature)
    if (done.length !== c.agenciesListed) warn(`all-agency KAR checkpoint done agencies ${done.length} != ${c.agenciesListed}`)
  }
  const dir = new URL('../../data/kar-full/', import.meta.url)
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^agency-.*\.json\.gz$/.test(f)) : []
  if (files.length !== c.agenciesListed) warn(`all-agency KAR agency files ${files.length} != ${c.agenciesListed}`)
  const diskBytes = files.reduce((n, f) => n + statSync(new URL(f, dir)).size, 0)
  if (diskBytes !== c.bytes) warn(`all-agency KAR dataset bytes ${diskBytes} != coverage ${c.bytes}`)
}

// Legal Database metadata and offense classification/element integrity.
const legalDb = (() => { try { return load('../../data/legal-database.json') } catch { return null } })()
if (!legalDb) warn('missing data/legal-database.json')
else {
  const ch = legalDb.chapters ?? []
  const ag = legalDb.agencies ?? []
  if (ch.length !== 89) warn(`legal-database.json has ${ch.length} KSA chapters, expected 89`)
  if (ag.length !== 117) warn(`legal-database.json has ${ag.length} KAR agencies, expected 117`)
  const badCh = ch.filter((c) => !c.id || !c.title || !c.officialTitle || !c.sourceUrl || !/^https:\/\/www\.ksrevisor\.gov\/statutes\/ksa_ch/i.test(c.sourceUrl))
  if (badCh.length) warn(`legal-database chapters missing verified titles/URLs: ${badCh.length}`)
  const badAg = ag.filter((a) => !a.id || !a.name || !Number.isFinite(a.policies))
  if (badAg.length) warn(`legal-database agencies missing official names/counts: ${badAg.length}`)
  if (new Set(ch.map((c) => c.id)).size !== ch.length) warn('duplicate KSA chapter ids in legal-database.json')
  if (new Set(ag.map((a) => a.id)).size !== ag.length) warn('duplicate KAR agency ids in legal-database.json')
  if (ksaFull && ch.length !== (ksaFull.counts?.totalChapters ?? -1)) warn('legal-database chapter count does not match full KSA coverage')
  if (karFull && ag.length !== (karFull.counts?.agenciesListed ?? -1)) warn('legal-database agency count does not match full KAR coverage')
}
// Per-source synchronization metadata and honest last-success timestamps.
const sourceStatus = (() => { try { return load('../../data/source-status.json') } catch { return null } })()
if (!sourceStatus) warn('missing data/source-status.json')
else {
  const srcs = sourceStatus.sources ?? {}
  const required = ['ksaTracked', 'ksaFull', 'karFull', 'karAgency115', 'karMonitorSosProposed', 'karMonitorRegister', 'kdwp', 'federal', 'legislativeNews', 'caseLaw', 'references', 'legalDatabaseMeta']
  const missing = required.filter((k) => !srcs[k])
  if (missing.length) warn(`source-status missing sources: ${missing.join(', ')}`)
  for (const [id, src] of Object.entries(srcs)) {
    if (!src || typeof src !== 'object') { warn(`source-status invalid entry ${id}`); continue }
    if (src.lastSuccessAt && Number.isNaN(Date.parse(src.lastSuccessAt))) warn(`source-status ${id} has invalid lastSuccessAt`)
    if (src.lastAttemptAt && Number.isNaN(Date.parse(src.lastAttemptAt))) warn(`source-status ${id} has invalid lastAttemptAt`)
    if (src.ok === false && src.lastSuccessAt === null) { /* first-ever failure is allowed to be explicit null */ }
  }
  if (sourceStatus.overall?.sourcesTotal !== Object.keys(srcs).length) warn('source-status overall source count mismatch')
  const lastSync = (() => { try { return load('../../data/last-sync.json') } catch { return null } })()
  if (!lastSync) warn('missing data/last-sync.json')
  else {
    const expected = srcs.ksaTracked?.lastSuccessAt ?? null
    if (lastSync.lastSuccessfulSyncAt !== expected) warn(`last-sync timestamp ${lastSync.lastSuccessfulSyncAt} does not match KSA tracked lastSuccessAt ${expected}`)
    if (lastSync.statusGeneratedAt && Number.isNaN(Date.parse(lastSync.statusGeneratedAt))) warn('last-sync statusGeneratedAt invalid')
  }
}

for (const [file, list] of [['offenses.json', offenses], ['discovered.json', discovered], ['state-laws.json', stateLaws]]) {
  const bad = list.filter((o) => !o.title || !Array.isArray(o.elements) || o.elements.length === 0 || !['I', 'M', 'M/F', 'F', '?'].includes(o.offense_type) || (!o.state_law && !o.fine) || o.reference_type)
  if (bad.length) warn(`${file} has ${bad.length} record(s) missing title/elements/classification/fine or mislabeled as references`)
}
// Accidental-removal guard: the tracked set must never shrink.
const unresolvedCount = (quarantine.unresolved ?? []).length
if (Object.keys(statutes).length < Object.keys(sections).length - unresolvedCount) {
  warn(`statutes.json shrank: ${Object.keys(statutes).length} < ${Object.keys(sections).length - unresolvedCount}`)
}

if (fail) {
  console.log('VERIFY FAILED — skipping build/deploy')
  process.exit(1)
}
console.log(`VERIFY OK - ${Object.keys(statutes).length} statutes, ${codes.length} tracked, ${unresolvedCount} unresolved, ${discCodes.length} discovered, ${stateLawCodes.length} statewide reference statutes, ${kar?.policies?.length ?? 0} KAR policies, ${kdwp?.documents?.length ?? 0} KDWP documents, ${references?.references?.length ?? 0} legal references, KSA inventory reconciled, full KSA ${ksaFull?.counts?.active ?? 0} active/${ksaFull?.counts?.repealed ?? 0} repealed, all-agency KAR ${karFull?.counts?.policies ?? 0} policies/${karFull?.counts?.agenciesListed ?? 0} agencies`)
