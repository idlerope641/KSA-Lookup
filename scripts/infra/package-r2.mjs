#!/usr/bin/env node
// Build a verified, content-addressed legal database package set for Cloudflare
// R2 and (optionally) publish it atomically using Wrangler.
//
// Public legal data ONLY: statutes, regulations, wildlife snapshots, case-law
// metadata/excerpts, federal references, legislative news, search index and
// manifests. No citations, appointments, notes, department data or other
// officer/citizen records are ever packaged here.
//
// Objects live at stable content-addressed keys (for example
// states/ks/statutes/chapters/ch12.<sha12>.json.gz). Unchanged legal packages
// keep the same key across releases, so they are never re-uploaded once present
// at the configured public R2 base URL. Manifests are published under
// manifests/releases/<releaseId>.json and manifests/current.json is uploaded
// LAST so a partial or failed upload never activates an incomplete release.
//
// Usage:
//   node scripts/infra/package-r2.mjs
//   node scripts/infra/package-r2.mjs --upload --bucket cophub-legal-beta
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
const ENV = opt('--env', process.env.KSA_DEPLOY_ENV || process.env.COPHUB_ENV || 'beta')
const BUCKET = opt('--bucket', process.env.R2_BUCKET || `cophub-legal-${ENV}`)
const PUBLIC_BASE = (opt('--public-base', process.env.R2_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || '')).replace(/\/+$/, '')
const UPLOAD = flag('--upload')
const DRY_RUN = flag('--dry-run')
const KEEP_MANIFESTS = Math.max(2, Number(opt('--keep-manifests', '5')) || 5)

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
const objectsDir = path.join(DIST, 'objects')
const manifestsDir = path.join(DIST, 'manifests')
const releaseManifestPath = path.join(manifestsDir, `${releaseId}.json`)
const currentPath = path.join(manifestsDir, 'current.json')
const previousPath = path.join(manifestsDir, 'previous.json')

fs.rmSync(stagingDir, { recursive: true, force: true })
fs.mkdirSync(stagingDir, { recursive: true })
fs.mkdirSync(objectsDir, { recursive: true })
fs.mkdirSync(manifestsDir, { recursive: true })
if (fs.existsSync(releaseManifestPath)) {
  console.error(`Release manifest already exists: ${releaseManifestPath}`)
  process.exit(1)
}

const packages = []
const groups = new Map()

function addPackage(p) {
  const hash = sha256(p.bytes)
  const fileName = hashedName(p.name, hash)
  const key = `${p.groupDir}/${fileName}`
  const outAbs = path.join(stagingDir, key)
  fs.mkdirSync(path.dirname(outAbs), { recursive: true })
  fs.writeFileSync(outAbs, p.bytes)
  packages.push({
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
  })
  const g = groups.get(p.groupDir) || { group: p.groupDir, packages: 0, bytes: 0, sourceBytes: 0 }
  g.packages++
  g.bytes += p.bytes.length
  g.sourceBytes += p.sourceBytes ?? p.bytes.length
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
    if (addRawGz('states/ks/statutes/chapters', 'statute-chapter', `public/ksa-full/${name}`)) statuteChapters++
  }
  addGzipJson('states/ks/statutes', 'statute-manifest', 'public/ksa-full/manifest.json', 'statute-manifest.json.gz')
}

