// Build accurate per-source synchronization metadata. This intentionally does
// NOT use deployment/build time as a source's last-success timestamp. Failed
// remote refreshes keep their previous lastSuccessAt and report ok:false with
// the failure message; generatedAt is only the report generation time.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const read = (rel, fallback = null) => { try { return JSON.parse(readFileSync(P(rel), 'utf8')) } catch { return fallback } }
const iso = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v : null)
const toList = (v) => (Array.isArray(v) ? v : Object.entries(v ?? {}).map(([key, value]) => ({ chapter: key, id: key, ...(typeof value === 'object' && value ? value : { reason: String(value) }) })))

function main() {
  const now = new Date().toISOString()
  const ksaTracked = read('data/sync-status.json', {})
  const ksaFull = read('data/ksa-inventory.json', null)
  const ksaCoverage = read('data/ksa-full/coverage.json', null)
  const karFull = read('data/kar-full/coverage.json', null)
  const kar115 = read('data/kar.json', null)
  const karMonitor = read('data/kar-monitor.json', null)
  const kdwp = read('data/kdwp.json', null)
  const kdwpStatus = read('data/kdwp-status.json', null)
  const federal = read('data/federal.json', null)
  const legislative = read('data/legislative-news.json', null)
  const caseLaw = read('data/case-law-status.json', null) ?? read('data/case-law.json', null)
  const refs = read('data/references-status.json', null) ?? read('data/references.json', null)
  const legalDb = read('data/legal-database.json', null)
  const news = read('data/reference-news.json', null)
  const kdwpStale = (kdwp?.documents ?? []).filter((d) => d.stale)
  const monitors = karMonitor?.sources ?? {}
  const sources = {
    ksaTracked: {
      name: 'K.S.A. tracked statutes (ksrevisor.gov)',
      ok: !(ksaTracked.errors?.length) && !!iso(ksaTracked.lastSyncedAt),
      lastAttemptAt: iso(now),
      // The sync-status file is only replaced after a successful fetch; keep
      // its timestamp as the true last successful KSA sync.
      lastSuccessAt: iso(ksaTracked.lastSyncedAt),
      detail: `${ksaTracked.fetched ?? 0}/${ksaTracked.tracked ?? 0} tracked sections fetched`,
      error: (ksaTracked.errors ?? []).slice(0, 3).map((e) => `${e.code}: ${e.reason}`).join('; '),
    },
    ksaFull: {
      name: 'Complete K.S.A. corpus (89 chapters, official Revisor pages)',
      ok: ksaCoverage?.counts?.fullyCoveredChapters === ksaCoverage?.counts?.totalChapters && ksaCoverage?.counts?.totalChapters >= 89 && (ksaCoverage?.counts?.failed ?? 0) === 0 && (ksaCoverage?.counts?.unverifiedActiveIndex ?? 0) === 0 && (ksaCoverage?.counts?.inactiveUnexpectedActive ?? 0) === 0 && toList(ksaCoverage?.failures).length === 0,
      lastAttemptAt: iso(ksaCoverage?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(ksaCoverage?.generatedAt),
      detail: `${ksaCoverage?.counts?.fullyCoveredChapters ?? 0}/${ksaCoverage?.counts?.totalChapters ?? 0} chapters complete; ${(ksaCoverage?.counts?.active ?? 0) + (ksaCoverage?.counts?.repealed ?? 0)} records (${ksaCoverage?.counts?.active ?? 0} active, ${ksaCoverage?.counts?.repealed ?? 0} repealed/inactive)`,
      error: toList(ksaCoverage?.failures).slice(0, 2).map((f) => `${f.chapter ?? f.code ?? 'chapter'}: ${f.reason ?? f.error ?? 'failed'}`).join('; '),
    },
    karFull: {
      name: 'All-agency K.A.R. corpus (117 agencies, rules.ks.gov API)',
      ok: karFull?.counts?.agenciesComplete === karFull?.counts?.agenciesListed && karFull?.counts?.agenciesListed >= 117 && toList(karFull?.failures).length === 0 && !(karFull?.counts?.failed > 0),
      lastAttemptAt: iso(karFull?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(karFull?.generatedAt),
      detail: `${karFull?.counts?.agenciesComplete ?? 0}/${karFull?.counts?.agenciesListed ?? 0} agencies; ${karFull?.counts?.policies ?? 0} policies`,
      error: toList(karFull?.failures).slice(0, 2).map((f) => `${f.agency ?? f.id ?? 'agency'}: ${f.reason ?? f.error ?? 'failed'}`).join('; '),
    },
    karAgency115: {
      name: 'K.A.R. Agency 115 (KDWP) regulations',
      ok: !!(kar115?.policies?.length),
      lastAttemptAt: iso(kar115?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(kar115?.generatedAt),
      detail: `${kar115?.policies?.length ?? 0} policies`,
      error: '',
    },
    karMonitorSosProposed: {
      name: 'Kansas Secretary of State — proposed K.A.R. open for comment',
      ok: !!monitors.sosProposed?.ok,
      lastAttemptAt: iso(monitors.sosProposed?.lastAttemptAt),
      lastSuccessAt: iso(monitors.sosProposed?.lastSuccessAt),
      detail: `${monitors.sosProposed?.count ?? 0} proposed bundles`,
      error: monitors.sosProposed?.error || '',
    },
    karMonitorRegister: {
      name: 'Kansas Register regulations/notices (rules.ks.gov policy library)',
      ok: !!monitors.ksRegister?.ok,
      lastAttemptAt: iso(monitors.ksRegister?.lastAttemptAt),
      lastSuccessAt: iso(monitors.ksRegister?.lastSuccessAt),
      detail: `${monitors.ksRegister?.count ?? 0} documents across ${monitors.ksRegister?.issuesScanned ?? 0} issues`,
      error: monitors.ksRegister?.error || '',
    },
    kdwp: {
      name: 'KDWP regulations, seasons, forecasts and notice snapshots',
      ok: !!kdwp?.documents?.length && kdwpStale.length === 0,
      lastAttemptAt: iso(kdwp?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(kdwp?.generatedAt),
      detail: `${kdwp?.documents?.length ?? 0} documents (${kdwp?.counts?.webPages ?? 0} web pages refreshed, ${kdwpStale.length} preserved stale)`,
      error: kdwpStale.length ? `${kdwpStale.length} official page(s) failed refresh; prior verified snapshot preserved with freshness warning` : '',
      staleDocuments: kdwpStale.map((d) => ({ id: d.id, title: d.title, fetchedAt: d.fetchedAt })),
    },
    federal: {
      name: 'Selected federal references (govinfo.gov / ecfr.gov)',
      ok: !!(federal?.items?.length),
      lastAttemptAt: iso(federal?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(federal?.generatedAt),
      detail: `${federal?.counts?.sections ?? federal?.items?.length ?? 0} official sources (${federal?.counts?.usc ?? 0} U.S.C. / ${federal?.counts?.cfr ?? 0} C.F.R.)`,
      error: '',
    },
    legislativeNews: {
      name: 'Kansas Legislature bills & governor actions (official API)',
      ok: legislative?.status === 'ok' && !(legislative?.errors ?? []).length,
      lastAttemptAt: iso(legislative?.lastAttemptAt) ?? iso(legislative?.generatedAt),
      lastSuccessAt: legislative?.status === 'ok' ? iso(legislative?.generatedAt) : null,
      detail: `${legislative?.counts?.items ?? 0} items from ${legislative?.counts?.billsChecked ?? 0} bills / ${legislative?.counts?.governorActionsChecked ?? 0} governor actions`,
      error: (legislative?.errors ?? []).map((e) => e.message ?? String(e)).slice(0, 2).join('; '),
    },
    caseLaw: {
      name: 'Kansas appellate case law (official snapshot + CourtListener mirror)',
      ok: caseLaw?.status === 'ok' || !!caseLaw?.mirrorSource?.ok || !!caseLaw?.counts?.cases,
      lastAttemptAt: iso(caseLaw?.lastAttemptAt),
      lastSuccessAt: iso(caseLaw?.lastSuccessAt ?? caseLaw?.generatedAt),
      detail: `${caseLaw?.counts?.cases ?? 0} decisions; official source ${caseLaw?.officialSource?.ok ? 'available' : `HTTP ${caseLaw?.officialSource?.status ?? 'blocked'}`}; mirror ${caseLaw?.mirrorSource?.ok === false ? 'unavailable' : 'available'}`,
      error: caseLaw?.mirrorSource?.ok === false ? 'CourtListener mirror refresh failed; prior verified metadata preserved' : '',
    },
    references: {
      name: 'Searchable legal reference index',
      ok: !!(refs?.counts?.total),
      lastAttemptAt: iso(refs?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(refs?.generatedAt),
      detail: `${refs?.counts?.total ?? 0} references (${refs?.counts?.karEffective ?? 0} KAR, ${refs?.counts?.kdwpChunks ?? 0} KDWP, ${refs?.counts?.caseLaw ?? 0} case law, ${refs?.counts?.federal ?? 0} federal)`,
      error: '',
    },
    legalDatabaseMeta: {
      name: 'Legal Database official chapter/agency metadata',
      ok: !!(legalDb?.chapters?.length && legalDb?.agencies?.length),
      lastAttemptAt: iso(legalDb?.generatedAt) ?? iso(now),
      lastSuccessAt: iso(legalDb?.generatedAt),
      detail: `${legalDb?.chapters?.length ?? 0} chapters / ${legalDb?.agencies?.length ?? 0} agencies`,
      error: '',
    },
  }
  // Merge failed-attempt markers recorded by the sync workflow. A failure is
  // applied only when it occurred after the source's last successful timestamp,
  // so a later successful refresh automatically recovers the source.
  const attempts = read('data/sync-attempts.json', { attempts: {} })?.attempts ?? {}
  const attemptKeys = {
    ksaTracked: ['ksaTracked', 'ksaResolve', 'ksaDiscover', 'ksaInventory', 'ksaReconcile'],
    ksaFull: ['ksaFull', 'ksaInventory'],
    karFull: ['karFull'], karAgency115: ['karAgency115'],
    karMonitorSosProposed: ['karMonitorSosProposed'], karMonitorRegister: ['karMonitorRegister'],
    kdwp: ['kdwp'], federal: ['federal'], legislativeNews: ['legislativeNews'],
    caseLaw: ['caseLaw'], references: ['references'], legalDatabaseMeta: ['legalDatabaseMeta'],
  }
  for (const [id, keys] of Object.entries(attemptKeys)) {
    const src = sources[id]
    if (!src) continue
    for (const key of keys) {
      const a = attempts[key]
      if (!a?.lastAttemptAt) continue
      const attemptMs = Date.parse(a.lastAttemptAt)
      const successMs = src.lastSuccessAt ? Date.parse(src.lastSuccessAt) : 0
      if (!Number.isFinite(attemptMs) || attemptMs <= successMs) continue
      src.ok = false
      src.lastAttemptAt = a.lastAttemptAt
      src.error = [src.error, a.lastError || 'remote refresh failed; prior verified data preserved'].filter(Boolean).join('; ').slice(0, 400)
    }
  }
  const list = Object.entries(sources).map(([id, s]) => ({ id, ...s }))
  const failed = list.filter((s) => !s.ok)
  const lastSuccessTimes = list.map((s) => s.lastSuccessAt).filter(Boolean).sort()
  const doc = {
    schema: 1,
    generatedAt: now,
    note: 'generatedAt is when this status report was generated, not a data-source sync timestamp. Each source reports its own lastAttemptAt/lastSuccessAt. Failed refreshes keep their previous lastSuccessAt and ok:false.',
    overall: {
      ok: failed.length === 0,
      sourcesTotal: list.length,
      sourcesOk: list.length - failed.length,
      failedSources: failed.map((s) => s.id),
      latestAnySourceSuccessAt: lastSuccessTimes[lastSuccessTimes.length - 1] ?? null,
      oldestSourceSuccessAt: lastSuccessTimes[0] ?? null,
    },
    sources,
  }
  mkdirSync(P('data'), { recursive: true })
  mkdirSync(P('public'), { recursive: true })
  writeFileSync(P('data/source-status.json'), JSON.stringify(doc, null, 1) + '\n')
  writeFileSync(P('public/source-status.json'), JSON.stringify(doc, null, 1) + '\n')

  // The page displays this as the statute sync time; use the actual tracked KSA
  // sync timestamp, never the deployment time. If the tracked sync failed, it
  // remains the last successful timestamp and the source-status warnings show it.
  const lastSyncDoc = {
    lastSuccessfulSyncAt: sources.ksaTracked.lastSuccessAt,
    statusGeneratedAt: now,
    tracked: ksaTracked.tracked ?? 0,
    fetched: ksaTracked.fetched ?? 0,
    amended: (ksaTracked.amended ?? []).length,
    repealed: (ksaTracked.repealed ?? []).length,
    sourcesOk: doc.overall.sourcesOk,
    sourcesTotal: doc.overall.sourcesTotal,
    sourceWarnings: failed.map((s) => `${s.name}: ${s.error || 'refresh failed; previous verified data preserved'}`),
  }
  for (const rel of ['data/last-sync.json', 'public/last-sync.json']) {
    writeFileSync(P(rel), JSON.stringify(lastSyncDoc, null, 1) + '\n')
  }
  // docs/ may not exist in source checkouts; workflow stages docs after build.
  if (existsSync(P('docs'))) writeFileSync(P('docs/last-sync.json'), JSON.stringify(lastSyncDoc, null, 1) + '\n')
  console.log(`source-status: ${doc.overall.sourcesOk}/${doc.overall.sourcesTotal} sources current; last KSA sync ${sources.ksaTracked.lastSuccessAt || 'never'}; warnings ${failed.length}`)
}

main()
