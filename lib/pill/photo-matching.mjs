// Deterministic, documented matching rules for pill photographs.
// Shared by discovery scripts, catalog maintenance and the runtime resolver.
//
// Design goals:
//  - Product NDC (after documented 10/11-digit and leading-zero normalization)
//    is the anchor. No name-only or ingredient-only associations are allowed.
//  - Optional fields missing from either side do not by themselves reject a
//    reliably anchored match; any available conflicting characteristic does.
//  - Tolerances are explicit and bounded. They are intentionally small so a
//    different strength, color, shape, score, release mechanism or ingredient
//    remains a rejection.
//
// Confidence categories:
//  verified_product_association            exact normalized NDC, no conflicts,
//                                          >=2 independent characteristics match
//  verified_historical_product_association same, for a record already marked
//                                          historical in the published dataset
//  ambiguous_requiring_review               NDC matches but fewer than 2
//                                          characteristics are comparable
//  rejected                                 NDC mismatch or any characteristic conflict

export const PHOTO_MATCH_VERSION = '2.0.0'

export const PHOTO_MATCH_TOLERANCES = Object.freeze({
  // Whole-millimetre SPL measurements are reported as integers; allow only
  // 0.5 mm for rounding to the nearest millimetre, not a visible 1 mm shift.
  sizeMm: 0.5,
  ndc: '10/11-digit package input, 4-4-2 / 5-3-2 / 5-4-1 formats, leading zeros normalized per segment; package segment ignored for product matching',
  imprint: 'case/punctuation/whitespace ignored via alphanumeric compact equality; front/reverse ordering allowed by exact punctuation-delimited token multiset; token repetition is preserved; NO edit-distance, substitution, insertion or deletion tolerance; NO lookalike-character folding (O/0, I/1, B/8, S/5 remain distinct); MG/MCG tokens are NOT dropped',
  colors: 'case/punctuation/order ignored; duplicate entries collapsed; GRAY=GREY; OTHER/NONE treated as unspecified, not as a conflicting color; otherwise the known color sets must match exactly',
  shapes: 'case/punctuation/order ignored; duplicate entries collapsed; CAPSULE and OVAL/oblong treated as equivalent; PENTAGON/HEXAGON/OCTAGON parenthetical side counts ignored; SEMI-CIRCLE=SEMICIRCLE; OTHER/NONE unspecified; otherwise shape sets must match exactly',
  scoring: 'exact numeric match when both records publish a score value (null/missing is not treated as 0)',
  strength: 'active ingredient names are upper-cased, whitespace/hyphen normalized, hydrate/solvate forms and known synonyms stripped (HYDROXYUREA=HYDROXYCARBAMIDE, HYDROXYZINE HYDROCHLORIDE=DIHYDROCHLORIDE, THYROID PORCINE=SUS SCROFA THYROID); numeric strength converted to mg for MG/MCG/G; every current active ingredient must appear in the archived active list with the same normalized ingredient and strength; extra archived segments are allowed because some NLM Pillbox rows include inactive ingredients in the strength column',
  dosageForm: 'base form (TABLET/CAPSULE) must match. Archived SPL code release/functional modifiers must match when present; a less-specific archived code (for example C42998 TABLET) does not reject a current TABLET, EXTENDED RELEASE record. If both sides specify conflicting release or functional modifiers, reject.',
  imageSourceFields: 'NLM image-specific correction fields (pillbox_imprint, pillbox_color_text, pillbox_shape_text, pillbox_size, pillbox_score) are used when present because the official Pillbox data dictionary defines them as the values NLM observed/corrected from the image; otherwise the SPL label fields are used.',
})

export const PHOTO_MATCH_METHOD = 'ndc_normalized_plus_imprint_color_shape_size_score_strength_dosage_form_v2'

function stripLeadingZeros(value) {
  const s = String(value ?? '').trim()
  if (!/^\d+$/.test(s)) return ''
  return s.replace(/^0+/, '') || '0'
}

function addKey(set, a, b) {
  if (!a || !b || !/^\d+$/.test(a) || !/^\d+$/.test(b)) return
  const na = stripLeadingZeros(a)
  const nb = stripLeadingZeros(b)
  if (na && nb) set.add(`${na}-${nb}`)
}

/**
 * Return every plausible normalized product key for an NDC input.
 * Accepts product NDCs (4-4 / 5-3 / 5-4), package NDCs (3 segments),
 * and separator-free 8, 9, 10 or 11 digit forms.
 */
