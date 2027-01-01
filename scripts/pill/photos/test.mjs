// Permanent regression tests for online-only Pill Photographs: provider policy,
// permissions, matching, catalog maintenance, privacy, CSP and admin controls.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeIndex } from '../../../lib/pill/codec.mjs'
import {
  PHOTO_PROVIDERS, APPROVED_PHOTO_PROVIDER_IDS, PHOTO_DISCLAIMER, PHOTO_PRIVACY_NOTE, PHOTO_UNAVAILABLE, PHOTO_OFFLINE, PHOTO_POLICY_UNAVAILABLE,
  getPhotoProvider, isApprovedPhotoProvider, photoHostAllowed, validatePhotoConfig, validatePhotoCatalog,
  verifyPhotoAssociation, resolveApprovedPhotos, approvedProvidersSummary,
} from '../../../lib/pill/photos-registry.mjs'
import { buildPublicCatalog, computeMediaAudit } from '../../../lib/pill/photos-catalog.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
let passed = 0, failed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 320) : '')) }
}

const manifest = JSON.parse(read('public/pill-identifier/manifest.json'))
const records = decodeIndex(JSON.parse(read('public/pill-identifier/search-index.json')))
const source = JSON.parse(read('data/pill-identifier/photo-catalog-source.json'))
const catalog = JSON.parse(read('public/pill-identifier/photos/catalog.json'))
const maintenance = JSON.parse(read('data/pill-identifier/photo-maintenance.json'))

// ---- Provider permission model ----
check('only wikimedia_nlm is approved for public on-demand photographs', APPROVED_PHOTO_PROVIDER_IDS.length === 1 && APPROVED_PHOTO_PROVIDER_IDS[0] === 'wikimedia_nlm' && isApprovedPhotoProvider('wikimedia_nlm') && !isApprovedPhotoProvider('dailymed'))
check('DailyMed is documented as unresolved permissions and excluded', getPhotoProvider('dailymed')?.approved === false && getPhotoProvider('dailymed')?.permissionStatus === 'unresolved_permissions' && /written permission|reuse|embedding/i.test(getPhotoProvider('dailymed')?.permissionSummary || ''))
check('Pillbox archive, RxIMAGE, FDA, DEA, manufacturer and commercial sites are documented/excluded', ['nlm_pillbox_archive', 'rximage', 'fda_public_domain', 'dea_public_domain', 'manufacturer_permissioned', 'commercial_identifiers'].every((id) => getPhotoProvider(id)?.approved === false && getPhotoProvider(id)?.permissionSummary))
check('approved provider uses explicit Public domain (PD US NIH/NLM Pillbox) attribution only', /NLM Pillbox/.test(getPhotoProvider('wikimedia_nlm')?.attribution || '') && /Public domain/.test(getPhotoProvider('wikimedia_nlm')?.permissionSummary || ''))
check('provider approval summary marks approved/excluded status and blocked reasons', approvedProvidersSummary().length === PHOTO_PROVIDERS.length && approvedProvidersSummary().filter((p) => p.approved).length === 1 && approvedProvidersSummary().filter((p) => !p.approved).every((p) => p.blockedReason))

