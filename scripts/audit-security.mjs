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
  ['AI/cloud SDK', /openai|anthropic|cohere|huggingface|aws-sdk|@firebase\/|firebase\/app|@supabase\/|supabase\.co/i],
  ['remote model call', /api\.openai|api\.anthropic|generativelanguage\.googleapis/i],
]

for (const file of codeFiles) {
  const rel = path.relative(ROOT, file)
  if (rel.startsWith('out' + path.sep) || rel.startsWith('public' + path.sep)) {
    if (/\.(?:onnx|wasm|tflite|bin)$/i.test(file)) warn(`model/binary asset in shipped tree: ${rel}`)
  }
  if (!/\.(?:tsx?|mjs|js|html)$/i.test(file)) continue
  const text = readFileSync(file, 'utf8')
  for (const [name, re] of forbidden) if (re.test(text)) warn(`${name} found in ${rel}`)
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

// Environment isolation checks.
const sw = readFileSync(P('public/sw.js'), 'utf8')
if (!sw.includes("const ENV = SCOPE_PATH.startsWith('/KSA-Lookup-Beta/') ? 'beta' : 'prod'")) warn('service worker scope isolation check failed')
if (!sw.includes('const CACHE_PREFIX = `kslaw-${ENV}-`')) warn('service worker cache prefix isolation check failed')
if (!sw.includes("LEGACY_CACHES = ENV === 'beta' ? ['kslaw-v3', 'kslaw-v4'] : ['kslaw-v2', 'kslaw-v5']")) warn('service worker legacy cache isolation check failed')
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

if (fail) { console.log('SECURITY AUDIT FAILED'); process.exit(1) }
console.log('SECURITY AUDIT OK — no camera/mic/AI/analytics code, no model assets, environment isolation intact')
