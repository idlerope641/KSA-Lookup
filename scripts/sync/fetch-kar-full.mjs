// Fetch every officially published Kansas Administrative Regulation from the
// Secretary of State public policy library (rules.ks.gov).
//
// Crawls all agencies, nested article folders and policies, then fetches each
// policy detail and its accessible official HTML wording. Writes resumable
// per-agency checkpoints and gzip datasets under data/kar-full/.
//
// Complete-success integrity: an agency is marked done only after every policy
// in it has verified content. Failures are retried and recorded; the script
// exits non-zero while any policy remains missing.
//
// Usage:
//   node scripts/sync/fetch-kar-full.mjs [--force] [--agency=115]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, appendFileSync, readdirSync, statSync, rmSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const OUT = P('data/kar-full')
mkdirSync(OUT, { recursive: true })
const API = 'https://rules.ks.gov/api/policy-library-public'
const COLLECTION = '0ae1e448-f5a1-4e09-9d6d-a488ac7c284a'
const SITE = 'https://rules.ks.gov'
const CONC = Math.max(1, Math.min(40, Number(process.env.KAR_CONC || 24)))
const args = process.argv.slice(2)
const FORCE = args.includes('--force')
const ONLY_AGENCY = (args.find((a) => a.startsWith('--agency=')) ?? '').split('=')[1] || ''
const CHECKPOINT_FILE = path.join(OUT, 'checkpoint.json')
const COVERAGE_FILE = path.join(OUT, 'coverage.json')
const checkpoint = existsSync(CHECKPOINT_FILE) ? JSON.parse(readFileSync(CHECKPOINT_FILE, 'utf8')) : { agencies: {}, failures: {}, contentHashes: {} }

function writeAtomicJSON(file, value) {
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(value) + '\n')
  renameSync(tmp, file)
}
function saveCheckpoint() { writeAtomicJSON(CHECKPOINT_FILE, checkpoint) }
function sha256(s) { return createHash('sha256').update(s).digest('hex') }

function htmlToText(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&sect;/gi, '§')
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function getJson(url, retries = 3) {
  const text = await fetchWithTimeout(url, { timeoutMs: 30000, retries, headers: { accept: 'application/json' } })
  return JSON.parse(text)
}

async function listPolicies(sections, policyMap) {
  for (const s of sections ?? []) {
    for (const p of s.childPolicies ?? []) {
      if (!policyMap.has(p.uuid)) policyMap.set(p.uuid, p)
    }
    const nested = s.childSections ?? []
    if (nested.length) {
      for (const child of nested) {
        const detail = await getJson(`${API}/collections/${COLLECTION}/sections/${child.uuid}`)
        await listPolicies([{ ...child, childPolicies: detail.childPolicies ?? [], childSections: detail.childSections ?? [] }], policyMap)
      }
    }
  }
}
async function listAgencyPolicies(agency) {
  const policyMap = new Map()
  const agencySection = await getJson(`${API}/collections/${COLLECTION}/sections/${agency.uuid}`)
  for (const article of agencySection.childSections ?? []) {
    const sec = await getJson(`${API}/collections/${COLLECTION}/sections/${article.uuid}`)
    const attach = (p) => {
      if (!policyMap.has(p.uuid)) policyMap.set(p.uuid, { ...p, articleId: article.sectionId, articleName: article.name, articleUuid: article.uuid })
    }
    for (const p of sec.childPolicies ?? []) attach(p)
    await listPoliciesWithArticle(sec.childSections ?? [], article, policyMap)
  }
  for (const p of agencySection.childPolicies ?? []) {
    if (!policyMap.has(p.uuid)) policyMap.set(p.uuid, { ...p, articleId: '', articleName: '', articleUuid: '' })
  }
  return [...policyMap.values()]
}
async function listPoliciesWithArticle(sections, article, policyMap) {
  for (const child of sections ?? []) {
    const detail = await getJson(`${API}/collections/${COLLECTION}/sections/${child.uuid}`)
    for (const p of detail.childPolicies ?? []) {
      if (!policyMap.has(p.uuid)) policyMap.set(p.uuid, { ...p, articleId: article.sectionId, articleName: article.name, articleUuid: article.uuid })
    }
    await listPoliciesWithArticle(detail.childSections ?? [], article, policyMap)
  }
}

