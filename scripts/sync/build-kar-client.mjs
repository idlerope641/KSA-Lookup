// Build the client-ready all-agency K.A.R. dataset from data/kar-full.
// Outputs public/kar-full/:
//   manifest.json, meta.json.gz, agency-*.json.gz, worker.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, statSync, readdirSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...p) => path.resolve(ROOT, ...p)
const SRC = P('data/kar-full')
const OUT = P('public/kar-full')
if (!existsSync(P(SRC, 'coverage.json'))) {
  console.error('full KAR dataset missing; run sync:karfull first')
  process.exit(1)
}
const coverage = JSON.parse(readFileSync(P(SRC, 'coverage.json'), 'utf8'))
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })

const files = readdirSync(SRC).filter((f) => /^agency-.*\.json\.gz$/.test(f))
const agencies = []
const meta = []
let bytes = 0
let characters = 0
for (const file of files) {
  const payload = JSON.parse(gunzipSync(readFileSync(P(SRC, file))).toString('utf8'))
  const records = payload.records ?? []
  const id = String(payload.agency?.id ?? file.replace(/^agency-/, '').replace(/\.json\.gz$/, ''))
  for (const r of records) {
    meta.push({ i: r.id, c: r.citation, a: id, an: r.agencyName, ar: r.articleName || '', t: r.title, s: r.effectiveStatus })
    characters += (r.text || '').length
  }
  const size = statSync(P(SRC, file)).size
  bytes += size
  agencies.push({ id, name: payload.agency?.name ?? '', file, records: records.length, effective: records.filter((r) => r.effectiveStatus === 'EFFECTIVE').length, bytes: size })
  copyFileSync(P(SRC, file), P(OUT, file))
}
agencies.sort((a, b) => Number.parseInt(a.id, 10) - Number.parseInt(b.id, 10) || a.id.localeCompare(b.id))
meta.sort((a, b) => String(a.c).localeCompare(String(b.c), undefined, { numeric: true }))
const metaDoc = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  counts: { policies: meta.length, effective: meta.filter((m) => m.s === 'EFFECTIVE').length, inactive: meta.filter((m) => m.s !== 'EFFECTIVE').length, agencies: agencies.length },
  records: meta,
}
const metaGz = gzipSync(Buffer.from(JSON.stringify(metaDoc)), { level: 9 })
writeFileSync(P(OUT, 'meta.json.gz'), metaGz)
const manifest = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  version: createHash('sha256').update(`${meta.length}:${bytes}:${agencies.length}`).digest('hex').slice(0, 16),
  counts: {
    agencies: agencies.length,
    policies: meta.length,
    effective: metaDoc.counts.effective,
    inactive: metaDoc.counts.inactive,
    characters,
    policiesListed: coverage.counts?.policiesListed ?? meta.length,
    agenciesComplete: coverage.counts?.agenciesComplete ?? agencies.length,
    metadataRecords: meta.length,
    failed: coverage.counts?.failed ?? 0,
  },
  source: coverage.source,
  metaFile: 'meta.json.gz',
  metaBytes: metaGz.length,
  agencies,
  bytes: bytes + metaGz.length,
}
writeFileSync(P(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
copyFileSync(P('lib/kar-full/worker.mjs'), P(OUT, 'worker.mjs'))
console.log(`full KAR client: ${agencies.length} agencies, ${meta.length} policies (${metaDoc.counts.effective} effective, ${metaDoc.counts.inactive} inactive), ${(manifest.bytes / 1048576).toFixed(2)} MB compressed, version ${manifest.version}`)
