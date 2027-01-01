'use client'

import { useEffect, useState, type FormEvent } from 'react'
import {
  beginTotpEnrollment,
  consumeAuthRedirectFromUrl,
  effectiveMembershipTier,
  getMyMembership,
  getSessionAal,
  getValidSession,
  isCloudConfigured,
  listMfaFactors,
  loadStoredSession,
  createDeviceLinkCode,
  getRegisteredDeviceId,
  listMyDevices,
  redeemDeviceLinkCode,
  redeemInvitation,
  InvitationRedeemError,
  refreshEntitlementToken,
  removeMyDevice,
  removeUnverifiedMfaFactor,
  sendEmailSignInCode,
  signOutCloud,
  verifyCachedEntitlement,
  verifyEmailSignInCode,
  verifyMfaWithFreshChallenge,
  verifyPastedSignInLink,
  cleanupUnverifiedMfaFactors,
  fetchDepartmentProvisioning,
  ackDepartmentProvisioning,
  DepartmentProvisioningError,
  type CloudSession,
  type MembershipRow,
  type MfaFactor,
  type MyDevice,
} from '../lib/cloud'
import { effectiveTierFromClaims, entitlementLabel, isPremiumTier, type EntitlementClaims, type EntitlementTier } from '../lib/entitlement'
import { formatDateTime } from '../lib/dates'
import { useLegal } from './legal-provider'
import { LegalDocumentModal } from './legal-viewer'
import type { LegalDocument } from '../lib/legal'
import { loadDepartmentProfile } from '../lib/departments'
import { loadActiveFines } from '../lib/fine-schedule'
import {
  validateDepartmentProvisioningSnapshot, summarizeDepartmentProvisioning, summarizeExistingDepartment,
  installDepartmentProvisioningSnapshot, loadPendingDepartmentProvisioning, savePendingDepartmentProvisioning,
  clearPendingDepartmentProvisioning, type DepartmentProvisioningSnapshot, type DepartmentProvisioningSummary,
} from '../lib/department-provisioning'

export function readInviteTokenFromLocation(): string {
  try {
    const url = new URL(window.location.href)
    const q = url.searchParams.get('invite')
    if (q && q.trim().length >= 20) return q.trim()
    const m = url.pathname.match(/\/invite\/([A-Za-z0-9_-]{20,})/)
    if (m) return m[1]
  } catch {}
  return ''
}

const OTP_COOLDOWN_KEY = 'ksa.auth.otpCooldownUntil'

function clearInviteTokenFromLocation() {
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('invite')
    const path = url.pathname.replace(/\/invite\/[A-Za-z0-9_-]{20,}\/?$/, '/')
    window.history.replaceState({}, '', path + url.search + url.hash)
  } catch {}
}

function fmt(iso: string | null | undefined): string {
  if (!iso) return ''
  return formatDateTime(iso, { fallback: '' })
}

type ProvisioningRetryMode = 'fetch' | 'ack_installed' | 'ack_skip'
type ProvisioningUiState =
  | { kind: 'idle' }
  | { kind: 'busy'; invitationId: string; departmentName: string; stage: 'fetching' | 'installing' | 'confirming' }
  | { kind: 'compare'; invitationId: string; departmentName: string; snapshot: DepartmentProvisioningSnapshot; incoming: DepartmentProvisioningSummary; existing: DepartmentProvisioningSummary; busy: boolean; error: string }
  | { kind: 'installed'; departmentName: string; replaced: boolean; summary: DepartmentProvisioningSummary | null }
  | { kind: 'already'; departmentName: string }
  | { kind: 'retained'; departmentName: string }
  | { kind: 'error'; invitationId: string | null; departmentName: string; message: string; canRetry: boolean; retryMode: ProvisioningRetryMode; code?: string }

function ProvisioningSummaryList({ heading, summary, testId }: { heading: string; summary: DepartmentProvisioningSummary; testId: string }) {
  return (
    <div className="admin-card" data-provisioning-summary={testId}>
      <p className="admin-card-title">{heading}</p>
      <div className="admin-rows">
        <div><span>Department</span><b>{summary.departmentName}{summary.shortName && summary.shortName !== summary.departmentName ? ' (' + summary.shortName + ')' : ''}</b></div>
        <div><span>Court cost</span><b>${summary.courtCost}</b></div>
        <div><span>School-zone add</span><b>${summary.schoolZoneAdd}</b></div>
        <div><span>Fine schedule</span><b>{summary.fineCount} active fine{summary.fineCount === 1 ? '' : 's'}</b></div>
        <div><span>Speeding bands</span><b>{summary.speedBandCount} configured</b></div>
        <div><span>Courthouse presets</span><b>{summary.courtPresetCount}{summary.presetNames.length ? ' — ' + summary.presetNames.join(', ') : ''}</b></div>
        <div><span>Ordinances</span><b>Traffic: {summary.ordinancesTraffic || '—'} · Criminal: {summary.ordinancesCriminal || '—'}</b></div>
        <div><span>Revision</span><b>{summary.revision}</b></div>
      </div>
    </div>
  )
}

