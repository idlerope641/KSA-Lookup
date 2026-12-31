// Writes docs/version.json and docs/whatsnew.json from the built files.
//
// Every build gets a new version stamp, and the What's New release id is tied
// to that stamp. That means the popup card appears once on the first app open
// after each deployment, then stays dismissed until the next update.
//
// Release notes come from (in order):
//   1. RELEASE_NOTES env var (one note per line; handy for beta/manual deploys)
//   2. "Whatsnew:" trailers in commits since the last release
//   3. Commit subjects since the last release (deploy/merge/sync noise skipped)
//   4. Uncommitted legislative data changes (for the daily sync workflow)
//   5. A friendly fallback sentence
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const h = createHash('sha256').update(readFileSync('docs/index.html'))
for (const f of readdirSync('docs/_next/static/chunks').sort()) h.update(f)
const v = h.digest('hex').slice(0, 12)
const appMeta = JSON.parse(readFileSync('app-version.json', 'utf8'))
const indexHtml = readFileSync('docs/index.html', 'utf8')
const beta = /\/KSA-Lookup-Beta\//.test(indexHtml) || process.env.NEXT_PUBLIC_APP_ENV === 'beta' || process.env.NEXT_PUBLIC_DEPLOY_TARGET === 'cloudflare-beta' || process.env.NEXT_PUBLIC_BASE_PATH === '/KSA-Lookup-Beta'
writeFileSync('docs/version.json', JSON.stringify({
  v,
  appName: appMeta.name,
  appVersion: appMeta.version,
  releaseDate: appMeta.releaseDate,
  beta,
  builtAt: new Date().toISOString(),
}, null, 2) + '\n')

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return ''
  }
}

function cleanNote(value) {
  const s = String(value ?? '')
    .replace(/^[\s*-]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!s) return ''
  return s.length > 220 ? s.slice(0, 217).trimEnd() + '...' : s
}

function uniqueNotes(list, limit = 12) {
  const out = []
  const seen = new Set()
  for (const raw of list) {
    const note = cleanNote(raw)
    if (!note) continue
    const key = note.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(note)
    if (out.length >= limit) break
  }
  return out
}

function envNotes() {
  return String(process.env.RELEASE_NOTES ?? '')
    .split(/\r?\n/)
    .map(cleanNote)
    .filter(Boolean)
}

function commitNotes() {
  const baseline = git(['log', '-1', '--format=%H', '--', 'docs/whatsnew.json'])
  if (!baseline) return { trailers: [], subjects: [] }
  const raw = git(['log', '--format=%H%x1f%s%x1f%b%x1e', `${baseline}..HEAD`])
  if (!raw) return { trailers: [], subjects: [] }
  const trailers = []
  const subjects = []
  const skipSubject = /^(?:Deploy\b|Merge\b|sync:\s*legislative update\b)/i
  for (const block of raw.split('\x1e')) {
    const trimmed = block.trim()
    if (!trimmed) continue
    const [hash, subject = '', body = ''] = trimmed.split('\x1f')
    if (!hash) continue
    for (const line of body.split(/\r?\n/)) {
      const m = line.match(/^\s*(?:whatsnew|what'?s new)\s*:\s*(.+)$/i)
      if (m) trailers.push(m[1])
    }
    if (!skipSubject.test(subject.trim())) subjects.push(subject)
  }
  return { trailers: uniqueNotes(trailers), subjects: uniqueNotes(subjects, 8) }
}

function legislativeNotes() {
  const paths = [
    'data/statutes.json',
    'data/discovered.json',
    'data/sections.json',
    'data/offenses.json',
    'data/legislative.json',
    'data/sync-status.json',
    'data/statutes',
  ]
  if (!git(['status', '--porcelain', '--', ...paths])) return []
  const notes = []
  try {
    const status = JSON.parse(readFileSync('data/sync-status.json', 'utf8'))
    const codes = [
      ...new Set([
        ...(status.added ?? []),
        ...(status.amended ?? []),
        ...(status.repealed ?? []),
        ...(status.restored ?? []),
      ]),
    ]
    if (codes.length) {
      const shown = codes.slice(0, 5).join(', ')
      notes.push(
        `Legislative update: ${codes.length} K.S.A. section${codes.length === 1 ? '' : 's'} changed (${shown}${codes.length > 5 ? ', and more' : ''}).`,
      )
    }
  } catch {}
  if (!notes.length) notes.push('Legislative and statute database updates were synced.')
  return notes
}

let items = []
const manual = envNotes()
if (manual.length) {
  items = uniqueNotes([...legislativeNotes(), ...manual])
} else {
  const { trailers, subjects } = commitNotes()
  if (trailers.length) items = uniqueNotes([...legislativeNotes(), ...trailers])
  else items = uniqueNotes([...legislativeNotes(), ...subjects])
}
if (!items.length) items = [`${appMeta.name} received the latest updates and improvements.`]

const whatsnew = {
  id: v,
  title: `${appMeta.name} ${appMeta.version}${beta ? ' Beta' : ''}`,
  version: appMeta.version,
  items,
}
writeFileSync('docs/whatsnew.json', JSON.stringify(whatsnew, null, 2) + '\n')
console.log('stamp', v, '— whatsnew items:', items.length)
for (const item of items) console.log('  •', item)
