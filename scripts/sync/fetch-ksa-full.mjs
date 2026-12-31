// Fetch the complete official KSA corpus (active-index records + XML-only
// inactive pages) from ksrevisor.gov with resumable chapter checkpoints.
//
// Outputs:
//   data/ksa-full/chNN.json.gz   all active-index records for chapter NN with
//                                official title, wording, history, status,
//                                source URL, fetched date and SHA-256 hash
//   data/ksa-full/coverage.json  independent active/inactive reconciliation
//   data/ksa-full/checkpoint.json progress for resumable runs
//
// Usage:
//   node scripts/sync/fetch-ksa-full.mjs [--force] [--active-only]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout, parseStatute } from './lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const OUT = P('data/ksa-full')
mkdirSync(OUT, { recursive: true })
const args = new Set(process.argv.slice(2))
const FORCE = args.has('--force')
const ACTIVE_ONLY = args.has('--active-only')
const CONC = Math.max(1, Math.min(30, Number(process.env.KSA_CONC || 24)))
const CHECKPOINT_FILE = path.join(OUT, 'checkpoint.json')
const COVERAGE_FILE = path.join(OUT, 'coverage.json')

const inventory = JSON.parse(readFileSync(P('data/ksa-inventory.json'), 'utf8'))
const sections = inventory.sections ?? []
const checkpoint = existsSync(CHECKPOINT_FILE) ? JSON.parse(readFileSync(CHECKPOINT_FILE, 'utf8')) : { chapters: {}, failures: {} }

function writeAtomicJSON(file, value) {
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(value) + '\n')
  renameSync(tmp, file)
}

function cleanCaption(caption) {
  return String(caption ?? '').replace(/\s+/g, ' ').trim()
}

function classifyParsed(parsed, idxCaption) {
  const caption = cleanCaption(parsed?.caption || idxCaption)
  if (parsed?.repealed || /^(?:Repealed|Reserved)\.?$/i.test(caption)) return { status: 'repealed', caption: caption || 'Repealed' }
  if (!parsed?.ok || !parsed?.text || parsed.text.length < 10) return { status: 'unverified', caption }
  if (!caption || /^Repealed\b/i.test(caption)) return { status: 'unverified', caption }
  return { status: 'active', caption }
}

async function fetchRecord(rec) {
  let lastErr = ''
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const html = await fetchWithTimeout(rec.u, { timeoutMs: 20000, retries: 1 })
      const parsed = parseStatute(html)
      const cls = classifyParsed(parsed, rec.t)
      if (cls.status === 'unverified') {
        // Some reserved/repealed pages use legacy markup without ksa_stat blocks.
        const plain = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
        if (/repealed/i.test(plain) && plain.length < 20000) return { code: rec.code, chapter: rec.c, title: 'Repealed', text: 'Repealed', history: '', repealed: true, status: 'repealed', effective: null, sourceUrl: rec.u, fetchedAt: new Date().toISOString(), hash: createHash('sha256').update(html).digest('hex') }
        if (/reserved/i.test(plain) && plain.length < 20000) return { code: rec.code, chapter: rec.c, title: 'Reserved', text: 'Reserved', history: '', repealed: true, status: 'repealed', effective: null, sourceUrl: rec.u, fetchedAt: new Date().toISOString(), hash: createHash('sha256').update(html).digest('hex') }
      }
      if (cls.status === 'unverified') throw new Error(`unverified parse (${parsed?.reason ?? 'missing caption/text'})`)
      const active = cls.status === 'active'
      return {
        code: rec.code,
        chapter: rec.c,
        title: cls.caption,
        indexTitle: rec.t || '',
        text: parsed.text || (active ? '' : 'Repealed (see official history)'),
        history: parsed.history || '',
        repealed: !active,
        status: cls.status,
        effective: parsed.effective ?? null,
        sourceUrl: rec.u,
        fetchedAt: new Date().toISOString(),
        hash: createHash('sha256').update(html).digest('hex'),
      }
    } catch (err) {
      lastErr = String(err?.message ?? err)
      await new Promise((r) => setTimeout(r, 200 * (attempt + 1)))
    }
  }
  return { code: rec.code, chapter: rec.c, error: lastErr || 'fetch/parse failed', sourceUrl: rec.u }
}