export function productNdcCandidates(input) {
  const raw = String(input ?? '').trim()
  if (!raw) return []
  const keys = new Set()
  const parts = raw.split('-').map((x) => x.trim())
  if (parts.length >= 2 && parts.every((x) => /^\d+$/.test(x))) {
    // Package NDC: product is the first two segments.
    addKey(keys, parts[0], parts[1])
    return [...keys]
  }
  if (parts.length !== 1 || !/^\d+$/.test(raw)) return []
  const d = raw
  if (d.length === 8) {
    addKey(keys, d.slice(0, 4), d.slice(4))
    addKey(keys, d.slice(0, 5), d.slice(5))
  } else if (d.length === 9) {
    addKey(keys, d.slice(0, 5), d.slice(5))
  } else if (d.length === 10) {
    addKey(keys, d.slice(0, 4), d.slice(4, 8))
    addKey(keys, d.slice(0, 5), d.slice(5, 8))
  } else if (d.length === 11) {
    addKey(keys, d.slice(0, 5), d.slice(5, 9))
  }
  return [...keys]
}

/** Primary normalized product key; two-part product NDCs are unambiguous. */
export function normalizeProductNdc(input) {
  const candidates = productNdcCandidates(input)
  if (!candidates.length) return null
  const raw = String(input ?? '').trim()
  const parts = raw.split('-')
  if (parts.length >= 2 && parts.every((x) => /^\d+$/.test(x))) return candidates[0]
  if (raw.length === 8) return candidates[0]
  if (raw.length === 9) return candidates[0]
  if (raw.length === 10) return candidates[0]
  if (raw.length === 11) return candidates[0]
  return candidates[0]
}

export function ndcMatches(a, b) {
  const ca = productNdcCandidates(a)
  const cb = productNdcCandidates(b)
  if (!ca.length || !cb.length) return false
  const set = new Set(cb)
  return ca.some((k) => set.has(k))
}

function toStringList(value) {
  if (Array.isArray(value)) return value.map((x) => String(x ?? '').trim()).filter(Boolean)
  if (value == null) return []
  return String(value).split(/[;,+]/).map((x) => x.trim()).filter(Boolean)
}

function imprintTokens(value) {
  const raw = String(value ?? '').toUpperCase()
  return raw.split(/[^A-Z0-9]+/).filter(Boolean)
}

function imprintCompact(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '')
}

export function normalizeImprint(value) {
  const tokens = imprintTokens(value)
  if (!tokens.length) return ''
  return [...tokens].sort().join('|')
}

export function imprintsEquivalent(a, b) {
  if (!String(a ?? '').trim() || !String(b ?? '').trim()) return null
  // Harmless case/punctuation/whitespace differences only.
  if (imprintCompact(a) === imprintCompact(b)) return true
  // Front/reverse side ordering: exact token multiset, preserving duplicates
  // and every alphanumeric character (no typo or lookalike tolerance).
  const ta = imprintTokens(a).sort()
  const tb = imprintTokens(b).sort()
  if (!ta.length || !tb.length) return null
  return ta.length === tb.length && ta.every((token, i) => token === tb[i])
}

const COLOR_ALIASES = new Map([['GRAY', 'GREY'], ['GREY', 'GREY']])
const UNSPECIFIED_VALUES = new Set(['OTHER', 'NONE', 'UNKNOWN', ''])

export function normalizeColors(value) {
  return [...new Set(toStringList(value)
    .map((x) => x.toUpperCase().replace(/\s+/g, ' ').trim())
    .map((x) => COLOR_ALIASES.get(x) || x)
    .filter((x) => !UNSPECIFIED_VALUES.has(x)))].sort()
}

function hasUnspecified(value) {
  return toStringList(value).some((x) => UNSPECIFIED_VALUES.has(x.toUpperCase().trim()))
}

export function colorsEquivalent(source, target) {
  const a = normalizeColors(source)
  const b = normalizeColors(target)
  if (!a.length) return null
  if (hasUnspecified(target)) return true
  if (!b.length) return null
  if (a.length !== b.length) return false
  return a.every((x, i) => x === b[i])
}

