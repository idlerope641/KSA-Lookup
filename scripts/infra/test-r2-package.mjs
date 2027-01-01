#!/usr/bin/env node
// Validate the generated R2 package set, manifest integrity, atomic upload
// ordering and privacy boundaries. Run after `npm run package:r2`.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let pass = 0, fail = 0
const ok = (name, cond, detail = '') => { if (cond) pass++; else { fail++; console.log(`FAIL ${name}${detail ? ' - ' + detail : ''}`) } }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

const reportPath = path.join(ROOT, 'data/r2-package-report.json')
ok('R2 report exists (run npm run package:r2 first)', fs.existsSync(reportPath))
if (!fs.existsSync(reportPath)) { console.log(`PASS ${pass} FAIL ${fail}`); process.exit(1) }
const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
const manifestPath = path.join(ROOT, report.manifestPath)
ok('manifest exists', fs.existsSync(manifestPath))
if (!fs.existsSync(manifestPath)) { console.log(`PASS ${pass} FAIL ${fail}`); process.exit(1) }
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
const manifestSha = sha(fs.readFileSync(manifestPath))
const releaseDir = path.join(ROOT, 'dist-r2', 'objects')

ok('manifest is branded CopHub and Kansas-only', manifest.app === 'CopHub' && manifest.state === 'ks' && manifest.operationalStates.length === 1 && manifest.operationalStates[0] === 'ks')
ok('manifest records 89 statute chapters and 117 KAR agencies', manifest.counts.statuteChapters === 89 && manifest.counts.karAgencies === 117, JSON.stringify(manifest.counts))
ok('package counts match manifest', manifest.packages.length === manifest.counts.packages && manifest.packages.length > 200)
ok('content-addressed package names include their hash', manifest.packages.every((p) => p.key.includes(p.sha256.slice(0, 12))))
ok('every package exists in the release and matches its sha256', manifest.packages.every((p) => {
  const abs = path.join(releaseDir, p.key)
  return fs.existsSync(abs) && fs.statSync(abs).size === p.bytes && sha(fs.readFileSync(abs)) === p.sha256
}))
ok('all packages are gzip-compressed', manifest.packages.every((p) => p.key.endsWith('.json.gz')))
const allowedGroups = ['states/ks/statutes', 'states/ks/statutes/chapters', 'states/ks/regulations', 'states/ks/regulations/agencies', 'states/ks/wildlife', 'states/ks/case-law', 'states/ks/news', 'states/ks/references', 'states/ks/search-indexes', 'states/ks/manifests', 'shared/federal']
ok('no packages outside the public legal-data layout', manifest.packages.every((p) => allowedGroups.some((g) => p.group === g || p.group.startsWith(g + '/'))))
const sensitiveSources = ['out/', 'node_modules/', '.git/', 'data/r2-package-report', 'data/sync-attempts', 'supabase/', 'scripts/']
ok('package sources contain no private/app/backend paths', manifest.packages.every((p) => !sensitiveSources.some((s) => p.source.startsWith(s))))
ok('manifest includes privacy and rollback notes', /No officer\/citizen records/.test(manifest.privacy) && /current\.json/.test(manifest.rollback.strategy))
ok('package paths are grouped by legal source', manifest.groups.some((g) => g.group === 'states/ks/statutes/chapters') && manifest.groups.some((g) => g.group === 'states/ks/regulations/agencies') && manifest.groups.some((g) => g.group === 'shared/federal') && manifest.groups.some((g) => g.group === 'states/ks/search-indexes'))

const uploadPlanPath = path.join(ROOT, 'dist-r2/upload-plan.json')
ok('upload plan exists', fs.existsSync(uploadPlanPath))
if (fs.existsSync(uploadPlanPath)) {
  const plan = JSON.parse(fs.readFileSync(uploadPlanPath, 'utf8'))
  const objects = plan.objects
  ok('upload plan targets the CopHub beta bucket', plan.bucket === 'cophub-legal-beta')
  const manifestEntries = objects.filter((o) => o.key.startsWith('manifests/'))
ok('upload plan includes every package plus release/current (and optional previous) manifest', manifestEntries.some((o) => o.key === `manifests/releases/${manifest.releaseId}.json`) && manifestEntries.some((o) => o.key === 'manifests/current.json') && manifestEntries.every((o) => ['manifests/current.json','manifests/previous.json'].includes(o.key) || o.key === `manifests/releases/${manifest.releaseId}.json`) && objects.length === manifest.packages.length + manifestEntries.length)
  ok('atomic order: current.json is uploaded last and activates the release', objects[objects.length - 1].key === 'manifests/current.json' && objects[objects.length - 1].activatesRelease === true && objects.slice(0, -1).every((o) => !o.activatesRelease))
  const relIdx = objects.findIndex((o) => o.key === `manifests/releases/${manifest.releaseId}.json`)
const prevIdx = objects.findIndex((o) => o.key === 'manifests/previous.json')
const curIdx = objects.findIndex((o) => o.key === 'manifests/current.json')
ok('upload plan release/previous manifests precede current.json', relIdx >= 0 && objects[relIdx].sha256 === manifestSha && curIdx === objects.length - 1 && (prevIdx === -1 || (relIdx < prevIdx && prevIdx < curIdx)))
  ok('upload plan files exist locally', objects.every((o) => fs.existsSync(path.join(ROOT, o.local))))
  ok('package objects use shared content-addressed keys (no per-release duplication)', objects.filter((o) => !o.key.startsWith('manifests/')).every((o) => o.contentAddressed === true && o.skipIfPresent === true && manifest.packages.some((p) => p.key === o.key)))
}
ok('current manifest pointer matches the release manifest', fs.existsSync(path.join(ROOT, 'dist-r2/manifests/current.json')) && sha(fs.readFileSync(path.join(ROOT, 'dist-r2/manifests/current.json'))) === manifestSha)
ok('report matches manifest hash and measured sizes', report.manifestSha256 === manifestSha && report.counts.bytes === manifest.counts.bytes && report.counts.packages === manifest.counts.packages)
ok('measured compressed size is lower than source size', manifest.counts.bytes < manifest.counts.sourceBytes)
ok('upload was not claimed when no credentials were available', report.upload.performed === false || report.upload.requested === true)

console.log(`R2 package set verified for CopHub: ${manifest.counts.packages} packages, ${(manifest.counts.bytes / 1048576).toFixed(2)} MiB compressed`)
console.log(`PASS ${pass} FAIL ${fail}`)
process.exit(fail ? 1 : 0)
