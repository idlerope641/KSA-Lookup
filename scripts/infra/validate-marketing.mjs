#!/usr/bin/env node
// Validate the marketing website before automated deployment.
// Ensures the site stays the Coming Soon / private-beta marketing site, keeps
// support@cophub.app links, has no private beta URL, references real assets and
// contains the responsive building blocks used by the site.
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(process.argv[2] || 'marketing')
const htmlPath = path.join(root, 'index.html')
const errors = []
const fail = (msg) => errors.push(msg)

if (!fs.existsSync(htmlPath)) {
  console.error('marketing/index.html is missing')
  process.exit(1)
}
const html = fs.readFileSync(htmlPath, 'utf8')

// 1. Launch state must remain Coming Soon / private beta.
if (!/var SITE=\{mode:'(coming-soon|private-beta)'/.test(html)) fail('SITE.mode must remain coming-soon or private-beta')
if (!/Coming Soon|Coming soon/.test(html)) fail('Coming Soon state/CTA missing')
if (/commercial-launch'/.test(html.replace(/\/\*[\s\S]*?\*\//g, ''))) {
  // Comments may mention commercial-launch; only reject an active assignment.
  if (/var SITE=\{mode:'commercial-launch'/.test(html)) fail('commercial launch mode must not be active')
}

// 2. No private beta URLs or private app endpoints on the marketing site.
for (const forbidden of ['beta.cophub.app', 'cophub-beta.pages.dev', 'cophub-beta']) {
  if (html.includes(forbidden)) fail(`forbidden private beta reference: ${forbidden}`)
}
if (/<form[^>]+id="beta-form"[^>]*style="[^"]*display:\s*block/i.test(html)) fail('private beta request form must stay hidden')

// 3. Operational support email integration.
const mailto = 'mailto:support@cophub.app?subject=CopHub%20Support%20Request'
const supportLinks = (html.match(/href="mailto:support@cophub\.app\?subject=CopHub%20Support%20Request"/g) || []).length
if (supportLinks < 3) fail(`expected at least 3 support mailto links (footer/support/FAQ), found ${supportLinks}`)
if (!html.includes('support@cophub.app')) fail('support@cophub.app address missing')
for (const obsolete of ['pending inbound/reply verification', 'not yet advertised as operational', 'not advertised as active', 'once operational']) {
  if (html.includes(obsolete)) fail(`obsolete support status text remains: ${obsolete}`)
}
if (!html.includes(mailto)) fail('support mailto link with prefilled subject missing')
if (!/Do not (send|include) confidential law enforcement information/i.test(html)) fail('support email confidentiality warning missing')

// 4. All referenced local assets exist and stay inside marketing/.
const assetRefs = new Set()
for (const m of html.matchAll(/(?:src|href)="(assets\/[^"#?]+)"/g)) assetRefs.add(m[1])
for (const m of html.matchAll(/srcset="(assets\/[^"#?,]+)"/g)) assetRefs.add(m[1])
for (const m of html.matchAll(/(?:src|href)="(\.\/assets\/[^"#?]+)"/g)) assetRefs.add(m[1].replace('./', ''))
if (!assetRefs.size) fail('no local assets referenced')
for (const ref of assetRefs) {
  const abs = path.resolve(root, ref)
  if (!abs.startsWith(root + path.sep)) fail(`asset escapes marketing directory: ${ref}`)
  else if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) fail(`missing asset: ${ref}`)
}

// 5. Responsive / appearance building blocks and SEO/headers.
if (!/<meta name="viewport"[^>]*width=device-width/.test(html)) fail('responsive viewport meta missing')
if (!/@media\(max-width:\d+px\)/.test(html)) fail('responsive breakpoints missing')
if (!/prefers-color-scheme:\s*dark/.test(html)) fail('dark appearance styles missing')
if (!/id="lightbox"/.test(html) || !/data-shot="fine-schedule"/.test(html)) fail('screenshot gallery/lightbox missing')
if (!fs.existsSync(path.join(root, '_headers')) || !fs.existsSync(path.join(root, 'robots.txt')) || !fs.existsSync(path.join(root, 'sitemap.xml'))) fail('marketing _headers/robots/sitemap missing')
if (fs.existsSync(path.join(root, '_next')) || fs.existsSync(path.join(root, 'out'))) fail('application build output must not be deployed to marketing')
if (/__NEXT_DATA__|_next\/static/.test(html)) fail('application bundle references found in marketing HTML')

// 6. Branding and CopHub LLC identity.
if (!/CopHub LLC/.test(html)) fail('CopHub LLC identity missing')
if (!/cophub-emblem\.svg/.test(html) || !/CopHub/.test(html)) fail('approved shield/branding missing')

if (errors.length) {
  console.error('Marketing validation FAILED:')
  for (const e of errors) console.error(' - ' + e)
  process.exit(1)
}
console.log(`Marketing validation OK: ${assetRefs.size} local assets, ${supportLinks} support mailto links, mode coming-soon/private-beta, no private beta URLs`)
