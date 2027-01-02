// Pure catalog builder and audit statistics for online-only pill photographs.
import {
  APPROVED_PHOTO_PROVIDER_IDS, PHOTO_DISCLAIMER, PHOTO_PRIVACY_NOTE,
  approvedProvidersSummary, getPhotoProvider, photoHostAllowed, verifyPhotoAssociation, verifySharedPhotoAssociation,
} from './photos-registry.mjs'
import { PHOTO_MATCH_METHOD, isApprovedAssociationConfidence } from './photo-matching.mjs'

const NON_PILL = /(package|label|box|bottle|carton|chem|fig(?:ure)?|logo|structure|uspi|display|blister|pouch|pack|banner|advert|promo|brochure|insert|leaflet|example|diagram|graph|chart|sticker|tray|case|kit|tube|jar|canister|sachet|packet|vial|syringe|ampule|dropper|dosing|device|inhaler|auto-injector|table of contents)/i
const PILL_LIKE = /(tab|tablet|capsule|caplet|caps\b|pill|softgel|gelcap|chewable|lozenge|gummy|oral)/i
const GITHUB_NLM_CREDIT = 'NLM Pillbox 2020 archive (NLM FTP pillbox_production_images_full_202008.zip); mirror usarid/nlm-pillbox-images; Source: National Library of Medicine'
const GITHUB_NLM_VIEW_CREDIT = 'NLM Pillbox 2020 archive via usarid/nlm-pillbox-images mirror'
const GITHUB_NLM_ATTRIBUTION = 'NLM Pillbox / National Library of Medicine — Public domain (U.S. Government work; PD US NIH). Source: National Library of Medicine.'

function normalizedLabeler(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

export function computeMediaAudit(records) {
  const withMedia = records.filter((r) => (r.mediaRefs ?? []).length > 0 || r.hasLabelMedia)
  const withSet = records.filter((r) => r.source?.dailyMedSetId)
  const withMediaSets = new Set(withMedia.map((r) => r.source?.dailyMedSetId).filter(Boolean))
  const setIds = new Set(withSet.map((r) => r.source?.dailyMedSetId).filter(Boolean))
  const allNames = records.flatMap((r) => r.mediaRefs ?? [])
  const uniqueNames = new Set(allNames)
  let heuristicRecords = 0
  let heuristicRefs = 0
  for (const r of records) {
    const hits = (r.mediaRefs ?? []).filter((n) => PILL_LIKE.test(n) && !NON_PILL.test(n))
    if (hits.length) { heuristicRecords++; heuristicRefs += hits.length }
  }
  return {
    totalRecords: records.length,
    recordsWithDailyMedSetId: withSet.length,
    uniqueDailyMedSetIds: setIds.size,
    recordsWithDailyMedLabelMediaMetadata: withMedia.length,
    uniqueDailyMedSetIdsWithLabelMediaMetadata: withMediaSets.size,
    totalLabelMediaReferences: allNames.length,
    uniqueLabelMediaReferences: uniqueNames.size,
    duplicateLabelMediaReferences: allNames.length - uniqueNames.size,
    recordsWithPotentialDailyMedPillFilenameHeuristic: heuristicRecords,
    potentialDailyMedPillFilenameReferencesHeuristic: heuristicRefs,
    heuristicNote: 'Filename keyword heuristic only (tab/tablet/capsule/pill etc. excluding package/label/chem/figure/logo names). Not image-verified, includes packaging uncertainty, and DailyMed labeler photographs remain excluded because reuse/embedding permissions are unresolved.',
  }
}

const PHOTO_FILE_RE = /^[A-Za-z0-9._+()\-]+\.jpg$/

function cleanProvenance(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'invalid_provenance' }
  const origin = String(raw.origin || '')
  if (!['nlm_pillbox_image_source_nlm', 'nlm_pillbox_exact_sha256_duplicate_in_spl'].includes(origin)) return { error: 'invalid_provenance' }
  const sha256 = String(raw.sha256 || '').toLowerCase()
  if (!/^[a-f0-9]{64}$/.test(sha256)) return { error: 'invalid_provenance' }
  const nlmCreatedFile = String(raw.nlmCreatedFile || '')
  if (!PHOTO_FILE_RE.test(nlmCreatedFile)) return { error: 'invalid_provenance' }
  const splSubmittedFile = raw.splSubmittedFile ? String(raw.splSubmittedFile) : ''
  if (origin === 'nlm_pillbox_exact_sha256_duplicate_in_spl' && !PHOTO_FILE_RE.test(splSubmittedFile)) return { error: 'invalid_provenance' }
  if (splSubmittedFile && !PHOTO_FILE_RE.test(splSubmittedFile)) return { error: 'invalid_provenance' }
  const out = {
    origin, sha256, nlmCreatedFile,
    ...(splSubmittedFile ? { splSubmittedFile } : {}),
    ...(typeof raw.basis === 'string' && raw.basis.trim() ? { basis: raw.basis.trim().slice(0, 500) } : {}),
    ...(typeof raw.nlmSourceNdc === 'string' && /^\d{4,5}-\d{3,4}$/.test(raw.nlmSourceNdc) ? { nlmSourceNdc: raw.nlmSourceNdc } : {}),
    ...(typeof raw.splSetId === 'string' && /^[0-9a-f-]{8,64}$/i.test(raw.splSetId) ? { splSetId: raw.splSetId } : {}),
    ...(raw.splVersion ? { splVersion: String(raw.splVersion).slice(0, 20) } : {}),
    ...(raw.splEffectiveDate ? { splEffectiveDate: String(raw.splEffectiveDate).slice(0, 20) } : {}),
    ...(Number.isFinite(raw.archiveBytes) ? { archiveBytes: raw.archiveBytes } : {}),
    ...(typeof raw.archiveManifest === 'string' && raw.archiveManifest ? { archiveManifest: raw.archiveManifest.slice(0, 200) } : {}),
    ...(typeof raw.archiveZip === 'string' && raw.archiveZip ? { archiveZip: raw.archiveZip.slice(0, 200) } : {}),
    ...(raw.verifiedRawSha256 === true ? { verifiedRawSha256: true } : {}),
  }
  return { value: out }
}

