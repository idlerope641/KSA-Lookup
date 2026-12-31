'use client'

import { useEffect, useState, type FormEvent } from 'react'
import {
  challengeMfa,
  consumeAuthRedirectFromUrl,
  effectiveMembershipTier,
  enrollTotp,
  getMyMembership,
  getSessionAal,
  getValidSession,
  isCloudConfigured,
  listMfaFactors,
  loadStoredSession,
  redeemInvitation,
  refreshEntitlementToken,
  sendEmailSignInCode,
  signOutCloud,
  verifyCachedEntitlement,
  verifyEmailSignInCode,
  verifyMfaCode,
  type CloudSession,
  type MembershipRow,
  type MfaFactor,
} from '../lib/cloud'
import { effectiveTierFromClaims, entitlementLabel, isPremiumTier, type EntitlementClaims, type EntitlementTier } from '../lib/entitlement'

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

function clearInviteTokenFromLocation() {
  try {
    const url = new URL(window.location.href)
    url.searchParams.delete('invite')
    const path = url.pathname.replace(/\/invite\/[A-Za-z0-9_-]{20,}\/?$/, '/')
    window.history.replaceState({}, '', path + url.search + url.hash)
  } catch {}
}

function fmt(iso: string | null | undefined): string {
  if (!iso) return 'No expiration'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return iso
  return new Date(t).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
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
  const [inviteToken, setInviteToken] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [mfaAal, setMfaAal] = useState<'aal1' | 'aal2'>('aal1')
  const [mfaFactors, setMfaFactors] = useState<MfaFactor[]>([])
  const [mfaEnroll, setMfaEnroll] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null)
  const [mfaChallengeId, setMfaChallengeId] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaBusy, setMfaBusy] = useState('')
  const [mfaError, setMfaError] = useState('')
  const [mfaStatus, setMfaStatus] = useState('')

  useEffect(() => {
    let alive = true
    if (!configured || !session) {
      setMfaAal('aal1'); setMfaFactors([]); setMfaEnroll(null)
      return
    }
    setMfaAal(getSessionAal(session))
    void listMfaFactors(session).then((factors) => {
      if (alive) setMfaFactors(factors.filter((f) => !f.factor_type || f.factor_type === 'totp'))
    }).catch(() => {})
    return () => { alive = false }
  }, [configured, session?.access_token])

  async function startMfaEnrollment() {
    if (!session || mfaBusy) return
    setMfaError(''); setMfaStatus(''); setMfaBusy('enroll')
    try {
      const enrollment = await enrollTotp(session, 'CopHub Admin')
      const challengeId = await challengeMfa(session, enrollment.factorId)
      setMfaEnroll({ factorId: enrollment.factorId, qrCode: enrollment.qrCode, secret: enrollment.secret })
      setMfaChallengeId(challengeId); setMfaCode(''); setMfaStatus('Scan the QR code or enter the secret in your authenticator app, then enter the 6-digit code.')
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not start authenticator enrollment.')
    } finally { setMfaBusy('') }
  }

  async function submitMfaEnrollment(e: FormEvent) {
    e.preventDefault()
    if (!session || !mfaEnroll || mfaBusy) return
    if (!mfaCode.trim()) { setMfaError('Enter the 6-digit code from your authenticator app.'); return }
    setMfaError(''); setMfaStatus(''); setMfaBusy('verify-enroll')
    try {
      const challengeId = mfaChallengeId || await challengeMfa(session, mfaEnroll.factorId)
      const next = await verifyMfaCode(session, mfaEnroll.factorId, challengeId, mfaCode)
      setSession(next); setMfaAal(getSessionAal(next)); setMfaEnroll(null); setMfaChallengeId(''); setMfaCode('')
      setMfaStatus('Two-factor authentication enabled. Administrator access now requires verified MFA (AAL2).')
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not verify authenticator code.')
    } finally { setMfaBusy('') }
  }

  async function submitExistingMfa(e: FormEvent) {
    e.preventDefault()
    if (!session || mfaBusy) return
    const factor = mfaFactors.find((f) => f.status === 'verified' && (!f.factor_type || f.factor_type === 'totp'))
    if (!factor) { setMfaError('No verified authenticator factor found. Set up an authenticator app first.'); return }
    if (!mfaCode.trim()) { setMfaError('Enter the 6-digit code from your authenticator app.'); return }
    setMfaError(''); setMfaStatus(''); setMfaBusy('verify-existing')
    try {
      const challengeId = await challengeMfa(session, factor.id)
      const next = await verifyMfaCode(session, factor.id, challengeId, mfaCode)
      setSession(next); setMfaAal(getSessionAal(next)); setMfaCode('')
      setMfaStatus('Authenticator verified for this session (AAL2).')
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      setMfaError((err as Error)?.message || 'Could not verify authenticator code.')
    } finally { setMfaBusy('') }
  }
  useEffect(() => {
    setInviteToken(readInviteTokenFromLocation())
  }, [])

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
        const [m] = await Promise.all([getMyMembership(s), refreshEntitlementToken(s).catch(() => null)])
        if (!alive) return
        setMembership(m)
        const verified = await verifyCachedEntitlement().catch(() => null)
        if (alive && verified?.verified && verified.claims) {
          setClaims(verified.claims)
          setOfflineState('verified')
        }
      } catch {
        if (alive) setStatus('Signed in. The account service is temporarily unreachable; cached free access and all local features remain available.')
      }
    })()
    return () => { alive = false }
  }, [configured, session?.user.id])

  useEffect(() => {
    if (!session) { setMembership(null); setClaims(null) }
  }, [session])

  async function sendCode(e: FormEvent) {
    e.preventDefault()
    setError(''); setStatus(''); setBusy('send')
    const res = await sendEmailSignInCode(email)
    setBusy('')
    if (!res.ok) { setError(res.error || 'Could not send sign-in link.'); return }
    setCodeSent(true)
    setStatus("Sign-in link sent. Check your email and open the link on this device in the same browser; you'll return signed in automatically. If your email includes a code instead, enter it below. Account sign-in is optional and never required for legal lookup.")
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

  async function redeem() {
    setError(''); setStatus(''); setBusy('redeem')
    try {
      const result = await redeemInvitation(inviteToken)
      setInviteToken(''); clearInviteTokenFromLocation(); setStatus(`Invitation redeemed: ${entitlementLabel(result.tier)}${result.indefinite ? ' (no expiration)' : ` until ${fmt(result.expiresAt)}`}.`)
      if (session) {
        const m = await getMyMembership(session).catch(() => null)
        setMembership(m)
        await refreshEntitlementToken(session).catch(() => null)
        const v = await verifyCachedEntitlement().catch(() => null)
        if (v?.verified && v.claims) { setClaims(v.claims); setOfflineState('verified') }
      }
      try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    } catch (err) {
      setError((err as Error)?.message || 'Invitation could not be redeemed.')
    } finally { setBusy('') }
  }

  async function signOut() {
    setBusy('signout'); setError(''); setStatus('')
    await signOutCloud()
    setSession(null); setMembership(null); setClaims(null); setOfflineState('none'); setBusy('')
    setCodeSent(false); setCode(''); setError('')
    setMfaAal('aal1'); setMfaFactors([]); setMfaEnroll(null); setMfaChallengeId(''); setMfaCode(''); setMfaError(''); setMfaStatus('')
    setStatus('Signed out on this device. Local citations, appointments and preferences were kept.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  const onlineTier: EntitlementTier = effectiveMembershipTier(membership)
  const displayedTier: EntitlementTier = offlineState === 'verified' && claims ? effectiveTierFromClaims(claims) : onlineTier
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
          <p className="account-card-title">Beta invitation link detected</p>
          <p className="account-note">Redeeming is optional. Sign in with your email first, then redeem. Invitation links are single-use and the membership period starts at redemption.</p>
          {session ? (
            <button type="button" disabled={!!busy} onClick={() => void redeem()} className="account-primary-btn">
              {busy === 'redeem' ? 'Redeeming…' : 'Redeem invitation'}
            </button>
          ) : (
            <p className="account-note">Use the sign-in form above, then return here to redeem. If accounts are not configured on this build, ask the administrator for a new deployment or complimentary access.</p>
          )}
        </div>
      )}
      {showCloud && !session && (
        <div className="account-card">
          {!codeSent ? (
            <form onSubmit={(e) => void sendCode(e)} className="account-form">
              <label className="account-label" htmlFor="account-email">Email for optional sign-in link</label>
              <input id="account-email" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className="account-input" placeholder="officer@example.com" required />
              <button type="submit" disabled={!!busy} className="account-primary-btn">{busy === 'send' ? 'Sending…' : 'Send sign-in link'}</button>
            </form>
          ) : (
            <form onSubmit={(e) => void verifyCode(e)} className="account-form">
              <p className="account-note">Check <b>{email}</b> for your CopHub sign-in link. Open the link on this device; you'll return signed in automatically. If a code was included, enter it below.</p>
              <label className="account-label" htmlFor="account-code">Sign-in code (if included)</label>
              <input id="account-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className="account-input" placeholder="Code (if included)" required />
              <div className="flex gap-2">
                <button type="submit" disabled={!!busy} className="account-primary-btn">{busy === 'verify' ? 'Verifying…' : 'Verify & sign in'}</button>
                <button type="button" onClick={() => { setCodeSent(false); setCode('') }} className="account-secondary-btn">Change email</button>
              </div>
            </form>
          )}
        </div>
      )}
      {session && (
        <div className="account-card" data-account-signed-in>
          <p className="account-card-title">{session.user.email || 'Signed in'}</p>
          <div className="account-rows">
            <div><span>Access</span><b data-account-tier={displayedTier}>{entitlementLabel(displayedTier)}{isPremiumTier(displayedTier) ? ' · Pro features' : ''}</b></div>
            <div><span>Membership expires</span><b>{membership?.expires_at ? fmt(membership.expires_at) : claims?.membershipExpiresAt ? fmt(new Date(claims.membershipExpiresAt * 1000).toISOString()) : 'No expiration'}</b></div>
            <div><span>Offline entitlement</span><b>{offlineState === 'verified' ? `Signed token valid until ${claims ? fmt(new Date(claims.exp * 1000).toISOString()) : 'expiry'}` : offlineState === 'expired' ? 'Signed token expired — reconnect to refresh' : offlineState === 'invalid' ? 'Signed token could not be verified' : 'No cached signed token'}</b></div>
          </div>
          <p className="account-note">Offline premium access requires a valid signed entitlement token. Remote revocation and extensions take effect when this device reconnects and refreshes; fully offline client features cannot be made completely tamper-proof. Existing citations and court appointments always remain accessible.</p>
          <div className="account-card" data-mfa-section>
            <p className="account-card-title">Two-factor authentication (MFA)</p>
            <p className="account-note">
              Optional for officers; <b>required for administrator access</b>. Administrator features are server-restricted to verified MFA sessions.
            </p>
            {mfaAal === 'aal2' ? (
              <p className="account-status" data-mfa-verified>Authenticator verified for this session (AAL2).</p>
            ) : mfaEnroll ? (
              <form onSubmit={(e) => void submitMfaEnrollment(e)} className="account-form">
                <p className="account-note">Scan this QR code with your authenticator app (or enter the setup secret), then enter the current 6-digit code.</p>
                {mfaEnroll.qrCode && <img src={mfaEnroll.qrCode} alt="Authenticator QR code" className="account-mfa-qr" width={180} height={180} />}
                <p className="account-note">Setup secret: <code className="account-mfa-secret">{mfaEnroll.secret}</code></p>
                <label className="account-label" htmlFor="mfa-enroll-code">Authenticator code</label>
                <input id="mfa-enroll-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <div className="flex gap-2">
                  <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-enroll' ? 'Verifying...' : 'Verify & enable MFA'}</button>
                  <button type="button" onClick={() => { setMfaEnroll(null); setMfaCode(''); setMfaError(''); setMfaStatus('') }} className="account-secondary-btn">Cancel</button>
                </div>
              </form>
            ) : mfaFactors.some((f) => f.status === 'verified') ? (
              <form onSubmit={(e) => void submitExistingMfa(e)} className="account-form">
                <p className="account-note">Enter the current 6-digit code from your authenticator app to elevate this session for administrator access.</p>
                <label className="account-label" htmlFor="mfa-existing-code">Authenticator code</label>
                <input id="mfa-existing-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-existing' ? 'Verifying...' : 'Verify authenticator code'}</button>
              </form>
            ) : (
              <button type="button" disabled={!!mfaBusy} onClick={() => void startMfaEnrollment()} className="account-secondary-btn">{mfaBusy === 'enroll' ? 'Preparing authenticator...' : 'Set up authenticator app'}</button>
            )}
            {mfaError && <p role="alert" className="account-error">{mfaError}</p>}
            {mfaStatus && <p role="status" className="account-status">{mfaStatus}</p>}
          </div>
          <button type="button" disabled={!!busy} onClick={() => void signOut()} className="account-secondary-btn">{busy === 'signout' ? 'Signing out…' : 'Sign out on this device'}</button>
        </div>
      )}
      {error && <p role="alert" className="account-error">{error}</p>}
      {status && <p role="status" className="account-status">{status}</p>}
    </div>
  )
}
