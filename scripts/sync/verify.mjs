// CI gate: fail loudly instead of publishing bad legal data. Runs after the
// sync steps, before the build and deploy. Exits non-zero when anything is
// incomplete, duplicated, or would shrink the tracked set — so the workflow
// halts and the previous production build stays in place.
import { readFileSync, existsSync } from 'node:fs'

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

// Case law metadata index.
const caseLaw = (() => { try { return load('../../data/case-law.json') } catch { return null } })()
if (!caseLaw) warn('missing data/case-law.json')
else {
  const cases = caseLaw.cases ?? []
  if (!cases.length) warn('case-law.json has no cases')
  if (new Set(cases.map((c) => c.docket)).size !== cases.length) warn('duplicate docket numbers in case-law.json')
  const badCases = cases.filter((c) => !c.docket || !c.title || !c.court || c.status !== 'Published' || !c.sourceUrl)
  if (badCases.length) warn(`case-law entries missing metadata: ${badCases.length}`)
  if (caseLaw.counts?.cases !== cases.length) warn('case-law.json counts do not match records')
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

// Accidental-removal guard: the tracked set must never shrink.
const unresolvedCount = (quarantine.unresolved ?? []).length
if (Object.keys(statutes).length < Object.keys(sections).length - unresolvedCount) {
  warn(`statutes.json shrank: ${Object.keys(statutes).length} < ${Object.keys(sections).length - unresolvedCount}`)
}

if (fail) {
  console.log('VERIFY FAILED — skipping build/deploy')
  process.exit(1)
}
console.log(`VERIFY OK - ${Object.keys(statutes).length} statutes, ${codes.length} tracked, ${unresolvedCount} unresolved, ${discCodes.length} discovered, ${stateLawCodes.length} statewide reference statutes, ${kar?.policies?.length ?? 0} KAR policies, ${kdwp?.documents?.length ?? 0} KDWP documents, ${references?.references?.length ?? 0} legal references, KSA inventory reconciled`)
