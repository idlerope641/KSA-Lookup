#!/usr/bin/env node
// Generate an ECDSA P-256 key pair for CopHub offline entitlement tokens.
// The private JWK is written ONLY to a caller-supplied path outside the repo
// (default: OS temp directory) and is never committed or printed. The public
// JWK is printed for NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK.
//
// Usage:
//   node scripts/infra/generate-entitlement-keys.mjs
//   node scripts/infra/generate-entitlement-keys.mjs --private-out C:\secure\cophub-private.jwk
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const args = process.argv.slice(2)
const opt = (name, fallback = '') => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback }
const out = opt('--private-out', path.join(os.tmpdir(), `cophub-entitlement-private-${Date.now()}.jwk`))
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const priv = await crypto.subtle.exportKey('jwk', pair.privateKey)
const pub = await crypto.subtle.exportKey('jwk', pair.publicKey)
fs.writeFileSync(out, JSON.stringify(priv), { encoding: 'utf8', mode: 0o600 })
console.log(JSON.stringify(pub))
console.error(`Private JWK written to: ${out}`)
console.error('Set it as the Supabase Edge Function secret ENTITLEMENT_SIGNING_JWK (never commit or paste it in chat), then delete the local file.')
console.error(`Public JWK JSON (set as NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK):\n${JSON.stringify(pub)}`)