function cleanSourcePhoto(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') return { error: 'invalid_source_entry' }
  let raw = rawInput
  if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9._:-]{2,139}$/i.test(raw.id)) return { error: 'invalid_id' }
  const provider = getPhotoProvider(raw.provider)
  let provenance
  if (raw.provenance !== undefined) {
    if (raw.provider !== 'github_nlm_pillbox') return { error: 'invalid_provenance_provider' }
    const cleanedProv = cleanProvenance(raw.provenance)
    if (cleanedProv.error) return { error: cleanedProv.error }
    provenance = cleanedProv.value
  }
  if (!provider || !provider.approved || !APPROVED_PHOTO_PROVIDER_IDS.includes(raw.provider)) return { error: 'provider_not_approved' }
  if (raw.provider === 'github_nlm_pillbox') {
    const viewsIn = Array.isArray(raw.views) ? raw.views : []
    const primary = viewsIn[0] || {}
    const primaryFile = primary.pageUrl ? decodeURIComponent(String(primary.pageUrl).split('/').pop() || '') : ''
    raw = {
      ...raw,
      license: raw.license ?? 'Public domain',
      licenseCode: raw.licenseCode ?? 'pd',
      usageTerms: raw.usageTerms ?? 'Public domain',
      copyrighted: false,
      artist: raw.artist ?? 'NLM',
      credit: raw.credit ?? GITHUB_NLM_CREDIT,
      sourceTitle: raw.sourceTitle ?? (primaryFile ? `images/${primaryFile}` : ''),
      sourcePageUrl: raw.sourcePageUrl ?? primary.pageUrl ?? '',
      sourceDate: raw.sourceDate ?? '2020-08 (NLM Pillbox final archive)',
      archiveDate: raw.archiveDate ?? '2020-08',
      verificationNotes: Array.isArray(raw.verificationNotes) && raw.verificationNotes.length
        ? raw.verificationNotes
        : [
            'NLM Pillbox image_source=NLM (U.S. Government work); normalized NDC matches the current published record.',
            `Matched fields: ${(Array.isArray(raw.matchFields) ? raw.matchFields : ['ndc']).join(', ')} (${raw.associationConfidence || 'verified_product_association'}); no conflicting characteristic.`,
            'External mirror file verified by name and byte size against the official NLM 2020 ZIP central directory; no files stored by CopHub.',
          ],
      views: viewsIn.map((v) => ({
        ...v,
        mime: v.mime || 'image/jpeg',
        width: Number.isFinite(v.width) ? v.width : null,
        height: Number.isFinite(v.height) ? v.height : null,
        attribution: v.attribution || GITHUB_NLM_ATTRIBUTION,
        license: v.license || 'Public domain',
        licenseCode: v.licenseCode || 'pd',
        artist: v.artist || 'NLM',
        credit: v.credit || GITHUB_NLM_VIEW_CREDIT,
      })),
    }
  }
  if (typeof raw.productNdc !== 'string' || !/^\d{4,5}-\d{3,4}$/.test(raw.productNdc)) return { error: 'invalid_ndc' }
  if (raw.license !== 'Public domain' || String(raw.licenseCode || '').toLowerCase() !== 'pd' || raw.usageTerms !== 'Public domain' || raw.copyrighted === true) return { error: 'license_not_approved' }
  if (typeof raw.artist !== 'string' || !/NLM|National Library of Medicine/i.test(raw.artist)) return { error: 'attribution_not_verified' }
  if (typeof raw.credit !== 'string' || !/NLM Pillbox|pillbox\.nlm\.nih\.gov/i.test(raw.credit)) return { error: 'source_credit_not_verified' }
  if (!Array.isArray(raw.views) || !raw.views.length) return { error: 'no_views' }
  const associationConfidence = raw.associationConfidence || raw.matchConfidence || 'verified_product_association'
  if (!isApprovedAssociationConfidence(associationConfidence)) return { error: 'association_not_verified' }
  const matchFields = Array.isArray(raw.matchFields) ? raw.matchFields.map(String).slice(0, 12) : []
  if (!raw.expected || typeof raw.expected !== 'object') return { error: 'missing_expected_snapshot' }
  if (typeof raw.sourcePageUrl !== 'string' || !photoHostAllowed(raw.provider, raw.sourcePageUrl, 'page')) return { error: 'invalid_source_page_url' }
  const views = []
  for (const v of raw.views) {
    if (!v || typeof v !== 'object') return { error: 'invalid_view' }
    if (!photoHostAllowed(raw.provider, v.url, 'image')) return { error: 'disallowed_image_url' }
    if (v.pageUrl && !photoHostAllowed(raw.provider, v.pageUrl, 'page')) return { error: 'disallowed_page_url' }
    if (v.license !== 'Public domain' || String(v.licenseCode || '').toLowerCase() !== 'pd') return { error: 'view_license_not_approved' }
    if (typeof v.attribution !== 'string' || !v.attribution.trim()) return { error: 'missing_attribution' }
    views.push({ ...v, pageUrl: v.pageUrl || raw.sourcePageUrl })
  }
  return {
    value: {
      id: raw.id, provider: raw.provider, productNdc: raw.productNdc, name: typeof raw.name === 'string' ? raw.name : '',
      sourceTitle: typeof raw.sourceTitle === 'string' ? raw.sourceTitle : '', sourcePageUrl: raw.sourcePageUrl,
      license: 'Public domain', licenseCode: 'pd', usageTerms: 'Public domain', copyrighted: false,
      artist: raw.artist, credit: raw.credit, archivedLabeler: raw.archivedLabeler || '', archivedNdc: raw.archivedNdc || '',
      sourceDate: raw.sourceDate || (raw.provider === 'wikimedia_nlm' ? '2010/2011 (Wikimedia Commons PD US NIH upload)' : ''),
      archiveDate: raw.archiveDate || (raw.provider === 'github_nlm_pillbox' ? '2020-08' : '2010/2011'),
      continuityStatus: raw.continuityStatus || '',
      labelerChanged: raw.labelerChanged === true,
      associationConfidence, matchFields,
      ...(raw.sourceProductNdc && raw.sourceProductNdc !== raw.productNdc ? {
        sourceProductNdc: raw.sourceProductNdc,
        relationship: raw.relationship && typeof raw.relationship === 'object' ? raw.relationship : null,
      } : {}),
      verificationNotes: Array.isArray(raw.verificationNotes) ? raw.verificationNotes.map(String).slice(0, 10) : [],
      ...(provenance ? { provenance } : {}),
      expected: raw.expected, views,
    },
  }
}