async function fetchPolicy(meta, agency) {
  let lastErr = ''
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const detailUrl = `${API}/collections/${COLLECTION}/policies/${meta.uuid}`
      const detail = await getJson(detailUrl, 1)
      const policy = detail.policy ?? {}
      const versions = policy.policyVersions ?? []
      const version = versions.find((v) => v.uuid === policy.currentVersionUuid) ?? versions.find((v) => v.isActive) ?? versions[0] ?? {}
      const doc = version.accessibleHtmlDocument ?? policy.accessibleHtmlDocument ?? null
      if (!doc?.contentUrl) throw new Error('no accessible HTML document')
      const contentUrl = doc.contentUrl.startsWith('http') ? doc.contentUrl : `${SITE}${doc.contentUrl}`
      const html = await fetchWithTimeout(contentUrl, { timeoutMs: 30000, retries: 1 })
      const text = htmlToText(html)
      if (!text || text.length < 30) throw new Error('empty accessible HTML text')
      const textHash = sha256(text)
      const sourceHash = doc.contentHashSha256 || ''
      if (sourceHash) checkpoint.contentHashes[meta.uuid] = { sourceHash, textHash, match: false }
      // Derive a human citation. API policy.citationId/sectionId normally carry it.
      const citation = String(policy.citationId || meta.sectionId || meta.citation || meta.policyFields?.find((f) => f.key === 'citation_id')?.value || '').trim()
      const title = String(policy.name || meta.name || meta.title || '').trim()
      if (!citation) throw new Error('missing citation')
      const fields = {}
      for (const f of policy.fields ?? []) if (f?.key) fields[f.key] = f.value ?? ''
      for (const f of version.fields ?? []) if (f?.key && fields[f.key] === undefined) fields[f.key] = f.value ?? ''
      const effectiveStatus = String(policy.effectiveStatus || meta.effectiveStatus || '').toUpperCase()
      return {
        id: meta.uuid,
        citation,
        title: title || `K.A.R. ${citation}`,
        agency: agency.sectionId,
        agencyName: agency.name,
        articleId: meta.articleId || '',
        articleName: meta.articleName || '',
        effectiveStatus,
        effectiveStart: fields.effective_start_date || '',
        effectiveEnd: fields.effective_end_date || '',
        version: version.number || '',
        sourceUrl: `${SITE}/browse/collections/${COLLECTION}/policies/${meta.uuid}`,
        apiUrl: detailUrl,
        contentUrl,
        contentHashSha256: sourceHash,
        textHashSha256: textHash,
        text,
        fetchedAt: new Date().toISOString(),
      }
    } catch (err) {
      lastErr = String(err?.message ?? err)
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)))
    }
  }
  return { id: meta.uuid, citation: meta.sectionId || meta.citation || '', title: meta.name || meta.title || '', error: lastErr || 'fetch failed', agency: agency.sectionId }
}

async function runPool(items, concurrency, fn) {
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= items.length) break
      try { await fn(items[i], i) } catch (err) { console.error('worker error', err?.message || err) }
    }
  }))
}

function loadAgencyRecords(agencyId) {
  const jsonl = path.join(OUT, `work-agency-${agencyId}.jsonl`)
  const records = new Map()
  if (existsSync(jsonl)) {
    for (const line of readFileSync(jsonl, 'utf8').split('\n')) {
      if (!line.trim()) continue
      try { const rec = JSON.parse(line); if (rec) records.set(rec.id, rec) } catch {}
    }
  }
  return { jsonl, records }
}

