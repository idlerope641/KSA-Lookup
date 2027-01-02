// Colombian "Generic Colombian Pharmaceutical Pills" (Zenodo 18176706)
// photograph audit. Downloads are researched locally outside the repository;
// this script cross-references the shipped 48,103-record US Pill Identifier
// dataset, queries official Colombian INVIMA open-data records (datos.gov.co)
// and writes the audit report. It approves 0 photographs unless exact product
// identity, physical characteristics, INVIMA registration and documented US
// equivalence are all established.
//
// Usage:
//   node scripts/pill/photos/audit-colombia.mjs --apply --image-analysis=<analysis.json>
// Optional: --skip-invima (preserve existing INVIMA block if offline)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  normalizeIngredientName, colorsEquivalent, shapesEquivalent,
} from '../../../lib/pill/photo-matching.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const args = process.argv.slice(2)
const APPLY = args.includes('--apply')
const SKIP_INVIMA = args.includes('--skip-invima')
const argValue = (n, fb = null) => { const h = args.find((a) => a.startsWith(`${n}=`)); return h ? h.slice(n.length + 1) : fb }
const OUT = path.join(ROOT, 'data/pill-identifier/photo-colombia-audit.json')
const ANALYSIS_FILE = argValue('--image-analysis')
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const UA = 'CopHub-Pill-Photo-Colombia-Audit/1.0 (+https://beta.cophub.app)'
const existing = fs.existsSync(OUT) ? readJson(OUT) : null

async function fetchJson(url, attempts = 3) {
  let last = ''
  for (let i = 0; i < attempts; i++) {
    try {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 30000)
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: ctrl.signal })
      clearTimeout(timer)
      if (!r.ok) { last = `http_${r.status}`; await new Promise((x) => setTimeout(x, 600 * (i + 1))); continue }
      return await r.json()
    } catch (e) { last = e?.message || 'network_error'; await new Promise((x) => setTimeout(x, 600 * (i + 1))) }
  }
  throw new Error(`fetch failed ${url}: ${last}`)
}

async function socrataAggregate(base, where, select, group, order, limit = 12) {
  const p = new URLSearchParams()
  if (where) p.set('$where', where)
  p.set('$select', select)
  if (group) p.set('$group', group)
  if (order) p.set('$order', order)
  p.set('$limit', String(limit))
  const j = await fetchJson(`${base}?${p.toString()}`)
  if (!Array.isArray(j)) throw new Error('unexpected Socrata response')
  return j
}

