#!/usr/bin/env node
// Build a verified, content-addressed legal database package set for Cloudflare
// R2 and (optionally) publish it atomically using Wrangler.
//
// Public legal data ONLY: statutes, regulations, wildlife snapshots, case-law
// metadata/excerpts, federal references, legislative news, search index and
// manifests. No citations, appointments, notes, department data or other
// officer/citizen records are ever packaged here.
//
// Usage:
//   node scripts/infra/package-r2.mjs
//   node scripts/infra/package-r2.mjs --upload --bucket ksa-lookup-legal-beta
//   node scripts/infra/package-r2.mjs --upload --dry-run
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../..')
const DIST = path.join(ROOT, 'dist-r2')
const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const opt = (name, fallback = '') => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const ENV = opt('--env', process.env.KSA_DEPLOY_ENV || 'beta')
const BUCKET = opt('--bucket', process.env.R2_BUCKET || `ksa-lookup-legal-${ENV}`)
const UPLOAD = flag('--upload')
const DRY_RUN = flag('--dry-run')
const KEEP_MANIFESTS = Math.max(2, Number(opt('--keep-manifests', '3')) || 3)

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex')
}
function readJson(rel, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
  } catch {
    return fallback
  }
}
function gzipFile(rel) {
  const abs = path.join(ROOT, rel)
  if (!fs.existsSync(abs)) return null
  return zlib.gzipSync(fs.readFileSync(abs), { level: 9 })
}
function hashedName(name, hash) {
  if (name.endsWith('.json.gz')) return `${name.slice(0, -8)}.${hash.slice(0, 12)}.json.gz`
  const ext = path.extname(name)
  return `${name.slice(0, -ext.length)}.${hash.slice(0, 12)}${ext}`
}
function gitHead() {
  try {
    return spawnSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim() || 'uncommitted'
  } catch {
    return 'uncommitted'
  }
}

const appVersion = readJson('app-version.json', { version: '0.0.0' }).version || '0.0.0'
const builtAt = new Date().toISOString()
const releaseId = opt('--release-id', `${appVersion}-${builtAt.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}`)
const stagingDir = path.join(DIST, `.staging-${releaseId}`)
const releaseDir = path.join(DIST, 'releases', releaseId)

fs.rmSync(stagingDir, { recursive: true, force: true })
fs.mkdirSync(stagingDir, { recursive: true })
if (fs.existsSync(releaseDir)) {
  console.error(`Release already exists: ${releaseDir}`)
  process.exit(1)
}

const packages = []
const groups = new Map()

/** @param {{groupDir:string, kind:string, name:string, bytes:Buffer, source:string, compressed:boolean, meta?:object}} p */
function addPackage(p) {
  const hash = sha256(p.bytes)
  const fileName = hashedName(p.name, hash)
  const key = `${p.groupDir}/${fileName}`
  const outAbs = path.join(stagingDir, key)
  fs.mkdirSync(path.dirname(outAbs), { recursive: true })
  fs.writeFileSync(outAbs, p.bytes)
  const entry = {
    id: `${p.groupDir}:${p.name}`,
    kind: p.kind,
    group: p.groupDir,
    name: p.name,
    key,
    bytes: p.bytes.length,
    sourceBytes: p.sourceBytes ?? p.bytes.length,
    compressed: p.compressed,
    sha256: hash,
    source: p.source,
    ...(p.meta || {}),
  }
  packages.push(entry)
  const g = groups.get(p.groupDir) || { group: p.groupDir, packages: 0, bytes: 0, sourceBytes: 0 }
  g.packages++
  g.bytes += entry.bytes
  g.sourceBytes += entry.sourceBytes
  groups.set(p.groupDir, g)
}

function addRawGz(groupDir, kind, relSource, sourceBytes) {
  const abs = path.join(ROOT, relSource)
  if (!fs.existsSync(abs)) {
    console.warn(`missing source, skipped: ${relSource}`)
    return false
  }
  const bytes = fs.readFileSync(abs)
  addPackage({ groupDir, kind, name: path.basename(relSource), bytes, source: relSource, sourceBytes: sourceBytes ?? bytes.length, compressed: true })
  return true
}

function addGzipJson(groupDir, kind, relSource, outName, meta = {}) {
  const bytes = gzipFile(relSource)
  if (!bytes) {
    console.warn(`missing source, skipped: ${relSource}`)
    return false
  }
  const sourceBytes = fs.statSync(path.join(ROOT, relSource)).size
  addPackage({ groupDir, kind, name: outName, bytes, source: relSource, sourceBytes, compressed: true, meta })
  return true
}

