#!/usr/bin/env node
// Verify the ACTUAL published CopHub R2 legal package set over HTTPS.
// Fetches manifests/current.json, then every package object, validates its
// byte length and SHA-256 checksum, and checks the previous manifest exists.
// Usage: node scripts/infra/verify-r2-live.mjs --base https://pub-xxxx.r2.dev
import crypto from 'node:crypto'

const args = process.argv.slice(2)
const opt = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
const base = opt('--base', process.env.R2_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '')
if (!base) { console.error('Missing --base (or R2_PUBLIC_BASE_URL)'); process.exit(2) }
const quiet = args.includes('--quiet')
let pass = 0, fail = 0
const check = (name, cond, detail = '') => { if (cond) pass++; else { fail++; console.error(`FAIL ${name}${detail ? ' - ' + detail : ''}`) } }
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex')

async function fetchOk(url) {
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' } })
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
  return res
}

try {
  const manifest = await (await fetchOk(`${base}/manifests/current.json`)).json()
  check('manifest is branded CopHub', manifest.app === 'CopHub')
  check('manifest is Kansas-only', manifest.state === 'ks' && Array.isArray(manifest.operationalStates) && manifest.operationalStates.join(',') === 'ks')
  check('manifest lists 89 statute chapters and 117 KAR agencies', manifest.counts?.statuteChapters === 89 && manifest.counts?.karAgencies === 117, JSON.stringify(manifest.counts))
  check('manifest package count matches list', manifest.packages?.length === manifest.counts?.packages && manifest.packages.length > 200)
  check('manifest has privacy statement', /No officer\/citizen records/.test(manifest.privacy || ''))
  let checked = 0, bytes = 0
  const failures = []
  for (const p of manifest.packages || []) {
    try {
      const res = await fetchOk(`${base}/${p.key}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length !== p.bytes) throw new Error(`size ${buf.length} != ${p.bytes}`)
      const hash = sha(buf)
      if (hash !== p.sha256) throw new Error(`sha256 mismatch ${hash.slice(0, 12)} != ${p.sha256.slice(0, 12)}`)
      checked++; bytes += buf.length
    } catch (err) {
      failures.push(`${p.key}: ${err.message}`)
    }
  }
  check('every published package downloaded with matching size and SHA-256', failures.length === 0, failures.slice(0, 5).join('; '))
  const previousRes = await fetch(`${base}/manifests/previous.json`)
  if (previousRes.ok) {
    const prev = await previousRes.json().catch(() => null)
    check('previous manifest is a valid CopHub release distinct from current', !!prev && prev.app === 'CopHub' && prev.releaseId !== manifest.releaseId)
  } else {
    console.log('Note: manifests/previous.json is not present yet (first published release); rollback history begins with the next release.')
  }
  console.log(`Live R2 verification: release ${manifest.releaseId}, ${checked}/${manifest.packages?.length} packages, ${(bytes / 1048576).toFixed(2)} MiB verified from ${base}`)
} catch (err) {
  fail++
  console.error('Live R2 verification failed:', err.message)
}
console.log(`PASS ${pass} FAIL ${fail}`)
process.exit(fail ? 1 : 0)
