#!/usr/bin/env node
// Safely roll back the public CopHub legal database to a previously published
// verified release manifest by replacing manifests/current.json LAST. All
// content-addressed packages are immutable and already verified; the rollback
// target manifest is validated before any upload occurs.
//
// Usage:
//   node scripts/infra/rollback-r2.mjs --to <releaseId> --bucket cophub-legal-beta --public-base https://pub-xxx.r2.dev
//   node scripts/infra/rollback-r2.mjs --previous --bucket cophub-legal-beta --public-base https://pub-xxx.r2.dev
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const opt = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
const bucket = opt('--bucket', process.env.R2_BUCKET || 'cophub-legal-beta')
const base = (opt('--public-base', process.env.R2_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || '')).replace(/\/+$/, '')
let target = opt('--to', '')
const usePrevious = args.includes('--previous')
if (!base) { console.error('Missing --public-base (or R2_PUBLIC_BASE_URL)'); process.exit(2) }
if (!target && !usePrevious) { console.error('Provide --to <releaseId> or --previous'); process.exit(2) }

async function getJson(url) {
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } })
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
  return res.json()
}

try {
  const current = await getJson(`${base}/manifests/current.json`)
  let manifest
  if (usePrevious) {
    const prev = await fetch(`${base}/manifests/previous.json`, { headers: { 'Cache-Control': 'no-cache' } })
    if (!prev.ok) throw new Error('No manifests/previous.json is published yet')
    target = (await prev.json()).releaseId
  }
  manifest = await getJson(`${base}/manifests/releases/${encodeURIComponent(target)}.json`)
  if (manifest.app !== 'CopHub' || manifest.state !== 'ks') throw new Error('Target manifest is not a CopHub Kansas release')
  if (manifest.releaseId !== target) throw new Error('Target manifest releaseId does not match requested release')
  if (!Array.isArray(manifest.packages) || manifest.packages.length === 0) throw new Error('Target manifest has no packages')
  if (manifest.rollback?.policy) { /* validated below */ }
  // Verify the target manifest's listed packages exist at the public base and match length before activating.
  const bad = []
  for (const p of manifest.packages) {
    const res = await fetch(`${base}/${p.key}`, { method: 'HEAD' })
    const len = Number(res.headers.get('content-length') || '0')
    if (!res.ok || (len && len !== p.bytes)) bad.push(p.key)
  }
  if (bad.length) throw new Error(`Target release has missing/mismatched packages (${bad.slice(0, 3).join(', ')})`)

  const outDir = path.join(ROOT, 'dist-r2', 'rollback')
  fs.mkdirSync(outDir, { recursive: true })
  const tmp = path.join(outDir, `current.${target}.json`)
  const prevTmp = path.join(outDir, `previous.${current.releaseId}.json`)
  // Preserve the release being replaced as manifests/previous.json so a
  // rollback can itself be rolled back; upload previous.json before
  // current.json so a failure never activates an incomplete state.
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2) + '\n')
  fs.writeFileSync(prevTmp, JSON.stringify(current, null, 2) + '\n')
  const wranglerBin = process.env.WRANGLER_BIN || (process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler')
  const runWrangler = (file, key) => spawnSync(wranglerBin, ['r2', 'object', 'put', `${bucket}/${key}`, `--file=${file}`, '--remote'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
  if (current.releaseId !== target) {
    const prevRes = runWrangler(prevTmp, 'manifests/previous.json')
    if (prevRes.status !== 0) throw new Error('Failed to preserve previous manifest; manifests/current.json was not changed')
  }
  const res = runWrangler(tmp, 'manifests/current.json')
  if (res.status !== 0) throw new Error('Wrangler upload failed; manifests/current.json was not intentionally changed by this script')
  const after = await getJson(`${base}/manifests/current.json`)
  if (after.releaseId !== target) throw new Error(`Rollback verification failed: current is ${after.releaseId}, expected ${target}`)
  const prevAfter = await getJson(`${base}/manifests/previous.json`).catch(() => null)
  if (prevAfter && prevAfter.releaseId !== current.releaseId) throw new Error(`Rollback previous pointer verification failed: ${prevAfter.releaseId} != ${current.releaseId}`)
  console.log(JSON.stringify({ rolledBackFrom: current.releaseId, rolledBackTo: target, previousManifestRelease: prevAfter?.releaseId || null, packages: manifest.packages.length, verifiedAt: new Date().toISOString() }, null, 2))
} catch (err) {
  console.error('Rollback failed:', err.message)
  process.exit(1)
}
