// Pure online-only Pill Photograph policy, provider registry and association checks.
// Shared by the browser UI, catalog maintenance scripts and Node regression tests.
// No photograph files are bundled, cached or stored by this module.
import { evaluatePhotoAssociation, ndcMatches, snapshotFromRecord } from './photo-matching.mjs'

function normalizedLabeler(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

export const PHOTO_DISCLAIMER = 'Medication photographs are provided for preliminary visual reference only. Physical appearance cannot establish the actual chemical composition of a substance. Counterfeit, altered, or illicitly manufactured pills may resemble legitimate medications. Verify results through appropriate official resources and agency-approved testing procedures.'

export const PHOTO_PRIVACY_NOTE = 'Photographs load directly from the external provider only when you request them. The provider may receive your IP address and the requested image path. CopHub does not send officer, agency, case, citation, search or account information to photograph providers, does not proxy or rehost photographs, and does not store photograph files in its caches, offline database or Supabase.'

export const PHOTO_UNAVAILABLE = 'Photograph unavailable for this medication.'
export const PHOTO_OFFLINE = 'An internet connection is required to view medication photographs.'
export const PHOTO_POLICY_UNAVAILABLE = 'Photograph viewing is currently unavailable. Try again later.'
export const GITHUB_NLM_MIRROR_REF = 'e7e723f541bb967a85e056237907ca68151d5269'

// Provider statuses are intentionally explicit. Only providers with a verified,
// compatible reuse license are approved for public on-demand display. External
// hosting or attribution alone is never treated as permission.

export const PHOTO_PROVIDERS = [
  {
    id: 'wikimedia_nlm',
    name: 'Wikimedia Commons — NLM Pillbox (public domain)',
    approved: true,
    permissionStatus: 'approved_public_domain',
    permissionSummary: 'Individual Wikimedia Commons files uploaded by the National Library of Medicine (NLM Pillbox / NIH), marked Public domain (PD US NIH; Copyrighted: False). Attribution: NLM Pillbox / National Library of Medicine. Source: National Library of Medicine.',
    attribution: 'NLM Pillbox / National Library of Medicine — Public domain (PD US NIH). Source: National Library of Medicine.',
    allowedImageHosts: ['upload.wikimedia.org'],
    allowedPageHosts: ['commons.wikimedia.org'],
    enabledByDefault: true,
    historicalReference: true,
    contributorCredit: 'NLM Pillbox (Wikimedia Commons PD US NIH upload)',
    infoUrl: 'https://commons.wikimedia.org/wiki/Category:PD_US_NIH',
  },
  {
    id: 'github_nlm_pillbox',
    name: 'NLM Pillbox 2020 archive — NLM-created public-domain photographs (GitHub mirror)',
    approved: true,
    permissionStatus: 'approved_public_domain_us_government_work',
    permissionSummary: 'Only Pillbox rows with image_source=NLM are used as direct NLM-created photographs: these are U.S. Government works produced by NLM. NLM Web Policies state that U.S. Government works are not subject to copyright in the United States and may be freely used or reproduced with NLM acknowledgment. In addition, a labeler SPL-submitted file in the same final NLM archive is accepted only when it is byte-for-byte identical by verified SHA-256 and byte size to an NLM-created archive file (exact archive hash-manifest match; no perceptual matching) and the target labeler record passes strict NDC and physical matching; those exact copies are recorded with explicit provenance metadata and attributed to the NLM original. All other SPL/labeler-contributed images and packaging placeholders (PKG) remain excluded. Files are served individually from the external usarid/nlm-pillbox-images mirror; discovery verified all 8,693 mirror JPEG filenames and byte sizes are identical to the official NLM 2020 ZIP. Attribution: NLM Pillbox / National Library of Medicine. Source: National Library of Medicine.',
    attribution: 'NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work; PD US NIH). Source: National Library of Medicine. Exact SHA-256 duplicate SPL-submitted copies are attributed to the NLM-created original.',
    allowedImageHosts: ['raw.githubusercontent.com'],
    allowedPageHosts: ['github.com'],
    enabledByDefault: true,
    historicalReference: true,
    contributorCredit: 'NLM Pillbox 2020 archive via usarid/nlm-pillbox-images mirror',
    infoUrl: 'https://github.com/usarid/nlm-pillbox-images',
  },
  {
    id: 'dailymed',
    name: 'DailyMed SPLIMAGE / label media (NLM/FDA)',
    approved: false,
    permissionStatus: 'unresolved_permissions',
    permissionSummary: 'Labeler-submitted SPL photographs are third-party contributed content. NLM Web Policies state contributed/licensed photographs may be copyrighted and reproduction beyond fair use requires written permission; NLM/FDA provide no blanket reuse or external-embedding license.',
    attribution: 'DailyMed / NLM — permissions unresolved (excluded)',
    allowedImageHosts: ['dailymed.nlm.nih.gov'],
    allowedPageHosts: ['dailymed.nlm.nih.gov'],
    enabledByDefault: false,
    infoUrl: 'https://dailymed.nlm.nih.gov/dailymed/app-support-web-services.cfm',
    blockedReason: 'Unresolved reuse/embedding permissions — excluded from public availability.',
  },
  {
    id: 'nlm_pillbox_archive',
    name: 'NLM Pillbox archive (retired)',
    approved: false,
    permissionStatus: 'excluded_spl_labeler_archive_unresolved',
    permissionSummary: 'Final NLM ZIP is a single 1.09 GB bulk file with no individual external image URLs; NLM states it should not be used for pill identification. Its NLM-created subset (image_source=NLM) is used only through the approved github_nlm_pillbox mirror; SPL labeler-contributed images (image_source=SPL) and PKG placeholders remain excluded because per-image reuse permission is unresolved.',
    attribution: 'NLM Pillbox archive — excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.nlm.nih.gov/pubs/techbull/ja20/ja20_pillbox_discontinue.html',
    blockedReason: 'Retired archive; per-image provenance/permission unresolved.',
  },
  {
    id: 'fda_public_domain',
    name: 'FDA public-domain photographs',
    approved: false,
    permissionStatus: 'excluded_no_ndc_mapped_pill_photos',
    permissionSummary: 'No FDA public-domain pill photograph catalog tied reliably to product NDC and physical characteristics was identified; FDA consumer/regulatory images are not product-level pill photo records.',
    attribution: 'FDA — excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.fda.gov/',
    blockedReason: 'No reliable NDC/characteristic map available.',
  },
  {
    id: 'dea_public_domain',
    name: 'DEA government photographs',
    approved: false,
    permissionStatus: 'excluded_not_product_specific',
    permissionSummary: 'DEA imagery depicts seizures, counterfeits or enforcement subjects and is not a verified product-NDC pill photograph source.',
    attribution: 'DEA — excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.dea.gov/',
    blockedReason: 'Not product-NDC specific.',
  },
  {
    id: 'rximage',
    name: 'NIH RxIMAGE',
    approved: false,
    permissionStatus: 'excluded_retired_bulk_only',
    permissionSummary: 'RxIMAGE API was retired with Pillbox; only bulk ZIPs (rximage.zip 6.8 GB, C3PI consumer images) remain on the NLM data server, with no individual stable external image URLs suitable for online-only direct loading. Not used.',
    attribution: 'RxIMAGE — unavailable',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.nlm.nih.gov/pubs/techbull/ja20/ja20_pillbox_discontinue.html',
    blockedReason: 'Service retired; no current reuse program.',
  },
  {
    id: 'taiwan_tfda',
    name: 'Taiwan FDA drug appearance dataset (opendata 42)',
    approved: false,
    permissionStatus: 'excluded_no_documented_us_product_equivalence',
    permissionSummary: 'Taiwan Open Government Data License v1.0 metadata is published for the dataset, but manufacturer/facility identity, documented equivalence to a US product NDC, and license scope for manufacturer-supplied photographs were not independently verified. Improved translation/matching produced 170 physically/ingredient-matching candidate pairs (163 US records) that remain quarantined; 0 approved.',
    attribution: 'Taiwan FDA - blocked pending equivalence and license-scope verification',
    allowedImageHosts: ['mcp.fda.gov.tw'],
    allowedPageHosts: ['data.gov.tw', 'data.fda.gov.tw'],
    enabledByDefault: false,
    infoUrl: 'https://data.gov.tw/en/datasets/9120',
    blockedReason: 'No documented US product equivalence or verified manufacturer photo license scope.',
  },
  {
    id: 'mfds_korea',
    name: 'South Korea MFDS pill appearance API',
    approved: false,
    permissionStatus: 'excluded_requires_api_key_and_us_equivalence',
    permissionSummary: 'MFDS open API requires service-key registration and does not establish equivalence to US product NDCs or verify reuse terms for manufacturer photographs. Not used; 0 approved.',
    attribution: 'MFDS Korea - excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.data.go.kr/data/15057639/openapi.do',
    blockedReason: 'Requires API key registration and product-equivalence/licensing verification.',
  },
  {
    id: 'zenodo_colombia_generic_pills',
    name: 'Generic Colombian Pharmaceutical Pills (Zenodo 18176706) — CC BY 4.0, 0 approved',
    approved: false,
    permissionStatus: 'excluded_unverified_product_identity_and_physical_match',
    permissionSummary: 'Zenodo record 18176706 (Selene Niño Pan) is licensed CC BY 4.0; commercial reuse is permitted with attribution, a license link, modification disclosure and no endorsement implication. The CITE.pdf requests the citation S. Niño, C. C. Lara, S. Garavito, and J. A. Chaparro, "Generic Colombian Pharmaceutical Pills: Detection and Classification using Edge AI", 2025. However, 0 photographs are approved: the archive is one 247 MB ZIP with no individual remote image URLs (IIIF canvases empty), only 5 generic product folders (10,261 image files; mostly duplicate/background-removed/multi-pill frames), no strength, manufacturer/facility, INVIMA registration or documented US product equivalence, and no legible exact imprint. All 5 candidate groups remain quarantined; no photographs are stored or hosted by CopHub.',
    attribution: 'Selene Niño Pan — Generic Colombian Pharmaceutical Pills (Zenodo, DOI 10.5281/zenodo.18176706), licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Citation requested: S. Niño, C. C. Lara, S. Garavito, and J. A. Chaparro, "Generic Colombian Pharmaceutical Pills: Detection and Classification using Edge AI", 2025. No source photographs hosted; inventory/quality analysis only; no source-image modifications.',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    licenseVerified: true,
    commercialReuseAllowed: true,
    attributionRequired: true,
    modificationsDisclosure: 'No source photographs are hosted, resized, cropped, or redistributed by CopHub; analysis-derived metadata only.',
    creator: 'Selene Niño Pan',
    datasetDoi: '10.5281/zenodo.18176706',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://doi.org/10.5281/zenodo.18176706',
    blockedReason: 'CC BY 4.0 license verified, but product identity/physical match and documented US equivalence are unverified (0 approved; no individual remote image URLs).',
  },
  {
    id: 'medi_span_fdb',
    name: 'Medi-Span / FDB commercial photograph collections',
    approved: false,
    permissionStatus: 'excluded_commercial_license_no_donation_agreement',
    permissionSummary: 'Commercial drug-image collections (for example Medi-Span ~20,800 images / ~56,600 NDCs and FDB) require paid licenses; no free law-enforcement public-safety donation or written reuse agreement was located. No subscription purchased, no scraping.',
    attribution: 'Medi-Span / FDB - excluded (commercial license)',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.wolterskluwer.com/en/solutions/medi-span/medi-span/drug-data/drug-attributes-data',
    blockedReason: 'Commercial license required; no free public-safety license documented.',
  },
  {
    id: 'manufacturer_permissioned',
    name: 'Manufacturer-supplied photographs',
    approved: false,
    permissionStatus: 'excluded_no_written_permission',
    permissionSummary: 'No written manufacturer permission is on file. Manufacturer images require explicit documented reuse permission before approval.',
    attribution: 'Manufacturer — excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: '',
    blockedReason: 'No documented reuse permission.',
  },
  {
    id: 'commercial_identifiers',
    name: 'Commercial pill identifier sites',
    approved: false,
    permissionStatus: 'excluded_terms_of_service',
    permissionSummary: 'Commercial sites (for example Drugs.com, WebMD or Lexicomp) restrict scraping/reuse; they are never scraped or used for photographs and remain external fallback links only.',
    attribution: 'Commercial sites — excluded',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: '',
    blockedReason: 'Terms restrict reuse; never scraped.',
  },
]

export const APPROVED_PHOTO_PROVIDER_IDS = PHOTO_PROVIDERS.filter((p) => p.approved).map((p) => p.id)

export function getPhotoProvider(id) {
  return PHOTO_PROVIDERS.find((p) => p.id === id) || null
}

export function isApprovedPhotoProvider(id) {
  return APPROVED_PHOTO_PROVIDER_IDS.includes(id)
}

export function photoHostAllowed(providerId, url, kind = 'image') {
  const provider = getPhotoProvider(providerId)
  if (!provider || !provider.approved) return false
  if (typeof url !== 'string' || url.length === 0 || url.length > 1200) return false
  let parsed
  try { parsed = new URL(url) } catch { return false }
  if (parsed.protocol !== 'https:') return false
  if (parsed.username || parsed.password) return false
  if (parsed.port && parsed.port !== '443') return false
  const hosts = kind === 'page' ? provider.allowedPageHosts : provider.allowedImageHosts
  if (!hosts.includes(parsed.hostname)) return false
  if (parsed.href.includes('..')) return false
  if (providerId === 'wikimedia_nlm') {
    if (kind === 'image') {
      if (!parsed.pathname.startsWith('/wikipedia/commons/')) return false
    } else if (!parsed.pathname.startsWith('/wiki/File:')) return false
  } else if (providerId === 'github_nlm_pillbox') {
    const prefix = kind === 'image'
      ? `/usarid/nlm-pillbox-images/${GITHUB_NLM_MIRROR_REF}/images/`
      : `/usarid/nlm-pillbox-images/blob/${GITHUB_NLM_MIRROR_REF}/images/`
    if (!parsed.pathname.startsWith(prefix)) return false
    const rest = parsed.pathname.slice(prefix.length)
    if (!rest || rest.includes('/') || !/^[A-Za-z0-9._+()\-]+\.jpg$/.test(rest)) return false
    let decoded
    try { decoded = decodeURIComponent(rest) } catch { return false }
    if (!/^[A-Za-z0-9._+()\-]+\.jpg$/.test(decoded) || decoded.includes('..')) return false
  }
  return true
}

export function validatePhotoConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.schema !== 1 || typeof raw.enabled !== 'boolean') return null
  if (!raw.providers || typeof raw.providers !== 'object' || Array.isArray(raw.providers)) return null
  // Server config only carries approved providers. Any unexpected key makes the
  // configuration unverifiable, so fail closed.
  for (const key of Object.keys(raw.providers)) {
    if (!isApprovedPhotoProvider(key)) return null
    if (typeof raw.providers[key] !== 'boolean') return null
  }
  if (typeof raw.providers.wikimedia_nlm !== 'boolean') return null
  // The second approved provider is carried in an additive top-level field so
  // existing production clients (which reject unknown keys inside `providers`)
  // continue to accept the shared public RPC response. Missing providersExt
  // defaults to the already-validated `providers.github_nlm_pillbox` value if
  // present, otherwise to enabled (this provider is approved and enabledByDefault).
  let githubNlmPillbox = typeof raw.providers.github_nlm_pillbox === 'boolean' ? raw.providers.github_nlm_pillbox : true
  if (raw.providersExt !== undefined) {
    if (!raw.providersExt || typeof raw.providersExt !== 'object' || Array.isArray(raw.providersExt)) return null
    for (const key of Object.keys(raw.providersExt)) {
      if (key !== 'github_nlm_pillbox') return null
    }
    if (Object.prototype.hasOwnProperty.call(raw.providersExt, 'github_nlm_pillbox')) {
      if (typeof raw.providersExt.github_nlm_pillbox !== 'boolean') return null
      githubNlmPillbox = raw.providersExt.github_nlm_pillbox
    }
  }
  if (!Array.isArray(raw.disabledPhotoIds)) return null
  if (raw.disabledPhotoIds.length > 500 || raw.disabledPhotoIds.some((x) => typeof x !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,139}$/i.test(x))) return null
  return {
    schema: 1,
    enabled: raw.enabled,
    providers: { wikimedia_nlm: raw.providers.wikimedia_nlm, github_nlm_pillbox: githubNlmPillbox },
    disabledPhotoIds: [...new Set(raw.disabledPhotoIds)],
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 60 ? raw.updatedAt : null,
  }
}

