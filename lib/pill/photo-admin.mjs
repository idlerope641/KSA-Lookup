// Pure search/filter/pagination helpers for the administrator Pill Photographs
// reference list. Keeps thousands of references manageable without changing
// server-side authorization or the persisted disabledPhotoIds semantics.

function norm(value) { return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim() }
function compact(value) { return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '') }
function normalizedLabeler(value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\b(?:INC|LLC|LTD|CORP|CORPORATION|COMPANY|CO|PHARMACEUTICALS?|PHARMA|USA|US|LP|PLC)\b/g, ' ').replace(/\s+/g, ' ').trim()
}

export const PHOTO_ADMIN_PAGE_SIZE = 50

export function adminPhotoImprint(photo) {
  return photo?.imprint || photo?.expected?.imprint || photo?.expected?.imprintCompact || ''
}

export function adminPhotoLabelerChanged(photo) {
  if (photo?.labelerChanged === true) return true
  const other = photo?.archivedLabeler || photo?.sourceLabelerName
  if (!other || !photo?.labelerName) return false
  return normalizedLabeler(other) !== normalizedLabeler(photo.labelerName)
}

export function adminPhotoLicenseStatus(photo) {
  if (photo?.licenseStatus) return photo.licenseStatus
  if (photo?.provider === 'wikimedia_nlm' || photo?.provider === 'github_nlm_pillbox') return 'Public domain (U.S. Government work)'
  return 'Unapproved / unknown'
}

export function adminPhotoHaystack(photo) {
  return [
    photo?.name, photo?.productNdc, adminPhotoImprint(photo),
    photo?.expected?.imprintCompact, photo?.labelerName, photo?.archivedLabeler, photo?.sourceLabelerName,
    photo?.provider, photo?.id, photo?.photoId, photo?.photographId, photo?.federalSchedule, photo?.kansasSchedule,
    photo?.continuityStatus, photo?.archiveDate, photo?.sourceDate, photo?.matchMethod, photo?.verifiedAt,
    photo?.sourceProductNdc, photo?.rowType, photo?.relationship?.type, photo?.relationship?.splSetId,
    photo?.relationship?.evidenceUrl, photo?.relationship?.sha256, photo?.relationship?.nlmCreatedFile, photo?.relationship?.splSubmittedFile, photo?.relationship?.splLabeler,
    photo?.provenance?.origin, photo?.provenance?.basis, photo?.provenance?.sha256, photo?.provenance?.nlmCreatedFile, photo?.provenance?.splSubmittedFile, photo?.provenance?.nlmSourceNdc,
    ...(Array.isArray(photo?.relationship?.sourceNdcs) ? photo.relationship.sourceNdcs : []), ...(Array.isArray(photo?.relationship?.nlmSourceNdcs) ? photo.relationship.nlmSourceNdcs : []),
    ...(Array.isArray(photo?.relationship?.chain) ? photo.relationship.chain.map((e) => `${e?.fromProductNdc} ${e?.toProductNdc} ${e?.splSetId || ''}`) : []),
  ].filter(Boolean).join(' ')
}

export function photoMatchesAdminQuery(photo, query) {
  const q = norm(query)
  if (!q) return true
  const hay = norm(adminPhotoHaystack(photo))
  const hayCompact = compact(hay)
  return q.split(' ').filter(Boolean).every((token) => hay.includes(token) || hayCompact.includes(compact(token)))
}

