// Taiwan FDA appearance dataset comparison audit (metadata-only; 0 approved
// associations unless documented US product equivalence and photo license scope
// are established). Uses the GitHub mirror of TFDA opendata 42 (4,032-record
// subset with images) plus TFDA medication metadata, and checks data.gov.tw
// dataset metadata for license/version provenance.
//
// Usage: node scripts/pill/photos/audit-taiwan.mjs [--apply] [--pool-file=path] [--drugs-file=path]

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  normalizeIngredientName, imprintsEquivalent, colorsEquivalent, shapesEquivalent,
} from '../../../lib/pill/photo-matching.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const argValue = (n, fb = null) => { const h = args.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : fb }
const OUT = path.resolve(ROOT, argValue('--report-file', 'data/pill-identifier/photo-taiwan-audit.json'))
const UA = 'CopHub-Pill-Photo-Taiwan-Audit/1.0 (+https://beta.cophub.app)'
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
async function fetchJson(url, attempts = 3) {
  let last = ''
  for (let i = 0; i < attempts; i++) {
    try {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 30000)
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (!r.ok) { last = `http_${r.status}`; await new Promise((x) => setTimeout(x, 500 * (i + 1))); continue }
      return await r.json()
    } catch (e) { last = e?.message || 'network_error'; await new Promise((x) => setTimeout(x, 500 * (i + 1))) }
  }
  throw new Error(`fetch failed ${url}: ${last}`)
}

const SHAPE_MAP = { '圓形': 'ROUND', '橢圓形': 'OVAL', '膠囊': 'CAPSULE', '四邊形': 'RECTANGLE', '三角形': 'TRIANGLE', '八邊形': 'OCTAGON', '六邊形': 'HEXAGON', '水滴形': 'TEAR', '五邊形': 'PENTAGON', '雙圓形': null }
const COLOR_MAP = { '白': 'WHITE', '黃': 'YELLOW', '粉': 'PINK', '橘': 'ORANGE', '藍': 'BLUE', '紅': 'RED', '綠': 'GREEN', '棕': 'BROWN', '灰': 'GRAY', '紫': 'PURPLE', '透明': null, '藍綠': null, '黑': 'BLACK' }
// Conservative score mapping: unmatched score marks are quarantined rather than guessed.
const SCORE_MAP = { '無': 1, '直線': 2, '十字': null }
function mapList(arr, map) {
  const out = []
  for (const v of arr || []) {
    if (!(v in map)) return null
    const m = map[v]
    if (m) out.push(m)
  }
  return out.length ? [...new Set(out)] : null
}
function ingredientsOf(d) {
  if (!d) return []
  const raw = d.usLabelKey && d.usLabelKey.includes('|') ? d.usLabelKey.split('|')[1] : d.ingredients || ''
  return [...new Set(String(raw).split('+').map((s) => normalizeIngredientName(s.replace(/\(.*?\)/g, '').trim())).filter(Boolean))]
}
function strengthNums(d) {
  const text = `${d.chName || ''} ${d.enName || ''}`
  const out = []
  const re = /(\d+(?:\.\d+)?)\s*(毫克|公克|微克|mg|mcg|μg|ug|g)\b/gi
  let m
  while ((m = re.exec(text))) {
    let n = Number(m[1]); const u = m[2].toLowerCase()
    if (u === '公克' || u === 'g') n *= 1000
    if (u === '微克' || u === 'mcg' || u === 'μg' || u === 'ug') n /= 1000
    out.push(n)
  }
  return [...new Set(out)]
}

