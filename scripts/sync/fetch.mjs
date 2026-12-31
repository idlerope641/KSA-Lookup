// Fetch the authoritative Revisor of Statutes text for every tracked K.S.A.
// section, diff it against the previously committed snapshot, and write:
//
//   data/statutes.json         current { code -> entry } map
//   data/statutes/<code>.json  per-code snapshot history (append on change)
//   data/sync-status.json      last synced time + a change report
//   data/quarantine.json       unresolved codes / parse failures for review
//
// No dependency beyond Node 18 fetch. Run standalone or from CI (see
// .github/workflows/sync.yml). Set LIMIT=n to test a prefix of the watchlist.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fetchWithTimeout, extractSchedule, isFutureISO } from './lib.mjs'

const ROOT = new URL('../../', import.meta.url).pathname
const sections = JSON.parse(readFileSync(new URL('../../data/sections.json', import.meta.url)))
const LIMIT = Number(process.env.LIMIT || 0)
const ONLY = process.env.CODE || process.env.SYNC_CODE || ''

const htmlToText = (s) =>
  s
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#160;/g, ' ')
    .replace(/&sect;/g, '§')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

function parseStatute(html, code) {
  const start = html.search(/<p class="ksa_stat">/)
  const histBlocks = [...html.matchAll(/<p class="ksa_stat_hist">([\s\S]*?)<\/p>/g)].map((m) => htmlToText(m[1]).trim())
  const histRaw = histBlocks.find((t) => /History:/i.test(t)) ?? histBlocks[histBlocks.length - 1] ?? ''
  const history = histRaw.replace(/^\s*History:\s*/i, '').trim()
  const historyRepealed = /(?:^|;)\s*Repealed\b/i.test(history)
  if (start < 0) {
    if (historyRepealed) {
      const repealNote = revokedResolution(true, history)
      return { ok: true, number: '', caption: 'Repealed', text: repealNote ? `Repealed — ${repealNote}` : 'Repealed', history, repealed: true, effective: effectiveFrom(history) }
    }
    return { ok: false, reason: 'no ksa_stat block' }
  }
  // Long statutes are paginated across several <p class="ksa_stat"> blocks.
  const histStart = html.search(/<p class="ksa_stat_hist">/)
  const region = html.slice(start, histStart >= 0 ? histStart : html.length)
  const num = (region.match(/<span class="stat_number">([\s\S]*?)<\/span>/) ?? [, ''])[1]
  const cap = (region.match(/<span class="stat_caption">([\s\S]*?)<\/span>/) ?? [, ''])[1]
  let caption = htmlToText(cap).replace(/\s+/g, ' ').trim()
  const body = htmlToText(
    region
      .replace(/<span class="stat_number">[\s\S]*?<\/span>/, '')
      .replace(/<span class="stat_caption">[\s\S]*?<\/span>/, ''),
  )
  const number = htmlToText(num).replace(/[.,\s]/g, '')

  // Repealed sections either have a repealed caption or a history clause such
  // as "Repealed, L. 2025, ch. 125, § 14; July 1." References to repeal in
  // active body text must not mark the section repealed.
  const repealed = historyRepealed || /^(?:Repealed|Reserved)\.?$/i.test(caption)
  if (!caption && repealed) caption = 'Repealed'
  const repealNote = revokedResolution(repealed, history)

  return {
    ok: true,
    number,
    caption,
    text: repealed && !body.trim() ? (repealNote ? `Repealed — ${repealNote}` : 'Repealed') : `${caption}${body ? '\n\n' + body : ''}`,
    history,
    repealed,
    effective: effectiveFrom(history),
  }
}

function revokedResolution(repealed, history) {
  if (!repealed || !history) return ''
  const m = history.match(/Repealed\s*,\s*(L\.\s+\d{4}[^;]*)(;|$)/i)
  return m ? m[1].trim() : ''
}

function effectiveFrom(history) {
  // History reads like "L. 2010, ch. 151, § 1; L. 2026, ch. 107, § 5; July 1."
  // The trailing date (when present) is the latest amendment's effective date.
  if (!history) return null
  const tail = history.trim().replace(/[.;]+$/, '')
  const lastClause = tail.split(';').map((s) => s.trim()).filter(Boolean).pop() ?? ''
  if (/^[a-z]+\.?\s+\d{1,2}(,\s*\d{4})?$/i.test(lastClause) || /^january|^february|^march|^april|^june|^july|^august|^september|^october|^november|^december/i.test(lastClause)) {
    return lastClause
  }
  return null
}

function isFuture(dateStr, nowTs) {
  const m = dateStr?.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\.?\s+(\d{1,2})(?:[, ]+(\d{4}))?/i)
  if (!m || !m[3]) return false
  const months = [null, 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].indexOf(m[1].toLowerCase())
  const when = new Date(Date.UTC(Number(m[3]), months - 1, Number(m[2])))
  return when.getTime() > nowTs
}

