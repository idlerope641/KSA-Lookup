// Generate the legal-reference News items bundled with the app from verified
// KAR monitoring, the all-agency KAR corpus, KDWP snapshots, Kansas appellate
// case-law metadata and the federal/reference index.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const read = (rel, fallback) => { try { return JSON.parse(readFileSync(P(rel), 'utf8')) } catch { return fallback } }
const dateOf = (iso, fallback) => String(iso ?? '').slice(0, 10) || fallback
const clean = (s, max = 1500) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const slug = (s) => clean(s, 80).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
const excerptAround = (text, terms, max = 560) => {
  const s = clean(text, 20000)
  const m = s.match(new RegExp(`[^.]{0,220}(?:${terms})[^.]{0,320}\\.?`, 'i'))
  return clean(m ? m[0] : s.slice(0, max), max)
}

function main() {
  const kar = read('data/kar.json', null)
  const karFull = read('data/kar-full/coverage.json', null)
  const karMonitor = read('data/kar-monitor.json', null)
  const kdwp = read('data/kdwp.json', null)
  const caseLaw = read('data/case-law.json', null)
  const refs = read('data/references.json', null)
  const legislative = read('data/legislative-news.json', { items: [], errors: [] })
  const now = new Date().toISOString().slice(0, 10)
  const today = now
  const items = []

  const add = (item) => { if (item?.id && item?.title) items.push(item) }

  if (kar?.counts) {
    add({
      id: `ref-kar-agency115-${kar.counts.policies}-${kar.counts.effective}`,
      date: dateOf(kar.generatedAt, now),
      title: `KAR Agency 115 regulations available: ${kar.counts.policies} policies`,
      summary: `${kar.counts.effective} currently effective Kansas Administrative Regulations for the Department of Wildlife and Parks are available as legal references (not offenses). Verify current effective status on rules.ks.gov.`,
      sourceUrl: 'https://rules.ks.gov/',
      sourceName: 'Kansas Secretary of State — rules.ks.gov',
      status: 'reference',
      statusCode: 'administrative',
      statusLabel: 'Administrative Regulation',
      severity: 'info',
    })
  }
  if (karFull?.counts) {
    add({
      id: `ref-kar-full-${karFull.counts.policies}-${karFull.counts.effective}-${karFull.counts.inactive}`,
      date: dateOf(karFull.generatedAt, now),
      title: `All-agency K.A.R. corpus available: ${karFull.counts.policies} policies across ${karFull.counts.agenciesListed} agencies`,
      summary: `${karFull.counts.effective} effective and ${karFull.counts.inactive} inactive official Kansas Administrative Regulations are searchable by citation, agency, title and full text under the K.A.R. filter. Verify current effective status on rules.ks.gov before enforcement.`,
      sourceUrl: 'https://rules.ks.gov/',
      sourceName: 'Kansas Secretary of State — rules.ks.gov',
      status: 'reference',
      statusCode: 'administrative',
      statusLabel: 'Administrative Regulation',
      severity: 'info',
    })
  }

  // Official KAR monitoring: SOS proposed/hearing notices and Kansas Register
  // permanent/temporary/effective-date documents. Proposed/hearing documents are
  // never marked enforceable; future adopted regulations appear in Upcoming.
  if (karMonitor?.documents?.length) {
    const docs = karMonitor.documents
    const maxIssue = Math.max(0, ...docs.filter((d) => d.type !== 'proposed' && d.type !== 'index').map((d) => Number(d.issueNumber) || 0))
    const wildlife = (d) => /wildlife|wildlife and parks|115-/i.test(`${d.agency || ''} ${(d.citations || []).join(' ')}`)
    const recent = (d) => (Number(d.issueNumber) || 0) >= maxIssue - 11
    const selected = docs.filter((d) => {
      if (d.type === 'proposed') return true
      if (d.type === 'index') return false
      if (wildlife(d)) return true
      if (d.effectiveDate && d.effectiveDate > today) return true
      return recent(d)
    })
    for (const d of selected) {
      const statusSlug = slug(d.statusLabel || 'administrative')
      const id = `kar-mon-${d.id}-${statusSlug}-${d.effectiveDate || d.hearingDate || 'na'}`
      const cites = (d.citations || []).slice(0, 12)
      const citeText = cites.length ? cites.join(', ') : 'see official notice'
      const isProposed = d.type === 'proposed' || d.type === 'hearing'
      const date = isProposed && d.type === 'proposed' ? (dateOf(karMonitor.lastAttemptAt, now)) : (d.issueDate || d.hearingDate || dateOf(d.fetchedAt, now))
      let title = ''
      let summary = ''
      if (d.type === 'proposed') {
        title = `Proposed K.A.R. hearing notice — ${d.agency} (hearing ${d.hearingDate || 'date not listed'})`
        summary = `PROPOSED — NOT IN EFFECT AND NOT LAW. Kansas Secretary of State lists proposed permanent regulations: ${citeText}. Hearing date: ${d.hearingDate || 'not listed'}. ${(d.entries || []).slice(0, 8).join('; ')}. This is a proposal open for comment, not an enforceable regulation; verify the hearing notice and adopted text with the agency and rules.ks.gov.`
      } else if (d.type === 'hearing') {
        title = `Public hearing on proposed K.A.R. — ${d.agency}`
        summary = `PROPOSED — NOT IN EFFECT AND NOT LAW. Kansas Register ${d.registerCitation || d.issue}: public hearing notice for proposed regulations ${citeText}${d.hearingDate ? `; hearing ${d.hearingDate}` : ''}. Proposed regulations are not enforceable until adopted and effective. Verify the official notice on rules.ks.gov.`
      } else if (d.type === 'temporary') {
        title = `${d.effectiveDate && d.effectiveDate > today ? 'Temporary/Emergency K.A.R. — not yet effective' : 'Temporary/Emergency K.A.R. — filed'} — ${d.agency}`
        summary = `Temporary/emergency Kansas Administrative Regulations published in ${d.registerCitation || d.issue}: ${citeText}. ${d.effectiveDate ? `Official text gives an effective/amended date of ${d.effectiveDate}.` : 'No explicit calendar effective date was parsed; verify effective status.'} Temporary regulations can expire or be superseded; verify current status and expiration on rules.ks.gov before enforcement.`
      } else if (d.type === 'permanent') {
        const future = d.effectiveDate && d.effectiveDate > today
        title = `${future ? 'Adopted K.A.R. — not yet effective' : 'Adopted K.A.R.'}${d.effectiveDate ? ` (${d.effectiveDate})` : ''} — ${d.agency}: ${cites.slice(0, 4).join(', ') || 'see official document'}`
        summary = `Permanent Kansas Administrative Regulations published in ${d.registerCitation || d.issue}: ${citeText}. ${d.effectiveDate ? `The official text states an effective/amended date of ${d.effectiveDate}${future ? ' (future — not yet effective; do not treat as currently enforceable)' : ''}.` : 'No explicit calendar effective date was parsed; verify effective status.'} Verify current effective status and any later amendments on rules.ks.gov before enforcement.`
      } else {
        title = `Kansas Register K.A.R. notice — ${d.agency || 'Kansas Secretary of State'}`
        summary = `Official Kansas Register document (${d.registerCitation || d.issue}): ${citeText}. Verify current status on rules.ks.gov.`
      }
      add({
        id,
        date,
        title: clean(title, 260),
        summary: clean(summary, 1700),
        sourceUrl: d.url,
        sourceName: 'Kansas Secretary of State / Kansas Register',
        status: d.statusCode || 'administrative',
        statusCode: d.statusCode || 'administrative',
        statusLabel: d.statusLabel || 'Administrative Regulation',
        category: 'administrative',
        proposed: !!d.proposed,
        enforceable: !!d.enforceable,
        effective: d.effectiveDate || undefined,
        effectiveDate: d.effectiveDate || undefined,
        lastAction: d.type === 'proposed' ? `Proposed K.A.R. hearing ${d.hearingDate || ''}`.trim() : d.registerCitation || d.issue || undefined,
        lastActionAt: date,
        verifiedAt: dateOf(d.fetchedAt || karMonitor.generatedAt, now),
        severity: isProposed || (d.effectiveDate && d.effectiveDate > today) ? 'watch' : 'info',
        regulation: {
          type: d.type,
          agency: d.agency || '',
          citations: cites,
          hearingDate: d.hearingDate || undefined,
          effectiveDate: d.effectiveDate || undefined,
          registerCitation: d.registerCitation || '',
          issue: d.issue || '',
          issueDate: d.issueDate || undefined,
          proposed: !!d.proposed,
          enforceable: !!d.enforceable,
        },
      })
    }
    // Latest Index to Administrative Regulations summary (future-effective list).
    const indexes = docs.filter((d) => d.type === 'index').sort((a, b) => (Number(b.issueNumber) || 0) - (Number(a.issueNumber) || 0))
    const idx = indexes[0]
    if (idx?.entries?.length) {
      const relevant = idx.entries.filter((e) => /^115-/.test(e.citation) || /^(10|16|22|23|37)-/.test(e.citation)).slice(0, 10)
      add({
        id: `kar-index-${idx.issueNumber}-${idx.entries.length}`,
        date: idx.issueDate || dateOf(idx.fetchedAt, now),
        title: `K.A.R. future effective date index: ${idx.entries.length} regulations listed (${idx.issue})`,
        summary: `Official Kansas Register Index to Administrative Regulations (${idx.registerCitation || idx.issue}) lists ${idx.entries.length} new, amended or revoked regulations with future effective dates and the Register issue where each appears. Law-enforcement-related entries listed: ${relevant.length ? relevant.map((e) => `${e.citation} ${e.action} (Issue ${e.issue})`).join('; ') : 'none in this index issue'}. This index is a pointer to future effective dates, not an enforceable regulation by itself; verify each regulation on rules.ks.gov.`,
        sourceUrl: idx.url,
        sourceName: 'Kansas Secretary of State — Kansas Register',
        status: 'administrative',
        statusCode: 'administrative',
        statusLabel: 'K.A.R. Future Effective Dates Index',
        category: 'administrative',
        proposed: true,
        enforceable: false,
        verifiedAt: dateOf(idx.fetchedAt || karMonitor.generatedAt, now),
        severity: 'watch',
        regulation: { type: 'index', citations: idx.entries.map((e) => e.citation).slice(0, 100), registerCitation: idx.registerCitation || '', issue: idx.issue || '' },
      })
    }
  }

  if (kdwp?.counts) {
    const docs = kdwp.documents ?? []
    const titles = [...new Set(docs.map((d) => d.kind))].join(', ')
    add({
      id: `ref-kdwp-${docs.length}-${kdwp.counts.characters ?? 0}`,
      date: dateOf(kdwp.generatedAt, now),
      title: `KDWP hunting, fishing and boating regulation references: ${docs.length} official documents`,
      summary: `Official Kansas Department of Wildlife and Parks documents (${docs.length} documents; kinds: ${titles}) including regulation summaries, seasons, fees, forecasts, reports and current notices are searchable as legal references. Seasonal pages are snapshots; verify current emergency closures, area restrictions and WMA notices on ksoutdoors.gov before enforcement.`,
      sourceUrl: 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes',
      sourceName: 'Kansas Department of Wildlife and Parks',
      status: 'reference',
      statusCode: 'kdwp',
      statusLabel: 'KDWP Update',
      category: 'kdwp',
      severity: 'info',
    })
    // Freshness-aware notices and seasonal reports. IDs include a content hash so
    // new News items appear only when official page content changes.
    for (const d of docs.filter((x) => x.seasonalOrNotice || x.stale)) {
      const updated = d.contentUpdatedAt || ''
      const fetched = dateOf(d.fetchedAt, now)
      const hash = String(d.contentHashSha256 || '').slice(0, 10)
      const date = updated || fetched
      const stale = !!d.stale
      const notice = excerptAround(d.text, 'closed|closure|refuge|season|bag limit|creel|permit|updated|emergency|restriction|road|flood|ice', 620)
      add({
        id: `kdwp-notice-${d.id}-${hash}`,
        date,
        title: clean(stale ? `KDWP snapshot (refresh failed — verify current status): ${d.title}` : `KDWP notice/season update (page updated ${updated || fetched}): ${d.title}`, 240),
        summary: clean(`${d.freshnessNote || `Official KDWP snapshot fetched ${fetched}. Verify current notices before enforcement.`} ${notice ? `Official page excerpt: ${notice}` : ''} This is a page snapshot, not a confirmed live closure feed; the Kansas Migratory Bird Reports page returned HTTP 403 to automation.`, 1700),
        sourceUrl: d.documentUrl || d.sourceUrl,
        sourceName: 'Kansas Department of Wildlife and Parks',
        status: 'kdwp',
        statusCode: 'kdwp',
        statusLabel: 'KDWP Update',
        category: 'kdwp',
        severity: 'watch',
        verifiedAt: fetched,
        freshness: {
          fetchedAt: d.fetchedAt || '',
          contentUpdatedAt: updated || undefined,
          stale,
          note: d.freshnessNote || '',
        },
      })
    }
  }

  if (caseLaw?.counts) {
    const cases = caseLaw.cases ?? []
    const latest = cases.slice(0, 5)
    const latestDate = latest[0]?.date || dateOf(caseLaw.generatedAt, now)
    add({
      id: `ref-caselaw-${caseLaw.counts.cases}-${latestDate}`,
      date: latestDate,
      title: `Kansas appellate case-law index: ${caseLaw.counts.cases} decisions (${caseLaw.counts.supreme} Supreme, ${caseLaw.counts.appeals} Appeals)`,
      summary: `Published Kansas Supreme Court and Court of Appeals metadata is searchable as legal references, prioritizing criminal, traffic, search/seizure, arrest, constitutional and evidence decisions. Recent examples: ${latest.map((c) => `${c.title} (${c.court}, ${c.date}${c.docket ? `, No. ${c.docket}` : ''})`).join('; ')}. Summary excerpts are official opinion text excerpts, not holdings generated by KSA Lookup. The official decisions page blocks automated access (HTTP ${caseLaw.officialSource?.status || 403}); updates use the Free Law Project CourtListener mirror feed. Verify subsequent history and controlling status on official Kansas appellate records before relying on any decision.`,
      sourceUrl: caseLaw.source?.url ?? 'https://kscourts.gov/Cases-Decisions/Decisions',
      sourceName: 'Kansas Judicial Branch / CourtListener mirror',
      status: 'reference',
      statusCode: 'case-law',
      statusLabel: 'Case Law',
      category: 'case-law',
      severity: 'info',
      verifiedAt: dateOf(caseLaw.generatedAt, now),
    })
  }
  if (refs?.counts) {
    add({
      id: `ref-index-${refs.counts.total}-${refs.counts.caseLaw ?? 0}-${refs.counts.karEffective}`,
      date: dateOf(refs.generatedAt, now),
      title: `Legal reference index updated: ${refs.counts.total} references`,
      summary: `${refs.counts.karEffective} effective KAR policies, ${refs.counts.kdwpChunks} KDWP regulation excerpts and ${refs.counts.caseLaw ?? 0} published case metadata entries are searchable under the K.A.R., KDWP, Case Law and Federal filters. These are references, not offense cards.`,
      sourceUrl: 'https://rules.ks.gov/',
      status: 'reference',
      statusCode: 'reference',
      severity: 'info',
    })
  }
  const doc = { generatedAt: new Date().toISOString(), items }
  writeFileSync(P('data/reference-news.json'), JSON.stringify(doc, null, 1) + '\n')

  // Remote feed consumed by active-session checks. It combines bundled
  // reference/regulatory updates with verified legislative events from the
  // official API. Failed official sources preserve previously verified items.
  const remoteItems = [...(Array.isArray(legislative.items) ? legislative.items : []), ...items]
  const sourceFailures = []
  for (const e of legislative.errors ?? []) sourceFailures.push(`Kansas Legislature: ${e?.message ?? e}`)
  if (karMonitor && karMonitor.complete === false) {
    for (const [k, v] of Object.entries(karMonitor.sources ?? {})) if (v && v.ok === false) sourceFailures.push(`KAR ${k}: ${v.error || 'refresh failed; prior verified data preserved'}`)
  }
  if (kdwp?.documents?.some((d) => d.stale)) sourceFailures.push('KDWP: one or more official pages failed refresh; previously verified snapshots preserved with freshness warnings')
  const syncAttempts = read('data/sync-attempts.json', { attempts: {} })?.attempts ?? {}
  for (const [key, attempt] of Object.entries(syncAttempts)) {
    if (attempt?.lastAttemptAt && attempt?.lastError) sourceFailures.push(`Sync ${key}: ${attempt.lastError}`)
  }
  if (caseLaw?.officialSource?.ok === false && caseLaw?.mirrorSource?.ok === false) sourceFailures.push(`Kansas case law: official page HTTP ${caseLaw.officialSource?.status || 0} and CourtListener mirror unavailable; prior verified metadata preserved`)
  const remote = {
    updated: new Date().toISOString(),
    generatedAt: legislative.generatedAt ?? null,
    karMonitorGeneratedAt: karMonitor?.generatedAt ?? null,
    caseLawGeneratedAt: caseLaw?.generatedAt ?? null,
    kdwpGeneratedAt: kdwp?.generatedAt ?? null,
    source: 'Kansas Legislature official API + Kansas Secretary of State KAR/Register + KDWP snapshots + Kansas Judicial Branch/CourtListener mirror',
    sourceFailures,
    items: remoteItems,
  }
  writeFileSync(P('public/news.json'), JSON.stringify(remote, null, 1) + '\n')
  console.log(`reference/monitoring news: ${items.length} items (${items.filter((i) => i.statusCode === 'administrative').length} administrative, ${items.filter((i) => i.statusCode === 'kdwp').length} KDWP, ${items.filter((i) => i.statusCode === 'case-law').length} case-law); remote news feed: ${remoteItems.length} items, source warnings ${sourceFailures.length}`)
}

main()