// --- Kansas Administrative Regulations (agency packages) --------------------
let karAgencies = 0
const karDir = path.join(ROOT, 'public/kar-full')
if (fs.existsSync(karDir)) {
  for (const name of fs.readdirSync(karDir).filter((n) => /^agency-\d+[a-z]?\.json\.gz$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    if (addRawGz('states/ks/regulations/agencies', 'regulation-agency', `public/kar-full/${name}`)) karAgencies++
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

// Verify every staged object against its hash before publication.
for (const p of packages) {
  const actual = sha256(fs.readFileSync(path.join(stagingDir, p.key)))
  if (actual !== p.sha256) throw new Error(`Integrity verification failed for ${p.key}`)
}

// Copy verified content-addressed objects into the local mirror; unchanged
// objects keep their existing file and are not duplicated per release.
let newLocalObjects = 0
for (const p of packages) {
  const target = path.join(objectsDir, p.key)
  if (fs.existsSync(target) && sha256(fs.readFileSync(target)) === p.sha256) continue
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(path.join(stagingDir, p.key), target)
  newLocalObjects++
}

const totalBytes = packages.reduce((n, p) => n + p.bytes, 0)
const totalSourceBytes = packages.reduce((n, p) => n + p.sourceBytes, 0)
const manifest = {
  schema: 1,
  app: 'CopHub',
  environment: ENV,
  state: 'ks',
  operationalStates: ['ks'],
  releaseId,
  objectBase: '',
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
    strategy:
      'Content-addressed objects are immutable and shared across releases; manifests/releases/<releaseId>.json and manifests/previous.json remain valid rollback targets. Publish manifests/current.json last so a failed upload never activates a partial release.',
  },
  privacy: 'Public verified legal data only. No officer/citizen records, citations, appointments, notes or department data are included.',
}
const manifestText = JSON.stringify(manifest, null, 2) + '\n'
const manifestSha = sha256(Buffer.from(manifestText, 'utf8'))
fs.writeFileSync(releaseManifestPath, manifestText)
if (fs.existsSync(currentPath)) fs.copyFileSync(currentPath, previousPath)
fs.copyFileSync(releaseManifestPath, currentPath)
fs.rmSync(stagingDir, { recursive: true, force: true })

// Keep only the newest manifest files (current + previous + history).
const history = fs.readdirSync(manifestsDir).filter((n) => n.endsWith('.json') && !['current.json', 'previous.json'].includes(n))
  .sort((a, b) => fs.statSync(path.join(manifestsDir, b)).mtimeMs - fs.statSync(path.join(manifestsDir, a)).mtimeMs)
for (const name of history.slice(KEEP_MANIFESTS)) fs.rmSync(path.join(manifestsDir, name), { force: true })

const uploadPlan = {
  bucket: BUCKET,
  environment: ENV,
  releaseId,
  contentAddressedObjects: true,
  publicBaseUrl: PUBLIC_BASE || null,
  atomicPublication: 'Upload package objects first (skipping content-addressed keys already present at the public base URL), then the release manifest, then manifests/current.json last.',
  objects: [
    ...packages.map((p) => ({ key: p.key, local: path.relative(ROOT, path.join(objectsDir, p.key)), sha256: p.sha256, bytes: p.bytes, contentAddressed: true, skipIfPresent: true })),
    { key: `manifests/releases/${releaseId}.json`, local: path.relative(ROOT, releaseManifestPath), sha256: manifestSha, bytes: Buffer.byteLength(manifestText) },
    ...(fs.existsSync(previousPath) ? [{ key: 'manifests/previous.json', local: path.relative(ROOT, previousPath), sha256: sha256(fs.readFileSync(previousPath)), bytes: fs.statSync(previousPath).size }] : []),
    { key: 'manifests/current.json', local: path.relative(ROOT, currentPath), sha256: manifestSha, bytes: Buffer.byteLength(manifestText), activatesRelease: true },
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
  objectsDir: path.relative(ROOT, objectsDir),
  manifestPath: path.relative(ROOT, releaseManifestPath),
  uploadPlan: path.relative(ROOT, path.join(DIST, 'upload-plan.json')),
  localNewObjects: newLocalObjects,
  upload: {
    requested: UPLOAD,
    dryRun: DRY_RUN,
    performed: false,
    uploaded: 0,
    skipped: 0,
    reason: UPLOAD ? '' : 'upload not requested; package set built locally (run with --upload after Cloudflare credentials are configured)',
  },
  notes: [
    'Sizes measured locally from verified Kansas public legal data; objects are gzip-compressed.',
    'Package keys are content-addressed and shared across releases so unchanged legal packages never need redownloading or re-uploading.',
    'No private officer, citizen, department or appointment data is included.',
  ],
}
function writeReport() {
  fs.writeFileSync(path.join(ROOT, 'data', 'r2-package-report.json'), JSON.stringify(report, null, 2) + '\n')
}
writeReport()

console.log(`R2 package set ${releaseId}: ${packages.length} packages, ${(totalBytes / 1048576).toFixed(2)} MiB compressed (from ${(totalSourceBytes / 1048576).toFixed(2)} MiB source); ${newLocalObjects} new local objects`)
console.log(`Manifest: ${path.relative(ROOT, releaseManifestPath)} (sha256 ${manifestSha.slice(0, 16)}...)`)

if (UPLOAD) {
  if (DRY_RUN) {
    report.upload.reason = `dry-run requested; no upload performed (${uploadPlan.objects.length} objects planned for bucket ${BUCKET})`
    writeReport()
    console.log(report.upload.reason)
    process.exit(0)
  }
  const wranglerBin = process.env.WRANGLER_BIN || (process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler')
  const probe = spawnSync(wranglerBin, ['--version'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32' })
  if (probe.status !== 0) {
    report.upload.reason = 'Wrangler is not installed/authenticated in this environment; package set built locally and upload-plan.json is ready.'
    writeReport()
    console.error(report.upload.reason)
    process.exit(2)
  }
  for (const obj of uploadPlan.objects) {
    if (obj.skipIfPresent && PUBLIC_BASE) {
      try {
        const head = await fetch(`${PUBLIC_BASE}/${obj.key}`, { method: 'HEAD' })
        const len = Number(head.headers.get('content-length') || '0')
        if (head.ok && (!len || len === obj.bytes)) {
          report.upload.skipped++
          continue
        }
      } catch {
        /* if the public URL cannot be checked, upload safely */
      }
    }
    const res = spawnSync(wranglerBin, ['r2', 'object', 'put', `${BUCKET}/${obj.key}`, `--file=${path.join(ROOT, obj.local)}`, '--remote'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
    if (res.status !== 0) {
      report.upload.reason = `Upload failed at ${obj.key}; manifests/current.json was not updated, so the prior verified manifest remains active.`
      writeReport()
      console.error(report.upload.reason)
      process.exit(1)
    }
    report.upload.uploaded++
  }
  report.upload.performed = true
  report.upload.reason = `Published to ${BUCKET}: ${report.upload.uploaded} objects uploaded, ${report.upload.skipped} unchanged content-addressed objects skipped; release manifest and manifests/current.json uploaded last.`
  writeReport()
  console.log(report.upload.reason)
}
