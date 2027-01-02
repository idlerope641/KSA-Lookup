'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { adminPhotoImprint, adminPhotoLabelerChanged, adminPhotoLicenseStatus, buildAdminPhotoRows, filterAdminPhotos, paginateAdminPhotos, PHOTO_ADMIN_PAGE_SIZE } from '../lib/pill/photo-admin.mjs'
import { filterMissingQueue, gapReasonLabel, missingQueueSummary } from '../lib/pill/photo-queue.mjs'
import {
  adminAuditLog,
  adminApproveLegalDocument,
  adminBetaRequestCounts,
  adminCreateInvitation,
  adminDeclineBetaRequest,
  adminDeleteAllRevokedInvitations,
  adminDeleteInvitation,
  adminSendInvitation,
  adminExtendMembership,
  adminGetBetaRequest,
  adminLegalCompliance,
  adminListBetaRequests,
  adminPublishLegalDocument,
  adminUpdateBetaRequestNotes,
  callBetaRequestAdminAction,
  adminListDevices,
  adminListInvitations,
  adminListMemberships,
  adminListProfiles,
  adminListStates,
  adminRegenerateInvitation,
  adminRemoveDevice,
  adminRevokeInvitation,
  adminRevokeMembership,
  adminSecurityEvents,
  adminSetDeviceLimit,
  adminSetMembership,
  adminStats,
  adminGetPillPhotoConfig,
  adminSetPillPhotoConfig,
  adminReportPillPhotoGap,
  adminListPillPhotoGaps,
  adminUpdatePillPhotoGap,
  type PillPhotoGapReport,
  type PillPhotoGapReason,
  type PillPhotoGapStatus,
  type PillPhotoAdminConfig,
  CLOUD_CONFIG,
  isR2Configured,
  type AdminDeviceRow,
  type AdminLegalCompliance,
  type AdminLegalDocumentRow,
  type AdminStats,
  type BetaInvitationRequestRow,
  type BetaRequestCounts,
  type BetaRequestDetail,
  type CloudSession,
  type CreatedInvitationResult,
  type InvitationEmailDeliveryInfo,
  type InvitationEmailDeliveryStatus,
  type InvitationRow,
  type MembershipRow,
  type ProfileRow,
  type SecurityEventRow,
} from '../lib/cloud'
import { entitlementLabel, type EntitlementTier } from '../lib/entitlement'
import { PHOTO_PROVIDERS } from '../lib/pill/photos-registry.mjs'
import { validatePhotoCatalog } from '../lib/pill/photos-registry.mjs'
import { BRAND } from '../lib/branding'
import { formatDateTime } from '../lib/dates'
import { verifyR2Release, type R2VerifySummary } from '../lib/r2-client'
import { LegalDocumentModal, type LegalViewerDocument } from './legal-viewer'
import { effectiveDateLabel } from '../lib/legal'
import { loadDepartmentProfile, type DepartmentProfile } from '../lib/departments'
import { loadActiveFines, type ActiveFine } from '../lib/fine-schedule'
import {
  buildDepartmentProvisioningSnapshot, summarizeDepartmentProvisioning, provisioningStatusLabel,
  type DepartmentProvisioningSnapshot, type DepartmentProvisioningSummary,
} from '../lib/department-provisioning'

type AdminSection = 'statistics' | 'overview' | 'invitations' | 'requests' | 'users' | 'devices' | 'security' | 'legal' | 'states' | 'health' | 'pill-photos'
type AdminPhotoCatalog = {
  generatedAt?: string; verifiedAt?: string
  photos?: Array<{
    id: string; productNdc?: string; name?: string; provider?: string; views?: unknown[]; matchMethod?: string; verifiedAt?: string;
    imprint?: string; imprintCompact?: string; labelerName?: string; archivedLabeler?: string;
    federalSchedule?: string | null; kansasSchedule?: string | null;
    continuityStatus?: string; labelerChanged?: boolean; sourceDate?: string; archiveDate?: string; historical?: boolean;
    expected?: unknown; status?: string;
  }>
  associations?: Array<any>
  stats?: Record<string, unknown>
}
type AdminQuarantineItem = {
  id?: string; productNdc?: string; labelerName?: string; reason?: string; setId?: string | null;
  photoId?: string; sourceProductNdc?: string; physicalPhotoIds?: string[]; documentedSourceNdcs?: string[];
  physicalPhotoSourceNdcs?: string[]; sourceNdcs?: string[]; note?: string;
}
type AdminQuarantineFile = { schema?: number; generatedAt?: string; items?: AdminQuarantineItem[] }
type StateRow = { state_id: string; availability: string; enabled: boolean; legal_database_version: string | null; notes: string | null }
type AuditRow = { id: number; action: string; target_id: string | null; created_at: string; metadata: Record<string, unknown> }

function fmt(iso: string | null | undefined): string {
  if (!iso) return ''
  return formatDateTime(iso, { fallback: '' })
}
function memberStatus(m: MembershipRow | undefined): string {
  if (!m) return 'Free'
  const expired = !!m.expires_at && Date.parse(m.expires_at) <= Date.now()
  if (m.revoked_at) return 'Free (revoked)'
  if (m.tier !== 'free' && expired) return `${entitlementLabel(m.tier)} (expired)`
  return entitlementLabel(m.tier)
}
function inviteLink(token: string): string {
  const base = new URL('./', document.baseURI).href
  return `${base}?invite=${encodeURIComponent(token)}`
}
function requestStatusLabel(s: BetaInvitationRequestRow['status']): string {
  return s === 'pending' ? 'Pending' : s === 'declined' ? 'Declined' : s === 'redeemed' ? 'Redeemed' : s === 'invitation_sent' ? 'Invitation sent' : 'Approved'
}
function emailDeliveryLabel(r: BetaInvitationRequestRow): string {
  switch (r.email_delivery_status) {
    case 'not_sent': return 'Not sent'
    case 'sending': return 'Sending — awaiting email provider'
    case 'provider_accepted': return 'Email provider accepted — delivery not confirmed'
    case 'failed': return `Delivery failed${r.email_delivery_error ? ': ' + r.email_delivery_error : ''}`
    default: return r.email_delivery_status
  }
}
function normalizeAgencyName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(police|department|dept|sheriff|sheriff's|office|county|city|municipal|ks|kansas)\b/g, ' ').replace(/\s+/g, ' ').trim()
}
function agenciesLookSimilar(a: string, b: string): boolean {
  const na = normalizeAgencyName(a), nb = normalizeAgencyName(b)
  if (!na || !nb) return false
  if (na === nb || na.includes(nb) || nb.includes(na)) return true
  const ta = new Set(na.split(' ').filter((t) => t.length > 2)), tb = new Set(nb.split(' ').filter((t) => t.length > 2))
  if (!ta.size || !tb.size) return false
  let shared = 0
  for (const t of ta) if (tb.has(t)) shared++
  return shared / Math.min(ta.size, tb.size) >= 0.5
}
function DepartmentProfilePreview({ summary }: { summary: DepartmentProvisioningSummary }) {
  return (
    <details className="admin-card mt-2" data-department-profile-preview>
      <summary className="admin-note" style={{ cursor: 'pointer' }}><b>{summary.departmentName}</b> — preview included department profile</summary>
      <div className="admin-rows mt-2">
        <div><span>Department profile</span><b>{summary.departmentName}{summary.shortName && summary.shortName !== summary.departmentName ? ` (${summary.shortName})` : ''}</b></div>
        <div><span>Court cost</span><b>${summary.courtCost}</b></div>
        <div><span>School-zone add</span><b>${summary.schoolZoneAdd}</b></div>
        <div><span>Ordinances</span><b>Traffic: {summary.ordinancesTraffic || '—'} · Criminal: {summary.ordinancesCriminal || '—'}</b></div>
        <div><span>Fine schedule</span><b>{summary.fineCount} active fine{summary.fineCount === 1 ? '' : 's'}</b></div>
        <div><span>Speeding bands</span><b>{summary.speedBandCount} configured</b></div>
        <div><span>Courthouse presets</span><b>{summary.courtPresetCount}{summary.presetNames.length ? ` — ${summary.presetNames.join(', ')}` : ''}</b></div>
        <div><span>Revision</span><b>{summary.revision}</b></div>
        {summary.speedBands.length > 0 && <div><span>Speed bands</span><b>{summary.speedBands.map((b) => `${b.band}: ${b.fine}`).join(' · ')}</b></div>}
        {summary.fineSamples.length > 0 && <div><span>Sample fines</span><b>{summary.fineSamples.map((x) => `${x.offense} → ${x.mustAppear ? 'M/A' : x.fine}`).join(' · ')}</b></div>}
        {summary.notes && <div><span>Profile notes</span><b>{summary.notes}</b></div>}
      </div>
      <p className="admin-note mt-2">Only department configuration and active fine-schedule fields are included. Citations, court appointments, citizen data, notes, favorites, appearance preferences, credentials, memberships and backups are never included. The recipient receives an independent local copy and can edit, export, share or remove it.</p>
    </details>
  )
}
function invitationEmailStatusKey(status: string | null | undefined): InvitationEmailDeliveryStatus {
  const valid: InvitationEmailDeliveryStatus[] = ['not_sent', 'sending', 'provider_accepted', 'delivered', 'delivery_delayed', 'bounced', 'failed', 'unknown']
  return valid.includes(status as InvitationEmailDeliveryStatus) ? status as InvitationEmailDeliveryStatus : 'not_sent'
}
function invitationEmailStatusLabel(status: string | null | undefined): string {
  switch (invitationEmailStatusKey(status)) {
    case 'sending': return 'Sending'
    case 'provider_accepted': return 'Accepted by Email Provider'
    case 'delivered': return 'Delivered'
    case 'delivery_delayed': return 'Delivery Delayed'
    case 'bounced': return 'Bounced'
    case 'failed': return 'Failed'
    case 'unknown': return 'Delivery Unknown'
    default: return 'Not Sent'
  }
}
function invitationAccessLabel(inv: { access_kind: 'beta' | 'complimentary'; access_days: number | null }): string {
  if (inv.access_kind === 'complimentary' || !inv.access_days) return 'Complimentary Pro · indefinite (no expiration)'
  return `Beta Pro · ${inv.access_days} days`
}
function normalizeEmailDelivery(delivery: unknown, fallbackStatus?: string | null): InvitationEmailDeliveryInfo {
  const d = (delivery && typeof delivery === 'object' ? delivery as Record<string, unknown> : {}) as Record<string, unknown>
  const status = invitationEmailStatusKey((typeof d.status === 'string' ? d.status : fallbackStatus) as string | null | undefined)
  return {
    status,
    accepted: d.accepted === true || status === 'provider_accepted' || status === 'delivered',
    providerMessageId: typeof d.providerMessageId === 'string' ? d.providerMessageId : null,
    providerAcceptedAt: typeof d.providerAcceptedAt === 'string' ? d.providerAcceptedAt : null,
    error: typeof d.error === 'string' ? d.error : null,
    confirmed: d.confirmed === true || status === 'delivered',
    ambiguous: d.ambiguous === true || status === 'unknown',
  }
}
function emailDeliveryResultMessage(delivery: InvitationEmailDeliveryInfo): { tone: 'info' | 'error'; text: string } {
  switch (delivery.status) {
    case 'provider_accepted': return { tone: 'info', text: 'Invitation sent. The email provider has accepted the invitation for delivery.' }
    case 'delivered': return { tone: 'info', text: 'Invitation sent. The email provider has accepted the invitation for delivery. Delivery confirmed by recipient mail server.' }
    case 'failed': return { tone: 'error', text: 'Invitation created, but the email could not be sent.' }
    case 'unknown': return { tone: 'error', text: 'Invitation created, but the email delivery status is unknown.' }
    case 'sending': return { tone: 'info', text: 'Invitation created; email delivery is in progress.' }
    case 'not_sent': return { tone: 'info', text: 'Invitation created; email has not been sent.' }
    default: return { tone: 'info', text: `Invitation created. Email status: ${invitationEmailStatusLabel(delivery.status)}.` }
  }
}
type CreatedInvitationCard = {
  id: string; link: string; recipientName: string; recipientEmail: string; agencyName?: string | null
  accessKind: 'beta' | 'complimentary'; accessDays: number | null; redemptionExpiresAt: string; notes?: string | null
  departmentProfileIncluded: boolean; departmentProfileName: string | null; redemptionDays: number
  emailDelivery: InvitationEmailDeliveryInfo; alreadyExists?: boolean; emailAttemptCount?: number
}
function InvitationEmailTrackingLine({ inv }: { inv: InvitationRow }) {
  const status = invitationEmailStatusKey(inv.email_delivery_status)
  const errorRelevant = ['failed', 'bounced', 'unknown', 'delivery_delayed'].includes(status) && !!inv.email_delivery_error
  return (
    <p className="admin-row-meta" data-invite-email-tracking>
      Email delivery: <b data-invite-email-status={status}>{invitationEmailStatusLabel(status)}</b>
      {typeof inv.email_attempt_count === 'number' && inv.email_attempt_count > 0 ? ` · ${inv.email_attempt_count} attempt${inv.email_attempt_count === 1 ? '' : 's'}` : ''}
      {inv.email_provider_accepted_at ? ` · Accepted ${fmt(inv.email_provider_accepted_at)}` : ''}
      {inv.email_delivered_at ? ` · Delivered ${fmt(inv.email_delivered_at)}` : ''}
      {inv.email_delivery_delayed_at && status === 'delivery_delayed' ? ` · Delayed ${fmt(inv.email_delivery_delayed_at)}` : ''}
      {inv.email_bounced_at && status === 'bounced' ? ` · Bounced ${fmt(inv.email_bounced_at)}` : ''}
      {inv.email_failed_at && status === 'failed' ? ` · Failed ${fmt(inv.email_failed_at)}` : ''}
      {errorRelevant ? ` · ${inv.email_delivery_error}` : ''}
    </p>
  )
}
function requestDurationLabel(r: BetaInvitationRequestRow): string {
  if (!r.invitation_access_kind) return '—'
  if (r.invitation_access_kind === 'complimentary') return 'Indefinite complimentary Pro'
  return `${r.invitation_access_days ?? '?'} days beta Pro`
}
function SwipeRevokedRow({ inv, open, disabled, onOpenChange, onDelete, onReissue }: {
  inv: InvitationRow; open: boolean; disabled: boolean; onOpenChange: (open: boolean) => void; onDelete: () => void; onReissue: () => void
}) {
  const ACTION_WIDTH = 68
  const startRef = useRef<{ x: number; y: number; base: number; pointerId: number; moved: boolean } | null>(null)
  const [dragX, setDragX] = useState<number | null>(null)
  const restingX = open ? -ACTION_WIDTH : 0
  const x = dragX === null ? restingX : dragX
  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if ((e.target as HTMLElement).closest('button')) return
    startRef.current = { x: e.clientX, y: e.clientY, base: open ? -ACTION_WIDTH : 0, pointerId: e.pointerId, moved: false }
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = startRef.current
    if (!s || s.pointerId !== e.pointerId) return
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    if (!s.moved && Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 6) { startRef.current = null; return }
    if (!s.moved && Math.abs(dx) < 6) return
    if (!s.moved) { s.moved = true; try { e.currentTarget.setPointerCapture(e.pointerId) } catch {} }
    setDragX(Math.max(-ACTION_WIDTH, Math.min(0, s.base + dx)))
  }
  function endDrag(e: ReactPointerEvent<HTMLDivElement>) {
    const s = startRef.current
    if (!s || s.pointerId !== e.pointerId) return
    if (s.moved) {
      const dx = e.clientX - s.x
      const finalX = Math.max(-ACTION_WIDTH, Math.min(0, s.base + dx))
      onOpenChange(finalX <= -ACTION_WIDTH * 0.45)
    }
    startRef.current = null
    setDragX(null)
  }
  const label = inv.recipient_name || inv.recipient_email || 'Unnamed invitation'
  return (
    <div className="admin-swipe-row" data-revoked-invite-row={inv.id}>
      <button type="button" className="admin-swipe-delete" aria-label={`Delete revoked invitation for ${inv.recipient_email || label}`} data-swipe-delete={inv.id} disabled={disabled} tabIndex={open ? 0 : -1} aria-hidden={!open} onClick={onDelete}>
        <svg viewBox="0 0 24 24" aria-hidden="true" width="22" height="22"><path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
      </button>
      <div className="admin-swipe-content" data-swipe-content={inv.id} style={{ transform: `translateX(${x}px)`, transition: dragX === null ? 'transform 180ms ease' : 'none' }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        <div className="min-w-0">
          <p className="admin-row-title">{inv.recipient_name || inv.recipient_email || 'Unnamed invitation'} <span className="admin-pill">{inv.access_kind === 'complimentary' ? 'Complimentary · indefinite' : `Beta · ${inv.access_days} days`}</span></p>
          <p className="admin-row-meta">{inv.recipient_email ? `${inv.recipient_email} · ` : ''}{inv.agency_name ? `${inv.agency_name} · ` : ''}Created {fmt(inv.created_at)} · Link expires {fmt(inv.redemption_expires_at)}{inv.redeemed_at ? ` · Redeemed ${fmt(inv.redeemed_at)}` : ''}{inv.redeemed_by_email ? ` by ${inv.redeemed_by_email}` : ''}{inv.membership_expires_at ? ` · Membership until ${fmt(inv.membership_expires_at)}` : ''}</p>
          {inv.department_profile_included && <p className="admin-row-meta" data-invite-profile-status>Department profile: <b>{inv.department_profile_name || 'Included'}</b> · {provisioningStatusLabel(inv.department_profile_status)}{inv.department_profile_installed_at ? ` · ${fmt(inv.department_profile_installed_at)}` : ''}</p>}
          <InvitationEmailTrackingLine inv={inv} />
          {inv.notes && <p className="admin-row-meta">Notes: {inv.notes}</p>}
        </div>
        <div className="admin-btn-row">
          <button type="button" className="admin-secondary" disabled={disabled} onClick={onReissue}>Reissue link</button>
        </div>
      </div>
    </div>
  )
}