// ---- URL allowlist validation ----
const goodImg = 'https://upload.wikimedia.org/wikipedia/commons/0/0a/006035339lg_Prednisone_20_MG_Oral_Tablet.jpg'
const goodPage = 'https://commons.wikimedia.org/wiki/File:006035339lg_Prednisone_20_MG_Oral_Tablet.jpg'
check('approved Wikimedia image/page URLs pass allowlist', photoHostAllowed('wikimedia_nlm', goodImg, 'image') && photoHostAllowed('wikimedia_nlm', goodPage, 'page'))
check('non-HTTPS, credential, alternate-host, path-traversal, data/javascript and unapproved-provider URLs fail', [
  'http://upload.wikimedia.org/wikipedia/commons/a.jpg',
  'https://user:pass@upload.wikimedia.org/wikipedia/commons/a.jpg',
  'https://upload.wikimedia.org.evil.example/wikipedia/commons/a.jpg',
  'https://evil.example/wikipedia/commons/a.jpg',
  'https://upload.wikimedia.org/wikipedia/commons/../secret.jpg',
  'https://upload.wikimedia.org/other/a.jpg',
  'javascript:alert(1)', 'data:image/jpeg;base64,AAAA', '',
  'https://dailymed.nlm.nih.gov/dailymed/image.cfm?setid=x&name=y.jpg',
].every((url) => url === '' || !photoHostAllowed('wikimedia_nlm', url, 'image')) && !photoHostAllowed('wikimedia_nlm', 'https://dailymed.nlm.nih.gov/dailymed/image.cfm', 'image') && !photoHostAllowed('dailymed', 'https://dailymed.nlm.nih.gov/dailymed/image.cfm', 'image'))
check('page allowlist requires Commons File page path', photoHostAllowed('wikimedia_nlm', goodPage, 'page') && !photoHostAllowed('wikimedia_nlm', 'https://commons.wikimedia.org/wiki/Main_Page', 'page') && !photoHostAllowed('wikimedia_nlm', goodImg, 'page'))

// ---- Config fail-closed + policy ----
const validCfg = { schema: 1, enabled: true, providers: { wikimedia_nlm: true }, disabledPhotoIds: [], updatedAt: '2027-01-01T00:00:00.000Z' }
check('valid server config accepted', validatePhotoConfig(validCfg)?.enabled === true && validatePhotoConfig(validCfg)?.providers.wikimedia_nlm === true)
check('invalid/missing/unapproved-provider config fails closed', [null, {}, { schema: 2, enabled: true, providers: { wikimedia_nlm: true }, disabledPhotoIds: [] }, { schema: 1, enabled: 'true', providers: { wikimedia_nlm: true }, disabledPhotoIds: [] }, { schema: 1, enabled: true, providers: { wikimedia_nlm: true, dailymed: true }, disabledPhotoIds: [] }, { schema: 1, enabled: true, providers: {}, disabledPhotoIds: [] }, { schema: 1, enabled: true, providers: { wikimedia_nlm: true }, disabledPhotoIds: 'x' }, { schema: 1, enabled: true, providers: { wikimedia_nlm: true }, disabledPhotoIds: ['../bad'] }].every((c) => validatePhotoConfig(c) === null))
const recPred = records.find((r) => r.productNdc === '0603-5339')
const recBen = records.find((r) => r.productNdc === '0185-0277')
const resolvedPred = resolveApprovedPhotos({ config: validCfg, catalog, record: recPred })
check('approved config resolves verified photo for NDC 0603-5339 with exact association', resolvedPred.ok && resolvedPred.photos.length === 1 && resolvedPred.photos[0].productNdc === '0603-5339' && resolvedPred.photos[0].views.length === 1 && resolvedPred.photos[0].views[0].licenseCode === 'pd')
const resolvedBen = resolveApprovedPhotos({ config: validCfg, catalog, record: recBen })
check('approved config resolves verified photo for NDC 0185-0277 with exact association', resolvedBen.ok && resolvedBen.photos.length === 1 && resolvedBen.photos[0].productNdc === '0185-0277')
check('global kill switch disables resolution', resolveApprovedPhotos({ config: { ...validCfg, enabled: false }, catalog, record: recPred }).ok === false && resolveApprovedPhotos({ config: { ...validCfg, enabled: false }, catalog, record: recPred }).reason === 'disabled')
check('provider toggle disables resolution', resolveApprovedPhotos({ config: { ...validCfg, providers: { wikimedia_nlm: false } }, catalog, record: recPred }).ok === false)
check('individual photo reference disable excludes that photo', resolveApprovedPhotos({ config: { ...validCfg, disabledPhotoIds: [resolvedPred.photos[0].id] }, catalog, record: recPred }).ok === false && resolveApprovedPhotos({ config: { ...validCfg, disabledPhotoIds: [resolvedPred.photos[0].id] }, catalog, record: recBen }).ok === true)
check('invalid config and missing catalog fail closed', resolveApprovedPhotos({ config: null, catalog, record: recPred }).reason === 'config_unavailable' && resolveApprovedPhotos({ config: validCfg, catalog: null, record: recPred }).reason === 'catalog_unavailable')
check('records without approved photos return Photograph unavailable', resolveApprovedPhotos({ config: validCfg, catalog, record: records.find((r) => r.productNdc === '0002-1717') }).reason === 'no_photo' && resolveApprovedPhotos({ config: validCfg, catalog, record: records.find((r) => r.productNdc === '0002-1717') }).message === PHOTO_UNAVAILABLE)
check('association mismatch (different color or imprint) prevents display', resolveApprovedPhotos({ config: validCfg, catalog, record: { ...recPred, colors: ['BLUE'] } }).ok === false && resolveApprovedPhotos({ config: validCfg, catalog, record: { ...recPred, imprintCompact: 'WRONG' } }).ok === false && verifyPhotoAssociation(catalog.photos[0], { ...recPred, sizeMm: 99 }) === false)
check('multiple views are preserved for approved photos', (() => { const cat2 = JSON.parse(JSON.stringify(catalog)); cat2.photos[0].views.push({ ...cat2.photos[0].views[0], id: 'reverse', label: 'Reverse', url: 'https://upload.wikimedia.org/wikipedia/commons/0/0a/006035339lg_Prednisone_20_MG_Oral_Tablet.jpg' }); const r = resolveApprovedPhotos({ config: validCfg, catalog: cat2, record: recPred }); return r.ok && r.photos[0].views.length === 2 && r.photos[0].views[1].label === 'Reverse' })())
check('license/attribution missing on a view prevents use', (() => { const cat2 = JSON.parse(JSON.stringify(catalog)); cat2.photos[0].views[0].license = 'All rights reserved'; return resolveApprovedPhotos({ config: validCfg, catalog: cat2, record: recPred }).ok === false })())
check('fail-closed messages and notice texts are exact and professional', PHOTO_OFFLINE === 'An internet connection is required to view medication photographs.' && PHOTO_UNAVAILABLE === 'Photograph unavailable for this medication.' && PHOTO_POLICY_UNAVAILABLE === 'Photograph viewing is currently unavailable. Try again later.' && PHOTO_DISCLAIMER.startsWith('Medication photographs are provided for preliminary visual reference only.') && /IP address/.test(PHOTO_PRIVACY_NOTE))