export function AccountAccessSection() {
  const configured = isCloudConfigured()
  const [session, setSession] = useState<CloudSession | null>(() => loadStoredSession())
  const [membership, setMembership] = useState<MembershipRow | null>(null)
  const [claims, setClaims] = useState<EntitlementClaims | null>(null)
  const [offlineState, setOfflineState] = useState<'none' | 'verified' | 'expired' | 'invalid'>('none')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [codeSent, setCodeSent] = useState(false)
  const [pastedLink, setPastedLink] = useState('')
  const [linkCode, setLinkCode] = useState<{ code: string; expiresAt: string } | null>(null)
  const [redeemCode, setRedeemCode] = useState('')
  const [cooldownUntil, setCooldownUntil] = useState(0)
  const [cooldownNow, setCooldownNow] = useState(() => Date.now())
  const [inviteToken, setInviteToken] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [mfaAal, setMfaAal] = useState<'aal1' | 'aal2'>('aal1')
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([])
  const [mfaEnroll, setMfaEnroll] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null)
  const [mfaCode, setMfaCode] = useState('')
  const [mfaBusy, setMfaBusy] = useState('')
  const [mfaError, setMfaError] = useState('')
  const [mfaStatus, setMfaStatus] = useState('')
  const [mfaCopied, setMfaCopied] = useState(false)
  const [devices, setDevices] = useState<{ devices: MyDevice[]; limit: number; activeDevices: number } | null>(null)
  const [devicesBusy, setDevicesBusy] = useState('')
  const [devicesError, setDevicesError] = useState('')
  const [devicesStatus, setDevicesStatus] = useState('')
  const [betaChecked, setBetaChecked] = useState(false)
  const [betaRequired, setBetaRequired] = useState(false)
  const [betaViewDoc, setBetaViewDoc] = useState<LegalDocument | null>(null)
  const [provisioning, setProvisioning] = useState<ProvisioningUiState>({ kind: 'idle' })
  const legal = useLegal()
  const betaAgreement = legal.docs.find((d) => d.document_key === 'private_beta_testing_agreement') || null
  const betaAgreementAccepted = betaAgreement ? !!(legal.hasAccepted(betaAgreement) || legal.hasPendingFor(betaAgreement)) : false

  useEffect(() => {
    let alive = true
    if (!configured || !session) { setDevices(null); setDevicesError(''); setDevicesStatus(''); return }
    void listMyDevices(session).then((res) => {
      if (alive) { setDevices(res); setDevicesError('') }
    }).catch(() => { if (alive) setDevicesError('Device list is temporarily unavailable.') })
    return () => { alive = false }
  }, [configured, session?.access_token])

  async function removeDevice(id: string) {
    if (!session || devicesBusy) return
    setDevicesBusy(id); setDevicesError(''); setDevicesStatus('')
    try {
      await removeMyDevice(session, id)
      setDevicesStatus('Device removed. It will lose premium authorization the next time it contacts CopHub.')
      const list = await listMyDevices(session).catch(() => null)
      if (list) setDevices(list)
      try { window.dispatchEvent(new CustomEvent('ksa-entitlement-changed')) } catch {}
    } catch (err) {
      setDevicesError((err as Error)?.message || 'Could not remove this device.')
    } finally { setDevicesBusy('') }
  }

  useEffect(() => {
    let alive = true
    if (!configured || !session) {
      setMfaAal('aal1'); setMfaFactors([]); setMfaEnroll(null)
      return
    }
    setMfaAal(getSessionAal(session))
    void listMfaFactors(session).then((factors) => {
      if (!alive) return
      setMfaFactors(factors.filter((f) => !f.factor_type || f.factor_type === 'totp'))
    }).catch((err) => {
      if (alive) setMfaError((err as Error)?.message || 'Could not load authenticator status. Reopen Account & Access or reload CopHub.')
    })
    return () => { alive = false }
  }, [configured, session?.access_token])

  async function refreshMfaFactors(activeSession = session) {
    if (!activeSession) return
    try {
      const factors = await listMfaFactors(activeSession)
      setMfaFactors(factors.filter((f) => !f.factor_type || f.factor_type === 'totp'))
    } catch { /* status refresh is best-effort; explicit actions report their own errors */ }
  }

  async function startMfaEnrollment() {
    if (!session || mfaBusy) return
    setMfaError(''); setMfaStatus(''); setMfaBusy('enroll'); setMfaCopied(false)
    try {
      // Removes any stale unverified factors first; refuses if a verified factor exists.
      const enrollment = await beginTotpEnrollment(session, 'CopHub Admin')
      setMfaEnroll({ factorId: enrollment.factorId, qrCode: enrollment.qrCode, secret: enrollment.secret })
      setMfaCode('')
      setMfaStatus('Setup ready. Scan the QR code with Apple Passwords or another authenticator app, or enter the setup key manually, then enter the current 6-digit code.')
      await refreshMfaFactors()
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not start authenticator enrollment.')
      await refreshMfaFactors()
    } finally { setMfaBusy('') }
  }

  async function restartMfaEnrollment() {
    if (!session || mfaBusy) return
    setMfaError(''); setMfaStatus(''); setMfaBusy('restart'); setMfaCopied(false)
    try {
      if (mfaEnroll?.factorId) {
        // Never deletes verified factors; only the unfinished enrollment is cleaned.
        await removeUnverifiedMfaFactor(session, mfaEnroll.factorId)
      }
      await cleanupUnverifiedMfaFactors(session)
      const enrollment = await beginTotpEnrollment(session, 'CopHub Admin')
      setMfaEnroll({ factorId: enrollment.factorId, qrCode: enrollment.qrCode, secret: enrollment.secret })
      setMfaCode('')
      setMfaStatus('New authenticator setup generated. The previous unfinished setup was removed. Scan the new QR code or setup key, then enter the current 6-digit code.')
      await refreshMfaFactors()
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not restart authenticator setup.')
      await refreshMfaFactors()
    } finally { setMfaBusy('') }
  }

  async function cancelMfaEnrollment() {
    if (!session || mfaBusy) return
    setMfaError(''); setMfaStatus(''); setMfaBusy('cancel')
    try {
      if (mfaEnroll?.factorId) await removeUnverifiedMfaFactor(session, mfaEnroll.factorId)
      setMfaEnroll(null); setMfaCode(''); setMfaCopied(false)
      setMfaStatus('Authenticator setup cancelled. Unfinished setup was removed.')
      await refreshMfaFactors()
    } catch (err) {
      // Keep the enrollment visible so the officer can retry Cancel or Restart MFA Setup.
      setMfaError('Could not remove the unfinished authenticator setup: ' + ((err as Error)?.message || 'Try Restart MFA Setup.'))
      await refreshMfaFactors()
    } finally { setMfaBusy('') }
  }

  async function copyMfaSecret(secret: string) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret)
        setMfaCopied(true); setMfaStatus('Setup key copied to clipboard.')
        return
      }
    } catch { /* fall back below */ }
    try {
      const ta = document.createElement('textarea')
      ta.value = secret
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      setMfaCopied(ok)
      setMfaStatus(ok ? 'Setup key copied to clipboard.' : 'Could not copy automatically. Press and hold the setup key to copy it.')
    } catch {
      setMfaCopied(false)
      setMfaStatus('Could not copy automatically. Press and hold the setup key to copy it.')
    }
  }

  async function submitMfaEnrollment(e: FormEvent) {
    e.preventDefault()
    if (!session || !mfaEnroll || mfaBusy) return
    const code = mfaCode.replace(/\s+/g, '')
    if (!/^\d{6}$/.test(code)) { setMfaError('Enter the 6-digit code from your authenticator app.'); return }
    setMfaError(''); setMfaStatus(''); setMfaBusy('verify-enroll')
    try {
      // Uses a freshly generated challenge for mfaEnroll.factorId (never a stale challenge id).
      const next = await verifyMfaWithFreshChallenge(session, mfaEnroll.factorId, code)
      const aal = getSessionAal(next)
      setSession(next); setMfaAal(aal); setMfaEnroll(null); setMfaCode(''); setMfaCopied(false)
      setMfaStatus(aal === 'aal2'
        ? 'Two-factor authentication is enabled. This session is now elevated to AAL2. For future sign-ins, verify your authenticator code here to unlock administrator actions.'
        : 'Two-factor authentication is enabled, but this session could not be elevated to AAL2. Reload CopHub and verify your authenticator code under Account & Access.')
      await refreshMfaFactors(next)
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      const mfaErr = err as Error & { code?: string }
      setMfaError(mfaErr?.message || 'Could not verify authenticator code. Try again.')
      if (mfaErr?.code === 'mfa_factor_missing') {
        setMfaEnroll(null); setMfaCode('')
        await refreshMfaFactors()
      }
    } finally { setMfaBusy('') }
  }

  async function submitExistingMfa(e: FormEvent) {
    e.preventDefault()
    if (!session || mfaBusy) return
    const factor = mfaFactors.find((f) => f.status === 'verified' && (!f.factor_type || f.factor_type === 'totp'))
    if (!factor) { setMfaError('No verified authenticator factor found. Set up an authenticator app first.'); return }
    const code = mfaCode.replace(/\s+/g, '')
    if (!/^\d{6}$/.test(code)) { setMfaError('Enter the 6-digit code from your authenticator app.'); return }
    setMfaError(''); setMfaStatus(''); setMfaBusy('verify-existing')
    try {
      // Fresh challenge each submit; automatically requests a new challenge once if the old one expired.
      const next = await verifyMfaWithFreshChallenge(session, factor.id, code)
      setSession(next); setMfaAal(getSessionAal(next)); setMfaCode('')
      setMfaStatus('Authenticator verified for this session (AAL2). Administrator actions are unlocked.')
      await refreshMfaFactors(next)
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not verify authenticator code.')
    } finally { setMfaBusy('') }
  }
  useEffect(() => {
    setInviteToken(readInviteTokenFromLocation())
    try {
      const stored = Number(localStorage.getItem(OTP_COOLDOWN_KEY) || 0)
      if (Number.isFinite(stored) && stored > Date.now()) {
        setCooldownUntil(stored)
        setCooldownNow(Date.now())
      }
    } catch {}
  }, [])

  useEffect(() => {
    if (!cooldownUntil) return
    let id = 0
    const tick = () => {
      const now = Date.now()
      setCooldownNow(now)
      if (now >= cooldownUntil && id) window.clearInterval(id)
    }
    id = window.setInterval(tick, 1000)
    tick()
    return () => window.clearInterval(id)
  }, [cooldownUntil])

  useEffect(() => {
    let alive = true
    void (async () => {
      const cached = await verifyCachedEntitlement().catch(() => null)
      if (!alive || !cached) return
      if (cached.verified && cached.claims) {
        setClaims(cached.claims)
        setOfflineState('verified')
      } else if (cached.expired) {
        setOfflineState('expired')
      } else if (cached.claims) {
        setOfflineState('invalid')
      } else {
        setOfflineState('none')
      }
    })()
    void (async () => {
      if (!configured) return
      const redirect = await consumeAuthRedirectFromUrl().catch(() => null)
      if (redirect?.handled) {
        if (redirect.session) setStatus('Signed in via email link.')
        else if (redirect.error) setError(redirect.error)
      }
      const s = await getValidSession().catch(() => null)
      if (!alive) return
      setSession(s)
      if (!s) return
      // Reuse a valid signed entitlement token within its authorized lifetime;
      // reopening Settings must not repeatedly call Supabase while it is valid.
      const reuse = await verifyCachedEntitlement().catch(() => null)
      const nowSec = Math.floor(Date.now() / 1000)
      if (alive && reuse?.verified && reuse.claims && reuse.claims.exp > nowSec + 300) {
        setClaims(reuse.claims)
        setOfflineState('verified')
        return
      }
      try {
        let refreshError = ''
        const [m] = await Promise.all([
          getMyMembership(s).catch(() => null),
          refreshEntitlementToken(s).catch((err) => { refreshError = (err as Error)?.message || 'Premium authorization could not be refreshed.'; return null }),
        ])
        if (!alive) return
        setMembership(m)
        if (refreshError) {
          const cached = await verifyCachedEntitlement().catch(() => null)
          if (alive && cached?.verified && cached.claims) {
            setClaims(cached.claims)
            setOfflineState('verified')
            setStatus('The account service is unreachable. Showing your verified offline authorization on this device; it refreshes when the connection returns.')
          } else {
            setError(refreshError)
            setClaims(null)
            setOfflineState('none')
          }
          return
        }
        const verified = await verifyCachedEntitlement().catch(() => null)
        if (alive && verified?.verified && verified.claims) {
          setClaims(verified.claims)
          setOfflineState('verified')
          try { window.dispatchEvent(new CustomEvent('ksa-entitlement-changed')) } catch {}
        }
      } catch {
        if (alive) setStatus('Signed in. The account service is temporarily unreachable; cached free access and all local features remain available.')
      }
    })()
    return () => { alive = false }
  }, [configured, session?.user.id])

  useEffect(() => {
    if (session) return
    let alive = true
    // When no online session is available (signed out, offline, or the
    // account service is unreachable), show a still-valid signed offline
    // entitlement instead of discarding it. Signing out clears the cached
    // token separately, so a signed-out device has nothing to verify here.
    void verifyCachedEntitlement().then((v) => {
      if (!alive) return
      if (v?.verified && v.claims) {
        setMembership(null)
        setClaims(v.claims)
        setOfflineState('verified')
      } else {
        setMembership(null)
        setClaims(null)
        setOfflineState('none')
      }
    }).catch(() => {
      if (!alive) return
      setMembership(null)
      setClaims(null)
      setOfflineState('none')
    })
    return () => { alive = false }
  }, [session])

  const cooldownSec = cooldownUntil > cooldownNow ? Math.max(1, Math.ceil((cooldownUntil - cooldownNow) / 1000)) : 0

  function startOtpCooldown(seconds = 60) {
    const until = Date.now() + Math.max(1, Math.round(seconds)) * 1000
    setCooldownUntil(until)
    setCooldownNow(Date.now())
    try { localStorage.setItem(OTP_COOLDOWN_KEY, String(until)) } catch {}
  }

  async function requestSignInLink() {
    if (busy) return
    setError(''); setStatus(''); setBusy('send')
    const res = await sendEmailSignInCode(email)
    setBusy('')
    if (!res.ok) {
      if (res.retryAfterSec) startOtpCooldown(res.retryAfterSec)
      setError(res.error || 'Could not send sign-in link.')
      return
    }
    startOtpCooldown(60)
    setCodeSent(true)
    setStatus('Sign-in email sent. Check Inbox and Spam for "Your CopHub sign-in code" from CopHub (no-reply@auth.cophub.app). In the Home Screen app, enter the 6-digit code below. On Safari, you can open the link once instead; links and codes are single-use and expire after about 1 hour. Account sign-in is optional and never required for legal lookup.')
  }

  async function sendCode(e: FormEvent) {
    e.preventDefault()
    await requestSignInLink()
  }

  async function verifyCode(e: FormEvent) {
    e.preventDefault()
    setError(''); setStatus(''); setBusy('verify')
    const res = await verifyEmailSignInCode(email, code)
    setBusy('')
    if (!res.session) { setError(res.error || 'Could not verify code.'); return }
    setSession(res.session); setCode(''); setStatus('Signed in.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  async function makeDeviceLinkCode() {
    if (!session || busy) return
    setError(''); setStatus(''); setBusy('link-code')
    try {
      const created = await createDeviceLinkCode(session)
      setLinkCode({ code: created.code, expiresAt: created.expiresAt })
    } catch (err) {
      setError((err as Error)?.message || 'Could not create a linking code.')
    } finally { setBusy('') }
  }

  async function verifyLinkCode(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(''); setStatus(''); setBusy('redeem-code')
    const res = await redeemDeviceLinkCode(redeemCode)
    setBusy('')
    if (!res.session) { setError(res.error || 'Could not verify the linking code.'); return }
    setSession(res.session); setRedeemCode(''); setCodeSent(false); setCode(''); setStatus('Signed in.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  async function verifyPastedLink(e: FormEvent) {
    e.preventDefault()
    setError(''); setStatus(''); setBusy('paste')
    const res = await verifyPastedSignInLink(pastedLink)
    setBusy('')
    if (!res.session) { setError(res.error || 'Could not verify the pasted link.'); return }
    setSession(res.session); setPastedLink(''); setCodeSent(false); setCode(''); setStatus('Signed in.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  async function redeem() {
    setError(''); setStatus(''); setBusy('redeem')
    try {
      if (betaAgreement && !betaAgreementAccepted && betaChecked) {
        const accepted = await legal.acceptDocuments([betaAgreement])
        if (!accepted.ok) { setError(accepted.error || 'Could not record Private Beta Testing Agreement acceptance.'); return }
        if (accepted.pending) { setError('Beta agreement acceptance is saved offline and pending server verification. Reconnect, then redeem the invitation.'); return }
      }
      const result = await redeemInvitation(inviteToken)
      setInviteToken(''); clearInviteTokenFromLocation(); setBetaChecked(false); setBetaRequired(false); setStatus(`Invitation redeemed: ${entitlementLabel(result.tier)}${result.indefinite ? ' (no expiration)' : ` until ${fmt(result.expiresAt)}`}.`)
      if (session) {
        const m = await getMyMembership(session).catch(() => null)
        setMembership(m)
        await refreshEntitlementToken(session).catch(() => null)
        const v = await verifyCachedEntitlement().catch(() => null)
        if (v?.verified && v.claims) { setClaims(v.claims); setOfflineState('verified') }
        if (result.departmentProfileIncluded && result.invitationId) {
          await processProvisioning(session, result.invitationId, result.departmentProfileName || 'Department')
        }
      }
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      const e = err as InvitationRedeemError
      if (e?.code === 'legal_acceptance_required') {
        if (e.documentKey === 'private_beta_testing_agreement' || betaAgreement) setBetaRequired(true)
        setBetaChecked(false)
        await legal.refreshDocs().catch(() => {})
        await legal.refreshAcceptances().catch(() => {})
      }
      setError(e?.message || 'Invitation could not be redeemed.')
    } finally { setBusy('') }
  }


  useEffect(() => {
    const pending = loadPendingDepartmentProvisioning()
    if (!pending) return
    if (pending.userId && (!session || session.user.id !== pending.userId)) return
    setProvisioning((prev) => {
      if (prev.kind !== 'idle') return prev
      return {
        kind: 'error', invitationId: pending.invitationId, departmentName: pending.departmentName,
        message: 'Your redeemed invitation included the ' + pending.departmentName + ' department profile, but it has not finished installing on this device. Retry to continue. Your membership and local data are unchanged.',
        canRetry: true, retryMode: pending.retryMode || 'fetch', code: 'pending_installation',
      }
    })
  }, [session?.user.id])

  function provisioningFailureMessage(err: unknown): { message: string; retryable: boolean; code: string } {
    const e = err as DepartmentProvisioningError
    const code = e?.code || 'unexpected_error'
    const message = e?.message || 'The department profile could not be retrieved. Please retry.'
    const status = typeof e?.status === 'number' ? e.status : 0
    const retryable = code === 'network_error' || status === 0 || status >= 500 || code === 'confirmation_failed' || code === 'temporarily_unavailable' || code === 'pending_installation'
    return { message, retryable, code }
  }

  async function confirmInstalled(activeSession: CloudSession, invitationId: string, departmentName: string, summary: DepartmentProvisioningSummary | null, replaced: boolean) {
    setProvisioning({ kind: 'busy', invitationId, departmentName, stage: 'confirming' })
    savePendingDepartmentProvisioning({ invitationId, departmentName, userId: activeSession.user.id, retryMode: 'ack_installed' })
    try {
      await ackDepartmentProvisioning(activeSession, invitationId, 'installed')
    } catch {
      setProvisioning({
        kind: 'error', invitationId, departmentName, code: 'confirmation_failed', retryMode: 'ack_installed', canRetry: true,
        message: 'Your ' + departmentName + ' profile was installed on this device, but CopHub could not confirm the installation with the server. Your membership and local profile are saved. Retry to confirm.',
      })
      return
    }
    clearPendingDepartmentProvisioning()
    setProvisioning({ kind: 'installed', departmentName, replaced, summary })
    try { window.dispatchEvent(new CustomEvent('ksa-entitlement-changed')) } catch {}
  }

  async function processProvisioning(activeSession: CloudSession, invitationId: string, departmentName: string) {
    setProvisioning({ kind: 'busy', invitationId, departmentName, stage: 'fetching' })
    savePendingDepartmentProvisioning({ invitationId, departmentName, userId: activeSession.user.id, retryMode: 'fetch' })
    let fetched: Awaited<ReturnType<typeof fetchDepartmentProvisioning>>
    try {
      fetched = await fetchDepartmentProvisioning(activeSession, invitationId)
    } catch (err) {
      const info = provisioningFailureMessage(err)
      if (!info.retryable) {
        clearPendingDepartmentProvisioning()
        let friendly = info.message
        if (info.code === 'profile_unavailable') friendly = info.message + ' If you need a new invitation with the department profile, contact support@cophub.app.'
        setProvisioning({ kind: 'error', invitationId, departmentName, message: friendly, canRetry: false, retryMode: 'fetch', code: info.code })
      } else {
        setProvisioning({ kind: 'error', invitationId, departmentName, message: info.message, canRetry: true, retryMode: 'fetch', code: info.code })
      }
      return
    }
    const resolvedName = fetched.department_name || departmentName
    if (!fetched.snapshot) {
      if (fetched.already_installed) {
        clearPendingDepartmentProvisioning()
        setProvisioning({ kind: 'already', departmentName: resolvedName })
      } else {
        setProvisioning({ kind: 'error', invitationId, departmentName: resolvedName, message: 'The invitation did not include a department profile payload. Your membership and local data are unchanged.', canRetry: false, retryMode: 'fetch', code: 'profile_unavailable' })
      }
      return
    }
    const validated = validateDepartmentProvisioningSnapshot(fetched.snapshot)
    if (!validated.ok) {
      try { await ackDepartmentProvisioning(activeSession, invitationId, 'failed', validated.error) } catch {}
      clearPendingDepartmentProvisioning()
      setProvisioning({ kind: 'error', invitationId, departmentName: resolvedName, message: 'The included department profile failed validation and was not installed: ' + validated.error + ' Your membership and local data are unchanged. Contact support@cophub.app if this continues.', canRetry: false, retryMode: 'fetch', code: 'invalid_department_profile' })
      return
    }
    const snapshot = validated.value
    const existingProfile = loadDepartmentProfile()
    if (existingProfile) {
      setProvisioning({
        kind: 'compare', invitationId, departmentName: resolvedName, snapshot,
        incoming: summarizeDepartmentProvisioning(snapshot),
        existing: summarizeExistingDepartment(existingProfile, loadActiveFines()),
        busy: false, error: '',
      })
      return
    }
    setProvisioning({ kind: 'busy', invitationId, departmentName: resolvedName, stage: 'installing' })
    const install = installDepartmentProvisioningSnapshot(snapshot)
    if (!install.ok) {
      try { await ackDepartmentProvisioning(activeSession, invitationId, 'failed', install.error) } catch {}
      savePendingDepartmentProvisioning({ invitationId, departmentName: resolvedName, userId: activeSession.user.id, retryMode: 'fetch' })
      setProvisioning({ kind: 'error', invitationId, departmentName: resolvedName, message: install.error + ' Your membership and existing data are unchanged. Retry, or free up browser storage and try again.', canRetry: true, retryMode: 'fetch', code: 'installation_failed' })
      return
    }
    await confirmInstalled(activeSession, invitationId, resolvedName, summarizeDepartmentProvisioning(snapshot), false)
  }

  async function chooseReplace() {
    if (provisioning.kind !== 'compare' || provisioning.busy || !session) return
    const current = provisioning
    setProvisioning({ ...current, busy: true, error: '' })
    const install = installDepartmentProvisioningSnapshot(current.snapshot)
    if (!install.ok) {
      try { await ackDepartmentProvisioning(session, current.invitationId, 'failed', install.error) } catch {}
      setProvisioning({ ...current, busy: false, error: install.error + ' Your existing local profile was not changed.' })
      return
    }
    await confirmInstalled(session, current.invitationId, current.departmentName, current.incoming, true)
  }

  async function chooseRetain() {
    if (provisioning.kind !== 'compare' || provisioning.busy || !session) return
    const current = provisioning
    setProvisioning({ ...current, busy: true, error: '' })
    try {
      await ackDepartmentProvisioning(session, current.invitationId, 'skipped_existing')
    } catch (err) {
      const e = err as DepartmentProvisioningError
      if (e?.code === 'already_installed' || e?.status === 409) {
        clearPendingDepartmentProvisioning()
        setProvisioning({ kind: 'retained', departmentName: current.departmentName })
        return
      }
      if (e?.status === 410 || e?.code === 'profile_unavailable') {
        clearPendingDepartmentProvisioning()
        setProvisioning({ kind: 'retained', departmentName: current.departmentName })
        return
      }
      setProvisioning({ ...current, busy: false, error: (e?.message || 'Your choice could not be recorded. Please retry.') + ' Your existing local profile was not changed.' })
      return
    }
    clearPendingDepartmentProvisioning()
    setProvisioning({ kind: 'retained', departmentName: current.departmentName })
  }

  async function retryProvisioning() {
    if (provisioning.kind !== 'error' || !session) return
    const current = provisioning
    const invitationId = current.invitationId
    if (!invitationId) return
    if (current.retryMode === 'ack_installed') {
      setProvisioning({ kind: 'busy', invitationId, departmentName: current.departmentName, stage: 'confirming' })
      try {
        await ackDepartmentProvisioning(session, invitationId, 'installed')
      } catch (err) {
        const info = provisioningFailureMessage(err)
        setProvisioning({ kind: 'error', invitationId, departmentName: current.departmentName, message: info.message + ' Your local profile is saved; retry confirmation when connected.', canRetry: info.retryable, retryMode: 'ack_installed', code: info.code })
        return
      }
      clearPendingDepartmentProvisioning()
      setProvisioning({ kind: 'installed', departmentName: current.departmentName, replaced: false, summary: null })
      return
    }
    await processProvisioning(session, invitationId, current.departmentName)
  }

  async function signOut() {
    setBusy('signout'); setError(''); setStatus('')
    await signOutCloud()
    setSession(null); setMembership(null); setClaims(null); setOfflineState('none'); setBusy('')
    setCodeSent(false); setCode(''); setError('')
    setLinkCode(null); setRedeemCode(''); setPastedLink('')
    setDevices(null); setDevicesError(''); setDevicesStatus('')
    setMfaAal('aal1'); setMfaFactors([]); setMfaEnroll(null); setMfaCode(''); setMfaError(''); setMfaStatus(''); setMfaCopied(false)
    setStatus('Signed out on this device. Local citations, appointments and preferences were kept.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  const displayedTier: EntitlementTier = offlineState === 'verified' && claims ? effectiveTierFromClaims(claims) : 'free'
  const verifiedTotpFactor = mfaFactors.find((f) => f.status === 'verified' && (!f.factor_type || f.factor_type === 'totp')) ?? null
  const hasUnverifiedMfa = mfaFactors.some((f) => f.status !== 'verified' && (!f.factor_type || f.factor_type === 'totp'))
  const showCloud = configured

  return (
    <div className="account-section" data-account-section>
      <p className="account-note">
        Account is optional. Legal lookup, cheat sheet, citations, Court Calendar and offline data work without signing in.
      </p>
      {!showCloud && (
        <p className="account-note account-muted" data-account-unconfigured>
          Optional accounts and memberships are not configured on this build. Anonymous Free access remains fully available; no email, password or registration is requested.
        </p>
      )}
      {inviteToken && (
        <div className="account-card" data-invite-pending>
          <p className="account-card-title">Invitation link detected</p>
          <p className="account-note">Redeeming is optional. Sign in with your email first, then redeem. Invitation links are single-use, email-bound, and the membership period starts at redemption. Opening this screen or reading an agreement never consumes the invitation.</p>
          {betaAgreement && (
            <div className="legal-invite-beta" data-invite-beta-agreement>
              <p className="account-label">Private beta agreements</p>
              <p className="account-note">CopHub is pre-release software for private beta testing. The <b>Private Beta Testing Agreement</b> is published and effective (Version {betaAgreement.version} · Effective {fmt(betaAgreement.effective_date + 'T00:00:00Z')}).</p>
              <button type="button" className="account-secondary-btn" onClick={() => setBetaViewDoc(betaAgreement)} data-invite-beta-read>Read Private Beta Testing Agreement</button>
              {betaAgreementAccepted ? (
                <p className="account-status" data-invite-beta-accepted>Private Beta Testing Agreement acceptance is recorded{legal.hasPendingFor(betaAgreement) ? ' on this device pending server sync' : legal.hasAccepted(betaAgreement)?.server_verified ? ' and server-verified' : ' locally'}.</p>
              ) : (
                <>
                  <label className="legal-gate-check" htmlFor="invite-beta-acceptance">
                    <input id="invite-beta-acceptance" type="checkbox" checked={betaChecked} onChange={(e) => { setBetaChecked(e.target.checked); setError('') }} data-invite-beta-checkbox />
                    <span>I understand that CopHub is pre-release software, may contain errors, and must not be relied upon as the sole basis for official law enforcement decisions. I agree to the Private Beta Testing Agreement.</span>
                  </label>
                  {betaRequired && <p className="account-error" role="alert" data-invite-beta-required>The server requires separate affirmative acceptance of the Private Beta Testing Agreement before a beta invitation can be redeemed. Check the box above, then redeem again.</p>}
                </>
              )}
            </div>
          )}
          {session ? (
            <button type="button" disabled={!!busy || (!!betaAgreement && !betaAgreementAccepted && betaRequired && !betaChecked)} onClick={() => void redeem()} className="account-primary-btn" data-invite-redeem>
              {busy === 'redeem' ? 'Redeeming…' : 'Redeem invitation'}
            </button>
          ) : (
            <p className="account-note">Use the sign-in form above, then return here to redeem. If accounts are not configured on this build, ask the administrator for a new deployment or complimentary access.</p>
          )}
        </div>
      )}
      {provisioning.kind !== 'idle' && (
        <div className="account-card" data-provisioning-panel data-provisioning-kind={provisioning.kind}>
          <p className="account-card-title">Department profile setup</p>
          {provisioning.kind === 'busy' && (
            <p className="account-note" role="status" data-provisioning-busy={provisioning.stage}>
              {provisioning.stage === 'fetching' ? 'Retrieving your included ' + provisioning.departmentName + ' profile securely…' : provisioning.stage === 'installing' ? 'Installing your ' + provisioning.departmentName + ' profile on this device…' : 'Confirming your ' + provisioning.departmentName + ' profile installation…'}
            </p>
          )}
          {provisioning.kind === 'compare' && (
            <div data-provisioning-compare>
              <p className="account-note"><b>A department profile already exists on this device.</b> Your invitation includes the <b>{provisioning.departmentName}</b> profile. Compare the two below, then choose whether to replace your existing local profile or keep it. Nothing has been changed.</p>
              <div className="grid gap-2 md:grid-cols-2" data-provisioning-compare-grid>
                <ProvisioningSummaryList heading="Your existing local profile" summary={provisioning.existing} testId="existing" />
                <ProvisioningSummaryList heading="Included in your invitation" summary={provisioning.incoming} testId="incoming" />
              </div>
              {provisioning.error && <p className="account-error" role="alert" data-provisioning-compare-error>{provisioning.error}</p>}
              <div className="flex flex-wrap gap-2 mt-2">
                <button type="button" disabled={provisioning.busy} onClick={() => void chooseReplace()} className="account-primary-btn" data-provisioning-replace>{provisioning.busy ? 'Working…' : 'Replace with included profile'}</button>
                <button type="button" disabled={provisioning.busy} onClick={() => void chooseRetain()} className="account-secondary-btn" data-provisioning-retain>Retain my existing profile</button>
              </div>
              <p className="account-note mt-2">Replacing updates your local department settings and active fine schedule on this device. Retaining keeps your current profile unchanged and discards the included offer.</p>
            </div>
          )}
          {provisioning.kind === 'installed' && (
            <div role="status" data-provisioning-installed>
              <p className="account-status">
                {provisioning.replaced
                  ? 'Welcome to CopHub! Your ' + provisioning.departmentName + ' profile has been configured on this device, replacing the previous local profile.'
                  : provisioning.summary
                    ? 'Welcome to CopHub! Your ' + provisioning.departmentName + ' profile has been automatically configured on this device.'
                    : 'Welcome to CopHub! Your ' + provisioning.departmentName + ' profile is configured on this device.'}
              </p>
              <p className="account-note">Court costs, fine schedule, speed bands, school-zone additions, ordinances and courthouse presets are ready. This is your independent local copy — you can edit, export, share, back up or remove it anytime, even if your membership expires.</p>
            </div>
          )}
          {provisioning.kind === 'already' && (
            <p className="account-note" role="status" data-provisioning-already>Your {provisioning.departmentName} profile was already recorded as installed on this account. If it is not present on this device, restore it from a department export backup or contact support@cophub.app.</p>
          )}
          {provisioning.kind === 'retained' && (
            <p className="account-note" role="status" data-provisioning-retained>Your existing local department profile was kept unchanged. The included {provisioning.departmentName} profile was not installed.</p>
          )}
          {provisioning.kind === 'error' && (
            <div role="alert" data-provisioning-error>
              <p className="account-error">{provisioning.message}</p>
              {provisioning.canRetry && session && (
                <button type="button" onClick={() => void retryProvisioning()} className="account-primary-btn mt-2" data-provisioning-retry>Retry department profile setup</button>
              )}
              {!provisioning.canRetry && (
                <div className="flex flex-wrap gap-2 mt-2">
                  <button type="button" onClick={() => setProvisioning({ kind: 'idle' })} className="account-secondary-btn" data-provisioning-dismiss>Close</button>
                </div>
              )}
              <p className="account-note mt-2">Your invitation redemption, membership and existing local citations/appointments are unchanged. Need help? Contact support@cophub.app.</p>
            </div>
          )}
        </div>
      )}
      {showCloud && !session && offlineState === 'verified' && claims && (
        <div className="account-card" data-account-offline-entitlement>
          <p className="account-card-title">Offline access verified</p>
          <p className="account-note">
            Signed in as <b>{claims.email || 'your account'}</b> · {entitlementLabel(effectiveTierFromClaims(claims))}. Your signed, device-bound premium authorization remains valid on this device until {fmt(new Date(claims.exp * 1000).toISOString())}. Reconnect and reopen CopHub to refresh your session; online sign-in options remain below.
          </p>
        </div>
      )}
      {showCloud && !session && (
        <div className="account-card">
          {!codeSent ? (
            <form onSubmit={(e) => void sendCode(e)} className="account-form">
              <label className="account-label" htmlFor="account-email">Email for optional sign-in</label>
              <input id="account-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className="account-input" placeholder="officer@example.com" required />
              <p className="account-note" data-otp-note>We&apos;ll email a sign-in link and 6-digit code from <b>CopHub (no-reply@auth.cophub.app)</b> with the subject <b>Your CopHub sign-in code</b>. Check Inbox and Spam. In the Home Screen app, type the 6-digit code; the link opens in Safari.</p>
              <button type="submit" disabled={!!busy || cooldownSec > 0} className="account-primary-btn">{busy === 'send' ? 'Sending…' : cooldownSec > 0 ? `Resend available in ${cooldownSec}s` : 'Send sign-in link'}</button>
            </form>
          ) : (
            <form onSubmit={(e) => void verifyCode(e)} className="account-form">
              <p className="account-note">Check <b>{email}</b> for <b>Your CopHub sign-in code</b> from <b>CopHub (no-reply@auth.cophub.app)</b> (also check Spam). Enter the 6-digit code from the email below — best for the Home Screen app. On Safari you can instead open the link once; the code and link are single-use and expire after about 1 hour.</p>
              <label className="account-label" htmlFor="account-code">Sign-in code from email</label>
              <input id="account-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
              <div className="flex gap-2 flex-wrap">
                <button type="submit" disabled={!!busy} className="account-primary-btn">{busy === 'verify' ? 'Verifying…' : 'Verify & sign in'}</button>
                <button type="button" disabled={!!busy || cooldownSec > 0} onClick={() => void requestSignInLink()} className="account-secondary-btn">{busy === 'send' ? 'Sending…' : cooldownSec > 0 ? `Resend in ${cooldownSec}s` : 'Resend email'}</button>
                <button type="button" onClick={() => { setCodeSent(false); setCode(''); setError(''); setStatus('') }} className="account-secondary-btn">Change email</button>
              </div>
            </form>
          )}
          <details className="mt-3" data-redeem-link-section>
            <summary className="account-note" style={{ cursor: 'pointer' }}>Sign in with a linking code from your signed-in device</summary>
            <form onSubmit={(e) => void verifyLinkCode(e)} className="account-form">
              <p className="account-note">On Safari (or another device where you are signed in): open <b>Settings → Account &amp; Access → Sign in on the Home Screen app</b> and tap <b>Get one-time code</b>. Type that code here. No email is sent and the code works once for 10 minutes.</p>
              <label className="account-label" htmlFor="account-link-code">Linking code</label>
              <input id="account-link-code" value={redeemCode} onChange={(e) => setRedeemCode(e.target.value)} className="account-input" placeholder="XXXX-XXXX" autoCapitalize="characters" autoComplete="off" required />
              <button type="submit" disabled={!!busy} className="account-secondary-btn">{busy === 'redeem-code' ? 'Verifying…' : 'Verify linking code'}</button>
            </form>
          </details>
          <details className="mt-3" data-paste-link-section>
            <summary className="account-note" style={{ cursor: 'pointer' }}>Using the Home Screen app? Paste the sign-in link</summary>
            <form onSubmit={(e) => void verifyPastedLink(e)} className="account-form">
              <p className="account-note">iPhone keeps the Home Screen app's sign-in separate from Safari. Request a link above, then in your email long-press the <b>Sign in</b> link, choose <b>Copy Link</b>, and paste it here without opening it. The link works once.</p>
              <label className="account-label" htmlFor="account-paste-link">Sign-in link from the email</label>
              <textarea id="account-paste-link" value={pastedLink} onChange={(e) => setPastedLink(e.target.value)} className="account-input" rows={2} placeholder="Paste the full https://... link from the email" required />
              <button type="submit" disabled={!!busy} className="account-secondary-btn">{busy === 'paste' ? 'Verifying…' : 'Verify pasted link'}</button>
            </form>
          </details>
        </div>
      )}
      {session && (
        <div className="account-card account-summary-card" data-account-signed-in>
          <div className="account-summary-head">
            <div className="min-w-0">
              <p className="account-card-title">{session.user.email || 'Signed in'}</p>
              <p className="account-note account-verified-note"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="m8.2 12.2 2.5 2.5 5-5.2" /></svg>Signed in · verified session</p>
            </div>
            <span className={`account-tier-pill ${isPremiumTier(displayedTier) ? 'pro' : 'free'}`} data-account-pill>{entitlementLabel(displayedTier)}</span>
          </div>
          <div className="account-rows">
            <div><span>Access</span><b data-account-tier={displayedTier}>{entitlementLabel(displayedTier)}{isPremiumTier(displayedTier) ? ' · Pro features' : ''}</b></div>
            <div><span>Membership expires</span><b>{membership?.expires_at ? fmt(membership.expires_at) : claims?.membershipExpiresAt ? fmt(new Date(claims.membershipExpiresAt * 1000).toISOString()) : 'No expiration'}</b></div>
            <div><span>Offline entitlement</span><b>{offlineState === 'verified' ? `Signed token valid until ${claims ? fmt(new Date(claims.exp * 1000).toISOString()) : 'expiry'}` : offlineState === 'expired' ? 'Signed token expired — reconnect to refresh' : offlineState === 'invalid' ? 'Signed token could not be verified' : 'No cached signed token'}</b></div>
          </div>
          <p className="account-note">Offline premium access requires a valid signed entitlement token bound to a registered device. Remote revocation and extensions take effect when this device reconnects and refreshes; a device that stays completely offline can retain premium access only until its signed token expires (maximum 7 days). Existing citations and court appointments always remain accessible.</p>
          <div className="account-card" data-my-devices>
            <p className="account-card-title">My Devices</p>
            <p className="account-note">
              {devices ? `${devices.activeDevices} of ${devices.limit} device${devices.limit === 1 ? '' : 's'} used` : 'Loading registered devices…'}
            </p>
            {devices && devices.devices.length > 0 ? (
              <ul data-device-list style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {devices.devices.map((d) => {
                  const current = getRegisteredDeviceId() === d.id
                  return (
                    <li key={d.id} data-device-row data-current-device={current ? 'true' : 'false'} style={{ padding: '8px 0', borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                      <div><b>{d.label}</b>{current ? ' · This device' : ''}</div>
                      <div className="account-note">Registered {fmt(d.created_at)} · Last active {fmt(d.last_seen_at)}</div>
                      <button type="button" disabled={!!devicesBusy} onClick={() => void removeDevice(d.id)} className="account-secondary-btn" style={{ marginTop: 6 }}>{devicesBusy === d.id ? 'Removing…' : 'Remove device'}</button>
                    </li>
                  )
                })}
              </ul>
            ) : devices ? (
              <p className="account-note">No registered devices yet. A device registers automatically when Pro authorization is refreshed on it.</p>
            ) : null}
            {devicesError && <p role="alert" className="account-error">{devicesError}</p>}
            {devicesStatus && <p role="status" className="account-status">{devicesStatus}</p>}
            <p className="account-note">My Devices stores only a device name, registration date and last active date. No GPS location or hardware fingerprints are collected. Removing a device frees a slot for a replacement.</p>
          </div>
          <details className="account-card" data-device-link-section>
            <summary className="account-card-title" style={{ cursor: 'pointer' }}>Sign in on the Home Screen app</summary>
            <p className="account-note">Get a one-time code here, then in the Home Screen app open <b>Settings → Account &amp; Access → Sign in with a linking code</b> and enter it there. No email is sent; the code works once for 10 minutes.</p>
            {linkCode ? (
              <div data-device-link-code>
                <p className="account-status" style={{ fontSize: 26, letterSpacing: 2, fontWeight: 700 }}>{linkCode.code}</p>
                <p className="account-note">Valid for 10 minutes. Enter it in the other app once.</p>
                <button type="button" onClick={() => setLinkCode(null)} className="account-secondary-btn">Done</button>
              </div>
            ) : (
              <button type="button" disabled={!!busy} onClick={() => void makeDeviceLinkCode()} className="account-primary-btn">{busy === 'link-code' ? 'Creating code…' : 'Get one-time code'}</button>
            )}
          </details>
          <details className="account-card" data-mfa-section>
            <summary className="account-card-title" style={{ cursor: 'pointer' }}>Optional: two-factor authentication (MFA)</summary>
            <p className="account-note">
              Optional. Without an enrolled authenticator you can sign in with an email link or code. Once you enroll an authenticator, administrator actions require verifying your code here for an elevated (AAL2) session.
            </p>
            {mfaAal === 'aal2' ? (
              <div className="space-y-2" data-mfa-verified>
                <p className="account-status">Authenticator verified for this session (AAL2). Administrator actions are unlocked.</p>
                {verifiedTotpFactor && <p className="account-note">{verifiedTotpFactor.friendly_name || 'Authenticator'} is enrolled for this account.</p>}
              </div>
            ) : mfaEnroll ? (
              <form onSubmit={(e) => void submitMfaEnrollment(e)} className="account-form" data-mfa-enroll>
                <p className="account-note">Scan this QR code with Apple Passwords (iOS 18+) or another standard TOTP authenticator app, or enter the setup key manually. Then enter the current 6-digit code to finish.</p>
                {mfaEnroll.qrCode
                  ? <img src={mfaEnroll.qrCode} alt="Authenticator setup QR code" className="account-mfa-qr" data-mfa-qr width={200} height={200} />
                  : <p role="alert" className="account-error">QR code could not be displayed. Enter the manual setup key below in your authenticator app.</p>}
                <div className="account-mfa-key-row">
                  <p className="account-note">Manual setup key: <code className="account-mfa-secret" data-mfa-secret>{mfaEnroll.secret}</code></p>
                  <button type="button" className="account-secondary-btn" data-mfa-copy onClick={() => void copyMfaSecret(mfaEnroll.secret)}>{mfaCopied ? 'Copied' : 'Copy setup key'}</button>
                </div>
                <p className="account-note">Apple Passwords: open Passwords → Codes → + → Scan QR code (or enter setup key). Standard TOTP apps: Google Authenticator, Microsoft Authenticator, 1Password, Authy or similar.</p>
                <label className="account-label" htmlFor="mfa-enroll-code">Authenticator code</label>
                <input id="mfa-enroll-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-enroll' ? 'Verifying...' : 'Verify & enable MFA'}</button>
                  <button type="button" disabled={!!mfaBusy} onClick={() => void restartMfaEnrollment()} className="account-secondary-btn" data-mfa-restart>{mfaBusy === 'restart' ? 'Restarting...' : 'Restart MFA Setup'}</button>
                  <button type="button" disabled={!!mfaBusy} onClick={() => void cancelMfaEnrollment()} className="account-secondary-btn" data-mfa-cancel>{mfaBusy === 'cancel' ? 'Cancelling...' : 'Cancel'}</button>
                </div>
              </form>
            ) : verifiedTotpFactor ? (
              <form onSubmit={(e) => void submitExistingMfa(e)} className="account-form" data-mfa-existing>
                <p className="account-note">An authenticator is already enrolled{verifiedTotpFactor.friendly_name ? ' (' + verifiedTotpFactor.friendly_name + ')' : ''}. Enter the current 6-digit code to verify this session (AAL2) and unlock administrator actions.</p>
                <label className="account-label" htmlFor="mfa-existing-code">Authenticator code</label>
                <input id="mfa-existing-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-existing' ? 'Verifying...' : 'Verify authenticator code'}</button>
              </form>
            ) : (
              <div className="space-y-2">
                {hasUnverifiedMfa && <p role="status" className="account-note" data-mfa-unfinished>An unfinished authenticator setup was found. Choose Restart MFA Setup to remove it and generate a new QR code.</p>}
                <button type="button" disabled={!!mfaBusy} onClick={() => void startMfaEnrollment()} className="account-secondary-btn" data-mfa-start>{mfaBusy === 'enroll' ? 'Preparing authenticator...' : hasUnverifiedMfa ? 'Restart MFA Setup' : 'Set up authenticator app'}</button>
              </div>
            )}
            {mfaError && <p role="alert" className="account-error" data-mfa-error>{mfaError}</p>}
            {mfaStatus && <p role="status" className="account-status" data-mfa-status>{mfaStatus}</p>}
          </details>
          <button type="button" disabled={!!busy} onClick={() => void signOut()} className="account-secondary-btn">{busy === 'signout' ? 'Signing out…' : 'Sign out on this device'}</button>
        </div>
      )}
      {error && <p role="alert" className="account-error">{error}</p>}
      {status && <p role="status" className="account-status">{status}</p>}
      <LegalDocumentModal doc={betaViewDoc} onClose={() => setBetaViewDoc(null)} />
    </div>
  )
}