const SHAPE_ALIASES = new Map([
  ['PENTAGON (5 SIDED)', 'PENTAGON'], ['PENTAGON', 'PENTAGON'],
  ['HEXAGON (6 SIDED)', 'HEXAGON'], ['HEXAGON', 'HEXAGON'],
  ['OCTAGON (8 SIDED)', 'OCTAGON'], ['OCTAGON', 'OCTAGON'],
  ['SEMI-CIRCLE', 'SEMICIRCLE'], ['SEMICIRCLE', 'SEMICIRCLE'],
  ['CAPSULE', 'OVAL'], ['OVAL', 'OVAL'], ['OBLONG', 'OVAL'],
])

export function normalizeShapes(value) {
  return [...new Set(toStringList(value)
    .map((x) => x.toUpperCase().replace(/\s+/g, ' ').trim())
    .map((x) => SHAPE_ALIASES.get(x) || x)
    .filter((x) => !UNSPECIFIED_VALUES.has(x)))].sort()
}

export function shapesEquivalent(source, target) {
  const a = normalizeShapes(source)
  const b = normalizeShapes(target)
  if (!a.length) return null
  if (hasUnspecified(target)) return true
  if (!b.length) return null
  if (a.length !== b.length) return false
  return a.every((x, i) => x === b[i])
}

// SPL dosage-form codes present in the NLM Pillbox 2020 archive (NLM source rows).
// Signature = [base form, release modifier, functional/special modifier].
const DOSAGE_FORM_CODES = new Map([
  ['C42998', ['TABLET', '', '']],
  ['C25158', ['CAPSULE', '', '']],
  ['C42916', ['CAPSULE', 'ER', '']],
  ['C42931', ['TABLET', '', '']],
  ['C42902', ['CAPSULE', 'DR', '']],
  ['C42905', ['TABLET', 'DR', '']],
  ['C42927', ['TABLET', 'ER', '']],
  ['C42930', ['TABLET', 'ER', '']],
  ['C42954', ['CAPSULE', '', 'LIQUIDFILLED']],
  ['C42999', ['TABLET', '', 'ODT']],
  ['C42893', ['TABLET', '', 'CHEW']],
  ['C42897', ['TABLET', '', '']],
  ['C42936', ['CAPSULE', '', '']],
  ['C42896', ['CAPSULE', '', 'PELLETS']],
  ['C42992', ['TABLET', '', '']],
  ['C42904', ['CAPSULE', 'DR', 'PELLETS']],
  ['C42963', ['TABLET', 'ER', 'MULTILAYER']],
  ['C42985', ['TABLET', '', 'SOLUBLE']],
  ['C61006', ['TABLET', 'DR', 'ODT']],
  // Codes seen in source metadata but not in the matched sample; their base
  // form is still unambiguous and they may match current records later.
  ['C61005', ['CAPSULE', '', '']],
  ['C42917', ['TABLET', '', '']],
])

export function dosageFormSignature({ code, text } = {}) {
  const c = String(code ?? '').toUpperCase().trim()
  if (c && DOSAGE_FORM_CODES.has(c)) return DOSAGE_FORM_CODES.get(c)
  const t = String(text ?? '').toUpperCase().trim()
  if (!t) return ['', '', '']
  const base = t.includes('CAPSULE') ? 'CAPSULE' : t.includes('TABLET') ? 'TABLET' : t.includes('CAPLET') ? 'TABLET' : t.includes('PILL') ? 'TABLET' : ''
  const release = t.includes('EXTENDED RELEASE') || /\bER\b/.test(t) ? 'ER' : t.includes('DELAYED RELEASE') || /\bDR\b/.test(t) ? 'DR' : ''
  let special = ''
  if (/ORALLY DISINTEGRATING|\bODT\b/.test(t)) special = 'ODT'
  else if (t.includes('CHEWABLE')) special = 'CHEW'
  else if (t.includes('SOLUBLE')) special = 'SOLUBLE'
  else if (t.includes('LIQUID FILLED')) special = 'LIQUIDFILLED'
  else if (t.includes('COATED PELLETS') || t.includes('DELAYED RELEASE PELLETS')) special = 'PELLETS'
  else if (t.includes('MULTILAYER')) special = 'MULTILAYER'
  return [base, release, special]
}

export function dosageFormsEquivalent(source, target) {
  const a = dosageFormSignature({ code: source?.code, text: source?.text })
  const b = dosageFormSignature({ code: target?.code, text: target?.text })
  if (!a[0] || !b[0]) return null
  if (a[0] !== b[0]) return false
  if (a[1] && a[1] !== b[1]) return false
  if (a[2] && a[2] !== b[2]) return false
  return true
}