// --- Kansas Statutes (chapter packages already compressed by the build) ------
let statuteChapters = 0
const ksaDir = path.join(ROOT, 'public/ksa-full')
if (fs.existsSync(ksaDir)) {
  for (const name of fs.readdirSync(ksaDir).filter((n) => /^ch[0-9]+[a-z]?\.json\.gz$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const sourceBytes = fs.statSync(path.join(ksaDir, name)).size
    if (addRawGz('states/ks/statutes/chapters', 'statute-chapter', `public/ksa-full/${name}`, sourceBytes)) statuteChapters++
  }
  addGzipJson('states/ks/statutes', 'statute-manifest', 'public/ksa-full/manifest.json', 'statute-manifest.json.gz')
}

// --- Kansas Administrative Regulations (agency packages) --------------------
let karAgencies = 0
const karDir = path.join(ROOT, 'public/kar-full')
if (fs.existsSync(karDir)) {
  for (const name of fs.readdirSync(karDir).filter((n) => /^agency-\d+[a-z]?\.json\.gz$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const sourceBytes = fs.statSync(path.join(karDir, name)).size
    if (addRawGz('states/ks/regulations/agencies', 'regulation-agency', `public/kar-full/${name}`, sourceBytes)) karAgencies++
  }
  addGzipJson('states/ks/regulations', 'regulation-manifest', 'public/kar-full/manifest.json', 'regulation-manifest.json.gz')
  addGzipJson('states/ks/regulations', 'kar-monitor', 'data/kar-monitor.json', 'kar-monitor.json.gz')
}

// --- Wildlife, case law, news, references, search index and manifests -------
addGzipJson('states/ks/wildlife', 'kdwp-snapshot', 'data/kdwp.json', 'kdwp.json.gz')
addGzipJson('states/ks/case-law', 'case-law-snapshot', 'data/case-law.json', 'case-law.json.gz')
addGzipJson('states/ks/news', 'kansas-news', 'public/news.json', 'news.json.gz')
addGzipJson('states/ks/news', 'legislative-news', 'data/legislative-news.json', 'legislative-news.json.gz')
addGzipJson('states/ks/references', 'legal-references', 'data/references.json', 'references.json.gz')
addGzipJson('shared/federal', 'federal-references', 'data/federal.json', 'federal.json.gz')
addGzipJson('states/ks/search-indexes', 'smart-search-index', 'public/smart-index.json', 'smart-index.json.gz')
addGzipJson('states/ks/manifests', 'legal-database-meta', 'data/legal-database.json', 'legal-database.json.gz')
addGzipJson('states/ks/manifests', 'source-status', 'data/source-status.json', 'source-status.json.gz')
addGzipJson('states/ks/manifests', 'coverage-audit', 'data/coverage-audit.json', 'coverage-audit.json.gz')

// Verify every staged object against its manifest hash before publication.
for (const p of packages) {
  const actual = sha256(fs.readFileSync(path.join(stagingDir, p.key)))
  if (actual !== p.sha256) throw new Error(`Integrity verification failed for ${p.key}`)
}

const totalBytes = packages.reduce((n, p) => n + p.bytes, 0)
const totalSourceBytes = packages.reduce((n, p) => n + p.sourceBytes, 0)
const manifest = {
  schema: 1,
  app: 'KSA Lookup',
  environment: ENV,
  state: 'ks',
  operationalStates: ['ks'],
  releaseId,
  objectBase: `releases/${releaseId}/`,
  appVersion,
  build: gitHead(),
  builtAt,
  generatedAt: builtAt,
  publication: UPLOAD && !DRY_RUN ? 'published' : 'staged-local',
  layout: {
    statutes: 'states/ks/statutes/chapters/',
    regulations: 'states/ks/regulations/agencies/',
    wildlife: 'states/ks/wildlife/',
    caseLaw: 'states/ks/case-law/',
    news: 'states/ks/news/',
    searchIndexes: 'states/ks/search-indexes/',
    manifests: 'states/ks/manifests/',
    federal: 'shared/federal/',
  },
  counts: {
    packages: packages.length,
    statuteChapters,
    karAgencies,
    bytes: totalBytes,
    sourceBytes: totalSourceBytes,
    groups: groups.size,
  },
  groups: [...groups.values()].sort((a, b) => a.group.localeCompare(b.group)),
  packages,
  rollback: {
    strategy: 'Content-addressed objects are immutable; the previous manifests (manifests/previous.json) remain valid and no object is overwritten. Publish current.json last so a failed upload never activates a partial release.',
  },
  privacy: 'Public verified legal data only. No officer/citizen records, citations, appointments, notes or department data are included.',
}
const manifestText = JSON.stringify(manifest, null, 2) + '\n'
fs.writeFileSync(path.join(stagingDir, 'manifest.json'), manifestText)
const manifestSha = sha256(Buffer.from(manifestText, 'utf8'))
const finalManifestText = manifestText

// Make the verified staging directory an immutable release.
fs.mkdirSync(path.dirname(releaseDir), { recursive: true })
fs.renameSync(stagingDir, releaseDir)

// Update local manifest pointers (previous/current) and retention.
const manifestsDir = path.join(DIST, 'manifests')
fs.mkdirSync(manifestsDir, { recursive: true })
const currentPath = path.join(manifestsDir, 'current.json')
const previousPath = path.join(manifestsDir, 'previous.json')
const releaseManifestPath = path.join(manifestsDir, `${releaseId}.json`)
fs.copyFileSync(path.join(releaseDir, 'manifest.json'), releaseManifestPath)
if (fs.existsSync(currentPath)) fs.copyFileSync(currentPath, previousPath)
fs.copyFileSync(releaseManifestPath, currentPath)
for (const name of fs.readdirSync(manifestsDir).filter((n) => n.endsWith('.json') && !['current.json', 'previous.json'].includes(n))) {
  const sorted = fs.readdirSync(manifestsDir).filter((n) => n.endsWith('.json') && !['current.json', 'previous.json'].includes(n)).sort((a, b) => fs.statSync(path.join(manifestsDir, b)).mtimeMs - fs.statSync(path.join(manifestsDir, a)).mtimeMs)
  if (sorted.indexOf(name) >= KEEP_MANIFESTS) fs.rmSync(path.join(manifestsDir, name), { force: true })
}

const uploadPlan = {
  bucket: BUCKET,
  environment: ENV,
  releaseId,
  atomicPublication: 'Upload every package object first, then the release manifest, then manifests/current.json last.',
  objects: [
    ...packages.map((p) => ({ key: `releases/${releaseId}/${p.key}`, local: path.relative(ROOT, path.join(releaseDir, p.key)), sha256: p.sha256, bytes: p.bytes })),
    { key: `manifests/releases/${releaseId}.json`, local: path.relative(ROOT, releaseManifestPath), sha256: manifestSha, bytes: Buffer.byteLength(finalManifestText) },
    { key: `manifests/current.json`, local: path.relative(ROOT, currentPath), sha256: manifestSha, bytes: Buffer.byteLength(finalManifestText), activatesRelease: true },
  ],
}
fs.writeFileSync(path.join(DIST, 'upload-plan.json'), JSON.stringify(uploadPlan, null, 2) + '\n')

const report = {
  generatedAt: builtAt,
  environment: ENV,
  bucket: BUCKET,
  releaseId,
  appVersion,
  counts: manifest.counts,
  groups: manifest.groups,
  manifestSha256: manifestSha,
  releaseDir: path.relative(ROOT, releaseDir),
  manifestPath: path.relative(ROOT, releaseManifestPath),
  uploadPlan: path.relative(ROOT, path.join(DIST, 'upload-plan.json')),
  upload: { requested: UPLOAD, dryRun: DRY_RUN, performed: false, reason: UPLOAD ? '' : 'upload not requested; package set built locally (run with --upload after Cloudflare credentials are configured)' },
  notes: [
    'Sizes measured locally from verified Kansas public legal data; objects are gzip-compressed.',
    'Package paths are content-addressed so unchanged legal packages never need redownloading.',
    'No private officer, citizen, department or appointment data is included.',
  ],
}
fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')

console.log(`R2 package set ${releaseId}: ${packages.length} packages, ${(totalBytes / 1048576).toFixed(2)} MB compressed (from ${(totalSourceBytes / 1048576).toFixed(2)} MB source)`)
console.log(`Manifest: ${path.relative(ROOT, releaseManifestPath)} (sha256 ${manifestSha.slice(0, 16)}…)`)

if (UPLOAD) {
  if (DRY_RUN) {
    report.upload.reason = 'dry-run requested; no upload performed'
    fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')
    console.log(`Dry run: ${uploadPlan.objects.length} objects would be uploaded to bucket ${BUCKET}.`)
    process.exit(0)
  }
  const wranglerBin = process.env.WRANGLER_BIN || (process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler')
  const probe = spawnSync(wranglerBin, ['--version'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' })
  if (probe.status !== 0) {
    report.upload.reason = 'Wrangler is not installed/authenticated in this environment; package set built locally and upload-plan.json is ready.'
    fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')
    console.error(report.upload.reason)
    process.exit(2)
  }
  // Upload packages + release manifest first; current.json is uploaded last.
  for (const obj of uploadPlan.objects) {
    const res = spawnSync(wranglerBin, ['r2', 'object', 'put', `${BUCKET}/${obj.key}`, `--file=${path.join(ROOT, obj.local)}`, '--remote'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
    if (res.status !== 0) {
      report.upload.reason = `Upload failed at ${obj.key}; current.json was not updated, so the prior verified manifest remains active.`
      fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')
      console.error(report.upload.reason)
      process.exit(1)
    }
  }
  report.upload.performed = true
  report.upload.reason = 'All package objects, release manifest, and current.json uploaded in atomic order.'
  fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(report.upload.reason)
}