async function runPool(items, fn, concurrency) {
  const out = new Array(items.length)
  let cursor = 0
  let done = 0
  const total = items.length
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= total) break
      out[i] = await fn(items[i], i)
      done++
      if (done % 100 === 0 || done === total) console.log(`    ${done}/${total}`)
      await new Promise((r) => setTimeout(r, 12))
    }
  }))
  return out
}

const chapters = [...new Set(sections.map((s) => s.c))].sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10) || a.localeCompare(b))
const started = Date.now()
const inactiveResults = []

// The official KSA chapter index occasionally contains duplicate links (for
// example two entries for a repealed section). Deduplicate by section code
// within each chapter so records are never duplicated, while retaining the
// official indexed count and a duplicate-entry audit count in coverage.
function dedupeByCode(records) {
  const seen = new Set()
  const out = []
  for (const r of records) {
    if (seen.has(r.code)) continue
    seen.add(r.code)
    out.push(r)
  }
  return out
}

for (const ch of chapters) {
  const rawActiveRecs = sections.filter((s) => s.c === ch && s.s === 'a')
  const rawInactiveRecs = sections.filter((s) => s.c === ch && s.s !== 'a')
  const activeRecs = dedupeByCode(rawActiveRecs)
  const inactiveRecs = dedupeByCode(rawInactiveRecs)
  const file = path.join(OUT, `ch${ch}.json.gz`)
  const inventoryHash = createHash('sha256').update([...activeRecs, ...inactiveRecs].map((r) => `${r.code}|${r.s}|${r.u}|${r.t ?? ''}`).sort().join('\n')).digest('hex').slice(0, 16)
  if (!FORCE && checkpoint.chapters[ch]?.status === 'done' && checkpoint.chapters[ch]?.inventoryHash === inventoryHash && existsSync(file)) {
    console.log(`chapter ${ch}: already complete (${checkpoint.chapters[ch].records} records), skipping`)
    if (!ACTIVE_ONLY && !checkpoint.chapters[ch].inactiveVerified) {
      const verified = await runPool(inactiveRecs, fetchRecord, CONC)
      for (const r of verified) inactiveResults.push({ code: r.code, chapter: ch, status: r.error ? 'fetch-error' : r.status, error: r.error ?? '', sourceUrl: r.sourceUrl })
      checkpoint.chapters[ch].inactiveVerified = true
      checkpoint.chapters[ch].inactiveCount = verified.length
      checkpoint.chapters[ch].inactiveUnexpectedActive = verified.filter((r) => !r.error && r.status === 'active').map((r) => r.code)
      writeAtomicJSON(CHECKPOINT_FILE, checkpoint)
    }
    for (const r of checkpoint.chapters[ch].inactiveUnexpectedActive ?? []) inactiveResults.push({ code: r, chapter: ch, status: 'active', sourceUrl: sections.find((s) => s.code === r)?.u })
    continue
  }
  console.log(`chapter ${ch}: ${activeRecs.length} active-index records${inactiveRecs.length ? `, ${inactiveRecs.length} inactive pages` : ''}`)
  checkpoint.chapters[ch] = { status: 'in-progress', records: activeRecs.length, inventoryHash, startedAt: new Date().toISOString() }
  writeAtomicJSON(CHECKPOINT_FILE, checkpoint)
  const results = await runPool(activeRecs, fetchRecord, CONC)
  const failures = results.filter((r) => r.error)
  const records = results.filter((r) => !r.error)
  // Retry failures sequentially once before checkpointing.
  if (failures.length) {
    console.log(`  retrying ${failures.length} failed records...`)
    for (let i = 0; i < failures.length; i++) {
      const rec = activeRecs.find((x) => x.code === failures[i].code)
      const retry = rec ? await fetchRecord(rec) : failures[i]
      if (retry.error) checkpoint.failures[retry.code] = retry.error
      else {
        delete checkpoint.failures[retry.code]
        records.push(retry)
      }
      if ((i + 1) % 25 === 0) console.log(`    retry ${i + 1}/${failures.length}`)
    }
  }
  records.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const payload = { schema: 1, generatedAt: new Date().toISOString(), chapter: ch, count: records.length, records }
  const gz = gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 })
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, gz)
  renameSync(tmp, file)
  const counts = records.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc }, {})
  checkpoint.chapters[ch] = { status: 'done', inventoryHash, records: records.length, active: counts.active || 0, repealed: counts.repealed || 0, failed: activeRecs.length - records.length, bytes: gz.length, completedAt: new Date().toISOString() }
  if (!ACTIVE_ONLY && inactiveRecs.length) {
    const verified = await runPool(inactiveRecs, fetchRecord, CONC)
    for (const r of verified) inactiveResults.push({ code: r.code, chapter: ch, status: r.error ? 'fetch-error' : r.status, error: r.error ?? '', sourceUrl: r.sourceUrl })
    checkpoint.chapters[ch].inactiveVerified = true
    checkpoint.chapters[ch].inactiveCount = verified.length
    checkpoint.chapters[ch].inactiveUnexpectedActive = verified.filter((r) => !r.error && r.status === 'active').map((r) => r.code)
  }
  writeAtomicJSON(CHECKPOINT_FILE, checkpoint)
  console.log(`  chapter ${ch}: saved ${records.length}/${activeRecs.length} (${JSON.stringify(counts)}) ${(gz.length / 1024).toFixed(0)} KB`)
}