const INGREDIENT_ALIASES = new Map([
  ['HYDROXYUREA', 'HYDROXYCARBAMIDE'],
  ['HYDROXYCARBAMIDE', 'HYDROXYCARBAMIDE'],
  ['HYDROXYZINE HYDROCHLORIDE', 'HYDROXYZINE HYDROCHLORIDE'],
  ['HYDROXYZINE DIHYDROCHLORIDE', 'HYDROXYZINE HYDROCHLORIDE'],
  ['THYROID PORCINE', 'SUS SCROFA THYROID'],
  ['THYROID, PORCINE', 'SUS SCROFA THYROID'],
  ['SUS SCROFA THYROID', 'SUS SCROFA THYROID'],
])

export function normalizeIngredientName(value) {
  let s = String(value ?? '').toUpperCase().replace(/[-\s]+/g, ' ').trim()
  s = s
    .replace(/\bHEMI\s*PENTAHYDRATE\b/g, '')
    .replace(/\bHEMI\s*HYDRATE\b/g, '')
    .replace(/\b(?:ANHYDROUS|MONOHYDRATE|DIHYDRATE|TRIHYDRATE|PENTAHYDRATE|HYDRATE)\b/g, '')
    .replace(/\bPROPYLENE GLYCOL SOLVATE\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const key = s.replace(/,/g, '').replace(/\s+/g, ' ').trim()
  if (INGREDIENT_ALIASES.has(key)) s = INGREDIENT_ALIASES.get(key)
  return s.replace(/,/g, '').replace(/\s+/g, ' ').trim()
}

function normalizeUnit(unit) {
  const u = String(unit ?? '').toUpperCase().replace(/[\[\]]/g, '').trim()
  if (u === 'UG' || u === 'µG' || u === 'MCG') return 'MG'
  if (u === 'G') return 'MG'
  if (u === 'IU' || u === 'I.U.' || u === 'I U') return 'IU'
  if (u === 'UNITS' || u === 'UNIT') return 'UNIT'
  return u
}

function normalizeStrengthValue(number, unit) {
  let n = Number(number)
  let u = normalizeUnit(unit)
  if (!Number.isFinite(n)) return null
  if (String(unit ?? '').toUpperCase().replace(/[\[\]]/g, '').trim() === 'MCG' || String(unit ?? '').toUpperCase().replace(/[\[\]]/g, '').trim() === 'UG' || String(unit ?? '').toUpperCase().replace(/[\[\]]/g, '').trim() === 'µG') n = n / 1000
  else if (String(unit ?? '').toUpperCase().replace(/[\[\]]/g, '').trim() === 'G') n = n * 1000
  return [Number(n.toFixed(6)), u]
}

/** Parse Pillbox `spl_strength` ("NAME 20 mg;NAME2 5 mg;") into active pairs. */
export function parseArchivedStrengthList(value) {
  if (Array.isArray(value)) return value.map((x) => normalizeStrengthPair(x?.name, x?.value ?? x?.number ?? x?.strength)).filter(Boolean)
  const out = []
  for (const segment of String(value ?? '').split(/[;+]/)) {
    const text = segment.trim()
    if (!text) continue
    const m = text.match(/^(.+?)\s+([\d.]+)\s*\[?(MG|MCG|UG|µG|G|ML|%|MEQ|UNITS?|IU)\]?(?:\s*\/.*)?$/i)
    if (!m) continue
    const pair = normalizeStrengthPair(m[1], m[2], m[3])
    if (pair) out.push(pair)
  }
  return out
}

function normalizeStrengthPair(name, number, unit) {
  const n = normalizeIngredientName(name)
  const parsed = normalizeStrengthValue(number, unit)
  if (!n || !parsed) return null
  return { name: n, value: parsed[0], unit: parsed[1] }
}

/** Parse current openFDA activeIngredients or the same shape from a snapshot. */
export function parseCurrentStrengthList(activeIngredients) {
  if (!Array.isArray(activeIngredients)) return []
  const out = []
  for (const ingredient of activeIngredients) {
    const strength = String(ingredient?.strength ?? '')
    const m = strength.match(/([\d.]+)\s*(MG|MCG|UG|µG|G|ML|%|MEQ|UNITS?|IU)\b/i)
    if (!m) continue
    const pair = normalizeStrengthPair(ingredient?.name, m[1], m[2])
    if (pair) out.push(pair)
  }
  return out
}

function strengthKey(pair) {
  return `${pair.name}|${pair.value}|${pair.unit}`
}

export function strengthsEquivalent(source, target) {
  let sourceList = []
  let targetList = []
  if (typeof source === 'string') sourceList = parseArchivedStrengthList(source)
  else if (Array.isArray(source) && source.length && source[0] && typeof source[0] === 'object' && ('value' in source[0] || 'number' in source[0])) sourceList = source.map((x) => normalizeStrengthPair(x.name, x.value ?? x.number, x.unit)).filter(Boolean)
  else if (Array.isArray(source) && source.length && typeof source[0] === 'string') sourceList = parseArchivedStrengthList(source.join(';'))
  else if (Array.isArray(source)) sourceList = parseCurrentStrengthList(source)
  if (typeof target === 'string') targetList = parseArchivedStrengthList(target)
  else targetList = parseCurrentStrengthList(target)
  if (!sourceList.length || !targetList.length) return null
  const sourceKeys = new Set(sourceList.map(strengthKey))
  return targetList.every((pair) => sourceKeys.has(strengthKey(pair)))
}

/** Build a source snapshot from a Pillbox archive row. */
export function snapshotFromPillboxRow(row) {
  return {
    productNdc: row?.product_code ?? '',
    // Official data dictionary: pillbox_* fields are image-specific NLM
    // observations/corrections made when the SPL label differs from the image.
    // Prefer them over the label's SPL values when present.
    imprint: row?.pillbox_imprint || row?.splimprint || '',
    colors: row?.pillbox_color_text || row?.splcolor_text || '',
    shapes: row?.pillbox_shape_text || row?.splshape_text || '',
    sizeMm: row?.pillbox_size != null && row?.pillbox_size !== '' ? Number(row.pillbox_size) : row?.splsize != null && row?.splsize !== '' ? Number(row.splsize) : null,
    scoreValue: row?.pillbox_score != null && row?.pillbox_score !== '' ? Number(row.pillbox_score) : row?.splscore != null && row?.splscore !== '' ? Number(row.splscore) : null,
    strength: row?.spl_strength ?? '',
    activeIngredients: parseArchivedStrengthList(row?.spl_strength),
    dosageFormCode: row?.dosage_form ?? '',
    dosageForm: '',
  }
}

/** Build a target snapshot from a current CopHub record (or the expected block of a catalog photo). */
export function snapshotFromRecord(record) {
  return {
    productNdc: record?.productNdc ?? '',
    imprint: record?.imprint ?? record?.imprintCompact ?? '',
    colors: Array.isArray(record?.colors) ? record.colors : [],
    shapes: Array.isArray(record?.shapes) ? record.shapes : [],
    sizeMm: record?.sizeMm ?? null,
    scoreValue: record?.scoreValue ?? null,
    strength: record?.strength ?? '',
    activeIngredients: Array.isArray(record?.activeIngredients) ? record.activeIngredients : [],
    dosageForm: record?.dosageForm ?? '',
    historical: record?.historical === true,
  }
}

function fieldResult(status, detail) {
  return detail === undefined ? { status } : { status, detail }
}

/**
 * Compare a source snapshot (archived photo metadata) to a current record
 * snapshot. Returns field-level evidence and a confidence category.
 */
export function evaluatePhotoAssociation({ source, target, requireNdc = true } = {}) {
  const src = source || {}
  const tgt = target || {}
  const fields = {}
  const reasons = []
  let matchedFields = 0
  let conflicts = 0

  if (requireNdc) {
    if (!String(src.productNdc ?? '').trim() || !String(tgt.productNdc ?? '').trim()) {
      fields.ndc = fieldResult('missing')
      reasons.push('ndc_missing')
    } else if (!ndcMatches(src.productNdc, tgt.productNdc)) {
      fields.ndc = fieldResult('mismatch', { source: src.productNdc, target: tgt.productNdc })
      reasons.push('ndc_mismatch')
      conflicts++
    } else {
      fields.ndc = fieldResult('match')
      matchedFields++
    }
  }

  const imprint = imprintsEquivalent(src.imprint, tgt.imprint)
  if (imprint === null) fields.imprint = fieldResult('missing')
  else if (imprint) { fields.imprint = fieldResult('match'); matchedFields++ }
  else { fields.imprint = fieldResult('mismatch', { source: src.imprint, target: tgt.imprint }); reasons.push('imprint_mismatch'); conflicts++ }

  const colors = colorsEquivalent(src.colors, tgt.colors)
  if (colors === null) fields.colors = fieldResult('missing')
  else if (colors) { fields.colors = fieldResult('match'); matchedFields++ }
  else { fields.colors = fieldResult('mismatch', { source: src.colors, target: tgt.colors }); reasons.push('color_mismatch'); conflicts++ }

  const shapes = shapesEquivalent(src.shapes, tgt.shapes)
  if (shapes === null) fields.shapes = fieldResult('missing')
  else if (shapes) { fields.shapes = fieldResult('match'); matchedFields++ }
  else { fields.shapes = fieldResult('mismatch', { source: src.shapes, target: tgt.shapes }); reasons.push('shape_mismatch'); conflicts++ }

  const sourceSize = Number(src.sizeMm)
  const targetSize = tgt.sizeMm == null || tgt.sizeMm === '' ? NaN : Number(tgt.sizeMm)
  if (!Number.isFinite(sourceSize) || sourceSize <= 0 || !Number.isFinite(targetSize) || targetSize <= 0) {
    fields.sizeMm = fieldResult('missing')
  } else if (Math.abs(sourceSize - targetSize) <= PHOTO_MATCH_TOLERANCES.sizeMm) {
    fields.sizeMm = fieldResult('match')
    matchedFields++
  } else {
    fields.sizeMm = fieldResult('mismatch', { source: sourceSize, target: targetSize, difference: Number(Math.abs(sourceSize - targetSize).toFixed(2)) })
    reasons.push('size_mismatch')
    conflicts++
  }

  const sourceScore = src.scoreValue == null || src.scoreValue === '' ? NaN : Number(src.scoreValue)
  const targetScore = tgt.scoreValue == null || tgt.scoreValue === '' ? NaN : Number(tgt.scoreValue)
  if (!Number.isFinite(sourceScore) || !Number.isFinite(targetScore)) {
    fields.scoreValue = fieldResult('missing')
  } else if (sourceScore === targetScore) {
    fields.scoreValue = fieldResult('match')
    matchedFields++
  } else {
    fields.scoreValue = fieldResult('mismatch', { source: sourceScore, target: targetScore })
    reasons.push('score_mismatch')
    conflicts++
  }

  const strength = strengthsEquivalent(src.strength || src.activeIngredients, tgt.activeIngredients?.length ? tgt.activeIngredients : tgt.strength)
  if (strength === null) fields.strength = fieldResult('missing')
  else if (strength) { fields.strength = fieldResult('match'); matchedFields++ }
  else {
    fields.strength = fieldResult('mismatch', { source: src.strength || src.activeIngredients, target: tgt.strength || tgt.activeIngredients })
    reasons.push('strength_mismatch')
    conflicts++
  }

  const form = dosageFormsEquivalent(
    { code: src.dosageFormCode || '', text: src.dosageForm || '' },
    { code: '', text: tgt.dosageForm || '' },
  )
  if (form === null) fields.dosageForm = fieldResult('missing')
  else if (form) { fields.dosageForm = fieldResult('match'); matchedFields++ }
  else {
    fields.dosageForm = fieldResult('mismatch', {
      source: src.dosageFormCode || src.dosageForm || '',
      target: tgt.dosageForm || '',
      sourceSignature: dosageFormSignature({ code: src.dosageFormCode, text: src.dosageForm }),
      targetSignature: dosageFormSignature({ text: tgt.dosageForm }),
    })
    reasons.push('dosage_form_mismatch')
    conflicts++
  }

  let confidence
  if (conflicts > 0) confidence = 'rejected'
  else if (matchedFields < 2) confidence = 'ambiguous_requiring_review'
  else confidence = tgt.historical === true ? 'verified_historical_product_association' : 'verified_product_association'

  return {
    ok: confidence === 'verified_product_association' || confidence === 'verified_historical_product_association',
    confidence,
    fields,
    matchedFields,
    conflicts,
    reasons: [...new Set(reasons)],
    tolerances: PHOTO_MATCH_TOLERANCES,
    matchVersion: PHOTO_MATCH_VERSION,
  }
}

export function isApprovedAssociationConfidence(confidence) {
  return confidence === 'verified_product_association' || confidence === 'verified_historical_product_association'
}
