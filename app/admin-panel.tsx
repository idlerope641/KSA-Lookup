'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  adminAuditLog,
  adminCreateInvitation,
  adminExtendMembership,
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
  CLOUD_CONFIG,
  isR2Configured,
  type AdminDeviceRow,
  type AdminStats,
  type CloudSession,
  type InvitationRow,
  type MembershipRow,
  type ProfileRow,
  type SecurityEventRow,
} from '../lib/cloud'
import { entitlementLabel, type EntitlementTier } from '../lib/entitlement'
import { BRAND } from '../lib/branding'
import { verifyR2Release, type R2VerifySummary } from '../lib/r2-client'

type AdminSection = 'overview' | 'invitations' | 'users' | 'devices' | 'security' | 'states' | 'health'
type StateRow = { state_id: string; availability: string; enabled: boolean; legal_database_version: string | null; notes: string | null }
type AuditRow = { id: number; action: string; target_id: string | null; created_at: string; metadata: Record<string, unknown> }

function fmt(iso: string | null | undefined): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return iso
  return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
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

export function AdminPanel({ session }: { session: CloudSession | null }) {
  const [section, setSection] = useState<AdminSection>('overview')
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
  const [created, setCreated] = useState<{ link: string; kind: string; days: number | null; expires: string } | null>(null)
  const [inviteForm, setInviteForm] = useState({
    recipientName: '', recipientEmail: '', agencyName: '', accessKind: 'beta' as 'beta' | 'complimentary',
    duration: '60', customDays: '', redemptionDays: '14', notes: '',
  })
  const [grantDraft, setGrantDraft] = useState<Record<string, { tier: EntitlementTier; days: string }>>({})
  const [health, setHealth] = useState<{ version?: Record<string, unknown>; source?: Record<string, unknown>; coverage?: Record<string, unknown>; r2?: Record<string, unknown> | null }>({})
  const [r2Verify, setR2Verify] = useState<{ busy: boolean; done?: number; total?: number; result?: R2VerifySummary; error?: string } | null>(null)

  const load = useCallback(async () => {
    if (!session) return
    setLoading(true); setError('')
    try {
      const [s, inv, prof, mem, st, au, dev, sec] = await Promise.all([
        adminStats(session), adminListInvitations(session), adminListProfiles(session), adminListMemberships(session), adminListStates(session), adminAuditLog(session),
        adminListDevices(session).catch(() => []), adminSecurityEvents(session, 100).catch(() => []),
      ])
      setStats(s); setInvitations(inv); setProfiles(prof); setMemberships(mem); setStates(st); setAudit(au as AuditRow[]); setDevices(dev); setSecurityEvents(sec)
    } catch (err) {
      setError((err as Error)?.message || 'Administrator data could not be loaded.')
    } finally { setLoading(false) }
  }, [session])

  useEffect(() => { void load() }, [load])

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

  async function submitInvite(e: FormEvent) {
    e.preventDefault(); setError(''); setNotice(''); setCreated(null)
    const days = inviteForm.accessKind === 'complimentary' ? null : Number(inviteForm.duration === 'custom' ? inviteForm.customDays : inviteForm.duration)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteForm.recipientEmail.trim())) { setError('Enter the recipient email; invitations are restricted to that email address.'); return }
    if (inviteForm.accessKind === 'beta' && (!Number.isFinite(days) || Number(days) < 1)) { setError('Choose a beta access duration.'); return }
    setLoading(true)
    try {
      const res = await adminCreateInvitation(session, {
        recipientName: inviteForm.recipientName, recipientEmail: inviteForm.recipientEmail, agencyName: inviteForm.agencyName,
        stateId: 'ks', accessKind: inviteForm.accessKind, accessDays: days, redemptionDays: Math.max(1, Number(inviteForm.redemptionDays) || 14), notes: inviteForm.notes,
      })
      setCreated({ link: inviteLink(res.token), kind: res.accessKind, days: res.accessDays, expires: res.redemptionExpiresAt })
      setNotice('Invitation created. Copy or share the link now — the plaintext token is not stored and cannot be recovered; regenerate a replacement link if it is lost.')
      setInviteForm({ ...inviteForm, recipientName: '', recipientEmail: '', agencyName: '', notes: '' })
      await load()
    } catch (err) { setError((err as Error)?.message || 'Invitation could not be created.') } finally { setLoading(false) }
  }

  async function regenerate(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Replace this invitation link? The previous link will stop working immediately.')) return
    setError(''); setNotice(''); setCreated(null); setLoading(true)
    try {
      const res = await adminRegenerateInvitation(session, id)
      setCreated({ link: inviteLink(res.token), kind: 'replacement', days: null, expires: res.redemptionExpiresAt })
      setNotice('Replacement link created. The previous link is now invalid; the new token is shown only once.')
      await load()
    } catch (err) { setError((err as Error)?.message || 'Could not regenerate invitation.') } finally { setLoading(false) }
  }
  async function revokeInvite(id: string) {
    if (typeof window !== 'undefined' && !window.confirm('Revoke this invitation? The recipient will no longer be able to redeem it.')) return
    setError(''); setNotice(''); setLoading(true)
    try { await adminRevokeInvitation(session, id); setNotice('Invitation revoked.'); await load() }
    catch (err) { setError((err as Error)?.message || 'Could not revoke invitation.') } finally { setLoading(false) }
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
          <h2 className="admin-title">{BRAND.productName} Admin</h2>
          <p className="admin-sub">{session.user.email} · server-verified access</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="admin-refresh">{loading ? 'Loading…' : 'Refresh'}</button>
      </div>
      <div className="segmented-control admin-tabs" role="tablist" aria-label="Administration sections">
        {(['overview', 'invitations', 'users', 'devices', 'security', 'states', 'health'] as AdminSection[]).map((s) => (
          <button key={s} type="button" role="tab" aria-selected={section === s} className="segment-button" onClick={() => setSection(s)}>
            {s === 'overview' ? 'Summary' : s === 'invitations' ? 'Invites' : s === 'users' ? 'Users' : s === 'devices' ? 'Devices' : s === 'security' ? 'Security' : s === 'states' ? 'States' : 'Health'}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="admin-alert error">{error}</p>}
      {notice && <p role="status" className="admin-alert info">{notice}</p>}
      {created && (
        <div className="admin-card admin-created" data-invite-created>
          <p className="admin-card-title">One-time invitation link</p>
          <p className="admin-note">Shown once. Only a SHA-256 hash is stored on the server. If lost, regenerate a replacement link.</p>
          <code className="admin-link" data-invite-link>{created.link}</code>
          <div className="admin-btn-row">
            <button type="button" className="admin-primary" onClick={() => void shareLink(created.link, `${BRAND.productName} Beta invitation`)}>Share link</button>
            <button type="button" className="admin-secondary" onClick={() => void copyLink(created.link)}>Copy link</button>
            <button type="button" className="admin-secondary" onClick={() => setCreated(null)}>Dismiss</button>
          </div>
        </div>
      )}

      {section === 'overview' && (
        <div className="admin-section" data-admin-section="overview">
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

      {section === 'invitations' && (
        <div className="admin-section" data-admin-section="invitations">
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
            </div>
            <p className="admin-note">{inviteForm.accessKind === 'complimentary' ? 'Indefinite complimentary Pro: no membership expiration; the administrator can revoke it later. Email-bound: only the recipient email address can redeem it.' : 'The beta period begins when the officer redeems the link. Redemption expiry is separate from membership expiry. Single-use, hashed token, email-bound, server-validated.'}</p>
            <button type="submit" disabled={loading} className="admin-primary">Generate invitation link</button>
          </form>

          {(['pending', 'redeemed', 'expired', 'revoked'] as const).map((key) => (
            <div key={key} className="admin-card" data-invite-group={key}>
              <p className="admin-card-title">{key === 'pending' ? 'Pending' : key === 'redeemed' ? 'Redeemed' : key === 'expired' ? 'Expired' : 'Revoked'} invitations · {groups[key].length}</p>
              {groups[key].length === 0 ? <p className="admin-note">None.</p> : groups[key].map((inv) => (
                <div key={inv.id} className="admin-list-row">
                  <div className="min-w-0">
                    <p className="admin-row-title">{inv.recipient_name || inv.recipient_email || 'Unnamed invitation'} <span className="admin-pill">{inv.access_kind === 'complimentary' ? 'Complimentary · indefinite' : `Beta · ${inv.access_days} days`}</span></p>
                    <p className="admin-row-meta">{inv.recipient_email ? `${inv.recipient_email} · ` : ''}{inv.agency_name ? `${inv.agency_name} · ` : ''}Created {fmt(inv.created_at)} · Link expires {fmt(inv.redemption_expires_at)}{inv.redeemed_at ? ` · Redeemed ${fmt(inv.redeemed_at)}` : ''}{inv.redeemed_by_email ? ` by ${inv.redeemed_by_email}` : ''}{inv.membership_expires_at ? ` · Membership until ${fmt(inv.membership_expires_at)}` : ''}</p>
                    {inv.notes && <p className="admin-row-meta">Notes: {inv.notes}</p>}
                  </div>
                  {inv.status !== 'redeemed' && (
                    <div className="admin-btn-row">
                      {inv.status === 'pending' && <button type="button" className="admin-secondary danger" disabled={loading} onClick={() => void revokeInvite(inv.id)}>Revoke</button>}
                      <button type="button" className="admin-secondary" disabled={loading} onClick={() => void regenerate(inv.id)}>{inv.status === 'pending' ? 'Replace link' : 'Reissue link'}</button>
                    </div>
                  )}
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
    </div>
  )
}