// Merge any XML-only pages independently verified as active (legacy sections
// omitted from chapter HTML indexes) into their chapter datasets.
for (const ch of chapters) {
  const st = checkpoint.chapters[ch]
  const unexpected = st?.inactiveUnexpectedActive ?? []
  if (!unexpected.length) continue
  const file = path.join(OUT, `ch${ch}.json.gz`)
  const payload = existsSync(file) ? JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) : { records: [] }
  const have = new Set(payload.records.map((r) => r.code))
  for (const code of unexpected) {
    if (have.has(code)) continue
    const rec = sections.find((x) => x.code === code)
    if (!rec) continue
    const fetched = await fetchRecord(rec)
    if (fetched.error) { checkpoint.failures[code] = fetched.error; continue }
    payload.records.push(fetched)
    have.add(code)
  }
  payload.records.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  payload.count = payload.records.length
  const gz = gzipSync(Buffer.from(JSON.stringify(payload)), { level: 9 })
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, gz); renameSync(tmp, file)
  st.records = payload.records.length
  st.active = payload.records.filter((r) => r.status === 'active').length
  st.repealed = payload.records.filter((r) => r.status === 'repealed').length
  st.bytes = gz.length
  st.inactiveUnexpectedActive = []
  writeAtomicJSON(CHECKPOINT_FILE, checkpoint)
  console.log(`merged ${unexpected.length} verified-active XML-only records into chapter ${ch}`)
}