async function queryInvima() {
  const MED = 'https://www.datos.gov.co/resource/i7cb-raxc.json'
  const SUP = 'https://www.datos.gov.co/resource/uqkt-7tia.json'
  const out = {}
  out.acetaminophen = {
    ingredientRowsUnaccented: Number((await socrataAggregate(MED, "lower(principioactivo) like '%acetaminofen%'", 'count(*)', null, null, 1))[0]?.count || 0),
    ingredientRowsAccented: Number((await socrataAggregate(MED, "lower(principioactivo) like '%acetaminofén%'", 'count(*)', null, null, 1))[0]?.count || 0),
    tabletRows: Number((await socrataAggregate(MED, "lower(principioactivo) like '%acetaminofen%' AND lower(formafarmaceutica) like '%tableta%'", 'count(*)', null, null, 1))[0]?.count || 0),
    tabletStrengths: await socrataAggregate(MED, "lower(principioactivo) like '%acetaminofen%' AND lower(formafarmaceutica) like '%tableta%'", 'cantidad,unidadmedida,count(*)', 'cantidad,unidadmedida', 'count(*) desc', 8),
    sampleRegistrations: await socrataAggregate(MED, "lower(principioactivo) like '%acetaminofen%' AND lower(formafarmaceutica) like '%tableta%' AND cantidad='500'", 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto', 4),
  }
  out.esomeprazole = {
    ingredientRows: Number((await socrataAggregate(MED, "lower(principioactivo) like '%esomeprazol%'", 'count(*)', null, null, 1))[0]?.count || 0),
    oralForms: await socrataAggregate(MED, "lower(principioactivo) like '%esomeprazol%' AND lower(viaadministracion)='oral'", 'formafarmaceutica,cantidad,unidadmedida,count(*)', 'formafarmaceutica,cantidad,unidadmedida', 'count(*) desc', 10),
    sampleRegistrations: await socrataAggregate(MED, "lower(principioactivo) like '%esomeprazol%' AND lower(viaadministracion)='oral' AND lower(formafarmaceutica) like '%tableta%'", 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto', 4),
  }
  out.flunarizine = {
    ingredientRows: Number((await socrataAggregate(MED, "lower(principioactivo) like '%flunarizina%'", 'count(*)', null, null, 1))[0]?.count || 0),
    forms: await socrataAggregate(MED, "lower(principioactivo) like '%flunarizina%'", 'formafarmaceutica,cantidad,unidadmedida,count(*)', 'formafarmaceutica,cantidad,unidadmedida', 'count(*) desc', 10),
    sampleRegistrations: await socrataAggregate(MED, "lower(principioactivo) like '%flunarizina%'", 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto,titular,registrosanitario,estadoregistro,formafarmaceutica,cantidad,unidadmedida,nombrerol,tiporol', 'producto', 5),
  }
  out.collagen = {
    medicationRows: Number((await socrataAggregate(MED, "lower(principioactivo) like '%colageno%'", 'count(*)', null, null, 1))[0]?.count || 0),
    medicationSamples: await socrataAggregate(MED, "lower(principioactivo) like '%colageno%'", 'producto,titular,registrosanitario,estadoregistro,principioactivo,cantidad,unidadmedida,formafarmaceutica,nombrerol,tiporol', 'producto,titular,registrosanitario,estadoregistro,principioactivo,cantidad,unidadmedida,formafarmaceutica,nombrerol,tiporol', 'producto', 5),
    dietarySupplementRows: Number((await socrataAggregate(SUP, "lower(producto) like '%colageno%'", 'count(*)', null, null, 1))[0]?.count || 0),
    dietarySupplementSamples: await socrataAggregate(SUP, "lower(producto) like '%colageno%'", 'producto,marca,titular,registro_sanitario,estado_registro,forma_farmaceutica', 'producto,marca,titular,registro_sanitario,estado_registro,forma_farmaceutica', 'producto', 4),
  }
  out.bComplex = {
    atcRows: Number((await socrataAggregate(MED, "lower(descripcionatc) like '%complejo b%'", 'count(*)', null, null, 1))[0]?.count || 0),
    oralForms: await socrataAggregate(MED, "lower(descripcionatc) like '%complejo b%' AND lower(viaadministracion)='oral'", 'formafarmaceutica,count(*)', 'formafarmaceutica', 'count(*) desc', 8),
    sampleRegistrations: await socrataAggregate(MED, "lower(descripcionatc) like '%complejo b%' AND lower(viaadministracion)='oral' AND lower(formafarmaceutica) like '%tableta%'", 'producto,titular,registrosanitario,estadoregistro,principioactivo,cantidad,unidadmedida,formafarmaceutica,nombrerol,tiporol', 'producto,titular,registrosanitario,estadoregistro,principioactivo,cantidad,unidadmedida,formafarmaceutica,nombrerol,tiporol', 'producto', 4),
    dietarySupplementRows: Number((await socrataAggregate(SUP, "lower(producto) like '%complejo b%' OR lower(producto) like '%vitamina b%'", 'count(*)', null, null, 1))[0]?.count || 0),
  }
  return out
}

function crossReferenceUs() {
  const records = decodeIndex(readJson(path.join(ROOT, 'public/pill-identifier/search-index.json')))
  const catalog = readJson(path.join(ROOT, 'public/pill-identifier/photos/catalog.json'))
  const queue = readJson(path.join(ROOT, 'public/pill-identifier/photos/missing-queue.json'))
  const searchable = (r) => Boolean(r.imprint || ((r.colors?.length || 0) > 0 && (r.shapes?.length || 0) > 0))
  const us = records.filter(searchable)
  const covered = new Set([...catalog.photos.map((p) => p.productNdc), ...(catalog.associations || []).map((a) => a.productNdc)])
  const queueByNdc = new Map()
  for (const e of queue.entries || []) for (const n of e.ndcs || []) queueByNdc.set(n, e)
  const ingNames = (r) => (r.activeIngredients || []).map((i) => normalizeIngredientName(i.name))
  const hasIng = (r, re) => ingNames(r).some((n) => re.test(n))
  const isSingle = (r, re) => { const n = ingNames(r); return n.length === 1 && re.test(n[0]) }
  function summarize(label, list) {
    const uncovered = list.filter((r) => !covered.has(r.productNdc))
    const pri = { high: 0, medium: 0, normal: 0 }
    let inQueue = 0
    for (const r of uncovered) {
      const e = queueByNdc.get(r.productNdc)
      if (e) { inQueue++; if (pri[e.priority] != null) pri[e.priority]++ }
    }
    return {
      label, total: list.length, covered: list.length - uncovered.length, uncovered: uncovered.length,
      controlled: list.filter((r) => r.federalSchedule || r.kansasSchedule).length,
      queueUncovered: inQueue, queuePriorities: pri,
      samples: list.slice(0, 10).map((r) => ({
        ndc: r.productNdc, brand: r.brandName, generic: r.genericName, labeler: r.labelerName,
        strength: r.strength, form: r.dosageForm, imprint: r.imprint, colors: r.colors, shapes: r.shapes,
        sizeMm: r.sizeMm, score: r.scoreValue, covered: covered.has(r.productNdc),
        schedule: r.federalSchedule || r.kansasSchedule || null, queuePriority: queueByNdc.get(r.productNdc)?.priority || null,
      })),
    }
  }
  const candidateRecords = []
  const pushCandidates = (list, reason, group) => {
    for (const r of list) candidateRecords.push({
      productNdc: r.productNdc, brand: r.brandName, generic: r.genericName, labeler: r.labelerName,
      strength: r.strength, dosageForm: r.dosageForm, imprint: r.imprint, colors: r.colors, shapes: r.shapes,
      sizeMm: r.sizeMm, scoreValue: r.scoreValue, controlled: r.federalSchedule || r.kansasSchedule || null,
      alreadyCovered: covered.has(r.productNdc), queuePriority: queueByNdc.get(r.productNdc)?.priority || null,
      candidateGroup: group, reason,
    })
  }
  const acetAll = us.filter((r) => hasIng(r, /ACETAMINOPHEN|PARACETAMOL/))
  const acetSingle = acetAll.filter((r) => isSingle(r, /ACETAMINOPHEN|PARACETAMOL/))
  const acetSingleWhiteOval = acetSingle.filter((r) => /TABLET|CAPLET/.test(String(r.dosageForm || '').toUpperCase()) && colorsEquivalent(['WHITE'], r.colors) === true && shapesEquivalent(['OVAL'], r.shapes) === true)
  const acetScored = acetSingleWhiteOval.filter((r) => r.scoreValue === 2)

  const esoAll = us.filter((r) => hasIng(r, /ESOMEPRAZOLE/))
  const esoSingle = esoAll.filter((r) => isSingle(r, /ESOMEPRAZOLE/))
  const esoAppearance = esoSingle.filter((r) => /TABLET/.test(String(r.dosageForm || '').toUpperCase()) && shapesEquivalent(['OVAL'], r.shapes) === true && ['PINK', 'ORANGE', 'YELLOW', 'PEACH', 'TAN'].some((c) => colorsEquivalent([c], r.colors) === true))

  const flunarizine = us.filter((r) => hasIng(r, /FLUNARIZINE/))
  const collagen = us.filter((r) => hasIng(r, /COLLAGEN|GELATIN/))
  const bComplex = us.filter((r) => /B[\s-]*COMPLEX|VITAMIN B|B-?VITAMIN/i.test(`${r.brandName || ''} ${r.genericName || ''}`) || ingNames(r).filter((n) => /THIAMINE|RIBOFLAVIN|NIACIN|PYRIDOXINE|CYANOCOBALAMIN|FOLIC ACID|PANTOTHEN|BIOTIN/.test(n)).length >= 3)
  const bComplexYellowRound = bComplex.filter((r) => colorsEquivalent(['YELLOW'], r.colors) === true && shapesEquivalent(['ROUND'], r.shapes) === true)

  pushCandidates(acetScored, 'exact_imprint_strength_size_registration_and_us_equivalence_unverified', 'acetaminophen')
  pushCandidates(esoAppearance, 'exact_imprint_strength_release_mechanism_size_registration_and_us_equivalence_unverified', 'esomeprazole')
  pushCandidates(bComplexYellowRound, 'active_ingredient_mismatch_and_exact_imprint_strength_registration_and_us_equivalence_unverified', 'b_complex')

  const result = {
    dataset: { searchableRecords: us.length, totalRecords: records.length, existingCoveredRecords: covered.size, existingCoveragePct: catalog.stats.coveragePctOfSearchableRecords, existingApprovedPhotographs: catalog.photos.length, existingApprovedAssociations: (catalog.associations || []).length, existingApprovedPhotoReferences: catalog.stats.approvedPhotoReferences },
    acetaminophen: {
      anyIngredient: summarize('acetaminophen any searchable', acetAll),
      singleIngredient: summarize('single-ingredient acetaminophen', acetSingle),
      singleIngredientWhiteOvalTablet: summarize('single-ingredient acetaminophen white oval/capsule tablet', acetSingleWhiteOval),
      singleIngredientWhiteOvalScored: summarize('single-ingredient acetaminophen white oval scored', acetScored),
    },
    esomeprazole: {
      anyIngredient: summarize('esomeprazole searchable', esoAll),
      singleIngredient: summarize('single-ingredient esomeprazole', esoSingle),
      singleIngredientWarmOvalTablet: summarize('single-ingredient esomeprazole pink/orange/yellow oval/capsule tablet', esoAppearance),
    },
    flunarizine: { anyIngredient: summarize('flunarizine searchable', flunarizine) },
    collagen: { anyIngredient: summarize('collagen/gelatin searchable', collagen) },
    bComplex: {
      nameOrIngredients: summarize('B-complex/vitamin B name or >=3 B vitamins', bComplex),
      yellowRound: summarize('B-complex/vitamin B yellow round', bComplexYellowRound),
    },
    screening: {
      ingredientOrNameScreenedRecords: acetAll.length + esoAll.length + flunarizine.length + collagen.length + bComplex.length,
      appearanceScreenedCandidateRecords: candidateRecords.length,
      appearanceCandidateGroups: { acetaminophen: acetScored.length, esomeprazole: esoAppearance.length, b_complex: bComplexYellowRound.length, flunarizine: 0, collagen: 0 },
      appearanceCandidatesUncovered: candidateRecords.filter((r) => !r.alreadyCovered).length,
      appearanceCandidatesControlled: candidateRecords.filter((r) => r.controlled).length,
      appearanceCandidateQueuePriorities: candidateRecords.reduce((acc, r) => { if (!r.alreadyCovered) { const k = r.queuePriority || 'not_in_queue'; acc[k] = (acc[k] || 0) + 1 } return acc }, {}),
      verifiedProductMatches: 0,
      candidateRecords,
    },
  }
  return result
}

async function main() {
  let imageAnalysis = existing?.imageAnalysis || null
  if (ANALYSIS_FILE) imageAnalysis = readJson(path.resolve(ANALYSIS_FILE))
  if (!imageAnalysis) throw new Error('Provide --image-analysis=<analysis.json> on first run')
  let invima
  if (!SKIP_INVIMA) invima = await queryInvima()
  else invima = existing?.invima || null
  if (!invima) throw new Error('INVIMA data unavailable and no existing block to preserve')
  const us = crossReferenceUs()

  const products = [
    {
      id: 'colombia_acetaminofen',
      folder: 'Acetaminofén',
      spanishName: 'Acetaminofén',
      englishTranslation: 'Acetaminophen (paracetamol)',
      uspCategory: 'analgesic/antipyretic; non-controlled; OTC single-ingredient',
      observedAppearance: 'White oblong/oval tablet; scored tablet with circular emblem and short dash-like marks visible only in 20 white-background photos; gray-background frames are overexposed and show no transcribable imprint.',
      verification: {
        activeIngredients: 'folder label only; salt/combination not documented',
        strength: 'not provided and not legible',
        manufacturer: 'not provided; INVIMA lists multiple holders/manufacturers',
        manufacturingFacility: 'not provided; cannot tie to INVIMA nombrerol/tiporol',
        dosageForm: 'visually inferred coated/uncoated oval tablet; not documented',
        releaseMechanism: 'not documented (immediate vs extended release unknown)',
        exactImprint: 'not transcribable; circular emblem and short dashes are low-resolution and not an exact text match to any US imprint',
        color: 'white (visual only; gray-series overexposed)',
        shape: 'oval/oblong tablet (visual)',
        dimensions: 'unknown; no scale reference (pill approximately 27-72 px in 640x480 frames)',
        scoring: 'scored in white-background series; original series overexposed/unconfirmed',
        registrationAndEquivalence: 'no INVIMA registration/brand/strength in dataset; no documented US product equivalence',
      },
      rejectionReasons: ['missing_exact_imprint', 'missing_strength', 'missing_manufacturer_and_facility', 'missing_invima_registration_link', 'no_documented_us_product_equivalence', 'low_resolution_and_lighting_inconsistency', 'dimensions_unscaled'],
    },
    {
      id: 'colombia_colageno',
      folder: 'Colageno',
      spanishName: 'Colageno',
      englishTranslation: 'Collagen (dietary supplement)',
      uspCategory: 'dietary supplement; not a US FDA-approved drug product',
      observedAppearance: 'Tan/beige hard capsule with dark printed text crossing the shell (not reliably legible); gray-background frames appear overexposed white/yellow and do not preserve the tan color or print.',
      verification: {
        activeIngredients: 'folder label only (collagen); source/hydrolysis/peptide form and other ingredients not documented',
        strength: 'not provided and not legible',
        manufacturer: 'not provided',
        manufacturingFacility: 'not provided',
        dosageForm: 'visually inferred hard capsule; not documented',
        releaseMechanism: 'not applicable/not documented',
        exactImprint: 'partial printed text visible in white-background frames but not legible enough to transcribe',
        color: 'tan/beige in white-background series vs overexposed white/yellow in gray series (inconsistent)',
        shape: 'capsule (visual)',
        dimensions: 'unknown; no scale reference (pill approximately 32-94 px)',
        scoring: 'none observed; capsule shell seam visible',
        registrationAndEquivalence: 'no INVIMA registration/brand in dataset; INVIMA medication registry has 3 hydrolyzed-collagen powder rows; 254 dietary-supplement rows exist and are not identifiable to this capsule; no US equivalent',
      },
      rejectionReasons: ['missing_exact_imprint', 'missing_strength', 'missing_manufacturer_and_facility', 'missing_invima_registration_link', 'no_documented_us_product_equivalence', 'supplement_not_us_drug_catalog_match', 'color_inconsistent_between_sessions'],
    },
    {
      id: 'colombia_complejo_b',
      folder: 'Complejo_B',
      spanishName: 'Complejo B',
      englishTranslation: 'Vitamin B complex (dietary supplement)',
      uspCategory: 'dietary supplement/vitamin combination; not controlled',
      observedAppearance: 'Yellow round tablet with no visible imprint or score; tiny pill (~36 px median, 34-42 px) in 640x480 frames.',
      verification: {
        activeIngredients: 'folder label only; individual B vitamins and other ingredients not documented',
        strength: 'not provided',
        manufacturer: 'not provided',
        manufacturingFacility: 'not provided',
        dosageForm: 'visually inferred round tablet; not documented',
        releaseMechanism: 'not documented',
        exactImprint: 'no visible imprint in any inspected frame',
        color: 'yellow (visual only)',
        shape: 'round tablet (visual)',
        dimensions: 'unknown; no scale reference (pill 34-42 px)',
        scoring: 'not scored visible; no score line observed',
        registrationAndEquivalence: 'no INVIMA registration/brand in dataset; INVIMA has many B-complex registrations/supplements with multiple strengths and forms; no specific product linkage; no documented US equivalence',
      },
      rejectionReasons: ['missing_exact_imprint', 'missing_strength', 'missing_manufacturer_and_facility', 'missing_invima_registration_link', 'no_documented_us_product_equivalence', 'supplement_combination_composition_unknown'],
    },
    {
      id: 'colombia_esomeprazol',
      folder: 'Esomeprazol',
      spanishName: 'Esomeprazol',
      englishTranslation: 'Esomeprazole',
      uspCategory: 'proton-pump inhibitor; non-controlled',
      observedAppearance: 'Pale peach/orange oval tablet with no visible imprint or score; tiny pill (~27x28 px median, 19-37 px) in 640x480 frames.',
      verification: {
        activeIngredients: 'folder label only; esomeprazole salt (magnesium/sodium) not documented',
        strength: 'not provided (20 vs 40 mg unknown)',
        manufacturer: 'not provided; INVIMA lists many holders/manufacturers',
        manufacturingFacility: 'not provided; cannot tie to INVIMA nombrerol/tiporol',
        dosageForm: 'visually inferred oval tablet; not documented; US single-ingredient esomeprazole tablets are delayed-release',
        releaseMechanism: 'not documented; delayed/enteric release cannot be verified from image',
        exactImprint: 'no visible imprint in any inspected frame',
        color: 'pale peach/orange (visual only; lighting-dependent)',
        shape: 'oval tablet (visual)',
        dimensions: 'unknown; no scale reference (pill 19-37 px)',
        scoring: 'no score visible',
        registrationAndEquivalence: 'no INVIMA registration/brand/strength in dataset; INVIMA oral forms include 20/40 mg capsules and delayed-release tablets; no documented US equivalence',
      },
      rejectionReasons: ['missing_exact_imprint', 'missing_strength', 'missing_release_mechanism', 'missing_manufacturer_and_facility', 'missing_invima_registration_link', 'no_documented_us_product_equivalence', 'very_low_pill_resolution'],
    },
    {
      id: 'colombia_flunarizina',
      folder: 'Flunarizina',
      spanishName: 'Flunarizina',
      englishTranslation: 'Flunarizine',
      uspCategory: 'calcium-channel blocker (antivertigo/migraine); non-controlled; not FDA-approved in the US',
      observedAppearance: 'Red/pale-gray capsule in gray-background frames; black/red capsule in white-background multi-pill frames; white areas inside red half appear to be capsule contents/reflections rather than confirmed printed text.',
      verification: {
        activeIngredients: 'folder label only; flunarizine hydrochloride/dichloride salt not documented',
        strength: 'not provided (5 vs 10 mg unknown)',
        manufacturer: 'not provided; INVIMA lists multiple holders/manufacturers',
        manufacturingFacility: 'not provided; cannot tie to INVIMA nombrerol/tiporol',
        dosageForm: 'visually inferred hard capsule; INVIMA has 5 mg hard capsules (6 rows) and 5/10 mg tablets',
        releaseMechanism: 'not documented',
        exactImprint: 'no transcribable imprint confirmed',
        color: 'red with pale-gray/black half depending on lighting/session (inconsistent)',
        shape: 'capsule (visual)',
        dimensions: 'unknown; no scale reference (pill approximately 20-80 px; one background-mask artifact 341x154 px)',
        scoring: 'not scored',
        registrationAndEquivalence: 'no INVIMA registration/brand/strength in dataset; INVIMA has 41 flunarizine rows (tablets 5/10 mg; hard capsules 5 mg); US Pill Identifier has 0 flunarizine records',
      },
      rejectionReasons: ['missing_exact_imprint', 'missing_strength', 'missing_manufacturer_and_facility', 'missing_invima_registration_link', 'no_us_product_exists_in_searchable_dataset', 'color_inconsistent_between_sessions', 'background_mask_outlier_in_one_frame'],
    },
  ]

  const appearanceCandidates = us.screening.candidateRecords
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    status: 'audit_complete_zero_approved',
    source: {
      dataset: 'Generic Colombian Pharmaceutical Pills',
      creator: 'Selene Niño Pan',
      doi: '10.5281/zenodo.18176706',
      doiUrl: 'https://doi.org/10.5281/zenodo.18176706',
      zenodoApi: 'https://zenodo.org/api/records/18176706',
      nlmCatalog: 'https://datasetcatalog.nlm.nih.gov/dataset?q=0001943412',
      publicationDate: '2026-01-07',
      license: {
        id: 'CC-BY-4.0',
        name: 'Creative Commons Attribution 4.0 International',
        url: 'https://creativecommons.org/licenses/by/4.0/',
        legalCodeUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode.en',
        verifiedFrom: ['Zenodo API record 18176706 metadata.license.id=cc-by-4.0', 'Zenodo record page metadata Creative Commons Attribution 4.0 International', 'Creative Commons legal code'],
        commercialReuseAllowed: true,
        attributionRequired: true,
        attributionFields: ['creator', 'copyright notice (if supplied)', 'license notice and link', 'disclaimer notice', 'modification indication'],
        shareAlikeRequired: false,
        endorsementRestriction: true,
        verified: true,
      },
      citationRequested: 'S. Niño, C. C. Lara, S. Garavito, and J. A. Chaparro. "Generic Colombian Pharmaceutical Pills: Detection and Classification using Edge AI". 2025.',
      archive: {
        filename: 'dataset_edgeIa_medDetection.zip',
        bytes: 247004297,
        publishedMd5: 'deefc321b425bb2ce200ff9447205116',
        downloadedMd5: 'deefc321b425bb2ce200ff9447205116',
        checksumVerified: true,
        individualRemoteImageUrls: false,
        zenodoIiiFManifestCanvasCount: 0,
        note: 'Zenodo exposes one ZIP archive URL and an empty IIIF canvas sequence; individual images inside the ZIP have no stable per-image remote URLs.',
      },
      attributionForAnyFutureReuse: {
        creditLine: 'Selene Niño Pan — Generic Colombian Pharmaceutical Pills (Zenodo, DOI 10.5281/zenodo.18176706), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Citation requested: S. Niño, C. C. Lara, S. Garavito, and J. A. Chaparro, "Generic Colombian Pharmaceutical Pills: Detection and Classification using Edge AI", 2025.',
        modificationsDisclosure: 'No source photographs are hosted, resized, cropped, or redistributed by CopHub. CopHub performed local non-destructive quality/inventory analysis only; no dataset image files were committed or stored.',
        hostedInCopHub: false,
      },
    },
    translations: {
      Acetaminofén: 'Acetaminophen (paracetamol)',
      Colageno: 'Collagen (dietary supplement)',
      Complejo_B: 'Vitamin B complex (dietary supplement)',
      Esomeprazol: 'Esomeprazole',
      Flunarizina: 'Flunarizine',
      varias: 'Various/mixed pills (all five same product appearances)',
      varias_pastas_fondo_blanco: 'Various pills on white background',
      varias_sinFondo: 'Various pills, background removed',
      Toma_1_to_5: 'Photo session/take 1-5',
      sinFondo: 'Background removed duplicate variant',
      foto: 'Photo',
      CITE: 'Citation/attribution notice PDF (one page)',
      note: 'No other metadata, CSV, JSON, license, or README files are present in the archive; folder/file names and CITE.pdf are the only supplied metadata.',
    },
    imageAnalysis,
    distinctMedications: {
      count: 5,
      names: ['Acetaminophen (Acetaminofén)', 'Collagen (Colageno)', 'Vitamin B complex (Complejo B)', 'Esomeprazole (Esomeprazol)', 'Flunarizine (Flunarizina)'],
      categories: { drugSubstances: 3, dietarySupplements: 2 },
      multiPillContainsSameFiveAppearances: true,
    },
    verificationMatrix: products,
    invima: {
      retrievedAt: new Date().toISOString(),
      sources: {
        currentMedications: 'https://www.datos.gov.co/resource/i7cb-raxc.json (CÓDIGO ÚNICO DE MEDICAMENTOS VIGENTES, INVIMA; data updated 2026-11-16)',
        dietarySupplements: 'https://www.datos.gov.co/resource/uqkt-7tia.json (REGISTROS SANITARIOS DE SUPLEMENTOS DIETARIOS, INVIMA; data updated 2026-05-18)',
        publicConsultation: 'https://consultaregistro.invima.gov.co/ConsultasCapcha/consultas/consreg_encabcum.jsp',
      },
      summary: invima,
      conclusion: 'INVIMA open data confirms multiple current registered products for each ingredient class, including matching dosage forms (flunarizine 5 mg hard capsules; esomeprazole 20/40 mg delayed-release oral forms; acetaminophen 500 mg tablets; B-complex tablets; collagen supplements). Because the dataset supplies no brand, registration number, strength, manufacturer, facility, or exact imprint, no photographed product can be tied to a specific INVIMA registration. No equivalence to a US product is documented.',
    },
    usCrossReference: us,
    hostingEvaluation: {
      individualRemoteImageUrlsAvailable: false,
      evaluatedOptions: [
        { option: 'Zenodo IIIF/individual file URLs', free: true, selected: false, reason: 'Record exposes one 247 MB ZIP; IIIF manifest contains zero canvases; no stable per-image URL.' },
        { option: 'GitHub public repository/releases mirror', free: true, selected: false, reason: 'Feasible technically (existing NLM mirror pattern) but creates permanent CopHub-controlled photograph storage and large binary repository burden; requires owner approval and was not done.' },
        { option: 'Cloudflare R2/Pages', free: true, selected: false, reason: 'Existing infrastructure has free-tier limits; storing photographs would be permanent CopHub storage and could create recurring overage costs; requires owner approval and was not done.' },
        { option: 'Wikimedia Commons', free: true, selected: false, reason: 'CC BY 4.0 is compatible, but uploads require an account, notability/project-scope review, and permanent third-party hosting; no photographs approved for integration, so no upload initiated.' },
        { option: 'Internet Archive', free: true, selected: false, reason: 'Free public hosting with CC BY 4.0 attribution is possible but requires account/organization upload, permanent third-party copy, and owner approval; not needed while 0 photographs are verified.' },
      ],
      selectedHosting: null,
      photoFilesStoredInCopHub: 0,
      recurringCostUsd: 0,
      requiresOwnerApprovalBeforeAnyHosting: true,
    },
    funnel: {
      totalImagesDownloaded: imageAnalysis.imageCount,
      archiveFilesIncludingPdf: imageAnalysis.totalFiles,
      distinctMedicationsRepresented: 5,
      originalSinglePillJpgFiles: imageAnalysis.categoryCounts.singleGrayOriginalJpg,
      decodableOriginalSinglePillJpgFiles: 4974,
      cleanUnclippedPairedSinglePillFrames: 4938,
      singleProductWhiteBackgroundJpgFiles: imageAnalysis.categoryCounts.singleWhiteBackgroundJpg,
      originalUsablePhotographs: 0,
      backgroundRemovedDuplicateFiles: imageAnalysis.duplicates.backgroundRemovedFiles,
      exactRedundantDuplicateFiles: imageAnalysis.duplicates.exactRedundantValidFiles,
      multiPillPhotographFiles: imageAnalysis.categoryCounts.multiPillTotal,
      corruptOrInvalidImageFiles: imageAnalysis.integrity.invalidImages,
      usMedicationCandidatesIngredientScreened: us.screening.ingredientOrNameScreenedRecords,
      usAppearanceCandidateRecords: us.screening.appearanceScreenedCandidateRecords,
      appearanceCandidateBreakdown: us.screening.appearanceCandidateGroups,
      verifiedProductMatches: 0,
      rejectedOrQuarantinedProductGroups: products.length,
      rejectedOrQuarantinedAppearanceCandidates: appearanceCandidates.length,
      additionalUniquePhotographs: 0,
      additionalCoveredMedicationRecords: 0,
      existingApprovedPhotographs: us.dataset.existingApprovedPhotographs,
      existingVerifiedAssociations: us.dataset.existingApprovedAssociations,
      existingApprovedPhotoReferences: us.dataset.existingApprovedPhotoReferences,
      updatedPhotographCoveragePct: us.dataset.existingCoveragePct,
      controlledSubstanceCoverageImprovement: 0,
      photoFilesStored: 0,
      recurringCostUsd: 0,
    },
    quarantinedCandidates: products.map((p) => ({
      id: p.id, folder: p.folder, spanishName: p.spanishName, englishTranslation: p.englishTranslation,
      observedAppearance: p.observedAppearance, rejectionReasons: p.rejectionReasons, verification: p.verification,
      approved: false, representsUsRecord: null,
    })),
    rejectedAppearanceCandidates: appearanceCandidates,
    remainingLimitations: [
      'No readable exact imprint, strength, manufacturer/facility, INVIMA registration number or US-equivalence document is present in the dataset.',
      'Only 5 generic product labels are represented; the 10,261 images are mostly repeated video frames and background-removed duplicates rather than 10,000 distinct medications.',
      'Original archive gives no individual stable image URLs; any future hosting of verified photos would require explicit owner approval and a permanent-hosting decision.',
      'Physical-device and clinical verification are out of scope; pill photographs are visual reference only and cannot establish chemical composition.',
    ],
    notes: [
      'Dataset downloaded in full (247,004,297 bytes; published MD5 matched) to a temporary local research directory and not committed to the repository.',
      'Every archive directory, filename, image file and CITE.pdf was inventoried; 21 corrupt/zero-byte images, 4,977 background-removed duplicate files, 263 multi-pill files and 6 redundant exact-duplicate pairs were identified.',
      'Licensing is CC BY 4.0 (commercial reuse allowed with attribution, link to license, modification disclosure and no endorsement implication); attribution is recorded in provider registry and this report even though no photographs are hosted.',
      'Strict matching was not lowered: 0 Colombian photographs were approved; all existing 6,235 photograph references and 12.9618% coverage remain unchanged.',
    ],
  }

  console.log(JSON.stringify({ funnel: report.funnel, invimaCounts: {
    acetaminophenRows: invima.acetaminophen.ingredientRowsUnaccented + invima.acetaminophen.ingredientRowsAccented,
    esomeprazoleRows: invima.esomeprazole.ingredientRows,
    flunarizineRows: invima.flunarizine.ingredientRows,
    collagenMedicationRows: invima.collagen.medicationRows,
    collagenSupplementRows: invima.collagen.dietarySupplementRows,
    bComplexAtcRows: invima.bComplex.atcRows,
    bComplexSupplementRows: invima.bComplex.dietarySupplementRows,
  } }, null, 2))
  if (APPLY) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + '\n')
    console.log(`Wrote ${path.relative(ROOT, OUT)}`)
  } else console.log('Dry run only (pass --apply to write report).')
}

main().catch((err) => { console.error('COLOMBIA AUDIT FAILED:', err); process.exitCode = 1 })