async function main() {
  const poolFile = argValue('--pool-file')
  const drugsFile = argValue('--drugs-file')
  const pool = poolFile ? readJson(poolFile) : await fetchJson('https://raw.githubusercontent.com/liangRXdev/TFDA-drug-id-quiz/main/data/pool.json')
  const drugsData = drugsFile ? readJson(drugsFile) : await fetchJson('https://raw.githubusercontent.com/liangRXdev/TFDA-drug-info-search/main/drugs_data.json')
  const drugs = Array.isArray(drugsData?.data) ? drugsData.data : []
  const drugByLic = new Map()
  for (const d of drugs) if (d.licenseNumber && !drugByLic.has(d.licenseNumber)) drugByLic.set(d.licenseNumber, d)
  let officialLicense = null
  try { officialLicense = await fetchJson('https://data.gov.tw/api/v2/rest/dataset/9120')?.result || null } catch {}
  const dataset = decodeIndex(readJson(path.join(ROOT, 'public/pill-identifier/search-index.json')))
  const catalog = readJson(path.join(ROOT, 'public/pill-identifier/photos/catalog.json'))
  const covered = new Set(catalog.photos.map((p) => p.productNdc))
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const us = dataset.filter(searchable)
  const byImprint = new Map()
  for (const r of us) {
    const k = String(r.imprint || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!k) continue
    if (!byImprint.has(k)) byImprint.set(k, [])
    byImprint.get(k).push(r)
  }
  const items = Array.isArray(pool?.items) ? pool.items : []
  let joined = 0, mappedAppearance = 0, unknownShape = 0, unknownColor = 0, unknownScore = 0
  let imprintMatchedPairs = 0, ingredientMatchedPairs = 0, physicalMatchedPairs = 0, physicalAndIngredientMatchedPairs = 0
  const matchedUsRecordIds = new Set()
  const candidateUsRecordIds = new Set()
  const quarantined = []
  const seenPair = new Set()
  for (const it of items) {
    const d = drugByLic.get(it.id)
    if (!d) continue
    joined++
    const shapes = mapList(it.shape, SHAPE_MAP); if (!shapes) unknownShape++
    const colors = mapList(it.color, COLOR_MAP); if (!colors) unknownColor++
    const score = SCORE_MAP[it.score_mark?.[0]] ?? null; if (score == null) unknownScore++
    if (shapes && colors) mappedAppearance++
    const ing = ingredientsOf(d)
    const strength = strengthNums(d)
    const imprints = [String(it.mark1 || '').trim(), [it.mark1, it.mark2].filter(Boolean).join(';')].filter(Boolean)
    for (const imp of [...new Set(imprints)]) {
      const k = imp.toUpperCase().replace(/[^A-Z0-9]/g, '')
      const list = byImprint.get(k) || []
      if (!list.length) continue
      imprintMatchedPairs += list.length
      for (const r of list) {
        matchedUsRecordIds.add(r.productNdc)
        const usIng = new Set((r.activeIngredients || []).map((i) => normalizeIngredientName(i.name)))
        const ingredientOk = ing.length > 0 && ing.length === usIng.size && ing.every((n) => usIng.has(n))
        if (ingredientOk) ingredientMatchedPairs++
        const physicalOk = imprintsEquivalent(imp, r.imprint) === true
          && colorsEquivalent(colors, r.colors) === true
          && shapesEquivalent(shapes, r.shapes) === true
          && it.size != null && r.sizeMm != null && Math.abs(Number(it.size) - r.sizeMm) <= 0.5
          && score != null && r.scoreValue != null && score === r.scoreValue
        if (physicalOk) {
          physicalMatchedPairs++
          if (ingredientOk) {
            physicalAndIngredientMatchedPairs++
            candidateUsRecordIds.add(r.productNdc)
            const key = `${it.id}|${r.productNdc}`
            if (!seenPair.has(key)) {
              seenPair.add(key)
              quarantined.push({
                productNdc: r.productNdc, twLicenseNumber: it.id, twEnglishName: d.enName || it.full || '',
                twChineseName: d.chName || it.zh || '', twImageSourceUrl: it.src || (Array.isArray(d.imageLinks) ? d.imageLinks[0] : null) || null,
                labelerName: r.labelerName || '', imprint: r.imprint || '', strength: r.strength || '', twStrength: strength,
                ingredients: ing, usIngredients: [...usIng],
                reason: 'no_documented_us_product_equivalence_and_manufacturer_facility_unverified',
                licenseNote: 'Taiwan Open Government Data License v1.0 metadata applies to the dataset, but manufacturer/facility identity and license scope for manufacturer-supplied photos were not independently verified.',
                alreadyCoveredByApprovedPhoto: covered.has(r.productNdc),
              })
            }
          }
        }
      }
    }
  }
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    sources: {
      poolMirror: 'https://raw.githubusercontent.com/liangRXdev/TFDA-drug-id-quiz/main/data/pool.json',
      drugsMirror: 'https://raw.githubusercontent.com/liangRXdev/TFDA-drug-info-search/main/drugs_data.json',
      officialDataset: 'https://data.gov.tw/en/datasets/9120',
      officialLicense: 'https://data.gov.tw/en/license',
      officialDatasetLicenseCodeObserved: officialLicense?.license ?? null,
      officialDatasetModifiedDateObserved: officialLicense?.modifiedDate ?? null,
      officialMirrorNote: 'The official data.fda.gov.tw download host did not complete TLS negotiation from the audit environment; the GitHub mirror of official TFDA opendata 42 (4,032-record quiz subset; source_rows 6,439) and TFDA medication metadata were used. Full official dataset remains larger than the analyzed subset.',
    },
    translations: { shapes: SHAPE_MAP, colors: COLOR_MAP, scores: SCORE_MAP },
    funnel: {
      taiwanRecordsAnalyzed: items.length,
      joinedToMedicationMetadata: joined,
      mappedShapesAndColors: mappedAppearance,
      unknownShapeRecords: unknownShape,
      unknownColorRecords: unknownColor,
      unknownScoreRecords: unknownScore,
      imprintMatchedUsPairs: imprintMatchedPairs,
      imprintMatchedUniqueUsRecords: matchedUsRecordIds.size,
      ingredientMatchedPairs,
      physicalMatchedPairs,
      physicalAndIngredientMatchedPairs,
      candidateUsRecords: candidateUsRecordIds.size,
      candidateUsRecordsUncovered: [...candidateUsRecordIds].filter((n) => !covered.has(n)).length,
      quarantinedCandidatePairs: quarantined.length,
      approvedAssociations: 0,
      rejectionReasons: {
        no_documented_us_product_equivalence_and_manufacturer_facility_unverified: quarantined.length,
      },
      licenseScopeIssue: 'Taiwan OGD license metadata alone does not verify manufacturer/facility identity or that manufacturer-supplied photos are covered; no photograph URLs were added.',
      photoFilesStored: 0,
      addedRecurringCostUsd: 0,
    },
    quarantined: quarantined.slice(0, 5000),
    notes: [
      'Foreign generic products are never matched to US products by name or appearance alone.',
      'No Taiwan photograph association is approved: product equivalence and photo-rights scope are both unverified for these candidates.',
      'Chinese shape/color/score translations were expanded and conservative; unknown/unmapped values quarantine the candidate instead of guessing.',
    ],
  }
  console.log(JSON.stringify(report.funnel, null, 2))
  if (APPLY) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, JSON.stringify(report) + '\n')
    console.log(`Wrote ${path.relative(ROOT, OUT)}`)
  } else console.log('Dry run only (pass --apply to write report).')
}
main().catch((err) => { console.error('TAIWAN AUDIT FAILED:', err); process.exitCode = 1 })