const previous = existsSync(new URL('../../data/statutes.json', import.meta.url))
  ? JSON.parse(readFileSync(new URL('../../data/statutes.json', import.meta.url)))
  : {}

const codes = ONLY ? Object.keys(sections).filter((c) => c === ONLY) : Object.keys(sections)
const total = LIMIT ? Math.min(LIMIT, codes.length) : codes.length
const updates = {}
const changed = { amended: [], repealed: [], restored: [], added: [], errors: [] }
const quarantine = { unresolved: [], parse: [] }
{
  const urFile = new URL('../../data/sections-unresolved.json', import.meta.url)
  if (existsSync(urFile)) quarantine.unresolved = JSON.parse(readFileSync(urFile))
}

let done = 0
async function processCode(code) {
  const url = sections[code].url
  try {
    const html = await fetchWithTimeout(url)
    const parsed = parseStatute(html, code)
    if (!parsed.ok) {
      quarantine.parse.push({ code, reason: parsed.reason, url })
      return
    }
    const now = Date.now()
    const sched = extractSchedule(parsed.text, parsed.history)
    const entry = {
      code,
      title: parsed.caption,
      text: parsed.text,
      history: parsed.history,
      repealed: parsed.repealed,
      effective: parsed.effective,
      effectiveDate: sched.effectiveDate || null,
      effectiveCertain: sched.effectiveCertain,
      warningUntil: sched.warningUntil || null,
      upcoming: sched.effectiveDate ? isFutureISO(sched.effectiveDate, now) : false,
      notes: sched.notes || [],
      sourceUrl: url,
    }
    updates[code] = entry

    // Snapshot history (append when the statute itself changed).
    const snapFile = new URL(`../../data/statutes/${code}.json`, import.meta.url)
    const prevSnap = existsSync(snapFile) ? JSON.parse(readFileSync(snapFile)) : { code, history: [] }
    const last = prevSnap.history[0]
    const key = `${parsed.caption}|${parsed.text}|${parsed.history}`
    if (!last || last.key !== key) {
      prevSnap.history.unshift({ date: new Date(now).toISOString(), caption: parsed.caption, text: parsed.text, history: parsed.history, effective: parsed.effective, key })
      prevSnap.history = prevSnap.history.slice(0, 50)
      mkdirSync(new URL('../../data/statutes', import.meta.url), { recursive: true })
      writeFileSync(snapFile, JSON.stringify(prevSnap, null, 1))
    }

    // Diff against the previous committed map.
    const prev = previous[code]
    if (!prev || !prev.title) changed.added.push(code)
    else if (parsed.repealed && !prev.repealed) changed.repealed.push(code)
    else if (!parsed.repealed && prev.repealed) changed.restored.push(code)
    else if (prev.text !== entry.text || prev.history !== entry.history) changed.amended.push(code)
  } catch (e) {
    changed.errors.push({ code, reason: String(e?.message ?? e) })
  } finally {
    done++
    // Flush merged state periodically so an interrupted run keeps its progress.
    if (done % 25 === 0) {
      console.log(`  ${done}/${total}`)
      writeIfChanged(new URL('../../data/statutes.json', import.meta.url), JSON.stringify({ ...previous, ...updates }, null, 1))
    }
  }
}

// Bounded concurrency: a handful of parallel requests finish the crawl quickly
// against a slow government host without hammering it.
const CONC = Math.max(1, Math.min(8, Number(process.env.CONC || 5)))
const queue = codes.slice(0, total)
let cursor = 0
await Promise.all(
  Array.from({ length: Math.min(CONC, queue.length) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= queue.length) return
      await processCode(queue[i])
    }
  }),
)

mkdirSync(new URL('../../data/statutes', import.meta.url), { recursive: true })
// Merge fetched entries over the previous map so a partial run never drops
// statutes it did not fetch (resilience / rollback-friendliness).
const merged = { ...previous, ...updates }
writeIfChanged(new URL('../../data/statutes.json', import.meta.url), JSON.stringify(merged, null, 1))

const contentChanged = !!(changed.added.length || changed.amended.length || changed.repealed.length || changed.restored.length || changed.errors.length)
const status = {
  lastSyncedAt: new Date().toISOString(),
  contentChanged,
  tracked: Object.keys(sections).length,
  fetched: done,
  added: changed.added,
  amended: changed.amended,
  repealed: changed.repealed,
  restored: changed.restored,
  errors: changed.errors,
}
writeIfChanged(new URL('../../data/sync-status.json', import.meta.url), JSON.stringify(status, null, 1))
writeIfChanged(new URL('../../data/quarantine.json', import.meta.url), JSON.stringify(quarantine, null, 1))

console.log(`\nfetched ${done}/${total}`)
console.log(`added ${changed.added.length}, amended ${changed.amended.length}, repealed ${changed.repealed.length}, errors ${changed.errors.length}`)

function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}
