// Pure online-only Pill Photograph policy, provider registry and association checks.
// Shared by the browser UI, catalog maintenance scripts and Node regression tests.
// No photograph files are bundled, cached or stored by this module.

export const PHOTO_DISCLAIMER = 'Medication photographs are provided for preliminary visual reference only. Physical appearance cannot establish the actual chemical composition of a substance. Counterfeit, altered, or illicitly manufactured pills may resemble legitimate medications. Verify results through appropriate official resources and agency-approved testing procedures.'

export const PHOTO_PRIVACY_NOTE = 'Photographs load directly from the external provider only when you request them. The provider may receive your IP address and the requested image path. CopHub does not send officer, agency, case, citation, search or account information to photograph providers, does not proxy or rehost photographs, and does not store photograph files in its caches, offline database or Supabase.'

export const PHOTO_UNAVAILABLE = 'Photograph unavailable for this medication.'
export const PHOTO_OFFLINE = 'An internet connection is required to view medication photographs.'
export const PHOTO_POLICY_UNAVAILABLE = 'Photograph viewing is currently unavailable. Try again later.'

// Provider statuses are intentionally explicit. Only providers with a verified,
// compatible reuse license are approved for public on-demand display. External
// hosting or attribution alone is never treated as permission.
export const PHOTO_PROVIDERS = [
  {
    id: 'wikimedia_nlm',
    name: 'Wikimedia Commons — NLM Pillbox (public domain)',
    approved: true,
    permissionStatus: 'approved_public_domain',
    permissionSummary: 'Individual Wikimedia Commons files uploaded by the National Library of Medicine (NLM Pillbox / NIH), marked Public domain (PD US NIH; Copyrighted: False). Attribution: NLM Pillbox / National Library of Medicine.',
    attribution: 'NLM Pillbox / National Library of Medicine — Public domain (PD US NIH)',
    allowedImageHosts: ['upload.wikimedia.org'],
    allowedPageHosts: ['commons.wikimedia.org'],
    enabledByDefault: true,
    infoUrl: 'https://commons.wikimedia.org/wiki/Category:PD_US_NIH',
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
    permissionStatus: 'excluded_unresolved_provenance',
    permissionSummary: 'Final archive is retired and NLM states it should not be used for pill identification; Terms do not expressly clear per-image copyright/provenance. Not used. Individual NLM-uploaded Commons files are used only through the approved wikimedia_nlm provider.',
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
    permissionStatus: 'excluded_retired',
    permissionSummary: 'RxIMAGE was retired with Pillbox; no current programmatic reuse/embedding service was found.',
    attribution: 'RxIMAGE — unavailable',
    allowedImageHosts: [],
    allowedPageHosts: [],
    enabledByDefault: false,
    infoUrl: 'https://www.nlm.nih.gov/pubs/techbull/ja20/ja20_pillbox_discontinue.html',
    blockedReason: 'Service retired; no current reuse program.',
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
  if (kind === 'image') {
    if (providerId === 'wikimedia_nlm' && !parsed.pathname.startsWith('/wikipedia/commons/')) return false
  } else if (providerId === 'wikimedia_nlm' && !parsed.pathname.startsWith('/wiki/File:')) return false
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
  if (!Array.isArray(raw.disabledPhotoIds)) return null
  if (raw.disabledPhotoIds.length > 500 || raw.disabledPhotoIds.some((x) => typeof x !== 'string' || !/^[a-z0-9][a-z0-9._:-]{0,139}$/i.test(x))) return null
  return {
    schema: 1,
    enabled: raw.enabled,
    providers: { wikimedia_nlm: raw.providers.wikimedia_nlm },
    disabledPhotoIds: [...new Set(raw.disabledPhotoIds)],
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 60 ? raw.updatedAt : null,
  }
}

export function validatePhotoCatalog(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (raw.schema !== 1 || !Array.isArray(raw.photos)) return null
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
  if (photo.productNdc !== record.productNdc) return false
  const e = photo.expected
  if (e.imprintCompact != null && record.imprintCompact !== e.imprintCompact) return false
  if (e.colors && JSON.stringify(sortedUpper(record.colors)) !== JSON.stringify(sortedUpper(e.colors))) return false
  if (e.shapes && JSON.stringify(sortedUpper(record.shapes)) !== JSON.stringify(sortedUpper(e.shapes))) return false
  if (Object.prototype.hasOwnProperty.call(e, 'sizeMm') && record.sizeMm !== e.sizeMm) return false
  if (Object.prototype.hasOwnProperty.call(e, 'scoreValue') && record.scoreValue !== e.scoreValue) return false
  if (e.strength && record.strength !== e.strength) return false
  if (e.dosageForm && record.dosageForm !== e.dosageForm) return false
  if (e.labelerName && record.labelerName !== e.labelerName) return false
  if (e.activeIngredients && ingredientKey(record.activeIngredients) !== ingredientKey(e.activeIngredients)) return false
  return true
}

function approvedViews(photo) {
  if (!photo || photo.status !== 'active' || !Array.isArray(photo.views)) return []
  return photo.views.filter((v) => {
    if (!v || typeof v !== 'object') return false
    if (v.license !== 'Public domain' || String(v.licenseCode || '').toLowerCase() !== 'pd') return false
    if (!photoHostAllowed(photo.provider, v.url, 'image')) return false
    if (v.pageUrl && !photoHostAllowed(photo.provider, v.pageUrl, 'page')) return false
    if (typeof v.attribution !== 'string' || !v.attribution.trim()) return false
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
    attribution: v.attribution,
    license: 'Public domain',
    licenseCode: 'pd',
    artist: typeof v.artist === 'string' ? v.artist : '',
    credit: typeof v.credit === 'string' ? v.credit : '',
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
  for (const raw of cat.photos) {
    if (!raw || raw.status !== 'active') continue
    const provider = getPhotoProvider(raw.provider)
    if (!provider || !provider.approved) continue
    if (cfg.providers[provider.id] !== true) continue
    if (cfg.disabledPhotoIds.includes(raw.id)) continue
    if (!verifyPhotoAssociation(raw, record)) continue
    const views = approvedViews(raw)
    if (!views.length) continue
    photos.push({
      id: raw.id,
      productNdc: raw.productNdc,
      provider: provider.id,
      providerName: provider.name,
      attribution: provider.attribution,
      permissionStatus: provider.permissionStatus,
      views,
    })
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
