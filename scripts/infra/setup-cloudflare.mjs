#!/usr/bin/env node
// Idempotent CopHub Cloudflare bootstrap (Pages project + R2 bucket + custom
// domain). Uses the official Cloudflare API with a least-privilege token.
//
// Required environment:
//   CLOUDFLARE_API_TOKEN   (Pages:Edit, R2:Edit; optionally Zone:Read + DNS:Edit)
//   CLOUDFLARE_ACCOUNT_ID
// Optional:
//   COPHUB_PROJECT=cophub-beta, COPHUB_BUCKET=cophub-legal-beta,
//   COPHUB_BETA_DOMAIN=beta.cophub.app, CLOUDFLARE_ZONE_NAME=cophub.app
//   --dry-run prints planned actions without writing.
//
// R2 must already have a payment method on file in the Cloudflare account (user
// approval required). This script never adds billing or upgrades plans.
const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')
const token = process.env.CLOUDFLARE_API_TOKEN || ''
const account = process.env.CLOUDFLARE_ACCOUNT_ID || ''
const project = process.env.COPHUB_PROJECT || 'cophub-beta'
const bucket = process.env.COPHUB_BUCKET || 'cophub-legal-beta'
const betaDomain = process.env.COPHUB_BETA_DOMAIN || 'beta.cophub.app'
const zoneName = process.env.CLOUDFLARE_ZONE_NAME || 'cophub.app'
if (!token || !account) { console.error('Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID.'); process.exit(2) }

const API = 'https://api.cloudflare.com/client/v4'
async function cf(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok && data.success !== false, status: res.status, data }
}
function log(step, result) {
  console.log(`${result.ok ? 'OK  ' : 'WARN'} ${step} (HTTP ${result.status})${result.ok ? '' : ': ' + JSON.stringify(result.data?.errors || result.data?.messages || result.data).slice(0, 260)}`)
}

const verify = await cf('GET', '/user/tokens/verify')
if (!verify.ok) { console.error('Cloudflare token verification failed:', JSON.stringify(verify.data?.errors || verify.data).slice(0, 300)); process.exit(1) }
console.log('Cloudflare token verified.')

// 1. Pages project
const projectPath = `/accounts/${account}/pages/projects/${project}`
let pr = await cf('GET', projectPath)
if (!pr.ok && pr.status === 404) {
  if (DRY) console.log(`DRY would create Pages project ${project}`)
  else {
    pr = await cf('POST', `/accounts/${account}/pages/projects`, { name: project, production_branch: 'beta' })
    log(`create Pages project ${project}`, pr)
  }
} else log(`Pages project ${project} exists`, pr)

// 2. R2 bucket
const bucketPath = `/accounts/${account}/r2/buckets/${bucket}`
let br = await cf('GET', bucketPath)
if (!br.ok && br.status === 404) {
  if (DRY) console.log(`DRY would create R2 bucket ${bucket}`)
  else {
    br = await cf('POST', `/accounts/${account}/r2/buckets`, { name: bucket })
    log(`create R2 bucket ${bucket}`, br)
    if (!br.ok) console.log(`      If this failed with billing/R2-not-enabled, add a payment method in the Cloudflare dashboard (R2 requires one even inside the free tier), then rerun.`)
  }
} else log(`R2 bucket ${bucket} exists`, br)

// 3. Pages custom domain: beta.cophub.app
const domainsPath = `/accounts/${account}/pages/projects/${project}/domains`
const existingDomains = await cf('GET', domainsPath)
const hasDomain = existingDomains.ok && (existingDomains.data?.result || []).some((d) => d.name === betaDomain)
if (hasDomain) console.log(`OK   custom domain ${betaDomain} already attached`)
else if (DRY) console.log(`DRY would attach ${betaDomain} to ${project}`)
else {
  const attached = await cf('POST', domainsPath, { name: betaDomain })
  log(`attach custom domain ${betaDomain}`, attached)
}

// 4. Ensure DNS CNAME only if the API did not auto-create it and the token can
// read the zone. Cloudflare Pages custom domains normally create this record
// automatically when cophub.app is in the same account; creating it is a
// best-effort fallback.
const zone = await cf('GET', `/zones?name=${encodeURIComponent(zoneName)}`)
const zoneId = zone.ok ? zone.data?.result?.[0]?.id : null
if (!zoneId) {
  console.log(`INFO Zone lookup for ${zoneName} unavailable (token may lack Zone:Read); confirm DNS in the Cloudflare dashboard if ${betaDomain} is not resolving.`)
} else {
  const records = await cf('GET', `/zones/${zoneId}/dns_records?name=${encodeURIComponent(betaDomain)}`)
  const existing = records.ok ? records.data?.result || [] : []
  if (existing.length) console.log(`OK   DNS record for ${betaDomain} exists (${existing.map((r) => r.type).join(', ')})`)
  else if (DRY) console.log(`DRY would create CNAME ${betaDomain} -> ${project}.pages.dev (proxied)`)
  else {
    const created = await cf('POST', `/zones/${zoneId}/dns_records`, { type: 'CNAME', name: betaDomain, content: `${project}.pages.dev`, proxied: true })
    log(`create DNS CNAME ${betaDomain} -> ${project}.pages.dev`, created)
  }
}

console.log('\nNext steps:')
console.log(`- GitHub repository secrets: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK`)
console.log(`- GitHub repository variable: COPHUB_R2_PUBLIC_BASE_URL (public bucket URL after enabling R2 public access) and COPHUB_R2_BUCKET=${bucket}`)
console.log(`- Enable public access for R2 bucket ${bucket} in the Cloudflare dashboard (R2 -> bucket -> Settings -> Public access) or bind a custom domain; verify CORS allows https://${betaDomain}.`)
console.log(`- Deploy with the "CopHub Beta (Cloudflare Pages + R2)" workflow, then verify https://${betaDomain}/version.json.`)
