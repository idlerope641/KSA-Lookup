// Build the client-ready full-KSA static dataset from the checkpointed
// compressed chapter files in data/ksa-full. Outputs public/ksa-full/:
//   manifest.json  chapters, counts, byte sizes
//   meta.json.gz   compact citation/title/status metadata for all records
//   chNN.json.gz   official chapter texts (copied from data/ksa-full)
//   worker.mjs     deterministic full-corpus search worker
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, statSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...p) => path.resolve(ROOT, ...p)
const SRC = P('data/ksa-full')
const OUT = P('public/ksa-full')
if (!existsSync(P(SRC, 'coverage.json'))) {
  console.error('full KSA dataset missing; run sync:ksafull first')
  process.exit(1)
}
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const coverage = JSON.parse(readFileSync(P(SRC, 'coverage.json'), 'utf8'))
const chapters = []
const meta = []
let bytes = 0
for (const [ch, info] of Object.entries(coverage.chapters).sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10) || a[0].localeCompare(b[0]))) {
  const file = P(SRC, `ch${ch}.json.gz`)
  if (!existsSync(file)) continue
  const payload = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'))
  for (const r of payload.records ?? []) {
    meta.push({ c: r.code, ch: r.chapter, t: r.title, s: r.status, u: r.sourceUrl })
  }
  const size = statSync(file).size
  bytes += size
  chapters.push({ chapter: ch, file: `ch${ch}.json.gz`, records: payload.count ?? (payload.records ?? []).length, active: (payload.records ?? []).filter((r) => r.status === 'active').length, repealed: (payload.records ?? []).filter((r) => r.status === 'repealed').length, bytes: size })
  copyFileSync(file, P(OUT, `ch${ch}.json.gz`))
}
const metaDoc = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  counts: { records: meta.length, active: meta.filter((m) => m.s === 'active').length, repealed: meta.filter((m) => m.s === 'repealed').length },
  records: meta,
}
const metaGz = gzipSync(Buffer.from(JSON.stringify(metaDoc)), { level: 9 })
writeFileSync(P(OUT, 'meta.json.gz'), metaGz)
const manifest = {
  schema: 1,
  generatedAt: new Date().toISOString(),
  version: createHash('sha256').update(`${meta.length}:${bytes}:${coverage.counts.verifiedActive}`).digest('hex').slice(0, 16),
  counts: { ...coverage.counts, metadataRecords: meta.length },
  metaFile: 'meta.json.gz',
  metaBytes: metaGz.length,
  chapters,
  bytes: bytes + metaGz.length,
}
writeFileSync(P(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n')
copyFileSync(P('lib/ksa-full/worker.mjs'), P(OUT, 'worker.mjs'))
console.log(`full KSA client: ${chapters.length} chapters, ${meta.length} metadata records (${metaDoc.counts.active} active, ${metaDoc.counts.repealed} repealed), ${(manifest.bytes / 1048576).toFixed(2)} MB compressed, version ${manifest.version}`)
