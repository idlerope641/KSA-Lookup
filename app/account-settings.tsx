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
  createDeviceLinkCode,
  getRegisteredDeviceId,
  listMyDevices,
  redeemDeviceLinkCode,
  redeemInvitation,
  refreshEntitlementToken,
  removeMyDevice,
  sendEmailSignInCode,
  signOutCloud,
  verifyCachedEntitlement,
  verifyEmailSignInCode,
  verifyMfaCode,
  verifyPastedSignInLink,
  type CloudSession,
  type MembershipRow,
  type MfaFactor,
  type MyDevice,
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
  const [mfaChallengeId, setMfaChallengeId] = useState('')
  const [mfaCode, setMfaCode] = useState('')
  const [mfaBusy, setMfaBusy] = useState('')
  const [mfaError, setMfaError] = useState('')
  const [mfaStatus, setMfaStatus] = useState('')
  const [mfaCopied, setMfaCopied] = useState(false)
  const [devices, setDevices] = useState<{ devices: MyDevice[]; limit: number; activeDevices: number } | null>(null)
  const [devicesBusy, setDevicesBusy] = useState('')
  const [devicesError, setDevicesError] = useState('')
  const [devicesStatus, setDevicesStatus] = useState('')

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
      if (alive) setMfaFactors(factors.filter((f) => !f.factor_type || f.factor_type === 'totp'))
    }).catch(() => {})
    return () => { alive = false }
  }, [configured, session?.access_token])

  async function startMfaEnrollment() {
    if (!session || mfaBusy) return
    setMfaError(''); setMfaStatus(''); setMfaBusy('enroll'); setMfaCopied(false)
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
      setMfaStatus('Two-factor authentication enabled for this account. Email-link sign-in and administrator access continue to work without entering a code.')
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
    setLinkCode(null); setRedeemCode(''); setPastedLink('')
    setDevices(null); setDevicesError(''); setDevicesStatus('')
    setMfaAal('aal1'); setMfaFactors([]); setMfaEnroll(null); setMfaChallengeId(''); setMfaCode(''); setMfaError(''); setMfaStatus(''); setMfaCopied(false)
    setStatus('Signed out on this device. Local citations, appointments and preferences were kept.')
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
  }

  const displayedTier: EntitlementTier = offlineState === 'verified' && claims ? effectiveTierFromClaims(claims) : 'free'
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
              Not required. You can sign in with just your email link and still use administrator features. You can add an authenticator app later for extra security.
            </p>
            {mfaAal === 'aal2' ? (
              <p className="account-status" data-mfa-verified>Authenticator verified for this session (AAL2).</p>
            ) : mfaEnroll ? (
              <form onSubmit={(e) => void submitMfaEnrollment(e)} className="account-form">
                <p className="account-note">Scan this QR code with your authenticator app (or enter the setup secret), then enter the current 6-digit code.</p>
                {mfaEnroll.qrCode && <img src={mfaEnroll.qrCode} alt="Authenticator QR code" className="account-mfa-qr" width={180} height={180} />}
                <div className="account-mfa-key-row">
                  <p className="account-note">Setup key: <code className="account-mfa-secret" data-mfa-secret>{mfaEnroll.secret}</code></p>
                  <button type="button" className="account-secondary-btn" data-mfa-copy onClick={() => { try { void navigator.clipboard.writeText(mfaEnroll.secret); setMfaCopied(true) } catch { setMfaCopied(false) } }}>{mfaCopied ? 'Copied' : 'Copy setup key'}</button>
                </div>
                <label className="account-label" htmlFor="mfa-enroll-code">Authenticator code</label>
                <input id="mfa-enroll-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <div className="flex gap-2">
                  <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-enroll' ? 'Verifying...' : 'Verify & enable MFA'}</button>
                  <button type="button" onClick={() => { setMfaEnroll(null); setMfaCode(''); setMfaError(''); setMfaStatus('') }} className="account-secondary-btn">Cancel</button>
                </div>
              </form>
            ) : mfaFactors.some((f) => f.status === 'verified') ? (
              <form onSubmit={(e) => void submitExistingMfa(e)} className="account-form">
                <p className="account-note">Enter the current 6-digit code from your authenticator app to verify this session (AAL2).</p>
                <label className="account-label" htmlFor="mfa-existing-code">Authenticator code</label>
                <input id="mfa-existing-code" inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} className="account-input" placeholder="6-digit code" required />
                <button type="submit" disabled={!!mfaBusy} className="account-primary-btn">{mfaBusy === 'verify-existing' ? 'Verifying...' : 'Verify authenticator code'}</button>
              </form>
            ) : (
              <button type="button" disabled={!!mfaBusy} onClick={() => void startMfaEnrollment()} className="account-secondary-btn">{mfaBusy === 'enroll' ? 'Preparing authenticator...' : 'Set up authenticator app'}</button>
            )}
            {mfaError && <p role="alert" className="account-error">{mfaError}</p>}
            {mfaStatus && <p role="status" className="account-status">{mfaStatus}</p>}
          </details>
          <button type="button" disabled={!!busy} onClick={() => void signOut()} className="account-secondary-btn">{busy === 'signout' ? 'Signing out…' : 'Sign out on this device'}</button>
        </div>
      )}
      {error && <p role="alert" className="account-error">{error}</p>}
      {status && <p role="status" className="account-status">{status}</p>}
    </div>
  )
}
