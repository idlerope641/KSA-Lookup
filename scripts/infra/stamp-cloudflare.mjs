#!/usr/bin/env node
// Generate runtime version metadata for the Cloudflare/static export output.
// GitHub Pages deployments keep using scripts/stamp.mjs (docs/). This script
// writes out/version.json + out/whatsnew.json with a deterministic build id
// derived from the exported HTML/chunks and the centralized app version.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outDir = path.resolve(ROOT, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'out')
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'app-version.json'), 'utf8'))
const hash = crypto.createHash('sha256')
hash.update(fs.readFileSync(path.join(outDir, 'index.html')))
const chunksDir = path.join(outDir, '_next/static/chunks')
if (fs.existsSync(chunksDir)) {
  for (const f of fs.readdirSync(chunksDir).sort()) hash.update(f)
}
const v = hash.digest('hex').slice(0, 12)
const beta = process.env.NEXT_PUBLIC_APP_ENV === 'beta' || process.env.NEXT_PUBLIC_DEPLOY_TARGET === 'cloudflare-beta'
const builtAt = new Date().toISOString()
fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({
  v,
  appName: meta.name,
  appVersion: meta.version,
  releaseDate: meta.releaseDate,
  beta,
  builtAt,
}, null, 2) + '\n')
const latest = meta.releases?.[0]
fs.writeFileSync(path.join(outDir, 'whatsnew.json'), JSON.stringify({
  v,
  version: meta.version,
  title: `${meta.name} ${meta.version}${beta ? ' Beta' : ''}`,
  items: latest?.items?.slice(0, 5) ?? [`${meta.name} received the latest updates and improvements.`],
}, null, 2) + '\n')
console.log(`stamped ${path.relative(ROOT, outDir)}: ${v} v${meta.version}${beta ? ' beta' : ''}`)
