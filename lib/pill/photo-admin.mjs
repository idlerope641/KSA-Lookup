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
  if (!photo?.archivedLabeler || !photo?.labelerName) return false
  return normalizedLabeler(photo.archivedLabeler) !== normalizedLabeler(photo.labelerName)
}

export function adminPhotoHaystack(photo) {
  return [
    photo?.name, photo?.productNdc, adminPhotoImprint(photo),
    photo?.expected?.imprintCompact, photo?.labelerName, photo?.archivedLabeler,
    photo?.provider, photo?.id, photo?.federalSchedule, photo?.kansasSchedule,
    photo?.continuityStatus, photo?.archiveDate, photo?.sourceDate,
    photo?.matchMethod, photo?.verifiedAt,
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
