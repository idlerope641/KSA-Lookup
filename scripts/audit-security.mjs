// Security / offline audit for the static build and client runtime.
// Fails if camera/microphone APIs, AI/analytics/cloud SDKs, model assets,
// or unscoped cache/DB identifiers appear in shipped code.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const P = (...parts) => path.join(ROOT, ...parts)
let fail = false
const warn = (m) => { console.log('SECURITY: ' + m); fail = true }

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

const codeFiles = [
  ...walk(P('app')),
  ...walk(P('lib')),
  ...walk(P('public')),
  ...walk(P('out')),
].filter((f) => /\.(?:tsx?|mjs|js|html|json|webmanifest|css)$/i.test(f) && !f.includes(`${path.sep}smart-index.json`) && !f.includes(`${path.sep}data${path.sep}`))

const forbidden = [
  ['getUserMedia', /getUserMedia/],
  ['mediaDevices', /mediaDevices/],
  ['MediaRecorder', /MediaRecorder/],
  ['AudioContext', /AudioContext/],
  ['SpeechRecognition', /SpeechRecognition|webkitSpeechRecognition/],
  ['speechSynthesis', /speechSynthesis/],
  ['video element', /<video\b/i],
  ['audio element', /<audio\b/i],
  ['model file', /\.(?:onnx|wasm|tflite|bin)\b/i],
  ['analytics tracker', /googletagmanager|google-analytics|gtag\(|mixpanel|segment\.io|amplitude|posthog|sentry\.io/i],
  // The public Supabase project URL and publishable/anon key are intentionally
  // present in the browser bundle when optional accounts are configured.
  // Privileged server credentials (service_role, secret keys, signing JWK,
  // private keys) remain forbidden in any build output.
  ['AI/cloud SDK', /openai|anthropic|cohere|huggingface|aws-sdk|@firebase\/|firebase\/app|@supabase\//i],
  ['privileged Supabase secret', /service_role|sb_secret_|SUPABASE_SERVICE_ROLE_KEY|ENTITLEMENT_SIGNING_JWK|BEGIN (?:EC |RSA )?PRIVATE KEY/i],
  ['remote model call', /api\.openai|api\.anthropic|generativelanguage\.googleapis/i],
]

// Local OCR/PDF parser assets are explicitly allowed third-party runtime files
// under vendor/tesseract and vendor/pdf. They are never fetched from a CDN by
// app code; all other WASM/model/binary assets remain forbidden.
const LOCAL_VENDOR = ['public' + path.sep + 'vendor' + path.sep + 'tesseract', 'public' + path.sep + 'vendor' + path.sep + 'pdf', 'out' + path.sep + 'vendor' + path.sep + 'tesseract', 'out' + path.sep + 'vendor' + path.sep + 'pdf', 'public' + path.sep + 'vendor' + path.sep + 'xlsx', 'out' + path.sep + 'vendor' + path.sep + 'xlsx']
const isLocalVendor = (rel) => LOCAL_VENDOR.some((p) => rel === p || rel.startsWith(p + path.sep))
for (const file of codeFiles) {
  const rel = path.relative(ROOT, file)
  if ((rel.startsWith('out' + path.sep) || rel.startsWith('public' + path.sep)) && !isLocalVendor(rel)) {
    if (/\.(?:onnx|wasm|tflite|bin)$/i.test(file)) warn(`model/binary asset in shipped tree: ${rel}`)
  }
  if (!/\.(?:tsx?|mjs|js|html)$/i.test(file)) continue
  // Third-party OCR runtime contains its own local core filename strings; our
  // app code is still scanned and must pass every forbidden-pattern check.
  if (isLocalVendor(rel)) continue
  const text = readFileSync(file, 'utf8')
  for (const [name, re] of forbidden) if (re.test(text)) warn(`${name} found in ${rel}`)
}

// Local fine-schedule OCR/PDF assets must be shipped in the app and referenced
// only through same-origin paths; no external parser endpoints are allowed.
const localAssets = [
  'public/vendor/pdf/pdf.mjs', 'public/vendor/pdf/pdf.worker.min.mjs',
  'public/vendor/tesseract/tesseract.esm.min.js', 'public/vendor/tesseract/worker.min.js',
  'public/vendor/tesseract/lang/eng.traineddata.gz', 'public/vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js',
  'public/vendor/tesseract/core/tesseract-core-lstm.wasm.js', 'public/vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'public/vendor/xlsx/xlsx.mjs',
]
for (const asset of localAssets) if (!existsSync(P(asset))) warn(`local fine-schedule parser asset missing: ${asset}`)
if (existsSync(P('lib/fine-import.ts'))) {
  const importer = readFileSync(P('lib/fine-import.ts'), 'utf8')
  for (const marker of ["localAsset('vendor/pdf/pdf.mjs')", "localAsset('vendor/tesseract/tesseract.esm.min.js')", "localAsset('vendor/tesseract/core')", "localAsset('vendor/tesseract/lang')", "localAsset('vendor/tesseract/worker.min.js')", "localAsset('vendor/xlsx/xlsx.mjs')"]) {
    if (!importer.includes(marker)) warn(`fine-schedule importer does not use local asset: ${marker}`)
  }
  if (/https?:\/\//i.test(importer)) warn('fine-schedule importer references an external URL')
}

// Client apps must not call external network endpoints directly in fetch().
for (const dir of ['app', 'lib']) {
  for (const file of walk(P(dir)).filter((f) => /\.(?:tsx?|mjs|js)$/i.test(f))) {
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/fetch\(\s*[`'"](https?:\/\/[^`'"\s]+)/g)) {
      warn(`client fetch to external URL in ${path.relative(ROOT, file)}: ${m[1]}`)
    }
  }
}

// Beta-only synchronized workflow isolation: production source is cloned
// read-only without credentials; only KSA-Lookup-Beta uses its write token.
const betaWorkflowPath = P('.github/workflows/beta-sync.yml')
if (!existsSync(betaWorkflowPath)) warn('missing beta-only sync workflow .github/workflows/beta-sync.yml')
else {
  const wf = readFileSync(betaWorkflowPath, 'utf8')
  if (!wf.includes("if: github.repository == 'idlerope641/KSA-Lookup-Beta'")) warn('beta sync workflow lacks Beta-repository guard')
  if (!wf.includes('permissions:\n  contents: write')) warn('beta sync workflow lacks scoped write permission declaration')
  if (!wf.includes('git clone --depth 1 --branch "$SOURCE_REF" https://github.com/idlerope641/KSA-Lookup.git source')) warn('beta sync workflow source clone is not credential-free public HTTPS')
  if (!wf.includes('test "$GITHUB_REPOSITORY" = "idlerope641/KSA-Lookup-Beta"')) warn('beta sync workflow does not verify its write repository guard')
  const sourceStep = wf.split('Clone production source read-only without credentials')[1]?.split('- uses:')[0] ?? ''
  if (/x-access-token|secrets\.|GITHUB_TOKEN/.test(sourceStep)) warn('beta sync source clone references credentials')
  if (!wf.includes('git push origin HEAD:main')) warn('beta sync workflow missing Beta-only docs push')
}

// Environment isolation checks.
const sw = readFileSync(P('public/sw.js'), 'utf8')
if (!sw.includes("const CACHE_PREFIX = `cophub-${ENV}-`") || !sw.includes("HOST === 'beta.cophub.app'")) warn('service worker scope/brand isolation check failed')
if (!sw.includes("LEGACY_CACHES = [") || !sw.includes("'kslaw-beta-v8'") || !sw.includes("'kslaw-prod-v8'")) warn('service worker legacy cache isolation check failed')
const appEnv = readFileSync(P('lib/app-env.ts'), 'utf8')
if (!appEnv.includes("beta: 'ksa-lookup-citations-beta'") || !appEnv.includes("production: 'ksa-lookup-citations-prod'")) warn('citation IndexedDB environment isolation check failed')
const departments = readFileSync(P('lib/departments.ts'), 'utf8')
if (!departments.includes('ksa.department.${APP_ENV}')) warn('department profile storage is not environment-scoped')

// Service worker precache must include the Smart index/runtime and no model files.
for (const asset of ['./smart-index.json', './smart/worker.mjs', './smart/engine.mjs', './smart/lexicon.mjs']) {
  if (!sw.includes(asset)) warn(`service worker precache missing ${asset}`)
}

// The Smart index must remain deterministic lexical data, not embeddings.
if (existsSync(P('public/smart-index.json'))) {
  const idx = JSON.parse(readFileSync(P('public/smart-index.json'), 'utf8'))
  if (idx.docs?.some((d) => d.embedding || d.vector || d.model)) warn('embedding/model vector found in Smart index')
  if (!idx.counts?.docs || !idx.docs?.length) warn('Smart index is empty')
  console.log(`Security audit index: ${idx.counts.docs} docs, ${idx.counts.statutes} statutes, ${idx.counts.references ?? 0} legal references`)
}

const manifest = JSON.parse(readFileSync(P('public/manifest.webmanifest'), 'utf8'))
if (manifest.display !== 'standalone') warn('PWA manifest is not standalone')
if (existsSync(P('out'))) {
  const outFiles = walk(P('out'))
  if (outFiles.some((f) => /\.(?:onnx|wasm|tflite)$/i.test(f))) warn('model/WASM binary present in out/')
  const outJs = outFiles.filter((f) => /\.(?:js|mjs)$/i.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n')
  if (/getUserMedia|mediaDevices|MediaRecorder|SpeechRecognition/.test(outJs)) warn('media capture API found in built JS')
  console.log(`Security audit build: ${outFiles.length} files scanned`)
}

// Pill Identifier isolation / privacy gates.
const pillStorage = readFileSync(P('lib/pill/storage.ts'), 'utf8')
const pillUi = readFileSync(P('app/pill-identifier.tsx'), 'utf8')
if (!pillStorage.includes("PILL_CACHE_PREFIX = `cophub-pill-${APP_ENV}-v1`") || !pillStorage.includes("PILL_OFFLINE_KEY = `cophub.pill.offline.${APP_ENV}`")) warn('Pill Identifier offline storage is not environment-scoped')
if (!sw.includes("pill-identifier") || !sw.includes('const datasetRequest')) warn('service worker does not opt Pill Identifier database out of automatic caching')
if (pillUi.includes('getUserMedia') || pillUi.includes('mediaDevices') || pillStorage.includes('getUserMedia')) warn('camera API found in Pill Identifier feature')
if (!pillUi.includes('Pill identification results are provided for preliminary reference only.')) warn('Pill Identifier disclaimer missing')
if (/https:\/\/www\.drugs\.com[^'"`]*\$\{/.test(pillUi) || /dailymed[^'"`]*\$\{/.test(pillUi)) warn('external verification link appends query data')
for (const f of ['public/pill-identifier/manifest.json','public/pill-identifier/search-index.json']) if (!existsSync(P(f))) warn('missing Pill Identifier published asset: ' + f)

// Lookup redesign / administrator navigation hardening.
const lookupPage = readFileSync(P('app/page.tsx'), 'utf8')
const lookupLayout = readFileSync(P('app/layout.tsx'), 'utf8')
if (/setItem\(\s*['"]cophub\.beta\.nav-layout/.test(lookupPage) || lookupLayout.includes("getItem('cophub.beta.nav-layout')")) warn('administrator navigation relies on a persisted client-side layout flag')
if (!lookupPage.includes('navTabs(adminVerified)') || !lookupPage.includes('{adminVerified && <AdminPanel')) warn('administrator navigation/panel is not gated by server-verified admin state')
const lookupDashboard = existsSync(P('app/lookup-dashboard.tsx')) ? readFileSync(P('app/lookup-dashboard.tsx'), 'utf8') : ''
if (!lookupPage.includes('Law Enforcement Toolkit') || !lookupDashboard.includes('data-lookup-dashboard')) warn('redesigned Lookup dashboard markers missing')

// Online-only Pill Photograph privacy/permission/network gates.
if (!existsSync(P('lib/pill/photos-registry.mjs')) || !existsSync(P('scripts/pill/photos/test.mjs'))) warn('missing Pill Photograph policy/regression module')
else {
  const photoRegistry = readFileSync(P('lib/pill/photos-registry.mjs'), 'utf8')
  const photoClient = existsSync(P('lib/pill/photos.ts')) ? readFileSync(P('lib/pill/photos.ts'), 'utf8') : ''
  const photoUi = existsSync(P('app/pill-photo-viewer.tsx')) ? readFileSync(P('app/pill-photo-viewer.tsx'), 'utf8') : ''
  const photoHeaders = readFileSync(P('public/_headers'), 'utf8')
  if (!photoRegistry.includes("APPROVED_PHOTO_PROVIDER_IDS = PHOTO_PROVIDERS.filter") || !/id: 'dailymed'[\s\S]{0,200}approved: false/.test(photoRegistry)) warn('photograph provider permissions are not restricted to approved public-domain sources')
  if (/caches\.open|indexedDB|localStorage|sessionStorage|getUserMedia|mediaDevices/.test(photoClient + photoUi)) warn('pill photograph client uses persistent storage or camera/microphone APIs')
  if (!photoUi.includes('View Pill Photograph') || !photoUi.includes('PHOTO_DISCLAIMER') || !photoUi.includes('referrerPolicy="no-referrer"')) warn('pill photograph viewer missing required safeguards')
  if (!/img-src[^;]*https:\/\/upload\.wikimedia\.org/.test(photoHeaders) || /img-src[^;]*dailymed/.test(photoHeaders)) warn('photograph CSP image allowlist is not narrowly scoped')
  if (!existsSync(P('public/pill-identifier/photos/catalog.json'))) warn('missing Pill Photograph metadata catalog')
}

if (fail) { console.log('SECURITY AUDIT FAILED'); process.exit(1) }
console.log('SECURITY AUDIT OK — no camera/mic/AI/analytics code, no external parser endpoints, no unapproved model assets, environment isolation intact')