// ---- Catalog and maintenance ----
const built = buildPublicCatalog({ records, manifest, sourcePhotos: source.photos, previousCatalog: null, now: '2027-01-01T00:00:00.000Z' })
const semantic = (c) => JSON.stringify({ photos: (c.photos || []).map((p) => ({ ...p, verifiedAt: '' })), stats: c.stats || {}, providers: c.providers || [], disclaimer: c.disclaimer || '' })
check('published catalog matches dataset/source verification and has no quarantined entries', built.quarantined.length === 0 && catalog.photos.length === 2 && semantic(built.catalog) === semantic(catalog) && catalog.stats.recordsWithApprovedVerifiedPhotograph === 2)
check('catalog metadata is small and contains zero photo files in pill assets', fs.statSync(path.join(ROOT, 'public/pill-identifier/photos/catalog.json')).size < 50000 && (() => { const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]); return !walk(path.join(ROOT, 'public/pill-identifier')).some((f) => /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i.test(f)) })())
check('catalog photo entries carry NLM public-domain license evidence, NLM attribution, verified NDC and all physical/ingredient criteria', catalog.photos.every((p) => p.provider === 'wikimedia_nlm' && p.license === 'Public domain' && p.licenseCode === 'pd' && /NLM Pillbox/.test(p.credit) && p.artist === 'NLM' && p.views.every((v) => v.license === 'Public domain' && v.licenseCode === 'pd' && v.attribution.includes('NLM Pillbox') && photoHostAllowed('wikimedia_nlm', v.url, 'image') && photoHostAllowed('wikimedia_nlm', v.pageUrl, 'page')) && p.expected && p.matchMethod.includes('ndc_exact') && p.verificationNotes.length >= 3))
check('catalog coverage statistics are honest and distinguish label metadata from usable approved photos', catalog.stats.totalRecords === 48514 && catalog.stats.searchableRecords === manifest.counts.searchablePillRecords && catalog.stats.recordsWithDailyMedLabelMediaMetadata === 48103 && catalog.stats.recordsWithApprovedVerifiedPhotograph === 2 && catalog.stats.recordsWithUnresolvedDailyMedPhotographPermissions === 48103 && catalog.stats.recordsWithoutApprovedPhotograph === 48101 && catalog.stats.coveragePctOfSearchableRecords === 0.0042 && catalog.stats.approvedPhotoReferences === 2 && catalog.stats.recordsWithMultipleApprovedPhotographViews === 0 && catalog.stats.averagePhotoBytes === 292583 && catalog.stats.duplicateApprovedPhotoReferences === 0)
check('catalog disclaimer/privacy note are present verbatim', catalog.disclaimer === PHOTO_DISCLAIMER && catalog.privacyNote === PHOTO_PRIVACY_NOTE && /No photograph files/i.test(catalog.stats.coverageNote) === false && /not counted as usable/i.test(catalog.stats.coverageNote))
const mediaAudit = computeMediaAudit(records)
check('media audit counts metadata references, duplicates and heuristic candidate names without inflating usable coverage', mediaAudit.totalRecords === 48514 && mediaAudit.recordsWithDailyMedLabelMediaMetadata === 48103 && mediaAudit.uniqueDailyMedSetIdsWithLabelMediaMetadata === 33651 && mediaAudit.totalLabelMediaReferences === 249622 && mediaAudit.uniqueLabelMediaReferences === 68377 && mediaAudit.duplicateLabelMediaReferences === 181245 && mediaAudit.recordsWithPotentialDailyMedPillFilenameHeuristic === 6104 && mediaAudit.potentialDailyMedPillFilenameReferencesHeuristic === 24268)
check('maintenance report shows active public-domain catalog, no photo files stored, and quarantine none', maintenance.activePhotos === 2 && maintenance.quarantined.length === 0 && maintenance.photoFilesStored === 0 && maintenance.catalogMetadataBytes === fs.statSync(path.join(ROOT, 'public/pill-identifier/photos/catalog.json')).size && maintenance.lastRemoteCheckAt && maintenance.remoteCheck.performed === true && Object.values(maintenance.remoteCheck.results).every((r) => r.status === 'ok'))
// Synthetic maintenance failure/quarantine/outage cases
{
  const noRec = buildPublicCatalog({ records: records.filter((r) => r.productNdc !== '0603-5339'), manifest, sourcePhotos: source.photos, now: '2027-01-01T00:00:00.000Z' })
  check('maintenance quarantines a photo when its medication record disappears', noRec.catalog.photos.length === 1 && noRec.quarantined.length === 1 && noRec.quarantined[0].reason === 'record_missing')
  const changedColor = buildPublicCatalog({ records: records.map((r) => r.productNdc === '0603-5339' ? { ...r, colors: ['BLUE'] } : r), manifest, sourcePhotos: source.photos, now: '2027-01-01T00:00:00.000Z' })
  check('maintenance quarantines a photo when record characteristics change', changedColor.catalog.photos.length === 1 && changedColor.quarantined.some((q) => q.reason === 'record_characteristics_changed'))
  const badLicense = JSON.parse(JSON.stringify(source)); badLicense.photos[0].license = 'All rights reserved'
  const badLic = buildPublicCatalog({ records, manifest, sourcePhotos: badLicense.photos, now: '2027-01-01T00:00:00.000Z' })
  check('maintenance rejects unapproved license metadata', badLic.catalog.photos.length === 1 && badLic.quarantined.some((q) => q.reason === 'license_not_approved'))
  const badHost = JSON.parse(JSON.stringify(source)); badHost.photos[0].views[0].url = 'https://evil.example/pill.jpg'
  const badHostRes = buildPublicCatalog({ records, manifest, sourcePhotos: badHost.photos, now: '2027-01-01T00:00:00.000Z' })
  check('maintenance rejects disallowed photograph URLs', badHostRes.catalog.photos.length === 1 && badHostRes.quarantined.some((q) => q.reason === 'disallowed_image_url'))
  const dup = JSON.parse(JSON.stringify(source)); dup.photos[1].views[0].url = dup.photos[0].views[0].url
  const dupRes = buildPublicCatalog({ records, manifest, sourcePhotos: dup.photos, now: '2027-01-01T00:00:00.000Z' })
  check('maintenance detects duplicate photograph references', dupRes.catalog.photos.length === 1 && dupRes.quarantined.some((q) => q.reason === 'duplicate_photo_url'))
  const outage = buildPublicCatalog({ records, manifest, sourcePhotos: source.photos, previousCatalog: catalog, remoteResults: { [source.photos[0].id]: { error: 'HTTP 503' } }, now: '2027-02-01T00:00:00.000Z' })
  check('temporary remote outage preserves previously verified metadata', outage.catalog.photos.length === 2 && outage.quarantined.length === 0 && outage.catalog.photos[0].verifiedAt === catalog.photos[0].verifiedAt)
  const revoked = buildPublicCatalog({ records, manifest, sourcePhotos: source.photos, previousCatalog: catalog, remoteResults: { [source.photos[0].id]: { removed: true } }, now: '2027-02-01T00:00:00.000Z' })
  check('remote removal quarantines the photograph', revoked.catalog.photos.length === 1 && revoked.quarantined.some((q) => q.reason === 'remote_photo_removed'))
  const licChanged = buildPublicCatalog({ records, manifest, sourcePhotos: source.photos, previousCatalog: catalog, remoteResults: { [source.photos[0].id]: { metadata: { license: 'CC BY-NC', licenseCode: 'cc-by-nc', copyrighted: 'True' } } }, now: '2027-02-01T00:00:00.000Z' })
  check('remote license change quarantines the photograph', licChanged.catalog.photos.length === 1 && licChanged.quarantined.some((q) => q.reason === 'remote_license_changed'))
}

