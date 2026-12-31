// Build the Smart Lookup index from the verified statute database and the
// offense sheet. Runs before every production/beta build and from the
// legislative sync workflow. Writes atomically and never replaces a working
// index when generation fails.
//
//   public/smart-index.json   search payload (docs + verified statute text)
//   data/search-meta.json     version stamp embedded into the app bundle
//   public/smart/*.mjs        browser runtime copied from lib/smart
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, unlinkSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { LEXICON_VERSION } from '../../lib/smart/lexicon.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const p = (...parts) => path.join(ROOT, ...parts)
const SCHEMA = 1
const ENGINE_VERSION = 'smart-1'

const readJSON = (file) => JSON.parse(readFileSync(p(file), 'utf8'))
const sha = (value) => createHash('sha256').update(value).digest('hex')

function writeAtomic(file, text) {
  mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, text)
  renameSync(tmp, file)
}

function main() {
  const offenses = readJSON('data/offenses.json')
  const discovered = readJSON('data/discovered.json')
  const stateLaws = existsSync(p('data/state-laws.json')) ? readJSON('data/state-laws.json') : []
  const references = existsSync(p('data/references.json')) ? readJSON('data/references.json').references ?? [] : []
  const statutes = readJSON('data/statutes.json')
  const sections = existsSync(p('data/sections.json')) ? readJSON('data/sections.json') : {}

  const dataVersion = sha(
    JSON.stringify({
      schema: SCHEMA,
      engine: ENGINE_VERSION,
      lexicon: LEXICON_VERSION,
      statutes,
      offenses,
      discovered,
      stateLaws,
      references,
    }),
  ).slice(0, 16)

  const prevFile = p('public/smart-index.json')
  const prev = existsSync(prevFile)
    ? (() => {
        try {
          return JSON.parse(readFileSync(prevFile, 'utf8'))
        } catch {
          return null
        }
      })()
    : null
  const prevDocs = new Map((prev?.docs ?? []).map((d) => [d.id, d]))

  const keyOf = (o) => o.reference_id ? `ref|${o.reference_id}` : `${o.ksa_code ?? ''}|${o.city_section ?? ''}|${o.title}`
  const allOffenses = [...offenses, ...discovered, ...stateLaws, ...references]
  let reused = 0
  let updated = 0
  const docs = allOffenses.map((o) => {
    const id = keyOf(o)
    const statute = o.ksa_code ? statutes[o.ksa_code] : null
    const payload = {
      id,
      ksaCode: o.ksa_code ?? null,
      ordinance: o.city_ordinance ?? null,
      citySection: o.city_section ?? null,
      title: o.title,
      aliases: o.aliases ?? [],
      elements: o.elements ?? [],
      quickNotes: o.quick_notes ?? '',
      category: o.category,
      subCategory: o.sub_category ?? '',
      offenseType: o.offense_type ?? '?',
      fine: o.fine ?? '',
      stateLaw: !!o.state_law,
      ...(o.reference_type ? {
        referenceType: o.reference_type,
        referenceId: o.reference_id ?? null,
        referenceCitation: o.reference_citation ?? null,
        referenceAuthority: o.reference_authority ?? null,
        referenceHeading: o.reference_heading ?? null,
        referenceStatus: o.reference_status ?? null,
        referenceUrl: o.reference_url ?? null,
        referenceSourcePage: o.reference_source_page ?? null,
        referenceText: o.reference_text ?? '',
        referenceHash: o.reference_hash ?? null,
      } : {}),
      statuteTitle: statute?.title ?? '',
      statuteHash: statute
        ? sha(`${statute.title}\u0000${statute.text}\u0000${statute.history ?? ''}\u0000${statute.effectiveDate ?? ''}\u0000${statute.repealed ?? ''}`).slice(0, 12)
        : null,
    }
    const contentHash = sha(JSON.stringify(payload)).slice(0, 16)
    const old = prevDocs.get(id)
    if (old && old.contentHash === contentHash) {
      reused++
      return old
    }
    updated++
    return { ...payload, contentHash }
  })

  const compactStatutes = {}
  for (const [code, s] of Object.entries(statutes)) {
    compactStatutes[code] = {
      code: s.code ?? code,
      title: s.title ?? '',
      text: s.text ?? '',
      history: s.history ?? '',
      repealed: !!s.repealed,
      effective: s.effective ?? null,
      effectiveDate: s.effectiveDate ?? null,
      effectiveCertain: !!s.effectiveCertain,
      warningUntil: s.warningUntil ?? null,
      upcoming: !!s.upcoming,
      notes: s.notes ?? [],
      sourceUrl: s.sourceUrl ?? '',
    }
  }

  const index = {
    schema: SCHEMA,
    engineVersion: ENGINE_VERSION,
    lexiconVersion: LEXICON_VERSION,
    dataVersion,
    counts: { docs: docs.length, statutes: Object.keys(compactStatutes).length, references: references.length },
    docs,
    statutes: compactStatutes,
  }
  const indexText = JSON.stringify(index)
  // Validate round-trip before touching the live index.
  const check = JSON.parse(indexText)
  if (check.dataVersion !== dataVersion || check.docs.length !== allOffenses.length) throw new Error('index validation failed')
  if (Object.keys(check.statutes).some((c) => !compactStatutes[c]?.text && !compactStatutes[c]?.repealed)) {
    throw new Error('index has an empty statute entry')
  }
  const indexChanged = !prev || JSON.stringify(prev) !== indexText
  if (indexChanged) writeAtomic(prevFile, indexText)

  // Copy the browser runtime next to the index (served self-hosted). Any stale
  // runtime files from an earlier build are removed so the deployed tree
  // contains only the deterministic search runtime currently in lib/smart.
  const runtimeDir = p('public/smart')
  mkdirSync(runtimeDir, { recursive: true })
  const srcDir = p('lib/smart')
  const runtimeFiles = readdirSync(srcDir).filter((f) => f.endsWith('.mjs'))
  for (const f of readdirSync(runtimeDir)) {
    if (f.endsWith('.mjs') && !runtimeFiles.includes(f)) {
      try {
        unlinkSync(path.join(runtimeDir, f))
      } catch {}
    }
  }
  for (const f of runtimeFiles) {
    writeAtomic(path.join(runtimeDir, f), readFileSync(path.join(srcDir, f), 'utf8'))
  }

  // Deterministic lexical/fuzzy search only: no embedding/model descriptor.
  const meta = {
    schema: SCHEMA,
    engineVersion: ENGINE_VERSION,
    lexiconVersion: LEXICON_VERSION,
    dataVersion,
    docCount: docs.length,
    statuteCount: Object.keys(compactStatutes).length,
    referenceCount: references.length,
    indexFile: 'smart-index.json',
  }
  const metaText = JSON.stringify(meta, null, 1) + '\n'
  const metaChanged = !existsSync(p('data/search-meta.json')) || readFileSync(p('data/search-meta.json'), 'utf8') !== metaText
  if (metaChanged) writeAtomic(p('data/search-meta.json'), metaText)

  const size = Buffer.byteLength(indexText)
  console.log(
    `smart index: ${docs.length} docs (${reused} reused, ${updated} updated), ${Object.keys(compactStatutes).length} statutes, ${(size / 1024).toFixed(0)} KB, version ${dataVersion}${indexChanged ? '' : ' (unchanged)'}`,
  )
}

try {
  main()
} catch (err) {
  // Leave the previous public/smart-index.json and data/search-meta.json alone.
  console.error('smart index build FAILED:', err?.message ?? err)
  process.exit(1)
}