async function main() {
  const started = Date.now()
  const root = await getJson(`${API}/collections/${COLLECTION}/sections`)
  const allAgencies = (root.childSections ?? []).filter((a) => !ONLY_AGENCY || String(a.sectionId) === ONLY_AGENCY)
  console.log(`KAR platform: ${allAgencies.length} agencies`)

  // Refresh the policy list for every agency; refetch only new/changed policies.
  // Full wording is also refreshed weekly (or when --force is passed).
  const FULL_REFRESH_MS = 7 * 24 * 60 * 60 * 1000
  const metaSig = (m) => JSON.stringify([m.sectionId, m.name, m.effectiveStatus, m.articleId, m.articleName, m.articleUuid])
  for (const agency of allAgencies) {
    const id = String(agency.sectionId)
    const existing = checkpoint.agencies[id]
    const policyMetas = (await listAgencyPolicies(agency)).map((p) => ({
      uuid: p.uuid, sectionId: p.sectionId || p.citation || '', name: p.name || p.title || '',
      effectiveStatus: p.effectiveStatus || '', articleId: p.articleId || '', articleName: p.articleName || '', articleUuid: p.articleUuid || '',
    }))
    const signature = JSON.stringify(policyMetas.map((m) => [m.uuid, m.sectionId, m.name, m.effectiveStatus, m.articleId, m.articleName, m.articleUuid]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
    const previousSignature = existing?.policyMetasSignature || (existing?.policyMetas ? JSON.stringify(existing.policyMetas.map((m) => [m.uuid, m.sectionId, m.name, m.effectiveStatus, m.articleId, m.articleName, m.articleUuid]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))) : '')
    const lastFull = Date.parse(existing?.lastFullRefresh || '')
    const periodicFull = !Number.isFinite(lastFull) || (Date.now() - lastFull > FULL_REFRESH_MS)
    const fullRefresh = FORCE || (existing?.status === 'done' && periodicFull)
    const file = path.join(OUT, `agency-${id}.json.gz`)
    if (existing?.status === 'done' && existsSync(file) && previousSignature === signature && !fullRefresh) {
      checkpoint.agencies[id] = { ...existing, policyMetas, policyMetasSignature: signature, lastFullRefresh: existing.lastFullRefresh || new Date().toISOString() }
      saveCheckpoint()
      console.log(`agency ${id} ${agency.name}: unchanged (${existing.fetched}/${existing.total}), skipping`)
      continue
    }
    const { jsonl, records } = loadAgencyRecords(id)
    const currentIds = new Set(policyMetas.map((m) => m.uuid))
    if (fullRefresh) {
      records.clear()
      writeFileSync(jsonl, '')
    } else if (existing?.policyMetas) {
      const oldById = new Map(existing.policyMetas.map((m) => [m.uuid, m]))
      let removed = 0
      for (const m of policyMetas) {
        const old = oldById.get(m.uuid)
        if (!old || metaSig(old) !== metaSig(m)) {
          if (records.delete(m.uuid)) removed++
          delete checkpoint.failures[m.uuid]
        }
      }
      for (const old of existing.policyMetas) {
        if (!currentIds.has(old.uuid)) { if (records.delete(old.uuid)) removed++; delete checkpoint.failures[old.uuid] }
      }
      writeFileSync(jsonl, [...records.values()].map((r) => JSON.stringify(r)).join('\n') + (records.size ? '\n' : ''))
      if (removed) console.log(`  agency ${id}: refreshing ${removed} new/changed/removed policies`)
    }
    const total = policyMetas.length
    const missing = policyMetas.filter((m) => !records.has(m.uuid))
    checkpoint.agencies[id] = {
      name: agency.name, sectionId: id, status: 'in-progress', total, fetched: records.size, updatedAt: new Date().toISOString(),
      policyMetas, policyMetasSignature: signature, lastFullRefresh: existing?.lastFullRefresh || '',
    }
    saveCheckpoint()
    console.log(`agency ${id} ${agency.name}: ${total} policies, ${records.size} cached, ${missing.length} to fetch${fullRefresh ? ' (full refresh)' : ''}`)
    let doneCount = records.size
    await runPool(missing, CONC, async (meta) => {
      const rec = await fetchPolicy(meta, agency)
      if (rec.error) {
        checkpoint.failures[rec.id] = { agency: id, citation: rec.citation, title: rec.title, error: rec.error, at: new Date().toISOString() }
      } else {
        appendFileSync(jsonl, JSON.stringify(rec) + '\n')
        delete checkpoint.failures[rec.id]
      }
      doneCount++
      if (doneCount % 100 === 0 || doneCount === total) {
        checkpoint.agencies[id].fetched = doneCount
        saveCheckpoint()
        console.log(`  agency ${id}: ${doneCount}/${total}`)
      }
    })
    const finalRecords = loadAgencyRecords(id).records
    const good = [...finalRecords.values()].filter((r) => !r.error)
    const failed = policyMetas.filter((m) => !finalRecords.has(m.uuid) || finalRecords.get(m.uuid)?.error)
    if (failed.length) {
      checkpoint.agencies[id] = { ...checkpoint.agencies[id], status: 'incomplete', fetched: good.length, failed: failed.length, updatedAt: new Date().toISOString(), policyMetas, policyMetasSignature: signature }
      saveCheckpoint()
      console.error(`agency ${id}: ${failed.length} policies failed; will retry on next run`)
      continue
    }
    good.sort((a, b) => String(a.citation).localeCompare(String(b.citation), undefined, { numeric: true }))
    const counts = { total: good.length, effective: good.filter((r) => r.effectiveStatus === 'EFFECTIVE').length }
    counts.inactive = counts.total - counts.effective
    const payload = { schema: 1, generatedAt: new Date().toISOString(), agency: { id, name: agency.name, uuid: agency.uuid }, count: good.length, counts, records: good }
    const gz = gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 })
    const tmp = `${file}.tmp-${process.pid}`
    writeFileSync(tmp, gz); renameSync(tmp, file)
    // The gzip file is the committed dataset; the work log is only a resumable
    // fetch cache and can be recreated if a future incremental update needs it.
    rmSync(jsonl, { force: true })
    checkpoint.agencies[id] = { name: agency.name, sectionId: id, status: 'done', total: good.length, fetched: good.length, failed: 0, effective: counts.effective, inactive: counts.inactive, bytes: gz.length, completedAt: new Date().toISOString(), policyMetas, policyMetasSignature: signature, lastFullRefresh: fullRefresh ? new Date().toISOString() : (existing?.lastFullRefresh || new Date().toISOString()) }
    saveCheckpoint()
    console.log(`  agency ${id}: saved ${good.length} policies (${counts.effective} effective), ${(gz.length / 1024).toFixed(0)} KB`)
  }

  // Build coverage from the completed agency payloads on disk.
  const agencyCoverage = {}
  const statuses = {}
  let totals = { agenciesListed: allAgencies.length, agenciesFetched: 0, agenciesComplete: 0, policies: 0, effective: 0, inactive: 0, failed: 0, characters: 0, bytes: 0 }
  for (const agency of allAgencies) {
    const id = String(agency.sectionId)
    const file = path.join(OUT, `agency-${id}.json.gz`)
    if (!existsSync(file) || checkpoint.agencies[id]?.status !== 'done') continue
    const payload = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
    const records = payload.records ?? []
    for (const r of records) statuses[r.effectiveStatus || 'UNKNOWN'] = (statuses[r.effectiveStatus || 'UNKNOWN'] || 0) + 1
    agencyCoverage[id] = { id, name: agency.name, policies: records.length, effective: records.filter((r) => r.effectiveStatus === 'EFFECTIVE').length, bytes: statSync(file).size, characters: records.reduce((n, r) => n + (r.text?.length || 0), 0) }
    totals.agenciesFetched++; totals.agenciesComplete++
    totals.policies += records.length
    totals.effective += agencyCoverage[id].effective
    totals.inactive += records.length - agencyCoverage[id].effective
    totals.characters += agencyCoverage[id].characters
    totals.bytes += agencyCoverage[id].bytes
  }
  totals.policiesListed = Object.values(checkpoint.agencies).reduce((n, a) => n + (a.total || 0), 0)
  totals.failed = Object.keys(checkpoint.failures).length
  const coverage = {
    generatedAt: new Date().toISOString(),
    source: { name: 'Kansas Administrative Regulations — all published agencies', publisher: 'Kansas Secretary of State, Office of the Revisor of Statutes', url: 'https://rules.ks.gov/', api: API, collection: COLLECTION, note: 'Administrative regulations are legal references, not offenses. Verify current effective status before enforcement.' },
    counts: { ...totals, statuses, elapsedMs: Date.now() - started },
    agencies: agencyCoverage,
    failures: checkpoint.failures,
  }
  writeAtomicJSON(COVERAGE_FILE, coverage)
  console.log('FULL KAR COVERAGE', JSON.stringify(coverage.counts, null, 1))
  if (totals.agenciesComplete < allAgencies.length || totals.failed || totals.policies === 0) process.exitCode = 1
}

main().catch((err) => { console.error('KAR full sync crashed:', err?.stack ?? err); process.exit(1) })