// ---- UI / client / infrastructure static checks ----
const viewer = read('app/pill-photo-viewer.tsx')
const client = read('lib/pill/photos.ts')
const pillUi = read('app/pill-identifier.tsx')
const admin = read('app/admin-panel.tsx')
const headers = read('public/_headers')
const sw = read('public/sw.js')
const sql = read('supabase/migrations/202701010015_pill_photo_config.sql')
const cloud = read('lib/cloud.ts')
check('medication details include a button labeled exactly View Pill Photograph', viewer.includes('View Pill Photograph') && pillUi.includes('PillPhotoViewerButton') && /large && <PillPhotoViewerButton record=\{record\} \/>/.test(pillUi) && !pillUi.includes('<img'))
check('viewer includes loading state, dismiss, enlarge/fit, multiple views, attribution and disclaimer', viewer.includes('Loading medication photograph…') && viewer.includes('onClick={closeDialog}') && /Enlarge/.test(viewer) && /Fit to screen/.test(viewer) && viewer.includes('data-photo-views') && viewer.includes('data-photo-attribution') && viewer.includes('data-photo-disclaimer') && viewer.includes('PHOTO_DISCLAIMER') && viewer.includes('PHOTO_PRIVACY_NOTE'))
check('viewer handles offline/unavailable/image error/retry/timeout/retry policy polling', viewer.includes('PHOTO_UNAVAILABLE') && viewer.includes('IMAGE_TIMEOUT_MS') && viewer.includes('onError=') && viewer.includes('data-photo-retry') && viewer.includes('recheckOpenPhotoPolicy') && viewer.includes('POLICY_POLL_MS'))
check('external image loads with no-referrer and no credentials; only approved host allowed', viewer.includes('referrerPolicy="no-referrer"') && !viewer.includes('crossOrigin') && !viewer.includes('use-credentials') && !/dangerouslySetInnerHTML/.test(viewer) && viewer.includes('data-photo-src'))
check('photographs are not preloaded before explicit click and not stored persistently', !/caches\.open|indexedDB|localStorage|sessionStorage/.test(client + viewer) && /loadApprovedPhotosForRecord\(record\)/.test(viewer) && !/new Image\(/.test(viewer + client) && !/preload/.test(client) && client.includes("cache: 'no-store'") && !viewer.includes('fetch('))
check('client policy uses server public config RPC and fail-closed messages', client.includes('pillPhotoPublicConfig') && client.includes('validatePhotoConfig') && client.includes('loadApprovedPhotosForRecord') && client.includes("reason: 'config_unavailable'") && client.includes('PHOTO_OFFLINE'))
check('CSP allows only approved Wikimedia image host (no DailyMed host, no broader connect-src)', /img-src[^;]*https:\/\/upload\.wikimedia\.org[^;]*;/.test(headers) && !/img-src[^;]*dailymed/.test(headers) && !/connect-src[^;]*wikimedia/.test(headers) && /referrer-policy|Referrer-Policy/.test(headers))
check('service worker never caches pill catalog or photographs and offline pill data remains isolated', sw.includes('v21') && sw.includes('(?:ksa-full|kar-full|pill-identifier)') && !sw.includes('upload.wikimedia.org') && !fs.readdirSync(path.join(ROOT, 'public/pill-identifier/photos')).some((f) => /\.(?:jpe?g|png|webp)$/i.test(f)))
check('admin panel has Pill Photographs section with global switch, provider controls, per-photo disable, coverage/status/date and save/reload', admin.includes("'pill-photos'") && admin.includes('Pill Photographs') && admin.includes('Photographs globally enabled') && admin.includes('data-photo-global-enabled') && admin.includes('data-photo-provider-toggle') && admin.includes('data-photo-ref-toggle') && admin.includes('data-photo-stats') && admin.includes('data-photo-verified-date') && admin.includes('adminSetPillPhotoConfig') && admin.includes('adminGetPillPhotoConfig') && admin.includes('Emergency controls') && admin.includes('Excluded') && admin.includes('Server photograph configuration could not be verified'))
check('admin controls remain inside existing server-verified AdminPanel and cloud RPC wrappers', admin.includes('export function AdminPanel({ session }') && cloud.includes('adminGetPillPhotoConfig') && cloud.includes('adminSetPillPhotoConfig') && cloud.includes("callRpc<PillPhotoAdminConfig>('admin_get_pill_photo_config'") && cloud.includes("callRpc<PillPhotoAdminConfig>('admin_set_pill_photo_config'") && cloud.includes("pillPhotoPublicConfig") && cloud.includes('/rest/v1/rpc/pill_photo_public_config'))
check('SQL migration gates admin get/set behind is_admin, rejects unapproved providers, audits changes, grants public flags safely', /create or replace function public\.admin_get_pill_photo_config\(\)[\s\S]*?if not public\.is_admin\(\) then\s+raise exception/.test(sql) && /create or replace function public\.admin_set_pill_photo_config\([\s\S]*?if not public\.is_admin\(\) then\s+raise exception/.test(sql) && sql.includes("Provider is excluded due to unresolved permissions and cannot be enabled") && sql.includes("insert into public.audit_log") && sql.includes("grant execute on function public.pill_photo_public_config() to anon, authenticated") && sql.includes("revoke all on function public.admin_set_pill_photo_config") && sql.includes("revoke all on function public.admin_get_pill_photo_config") && sql.includes("enabled', true") && sql.includes("'wikimedia_nlm', true") && !sql.includes("'dailymed', true"))
check('source migration is additive/idempotent (on conflict do nothing / create or replace, no destructive drops)', !/drop table|delete from|truncate/i.test(sql) && sql.includes('on conflict (key) do nothing') && (sql.match(/create or replace function/g) || []).length === 3)
const docs = fs.existsSync(path.join(ROOT, 'docs/pill-identifier/PHOTO-SOURCES.md')) ? read('docs/pill-identifier/PHOTO-SOURCES.md') : ''
check('photo source/licensing documentation records DailyMed, Pillbox, RxIMAGE, FDA, DEA, Wikimedia findings and permissions', docs.length > 1000 && /DailyMed/.test(docs) && /Pillbox/.test(docs) && /RxIMAGE/.test(docs) && /Wikimedia/.test(docs) && /Public domain/.test(docs) && /unresolved/i.test(docs) && /coverage/i.test(docs))

console.log(`\nPILL PHOTOGRAPH TESTS: ${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
