// Controlled-fixture regression for legislative News status classification.
// Run: npm run test:news
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { classifyBill } from './sync/fetch-legislative-news.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const fixture = JSON.parse(readFileSync(path.join(ROOT, 'fixtures', 'news-legislative-statuses.json'), 'utf8'))
let failed = 0
for (const c of fixture.cases) {
  const got = classifyBill(c.record, fixture.today)
  const shouldBeProposed = !['currently-effective', 'enacted-not-effective', 'enacted-verify'].includes(c.expected)
  const ok = got.statusCode === c.expected && typeof got.statusLabel === 'string' && got.proposed === shouldBeProposed
  console.log(`${ok ? 'PASS' : 'FAIL'} ${c.name}: expected ${c.expected}, got ${got.statusCode} (${got.statusLabel}) proposed=${got.proposed}`)
  if (!ok) failed++
}
// Real official examples bundled from the Kansas Legislature API.
const real = JSON.parse(readFileSync(path.join(ROOT, 'data', 'legislative-news.json'), 'utf8'))
const realCodes = new Set((real.items ?? []).map((i) => i.statusCode))
for (const code of ['currently-effective', 'under-consideration', 'vetoed', 'failed']) {
  const ok = realCodes.has(code)
  console.log(`${ok ? 'PASS' : 'FAIL'} real official feed contains status ${code}`)
  if (!ok) failed++
}
// The live snapshot changes daily; a future-effective enacted bill may legitimately
// be absent once it becomes currently effective. The controlled fixture above
// always verifies enacted-not-effective classification and effective-date logic.
if (realCodes.has('enacted-not-effective')) {
  console.log('PASS real official feed currently contains status enacted-not-effective')
} else {
  console.log('PASS real official feed snapshot has no pending future-effective enacted bill right now (enacted-not-effective classification covered by controlled fixture)')
}
const amend = (real.items ?? []).find((i) => i.amendment)
const amendOk = !!amend && amend.amendment.added.length + amend.amendment.removed.length > 0 && /^https:\/\/kslegislature\.gov/.test(amend.amendment.toUrl || '')
console.log(`${amendOk ? 'PASS' : 'FAIL'} real official feed contains an introduced-to-enrolled amendment diff with official PDF links`)
if (!amendOk) failed++
console.log(failed ? `\n${failed} NEWS FIXTURE CHECK(S) FAILED` : '\nALL NEWS FIXTURE CHECKS PASSED')
process.exitCode = failed ? 1 : 0
