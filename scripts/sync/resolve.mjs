// Resolve K.S.A. codes in data/offenses.json to their authoritative Revisor
// of Statutes URLs. Kansas section numbers do not carry the article number in
// the printed form ("8-262" is chapter 8, article 2, section 62), and a comma
// is written only when the section is three digits or more ("8-15,110"). We
// try the possible article splits, fetch, and confirm the page's own heading
// normalizes back to the requested numeric base.
//
// The result is committed as data/sections.json so CI refetches stable,
// already-verified URLs rather than re-guessing each run.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { fetchWithTimeout } from './lib.mjs'

const BASE = 'https://www.ksrevisor.gov/statutes/chapters/'
const data = JSON.parse(readFileSync(new URL('../../data/offenses.json', import.meta.url)))

const norm = (s) => (s ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase()
const leading = (s) => (s.match(/^[0-9]+/) ?? [''])[0]

// Read the committed mapping first: a code with a known-good URL needs no
// network round-trip. Only genuinely new codes are resolved each run.
const sectionsFile = new URL('../../data/sections.json', import.meta.url)
let existing = {}
try {
  existing = existsSync(sectionsFile) ? JSON.parse(readFileSync(sectionsFile)) : {}
} catch {}

function candidates(rest) {
  const comma = rest.indexOf(',')
  if (comma >= 0) {
    const article = leading(rest.slice(0, comma))
    const after = rest.slice(comma + 1)
    const section = leading(after)
    return [{ article, section, suffix: after.slice(section.length) }]
  }
  const digits = leading(rest)
  const suffix = rest.slice(digits.length)
  const out = []
  for (const aLen of [1, 2]) {
    if (digits.length <= aLen) continue
    out.push({ article: digits.slice(0, aLen), section: digits.slice(aLen), suffix })
  }
  return out
}

async function resolveOne(code) {
  if (!code) return { code, ok: false, reason: 'no code' }
  const [ch, rest] = code.split('-')
  if (!ch || !rest) return { code, ok: false, reason: 'malformed' }
  const chD2 = ch.padStart(2, '0')
  const chD3 = ch.padStart(3, '0')
  for (const { article, section, suffix } of candidates(rest)) {
    const lookFor = norm(`${ch}${article}${section}`)
    const url = `${BASE}ch${chD2}/${chD3}_${article.padStart(3, '0')}_${section.padStart(4, '0')}.html`
    try {
      const text = await fetchWithTimeout(url)
      const m = text.match(new RegExp(`${ch}-[0-9][0-9,\\-]*[a-z]?\\s*\\.`))
      if (!m) continue
      if (norm(m[0]) === lookFor) return { code, ok: true, url, article, section }
    } catch {
      /* network error on this candidate; keep scanning */
    }
  }
  return { code, ok: false, reason: 'no matching statute page' }
}

const codes = [...new Set(data.map((o) => o.ksa_code).filter(Boolean))]
const out = {}
const unresolved = []
for (const code of codes) {
  if (existing[code]?.url) {
    out[code] = existing[code]
    continue
  }
  const r = await resolveOne(code)
  if (r.ok) out[code] = { url: r.url, article: r.article, section: r.section }
  else unresolved.push(r)
  await new Promise((res) => setTimeout(res, 120))
}

mkdirSync(new URL('../../data', import.meta.url), { recursive: true })
// Preserve codes added by discovery (which are not in offenses.json).
writeIfChanged(sectionsFile, JSON.stringify({ ...existing, ...out }, null, 1))
writeIfChanged(new URL('../../data/sections-unresolved.json', import.meta.url), JSON.stringify(unresolved, null, 1))
console.log(`resolved ${Object.keys(out).length}/${codes.length}`)
if (unresolved.length) {
  console.log('UNRESOLVED:')
  for (const u of unresolved) console.log(`  ${u.code} — ${u.reason}`)
}

function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return
  writeFileSync(file, text)
}
