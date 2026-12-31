// Generate the legal-reference News items bundled with the app from the
// verified KAR, KDWP and Kansas appellate case-law metadata files.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const read = (rel, fallback) => { try { return JSON.parse(readFileSync(P(rel), 'utf8')) } catch { return fallback } }
const dateOf = (iso, fallback) => String(iso ?? '').slice(0, 10) || fallback

function main() {
  const kar = read('data/kar.json', null)
  const karFull = read('data/kar-full/coverage.json', null)
  const kdwp = read('data/kdwp.json', null)
  const caseLaw = read('data/case-law.json', null)
  const refs = read('data/references.json', null)
  const legislative = read('data/legislative-news.json', { items: [], errors: [] })
  const now = new Date().toISOString().slice(0, 10)
  const items = []

  if (kar?.counts) {
    items.push({
      id: `ref-kar-${dateOf(kar.generatedAt, now)}`,
      date: dateOf(kar.generatedAt, now),
      title: `KAR Agency 115 regulations available: ${kar.counts.policies} policies`,
      summary: `${kar.counts.effective} currently effective Kansas Administrative Regulations for the Department of Wildlife and Parks are available as legal references (not offenses). Verify current effective status on rules.ks.gov.`,
      sourceUrl: 'https://rules.ks.gov/',
      status: 'reference',
      statusCode: 'administrative',
      statusLabel: 'Administrative Regulation',
      severity: 'info',
    })
  }
  if (karFull?.counts) {
    items.push({
      id: `ref-kar-full-${now}`,
      date: now,
      title: `All-agency K.A.R. corpus available: ${karFull.counts.policies} policies across ${karFull.counts.agenciesListed} agencies`,
      summary: `${karFull.counts.effective} effective and ${karFull.counts.inactive} inactive official Kansas Administrative Regulations are searchable by citation, agency, title and full text under the K.A.R. filter. Verify current effective status on rules.ks.gov before enforcement.`,
      sourceUrl: 'https://rules.ks.gov/',
      status: 'reference',
      statusCode: 'administrative',
      statusLabel: 'Administrative Regulation',
      severity: 'info',
    })
  }
  if (kdwp?.counts) {
    const titles = (kdwp.documents ?? []).map((d) => d.kind).join(', ')
    items.push({
      id: `ref-kdwp-${dateOf(kdwp.generatedAt, now)}`,
      date: dateOf(kdwp.generatedAt, now),
      title: 'KDWP hunting, fishing and boating regulation summaries available',
      summary: `Official Kansas Department of Wildlife and Parks documents (${(kdwp.documents ?? []).length} documents; kinds: ${titles}) including regulation summaries, seasons, fees and current notices are searchable as legal references. Check ksoutdoors.gov for emergency closures and current notices before enforcement.`,
      sourceUrl: 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes',
      status: 'reference',
      statusCode: 'kdwp',
      statusLabel: 'KDWP Update',
      category: 'kdwp',
      severity: 'info',
    })
  }
  if (caseLaw?.counts) {
    items.push({
      id: `ref-caselaw-${dateOf(caseLaw.generatedAt, now)}`,
      date: dateOf(caseLaw.generatedAt, now),
      title: `Published Kansas appellate decisions index added (${caseLaw.counts.cases} decisions)`,
      summary: `A metadata index of published Kansas Supreme Court and Court of Appeals decisions is available as legal references. The index does not summarize holdings; open the official opinion on kscourts.gov before relying on it.`,
      sourceUrl: caseLaw.source?.url ?? 'https://kscourts.gov/Cases-Decisions/Decisions',
      status: 'reference',
      statusCode: 'case-law',
      statusLabel: 'Case Law',
      category: 'case-law',
      severity: 'info',
    })
  }
  if (refs?.counts) {
    items.push({
      id: `ref-index-${dateOf(refs.generatedAt, now)}`,
      date: dateOf(refs.generatedAt, now),
      title: `Legal reference index updated: ${refs.counts.total} references`,
      summary: `${refs.counts.karEffective} effective KAR policies, ${refs.counts.kdwpChunks} KDWP regulation excerpts and ${refs.counts.caseLaw ?? 0} published case metadata entries are searchable under the K.A.R., KDWP, Case Law and Federal filters. These are references, not offense cards.`,
      sourceUrl: 'https://rules.ks.gov/',
      status: 'reference',
      severity: 'info',
    })
  }
  const doc = { generatedAt: new Date().toISOString(), items }
  writeFileSync(P('data/reference-news.json'), JSON.stringify(doc, null, 1) + '\n')

  // Remote feed consumed by daily active-session checks. It combines bundled
  // reference updates with verified legislative events from the official API;
  // failed official sources preserve previously verified items.
  const remoteItems = [...(Array.isArray(legislative.items) ? legislative.items : []), ...items]
  const remote = {
    updated: new Date().toISOString(),
    generatedAt: legislative.generatedAt ?? null,
    source: 'Kansas Legislature official API + Kansas Revisor/KDWP/case-law references',
    sourceFailures: (legislative.errors ?? []).map((e) => e?.message ?? String(e)),
    items: remoteItems,
  }
  writeFileSync(P('public/news.json'), JSON.stringify(remote, null, 1) + '\n')
  console.log(`reference news: ${items.length} items; remote news feed: ${remoteItems.length} items`)
}

main()