export function photoMatchesAdminFilters(photo, { query = '', provider = 'all', schedule = 'all', status = 'all' } = {}) {
  if (!photo) return false
  if (!photoMatchesAdminQuery(photo, query)) return false
  if (provider && provider !== 'all' && photo.provider !== provider) return false
  if (schedule && schedule !== 'all') {
    if (schedule.startsWith('federal:')) {
      if (photo.federalSchedule !== schedule.slice('federal:'.length)) return false
    } else if (schedule.startsWith('kansas:')) {
      if (photo.kansasSchedule !== schedule.slice('kansas:'.length)) return false
    } else if (schedule === 'controlled') {
      if (!photo.federalSchedule && !photo.kansasSchedule) return false
    } else if (schedule === 'none') {
      if (photo.federalSchedule || photo.kansasSchedule) return false
    } else return false
  }
  if (status && status !== 'all') {
    const historical = photo.continuityStatus === 'verified_historical_product' || (photo.continuityStatus === undefined && photo.historical === true)
    if (status === 'labeler_changed') { if (!adminPhotoLabelerChanged(photo)) return false }
    else if (status === 'historical') { if (!historical) return false }
    else if (status === 'current') { if (historical) return false }
    else if (status === 'repackaged' || status === 'shared') { if (photo.rowType !== 'association' && photo.sharedPhotograph !== true) return false }
    else if (status === 'direct') { if (photo.rowType === 'association' || photo.sharedPhotograph === true) return false }
    else if (status === 'exact_archive_duplicate') { if (!(photo.relationship?.type === 'pillbox_exact_sha256_identical_spl_submission' || photo.provenance?.origin === 'nlm_pillbox_exact_sha256_duplicate_in_spl')) return false }
    else if (status === 'verified_current_product' || status === 'verified_historical_product') {
      if (photo.continuityStatus !== status) return false
    } else return false
  }
  return true
}

export function filterAdminPhotos(photos, filters = {}) {
  return (Array.isArray(photos) ? photos : []).filter((p) => photoMatchesAdminFilters(p, filters))
}

export function paginateAdminPhotos(photos, requestedPage = 0, pageSize = PHOTO_ADMIN_PAGE_SIZE) {
  const size = Math.max(1, Math.min(200, Number(pageSize) || PHOTO_ADMIN_PAGE_SIZE))
  const total = Array.isArray(photos) ? photos.length : 0
  const pages = Math.max(1, Math.ceil(total / size))
  const page = Math.max(0, Math.min(pages - 1, Number.isInteger(requestedPage) ? requestedPage : 0))
  const start = page * size
  return {
    page, pageSize: size, pages, total, start,
    end: Math.min(total, start + size),
    items: (Array.isArray(photos) ? photos : []).slice(start, start + size),
  }
}

/**
 * Flatten direct photographs and shared repackaged associations into one
 * admin registry row shape. Shared rows use the association id for individual
 * disabling; disabling the source photograph row disables all sharing rows.
 */
export function buildAdminPhotoRows(catalog) {
  const photos = Array.isArray(catalog?.photos) ? catalog.photos : []
  const byId = new Map(photos.map((p) => [p.id, p]))
  const rows = photos.map((p) => ({
    ...p,
    rowType: 'photograph',
    photographId: p.id,
    licenseStatus: adminPhotoLicenseStatus(p),
    sharedPhotograph: false,
  }))
  for (const a of Array.isArray(catalog?.associations) ? catalog.associations : []) {
    const src = byId.get(a?.photoId)
    if (!a || !src) continue
    rows.push({
      ...a,
      rowType: 'association',
      provenance: src.provenance || a.provenance || null,
      photographId: a.photoId,
      provider: src.provider,
      views: src.views,
      archivedLabeler: src.archivedLabeler,
      sourceLabelerName: src.labelerName || src.archivedLabeler || '',
      sourceDate: src.sourceDate,
      archiveDate: src.archiveDate,
      historical: src.historical,
      matchMethod: a.matchMethod || 'repackaged_equivalent_v1',
      matchConfidence: a.continuityStatus === 'verified_historical_product' ? 'verified_historical_product_association' : 'verified_product_association',
      licenseStatus: adminPhotoLicenseStatus(src),
      sharedPhotograph: true,
      labelerChanged: adminPhotoLabelerChanged({ labelerName: a.labelerName, sourceLabelerName: src.labelerName || src.archivedLabeler || '' }),
    })
  }
  return rows
}