export function AdminPanel({ session }: { session: CloudSession | null }) {
  const [section, setSection] = useState<AdminSection>('overview')
  const [photoConfig, setPhotoConfig] = useState<PillPhotoAdminConfig | null>(null)
  const [photoCatalog, setPhotoCatalog] = useState<AdminPhotoCatalog | null>(null)
  const [photoConfigLoading, setPhotoConfigLoading] = useState(false)
  const [photoConfigError, setPhotoConfigError] = useState('')
  const [photoConfigNotice, setPhotoConfigNotice] = useState('')
  const [photoSaving, setPhotoSaving] = useState(false)
  const [photoDraftEnabled, setPhotoDraftEnabled] = useState(false)
  const [photoDraftProvider, setPhotoDraftProvider] = useState(false)
  const [photoDraftGithubProvider, setPhotoDraftGithubProvider] = useState(false)
  const [photoDraftDisabledIds, setPhotoDraftDisabledIds] = useState<string[]>([])
  const [photoDraftReason, setPhotoDraftReason] = useState('')
  const [photoAdminQuery, setPhotoAdminQuery] = useState('')
  const [photoAdminProvider, setPhotoAdminProvider] = useState('all')
  const [photoAdminSchedule, setPhotoAdminSchedule] = useState('all')
  const [photoAdminStatus, setPhotoAdminStatus] = useState('all')
  const [photoAdminPage, setPhotoAdminPage] = useState(0)
  const photoAdminRows = useMemo(() => buildAdminPhotoRows(photoCatalog), [photoCatalog])
  const photoAdminFiltered = useMemo(
    () => filterAdminPhotos(photoAdminRows, { query: photoAdminQuery, provider: photoAdminProvider, schedule: photoAdminSchedule, status: photoAdminStatus }),
    [photoAdminRows, photoAdminQuery, photoAdminProvider, photoAdminSchedule, photoAdminStatus],
  )
  const photoAdminPageData = useMemo(
    () => paginateAdminPhotos(photoAdminFiltered, photoAdminPage, PHOTO_ADMIN_PAGE_SIZE),
    [photoAdminFiltered, photoAdminPage],
  )
  useEffect(() => { setPhotoAdminPage(0) }, [photoAdminQuery, photoAdminProvider, photoAdminSchedule, photoAdminStatus, photoCatalog])
  const [photoCatalogError, setPhotoCatalogError] = useState('')
  const [photoQuarantine, setPhotoQuarantine] = useState<AdminQuarantineItem[]>([])
  const [photoQuarantineError, setPhotoQuarantineError] = useState('')
  const [photoQuarantineQuery, setPhotoQuarantineQuery] = useState('')
  const [photoQuarantinePage, setPhotoQuarantinePage] = useState(0)
  const photoQuarantineFiltered = useMemo(() => {
    const q = photoQuarantineQuery.trim().toLowerCase()
    if (!q) return photoQuarantine
    return photoQuarantine.filter((item) => JSON.stringify(item).toLowerCase().includes(q))
  }, [photoQuarantine, photoQuarantineQuery])
  const photoQuarantinePageData = useMemo(() => paginateAdminPhotos(photoQuarantineFiltered, photoQuarantinePage, PHOTO_ADMIN_PAGE_SIZE), [photoQuarantineFiltered, photoQuarantinePage])
  useEffect(() => { setPhotoQuarantinePage(0) }, [photoQuarantineQuery, photoQuarantine])
  const [photoQueue, setPhotoQueue] = useState<{ entries?: any[]; stats?: Record<string, any> } | null>(null)
  const [photoQueueError, setPhotoQueueError] = useState('')
  const [photoQueueQuery, setPhotoQueueQuery] = useState('')
  const [photoQueueReason, setPhotoQueueReason] = useState('all')
  const [photoQueuePriority, setPhotoQueuePriority] = useState('all')
  const [photoQueueSchedule, setPhotoQueueSchedule] = useState('all')
  const [photoQueuePage, setPhotoQueuePage] = useState(0)
  const photoQueueFiltered = useMemo(
    () => filterMissingQueue(photoQueue?.entries || [], { query: photoQueueQuery, reason: photoQueueReason, priority: photoQueuePriority, schedule: photoQueueSchedule }),
    [photoQueue, photoQueueQuery, photoQueueReason, photoQueuePriority, photoQueueSchedule],
  )
  const photoQueuePageData = useMemo(() => paginateAdminPhotos(photoQueueFiltered, photoQueuePage, PHOTO_ADMIN_PAGE_SIZE), [photoQueueFiltered, photoQueuePage])
  useEffect(() => { setPhotoQueuePage(0) }, [photoQueueQuery, photoQueueReason, photoQueuePriority, photoQueueSchedule])
  const [photoGapReports, setPhotoGapReports] = useState<PillPhotoGapReport[]>([])
  const [photoGapError, setPhotoGapError] = useState('')
  const [photoGapNotice, setPhotoGapNotice] = useState('')
  const [photoGapBusy, setPhotoGapBusy] = useState(false)
  const [photoGapStatusFilter, setPhotoGapStatusFilter] = useState('open')
  const [photoGapSearch, setPhotoGapSearch] = useState('')
  const [photoGapResolutionNotes, setPhotoGapResolutionNotes] = useState<Record<string, string>>({})
  const [photoGapForm, setPhotoGapForm] = useState({
    productNdc: '', medicationName: '', labelerName: '', imprint: '', colors: '', shapes: '',
    sizeMm: '', scoreValue: '', dosageForm: '', reasonCode: 'missing_photograph' as PillPhotoGapReason, notes: '',
  })
  const photoGapFiltered = useMemo(() => {
    const q = photoGapSearch.trim().toLowerCase()
    if (!q) return photoGapReports
    return photoGapReports.filter((r) => JSON.stringify(r).toLowerCase().includes(q))
  }, [photoGapReports, photoGapSearch])
  const photoGapPageData = useMemo(() => paginateAdminPhotos(photoGapFiltered, 0, 200), [photoGapFiltered])
  const [stats, setStats] = useState<AdminStats | null>(null)
  const [invitations, setInvitations] = useState<InvitationRow[]>([])
  const [profiles, setProfiles] = useState<ProfileRow[]>([])
  const [memberships, setMemberships] = useState<MembershipRow[]>([])
  const [states, setStates] = useState<StateRow[]>([])
  const [devices, setDevices] = useState<AdminDeviceRow[]>([])
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRow[]>([])
  const [deviceLimitDraft, setDeviceLimitDraft] = useState<Record<string, string>>({})
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [created, setCreated] = useState<CreatedInvitationCard | null>(null)
  const [inviteSending, setInviteSending] = useState(false)
  const inviteSendingRef = useRef(false)
  const inviteIdempotencyRef = useRef<{ key: string; signature: string } | null>(null)
  const [createdResending, setCreatedResending] = useState(false)
  const createdResendingRef = useRef(false)
  const [selectedInvitation, setSelectedInvitation] = useState<InvitationRow | null>(null)
  const [invitationSending, setInvitationSending] = useState(false)
  const invitationSendingRef = useRef(false)
  const [invitationActionError, setInvitationActionError] = useState('')
  const [invitationActionResult, setInvitationActionResult] = useState<{ link: string; deadline: string; emailDelivery: InvitationEmailDeliveryInfo; attemptCount?: number } | null>(null)
  const [inviteForm, setInviteForm] = useState({
    recipientName: '', recipientEmail: '', agencyName: '', accessKind: 'beta' as 'beta' | 'complimentary',
    duration: '60', customDays: '', redemptionDays: '14', notes: '',
  })
  const [grantDraft, setGrantDraft] = useState<Record<string, { tier: EntitlementTier; days: string }>>({})
  const [health, setHealth] = useState<{ version?: Record<string, unknown>; source?: Record<string, unknown>; coverage?: Record<string, unknown>; r2?: Record<string, unknown> | null }>({})
  const [r2Verify, setR2Verify] = useState<{ busy: boolean; done?: number; total?: number; result?: R2VerifySummary; error?: string } | null>(null)
  const [legalData, setLegalData] = useState<AdminLegalCompliance | null>(null)
  const [legalLoading, setLegalLoading] = useState(false)
  const [legalError, setLegalError] = useState('')
  const [legalNotice, setLegalNotice] = useState('')
  const [legalReviewDoc, setLegalReviewDoc] = useState<AdminLegalDocumentRow | null>(null)
  const [legalConfirm, setLegalConfirm] = useState<{ mode: 'approve' | 'publish'; doc: AdminLegalDocumentRow } | null>(null)
  const [legalEffectiveDate, setLegalEffectiveDate] = useState('')
  const [legalConfirmChecked, setLegalConfirmChecked] = useState(false)
  const [legalConfirmNote, setLegalConfirmNote] = useState('')
  const [legalActionBusy, setLegalActionBusy] = useState(false)
  const [requestCounts, setRequestCounts] = useState<BetaRequestCounts | null>(null)
  const [requests, setRequests] = useState<BetaInvitationRequestRow[]>([])
  const [requestFilter, setRequestFilter] = useState<'pending' | 'approved' | 'declined' | 'all'>('pending')
  const [requestSearchInput, setRequestSearchInput] = useState('')
  const [requestSearchApplied, setRequestSearchApplied] = useState('')
  const [requestsLoading, setRequestsLoading] = useState(false)
  const [requestsError, setRequestsError] = useState('')
  const [requestDetail, setRequestDetail] = useState<BetaRequestDetail | null>(null)
  const [requestDetailLoading, setRequestDetailLoading] = useState(false)
  const [requestDetailError, setRequestDetailError] = useState('')
  const [requestNotesDraft, setRequestNotesDraft] = useState('')
  const [requestDuration, setRequestDuration] = useState('60')
  const [requestCustomDays, setRequestCustomDays] = useState('')
  const [requestRedemptionDays, setRequestRedemptionDays] = useState('14')
  const [requestActionBusy, setRequestActionBusy] = useState('')
  const [requestActionNotice, setRequestActionNotice] = useState('')
  const [requestActionError, setRequestActionError] = useState('')
  const [requestConfirm, setRequestConfirm] = useState<{ action: 'approve' | 'decline' | 'resend'; request: BetaInvitationRequestRow } | null>(null)
  const [requestConfirmNote, setRequestConfirmNote] = useState('')
  const [openRevokedSwipeId, setOpenRevokedSwipeId] = useState<string | null>(null)
  const [adminProfile, setAdminProfile] = useState<DepartmentProfile | null>(null)
  const [adminFines, setAdminFines] = useState<ActiveFine[]>([])
  const [includeDeptProfile, setIncludeDeptProfile] = useState(false)
  const [requestIncludeDeptProfile, setRequestIncludeDeptProfile] = useState(false)
  const refreshLocalDepartment = useCallback(() => {
    try { setAdminProfile(loadDepartmentProfile()); setAdminFines(loadActiveFines()) } catch { setAdminProfile(null); setAdminFines([]) }
  }, [])
  const adminProvisioning = useMemo(() => {
    if (!adminProfile) return { snapshot: null as DepartmentProvisioningSnapshot | null, summary: null as DepartmentProvisioningSummary | null, error: 'No valid department profile is configured on this device. Configure one in Settings → Department Profile to include it.', existingSummary: null as DepartmentProvisioningSummary | null }
    const built = buildDepartmentProvisioningSnapshot(adminProfile, adminFines)
    if (!built.ok) return { snapshot: null, summary: null, error: built.error, existingSummary: null }
    return { snapshot: built.value, summary: summarizeDepartmentProvisioning(built.value), error: '', existingSummary: null }
  }, [adminProfile, adminFines])

  const load = useCallback(async () => {
    if (!session) return
    setLoading(true); setError('')
    try {
      const [s, inv, prof, mem, st, au, dev, sec, reqCounts] = await Promise.all([
        adminStats(session), adminListInvitations(session), adminListProfiles(session), adminListMemberships(session), adminListStates(session), adminAuditLog(session),
        adminListDevices(session).catch(() => []), adminSecurityEvents(session, 100).catch(() => []), adminBetaRequestCounts(session).catch(() => null),
      ])
      setStats(s); setInvitations(inv); setProfiles(prof); setMemberships(mem); setStates(st); setAudit(au as AuditRow[]); setDevices(dev); setSecurityEvents(sec)
      if (reqCounts) setRequestCounts(reqCounts)
    } catch (err) {
      setError((err as Error)?.message || 'Administrator data could not be loaded.')
    } finally { setLoading(false) }
  }, [session])

  useEffect(() => { void load() }, [load])
  useEffect(() => { refreshLocalDepartment() }, [refreshLocalDepartment, section])
  useEffect(() => {
    if (section === 'requests' || section === 'invitations') refreshLocalDepartment()
  }, [section, requestDetail?.request.id, refreshLocalDepartment])

  const applyPhotoConfig = useCallback((cfg: PillPhotoAdminConfig) => {
    setPhotoConfig(cfg)
    setPhotoDraftEnabled(!!cfg.enabled)
    setPhotoDraftProvider(!!cfg.providers?.wikimedia_nlm)
    setPhotoDraftGithubProvider(!!cfg.providersExt?.github_nlm_pillbox)
    setPhotoDraftDisabledIds(Array.isArray(cfg.disabledPhotoIds) ? [...cfg.disabledPhotoIds] : [])
    setPhotoDraftReason(cfg.reason || '')
  }, [])

  const loadPillPhotos = useCallback(async () => {
    if (!session) return
    setPhotoConfigLoading(true); setPhotoConfigError(''); setPhotoCatalogError(''); setPhotoQuarantineError(''); setPhotoQueueError('')
    try {
      const [cfg, catRaw, quarantineRaw, queueRaw] = await Promise.all([
        adminGetPillPhotoConfig(session),
        fetch(new URL('./pill-identifier/photos/catalog.json', document.baseURI).href, { cache: 'no-store', credentials: 'same-origin' })
          .then((r) => { if (!r.ok) throw new Error('Photo catalog metadata unavailable (HTTP ' + r.status + ').'); return r.json() }),
        fetch(new URL('./pill-identifier/photos/quarantine.json', document.baseURI).href, { cache: 'no-store', credentials: 'same-origin' })
          .then((r) => r.ok ? r.json() : { items: [] })
          .catch(() => ({ items: [] })),
        fetch(new URL('./pill-identifier/photos/missing-queue.json', document.baseURI).href, { cache: 'no-store', credentials: 'same-origin' })
          .then((r) => r.ok ? r.json() : null)
          .catch(() => null),
      ])
      applyPhotoConfig(cfg)
      const cat = validatePhotoCatalog(catRaw) as AdminPhotoCatalog | null
      setPhotoCatalog(cat)
      if (!cat) setPhotoCatalogError('Photo catalog metadata is invalid.')
      const q = quarantineRaw && Array.isArray(quarantineRaw.items) ? quarantineRaw as AdminQuarantineFile : { items: [] }
      setPhotoQuarantine(Array.isArray(q.items) ? q.items.filter((x) => x && typeof x === 'object').slice(0, 20000) : [])
      if (queueRaw && Array.isArray(queueRaw.entries)) setPhotoQueue(queueRaw)
      else setPhotoQueueError('Missing photograph queue metadata unavailable.')
    } catch (err) {
      setPhotoConfigError((err as Error)?.message || 'Could not load Pill Photograph settings.')
      setPhotoCatalogError((err as Error)?.message || 'Could not load photo catalog metadata.')
      setPhotoQuarantineError((err as Error)?.message || 'Could not load quarantined candidates.')
    } finally { setPhotoConfigLoading(false) }
  }, [session, applyPhotoConfig])

  const loadPillPhotoGaps = useCallback(async () => {
    if (!session) return
    setPhotoGapError('')
    try {
      const rows = await adminListPillPhotoGaps(session, photoGapStatusFilter, photoGapSearch, 500)
      setPhotoGapReports(rows)
    } catch (err) {
      setPhotoGapError((err as Error)?.message || 'Could not load missing photograph reports.')
    }
  }, [session, photoGapStatusFilter, photoGapSearch])

  useEffect(() => { if (section === 'pill-photos') { void loadPillPhotos(); void loadPillPhotoGaps() } }, [section, loadPillPhotos, loadPillPhotoGaps])

  async function submitPillPhotoGap() {
    if (!session || photoGapBusy) return
    setPhotoGapBusy(true); setPhotoGapError(''); setPhotoGapNotice('')
    try {
      const payload = {
        productNdc: photoGapForm.productNdc.trim(), medicationName: photoGapForm.medicationName.trim(),
        labelerName: photoGapForm.labelerName.trim(), imprint: photoGapForm.imprint.trim(),
        colors: photoGapForm.colors.trim(), shapes: photoGapForm.shapes.trim(),
        sizeMm: photoGapForm.sizeMm.trim() === '' ? null : Number(photoGapForm.sizeMm),
        scoreValue: photoGapForm.scoreValue.trim() === '' ? null : Number(photoGapForm.scoreValue),
        dosageForm: photoGapForm.dosageForm.trim(), reasonCode: photoGapForm.reasonCode,
        notes: photoGapForm.notes.trim(),
      }
      if (!/^\d{4,5}-\d{3,4}$/.test(payload.productNdc)) throw new Error('Enter a valid product NDC such as 72578-008.')
      if (payload.sizeMm !== null && (!Number.isFinite(payload.sizeMm) || payload.sizeMm <= 0)) throw new Error('Size must be a positive number in mm.')
      if (payload.scoreValue !== null && (!Number.isInteger(payload.scoreValue) || payload.scoreValue < 0)) throw new Error('Score must be a non-negative integer.')
      await adminReportPillPhotoGap(session, payload)
      setPhotoGapNotice('Missing photograph report saved. Automated discovery can prioritize exported report priorities.')
      setPhotoGapForm({ productNdc: '', medicationName: '', labelerName: '', imprint: '', colors: '', shapes: '', sizeMm: '', scoreValue: '', dosageForm: '', reasonCode: 'missing_photograph', notes: '' })
      await loadPillPhotoGaps()
    } catch (err) { setPhotoGapError((err as Error)?.message || 'Could not save missing photograph report.') }
    finally { setPhotoGapBusy(false) }
  }

  async function updatePillPhotoGap(report: PillPhotoGapReport, status: PillPhotoGapStatus) {
    if (!session || photoGapBusy) return
    setPhotoGapBusy(true); setPhotoGapError(''); setPhotoGapNotice('')
    try {
      await adminUpdatePillPhotoGap(session, report.id, status, photoGapResolutionNotes[report.id] || '', '')
      setPhotoGapNotice(`Report for NDC ${report.product_ndc} marked ${status}.`)
      await loadPillPhotoGaps()
    } catch (err) { setPhotoGapError((err as Error)?.message || 'Could not update missing photograph report.') }
    finally { setPhotoGapBusy(false) }
  }

  function exportMissingGapPriorities() {
    const counts = new Map<string, number>()
    for (const r of photoGapReports) if (r.status === 'open' || r.status === 'investigating') counts.set(r.product_ndc, (counts.get(r.product_ndc) || 0) + 1)
    const json = JSON.stringify({ schema: 1, generatedAt: new Date().toISOString(), items: [...counts.entries()].map(([productNdc, count]) => ({ productNdc, count })) }, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'photo-missing-report-priorities.json'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    setPhotoGapNotice('Exported open/investigating report priorities JSON. Add it to data/pill-identifier/photo-missing-report-priorities.json before the next discovery run to boost those NDCs.')
  }

  async function savePillPhotoConfig() {
    if (!session || photoSaving) return
    setPhotoSaving(true); setPhotoConfigError(''); setPhotoConfigNotice('')
    try {
      const saved = await adminSetPillPhotoConfig(session, {
        enabled: photoDraftEnabled,
        providers: { wikimedia_nlm: photoDraftProvider, github_nlm_pillbox: photoDraftGithubProvider },
        disabledPhotoIds: photoDraftDisabledIds,
        reason: photoDraftReason,
      })
      applyPhotoConfig(saved)
      setPhotoConfigNotice(saved.enabled
        ? 'Pill Photograph settings saved. Changes apply on the next photograph request immediately and in open photograph dialogs within about 4 seconds.'
        : 'Pill photographs disabled. The kill switch applies on the next request immediately and open dialogs lose photograph access within about 4 seconds.')
    } catch (err) {
      setPhotoConfigError((err as Error)?.message || 'Could not save Pill Photograph settings.')
    } finally { setPhotoSaving(false) }
  }

  const loadLegal = useCallback(async () => {
    if (!session) return
    setLegalLoading(true); setLegalError('')
    try { setLegalData(await adminLegalCompliance(session)) }
    catch (err) { setLegalError((err as Error)?.message || 'Legal compliance data could not be loaded.') }
    finally { setLegalLoading(false) }
  }, [session])

  useEffect(() => { if (section === 'legal') void loadLegal() }, [section, loadLegal])

  function openLegalConfirm(mode: 'approve' | 'publish', doc: AdminLegalDocumentRow) {
    setLegalError(''); setLegalNotice(''); setLegalConfirm({ mode, doc })
    setLegalEffectiveDate(''); setLegalConfirmChecked(false); setLegalConfirmNote('')
  }

  async function submitLegalConfirm() {
    if (!legalConfirm || !session || legalActionBusy) return
    setLegalError(''); setLegalNotice('')
    if (!legalConfirmChecked) { setLegalError('Check the confirmation box to continue.'); return }
    const doc = legalConfirm.doc
    if (legalConfirm.mode === 'publish') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(legalEffectiveDate)) { setLegalError('Choose an explicit effective date (today or future).'); return }
      if (legalData?.current_date && legalEffectiveDate < legalData.current_date) { setLegalError('Effective date must be today or a future date; retroactive publication is not permitted.'); return }
    }
    setLegalActionBusy(true)
    try {
      if (legalConfirm.mode === 'approve') {
        await adminApproveLegalDocument(session, doc.id, legalConfirmNote)
        setLegalNotice(`Approved for publication: ${doc.short_title} v${doc.version}. It remains unpublished until a separate Publish action with an explicit effective date.`)
      } else {
        const res = await adminPublishLegalDocument(session, doc.id, legalEffectiveDate, legalConfirmNote)
        setLegalNotice(`${doc.short_title} v${doc.version} ${res.status === 'scheduled' ? `scheduled for ${effectiveDateLabel(res.effective_date)}` : `published with effective date ${effectiveDateLabel(res.effective_date)}`}. Prior effective version(s) were superseded only when the new version is immediately effective.`)
      }
      setLegalConfirm(null)
      await loadLegal()
      await load().catch(() => {})
    } catch (err) {
      setLegalError((err as Error)?.message || 'Legal document action failed.')
    } finally {
      setLegalActionBusy(false)
    }
  }

  useEffect(() => {
    let alive = true
    const base = document.baseURI
    void (async () => {
      const out: typeof health = {}
      out.version = await fetch(new URL('./version.json', base).href, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) ?? undefined
      out.source = await fetch(new URL('./source-status.json', base).href, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) ?? undefined
      out.coverage = await fetch(new URL('./coverage-audit.json', base).href, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) ?? undefined
      if (isR2Configured()) {
        out.r2 = await fetch(`${CLOUD_CONFIG.r2BaseUrl}/manifests/current.json`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null) ?? undefined
      }
      if (alive) setHealth(out)
    })()
    return () => { alive = false }
  }, [])

  const loadRequests = useCallback(async (status: 'pending' | 'approved' | 'declined' | 'all', search: string) => {
    if (!session) return
    setRequestsLoading(true); setRequestsError('')
    try {
      const res = await adminListBetaRequests(session, status, search)
      setRequests(res.requests)
      setRequestCounts((prev) => ({ ...(prev || { pending: res.pendingCount, approved: res.approvedCount, declined: res.declinedCount, invitationSent: 0, emailFailed: 0, all: res.allCount }), pending: res.pendingCount, approved: res.approvedCount, declined: res.declinedCount, all: res.allCount, retention: res.retention }))
    } catch (err) { setRequestsError((err as Error)?.message || 'Invitation requests could not be loaded.') }
    finally { setRequestsLoading(false) }
  }, [session])

  useEffect(() => {
    if (section === 'requests' && !requestDetail) void loadRequests(requestFilter, requestSearchApplied)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, requestFilter, requestSearchApplied, requestDetail])

  async function openRequest(id: string) {
    setRequestDetail(null); setRequestDetailError(''); setRequestActionNotice(''); setRequestActionError(''); setRequestDetailLoading(true)
    try {
      const detail = await adminGetBetaRequest(session, id)
      setRequestDetail(detail); setRequestNotesDraft(detail.request.admin_notes || '')
      setRequestDuration('60'); setRequestCustomDays(''); setRequestRedemptionDays('14'); setRequestConfirm(null); setRequestIncludeDeptProfile(false)
    } catch (err) { setRequestDetailError((err as Error)?.message || 'Request details could not be loaded.') }
    finally { setRequestDetailLoading(false) }
  }

  async function reloadRequestDetail(id: string) {
    try {
      const detail = await adminGetBetaRequest(session, id)
      setRequestDetail(detail); setRequestNotesDraft(detail.request.admin_notes || '')
    } catch { /* keep prior detail; list refresh reports errors */ }
  }

  async function refreshAdmin() {
    await load()
    if (section === 'pill-photos') await loadPillPhotos()
    if (section === 'requests' || requestDetail) {
      await loadRequests(requestFilter, requestSearchApplied)
      if (requestDetail) await reloadRequestDetail(requestDetail.request.id)
    }
  }

  async function saveRequestNotes() {
    if (!requestDetail || !session || requestActionBusy) return
    setRequestActionBusy('notes'); setRequestActionError(''); setRequestActionNotice('')
    try {
      await adminUpdateBetaRequestNotes(session, requestDetail.request.id, requestNotesDraft)
      setRequestActionNotice('Administrative notes saved.')
      await reloadRequestDetail(requestDetail.request.id); await loadRequests(requestFilter, requestSearchApplied); await load()
    } catch (err) { setRequestActionError((err as Error)?.message || 'Notes could not be saved.') }
    finally { setRequestActionBusy('') }
  }

  function openRequestConfirm(action: 'approve' | 'decline' | 'resend', request: BetaInvitationRequestRow) {
    setRequestActionError(''); setRequestActionNotice(''); setRequestConfirmNote(''); setRequestConfirm({ action, request })
  }

  async function submitRequestConfirm() {
    if (!requestConfirm || !session || requestActionBusy) return
    const { action, request } = requestConfirm
    setRequestActionError(''); setRequestActionNotice(''); setRequestActionBusy(action)
    try {
      if (action === 'approve') {
        const redemption = Number(requestRedemptionDays)
        if (!Number.isInteger(redemption) || redemption < 1 || redemption > 365) { setRequestActionError('Invitation redemption window must be 1–365 days.'); return }
        if (requestIncludeDeptProfile && (!adminProvisioning.snapshot || !adminProvisioning.summary)) { setRequestActionError(adminProvisioning.error || 'A valid department profile is required to include your department profile.'); return }
        let accessKind: 'beta' | 'complimentary' = 'beta'
        let accessDays: number | null = Number(requestDuration)
        if (requestDuration === 'indefinite') { accessKind = 'complimentary'; accessDays = null }
        else if (requestDuration === 'custom') {
          accessDays = Number(requestCustomDays)
          if (!Number.isInteger(accessDays) || accessDays < 1 || accessDays > 3650) { setRequestActionError('Custom beta duration must be 1–3650 days.'); return }
        } else if (![7, 14, 30, 60, 90].includes(accessDays as number)) { setRequestActionError('Choose a valid beta duration.'); return }
        const res = await callBetaRequestAdminAction(session, {
          action: 'admin_approve', request_id: request.id, access_kind: accessKind, access_days: accessDays,
          redemption_days: redemption, notes: requestConfirmNote.trim() || requestNotesDraft.trim() || null,
          include_department_profile: requestIncludeDeptProfile,
          ...(requestIncludeDeptProfile ? { profile_snapshot: adminProvisioning.snapshot } : {}),
        })
        if (res.alreadyApproved) setRequestActionNotice('This request was already approved — no duplicate invitation was created. Refresh to view current delivery status.')
        else if (res.email_status === 'provider_accepted') setRequestActionNotice(`Approved. Invitation created${requestIncludeDeptProfile && adminProvisioning.summary ? ` with the ${adminProvisioning.summary.departmentName} profile included` : ' (no department profile included)'} and email provider accepted the invitation email (provider acceptance; delivery is not confirmed).`)
        else setRequestActionNotice(`Approved and invitation created, but email delivery failed: ${res.error || 'Unknown provider error'}. Use Resend Invitation to retry with a replacement link.`)
      } else if (action === 'decline') {
        await adminDeclineBetaRequest(session, request.id, requestConfirmNote.trim() || requestNotesDraft.trim() || undefined)
        setRequestActionNotice('Request declined. No invitation was created.')
      } else if (action === 'resend') {
        const redemption = Number(requestRedemptionDays)
        if (!Number.isInteger(redemption) || redemption < 1 || redemption > 365) { setRequestActionError('Invitation redemption window must be 1–365 days.'); return }
        const res = await callBetaRequestAdminAction(session, { action: 'admin_resend', request_id: request.id, redemption_days: redemption })
        if (res.email_status === 'provider_accepted') setRequestActionNotice('Replacement invitation link created on the same invitation and email provider accepted the message (delivery not confirmed). Previous link is no longer valid.')
        else setRequestActionNotice(`Replacement link created, but email delivery failed: ${res.error || 'Unknown provider error'}. Previous link is no longer valid; retry again.`)
      }
      setRequestConfirm(null); setRequestIncludeDeptProfile(false)
      await reloadRequestDetail(request.id); await loadRequests(requestFilter, requestSearchApplied); await load()
    } catch (err) { setRequestActionError((err as Error)?.message || 'Request action failed.') }
    finally { setRequestActionBusy('') }
  }

  const membershipByUser = useMemo(() => new Map(memberships.map((m) => [m.user_id, m])), [memberships])
  const devicesByUser = useMemo(() => {
    const map = new Map<string, number>()
    for (const d of devices) if (!d.revoked_at) map.set(d.user_id, (map.get(d.user_id) ?? 0) + 1)
    return map
  }, [devices])

  async function runR2Verify() {
    setR2Verify({ busy: true, done: 0, total: 0 })
    try {
      const result = await verifyR2Release(CLOUD_CONFIG.r2BaseUrl, (done, total) => setR2Verify((v) => ({ ...(v || { busy: true }), busy: true, done, total })))
      setR2Verify({ busy: false, result })
    } catch (err) {
      setR2Verify({ busy: false, error: (err as Error)?.message || 'R2 verification failed.' })
    }
  }

  const copyLink = async (link: string) => {
    try { await navigator.clipboard.writeText(link); setNotice('Invitation link copied.') } catch { setNotice('Copy unavailable; select and copy the link manually.') }
  }
  const shareLink = async (link: string, label: string) => {
    try {
      if (navigator.share) { await navigator.share({ title: `${BRAND.productName} Beta invitation`, text: label, url: link }); return }
    } catch (err) { if ((err as { name?: string })?.name === 'AbortError') return }
    await copyLink(link)
  }

  function buildCreatedCardFromResult(res: CreatedInvitationResult, fallback: Partial<CreatedInvitationCard> & { redemptionDays: number }): CreatedInvitationCard {
    const inv = res.invitation || res
    const token = typeof res.token === 'string' ? res.token : ''
    return {
      id: res.id || inv.id || fallback.id || '',
      link: token ? inviteLink(token) : (fallback.link || ''),
      recipientName: inv.recipientName ?? res.recipientName ?? fallback.recipientName ?? '',
      recipientEmail: inv.recipientEmail ?? res.recipientEmail ?? fallback.recipientEmail ?? '',
      agencyName: inv.agencyName ?? res.agencyName ?? fallback.agencyName ?? null,
      accessKind: inv.accessKind || res.accessKind || fallback.accessKind || 'beta',
      accessDays: inv.accessDays !== undefined ? inv.accessDays : (res.accessDays !== undefined ? res.accessDays : (fallback.accessDays ?? null)),
      redemptionExpiresAt: inv.redemptionExpiresAt || res.redemptionExpiresAt || fallback.redemptionExpiresAt || '',
      notes: inv.notes ?? res.notes ?? fallback.notes ?? null,
      departmentProfileIncluded: inv.departmentProfileIncluded ?? res.departmentProfileIncluded ?? fallback.departmentProfileIncluded ?? false,
      departmentProfileName: inv.departmentProfileName ?? res.departmentProfileName ?? fallback.departmentProfileName ?? null,
      redemptionDays: fallback.redemptionDays,
      emailDelivery: normalizeEmailDelivery(res.emailDelivery, res.emailDeliveryStatus),
      alreadyExists: res.alreadyExists === true,
      emailAttemptCount: inv.emailAttemptCount ?? res.emailAttemptCount ?? fallback.emailAttemptCount,
    }
  }

  async function submitInvite(e: FormEvent) {
    e.preventDefault()
    if (inviteSendingRef.current) return
    setError(''); setNotice(''); setCreated(null)
    const days = inviteForm.accessKind === 'complimentary' ? null : Number(inviteForm.duration === 'custom' ? inviteForm.customDays : inviteForm.duration)
    const redemptionDays = Math.max(1, Number(inviteForm.redemptionDays) || 14)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.recipientEmail.trim())) { setError('Enter the recipient email; invitations are restricted to that email address.'); return }
    if (inviteForm.accessKind === 'beta' && (!Number.isFinite(days) || Number(days) < 1)) { setError('Choose a beta access duration.'); return }
    if (includeDeptProfile && (!adminProvisioning.snapshot || !adminProvisioning.summary)) { setError(adminProvisioning.error || 'A valid department profile is required to include your department profile.'); return }
    const signature = JSON.stringify({ recipientName: inviteForm.recipientName.trim(), recipientEmail: inviteForm.recipientEmail.trim().toLowerCase(), agencyName: inviteForm.agencyName.trim(), accessKind: inviteForm.accessKind, duration: inviteForm.duration, customDays: inviteForm.customDays, redemptionDays, notes: inviteForm.notes.trim(), includeDeptProfile })
    const idempotencyKey = inviteIdempotencyRef.current?.signature === signature
      ? inviteIdempotencyRef.current.key
      : (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) }))
    inviteIdempotencyRef.current = { key: idempotencyKey, signature }
    inviteSendingRef.current = true
    setInviteSending(true)
    try {
      const res = await adminCreateInvitation(session, {
        idempotencyKey,
        recipientName: inviteForm.recipientName, recipientEmail: inviteForm.recipientEmail, agencyName: inviteForm.agencyName,
        stateId: 'ks', accessKind: inviteForm.accessKind, accessDays: days, redemptionDays, notes: inviteForm.notes,
        includeDepartmentProfile: includeDeptProfile,
        ...(includeDeptProfile ? { profileSnapshot: adminProvisioning.snapshot } : {}),
      })
      inviteIdempotencyRef.current = null
      const card = buildCreatedCardFromResult(res, {
        redemptionDays,
        recipientName: inviteForm.recipientName, recipientEmail: inviteForm.recipientEmail, agencyName: inviteForm.agencyName,
        accessKind: inviteForm.accessKind, accessDays: days, notes: inviteForm.notes,
        departmentProfileIncluded: includeDeptProfile, departmentProfileName: adminProvisioning.summary?.departmentName ?? null,
      })
      setCreated(card)
      if (res.alreadyExists) setNotice('This invitation was already created; no duplicate invitation or repeated email was sent. Open it in Invitation history or use Resend Invitation to send a new link.')
      setInviteForm({ ...inviteForm, recipientName: '', recipientEmail: '', agencyName: '', notes: '' })
      setIncludeDeptProfile(false)
      await load()
    } catch (err) {
      setError((err as Error)?.message || 'Invitation could not be created.')
    } finally {
      inviteSendingRef.current = false
      setInviteSending(false)
    }
  }

  async function resendCreatedInvitation() {
    if (!created || createdResendingRef.current) return
    const days = created.redemptionDays || 14
    if (typeof window !== 'undefined' && !window.confirm(`Resend this invitation to ${created.recipientEmail}? A new secure link will replace the previous link, and the previous link will stop working immediately. Recipient, access duration, department profile and notes are preserved. New redemption deadline: ${days} days from now.`)) return
    setError(''); setNotice(''); createdResendingRef.current = true; setCreatedResending(true)
    try {
      const res = await adminSendInvitation(session, created.id, days)
      const card = buildCreatedCardFromResult(res, { ...created, redemptionDays: days })
      setCreated(card)
      await load()
    } catch (err) {
      setError((err as Error)?.message || 'Invitation could not be resent.')
      await load()
    } finally {
      createdResendingRef.current = false
      setCreatedResending(false)
    }
  }

  function openInvitationDetail(inv: InvitationRow) {
    setSelectedInvitation(inv)
    setInvitationActionError('')
    setInvitationActionResult(null)
    setOpenRevokedSwipeId(null)
  }

  async function sendExistingInvitation(inv: InvitationRow) {
    if (invitationSendingRef.current) return
    if (inv.status !== 'pending') { setInvitationActionError('Only pending invitations can be sent. Redeemed, revoked and expired invitations cannot be resent.'); return }
    const actionLabel = !inv.email_delivery_status || inv.email_delivery_status === 'not_sent' ? 'Send' : 'Resend'
    if (typeof window !== 'undefined' && !window.confirm(`${actionLabel} invitation to ${inv.recipient_email || 'the recipient'}? A new secure link will be created and the previous invitation link will stop working immediately. Recipient, access duration, encrypted department profile and notes are preserved. New redemption deadline: 14 days from now.`)) return
    setInvitationActionError(''); setInvitationActionResult(null); invitationSendingRef.current = true; setInvitationSending(true)
    try {
      const res = await adminSendInvitation(session, inv.id, 14)
      const delivery = normalizeEmailDelivery(res.emailDelivery, res.emailDeliveryStatus)
      const invResp = res.invitation || res
      const token = typeof res.token === 'string' ? res.token : ''
      const deadline = invResp.redemptionExpiresAt || res.redemptionExpiresAt || inv.redemption_expires_at
      setInvitationActionResult({ link: token ? inviteLink(token) : '', deadline, emailDelivery: delivery, attemptCount: res.emailAttemptCount })
      setSelectedInvitation({
        ...inv,
        redemption_expires_at: deadline,
        email_delivery_status: invitationEmailStatusKey(delivery.status),
        email_provider_id: delivery.providerMessageId,
        email_provider_accepted_at: delivery.providerAcceptedAt,
        email_delivery_error: delivery.error,
        email_delivery_confirmed: delivery.confirmed,
        email_attempt_count: res.emailAttemptCount ?? ((inv.email_attempt_count ?? 0) + 1),
        email_last_attempt_at: new Date().toISOString(),
        email_delivered_at: delivery.status === 'delivered' ? (inv.email_delivered_at || new Date().toISOString()) : inv.email_delivered_at,
        email_failed_at: delivery.status === 'failed' ? new Date().toISOString() : inv.email_failed_at,
        department_profile_included: invResp.departmentProfileIncluded ?? inv.department_profile_included,
        department_profile_name: invResp.departmentProfileName ?? inv.department_profile_name,
      })
      await load()
    } catch (err) {
      setInvitationActionError((err as Error)?.message || 'Invitation could not be sent.')
      await load()
    } finally {
      invitationSendingRef.current = false
      setInvitationSending(false)
    }
  }

  async function regenerate(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Replace this invitation link? The previous link will stop working immediately. No email is sent by this link-only action.')) return
    const inv = invitations.find((x) => x.id === id) || null
    setError(''); setNotice(''); setCreated(null); setLoading(true)
    try {
      const res = await adminRegenerateInvitation(session, id)
      setCreated({
        id, link: inviteLink(res.token), recipientName: inv?.recipient_name || '', recipientEmail: inv?.recipient_email || '',
        agencyName: inv?.agency_name || null, accessKind: inv?.access_kind || 'beta', accessDays: inv?.access_days ?? null,
        redemptionExpiresAt: res.redemptionExpiresAt, notes: inv?.notes || null,
        departmentProfileIncluded: !!inv?.department_profile_included, departmentProfileName: inv?.department_profile_name || null,
        redemptionDays: 14, emailDelivery: normalizeEmailDelivery(null, 'not_sent'), emailAttemptCount: inv?.email_attempt_count ?? 0,
      })
      setNotice('Replacement link created. The previous link is now invalid; the new token is shown only once and no email was sent. Use Resend Invitation to email it.')
      await load()
    } catch (err) { setError((err as Error)?.message || 'Could not regenerate invitation.') } finally { setLoading(false) }
  }
  async function revokeInvite(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Revoke this invitation? The recipient will no longer be able to redeem it.')) return
    setError(''); setNotice(''); setLoading(true)
    try { await adminRevokeInvitation(session, id); setNotice('Invitation revoked.'); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not revoke invitation.') } finally { setLoading(false) }
  }
  async function deleteRevokedInvite(inv: InvitationRow) {
    if (typeof window !== 'undefined' && !window.confirm(`Delete revoked invitation for ${inv.recipient_email || inv.recipient_name || 'recipient'}? This removes it from the admin list and permanently invalidates its link.`)) return
    setError(''); setNotice(''); setCreated(null); setOpenRevokedSwipeId(null); setLoading(true)
    try { await adminDeleteInvitation(session, inv.id); setNotice('Revoked invitation deleted.'); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not delete revoked invitation.') } finally { setLoading(false) }
  }
  async function deleteAllRevoked() {
    const count = invitations.filter((inv) => inv.status === 'revoked').length
    if (count === 0) return
    if (typeof window !== 'undefined' && !window.confirm(`Delete all ${count} revoked invitation${count === 1 ? '' : 's'}? This removes them from the admin list and permanently invalidates their links.`)) return
    setError(''); setNotice(''); setCreated(null); setOpenRevokedSwipeId(null); setLoading(true)
    try {
      const res = await adminDeleteAllRevokedInvitations(session)
      setNotice(`Deleted ${res.deletedCount} revoked invitation${res.deletedCount === 1 ? '' : 's'}.`)
      await load()
    } catch (err) { setError((err as Error)?.message || 'Could not delete revoked invitations.') } finally { setLoading(false) }
  }
  async function applyMembership(userId: string, tier: EntitlementTier, days: number | null) {
    if (typeof window !== 'undefined' && !window.confirm(`Change this account's membership to ${tier === 'free' ? 'Free' : `${entitlementLabel(tier)}${days === null ? ' (indefinite)' : ` (${days} days)`}`}?`)) return
    setError(''); setNotice(''); setLoading(true)
    try {
      await adminSetMembership(session, userId, tier, days)
      const label = tier === 'free' ? 'Free access' : `${entitlementLabel(tier)}${days === null ? ' (indefinite)' : ` (${days} days)`}`
      setNotice(`Membership updated: ${label}.`)
      await load()
    } catch (err) { setError((err as Error)?.message || 'Could not update membership.') } finally { setLoading(false) }
  }
  async function extendMembership(userId: string, days: number) {
    setError(''); setNotice(''); setLoading(true)
    try { await adminExtendMembership(session, userId, days); setNotice(`Membership extended by ${days} days.`); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not extend membership.') } finally { setLoading(false) }
  }
  async function revokeMembership(userId: string) {
    if (typeof window !== 'undefined' && !window.confirm('Revoke premium access for this account? The account returns to Free; local records are preserved.')) return
    setError(''); setNotice(''); setLoading(true)
    try { await adminRevokeMembership(session, userId); setNotice('Premium access revoked; the account remains Free and local data is untouched.'); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not revoke membership.') } finally { setLoading(false) }
  }
  async function removeDevice(deviceId: string) {
    if (typeof window !== 'undefined' && !window.confirm('Remove this device? Its next premium entitlement request will be denied.')) return
    setError(''); setNotice(''); setLoading(true)
    try { await adminRemoveDevice(session, deviceId); setNotice('Device removed. Future premium authorization on that device is denied when it next checks in.'); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not remove device.') } finally { setLoading(false) }
  }
  async function setDeviceLimit(userId: string) {
    setError(''); setNotice('')
    const raw = (deviceLimitDraft[userId] ?? '').trim()
    const limit = raw === '' ? null : Number(raw)
    if (limit !== null && (!Number.isFinite(limit) || limit < 1 || limit > 50)) { setError('Device limit must be 1–50, or blank for the default (3).'); return }
    setLoading(true)
    try { const res = await adminSetDeviceLimit(session, userId, limit); setNotice(`Device limit updated to ${res.effectiveLimit}${limit === null ? ' (default)' : ''}.`); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not update device limit.') } finally { setLoading(false) }
  }

  const groups = useMemo(() => {
    const now = Date.now()
    const g: Record<'pending' | 'redeemed' | 'expired' | 'revoked', InvitationRow[]> = { pending: [], redeemed: [], expired: [], revoked: [] }
    for (const inv of invitations) {
      if (inv.status === 'pending' && Date.parse(inv.redemption_expires_at) <= now) g.expired.push(inv)
      else if (inv.status === 'pending') g.pending.push(inv)
      else if (inv.status === 'redeemed') g.redeemed.push(inv)
      else g.revoked.push(inv)
    }
    return g
  }, [invitations])

  if (!session) return <p className="admin-alert">Administrator access requires a signed-in account with verified administrator permissions.</p>

  return (
    <div className="admin-panel" data-admin-panel>
      <div className="admin-head">
        <div>
          <p className="admin-eyebrow">Administrator</p>
          <h2 className="admin-title">{section === 'overview' ? BRAND.productName + ' Admin' : ({ statistics: 'Detailed Statistics', invitations: 'Invitations', requests: 'Invitation Requests', users: 'Users & Memberships', devices: 'Registered Devices', security: 'Security', legal: 'Legal & Compliance', states: 'State Management', health: 'System Health', 'pill-photos': 'Pill Photographs' } as const)[section]}</h2>
          <p className="admin-sub">{session.user.email} · server-verified access</p>
        </div>
        <button type="button" onClick={() => void refreshAdmin()} disabled={loading || requestsLoading} className="admin-refresh">{loading || requestsLoading ? 'Loading…' : 'Refresh'}</button>
      </div>
      {section !== 'overview' && (
        <button type="button" className="admin-secondary" style={{ alignSelf: 'flex-start', minHeight: 44 }} onClick={() => { setSection('overview'); setRequestDetail(null) }} data-admin-tab-button="overview">‹ Admin overview</button>
      )}
      {error && <p role="alert" className="admin-alert error">{error}</p>}
      {notice && <p role="status" className="admin-alert info">{notice}</p>}
      {created && (() => {
        const delivery = created.emailDelivery
        const deliveryMessage = emailDeliveryResultMessage(delivery)
        return (
          <div className="admin-card admin-created" data-invite-created data-created-invitation-id={created.id}>
            {(() => {
              const success = !created.alreadyExists && (delivery.status === 'provider_accepted' || delivery.status === 'delivered')
              const failure = delivery.status === 'failed' || delivery.status === 'unknown'
              return (
                <div className="admin-created-head">
                  <span className={`admin-created-icon ${success ? 'success' : failure ? 'error' : 'pending'}`} aria-hidden="true">
                    {success ? (
                      <svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    ) : failure ? (
                      <svg viewBox="0 0 24 24" width="22" height="22"><path d="M7 7l10 10M17 7 7 17" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.2" /><path d="M12 7v6l4 2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                    )}
                  </span>
                  <div className="min-w-0 grow">
                    <p className="admin-card-title" data-created-title>{created.alreadyExists ? 'Existing invitation' : success ? 'Invitation sent' : 'Invitation created'}</p>
                    {created.alreadyExists ? (
                      <p className="admin-note admin-created-message info" data-created-already>This invitation was already created by an earlier submission with the same request key. It was not created again and no duplicate email was sent. Open it in Invitation history or use Resend Invitation to send a new link.</p>
                    ) : (
                      <p className={`admin-created-message ${deliveryMessage.tone}`} role={deliveryMessage.tone === 'error' ? 'alert' : 'status'} data-created-email-message>
                        {deliveryMessage.text}{delivery.error ? <span data-created-email-error> {delivery.error}</span> : null}
                      </p>
                    )}
                  </div>
                </div>
              )
            })()}
            <div className="admin-rows admin-created-rows">
              <div><span>Recipient</span><b data-created-recipient>{created.recipientName ? `${created.recipientName} · ` : ''}{created.recipientEmail}</b></div>
              <div><span>{created.accessKind === 'complimentary' ? 'Complimentary access' : 'Beta access'}</span><b data-created-access>{invitationAccessLabel({ access_kind: created.accessKind, access_days: created.accessDays })}</b></div>
              <div><span>Redemption window</span><b data-created-window>{created.redemptionDays} days</b></div>
              <div><span>Invitation redemption deadline</span><b data-created-deadline>{fmt(created.redemptionExpiresAt)}</b></div>
              <div><span>Department profile</span><b data-created-profile>{created.departmentProfileIncluded ? `Included — ${created.departmentProfileName || 'Yes'}` : 'Not included'}</b></div>
              <div><span>Email status</span><b data-created-email-status={delivery.status}>{invitationEmailStatusLabel(delivery.status)}</b></div>
            </div>
            {created.link && (
              <>
                <p className="admin-note">One-time invitation link. Shown once — only a SHA-256 hash is stored on the server. Use Resend Invitation to replace it with a new emailed link.</p>
                <code className="admin-link" data-invite-link>{created.link}</code>
              </>
            )}
            <div className="admin-btn-row admin-created-actions">
              <button type="button" className="admin-primary" disabled={createdResending} onClick={() => void resendCreatedInvitation()} data-created-resend>{createdResending ? 'Sending Invitation…' : 'Resend Invitation'}</button>
              {created.link && <button type="button" className="admin-secondary" onClick={() => void shareLink(created.link, `${BRAND.productName} invitation`)}>Share Link</button>}
              {created.link && <button type="button" className="admin-secondary" onClick={() => void copyLink(created.link)}>Copy Link</button>}
              <button type="button" className="admin-secondary" onClick={() => setCreated(null)}>Dismiss</button>
            </div>
          </div>
        )
      })()}

      {section === 'overview' && (
        <div className="admin-section" data-admin-section="overview">
          <div className="admin-stat-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            {([['Registered users', stats?.registeredUsers], ['Active beta testers', stats?.activeBetaTesters], ['Pending invitations', stats?.pendingInvitations], ['Pending beta requests', requestCounts?.pending], ['Pro subscribers', stats?.activePro]] as const).map(([label, value]) => (
              <div key={label} className="admin-stat" style={{ minWidth: 0, padding: 12 }}><span>{label}</span><b>{value ?? '—'}</b></div>
            ))}
          </div>
          <button type="button" className="admin-primary" style={{ width: '100%', minHeight: 48 }} onClick={() => setSection('invitations')}>＋ Create Invitation</button>
          {([
            ['User management', [['invitations', 'Invitations', 'mail'], ['requests', 'Invitation Requests', 'mail'], ['users', 'Users & Memberships', 'users'], ['devices', 'Registered Devices', 'device']]],
            ['System administration', [['security', 'Security', 'shield'], ['legal', 'Legal & Compliance', 'legal'], ['pill-photos', 'Pill Photographs', 'photo'], ['states', 'State Management', 'map'], ['health', 'System Health', 'health'], ['statistics', 'Detailed Statistics', 'chart']]],
          ] as Array<[string, Array<[AdminSection, string, string]>]>).map(([heading, rows]) => (
            <section key={heading} aria-label={heading}>
              <p className="admin-eyebrow" style={{ margin: '12px 0 8px' }}>{heading}</p>
              <div className="admin-card" style={{ overflow: 'hidden' }}>
                {rows.map(([key, label, icon], index) => (
                  <button key={key} type="button" data-admin-tab-button={key} onClick={() => { setSection(key); setRequestDetail(null) }} style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', minHeight: 48, padding: '10px 0', border: 0, borderTop: index ? '1px solid var(--border)' : 'none', background: 'transparent', color: 'var(--text-primary)', textAlign: 'left', font: 'inherit', cursor: 'pointer' }} {...(key === 'requests' ? { 'data-admin-requests-overview-row': '' } : {})}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3895f8" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
                      <path d={({mail:'M3 5h18v14H3z M3 5l9 8 9-8',users:'M16 21v-3a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v3 M16 4a4 4 0 0 1 0 8 M22 21v-3a4 4 0 0 0-3-4 M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0',device:'M7 2h10v20H7z M11 18h2',shield:'M12 2l9 4v6c0 5-9 10-9 10S3 17 3 12V6z M8 12l3 3 5-6',legal:'M5 3h14v18H5z M8 7h8 M8 11h8 M8 15h5',map:'M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2z M9 3v16 M15 5v16',health:'M2 12h5l3-8 4 16 3-8h5',chart:'M4 20V10 M12 20V4 M20 20V14 M2 22h20',photo:'M4 6h16v13H4z M8 10h.01 M4 17l5-4 3 3 3-3 5 4'} as Record<string,string>)[icon]} />
                    </svg>
                    <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{label}</span>
                    {key === 'requests' && (requestCounts?.pending || 0) > 0 && <span className="admin-request-badge" data-admin-requests-overview-count>{requestCounts?.pending}</span>}
                    <span aria-hidden="true" style={{ opacity: .55, fontSize: 22 }}>›</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {section === 'statistics' && (
        <div className="admin-section" data-admin-section="statistics">
          <div className="admin-stat-grid">
            {([
              ['Registered users', stats?.registeredUsers, 'Anonymous users are not tracked or identified.'],
              ['Active beta testers', stats?.activeBetaTesters, 'Temporary beta access currently valid.'],
              ['Pending invitations', stats?.pendingInvitations, 'Unredeemed and unexpired.'],
              ['Expired beta accounts', stats?.expiredBeta, 'Automatically back to Free unless extended.'],
              ['Temporary complimentary', stats?.temporaryComplimentary, 'Admin-defined end date.'],
              ['Indefinite complimentary', stats?.indefiniteComplimentary, 'No expiration; revocable by admin.'],
              ['Free registered users', stats?.freeRegisteredUsers, 'Registered account with Free tier.'],
              ['Active Pro subscribers', stats?.activePro, 'Paid subscriptions are not activated.'],
              ['Active Free accounts (incl. expired/revoked)', stats?.activeFree, 'No active Pro entitlement.'],
              ['Expired memberships', stats?.expiredMemberships, 'Beta/Pro past their expiration.'],
              ['Revoked memberships', stats?.revokedMemberships, 'Administratively revoked.'],
              ['Expired invitations', stats?.expiredInvitations, 'Unredeemed links past redemption expiry.'],
              ['Revoked invitations', stats?.revokedInvitations, 'Revoked before redemption.'],
              ['Registered devices', stats?.totalDevices, 'Active registered Pro devices.'],
              ['Pending beta requests', requestCounts?.pending, 'Public beta access requests awaiting administrator review.'],
              ['Security flags (7 days)', stats?.securityFlagCount, 'Suspicious account-sharing indicators for review.'],
            ] as Array<[string, number | undefined, string]>).map(([label, value, hint]) => (
              <div key={label} className="admin-stat" title={hint}>
                <span>{label}</span><b>{value ?? '—'}</b>
              </div>
            ))}
          </div>
          <div className="admin-card">
            <p className="admin-card-title">Users by state</p>
            {stats && Object.keys(stats.usersByState || {}).length ? (
              <div className="admin-rows">{Object.entries(stats.usersByState).map(([st, count]) => <div key={st}><span>{st.toUpperCase()}</span><b>{count}</b></div>)}</div>
            ) : <p className="admin-note">No registered users yet. Anonymous users are not counted or identifiable.</p>}
            <p className="admin-note">Operational state databases: {(stats?.operationalStates || ['ks']).map((s) => s.toUpperCase()).join(', ')}. Kansas is the only operational state.</p>
            <p className="admin-note">Anonymous users are not counted, tracked or individually identifiable; only registered accounts appear above.</p>
            <p className="admin-note">Payments/billing are intentionally not activated. Membership architecture is ready for future Stripe integration without changing entitlement storage.</p>
          </div>
        </div>
      )}

      {section === 'requests' && (
        <div className="admin-section" data-admin-section="requests">
          {!requestDetail && !requestDetailLoading && (
            <>
              <div className="admin-card" data-admin-requests-header>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="admin-eyebrow">User Management</p>
                    <p className="admin-card-title">Invitation Requests</p>
                    <p className="admin-note">Public requests from cophub.app. Approving creates one existing-style email-bound, single-use, hashed-token invitation and sends it via the secured backend. Submitting a request never grants Pro access; membership begins only at redemption.</p>
                  </div>
                  <button type="button" onClick={() => void loadRequests(requestFilter, requestSearchApplied)} disabled={requestsLoading} className="admin-refresh" data-admin-requests-refresh>{requestsLoading ? 'Loading…' : 'Refresh requests'}</button>
                </div>
                <div className="admin-request-summary" data-admin-request-counts>
                  <span className="admin-request-pill pending" data-request-pending-count>Pending {requestCounts?.pending ?? '—'}</span>
                  <span className="admin-request-pill">Approved/Invited {requestCounts?.approved ?? '—'}</span>
                  <span className="admin-request-pill">Declined {requestCounts?.declined ?? '—'}</span>
                  <span className="admin-request-pill">Total {requestCounts?.all ?? '—'}</span>
                  {(requestCounts?.emailFailed || 0) > 0 && <span className="admin-request-pill failed" data-request-email-failed-count>Email failures {requestCounts?.emailFailed}</span>}
                </div>
                {requestCounts?.retention && <p className="admin-note">Retention (configurable): declined requests {requestCounts.retention.declined_days ?? 90} days · abandoned pending {requestCounts.retention.abandoned_pending_days ?? 180} days. Email status shows provider acceptance, not confirmed inbox delivery.</p>}
              </div>
              <div className="admin-card">
                <div className="admin-segmented admin-request-filters" role="tablist" aria-label="Request status filter">
                  {(['pending', 'approved', 'declined', 'all'] as const).map((f) => (
                    <button key={f} type="button" role="tab" aria-selected={requestFilter === f} className={`admin-filter-btn ${requestFilter === f ? 'active' : ''}`} onClick={() => { setRequestFilter(f); setRequestSearchApplied(requestSearchInput.trim()); setRequestDetail(null) }} data-admin-request-filter={f}>
                      {f === 'pending' ? `Pending${requestCounts ? ` (${requestCounts.pending})` : ''}` : f === 'approved' ? 'Approved' : f === 'declined' ? 'Declined' : 'All Requests'}
                    </button>
                  ))}
                </div>
                <form className="admin-request-search" onSubmit={(e) => { e.preventDefault(); setRequestSearchApplied(requestSearchInput.trim()); setRequestDetail(null); void loadRequests(requestFilter, requestSearchInput.trim()) }}>
                  <input aria-label="Search invitation requests" className="admin-input" placeholder="Search name, email, agency or state" value={requestSearchInput} onChange={(e) => setRequestSearchInput(e.target.value)} maxLength={120} data-admin-request-search />
                  <button type="submit" className="admin-secondary admin-btn-sm" data-admin-request-search-submit>Search</button>
                  {requestSearchApplied && <button type="button" className="admin-secondary admin-btn-sm" onClick={() => { setRequestSearchInput(''); setRequestSearchApplied(''); void loadRequests(requestFilter, '') }}>Clear</button>}
                </form>
              </div>
              {requestsError && <p role="alert" className="admin-alert error" data-admin-requests-error>{requestsError}</p>}
              {requestsLoading && requests.length === 0 && <p className="admin-note">Loading invitation requests…</p>}
              {!requestsLoading && requests.length === 0 && !requestsError && <div className="admin-card" data-admin-requests-empty><p className="admin-note">No invitation requests match this view.</p></div>}
              {requests.length > 0 && (
                <div className="admin-card admin-request-list" data-admin-request-list>
                  {requests.map((r) => (
                    <button key={r.id} type="button" className="admin-nav-row admin-request-row" onClick={() => void openRequest(r.id)} data-admin-request-row data-admin-request-id={r.id} data-admin-request-status={r.status}>
                      <span className="min-w-0 grow">
                        <span className="flex flex-wrap items-center gap-1.5"><span className="admin-row-title">{r.applicant_name}</span><span className={`admin-request-status ${r.status}`}>{requestStatusLabel(r.status)}</span>{r.email_delivery_status === 'failed' && <span className="admin-request-status failed">Email failed</span>}</span>
                        <span className="mt-0.5 block admin-row-meta">{r.agency} · {r.state} · {r.email}</span>
                        <span className="mt-0.5 block admin-row-meta">Submitted {fmt(r.submitted_at)}{r.position ? ` · ${r.position}` : ''}{r.invitation_id ? ` · Invitation ${r.invitation_status || 'created'}` : ''}{r.department_profile_included ? ` · Profile included: ${r.department_profile_name || 'Yes'}` : ''}</span>
                      </span>
                      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {requestDetailLoading && !requestDetail && <div className="admin-card"><p className="admin-note">Loading request details…</p></div>}
          {requestDetailError && !requestDetail && <div className="admin-card"><button type="button" className="admin-secondary admin-btn-sm" onClick={() => { setRequestDetailError(''); setRequestDetail(null) }}>← Back</button><p role="alert" className="admin-alert error mt-2">{requestDetailError}</p></div>}
          {requestDetail && (
            <div data-admin-request-detail data-admin-request-id={requestDetail.request.id} data-admin-request-status={requestDetail.request.status}>
              <div className="admin-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button type="button" className="admin-secondary admin-btn-sm" onClick={() => { setRequestDetail(null); setRequestActionError(''); setRequestActionNotice('') }} data-admin-request-back>← All requests</button>
                    <p className="admin-card-title mt-2">{requestDetail.request.applicant_name} <span className={`admin-request-status ${requestDetail.request.status}`}>{requestStatusLabel(requestDetail.request.status)}</span></p>
                    <p className="admin-row-meta">{requestDetail.request.agency} · {requestDetail.request.state} · {requestDetail.request.email}</p>
                  </div>
                  <button type="button" onClick={() => void reloadRequestDetail(requestDetail.request.id)} className="admin-refresh" data-admin-request-detail-refresh>Refresh detail</button>
                </div>
                {requestActionError && !requestConfirm && <p role="alert" className="admin-alert error mt-2" data-admin-request-error>{requestActionError}</p>}
                {requestActionNotice && <p role="status" className="admin-alert info mt-2" data-admin-request-notice>{requestActionNotice}</p>}
                <div className="admin-request-detail-grid mt-3">
                  <div><span>Request ID</span><b className="admin-mono">{requestDetail.request.id}</b></div>
                  <div><span>Submitted</span><b>{fmt(requestDetail.request.submitted_at)}</b></div>
                  <div><span>Position / role</span><b>{requestDetail.request.position || 'Not provided'}</b></div>
                  <div><span>Reviewing administrator</span><b>{requestDetail.request.reviewed_by_email || (requestDetail.request.reviewed_by ? requestDetail.request.reviewed_by : 'Not reviewed')}</b></div>
                  <div><span>Reviewed</span><b>{requestDetail.request.reviewed_at ? fmt(requestDetail.request.reviewed_at) : 'Not reviewed'}</b></div>
                  <div><span>Invitation</span><b>{requestDetail.request.invitation_id ? `${requestDetail.request.invitation_status || 'created'} · ${requestDurationLabel(requestDetail.request)}` : 'Not created'}</b></div>
                  <div><span>Invitation redemption deadline</span><b>{requestDetail.request.invitation_redemption_expires_at ? fmt(requestDetail.request.invitation_redemption_expires_at) : '—'}</b></div>
                  <div><span>Invitation redeemed</span><b>{requestDetail.request.invitation_redeemed_at ? fmt(requestDetail.request.invitation_redeemed_at) : 'Not redeemed'}</b></div>
                  <div data-admin-request-profile-status><span>Department profile</span><b>{requestDetail.request.department_profile_included ? `${requestDetail.request.department_profile_name || 'Included'} · ${provisioningStatusLabel(requestDetail.request.department_profile_status)}${requestDetail.request.department_profile_installed_at ? ` · ${fmt(requestDetail.request.department_profile_installed_at)}` : ''}` : 'Not included'}</b></div>
                  <div className="admin-request-span"><span>Reason for requesting beta access</span><b className="admin-request-reason">{requestDetail.request.reason || 'Not provided'}</b></div>
                </div>
              </div>

              <div className="admin-card" data-admin-request-delivery>
                <p className="admin-card-title">Invitation email delivery</p>
                <div className="admin-rows">
                  <div><span>Delivery status</span><b data-admin-request-email-status={requestDetail.request.email_delivery_status}>{emailDeliveryLabel(requestDetail.request)}</b></div>
                  <div><span>Provider acceptance</span><b>{requestDetail.request.email_provider_accepted_at ? fmt(requestDetail.request.email_provider_accepted_at) : '—'}</b></div>
                  <div><span>Last attempt</span><b>{requestDetail.request.email_attempted_at ? fmt(requestDetail.request.email_attempted_at) : '—'} · {requestDetail.request.email_attempt_count} attempt{requestDetail.request.email_attempt_count === 1 ? '' : 's'}</b></div>
                  <div><span>Provider message ID</span><b className="admin-mono">{requestDetail.request.email_provider_id || '—'}</b></div>
                  <div><span>Confirmed inbox delivery</span><b>Not confirmed (provider acceptance is not delivery confirmation)</b></div>
                </div>
                {requestDetail.request.email_delivery_status === 'failed' && (
                  <p className="admin-alert error mt-2" role="alert" data-admin-request-delivery-failure>Email delivery failed: {requestDetail.request.email_delivery_error || 'Provider rejected or network failure.'} You can retry with a replacement invitation link; the previous link will stop working. No duplicate invitation is created.</p>
                )}
                <p className="admin-note">Emails are sent only through the secured beta-request backend using Resend. Plaintext invitation tokens are never stored or logged here. To copy an invitation link manually, use Invitations → Replace link; that replaces the emailed link.</p>
                {requestDetail.request.invitation_id && <div className="admin-btn-row mt-2"><button type="button" className="admin-secondary admin-btn-sm" onClick={() => { setSection('invitations'); setRequestDetail(null) }} data-admin-open-invitations>Open Invitations for manual link replacement/copy</button></div>}
              </div>

              <div className="admin-card" data-admin-request-actions>
                <p className="admin-card-title">Administrative notes</p>
                <label className="admin-field"><span>Internal notes (never shown to applicants)</span>
                  <textarea className="admin-input" rows={3} maxLength={2000} value={requestNotesDraft} onChange={(e) => setRequestNotesDraft(e.target.value)} placeholder="Internal review notes, agency verification, follow-up…" data-admin-request-notes />
                </label>
                <div className="admin-btn-row mt-2">
                  <button type="button" className="admin-secondary admin-btn-sm" disabled={!!requestActionBusy} onClick={() => void saveRequestNotes()} data-admin-request-save-notes>{requestActionBusy === 'notes' ? 'Saving…' : 'Save notes'}</button>
                </div>

                {requestDetail.request.status === 'pending' && (
                  <div className="admin-request-decision" data-admin-request-pending-actions>
                    <p className="admin-card-title mt-3">Approve or decline</p>
                    <div className="admin-form-grid mt-2">
                      <label className="admin-field"><span>Pro access duration</span>
                        <select className="admin-input" value={requestDuration} onChange={(e) => setRequestDuration(e.target.value)} data-admin-request-duration>
                          <option value="7">7 days</option><option value="14">14 days</option><option value="30">30 days</option><option value="60">60 days (default)</option><option value="90">90 days</option><option value="custom">Custom duration…</option><option value="indefinite">Indefinite complimentary Pro</option>
                        </select>
                      </label>
                      {requestDuration === 'custom' && <label className="admin-field"><span>Custom beta duration (1–3650 days)</span><input type="number" min={1} max={3650} className="admin-input" value={requestCustomDays} onChange={(e) => setRequestCustomDays(e.target.value)} data-admin-request-custom-days /></label>}
                      <label className="admin-field"><span>Invitation redemption expiration (days from approval/resend)</span><input type="number" min={1} max={365} className="admin-input" value={requestRedemptionDays} onChange={(e) => setRequestRedemptionDays(e.target.value)} data-admin-request-redemption-days /></label>
                    </div>
                    <p className="admin-note mt-2">Beta membership begins only when the applicant redeems the emailed invitation. Approval creates a single email-bound invitation and sends the email automatically; no Pro access is granted now.</p>
                    <div className="admin-card mt-2" data-request-profile-panel>
                      <p className="admin-card-title">Department profile</p>
                      <div className="admin-rows">
                        <div><span>Applicant agency</span><b data-request-applicant-agency>{requestDetail.request.agency || 'Not provided'}</b></div>
                        <div><span>Your department profile</span><b data-request-admin-department>{adminProfile?.name || 'No valid department profile configured'}</b></div>
                      </div>
                      {adminProfile && requestDetail.request.agency && agenciesLookSimilar(requestDetail.request.agency, adminProfile.name) && (
                        <p className="admin-alert info mt-2" data-request-profile-suggestion>The applicant agency name looks similar to your configured department profile ({adminProfile.name}). This is a nonbinding suggestion only — the profile is never attached automatically. Enable “Include My Department Profile” below if you want this invitation to include it.</p>
                      )}
                      <label className="legal-gate-check mt-2" htmlFor="request-include-profile">
                        <input id="request-include-profile" type="checkbox" checked={requestIncludeDeptProfile} disabled={!adminProvisioning.snapshot || !adminProvisioning.summary} onChange={(e) => { setRequestIncludeDeptProfile(e.target.checked); setRequestActionError('') }} data-request-include-profile />
                        <span><b>Include My Department Profile</b>{adminProvisioning.summary ? ` — ${adminProvisioning.summary.departmentName}` : ''}</span>
                      </label>
                      {!adminProvisioning.snapshot && <p className="admin-note" data-request-profile-unavailable>{adminProvisioning.error}</p>}
                      {adminProvisioning.summary && requestIncludeDeptProfile && <DepartmentProfilePreview summary={adminProvisioning.summary} />}
                      {adminProvisioning.summary && !requestIncludeDeptProfile && <p className="admin-note">Off by default. The recipient installs an independent local copy on redemption; existing local profiles are compared and never silently overwritten.</p>}
                    </div>
                    <div className="admin-btn-row mt-3">
                      <button type="button" className="admin-primary" disabled={!!requestActionBusy} onClick={() => openRequestConfirm('approve', requestDetail.request)} data-admin-request-approve>Approve &amp; send invitation…</button>
                      <button type="button" className="admin-secondary danger" disabled={!!requestActionBusy} onClick={() => openRequestConfirm('decline', requestDetail.request)} data-admin-request-decline>Decline…</button>
                    </div>
                  </div>
                )}
                {(requestDetail.request.status === 'approved' || requestDetail.request.status === 'invitation_sent') && requestDetail.request.invitation_status !== 'redeemed' && (
                  <div className="admin-request-decision" data-admin-request-resend-actions>
                    <p className="admin-card-title mt-3">Send / resend invitation</p>
                    <p className="admin-note">Retry or replace the invitation email. This rotates the token on the SAME invitation row (no duplicate invitation); the previous link stops working.</p>
                    <div className="admin-form-grid mt-2">
                      <label className="admin-field"><span>New redemption deadline (days from now)</span><input type="number" min={1} max={365} className="admin-input" value={requestRedemptionDays} onChange={(e) => setRequestRedemptionDays(e.target.value)} data-admin-request-resend-days /></label>
                    </div>
                    <div className="admin-btn-row mt-3">
                      <button type="button" className="admin-secondary" disabled={!!requestActionBusy} onClick={() => openRequestConfirm('resend', requestDetail.request)} data-admin-request-resend>{requestDetail.request.email_delivery_status === 'failed' ? 'Retry / resend invitation…' : 'Resend invitation…'}</button>
                    </div>
                  </div>
                )}
                {requestDetail.request.status === 'declined' && <p className="admin-note mt-3">This request was declined. No invitation was created. You can still add internal notes.</p>}
                {requestDetail.request.status === 'redeemed' && <p className="admin-note mt-3">The invitation was redeemed and beta membership started at redemption. No resend is available.</p>}
              </div>

              <div className="admin-card" data-admin-request-history>
                <p className="admin-card-title">Request history</p>
                {requestDetail.events.length === 0 ? <p className="admin-note">No history events recorded.</p> : requestDetail.events.map((ev) => (
                  <p key={ev.id} className="admin-row-meta" data-admin-request-event={ev.action}><b>{ev.action}</b> · {fmt(ev.created_at)}{ev.actor_email ? ` · ${ev.actor_email}` : ''}{ev.metadata && Object.keys(ev.metadata).length ? ` · ${JSON.stringify(ev.metadata).slice(0, 180)}` : ''}</p>
                ))}
              </div>
            </div>
          )}

          {requestConfirm && (
            <div className="legal-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !requestActionBusy) setRequestConfirm(null) }} data-admin-request-confirm={requestConfirm.action}>
              <section role="dialog" aria-modal="true" aria-labelledby="requestConfirmTitle" className="legal-report-card">
                <div className="legal-modal-head">
                  <div className="min-w-0">
                    <p className="legal-modal-kicker">Administrator confirmation · MFA verified</p>
                    <h2 id="requestConfirmTitle" className="legal-modal-title">{requestConfirm.action === 'approve' ? 'Approve request and send invitation?' : requestConfirm.action === 'decline' ? 'Decline beta access request?' : 'Resend invitation email?'}</h2>
                  </div>
                  <button type="button" onClick={() => setRequestConfirm(null)} disabled={!!requestActionBusy} className="legal-modal-close">Cancel</button>
                </div>
                <p className="legal-privacy-note"><b>{requestConfirm.request.applicant_name}</b> · {requestConfirm.request.email} · {requestConfirm.request.agency} · {requestConfirm.request.state}</p>
                {requestConfirm.action === 'approve' && (
                  <>
                  <p className="legal-privacy-note">This will atomically create one email-bound, single-use invitation and attempt to send the branded invitation email via Resend. Access: <b>{requestDuration === 'indefinite' ? 'Indefinite complimentary Pro' : requestDuration === 'custom' ? `${requestCustomDays || '?'} days beta Pro` : `${requestDuration} days beta Pro`}</b>; redemption deadline: <b>{requestRedemptionDays || '?'} days from now</b>. Beta membership begins only on redemption. Repeat/concurrent approval cannot create a duplicate invitation.</p>
                  <p className="legal-privacy-note" data-request-confirm-profile><b>Department profile:</b> {requestIncludeDeptProfile && adminProvisioning.summary ? `Included — ${adminProvisioning.summary.departmentName} (${adminProvisioning.summary.fineCount} fine entries). The invitation email tells the recipient their invitation includes a preconfigured department profile.` : 'Not included — invitation is standard.'}</p>
                  </>
                )}
                {requestConfirm.action === 'decline' && <p className="legal-privacy-note">This marks the request declined and creates no invitation or membership. The applicant is not automatically emailed. You can still add internal notes later.</p>}
                {requestConfirm.action === 'resend' && <p className="legal-privacy-note">This rotates the invitation token on the existing invitation row and attempts to send a new email with a new {requestRedemptionDays || '?'}-day redemption deadline. The previously emailed link will stop working. No duplicate invitation is created.</p>}
                <label className="admin-field"><span>Optional note for this action (saved only if provided / used as admin notes)</span>
                  <input className="admin-input" value={requestConfirmNote} onChange={(e) => setRequestConfirmNote(e.target.value)} maxLength={2000} placeholder="Review reference or note" data-admin-request-confirm-note />
                </label>
                {requestActionError && <p role="alert" className="admin-alert error" data-admin-request-confirm-error>{requestActionError}</p>}
                <div className="legal-privacy-actions">
                  <button type="button" className={`${requestConfirm.action === 'decline' ? 'admin-secondary danger' : 'admin-primary'} legal-privacy-btn`} disabled={!!requestActionBusy} onClick={() => void submitRequestConfirm()} data-admin-request-confirm-submit>{requestActionBusy ? 'Processing…' : requestConfirm.action === 'approve' ? 'Confirm approval & send' : requestConfirm.action === 'decline' ? 'Confirm decline' : 'Confirm resend'}</button>
                  <button type="button" className="legal-gate-secondary legal-privacy-btn" disabled={!!requestActionBusy} onClick={() => { setRequestConfirm(null); setRequestActionError('') }}>Cancel</button>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {section === 'invitations' && (
        <div className="admin-section" data-admin-section="invitations">
          <div className="admin-card" data-user-management-nav>
            <p className="admin-eyebrow">User Management</p>
            <button type="button" className="admin-nav-row" onClick={() => { setRequestDetail(null); setSection('requests') }} data-admin-requests-row>
              <span className="min-w-0 grow">
                <span className="block text-[15px] font-semibold text-[var(--text-primary)]">Invitation Requests</span>
                <span className="mt-0.5 block text-[11.5px] text-[var(--text-tertiary)]">Review public beta access requests, approve/decline, send invitations</span>
              </span>
              {(requestCounts?.pending || 0) > 0 && <span className="admin-request-badge" data-admin-requests-row-count>{requestCounts?.pending}</span>}
              <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2"><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
          <form onSubmit={(e) => void submitInvite(e)} className="admin-card admin-form" data-invite-form>
            <p className="admin-card-title">Create beta invitation</p>
            <div className="admin-form-grid">
              <label className="admin-field"><span>Recipient name (optional)</span><input value={inviteForm.recipientName} onChange={(e) => setInviteForm({ ...inviteForm, recipientName: e.target.value })} className="admin-input" /></label>
              <label className="admin-field"><span>Recipient email (required — email-bound)</span><input type="email" required value={inviteForm.recipientEmail} onChange={(e) => setInviteForm({ ...inviteForm, recipientEmail: e.target.value })} className="admin-input" /></label>
              <label className="admin-field"><span>Agency (optional)</span><input value={inviteForm.agencyName} onChange={(e) => setInviteForm({ ...inviteForm, agencyName: e.target.value })} className="admin-input" /></label>
              <label className="admin-field"><span>State assignment</span><input value="Kansas (only operational state)" disabled className="admin-input" /></label>
              <label className="admin-field"><span>Access type</span>
                <select value={inviteForm.accessKind} onChange={(e) => setInviteForm({ ...inviteForm, accessKind: e.target.value as 'beta' | 'complimentary' })} className="admin-input">
                  <option value="beta">Beta Tester (temporary Pro during testing)</option>
                  <option value="complimentary">Complimentary Pro (indefinite)</option>
                </select>
              </label>
              {inviteForm.accessKind === 'beta' && (
                <label className="admin-field"><span>Beta access duration (starts at redemption)</span>
                  <select value={inviteForm.duration} onChange={(e) => setInviteForm({ ...inviteForm, duration: e.target.value })} className="admin-input">
                    {['7', '14', '30', '60', '90', 'custom'].map((d) => <option key={d} value={d}>{d === 'custom' ? 'Custom…' : `${d} days${d === '60' ? ' (default)' : ''}`}</option>)}
                  </select>
                </label>
              )}
              {inviteForm.accessKind === 'beta' && inviteForm.duration === 'custom' && (
                <label className="admin-field"><span>Custom duration (days)</span><input type="number" min={1} max={3650} value={inviteForm.customDays} onChange={(e) => setInviteForm({ ...inviteForm, customDays: e.target.value })} className="admin-input" /></label>
              )}
              <label className="admin-field"><span>Link redemption expires after (days)</span><input type="number" min={1} max={365} value={inviteForm.redemptionDays} onChange={(e) => setInviteForm({ ...inviteForm, redemptionDays: e.target.value })} className="admin-input" /></label>
              <label className="admin-field admin-span-2"><span>Administrative notes (optional)</span><input value={inviteForm.notes} onChange={(e) => setInviteForm({ ...inviteForm, notes: e.target.value })} className="admin-input" /></label>
              <div className="admin-span-2 admin-card" data-invite-profile-panel>
                <label className="legal-gate-check" htmlFor="invite-include-profile">
                  <input id="invite-include-profile" type="checkbox" checked={includeDeptProfile} disabled={!adminProvisioning.snapshot || !adminProvisioning.summary} onChange={(e) => { setIncludeDeptProfile(e.target.checked); setError('') }} data-invite-include-profile />
                  <span><b>Include My Department Profile</b>{adminProvisioning.summary ? ` — ${adminProvisioning.summary.departmentName}` : ''}</span>
                </label>
                {!adminProvisioning.snapshot && <p className="admin-note" data-invite-profile-unavailable>{adminProvisioning.error}</p>}
                {adminProvisioning.summary && <DepartmentProfilePreview summary={adminProvisioning.summary} />}
                {adminProvisioning.summary && <p className="admin-note">{includeDeptProfile ? 'Included with this invitation: the recipient will receive an independent local copy on redemption after the legal gate. Existing local profiles are never silently overwritten.' : 'Off by default. Enable to include your configured department profile and active fine schedule with this invitation.'}</p>}
              </div>
            </div>
            <p className="admin-note">An invitation will be emailed to the recipient. Beta access begins when the invitation is redeemed.</p>
            {includeDeptProfile && adminProvisioning.summary && <p className="admin-note">Department profile snapshot is encrypted server-side and attached to this invitation only; it is never placed in the invitation URL or email body.</p>}
            <button type="submit" disabled={inviteSending || loading} className="admin-primary" data-invite-submit>{inviteSending ? 'Sending Invitation…' : 'Send Invitation'}</button>
          </form>

          {(['pending', 'redeemed', 'expired', 'revoked'] as const).map((key) => (
            <div key={key} className="admin-card" data-invite-group={key}>
              <div className="admin-card-head">
                <p className="admin-card-title">{key === 'pending' ? 'Pending' : key === 'redeemed' ? 'Redeemed' : key === 'expired' ? 'Expired' : 'Revoked'} invitations · {groups[key].length}</p>
                {key === 'revoked' && groups.revoked.length > 0 && (
                  <button type="button" className="admin-secondary danger admin-btn-sm" disabled={loading} onClick={() => void deleteAllRevoked()} data-revoked-delete-all>Delete all</button>
                )}
              </div>
              {groups[key].length === 0 ? <p className="admin-note">None.</p> : key === 'revoked' ? groups.revoked.map((inv) => (
                <SwipeRevokedRow
                  key={inv.id}
                  inv={inv}
                  open={openRevokedSwipeId === inv.id}
                  disabled={loading}
                  onOpenChange={(next) => setOpenRevokedSwipeId((cur) => next ? inv.id : (cur === inv.id ? null : cur))}
                  onDelete={() => void deleteRevokedInvite(inv)}
                  onReissue={() => void regenerate(inv.id)}
                />
              )) : groups[key].map((inv) => (
                <div key={inv.id} className="admin-list-row">
                  <div className="min-w-0">
                    <p className="admin-row-title">{inv.recipient_name || inv.recipient_email || 'Unnamed invitation'} <span className="admin-pill">{inv.access_kind === 'complimentary' ? 'Complimentary · indefinite' : `Beta · ${inv.access_days} days`}</span></p>
                    <p className="admin-row-meta">{inv.recipient_email ? `${inv.recipient_email} · ` : ''}{inv.agency_name ? `${inv.agency_name} · ` : ''}Created {fmt(inv.created_at)} · Link expires {fmt(inv.redemption_expires_at)}{inv.redeemed_at ? ` · Redeemed ${fmt(inv.redeemed_at)}` : ''}{inv.redeemed_by_email ? ` by ${inv.redeemed_by_email}` : ''}{inv.membership_expires_at ? ` · Membership until ${fmt(inv.membership_expires_at)}` : ''}</p>
                    {inv.department_profile_included && <p className="admin-row-meta" data-invite-profile-status>Department profile: <b>{inv.department_profile_name || 'Included'}</b> · {provisioningStatusLabel(inv.department_profile_status)}{inv.department_profile_installed_at ? ` · ${fmt(inv.department_profile_installed_at)}` : ''}</p>}
                    <InvitationEmailTrackingLine inv={inv} />
                    {inv.notes && <p className="admin-row-meta">Notes: {inv.notes}</p>}
                  </div>
                  {inv.status === 'pending' ? (
                    <div className="admin-btn-row">
                      <button type="button" className="admin-primary admin-btn-sm" disabled={loading} onClick={() => openInvitationDetail(inv)} data-open-invitation={inv.id}>Open</button>
                      <button type="button" className="admin-secondary danger" disabled={loading} onClick={() => void revokeInvite(inv.id)}>Revoke</button>
                    </div>
                  ) : inv.status !== 'redeemed' ? (
                    <div className="admin-btn-row">
                      <button type="button" className="admin-secondary" disabled={loading} onClick={() => void regenerate(inv.id)}>Reissue link</button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {section === 'users' && (
        <div className="admin-section" data-admin-section="users">
          <div className="admin-card">
            <p className="admin-card-title">Registered accounts · {profiles.length}</p>
            <p className="admin-note">Anonymous users are not registered, counted or individually manageable. Membership changes are server-verified and audited; local citations/appointments are never uploaded and remain on the officer&apos;s device.</p>
            {profiles.length === 0 ? <p className="admin-note">No accounts yet. Officers can keep using anonymous Free access without registering.</p> : profiles.map((p) => {
              const m = membershipByUser.get(p.id)
              const draft = grantDraft[p.id] || { tier: (m?.tier ?? 'free') as EntitlementTier, days: '' }
              return (
                <div key={p.id} className="admin-user-row">
                  <div className="min-w-0">
                    <p className="admin-row-title">{p.email || p.display_name || p.id} <span className="admin-pill">{memberStatus(m)}</span></p>
                    <p className="admin-row-meta">{p.primary_state.toUpperCase()} · Joined {fmt(p.created_at)}{m?.expires_at ? ` · Expires ${fmt(m.expires_at)}` : ''}{m?.source ? ` · Source ${m.source}` : ''} · Devices {devicesByUser.get(p.id) ?? 0} active · Limit {m?.device_limit ?? 'default (3)'}</p>
                  </div>
                  <div className="admin-grant-row">
                    <select aria-label={`Tier for ${p.email || p.id}`} value={draft.tier} onChange={(e) => setGrantDraft((d) => ({ ...d, [p.id]: { tier: e.target.value as EntitlementTier, days: draft.days } }))} className="admin-input admin-input-sm">
                      <option value="free">Free</option><option value="beta">Beta Tester</option><option value="pro">Pro</option><option value="complimentary">Complimentary</option>
                    </select>
                    <input aria-label={`Duration in days (blank = indefinite) for ${p.email || p.id}`} type="number" min={1} max={3650} placeholder="Days (blank = indefinite)" value={draft.days} onChange={(e) => setGrantDraft((d) => ({ ...d, [p.id]: { tier: draft.tier, days: e.target.value } }))} className="admin-input admin-input-sm" />
                    <button type="button" className="admin-primary admin-btn-sm" disabled={loading} onClick={() => {
                      const days = draft.tier === 'free' ? null : draft.days.trim() === '' ? null : Number(draft.days)
                      if (draft.tier === 'beta' && (days === null || !Number.isFinite(days))) { setError('Beta access requires a duration in days.'); return }
                      void applyMembership(p.id, draft.tier, days)
                    }}>Apply</button>
                  </div>
                  <div className="admin-btn-row">
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={loading} onClick={() => void applyMembership(p.id, 'complimentary', null)}>Complimentary indefinite</button>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={loading} onClick={() => void applyMembership(p.id, 'complimentary', 30)}>Complimentary 30 days</button>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={loading} onClick={() => void applyMembership(p.id, 'beta', 60)}>Beta 60 days</button>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={loading} onClick={() => void extendMembership(p.id, 30)}>Extend +30 days</button>
                    <button type="button" className="admin-secondary admin-btn-sm danger" disabled={loading} onClick={() => void revokeMembership(p.id)}>Revoke to Free</button>
                  </div>
                  <div className="admin-btn-row">
                    <input aria-label={`Device limit for ${p.email || p.id}`} type="number" min={1} max={50} placeholder={m?.device_limit ? String(m.device_limit) : 'Default (3)'} value={deviceLimitDraft[p.id] ?? ''} onChange={(e) => setDeviceLimitDraft((d) => ({ ...d, [p.id]: e.target.value }))} className="admin-input admin-input-sm" />
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={loading} onClick={() => void setDeviceLimit(p.id)}>Set device limit (blank = default)</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {section === 'devices' && (
        <div className="admin-section" data-admin-section="devices">
          <div className="admin-card">
            <p className="admin-card-title">Registered devices (Pro) · {devices.filter((d) => !d.revoked_at).length} active</p>
            <p className="admin-note">Default limit is 3 active devices per Pro account; per-user limits can be changed in Users. Device records store only a label, registration date and last active date — no GPS or hardware fingerprints. Removing a device denies its next premium entitlement refresh.</p>
            {devices.length === 0 ? <p className="admin-note">No devices registered yet.</p> : devices.map((d) => (
              <div key={d.id} className="admin-list-row" data-admin-device-row data-revoked={d.revoked_at ? 'true' : 'false'}>
                <div className="min-w-0">
                  <p className="admin-row-title">{d.label} <span className="admin-pill">{d.email || d.user_id}</span>{d.revoked_at ? <span className="admin-pill">Removed</span> : null}</p>
                  <p className="admin-row-meta">Registered {fmt(d.created_at)} · Last active {fmt(d.last_seen_at)} · Account limit {d.device_limit}</p>
                </div>
                {!d.revoked_at && <div className="admin-btn-row"><button type="button" className="admin-secondary admin-btn-sm danger" disabled={loading} onClick={() => void removeDevice(d.id)}>Remove device</button></div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'security' && (
        <div className="admin-section" data-admin-section="security">
          <div className="admin-card">
            <p className="admin-card-title">Security flags for manual review · {securityEvents.length}</p>
            <p className="admin-note">Lightweight, privacy-conscious indicators: repeated device-limit attempts, revoked-device attempts, frequent device removal/replacement, and invitation email mismatches. Flags never automatically ban a user; review before acting.</p>
            {securityEvents.length === 0 ? <p className="admin-note">No security flags recorded.</p> : securityEvents.map((ev) => (
              <div key={ev.id} className="admin-list-row" data-security-event={ev.kind}>
                <div className="min-w-0">
                  <p className="admin-row-title">{ev.kind.replace(/_/g, ' ')} <span className="admin-pill">{ev.email || ev.user_id || 'unknown'}</span></p>
                  <p className="admin-row-meta">{fmt(ev.created_at)}{ev.detail && Object.keys(ev.detail).length ? ` · ${JSON.stringify(ev.detail)}` : ''}</p>
                </div>
              </div>
            ))}
            <p className="admin-note">Supabase Auth rate-limits excessive authentication attempts separately. No paid fraud-detection, analytics or monitoring service is used. Security events are retained for 90 days and administrative audit entries for 365 days (pruned automatically when pg_cron is available).</p>
          </div>
          <div className="admin-card" data-admin-history>
            <p className="admin-card-title">Membership, invitation and device history</p>
            {audit.filter((a) => /^(membership|invitation|device)\./.test(a.action)).length === 0 ? <p className="admin-note">No membership, invitation or device history recorded yet.</p> : audit.filter((a) => /^(membership|invitation|device)\./.test(a.action)).slice(0, 40).map((a) => (
              <p key={a.id} className="admin-row-meta"><b>{a.action}</b> · {fmt(a.created_at)} · {a.target_id || ''}{a.metadata && Object.keys(a.metadata).length ? ` · ${JSON.stringify(a.metadata).slice(0, 140)}` : ''}</p>
            ))}
          </div>
        </div>
      )}

      {section === 'legal' && (
        <div className="admin-section" data-admin-section="legal">
          <div className="admin-card" data-admin-legal-compliance>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="admin-card-title">Legal &amp; Compliance</p>
                <p className="admin-note">Owner-provided legal documents are drafts pending owner and attorney review. This panel is the only place drafts can be reviewed. Approval and publication require administrator MFA (AAL2), an explicit confirmation, and are recorded in audit history. Publishing changes the shared legal source used by the app and marketing site; no build or legal-database sync changes agreement versions automatically.</p>
              </div>
              <button type="button" onClick={() => void loadLegal()} disabled={legalLoading} className="admin-refresh" data-admin-legal-refresh>{legalLoading ? 'Loading…' : 'Refresh'}</button>
            </div>
            {legalError && <p role="alert" className="admin-alert error" data-admin-legal-error>{legalError}</p>}
            {legalNotice && <p role="status" className="admin-alert info" data-admin-legal-notice>{legalNotice}</p>}
            {legalData && (
              <>
                <div className="admin-stat-grid mt-3">
                  <div className="admin-stat" title="Draft documents awaiting owner action"><span>Pending owner approvals</span><b data-admin-legal-pending>{legalData.pending_owner_approvals}</b></div>
                  <div className="admin-stat" title="Currently published and effective documents"><span>Effective documents</span><b>{legalData.active_documents.length}</b></div>
                  <div className="admin-stat" title="Registered accounts (anonymous users are never tracked)"><span>Registered accounts</span><b>{legalData.registered_users}</b></div>
                  <div className="admin-stat" title="Registered accounts with at least one server-verified acceptance record"><span>Users with acceptance</span><b>{legalData.users_with_any_acceptance}</b></div>
                  <div className="admin-stat" title="Registered accounts missing a currently effective core required document"><span>Users needing renewal</span><b data-admin-legal-renewal-count>{legalData.users_requiring_renewal.length}</b></div>
                  <div className="admin-stat" title="Server date used for effective-date checks"><span>Server date</span><b>{legalData.current_date}</b></div>
                </div>
                <p className="admin-note" data-admin-legal-scope-note>Aggregate acceptance data only: this panel never exposes users&apos; locally stored citations, calendar entries, department profiles, notes, backups or confidential records. Anonymous local acceptances are not visible here and are never represented as server-verified.</p>
              </>
            )}
            {legalLoading && !legalData && <p className="admin-note">Loading legal compliance data…</p>}
            {!legalLoading && !legalData && !legalError && <p className="admin-note">Legal compliance data is not loaded.</p>}
          </div>

          {legalData && (
            <>
              <div className="admin-card" data-admin-legal-documents>
                <p className="admin-card-title">Document versions &amp; publication controls — {legalData.documents.length} version{legalData.documents.length === 1 ? '' : 's'}</p>
                <p className="admin-note">Review the full draft before approval. Effective dates are never assigned automatically. A future effective date schedules the document while the prior effective version remains active until that date. Drafts never appear in the app, JavaScript bundles, public RPC responses or marketing pages.</p>
                {legalData.documents.map((doc) => {
                  const isDraft = doc.status === 'draft'
                  const isApproved = doc.approval_status === 'approved_for_publication' && (doc.status === 'approved' || doc.status === 'scheduled')
                  const statusText = doc.status === 'draft' ? 'Draft' : doc.status === 'approved' ? 'Approved — not published' : doc.status === 'scheduled' ? 'Scheduled' : doc.status === 'published' ? (doc.is_current_version ? 'Published — effective' : 'Published — prior') : 'Superseded'
                  return (
                    <div key={doc.id} className="admin-list-row" data-admin-legal-doc={doc.document_key} data-admin-legal-version={doc.version} data-admin-legal-id={doc.id} data-admin-legal-status={doc.status} data-admin-legal-approval={doc.approval_status}>
                      <div className="min-w-0">
                        <p className="admin-row-title">{doc.title} <span className="admin-pill">v{doc.version}</span> <span className="admin-pill">{statusText}</span></p>
                        <p className="admin-row-meta">Key {doc.document_key} · Effective {doc.effective_date ? effectiveDateLabel(doc.effective_date) : 'not assigned'} · Requires {doc.requires_acceptance ? doc.acceptance_type.replace(/_/g, ' ') : 'no acceptance'} · Contexts {doc.required_contexts.join(', ') || 'none'} · SHA-256 <code>{doc.content_hash.slice(0, 16)}…</code></p>
                        <p className="admin-row-meta">Approval {doc.approval_status.replace(/_/g, ' ')}{doc.approved_at ? ` · approved ${fmt(doc.approved_at)}` : ''}{doc.published_at ? ` · published ${fmt(doc.published_at)}` : ''}{doc.superseded_at ? ` · superseded ${fmt(doc.superseded_at)}` : ''} · Updated {fmt(doc.updated_at)}</p>
                      </div>
                      <div className="admin-btn-row">
                        <button type="button" className="admin-secondary admin-btn-sm" onClick={() => setLegalReviewDoc(doc)} data-admin-legal-review>Review draft</button>
                        {isDraft && <button type="button" className="admin-primary admin-btn-sm" disabled={legalActionBusy} onClick={() => openLegalConfirm('approve', doc)} data-admin-legal-approve>Approve for publication</button>}
                        {isApproved && <button type="button" className="admin-primary admin-btn-sm" disabled={legalActionBusy} onClick={() => openLegalConfirm('publish', doc)} data-admin-legal-publish>{doc.status === 'scheduled' ? 'Change schedule' : 'Publish…'}</button>}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="admin-card" data-admin-legal-acceptances>
                <p className="admin-card-title">Authenticated user acceptance status</p>
                <p className="admin-note">Aggregate counts of server-verified records from <code>legal_acceptances</code>. Historical versions are preserved; acceptance of an older version does not satisfy a newer effective version. Anonymous local records are not included.</p>
                {legalData.acceptance_counts.length === 0 ? <p className="admin-note">No authenticated acceptance records yet.</p> : (
                  <div className="admin-rows">
                    {legalData.acceptance_counts.map((c) => (
                      <div key={`${c.document_key}@${c.document_version}-${c.content_hash}`}>
                        <span>{c.document_key} v{c.document_version} · {c.acceptance_type.replace(/_/g, ' ')}</span>
                        <b>{c.accepted_users} user{c.accepted_users === 1 ? '' : 's'} · last {fmt(c.last_accepted_at)}</b>
                      </div>
                    ))}
                  </div>
                )}
                <p className="admin-card-title mt-3">Users requiring renewed acceptance</p>
                {legalData.active_documents.filter((d) => d.requires_acceptance && d.required_contexts.includes('core')).length === 0 ? (
                  <p className="admin-note" data-admin-legal-no-active>No core agreement is currently published and effective, so no user is required to renew acceptance. Mandatory acceptance activates only after owner approval, publication and the explicit effective date.</p>
                ) : legalData.users_requiring_renewal.length === 0 ? (
                  <p className="admin-note" data-admin-legal-all-current>All registered accounts have accepted the currently effective required agreements.</p>
                ) : (
                  <div className="admin-rows" data-admin-legal-renewal-list>
                    {legalData.users_requiring_renewal.map((u) => (
                      <div key={u.user_id}><span>{u.email || u.user_id}</span><b>Missing: {u.missing_document_keys.join(', ')}</b></div>
                    ))}
                  </div>
                )}
              </div>

              <div className="admin-card" data-admin-legal-history>
                <p className="admin-card-title">Publication &amp; approval audit history</p>
                {legalData.publication_events.length === 0 ? <p className="admin-note">No approval, publication, scheduling or supersession actions recorded yet.</p> : legalData.publication_events.map((ev) => (
                  <p key={ev.id} className="admin-row-meta" data-admin-legal-event={ev.action}><b>{ev.action}</b> · {ev.document_key} v{ev.document_version} · {fmt(ev.created_at)}{ev.effective_date ? ` · effective ${effectiveDateLabel(ev.effective_date)}` : ''}{ev.note ? ` · ${ev.note}` : ''} · hash {ev.content_hash.slice(0, 12)}…</p>
                ))}
                <p className="admin-note">Related administrator actions are also written to the existing audit log under <code>legal.approve</code> and <code>legal.publish</code>. No document has been approved or published during implementation; all six remain drafts pending explicit owner action.</p>
              </div>
            </>
          )}

          <LegalDocumentModal
            doc={legalReviewDoc as LegalViewerDocument | null}
            onClose={() => setLegalReviewDoc(null)}
            reviewMode
            statusLabel={legalReviewDoc ? `${legalReviewDoc.status} · ${legalReviewDoc.approval_status.replace(/_/g, ' ')} · not effective` : undefined}
          />

          {legalConfirm && (
            <div className="legal-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !legalActionBusy) setLegalConfirm(null) }} data-legal-admin-confirm={legalConfirm.mode}>
              <section role="dialog" aria-modal="true" aria-labelledby="legalConfirmTitle" className="legal-report-card">
                <div className="legal-modal-head">
                  <div className="min-w-0">
                    <p className="legal-modal-kicker">Administrator confirmation · MFA required</p>
                    <h2 id="legalConfirmTitle" className="legal-modal-title">{legalConfirm.mode === 'approve' ? 'Approve for publication?' : 'Publish legal agreement?'}</h2>
                  </div>
                  <button type="button" onClick={() => setLegalConfirm(null)} disabled={legalActionBusy} className="legal-modal-close">Cancel</button>
                </div>
                <p className="legal-privacy-note"><b>{legalConfirm.doc.title}</b> · Version {legalConfirm.doc.version} · SHA-256 <code>{legalConfirm.doc.content_hash.slice(0, 24)}…</code></p>
                {legalConfirm.mode === 'approve' ? (
                  <p className="legal-privacy-note">This marks the draft approved for publication. It does <b>not</b> publish it, assign an effective date, or prompt any user. A separate Publish action with an explicit effective date is still required.</p>
                ) : (
                  <>
                    <p className="legal-privacy-note">Publishing makes this version publicly readable and, on its effective date, mandatory where acceptance is required. Publishing an immediately effective version supersedes prior published/scheduled versions of the same document. This does not activate Stripe, payments, or commercial launch.</p>
                    <label className="admin-field"><span>Explicit effective date (today or future — never auto-assigned)</span>
                      <input type="date" className="admin-input" value={legalEffectiveDate} min={legalData?.current_date} onChange={(e) => setLegalEffectiveDate(e.target.value)} data-legal-confirm-date />
                    </label>
                  </>
                )}
                <label className="admin-field"><span>Optional audit note</span>
                  <input className="admin-input" value={legalConfirmNote} onChange={(e) => setLegalConfirmNote(e.target.value)} maxLength={500} placeholder="Owner approval reference or counsel review note" data-legal-confirm-note />
                </label>
                <label className="legal-gate-check" htmlFor="legal-admin-confirm-check">
                  <input id="legal-admin-confirm-check" type="checkbox" checked={legalConfirmChecked} onChange={(e) => setLegalConfirmChecked(e.target.checked)} data-legal-confirm-checkbox />
                  <span>{legalConfirm.mode === 'approve' ? 'I confirm that I reviewed this exact draft and version and approve it for publication.' : 'I confirm that this exact version is approved, that I have authority to publish it, and that the effective date above is intentional. I understand this action is audited and can affect users.'}</span>
                </label>
                {legalError && <p role="alert" className="admin-alert error" data-legal-confirm-error>{legalError}</p>}
                <div className="legal-privacy-actions">
                  <button type="button" className="legal-gate-primary legal-privacy-btn" disabled={!legalConfirmChecked || legalActionBusy} onClick={() => void submitLegalConfirm()} data-legal-confirm-submit>{legalActionBusy ? 'Saving…' : legalConfirm.mode === 'approve' ? 'Confirm approval' : 'Confirm publication'}</button>
                  <button type="button" className="legal-gate-secondary legal-privacy-btn" disabled={legalActionBusy} onClick={() => { setLegalConfirm(null); setLegalError('') }}>Cancel</button>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {section === 'states' && (
        <div className="admin-section" data-admin-section="states">
          <div className="admin-card">
            <p className="admin-card-title">State Management</p>
            <p className="admin-note">Kansas is the only operational state. Secure server controls exist for states with verified modules; the database trigger rejects enabling any state without a verified operational legal module. No other state database has been implemented or fabricated.</p>
            {states.length === 0 ? <p className="admin-note">State settings unavailable.</p> : (
              <div className="admin-state-list">
                {states.map((st) => (
                  <div key={st.state_id} className="admin-state-row">
                    <div><b>{st.state_id.toUpperCase()}</b><span className={`about-status-pill ${st.enabled ? 'ok' : 'warn'}`}>{st.enabled ? 'Operational' : st.availability}</span></div>
                    <p className="admin-row-meta">{st.legal_database_version ? `Legal DB ${st.legal_database_version} · ` : ''}{st.notes || 'Not available.'}</p>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled title="Only Kansas has a verified legal module; activation is blocked server-side.">{st.enabled ? 'Operational (locked)' : 'Enable (unavailable)'}</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {section === 'pill-photos' && (
        <div className="admin-section" data-admin-section="pill-photos">
          {photoConfigError && <p role="alert" className="admin-alert error" data-photo-config-error>{photoConfigError}</p>}
          {photoConfigNotice && <p role="status" className="admin-alert info" data-photo-config-notice>{photoConfigNotice}</p>}
          {photoConfigLoading && !photoConfig && <p className="admin-alert">Loading Pill Photograph settings…</p>}
          {!photoConfig && !photoConfigLoading && (
            <p className="admin-alert error" data-photo-fail-closed>Server photograph configuration could not be verified. Standard clients fail closed: photographs remain disabled until configuration is available.</p>
          )}

          <div className="admin-card" data-photo-emergency-controls>
            <p className="admin-card-title">Emergency controls</p>
            <p className="admin-note">Online-only photographs load directly from approved external providers only when a user selects View Pill Photograph. Disabling takes effect on the next request immediately; open photograph dialogs re-check server policy about every 4 seconds and stop displaying the photograph when disabled.</p>
            {photoConfig ? (
              <>
                <label className="admin-check-row">
                  <input type="checkbox" checked={photoDraftEnabled} onChange={(e) => setPhotoDraftEnabled(e.target.checked)} data-photo-global-enabled disabled={photoSaving} />
                  <span><b>Photographs globally enabled</b><small>Global emergency kill switch. When off, no photograph is loaded or displayed for any user.</small></span>
                </label>
                <div className="admin-rows">
                  <div><span>Currently effective on server</span><b data-photo-effective>{photoConfig.enabled ? 'Enabled' : 'Disabled (kill switch active)'}</b></div>
                  <div><span>Server configuration updated</span><b>{photoConfig.updatedAt ? fmt(photoConfig.updatedAt) : '—'}{photoConfig.updatedBy ? ` · ${photoConfig.updatedBy}` : ''}</b></div>
                  {photoConfig.reason ? <div><span>Last audit reason</span><b>{photoConfig.reason}</b></div> : null}
                </div>
              </>
            ) : (
              <p className="admin-note">Unavailable — standard clients default to disabled.</p>
            )}
          </div>

          <div className="admin-card" data-photo-providers-card>
            <p className="admin-card-title">Photograph providers</p>
            <p className="admin-note">Only providers with documented compatible reuse permission can be enabled. Providers with unresolved permissions are locked off server-side and cannot be enabled even by manipulated requests.</p>
            {PHOTO_PROVIDERS.map((provider) => {
              const approved = provider.approved
              const checked = provider.id === 'wikimedia_nlm'
                ? photoDraftProvider
                : provider.id === 'github_nlm_pillbox'
                  ? photoDraftGithubProvider
                  : false
              const effectiveFlag = provider.id === 'wikimedia_nlm'
                ? photoConfig?.providers?.wikimedia_nlm
                : provider.id === 'github_nlm_pillbox'
                  ? photoConfig?.providersExt?.github_nlm_pillbox
                  : false
              return (
                <div key={provider.id} className="admin-photo-provider" data-photo-provider={provider.id} data-photo-provider-status={provider.permissionStatus}>
                  <label className="admin-check-row">
                    <input
                      type="checkbox"
                      checked={approved ? checked : false}
                      disabled={!approved || !photoConfig || photoSaving}
                      onChange={(e) => {
                        if (provider.id === 'wikimedia_nlm') setPhotoDraftProvider(e.target.checked)
                        else if (provider.id === 'github_nlm_pillbox') setPhotoDraftGithubProvider(e.target.checked)
                      }}
                      data-photo-provider-toggle={provider.id}
                    />
                    <span>
                      <b>{provider.name}</b>
                      <small>{approved ? provider.permissionSummary : `${provider.blockedReason} ${provider.permissionSummary}`}</small>
                    </span>
                  </label>
                  <p className="admin-row-meta">
                    Status: <b>{approved ? 'Approved' : 'Excluded'}</b> · {provider.permissionStatus}
                    {provider.approved && photoConfig ? ` · effective: ${photoConfig.enabled && effectiveFlag ? 'enabled' : 'disabled'}` : ''}
                    {provider.infoUrl ? <> · <a href={provider.infoUrl} target="_blank" rel="noopener noreferrer">Source policy ↗</a></> : null}
                  </p>
                </div>
              )
            })}
          </div>

          <div className="admin-card" data-photo-coverage-card>
            <p className="admin-card-title">Coverage and verification</p>
            <p className="admin-note">Metadata verification date: <b data-photo-verified-date>{photoCatalog?.verifiedAt || photoCatalog?.generatedAt ? fmt(photoCatalog.verifiedAt || photoCatalog.generatedAt || '') : (photoCatalogError || 'Unavailable')}</b></p>
            {photoCatalog?.stats ? (() => {
              const st = photoCatalog.stats
              const num = (k: string) => typeof st[k] === 'number' ? Number(st[k]).toLocaleString('en-US') : String(st[k] ?? '—')
              return (
                <div className="admin-photo-stats" data-photo-stats>
                  <div><span>Searchable medication records</span><b>{num('searchableRecords')}</b></div>
                  <div><span>DailyMed label-media metadata records</span><b>{num('recordsWithDailyMedLabelMediaMetadata')}</b></div>
                  <div><span>Records with approved verified photograph</span><b>{num('recordsWithApprovedVerifiedPhotograph')}</b></div>
                  <div><span>Usable photograph coverage</span><b>{String(st.coveragePctOfSearchableRecords ?? '—')}%</b></div>
                  <div><span>Unique approved photographs</span><b>{num('uniqueApprovedPhotographs')}</b></div>
                  <div><span>Verified repackaged/shared associations</span><b>{num('approvedRepackagedAssociations')}</b></div>
                  <div><span>Exact NLM archive duplicate SPL associations</span><b>{num('approvedExactDuplicateAssociations')}</b></div>
                  <div><span>Total shared verified associations</span><b>{num('approvedAssociationsTotal')}</b></div>
                  <div><span>Records using shared verified photograph</span><b>{num('recordsWithSharedVerifiedPhotograph')}</b></div>
                  <div><span>Source photographs reused</span><b>{num('sourcePhotographsReused')}</b></div>
                  <div><span>Approved photo references / views</span><b>{num('approvedPhotoReferences')} / {num('approvedPhotoViews')}</b></div>
                  <div><span>Records with multiple views</span><b>{num('recordsWithMultipleApprovedPhotographViews')}</b></div>
                  <div><span>DailyMed records with unresolved photo permissions</span><b>{num('recordsWithUnresolvedDailyMedPhotographPermissions')}</b></div>
                  <div><span>Quarantined / rejected associations</span><b>{num('quarantinedOrRejectedAssociations')}</b></div>
                  <div><span>Duplicate approved photo references</span><b>{num('duplicateApprovedPhotoReferences')}</b></div>
                  <div><span>Average photo transfer size</span><b>{num('averagePhotoBytes')} bytes</b></div>
                  <div><span>Photo files stored by CopHub</span><b>0 (online-only)</b></div>
                  <div><span>Added recurring cost</span><b>$0</b></div>
                </div>
              )
            })() : <p className="admin-note">{photoCatalogError || 'Coverage statistics unavailable.'}</p>}
          </div>

          <div className="admin-card" data-photo-references-card>
            <p className="admin-card-title">Verified photograph references</p>
            <p className="admin-note">Disable individual problematic references without redeployment. Disabled references are excluded from the public catalog lookup on the next request immediately. Search and filter the catalog by medication, NDC, imprint, labeler, provider, controlled-substance schedule or verification status.</p>
            {photoAdminRows.length ? (
              <>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-photo-admin-filters>
                  <label className="admin-field sm:col-span-2">Search name, NDC, source NDC, imprint, labeler, provider, schedule or SPL evidence
                    <input
                      className="admin-input"
                      value={photoAdminQuery}
                      onChange={(e) => setPhotoAdminQuery(e.target.value)}
                      placeholder="e.g., oxycodone, 0603-5339, 5092V, Teva, NLM, CII, repack"
                      data-photo-admin-search
                      aria-label="Search photograph references"
                    />
                  </label>
                  <label className="admin-field">Provider
                    <select className="admin-input" value={photoAdminProvider} onChange={(e) => setPhotoAdminProvider(e.target.value)} data-photo-admin-provider-filter>
                      <option value="all">All providers</option>
                      {PHOTO_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="admin-field">Controlled-substance schedule
                    <select className="admin-input" value={photoAdminSchedule} onChange={(e) => setPhotoAdminSchedule(e.target.value)} data-photo-admin-schedule-filter>
                      <option value="all">All schedules</option>
                      <option value="federal:CII">Federal CII</option>
                      <option value="federal:CIII">Federal CIII</option>
                      <option value="federal:CIV">Federal CIV</option>
                      <option value="federal:CV">Federal CV</option>
                      <option value="kansas:CII">Kansas CII</option>
                      <option value="kansas:CIII">Kansas CIII</option>
                      <option value="kansas:CIV">Kansas CIV</option>
                      <option value="kansas:CV">Kansas CV</option>
                      <option value="controlled">Any verified federal or Kansas schedule</option>
                      <option value="none">No verified federal or Kansas schedule</option>
                    </select>
                  </label>
                  <label className="admin-field">Verification status
                    <select className="admin-input" value={photoAdminStatus} onChange={(e) => setPhotoAdminStatus(e.target.value)} data-photo-admin-status-filter>
                      <option value="all">All verification statuses</option>
                      <option value="current">Verified current product association</option>
                      <option value="historical">Verified historical/discontinued association</option>
                      <option value="labeler_changed">Archived/current labeler differs</option>
                      <option value="repackaged">Verified repackaged/shared association</option>
                      <option value="direct">Direct source photograph only</option>
                      <option value="exact_archive_duplicate">Exact NLM archive duplicate in SPL submission</option>
                    </select>
                  </label>
                </div>
                <div className="admin-btn-row" data-photo-admin-pagination>
                  <button type="button" className="admin-secondary admin-btn-sm" disabled={photoAdminPageData.page <= 0} onClick={() => setPhotoAdminPage((p) => Math.max(0, p - 1))} data-photo-admin-page-prev>Previous 50</button>
                  <span className="admin-row-meta" data-photo-admin-page-info>
                    Showing {photoAdminPageData.total ? photoAdminPageData.start + 1 : 0}–{photoAdminPageData.end} of {photoAdminPageData.total} matching references · page {photoAdminPageData.page + 1} of {photoAdminPageData.pages} · {photoDraftDisabledIds.length} disabled selected
                  </span>
                  <button type="button" className="admin-secondary admin-btn-sm" disabled={photoAdminPageData.page + 1 >= photoAdminPageData.pages} onClick={() => setPhotoAdminPage((p) => p + 1)} data-photo-admin-page-next>Next 50</button>
                </div>
                {photoAdminPageData.items.length ? photoAdminPageData.items.map((photo) => {
                  const disabled = photoDraftDisabledIds.includes(photo.id)
                  return (
                    <div key={photo.id} className="admin-check-row" data-photo-ref={photo.id} data-photo-row-type={photo.rowType || 'photograph'}>
                      <label>
                        <input
                          type="checkbox"
                          checked={!disabled}
                          disabled={!photoConfig || photoSaving}
                          onChange={(e) => {
                            const enable = e.target.checked
                            setPhotoDraftDisabledIds((prev) => enable ? prev.filter((x) => x !== photo.id) : [...new Set([...prev, photo.id])])
                          }}
                          data-photo-ref-toggle={photo.id}
                        />
                      </label>
                      <span>
                        <b>{photo.name || 'Medication'} · NDC {photo.productNdc}{adminPhotoImprint(photo) ? ` · imprint ${adminPhotoImprint(photo)}` : ''}{photo.sourceProductNdc && photo.sourceProductNdc !== photo.productNdc ? ` · source NDC ${photo.sourceProductNdc}` : ''}</b>
                        <small>
                          {photo.rowType === 'association' ? 'SHARED VERIFIED PHOTOGRAPH · ' : ''}
                          {(photo.relationship?.type === 'pillbox_exact_sha256_identical_spl_submission' || photo.provenance?.origin === 'nlm_pillbox_exact_sha256_duplicate_in_spl') ? `EXACT NLM ARCHIVE SHA-256 DUPLICATE${(photo.provenance?.sha256 || photo.relationship?.sha256) ? ` ${String(photo.provenance?.sha256 || photo.relationship?.sha256).slice(0, 12)}...` : ''} - NLM file ${photo.provenance?.nlmCreatedFile || photo.relationship?.nlmCreatedFile || '?'}${photo.relationship?.splSubmittedFile ? ` - SPL file ${photo.relationship.splSubmittedFile}` : ''} - ` : ''}
                          {photo.provider} · {photo.labelerName || photo.archivedLabeler || 'labeler unknown'}
                          {photo.sourceLabelerName && photo.sourceLabelerName !== photo.labelerName ? ` (source ${photo.sourceLabelerName})` : ''}
                          {' · '}license {adminPhotoLicenseStatus(photo)}
                          {' · '}{photo.federalSchedule ? `federal ${photo.federalSchedule}` : (photo.kansasSchedule ? `Kansas ${photo.kansasSchedule}` : 'no verified schedule')}
                          {' · '}{photo.continuityStatus === 'verified_historical_product' ? 'historical/discontinued association' : 'current product verified'}
                          {adminPhotoLabelerChanged(photo) ? ' · labeler changed' : ''}
                          {' · '}{photo.views?.length || 0} view(s) · {photo.matchMethod || 'verified association'}
                          {photo.rowType === 'association' && photo.relationship?.splSetId ? ` · SPL ${photo.relationship.splSetId} v${photo.relationship.splVersion || '?'} (${photo.relationship.type || 'equivalent'})` : ''}
                          {photo.matchFields?.length ? ` · matched ${photo.matchFields.join(', ')}` : ''}
                          {' · '}verified {photo.verifiedAt ? fmt(photo.verifiedAt) : '—'} · {disabled ? 'DISABLED' : 'available on request'}
                        </small>
                        {!disabled && <button type="button" className="admin-secondary admin-btn-sm" disabled={!photoConfig || photoSaving} onClick={() => { setPhotoDraftDisabledIds((prev) => [...new Set([...prev, photo.id])]); setPhotoDraftReason('Broken photograph reported by administrator; disabled pending review'); }} data-photo-report-broken={photo.id}>Report broken / disable</button>}
                      </span>
                    </div>
                  )
                }) : <p className="admin-note">No approved photograph references match these filters.</p>}
              </>
            ) : <p className="admin-note">No verified approved photograph references are present in the catalog.</p>}
          </div>

          <div className="admin-card" data-photo-quarantine-card>
            <p className="admin-card-title">Quarantined / rejected candidate review</p>
            <p className="admin-note">Read-only review of candidates not published because evidence was incomplete, conflicting, unavailable or awaiting permission. Quarantined candidates never appear in the public catalog.</p>
            {photoQuarantineError && <p className="admin-note" data-photo-quarantine-error>{photoQuarantineError}</p>}
            <label className="admin-field">Search quarantined candidates
              <input className="admin-input" value={photoQuarantineQuery} onChange={(e) => setPhotoQuarantineQuery(e.target.value)} placeholder="NDC, labeler, reason, SET ID" data-photo-quarantine-search />
            </label>
            <div className="admin-btn-row" data-photo-quarantine-pagination>
              <button type="button" className="admin-secondary admin-btn-sm" disabled={photoQuarantinePageData.page <= 0} onClick={() => setPhotoQuarantinePage((p) => Math.max(0, p - 1))} data-photo-quarantine-prev>Previous 50</button>
              <span className="admin-row-meta">Showing {photoQuarantinePageData.total ? photoQuarantinePageData.start + 1 : 0}–{photoQuarantinePageData.end} of {photoQuarantinePageData.total} quarantined candidates</span>
              <button type="button" className="admin-secondary admin-btn-sm" disabled={photoQuarantinePageData.page + 1 >= photoQuarantinePageData.pages} onClick={() => setPhotoQuarantinePage((p) => p + 1)} data-photo-quarantine-next>Next 50</button>
            </div>
            {photoQuarantinePageData.items.length ? photoQuarantinePageData.items.map((item, idx) => (
              <div key={item.id || item.productNdc || idx} className="admin-check-row" data-photo-quarantine-item={item.productNdc || item.id || idx}>
                <span>
                  <b>{item.name || item.productNdc || item.id || 'Candidate'} {item.productNdc ? `· NDC ${item.productNdc}` : ''}{item.sourceProductNdc ? ` · source NDC ${item.sourceProductNdc}` : ''}</b>
                  <small>{item.labelerName ? `${item.labelerName} · ` : ''}{item.reason || 'quarantined'}{item.setId ? ` · SPL SET ${item.setId}` : ''}{item.photoId ? ` · photo ${item.photoId}` : ''}{item.documentedSourceNdcs?.length ? ` · documented source ${item.documentedSourceNdcs.join(', ')}` : ''}{item.physicalPhotoSourceNdcs?.length ? ` · physical photo source ${item.physicalPhotoSourceNdcs.join(', ')}` : ''}{item.note ? ` · ${item.note}` : ''}</small>
                </span>
              </div>
            )) : <p className="admin-note">No quarantined candidates match this search.</p>}
          </div>

          <div className="admin-card" data-photo-gap-card>
            <p className="admin-card-title">Report missing, broken or restricted photograph</p>
            <p className="admin-note">Administrator-only report queue. Distinguish missing photographs from broken remote links, disabled providers, licensing restrictions and failed product associations. Server-side is_admin authorization is enforced by the RPC; reports never include officer, case or citation data.</p>
            {photoGapError && <p role="alert" className="admin-alert error" data-photo-gap-error>{photoGapError}</p>}
            {photoGapNotice && <p role="status" className="admin-alert info" data-photo-gap-notice>{photoGapNotice}</p>}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <label className="admin-field">Product NDC (required)
                <input className="admin-input" value={photoGapForm.productNdc} onChange={(e) => setPhotoGapForm((f) => ({ ...f, productNdc: e.target.value }))} placeholder="72578-008" data-photo-gap-ndc />
              </label>
              <label className="admin-field">Reason category
                <select className="admin-input" value={photoGapForm.reasonCode} onChange={(e) => setPhotoGapForm((f) => ({ ...f, reasonCode: e.target.value as PillPhotoGapReason }))} data-photo-gap-reason>
                  <option value="missing_photograph">Missing photograph — no approved source</option>
                  <option value="broken_link">Broken/removed remote photograph link</option>
                  <option value="disabled_provider">Disabled provider or photo reference</option>
                  <option value="licensing_restriction">Licensing restriction — media exists but permission unresolved</option>
                  <option value="failed_association">Failed or unverified product association</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="admin-field">Medication name
                <input className="admin-input" value={photoGapForm.medicationName} onChange={(e) => setPhotoGapForm((f) => ({ ...f, medicationName: e.target.value }))} data-photo-gap-medication />
              </label>
              <label className="admin-field">Labeler/manufacturer
                <input className="admin-input" value={photoGapForm.labelerName} onChange={(e) => setPhotoGapForm((f) => ({ ...f, labelerName: e.target.value }))} />
              </label>
              <label className="admin-field">Imprint
                <input className="admin-input" value={photoGapForm.imprint} onChange={(e) => setPhotoGapForm((f) => ({ ...f, imprint: e.target.value }))} />
              </label>
              <label className="admin-field">Color(s)
                <input className="admin-input" value={photoGapForm.colors} onChange={(e) => setPhotoGapForm((f) => ({ ...f, colors: e.target.value }))} placeholder="WHITE" />
              </label>
              <label className="admin-field">Shape(s)
                <input className="admin-input" value={photoGapForm.shapes} onChange={(e) => setPhotoGapForm((f) => ({ ...f, shapes: e.target.value }))} placeholder="OVAL" />
              </label>
              <label className="admin-field">Size mm
                <input className="admin-input" value={photoGapForm.sizeMm} onChange={(e) => setPhotoGapForm((f) => ({ ...f, sizeMm: e.target.value }))} inputMode="decimal" />
              </label>
              <label className="admin-field">Score value
                <input className="admin-input" value={photoGapForm.scoreValue} onChange={(e) => setPhotoGapForm((f) => ({ ...f, scoreValue: e.target.value }))} inputMode="numeric" />
              </label>
              <label className="admin-field">Dosage form
                <input className="admin-input" value={photoGapForm.dosageForm} onChange={(e) => setPhotoGapForm((f) => ({ ...f, dosageForm: e.target.value }))} placeholder="TABLET" />
              </label>
              <label className="admin-field sm:col-span-2">Notes (no officer/case/personal data)
                <input className="admin-input" value={photoGapForm.notes} maxLength={1200} onChange={(e) => setPhotoGapForm((f) => ({ ...f, notes: e.target.value }))} data-photo-gap-notes />
              </label>
            </div>
            <div className="admin-btn-row">
              <button type="button" className="admin-primary admin-btn-sm" disabled={!session || photoGapBusy} onClick={() => void submitPillPhotoGap()} data-photo-gap-submit>{photoGapBusy ? 'Saving…' : 'Save missing photograph report'}</button>
              <button type="button" className="admin-secondary admin-btn-sm" disabled={!session || photoGapBusy} onClick={() => void loadPillPhotoGaps()} data-photo-gap-refresh>Refresh reports</button>
              <button type="button" className="admin-secondary admin-btn-sm" onClick={exportMissingGapPriorities} data-photo-gap-export>Export report priorities JSON</button>
            </div>
            <div className="admin-btn-row" data-photo-gap-filters>
              <label className="admin-field">Report status
                <select className="admin-input" value={photoGapStatusFilter} onChange={(e) => setPhotoGapStatusFilter(e.target.value)} data-photo-gap-status-filter>
                  <option value="open">Open</option>
                  <option value="investigating">Investigating</option>
                  <option value="resolved">Resolved</option>
                  <option value="dismissed">Dismissed</option>
                  <option value="all">All</option>
                </select>
              </label>
              <label className="admin-field">Search reports
                <input className="admin-input" value={photoGapSearch} onChange={(e) => setPhotoGapSearch(e.target.value)} placeholder="NDC, name, imprint, reason, notes" data-photo-gap-search />
              </label>
            </div>
            {photoGapPageData.items.length ? photoGapPageData.items.map((r) => (
              <div key={r.id} className="admin-check-row" data-photo-gap-row={r.id} data-photo-gap-status={r.status}>
                <span>
                  <b>{r.medication_name || 'Reported medication'} · NDC {r.product_ndc} · {gapReasonLabel(r.reason_code)}</b>
                  <small>{r.imprint ? `imprint ${r.imprint} · ` : ''}{r.labeler_name ? `${r.labeler_name} · ` : ''}status {r.status} · created {fmt(r.created_at)}{r.notes ? ` · ${r.notes}` : ''}{r.resolution_note ? ` · resolution: ${r.resolution_note}` : ''}</small>
                  <span className="admin-btn-row">
                    <input className="admin-input" placeholder="Resolution note (optional)" value={photoGapResolutionNotes[r.id] || ''} onChange={(e) => setPhotoGapResolutionNotes((m) => ({ ...m, [r.id]: e.target.value }))} data-photo-gap-resolution-note={r.id} />
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={photoGapBusy} onClick={() => void updatePillPhotoGap(r, 'investigating')} data-photo-gap-mark-investigating={r.id}>Investigating</button>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={photoGapBusy} onClick={() => void updatePillPhotoGap(r, 'resolved')} data-photo-gap-mark-resolved={r.id}>Resolved</button>
                    <button type="button" className="admin-secondary admin-btn-sm" disabled={photoGapBusy} onClick={() => void updatePillPhotoGap(r, 'dismissed')} data-photo-gap-mark-dismissed={r.id}>Dismiss</button>
                  </span>
                </span>
              </div>
            )) : <p className="admin-note">No missing photograph reports match these filters.</p>}
          </div>

          <div className="admin-card" data-photo-missing-queue-card>
            <p className="admin-card-title">Searchable missing photograph queue (by unique physical appearance)</p>
            <p className="admin-note">Prioritizes uncovered physical appearances for administrative review and automated discovery. Distinguishes missing photographs, broken links, disabled providers, licensing restrictions and failed associations. <b data-photo-queue-stats>{photoQueue?.stats ? `${photoQueue.stats.totalUncoveredAppearances || 0} appearances · ${photoQueue.stats.totalUncoveredRecords || 0} records · ${photoQueue.stats.priorityCounts?.high || 0} high priority` : (photoQueueError || 'Queue unavailable')}</b></p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4" data-photo-queue-filters>
              <label className="admin-field">Search queue
                <input className="admin-input" value={photoQueueQuery} onChange={(e) => setPhotoQueueQuery(e.target.value)} placeholder="imprint, NDC, name, labeler, color, shape" data-photo-queue-search />
              </label>
              <label className="admin-field">Reason category
                <select className="admin-input" value={photoQueueReason} onChange={(e) => setPhotoQueueReason(e.target.value)} data-photo-queue-reason>
                  <option value="all">All reasons</option>
                  <option value="missing_photograph">Missing photograph</option>
                  <option value="broken_link">Broken link</option>
                  <option value="disabled_provider">Disabled provider</option>
                  <option value="licensing_restriction">Licensing restriction</option>
                  <option value="failed_association">Failed association</option>
                </select>
              </label>
              <label className="admin-field">Priority
                <select className="admin-input" value={photoQueuePriority} onChange={(e) => setPhotoQueuePriority(e.target.value)} data-photo-queue-priority>
                  <option value="all">All priorities</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="normal">Normal</option>
                </select>
              </label>
              <label className="admin-field">Schedule
                <select className="admin-input" value={photoQueueSchedule} onChange={(e) => setPhotoQueueSchedule(e.target.value)} data-photo-queue-schedule>
                  <option value="all">All schedules</option>
                  <option value="federal:CII">Federal CII</option>
                  <option value="federal:CIII">Federal CIII</option>
                  <option value="federal:CIV">Federal CIV</option>
                  <option value="federal:CV">Federal CV</option>
                  <option value="controlled">Any controlled</option>
                  <option value="none">No verified schedule</option>
                </select>
              </label>
            </div>
            <div className="admin-btn-row" data-photo-queue-pagination>
              <button type="button" className="admin-secondary admin-btn-sm" disabled={photoQueuePageData.page <= 0} onClick={() => setPhotoQueuePage((p) => Math.max(0, p - 1))} data-photo-queue-prev>Previous 50</button>
              <span className="admin-row-meta">Showing {photoQueuePageData.total ? photoQueuePageData.start + 1 : 0}–{photoQueuePageData.end} of {photoQueuePageData.total} uncovered appearances</span>
              <button type="button" className="admin-secondary admin-btn-sm" disabled={photoQueuePageData.page + 1 >= photoQueuePageData.pages} onClick={() => setPhotoQueuePage((p) => p + 1)} data-photo-queue-next>Next 50</button>
            </div>
            {photoQueuePageData.items.length ? photoQueuePageData.items.map((e) => (
              <div key={e.id} className="admin-check-row" data-photo-queue-entry={e.id} data-photo-queue-reason={e.reasonCode} data-photo-queue-priority={e.priority}>
                <span>
                  <b>{e.names?.[0] || 'Unnamed medication'} · imprint {e.imprint || '—'} · {e.colors?.join(';') || '—'} · {e.shapes?.join(';') || '—'} · {e.sizeMm ?? '—'} mm · {e.dosageForm || '—'}</b>
                  <small>{e.recordCount} record(s) · NDCs {e.ndcs?.slice(0, 8).join(', ')}{e.ndcs?.length > 8 ? '…' : ''} · {e.labelers?.join('; ') || 'labeler unknown'} · {gapReasonLabel(e.reasonCode)} · priority {e.priority} ({e.priorityScore}) · media {e.dailyMedMediaCount || 0}{e.adminReported ? ` · admin reports ${e.adminReported}` : ''}{e.federalSchedules?.length ? ` · federal ${e.federalSchedules.join(',')}` : ''}{e.kansasSchedules?.length ? ` · Kansas ${e.kansasSchedules.join(',')}` : ''}</small>
                </span>
              </div>
            )) : <p className="admin-note">No queue entries match these filters.</p>}
          </div>

          <div className="admin-card" data-photo-save-card>
            <p className="admin-card-title">Save photograph policy</p>
            <label className="admin-field">Audit reason (optional)
              <input className="admin-input" value={photoDraftReason} maxLength={500} onChange={(e) => setPhotoDraftReason(e.target.value)} placeholder="e.g., emergency disable, takedown request, provider outage" data-photo-reason disabled={!photoConfig || photoSaving} />
            </label>
            <div className="admin-btn-row">
              <button type="button" className="admin-primary" disabled={!photoConfig || photoConfigLoading || photoSaving} onClick={() => void savePillPhotoConfig()} data-photo-save>{photoSaving ? 'Saving…' : 'Save photograph settings'}</button>
              <button type="button" className="admin-secondary" disabled={photoConfigLoading || photoSaving} onClick={() => void loadPillPhotos()} data-photo-reload>{photoConfigLoading ? 'Reloading…' : 'Reload server configuration'}</button>
            </div>
            <p className="admin-note">All updates are enforced server-side by the existing authenticated administrator check (is_admin, including MFA when enrolled) and recorded in the administrative audit log. Standard users cannot modify this policy.</p>
          </div>
        </div>
      )}

      {section === 'health' && (
        <div className="admin-section" data-admin-section="health">
          <div className="admin-card">
            <p className="admin-card-title">System Health</p>
            <div className="admin-rows">
              <div><span>Application / build</span><b>{String(health.version?.appVersion || 'unavailable')} · {String(health.version?.v || 'unavailable')}</b></div>
              <div><span>Deployment target</span><b>{process.env.NEXT_PUBLIC_DEPLOY_TARGET || 'unknown'}</b></div>
              <div><span>Authentication</span><b>{session ? `Signed in · session expires ${fmt(new Date(session.expires_at * 1000).toISOString())}` : 'Not signed in'}</b></div>
              <div><span>Legal sync status</span><b>{health.source ? (health.source.overall && (health.source.overall as { ok?: boolean }).ok ? 'All sources current' : 'Source warnings present — prior verified data kept') : 'Status unavailable'}</b></div>
              <div><span>Coverage audit</span><b>{health.coverage ? (health.coverage.ok ? 'Coverage audit OK' : 'Coverage audit issues') : 'Unavailable'}</b></div>
              <div><span>R2 legal package manifest</span><b>{!isR2Configured() ? 'Not configured on this deployment' : health.r2 ? `${String((health.r2.counts as { packages?: number } | undefined)?.packages ?? '?')} packages · ${String(health.r2.releaseId || '')}` : 'Manifest unavailable'}</b></div>
              <div><span>Server time</span><b>{fmt(stats?.serverTime)}</b></div>
            </div>
            <p className="admin-note">Dashboard metrics come from server-side counts and the public source-status/manifest files. No Cloudflare or Supabase service-role credentials are exposed to the browser, and anonymous visitors are not tracked.</p>
            {isR2Configured() && (
              <div className="admin-btn-row">
                <button type="button" className="admin-secondary admin-btn-sm" disabled={!!r2Verify?.busy} onClick={() => void runR2Verify()} data-r2-verify>
                  {r2Verify?.busy ? `Verifying packages ${r2Verify.done || 0}/${r2Verify.total || '?'}�` : 'Verify published R2 packages'}
                </button>
              </div>
            )}
            {r2Verify?.result && (
              <p className={r2Verify.result.failed ? 'admin-warning' : 'admin-note'} data-r2-verify-result>
                R2 release {r2Verify.result.releaseId}: {r2Verify.result.verified}/{r2Verify.result.total} packages downloaded, SHA-256 verified ({(r2Verify.result.bytes / 1048576).toFixed(2)} MiB){r2Verify.result.failed ? `; ${r2Verify.result.failed} failed: ${r2Verify.result.failures.slice(0, 3).map((f) => `${f.key} (${f.error})`).join(', ')}` : ''}.
              </p>
            )}
            {r2Verify?.error && <p className="admin-warning" role="alert">{r2Verify.error}</p>}
            <p className="admin-note">R2 storage/request usage should be confirmed in the Cloudflare dashboard; this panel does not request privileged usage APIs.</p>
          </div>
          <div className="admin-card">
            <p className="admin-card-title">Recent administrative audit log</p>
            {audit.length === 0 ? <p className="admin-note">No administrative actions recorded yet.</p> : audit.slice(0, 30).map((a) => (
              <p key={a.id} className="admin-row-meta"><b>{a.action}</b> · {fmt(a.created_at)} · {a.target_id || ''}</p>
            ))}
          </div>
        </div>
      )}

      {selectedInvitation && (() => {
        const inv = selectedInvitation
        const status = invitationEmailStatusKey(inv.email_delivery_status)
        const actionLabel = status === 'not_sent' ? 'Send Invitation' : 'Resend Invitation'
        const resultMessage = invitationActionResult ? emailDeliveryResultMessage(invitationActionResult.emailDelivery) : null
        return (
          <div className="legal-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !invitationSending) setSelectedInvitation(null) }} data-invitation-detail>
            <section role="dialog" aria-modal="true" aria-labelledby="invitationDetailTitle" className="legal-report-card">
              <div className="legal-modal-head">
                <div className="min-w-0">
                  <p className="legal-modal-kicker">Invitation history · email delivery</p>
                  <h2 id="invitationDetailTitle" className="legal-modal-title">Invitation details</h2>
                </div>
                <button type="button" onClick={() => setSelectedInvitation(null)} disabled={invitationSending} className="legal-modal-close">Close</button>
              </div>
              <div className="admin-rows mt-2">
                <div><span>Recipient</span><b data-detail-recipient>{inv.recipient_name ? `${inv.recipient_name} · ` : ''}{inv.recipient_email || '—'}</b></div>
                {inv.agency_name && <div><span>Agency</span><b>{inv.agency_name}</b></div>}
                <div><span>Access</span><b>{invitationAccessLabel(inv)}</b></div>
                <div><span>Invitation status</span><b>{inv.status}</b></div>
                <div><span>Created</span><b>{fmt(inv.created_at)}</b></div>
                <div><span>Invitation redemption deadline</span><b data-detail-deadline>{fmt(inv.redemption_expires_at)}</b></div>
                {inv.redeemed_at && <div><span>Redeemed</span><b>{fmt(inv.redeemed_at)}{inv.redeemed_by_email ? ` by ${inv.redeemed_by_email}` : ''}</b></div>}
                <div><span>Department profile</span><b>{inv.department_profile_included ? `Included — ${inv.department_profile_name || 'Yes'}` : 'Not included'}</b></div>
                {inv.notes && <div><span>Administrative notes</span><b>{inv.notes}</b></div>}
              </div>
              <div className="admin-card mt-2" data-invitation-delivery>
                <p className="admin-card-title">Email delivery tracking</p>
                <div className="admin-rows">
                  <div><span>Email delivery status</span><b data-invitation-email-status={status} data-invitation-email-status-label>{invitationEmailStatusLabel(status)}</b></div>
                  <div><span>Provider message ID</span><b className="admin-mono" data-invitation-provider-id>{inv.email_provider_id || '—'}</b></div>
                  <div><span>Send attempts</span><b>{inv.email_attempt_count ?? 0}{inv.email_last_attempt_at ? ` · Last attempt ${fmt(inv.email_last_attempt_at)}` : ''}</b></div>
                  <div><span>Accepted by email provider</span><b>{inv.email_provider_accepted_at ? fmt(inv.email_provider_accepted_at) : '—'}</b></div>
                  <div><span>Recipient server delivery</span><b data-invitation-confirmed>{status === 'delivered' && inv.email_delivered_at ? `${fmt(inv.email_delivered_at)} · Confirmed` : 'Not confirmed (provider acceptance is not delivery confirmation)'}</b></div>
                  {inv.email_delivery_delayed_at && <div><span>Delivery delayed</span><b>{fmt(inv.email_delivery_delayed_at)}</b></div>}
                  {inv.email_bounced_at && <div><span>Bounced</span><b>{fmt(inv.email_bounced_at)}</b></div>}
                  {inv.email_failed_at && <div><span>Failed</span><b>{fmt(inv.email_failed_at)}</b></div>}
                  {inv.email_last_event_at && <div><span>Last provider event</span><b>{fmt(inv.email_last_event_at)}{inv.email_last_event_type ? ` · ${inv.email_last_event_type}` : ''}</b></div>}
                  <div><span>Failure / delay detail</span><b data-invitation-delivery-error>{inv.email_delivery_error || '—'}</b></div>
                </div>
                <p className="admin-note">Delivered means the recipient mail server accepted the message, as reported by a signature-verified Resend delivery webhook. Provider acceptance alone is never shown as delivered.</p>
              </div>
              {invitationActionResult && resultMessage && (
                <div className="admin-card mt-2" data-invitation-send-result data-invitation-send-status={invitationActionResult.emailDelivery.status}>
                  <p className="admin-card-title">Latest send result</p>
                  <p className={`admin-alert ${resultMessage.tone}`} role={resultMessage.tone === 'error' ? 'alert' : 'status'} data-invitation-send-message>
                    {resultMessage.text}{invitationActionResult.emailDelivery.error ? <span data-invitation-send-error> {invitationActionResult.emailDelivery.error}</span> : null}
                  </p>
                  <div className="admin-rows">
                    <div><span>New redemption deadline</span><b data-invitation-result-deadline>{fmt(invitationActionResult.deadline)}</b></div>
                    <div><span>Email delivery status</span><b>{invitationEmailStatusLabel(invitationActionResult.emailDelivery.status)}</b></div>
                    {typeof invitationActionResult.attemptCount === 'number' && <div><span>Attempt</span><b>{invitationActionResult.attemptCount}</b></div>}
                  </div>
                  {invitationActionResult.link && (
                    <>
                      <p className="admin-note">One-time replacement link (the previous link no longer works). Manual sharing remains available even if email delivery failed.</p>
                      <code className="admin-link" data-invitation-result-link>{invitationActionResult.link}</code>
                      <div className="admin-btn-row">
                        <button type="button" className="admin-secondary admin-btn-sm" onClick={() => void shareLink(invitationActionResult.link, `${BRAND.productName} invitation`)}>Share Link</button>
                        <button type="button" className="admin-secondary admin-btn-sm" onClick={() => void copyLink(invitationActionResult.link)}>Copy Link</button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {invitationActionError && <p role="alert" className="admin-alert error mt-2" data-invitation-action-error>{invitationActionError}</p>}
              {inv.status === 'pending' ? (
                <div className="admin-card mt-2">
                  <p className="admin-note">Send/Resend emails the recipient a new secure link and invalidates the previous link. The recipient, access duration, encrypted department profile and notes are preserved; a new 14-day redemption deadline is shown before and after sending. No duplicate invitation is created. Beta access begins only when the invitation is redeemed.</p>
                  <div className="admin-btn-row mt-2">
                    <button type="button" className="admin-primary" disabled={invitationSending || loading} onClick={() => void sendExistingInvitation(inv)} data-invitation-send>{invitationSending ? 'Sending Invitation…' : actionLabel}</button>
                    <button type="button" className="admin-secondary" disabled={invitationSending} onClick={() => setSelectedInvitation(null)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <p className="admin-note mt-2" data-invitation-send-unavailable>{inv.status === 'redeemed' ? 'Redeemed invitations cannot be resent.' : inv.status === 'revoked' ? 'Revoked invitations cannot be resent.' : 'Only unexpired pending invitations can be emailed. This invitation is expired or unavailable.'}</p>
              )}
            </section>
          </div>
        )
      })()}
    </div>
  )
}
