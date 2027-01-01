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
// Public private-beta request form is enabled and must expose required fields, accurate privacy disclosure and exact success message.
for (const field of ['name="full_name"', 'name="email"', 'name="agency"', 'name="state"', 'name="position"', 'name="reason"', 'name="website"']) {
  if (!html.includes(field)) fail(`beta request form field missing: ${field}`)
}
if (/<form[^>]+id="beta-form"[^>]*hidden/i.test(html)) fail('beta request form must be enabled (not hidden)')
if (!/data-beta-success[^>]*>Your beta access request has been received\. If approved, you will receive an invitation by email\./.test(html)) fail('exact beta request success message missing')
for (const phrase of ['currently in private beta', 'subject to administrator approval', 'complimentary Pro access', 'No payment information is required', 'does not guarantee acceptance or create an account']) {
  if (!new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(html)) fail(`beta request explanatory text missing: ${phrase}`)
}
if (!/data-beta-privacy/.test(html) || !/Supabase/.test(html) || !/Cloudflare/.test(html) || !/Resend/.test(html) || !/180 days/.test(html) || !/90 days/.test(html)) fail('public beta request privacy notice must accurately mention Supabase, Cloudflare, Resend and retention')
if (!/functions\/v1\/beta-request/.test(html)) fail('beta request client must call secured beta-request Edge Function')
if (!/request_beta_access|SITE\.mode|Request Beta Access/.test(html)) fail('Request Beta Access CTA missing')
if (!/<form[^>]+id="beta-form"[^>]*(?:novalidate|aria-label="Beta access request")/i.test(html)) fail('beta request form markup missing')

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
const carouselSlides = (html.match(/<article[^>]*data-carousel-slide/g) || []).length
const carouselDots = (html.match(/data-carousel-dot="/g) || []).length
if (!/data-carousel(?:\s|>)/.test(html) || !/data-carousel-prev/.test(html) || !/data-carousel-next/.test(html) || carouselSlides !== 8 || carouselDots !== 8) fail(`feature carousel incomplete (slides=${carouselSlides}, dots=${carouselDots})`)
if (/<div class="shots">/.test(html)) fail('legacy screenshot grid should be replaced by feature carousel')
if (!fs.existsSync(path.join(root, '_headers')) || !fs.existsSync(path.join(root, 'robots.txt')) || !fs.existsSync(path.join(root, 'sitemap.xml'))) fail('marketing _headers/robots/sitemap missing')
if (fs.existsSync(path.join(root, '_next')) || fs.existsSync(path.join(root, 'out'))) fail('application build output must not be deployed to marketing')
if (/__NEXT_DATA__|_next\/static/.test(html)) fail('application bundle references found in marketing HTML')

// 6. Branding and CopHub LLC identity.
if (!/CopHub LLC/.test(html)) fail('CopHub LLC identity missing')
if (!/cophub-emblem\.svg/.test(html) || !/CopHub/.test(html)) fail('approved shield/branding missing')

// 7. Dedicated legal page shells and unapproved-draft isolation.
const legalDir = path.join(root, 'legal')
for (const slug of ['terms', 'privacy', 'legal-accuracy', 'acceptable-use', 'subscription-refund', 'private-beta']) {
  if (!fs.existsSync(path.join(legalDir, slug, 'index.html'))) fail(`legal page shell missing: ${slug}`)
}
if (fs.existsSync(path.join(legalDir, 'private-beta', 'index.html'))) {
  const betaShell = fs.readFileSync(path.join(legalDir, 'private-beta', 'index.html'), 'utf8')
  if (!/name="robots" content="noindex,nofollow"/.test(betaShell)) fail('private-beta legal shell must be noindex')
}
for (const slug of ['terms', 'privacy', 'legal-accuracy', 'acceptable-use', 'subscription-refund']) {
  const link = `href="legal/${slug}/"`
  if (!html.includes(link)) fail(`footer legal link missing: ${slug}`)
  const shell = fs.existsSync(path.join(legalDir, slug, 'index.html')) ? fs.readFileSync(path.join(legalDir, slug, 'index.html'), 'utf8') : ''
  if (/<article[^>]*>\s*<div class="doc">/i.test(shell) || /###\s/.test(shell)) fail(`draft legal body appears embedded in public shell: ${slug}`)
}
if (!fs.existsSync(path.join(legalDir, 'legal-page.js')) || !fs.existsSync(path.join(legalDir, 'legal-page.css')) || !fs.existsSync(path.join(legalDir, 'legal-config.js'))) fail('legal page assets missing')
const headerPath = path.join(root, '_headers')
if (fs.existsSync(headerPath)) {
  const headers = fs.readFileSync(headerPath, 'utf8')
  if (!/connect-src[^;]*https:\/\/mdbwcekjixwappvlyxau\.supabase\.co/.test(headers)) fail('marketing CSP must allow the public Supabase RPC origin for published legal pages')
}
const draftDir = path.join(process.cwd(), 'legal', 'documents')
if (fs.existsSync(draftDir)) {
  const marketingFiles = []
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name)
      if (ent.isDirectory()) walk(p)
      else marketingFiles.push(p)
    }
  }
  walk(root)
  const marketingText = marketingFiles.map((p) => fs.readFileSync(p, 'utf8')).join('\n')
  for (const name of fs.readdirSync(draftDir).filter((n) => n.endsWith('.md'))) {
    const markdown = fs.readFileSync(path.join(draftDir, name), 'utf8')
    for (const line of markdown.split(/\r?\n/).map((l) => l.trim())) {
      if (line.length < 70 || line.startsWith('#') || /^Company:/.test(line)) continue
      if (marketingText.includes(line)) { fail(`unapproved draft legal text leaked into marketing assets: ${name}`); break }
    }
  }
}
const marketingLegalText = fs.existsSync(legalDir)
  ? fs.readdirSync(legalDir, { recursive: true }).filter((f) => /\.(?:js|html|css)$/.test(String(f))).map((f) => fs.readFileSync(path.join(legalDir, String(f)), 'utf8')).join('\n')
  : ''
if (/beta\.cophub\.app|service_role|SUPABASE_SERVICE/i.test(marketingLegalText)) fail('private beta URL or privileged credential reference found in marketing legal assets')

if (errors.length) {
  console.error('Marketing validation FAILED:')
  for (const e of errors) console.error(' - ' + e)
  process.exit(1)
}
console.log(`Marketing validation OK: ${assetRefs.size} local assets, ${supportLinks} support mailto links, mode coming-soon/private-beta, no private beta URLs`)
