// Record a failed remote refresh attempt for a source key without touching the
// previously verified data or its successful timestamp. build-source-status
// merges these attempts so failures are visible instead of silently appearing
// as fresh successful syncs. Usage:
//   node scripts/sync/record-sync-failure.mjs <sourceKey> <message>
//   node scripts/sync/record-sync-failure.mjs --reset
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FILE = path.join(ROOT, 'data', 'sync-attempts.json')
const [key, ...rest] = process.argv.slice(2)
if (!key) process.exit(0)
if (key === '--reset') {
  writeFileSync(FILE, JSON.stringify({ attempts: {} }, null, 1) + '\n')
  process.exit(0)
}
let doc = { attempts: {} }
try { if (existsSync(FILE)) doc = JSON.parse(readFileSync(FILE, 'utf8')) } catch {}
doc.attempts = doc.attempts && typeof doc.attempts === 'object' ? doc.attempts : {}
doc.attempts[key] = { lastAttemptAt: new Date().toISOString(), lastError: String(rest.join(' ') || 'remote refresh failed; prior verified data preserved').slice(0, 300) }
writeFileSync(FILE, JSON.stringify(doc, null, 1) + '\n')
console.log(`recorded failed sync attempt: ${key}`)
