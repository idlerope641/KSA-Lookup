// Writes docs/version.json from the built files so the app can spot a new build.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
const h = createHash('sha256').update(readFileSync('docs/index.html'))
for (const f of readdirSync('docs/_next/static/chunks').sort()) h.update(f)
const v = h.digest('hex').slice(0, 12)
writeFileSync('docs/version.json', JSON.stringify({ v }))
console.log('stamp', v)