/**
 * Build a public catalog from curated source metadata plus the current dataset.
 * Any association that no longer matches, duplicate references, or unapproved
 * license is quarantined (excluded from public photos).
 */
export function buildPublicCatalog({ records, manifest, sourcePhotos, associationsSource = null, previousCatalog = null, remoteResults = null, now = new Date().toISOString() }) {
  const byNdc = new Map(records.map((r) => [r.productNdc, r]))
  const active = []
  const quarantined = []
  const seenIds = new Set()
  const seenUrls = new Map()
  const compactExpected = (e) => {
    const out = {}
    for (const key of ['imprint', 'imprintCompact', 'colors', 'shapes', 'sizeMm', 'scoreValue', 'strength', 'dosageForm', 'activeIngredients']) {
      const value = e?.[key]
      if (value == null) continue
      if (Array.isArray(value) && value.length === 0) continue
      if (typeof value === 'string' && value === '') continue
      out[key] = value
    }
    return out
  }
  const compactViews = (views) => views.map((v) => ({
    id: v.id,
    label: v.label,
    url: v.url,
    pageUrl: v.pageUrl || null,
    bytes: Number.isFinite(v.bytes) ? v.bytes : null,
  }))
  for (const raw of Array.isArray(sourcePhotos) ? sourcePhotos : []) {
    const cleaned = cleanSourcePhoto(raw)
    if (cleaned.error) { quarantined.push({ id: raw?.id || 'unknown', productNdc: raw?.productNdc || '', reason: cleaned.error }); continue }
    const photo = cleaned.value
    if (seenIds.has(photo.id)) { quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'duplicate_photo_id' }); continue }
    seenIds.add(photo.id)
    const record = byNdc.get(photo.productNdc)
    if (!record) { quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'record_missing' }); continue }
    if (!verifyPhotoAssociation({ ...photo, status: 'active' }, record)) { quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'record_characteristics_changed' }); continue }
    let verifiedAt = now
    let views = photo.views
    const remote = remoteResults && typeof remoteResults === 'object' ? remoteResults[photo.id] : null
    if (remote) {
      if (remote.error || remote.unavailable) {
        // Temporary provider outage: preserve previous verified metadata.
        const prev = previousCatalog?.photos?.find?.((p) => p.id === photo.id)
        verifiedAt = prev?.verifiedAt || now
      } else if (remote.removed) {
        quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'remote_photo_removed' }); continue
      } else if (remote.changed) {
        quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'remote_photo_changed' }); continue
      } else if (remote.metadata) {
        const m = remote.metadata
        // Commons metadata carries license fields; the GitHub mirror remote check
        // only verifies file presence/byte size because the public-domain basis is
        // the NLM Government-work provenance verified at discovery time.
        if (m.license !== undefined && (m.license !== 'Public domain' || String(m.licenseCode || '').toLowerCase() !== 'pd' || m.copyrighted === true)) {
          quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'remote_license_changed' }); continue
        }
        if (m.url && photoHostAllowed(photo.provider, m.url, 'image')) {
          views = views.map((v, i) => i === 0 ? { ...v, url: m.url, bytes: Number.isFinite(m.bytes) ? m.bytes : v.bytes, width: Number.isFinite(m.width) ? m.width : v.width, height: Number.isFinite(m.height) ? m.height : v.height } : v)
        }
        if (m.pageUrl && photoHostAllowed(photo.provider, m.pageUrl, 'page')) {
          views = views.map((v) => ({ ...v, pageUrl: m.pageUrl }))
        }
        verifiedAt = now
      }
    } else if (previousCatalog?.photos) {
      const prev = previousCatalog.photos.find((p) => p.id === photo.id && p.verifiedAt)
      if (prev && previousCatalog.generatedAt === now) verifiedAt = prev.verifiedAt
    }
    let duplicate = false
    for (const v of views) {
      if (seenUrls.has(v.url)) { duplicate = true; break }
    }
    if (duplicate) { quarantined.push({ id: photo.id, productNdc: photo.productNdc, reason: 'duplicate_photo_url' }); continue }
    for (const v of views) seenUrls.set(v.url, photo.id)
    const continuityStatus = photo.associationConfidence === 'verified_historical_product_association'
      ? 'verified_historical_product'
      : 'verified_current_product'
    active.push({
      id: photo.id, status: 'active', provider: photo.provider, productNdc: photo.productNdc, name: photo.name,
      continuityStatus,
      matchMethod: 'ndc_normalized_v2',
      expected: compactExpected(photo.expected),
      labelerName: record.labelerName || '',
      archivedLabeler: photo.archivedLabeler || '',
      federalSchedule: record.federalSchedule || null,
      kansasSchedule: record.kansasSchedule || null,
      archiveDate: photo.archiveDate || '',
      ...(photo.sourceProductNdc && photo.sourceProductNdc !== photo.productNdc ? {
        sourceProductNdc: photo.sourceProductNdc,
        relationship: photo.relationship || null,
      } : {}),
      ...(photo.provenance ? { provenance: photo.provenance } : {}),
      verifiedAt,
      views: compactViews(views),
    })
  }
  // Shared photograph associations: verified SPL document relationships for
  // repackaged/relabeled products that reference a canonical approved photo.
  const activeById = new Map(active.map((p) => [p.id, p]))
  const activeByNdc = new Map(active.map((p) => [p.productNdc, p]))
  const associations = []
  const seenAssocIds = new Set()
  const seenAssocNdcs = new Set()
  const sourceAssociations = Array.isArray(associationsSource?.associations) ? associationsSource.associations : []
  for (const raw of sourceAssociations) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9._:-]{2,159}$/i.test(raw.id)) {
      quarantined.push({ id: raw?.id || 'unknown_association', productNdc: raw?.productNdc || '', reason: 'invalid_association_entry' }); continue
    }
    if (seenAssocIds.has(raw.id)) { quarantined.push({ id: raw.id, productNdc: raw.productNdc || '', reason: 'duplicate_association_id' }); continue }
    seenAssocIds.add(raw.id)
    if (typeof raw.productNdc !== 'string' || !/^\d{4,5}-\d{3,4}$/.test(raw.productNdc) || typeof raw.sourceProductNdc !== 'string' || !/^\d{4,5}-\d{3,4}$/.test(raw.sourceProductNdc)) {
      quarantined.push({ id: raw.id, productNdc: raw.productNdc || '', reason: 'invalid_association_ndc' }); continue
    }
    if (seenAssocNdcs.has(raw.productNdc) || activeByNdc.has(raw.productNdc)) {
      quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'duplicate_or_direct_target_record' }); continue
    }
    const record = byNdc.get(raw.productNdc)
    if (!record) { quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'associated_record_missing' }); continue }
    const sourcePhoto = activeById.get(raw.photoId)
    if (!sourcePhoto) { quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'source_photo_quarantined_or_missing' }); continue }
    if (raw.expected !== undefined && (!raw.expected || typeof raw.expected !== 'object')) {
      quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'association_evidence_missing' }); continue
    }
    if (!raw.relationship || typeof raw.relationship !== 'object') {
      quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'association_evidence_missing' }); continue
    }
    if (!verifySharedPhotoAssociation(raw, sourcePhoto, record)) {
      quarantined.push({ id: raw.id, productNdc: raw.productNdc, reason: 'association_characteristics_or_relationship_changed' }); continue
    }
    let verifiedAt = now
    if (previousCatalog?.associations) {
      const prev = previousCatalog.associations.find?.((a) => a.id === raw.id && a.verifiedAt)
      if (prev) verifiedAt = prev.verifiedAt
    }
    const rel = raw.relationship
    const activities = Array.isArray(rel.repackagerActivities) ? rel.repackagerActivities.map(String).slice(0, 8) : []
    const compactRel = {
      type: rel.type,
      sourceNdcs: Array.isArray(rel.sourceNdcs) ? rel.sourceNdcs.map(String).slice(0, 24) : [],
      splSetId: String(rel.splSetId || ''),
      splVersion: rel.splVersion ? String(rel.splVersion) : null,
      effectiveDate: rel.effectiveDate ? String(rel.effectiveDate) : null,
      ...(rel.type === 'pillbox_exact_sha256_identical_spl_submission' ? {
        sha256: String(rel.sha256 || ''),
        archiveBytes: Number.isFinite(rel.archiveBytes) ? rel.archiveBytes : null,
        nlmCreatedFile: String(rel.nlmCreatedFile || ''),
        splSubmittedFile: String(rel.splSubmittedFile || ''),
        nlmSourceNdcs: Array.isArray(rel.nlmSourceNdcs) ? rel.nlmSourceNdcs.map(String).slice(0, 8) : [],
        splLabeler: String(rel.splLabeler || ''),
      } : {}),
    }
    if (activities.length) compactRel.repackagerActivities = activities
    if (rel.type === 'spl_multilevel_equivalent_source_ndc') {
      compactRel.chain = Array.isArray(rel.chain) ? rel.chain.slice(0, 8).map((e) => ({
        fromProductNdc: String(e?.fromProductNdc || ''), toProductNdc: String(e?.toProductNdc || ''),
        splSetId: String(e?.splSetId || ''), splVersion: e?.splVersion ? String(e.splVersion) : null,
        effectiveDate: e?.effectiveDate ? String(e.effectiveDate) : null,
      })) : []
    }
    associations.push({
      id: raw.id,
      photoId: raw.photoId,
      productNdc: raw.productNdc,
      sourceProductNdc: raw.sourceProductNdc,
      name: raw.name || record.brandName || record.genericName || sourcePhoto.name || '',
      labelerName: raw.labelerName || record.labelerName || '',
      continuityStatus: record.historical === true ? 'verified_historical_product' : 'verified_current_product',
      federalSchedule: record.federalSchedule || null,
      kansasSchedule: record.kansasSchedule || null,
      relationship: compactRel,
      ...(rel.type === 'pillbox_exact_sha256_identical_spl_submission' ? { matchMethod: 'pillbox_exact_sha256_duplicate_v1' } : {}),
      matchedFields: Array.isArray(raw.matchedFields) ? raw.matchedFields.slice(0, 16).map(String) : [],
      verifiedAt,
    })
    seenAssocNdcs.add(raw.productNdc)
  }
  const media = computeMediaAudit(records)
  const searchable = Number(manifest?.counts?.searchablePillRecords ?? records.filter((r) => r.searchable !== false).length)
  const recordIdsWithPhoto = new Set([...active.map((p) => p.productNdc), ...associations.map((a) => a.productNdc)])
  const viewBytes = active.flatMap((p) => p.views.map((v) => v.bytes)).filter((n) => Number.isFinite(n))
  const providerCounts = {}
  for (const p of active) providerCounts[p.provider] = (providerCounts[p.provider] || 0) + 1
  const providerReferenceCounts = { ...providerCounts }
  const associationProviderCounts = {}
  for (const assoc of associations) {
    const provider = activeById.get(assoc.photoId)?.provider || 'unknown'
    providerReferenceCounts[provider] = (providerReferenceCounts[provider] || 0) + 1
    associationProviderCounts[provider] = (associationProviderCounts[provider] || 0) + 1
  }
  const providersByRecord = new Map()
  for (const p of active) {
    if (!providersByRecord.has(p.productNdc)) providersByRecord.set(p.productNdc, new Set())
    providersByRecord.get(p.productNdc).add(p.provider)
  }
  const recordsSupplementedByOtherApprovedProviders = [...providersByRecord.values()].filter((s) => s.size > 1).length
  const historicalRecordIds = new Set([
    ...active.filter((p) => p.continuityStatus === 'verified_historical_product').map((p) => p.productNdc),
    ...associations.filter((a) => a.continuityStatus === 'verified_historical_product').map((a) => a.productNdc),
  ])
  const allReferences = [...active, ...associations]
  const sharedLabelerChanged = associations.filter((a) => normalizedLabeler(a.labelerName) !== normalizedLabeler(activeById.get(a.photoId)?.labelerName)).length
  const exactDuplicateAssociations = associations.filter((a) => a.relationship?.type === 'pillbox_exact_sha256_identical_spl_submission')
  const repackagedAssociations = associations.filter((a) => a.relationship?.type !== 'pillbox_exact_sha256_identical_spl_submission')
  const stats = {
    ...media,
    searchableRecords: searchable,
    approvedProviderCount: APPROVED_PHOTO_PROVIDER_IDS.length,
    uniqueApprovedPhotographs: active.length,
    approvedRepackagedAssociations: repackagedAssociations.length,
    approvedExactDuplicateAssociations: exactDuplicateAssociations.length,
    approvedAssociationsTotal: associations.length,
    recordsWithSharedVerifiedPhotograph: associations.length,
    sourcePhotographsReused: new Set(associations.map((a) => a.photoId)).size,
    approvedPhotoReferences: active.length + associations.length,
    approvedPhotoViews: active.reduce((n, p) => n + p.views.length, 0),
    approvedPhotographsByProvider: providerCounts,
    approvedAssociationsByProvider: associationProviderCounts,
    approvedPhotoReferencesByProvider: providerReferenceCounts,
    recordsWithApprovedVerifiedPhotograph: recordIdsWithPhoto.size,
    recordsWithVerifiedCurrentProductAssociation: allReferences.filter((p) => p.continuityStatus === 'verified_current_product').length,
    recordsWithVerifiedHistoricalProductAssociation: historicalRecordIds.size,
    recordsWithVerifiedHistoricalContinuity: allReferences.filter((p) => p.continuityStatus === 'verified_historical_product').length,
    recordsWithLabelerChange: active.filter((p) => !!p.archivedLabeler && normalizedLabeler(p.archivedLabeler) !== normalizedLabeler(p.labelerName)).length + sharedLabelerChanged,
    recordsWithMultipleApprovedPhotographViews: active.filter((p) => p.views.length > 1).length,
    recordsSupplementedByOtherApprovedProviders,
    recordsWithoutApprovedPhotograph: Math.max(0, searchable - recordIdsWithPhoto.size),
    recordsWithUnresolvedDailyMedPhotographPermissions: media.recordsWithDailyMedLabelMediaMetadata,
    quarantinedOrRejectedAssociations: quarantined.length,
    duplicateApprovedPhotoReferences: 0,
    coveragePctOfSearchableRecords: searchable ? Math.round((recordIdsWithPhoto.size / searchable) * 1000000) / 10000 : 0,
    averagePhotoBytes: viewBytes.length ? Math.round(viewBytes.reduce((a, b) => a + b, 0) / viewBytes.length) : 0,
    minPhotoBytes: viewBytes.length ? Math.min(...viewBytes) : 0,
    maxPhotoBytes: viewBytes.length ? Math.max(...viewBytes) : 0,
    coverageNote: `Coverage reflects only photographs with an approved reuse license and verified NDC + physical/ingredient association (documented normalization/tolerances), including documented SPL-equivalent repackaged/relabeled product references to the same verified source photograph. NLM Pillbox image_source=NLM photographs are public-domain U.S. Government works; labeler SPL-submitted files are included only when byte-for-byte identical by verified archive SHA-256/byte-size to an NLM-created archive photograph and strictly matched; all other SPL/labeler photographs remain unresolved and excluded. DailyMed label media metadata (${media.recordsWithDailyMedLabelMediaMetadata.toLocaleString('en-US')} records) is not counted as usable because permissions are unresolved and pill-photo associations are unverified.`,
  }
  return {
    catalog: {
      schema: 1,
      generatedAt: now,
      verifiedAt: allReferences.reduce((latest, p) => (p.verifiedAt > latest ? p.verifiedAt : latest), ''),
      disclaimer: PHOTO_DISCLAIMER,
      privacyNote: PHOTO_PRIVACY_NOTE,
      providers: approvedProvidersSummary(),
      photos: active,
      associations,
      associationMatchMethod: 'repackaged_equivalent_v1',
      associationEvidenceSource: 'DailyMed SPL XML manufacturedProduct/asEquivalentEntity/definingMaterialKind/code (NDC codeSystem 2.16.840.1.113883.6.69)',
      associationLegalBasis: 'Target DailyMed SPL documents an equivalent source product NDC under 21 CFR 207.53; source product has separately approved photograph; strict physical/ingredient/dosage-form match verified.',
      exactDuplicateAssociationMatchMethod: 'pillbox_exact_sha256_duplicate_v1',
      exactDuplicateAssociationEvidenceSource: 'NLM Pillbox 2020 archive hash manifest (SHA-256 and byte size exact match between an image_source=NLM row file and a labeler SPL-submission file) plus strict target NDC and physical characteristic verification; no perceptual matching is used for approval.',
      exactDuplicateAssociationLegalBasis: 'The labeler SPL-submitted file is byte-for-byte identical to an NLM-created U.S. Government work in the official archive; the copy is attributed to the NLM-created original and does not create a separate copyright in the identical copy.',
      stats,
    },
    quarantined,
    audit: { ...media, active: active.length, quarantined: quarantined.length },
  }
}