// Activate any records that were completed on prior runs but omitted from
// inactiveResults because of an earlier --active-only run.
const coverageChapters = {}
for (const ch of chapters) {
  const st = checkpoint.chapters[ch]
  const file = path.join(OUT, `ch${ch}.json.gz`)
  let records = []
  if (existsSync(file)) {
    try { records = JSON.parse(requireGunzip(file)).records ?? [] } catch {}
  }
  const rawActive = sections.filter((s) => s.c === ch && s.s === 'a')
  const uniqueActive = dedupeByCode(rawActive)
  const rawInactive = sections.filter((s) => s.c === ch && s.s !== 'a')
  const uniqueInactive = dedupeByCode(rawInactive)
  coverageChapters[ch] = {
    activeIndex: rawActive.length,
    uniqueActiveIndex: uniqueActive.length,
    duplicateIndexEntries: rawActive.length - uniqueActive.length,
    fetched: records.length,
    active: records.filter((r) => r.status === 'active').length,
    repealed: records.filter((r) => r.status === 'repealed').length,
    failed: records.filter((r) => r.error).length,
    inactiveXmlOnly: rawInactive.length,
    duplicateInactiveEntries: rawInactive.length - uniqueInactive.length,
    inactiveVerified: st?.inactiveVerified ? (st.inactiveCount ?? 0) + (rawInactive.length - uniqueInactive.length) : null,
    inactiveUnexpectedActive: st?.inactiveUnexpectedActive ?? [],
    bytes: existsSync(file) ? (await import('node:fs')).statSync(file).size : 0,
  }
}

function requireGunzip(file) {
  // Lazy import to avoid top-level cost before compression is needed.
  return gunzipSync(readFileSync(file))
}

import { gunzipSync } from 'node:zlib'

const totals = Object.values(coverageChapters).reduce((acc, c) => {
  acc.activeIndex += c.activeIndex; acc.uniqueActiveIndex += c.uniqueActiveIndex; acc.duplicateIndexEntries += c.duplicateIndexEntries; acc.fetched += c.fetched; acc.active += c.active; acc.repealed += c.repealed; acc.failed += c.failed
  acc.inactiveXmlOnly += c.inactiveXmlOnly; acc.inactiveVerified += c.inactiveVerified ?? 0; acc.inactiveUnexpectedActive += c.inactiveUnexpectedActive.length; acc.bytes += c.bytes
  return acc
}, { activeIndex: 0, uniqueActiveIndex: 0, duplicateIndexEntries: 0, fetched: 0, active: 0, repealed: 0, failed: 0, inactiveXmlOnly: 0, inactiveVerified: 0, inactiveUnexpectedActive: 0, bytes: 0 })
const coverage = {
  generatedAt: new Date().toISOString(),
  source: { xml: 'https://www.ksrevisor.gov/statutes/ksa_sec_lookup.xml', chapterIndexPattern: 'https://www.ksrevisor.gov/statutes/ksa_ch{chapter}.html' },
  counts: {
    ...totals,
    activeIndexRecords: sections.filter((s) => s.s === 'a').length,
    xmlOnlyInactivePages: sections.filter((s) => s.s !== 'a').length,
    verifiedActive: totals.active,
    verifiedActiveXmlOnly: (() => { const inactiveCodes = new Set(sections.filter((s) => s.s !== 'a').map((s) => s.code)); let xmlOnlyActive = 0; for (const ch of chapters) { const file = path.join(OUT, `ch${ch}.json.gz`); if (!existsSync(file)) continue; try { for (const r of JSON.parse(requireGunzip(file)).records ?? []) if (r.status === 'active' && inactiveCodes.has(r.code)) xmlOnlyActive++ } catch {} } return xmlOnlyActive })(),
    verifiedRepealedInActiveIndex: totals.repealed,
    unverifiedActiveIndex: totals.failed,
    duplicateIndexEntries: totals.duplicateIndexEntries,
    fullyCoveredChapters: chapters.filter((ch) => coverageChapters[ch].fetched >= coverageChapters[ch].uniqueActiveIndex && coverageChapters[ch].failed === 0 && coverageChapters[ch].activeIndex > 0).length,
    totalChapters: chapters.length,
    compiledSizeBytes: totals.bytes,
    elapsedMs: Date.now() - started,
  },
  chapters: coverageChapters,
  failures: checkpoint.failures,
}
writeAtomicJSON(COVERAGE_FILE, coverage)
console.log('FULL KSA COVERAGE', JSON.stringify(coverage.counts, null, 1))
if (totals.failed || totals.inactiveUnexpectedActive || totals.inactiveVerified < totals.inactiveXmlOnly) process.exitCode = 1