export function validatePhotoCatalog(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.schema !== 1 || !Array.isArray(raw.photos)) return null
  if (raw.associations !== undefined) {
    if (!Array.isArray(raw.associations) || raw.associations.length > 100000) return null
    for (const a of raw.associations) {
      if (!a || typeof a !== 'object') return null
      if (typeof a.id !== 'string' || !/^[a-z0-9][a-z0-9._:-]{2,159}$/i.test(a.id)) return null
      if (typeof a.photoId !== 'string' || !a.photoId) return null
      if (typeof a.productNdc !== 'string' || typeof a.sourceProductNdc !== 'string') return null
      if (a.expected !== undefined && (!a.expected || typeof a.expected !== 'object')) return null
      if (!a.relationship || typeof a.relationship !== 'object') return null
    }
  }
  return raw
}

function sortedUpper(list) {
  return [...(Array.isArray(list) ? list : [])].map((x) => String(x).toUpperCase()).sort()
}
function ingredientKey(list) {
  return JSON.stringify((Array.isArray(list) ? list : []).map((i) => [String(i?.name ?? '').toUpperCase(), String(i?.strength ?? '').toUpperCase()]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
}

/** Verify a catalog photograph still matches the current medication record. */
export function verifyPhotoAssociation(photo, record) {
  if (!photo || !record || !photo.expected) return false
  const e = photo.expected
  const source = {
    productNdc: e.productNdc ?? photo.productNdc,
    imprint: e.imprint ?? e.imprintCompact,
    colors: e.colors,
    shapes: e.shapes,
    sizeMm: e.sizeMm,
    scoreValue: e.scoreValue,
    strength: e.strength,
    activeIngredients: e.activeIngredients,
    dosageForm: e.dosageForm,
  }
  const target = {
    productNdc: record.productNdc,
    imprint: record.imprint ?? record.imprintCompact,
    colors: record.colors,
    shapes: record.shapes,
    sizeMm: record.sizeMm,
    scoreValue: record.scoreValue,
    strength: record.strength,
    activeIngredients: record.activeIngredients,
    dosageForm: record.dosageForm,
    historical: record.historical === true,
  }
  return evaluatePhotoAssociation({ source, target }).ok
}

/**
 * Verify a shared (documented SPL-equivalent source NDC) association.
 * Both the target record's snapshot and the photographed source product's
 * physical characteristics must match the current target record strictly, and
 * the relationship chain must terminate at the canonical source photograph.
 */
export function verifySharedPhotoAssociation(association, sourcePhoto, record) {
  if (!association || !sourcePhoto || !record || !sourcePhoto.expected) return false
  if (!isApprovedPhotoProvider(sourcePhoto.provider) || sourcePhoto.status !== 'active') return false
  if (!ndcMatches(association.productNdc, record.productNdc)) return false
  if (!ndcMatches(association.sourceProductNdc, sourcePhoto.productNdc)) return false
  const targetSnapshot = snapshotFromRecord(record)
  // Strict physical/ingredient/dosage-form match against the photographed source.
  const physical = evaluatePhotoAssociation({ source: sourcePhoto.expected, target: targetSnapshot, requireNdc: false })
  if (!physical.ok) return false
  // Optional legacy/full target snapshot re-verification when present.
  if (association.expected && typeof association.expected === 'object') {
    const targetCheck = evaluatePhotoAssociation({
      source: { ...association.expected, productNdc: association.productNdc },
      target: targetSnapshot,
      requireNdc: true,
    })
    if (!targetCheck.ok) return false
  }
  const rel = association.relationship
  if (!rel || typeof rel !== 'object') return false
  const allowed = new Set(['spl_equivalent_source_ndc', 'spl_multilevel_equivalent_source_ndc', 'pillbox_exact_sha256_identical_spl_submission'])
  if (!allowed.has(rel.type)) return false
  if (rel.type === 'pillbox_exact_sha256_identical_spl_submission') {
    // Exact byte-identical copy of the NLM-created archive photograph in a
    // labeler SPL submission. Never based on perceptual similarity.
    const prov = sourcePhoto.provenance
    if (!prov || typeof prov !== 'object' || typeof prov.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(prov.sha256)) return false
    if (typeof rel.sha256 !== 'string' || rel.sha256 !== prov.sha256) return false
    const fileRe = /^[A-Za-z0-9._+()\-]+\.jpg$/
    if (!fileRe.test(String(rel.nlmCreatedFile || '')) || !fileRe.test(String(rel.splSubmittedFile || ''))) return false
    if (prov.nlmCreatedFile && rel.nlmCreatedFile !== prov.nlmCreatedFile) return false
    if (rel.splSetId !== undefined && rel.splSetId !== null && !/^[0-9a-f-]{8,64}$/i.test(String(rel.splSetId))) return false
    return true
  }
  if (!Array.isArray(rel.sourceNdcs) || !rel.sourceNdcs.length) return false
  if (!rel.sourceNdcs.some((n) => ndcMatches(n, sourcePhoto.productNdc))) {
    // For multi-level chains the source NDC can be reached through intermediate edges.
    if (rel.type !== 'spl_multilevel_equivalent_source_ndc') return false
  }
  if (rel.type === 'spl_equivalent_source_ndc') {
    if (!rel.splSetId || !/^[0-9a-f-]{8,64}$/i.test(String(rel.splSetId))) return false
    if (Array.isArray(rel.chain) && rel.chain.length) {
      if (rel.chain.length !== 1) return false
      const edge = rel.chain[0]
      if (!edge || !ndcMatches(edge.fromProductNdc, association.productNdc) || !ndcMatches(edge.toProductNdc, sourcePhoto.productNdc)) return false
    }
    return true
  }
  const chain = Array.isArray(rel.chain) ? rel.chain : []
  if (chain.length < 2) return false
  if (!ndcMatches(chain[0].fromProductNdc, association.productNdc)) return false
  if (!ndcMatches(chain[chain.length - 1].toProductNdc, sourcePhoto.productNdc)) return false
  for (let i = 0; i < chain.length; i++) {
    const edge = chain[i]
    if (!edge || typeof edge !== 'object') return false
    if (!edge.fromProductNdc || !edge.toProductNdc || !edge.splSetId) return false
    if (i > 0 && !ndcMatches(chain[i - 1].toProductNdc, edge.fromProductNdc)) return false
  }
  return true
}

function approvedViews(photo) {
  if (!photo || photo.status !== 'active' || !Array.isArray(photo.views)) return []
  const provider = getPhotoProvider(photo.provider)
  if (!provider || !provider.approved) return []
  return photo.views.filter((v) => {
    if (!v || typeof v !== 'object') return false
    // Catalog views may omit repeated license/attribution fields (the catalog
    // builder expands and verifies them from provider policy). If present, they
    // must still be explicitly Public domain/pd.
    if (v.license !== undefined || v.licenseCode !== undefined) {
      if (v.license !== 'Public domain' || String(v.licenseCode || '').toLowerCase() !== 'pd') return false
    }
    if (!photoHostAllowed(photo.provider, v.url, 'image')) return false
    if (v.pageUrl && !photoHostAllowed(photo.provider, v.pageUrl, 'page')) return false
    const attribution = typeof v.attribution === 'string' && v.attribution.trim() ? v.attribution : provider.attribution
    if (!attribution) return false
    return typeof v.label === 'string' && v.label.length > 0 && v.label.length <= 80
  }).map((v) => ({
    id: typeof v.id === 'string' ? v.id : 'view',
    label: v.label,
    url: v.url,
    pageUrl: v.pageUrl || null,
    mime: typeof v.mime === 'string' ? v.mime : 'image/jpeg',
    width: Number.isFinite(v.width) ? v.width : null,
    height: Number.isFinite(v.height) ? v.height : null,
    bytes: Number.isFinite(v.bytes) ? v.bytes : null,
    attribution: typeof v.attribution === 'string' && v.attribution.trim() ? v.attribution : provider.attribution,
    license: 'Public domain',
    licenseCode: 'pd',
    artist: typeof v.artist === 'string' ? v.artist : 'NLM',
    credit: typeof v.credit === 'string' ? v.credit : (provider.contributorCredit || ''),
  }))
}

/**
 * Resolve displayable photographs for one record under the latest verified
 * policy. Fails closed on invalid/missing config/catalog, disabled providers,
 * disabled photo references, unapproved licenses and association mismatches.
 */
export function resolveApprovedPhotos({ config, catalog, record }) {
  const cfg = validatePhotoConfig(config)
  if (!cfg) return { ok: false, reason: 'config_unavailable', message: PHOTO_POLICY_UNAVAILABLE, photos: [], config: null }
  if (!cfg.enabled) return { ok: false, reason: 'disabled', message: PHOTO_UNAVAILABLE, photos: [], config: cfg }
  const cat = validatePhotoCatalog(catalog)
  if (!cat) return { ok: false, reason: 'catalog_unavailable', message: PHOTO_UNAVAILABLE, photos: [], config: cfg }
  const photos = []
  const photoById = new Map()
  for (const raw of cat.photos) {
    if (!raw || raw.status !== 'active') continue
    const provider = getPhotoProvider(raw.provider)
    if (!provider || !provider.approved) continue
    if (cfg.providers[provider.id] !== true) continue
    if (cfg.disabledPhotoIds.includes(raw.id)) continue
    if (!verifyPhotoAssociation(raw, record)) continue
    const views = approvedViews(raw)
    if (!views.length) continue
    photoById.set(raw.id, raw)
    photos.push({
      id: raw.id,
      photographId: raw.id,
      productNdc: raw.productNdc,
      sourceProductNdc: raw.sourceProductNdc || raw.productNdc,
      provider: provider.id,
      providerName: provider.name,
      attribution: provider.attribution,
      permissionStatus: provider.permissionStatus,
      historicalReference: provider.historicalReference === true,
      confidence: raw.matchConfidence || raw.associationConfidence || (raw.continuityStatus === 'verified_historical_product' ? 'verified_historical_product_association' : 'verified_product_association'),
      continuityStatus: raw.continuityStatus || (raw.matchConfidence === 'verified_historical_product_association' ? 'verified_historical_product' : 'verified_current_product'),
      sourceDate: typeof raw.sourceDate === 'string' && raw.sourceDate ? raw.sourceDate : (typeof raw.archiveDate === 'string' ? raw.archiveDate : ''),
      archiveDate: typeof raw.archiveDate === 'string' ? raw.archiveDate : '',
      labelerChanged: raw.labelerChanged === true || (!!raw.archivedLabeler && !!raw.labelerName && normalizedLabeler(raw.archivedLabeler) !== normalizedLabeler(raw.labelerName)),
      matchFields: Array.isArray(raw.matchFields) ? raw.matchFields : [],
      sharedPhotograph: false,
      relationship: raw.relationship || null,
      provenance: raw.provenance || null,
      views,
    })
  }
  // Shared photograph associations for documented repackaged/relabeled products.
  // The target record must not already have a direct photograph; the canonical
  // source photograph is verified strictly against the target characteristics.
  if (Array.isArray(cat.associations)) {
    const directIds = new Set(photos.map((p) => p.productNdc))
    for (const assoc of cat.associations) {
      if (!assoc || typeof assoc !== 'object') continue
      if (cfg.disabledPhotoIds.includes(assoc.id) || cfg.disabledPhotoIds.includes(assoc.photoId)) continue
      if (directIds.has(assoc.productNdc)) continue
      if (!ndcMatches(assoc.productNdc, record.productNdc)) continue
      const sourcePhoto = photoById.get(assoc.photoId) || cat.photos.find((p) => p && p.id === assoc.photoId && p.status === 'active')
      if (!sourcePhoto) continue
      if (cfg.disabledPhotoIds.includes(sourcePhoto.id)) continue
      const provider = getPhotoProvider(sourcePhoto.provider)
      if (!provider || !provider.approved) continue
      if (cfg.providers[provider.id] !== true) continue
      if (!verifySharedPhotoAssociation(assoc, sourcePhoto, record)) continue
      const views = approvedViews(sourcePhoto)
      if (!views.length) continue
      photos.push({
        id: assoc.id,
        photographId: assoc.photoId,
        productNdc: assoc.productNdc,
        sourceProductNdc: assoc.sourceProductNdc,
        provider: provider.id,
        providerName: provider.name,
        attribution: provider.attribution,
        permissionStatus: provider.permissionStatus,
        historicalReference: provider.historicalReference === true,
        confidence: assoc.continuityStatus === 'verified_historical_product' ? 'verified_historical_product_association' : 'verified_product_association',
        continuityStatus: assoc.continuityStatus || 'verified_current_product',
        sourceDate: typeof sourcePhoto.sourceDate === 'string' && sourcePhoto.sourceDate ? sourcePhoto.sourceDate : (typeof sourcePhoto.archiveDate === 'string' ? sourcePhoto.archiveDate : ''),
        archiveDate: typeof sourcePhoto.archiveDate === 'string' ? sourcePhoto.archiveDate : '',
        labelerChanged: false,
        matchFields: Array.isArray(assoc.matchedFields) ? assoc.matchedFields : [],
        sharedPhotograph: true,
        relationship: assoc.relationship || null,
        provenance: sourcePhoto.provenance || null,
        views,
      })
    }
  }
  if (!photos.length) return { ok: false, reason: 'no_photo', message: PHOTO_UNAVAILABLE, photos: [], config: cfg }
  return { ok: true, reason: 'ok', message: '', photos, config: cfg }
}

export function isPhotoReferenceDisabled(config, photoId) {
  const cfg = validatePhotoConfig(config)
  return !cfg || cfg.disabledPhotoIds.includes(photoId)
}

export function approvedProvidersSummary() {
  return PHOTO_PROVIDERS.map((p) => ({
    id: p.id, name: p.name, approved: p.approved, permissionStatus: p.permissionStatus,
    permissionSummary: p.permissionSummary, attribution: p.attribution, enabledByDefault: p.enabledByDefault,
    infoUrl: p.infoUrl, blockedReason: p.blockedReason || '',
  }))
}
