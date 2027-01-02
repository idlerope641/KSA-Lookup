// Optional Supabase backend client (auth, invitations, memberships, admin).
// Ordinary legal reference functionality never calls this module: anonymous
// access works fully offline and while Supabase is unavailable. No service-role
// or signing secrets are present here; only the public anon key and public JWK.
import { verifyEntitlementToken, type EntitlementClaims, type EntitlementTier } from './entitlement'
import { APP_ENV } from './app-env'

export const CLOUD_CONFIG = {
  supabaseUrl: (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, ''),
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '',
  entitlementPublicJwkText: process.env.NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK || '',
  r2BaseUrl: (process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL || '').replace(/\/+$/, ''),
}

export const TEST_PRO_ACCESS = process.env.NEXT_PUBLIC_TEST_PRO_ACCESS === '1'

export function isCloudConfigured(): boolean {
  return !!CLOUD_CONFIG.supabaseUrl && !!CLOUD_CONFIG.supabaseAnonKey
}
export function isR2Configured(): boolean {
  return !!CLOUD_CONFIG.r2BaseUrl
}

export type CloudUser = { id: string; email: string | null }
export type CloudSession = {
  access_token: string
  refresh_token: string
  expires_at: number
  user: CloudUser
}

const SESSION_KEY = 'ksa.auth.session'
const ENTITLEMENT_TOKEN_KEY = 'ksa.entitlement.token'
const ENTITLEMENT_CACHE_KEY = 'ksa.entitlement.cache'
const DEVICE_KEY_KEY = 'ksa.device.key'
const DEVICE_ID_KEY = 'ksa.device.id'
const ENTITLEMENT_DENIAL_KEY = 'ksa.entitlement.denial'
const ENTITLEMENT_MONOTONIC_KEY = 'ksa.entitlement.monotonic'

/** Stable, privacy-conscious installation identifier (random, not hardware). */
export function getDeviceKey(): string {
  let key = storeGet(DEVICE_KEY_KEY)
  if (key && key.length >= 16) return key
  try {
    const bytes = new Uint8Array(24)
    crypto.getRandomValues(bytes)
    key = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
  } catch {
    key = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
  }
  storeSet(DEVICE_KEY_KEY, key)
  return key
}

export function getRegisteredDeviceId(): string | null { return storeGet(DEVICE_ID_KEY) }

export function getDeviceLabel(): string {
  try {
    const ua = navigator.userAgent || ''
    const platform = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
    const browser = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : ''
    return browser ? `${platform} · ${browser}` : platform
  } catch { return 'Device' }
}

export function getEntitlementDenial(): { code: string; message: string; at: number } | null {
  const raw = storeGet(ENTITLEMENT_DENIAL_KEY)
  if (!raw) return null
  try { const parsed = JSON.parse(raw); return parsed && typeof parsed.message === 'string' ? parsed : null } catch { return null }
}
export function clearEntitlementDenial(): void { storeRemove(ENTITLEMENT_DENIAL_KEY) }

function storeGet(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function storeSet(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* storage unavailable */ }
}
function storeRemove(key: string) {
  try { localStorage.removeItem(key) } catch { /* ignore */ }
}

function normalizeSession(raw: unknown): CloudSession | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const user = o.user && typeof o.user === 'object' ? (o.user as Record<string, unknown>) : null
  if (typeof o.access_token !== 'string' || typeof o.refresh_token !== 'string' || !user || typeof user.id !== 'string') return null
  const expiresAt = typeof o.expires_at === 'number' ? o.expires_at : Math.floor(Date.now() / 1000) + 3600
  return {
    access_token: o.access_token,
    refresh_token: o.refresh_token,
    expires_at: expiresAt,
    user: { id: user.id, email: typeof user.email === 'string' ? user.email : null },
  }
}

export function loadStoredSession(): CloudSession | null {
  const raw = storeGet(SESSION_KEY)
  if (!raw) return null
  try { return normalizeSession(JSON.parse(raw)) } catch { return null }
}
function saveSession(session: CloudSession) {
  storeSet(SESSION_KEY, JSON.stringify(session))
}
let adminCheckCache: { token: string; result: boolean; at: number } | null = null
const ADMIN_CHECK_TTL_MS = 5 * 60 * 1000

export function clearStoredSession() {
  adminCheckCache = null
  storeRemove(SESSION_KEY)
  storeRemove(ENTITLEMENT_TOKEN_KEY)
  storeRemove(ENTITLEMENT_CACHE_KEY)
  storeRemove(DEVICE_ID_KEY)
  storeRemove(ENTITLEMENT_DENIAL_KEY)
}

async function readError(res: Response): Promise<string> {
  try {
    const body = await res.json() as Record<string, unknown>
    const msg = body.msg ?? body.message ?? body.error_description ?? body.error ?? body.hint
    return typeof msg === 'string' && msg ? msg : `Request failed (${res.status})`
  } catch {
    return `Request failed (${res.status})`
  }
}

async function supabaseFetch(path: string, init: RequestInit & { token?: string | null; prefer?: string } = {}): Promise<Response> {
  if (!isCloudConfigured()) throw new Error('Optional accounts are not configured on this build.')
  const headers: Record<string, string> = {
    apikey: CLOUD_CONFIG.supabaseAnonKey,
    Authorization: `Bearer ${init.token || CLOUD_CONFIG.supabaseAnonKey}`,
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(init.prefer ? { Prefer: init.prefer } : {}),
  }
  return fetch(`${CLOUD_CONFIG.supabaseUrl}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } })
}

async function refreshSessionWith(session: CloudSession): Promise<CloudSession | null> {
  const res = await supabaseFetch('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: session.refresh_token }),
  }).catch(() => null)
  if (!res || !res.ok) return null
  const data = await res.json().catch(() => null)
  const next = normalizeSession(data)
  if (next) saveSession(next)
  return next
}

/** Return a session with a valid access token, refreshing it when needed. */
export async function getValidSession(): Promise<CloudSession | null> {
  const session = loadStoredSession()
  if (!session || !isCloudConfigured()) return session
  const now = Math.floor(Date.now() / 1000)
  if (session.expires_at > now + 45) return session
  return refreshSessionWith(session).catch(() => null)
}

function sessionUserFromAccessToken(accessToken: string): CloudUser | null {
  try {
    const part = accessToken.split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
    const payload = JSON.parse(atob(b64)) as Record<string, unknown>
    if (typeof payload.sub !== 'string' || !payload.sub) return null
    return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email : null }
  } catch {
    return null
  }
}

/**
 * Consume a Supabase email-link redirect (implicit flow hash tokens). The
 * default Supabase magic-link template redirects to Site URL with
 * #access_token=...&refresh_token=...; store that session, strip the tokens
 * from the address bar, and notify the app. Returns handled=false when there
 * is no auth redirect to consume.
 */
export async function consumeAuthRedirectFromUrl(): Promise<{ handled: boolean; session?: CloudSession; error?: string }> {
  if (typeof window === 'undefined') return { handled: false }
  try {
    const url = new URL(window.location.href)
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''))
    const errorDesc = hashParams.get('error_description') || url.searchParams.get('error_description')
    const accessToken = hashParams.get('access_token') || url.searchParams.get('access_token')
    const refreshToken = hashParams.get('refresh_token') || url.searchParams.get('refresh_token')
    const errorCode = hashParams.get('error_code') || url.searchParams.get('error_code')
    if (errorDesc || errorCode) {
      const clean = new URL(url.href)
      for (const k of ['error', 'error_code', 'error_description']) clean.searchParams.delete(k)
      clean.hash = ''
      window.history.replaceState({}, '', clean.pathname + clean.search)
      const raw = errorDesc || errorCode || 'Sign-in link could not be used.'
      const usedOrExpired = errorCode === 'otp_expired' || /expired|invalid/i.test(raw)
      return { handled: true, error: usedOrExpired
        ? 'This sign-in link was already used or has expired. Each link works once and expires after about 1 hour. If you are not signed in, request a new link from Settings > Account & Access.'
        : raw }
    }
    if (!accessToken || !refreshToken) return { handled: false }
    const expiresIn = Number(hashParams.get('expires_in') || url.searchParams.get('expires_in') || 3600)
    let user: CloudUser | null = null
    try {
      const res = await supabaseFetch('/auth/v1/user', { token: accessToken })
      if (res.ok) {
        const data = await res.json() as { id?: string; email?: string }
        if (data?.id) user = { id: data.id, email: typeof data.email === 'string' ? data.email : null }
      }
    } catch {
      /* fall back to JWT payload below */
    }
    if (!user) user = sessionUserFromAccessToken(accessToken)
    const clean = new URL(url.href)
    for (const k of ['access_token', 'refresh_token', 'expires_in', 'expires_at', 'token_type', 'type', 'provider_token', 'provider_refresh_token']) clean.searchParams.delete(k)
    clean.hash = ''
    window.history.replaceState({}, '', clean.pathname + clean.search)
    if (!user) return { handled: true, error: 'Sign-in link did not contain a valid user. Request a new link.' }
    const session: CloudSession = {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: Math.floor(Date.now() / 1000) + (Number.isFinite(expiresIn) ? expiresIn : 3600),
      user,
    }
    saveSession(session)
    await refreshEntitlementToken(session).catch(() => null)
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    return { handled: true, session }
  } catch {
    return { handled: false }
  }
}

export async function sendEmailSignInCode(email: string): Promise<{ ok: boolean; error?: string; retryAfterSec?: number }> {
  const clean = email.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return { ok: false, error: 'Enter a valid email address.' }
  try {
    const res = await supabaseFetch('/auth/v1/otp', { method: 'POST', body: JSON.stringify({ email: clean, create_user: true }) })
    if (!res.ok) {
      let body: Record<string, unknown> = {}
      try { body = await res.json() as Record<string, unknown> } catch {}
      const code = String(body.error_code || body.code || '')
      const raw = String(body.msg || body.message || body.error_description || body.error || '').trim()
      const match = raw.match(/after\s+(\d+)\s+seconds?/i)
      const headerRetry = Number(res.headers.get('retry-after') || 0)
      const retryAfterSec = match ? Number(match[1]) : (Number.isFinite(headerRetry) && headerRetry > 0 ? headerRetry : undefined)
      if (res.status === 429 || code === 'over_email_send_rate_limit') {
        if (retryAfterSec) {
          return {
            ok: false,
            retryAfterSec,
            error: `Too many sign-in email requests. Please wait ${retryAfterSec} seconds, then try again. Check Inbox and Spam for "Your CopHub sign-in code" from no-reply@auth.cophub.app.`,
          }
        }
        return {
          ok: false,
          error: 'Too many sign-in emails were requested for now. No email was sent. Wait a few minutes and try once, then check Inbox and Spam for "Your CopHub sign-in code" from no-reply@auth.cophub.app.',
        }
      }
      if (/not authorized/i.test(`${raw} ${code}`)) {
        return { ok: false, error: 'The built-in email service refused this recipient address. An operator must configure custom SMTP or the Send Email hook for delivery to non-team addresses.' }
      }
      return { ok: false, error: raw || `Could not send sign-in link (${res.status}).` }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Could not send sign-in code.' }
  }
}

export async function verifyEmailSignInCode(email: string, code: string): Promise<{ session?: CloudSession; error?: string }> {
  const clean = email.trim().toLowerCase()
  if (!/^\d{6,10}$/.test(code.trim())) return { error: 'Enter the code from your email.' }
  try {
    const res = await supabaseFetch('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: 'email', email: clean, token: code.trim() }) })
    if (!res.ok) return { error: await readError(res) }
    const session = normalizeSession(await res.json())
    if (!session) return { error: 'Sign-in response was invalid.' }
    saveSession(session)
    await refreshEntitlementToken(session).catch(() => null)
    return { session }
  } catch (err) {
    return { error: (err as Error)?.message || 'Could not verify sign-in code.' }
  }
}

export async function verifyPastedSignInLink(input: string): Promise<{ session?: CloudSession; error?: string }> {
  const raw = input.trim()
  if (!raw) return { error: 'Paste the sign-in link from your email.' }
  let parsed: URL
  try { parsed = new URL(raw) } catch {
    return { error: 'That is not a full sign-in link. In the email, long-press the Sign in link, choose Copy Link, then paste it here.' }
  }
  const isVerify = /\/auth\/v1\/verify\/?$/.test(parsed.pathname)
  const token = parsed.searchParams.get('token') || parsed.searchParams.get('token_hash') || ''
  const typeParam = (parsed.searchParams.get('type') || 'magiclink').toLowerCase()
  if (!isVerify || !token || !['magiclink', 'email'].includes(typeParam)) {
    return { error: 'That is not a CopHub sign-in link. Copy the Sign in link from the newest sign-in email and paste it here.' }
  }
  if (token.length < 20 || !/^[A-Za-z0-9_-]+$/.test(token)) {
    return { error: 'The pasted sign-in link looks incomplete. Copy the entire Sign in link from the email.' }
  }
  try {
    const res = await supabaseFetch('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: typeParam === 'email' ? 'email' : 'magiclink', token_hash: token }) })
    if (!res.ok) {
      const rawErr = await readError(res)
      if (/expired|invalid|not found|used/i.test(rawErr)) {
        return { error: 'This sign-in link was already used or has expired. Request one new link from CopHub, then copy the newest Sign in link from the email and paste it here before opening it.' }
      }
      return { error: rawErr }
    }
    const session = normalizeSession(await res.json())
    if (!session) return { error: 'Sign-in response was invalid.' }
    saveSession(session)
    await refreshEntitlementToken(session).catch(() => null)
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    return { session }
  } catch (err) {
    return { error: (err as Error)?.message || 'Could not verify the pasted sign-in link.' }
  }
}

export async function createDeviceLinkCode(sessionOverride?: CloudSession | null): Promise<{ code: string; expiresAt: string; expiresInSec: number }> {
  const session = sessionOverride === undefined ? await getValidSession() : sessionOverride
  if (!session) throw new Error('Sign in is required.')
  const res = await supabaseFetch('/functions/v1/device-link', { method: 'POST', token: session.access_token, body: JSON.stringify({ action: 'create' }) })
  if (!res.ok) throw new Error(await readError(res))
  const data = await res.json().catch(() => null) as { code?: string; expiresAt?: string; expiresInSec?: number } | null
  if (!data?.code || !data?.expiresAt) throw new Error('Could not create a linking code.')
  return { code: data.code, expiresAt: data.expiresAt, expiresInSec: Number(data.expiresInSec) || 600 }
}

export async function redeemDeviceLinkCode(code: string): Promise<{ session?: CloudSession; error?: string }> {
  if (!code.trim()) return { error: 'Enter the linking code shown on your signed-in device.' }
  try {
    const res = await supabaseFetch('/functions/v1/device-link', { method: 'POST', body: JSON.stringify({ action: 'redeem', code: code.trim() }) })
    if (!res.ok) return { error: await readError(res) }
    const data = await res.json().catch(() => null) as { token_hash?: string; type?: string } | null
    if (!data?.token_hash) return { error: 'Linking response was invalid.' }
    const v = await supabaseFetch('/auth/v1/verify', { method: 'POST', body: JSON.stringify({ type: data.type === 'email' ? 'email' : 'magiclink', token_hash: data.token_hash }) })
    if (!v.ok) return { error: await readError(v) }
    const session = normalizeSession(await v.json())
    if (!session) return { error: 'Sign-in response was invalid.' }
    saveSession(session)
    await refreshEntitlementToken(session).catch(() => null)
    try { window.dispatchEvent(new CustomEvent('ksa-auth-changed')) } catch {}
    return { session }
  } catch (err) {
    return { error: (err as Error)?.message || 'Could not verify the linking code.' }
  }
}

export async function signOutCloud(): Promise<void> {
  const session = loadStoredSession()
  if (session && isCloudConfigured()) {
    // GoTrue defaults /logout to scope=global, which revokes every session for
    // the account (including the owner's other device). "Sign out on this
    // device" must revoke only the current session.
    await supabaseFetch('/auth/v1/logout?scope=local', { method: 'POST', token: session.access_token }).catch(() => null)
  }
  clearStoredSession()
}

/** Call a Supabase RPC as the current authenticated user. */
export async function callRpc<T = unknown>(name: string, args: Record<string, unknown> = {}, sessionOverride?: CloudSession | null): Promise<T> {
  const session = sessionOverride === undefined ? await getValidSession() : sessionOverride
  if (!session) throw new Error('Sign in is required.')
  const res = await supabaseFetch(`/rest/v1/rpc/${encodeURIComponent(name)}`, {
    method: 'POST',
    token: session.access_token,
    body: JSON.stringify(args),
  })
  if (!res.ok) throw new Error(await readError(res))
  if (res.status === 204) return undefined as T
  const text = await res.text()
  return (text ? JSON.parse(text) : undefined) as T
}

export async function selectRows<T = Record<string, unknown>>(table: string, query: string, sessionOverride?: CloudSession | null): Promise<T[]> {
  const session = sessionOverride === undefined ? await getValidSession() : sessionOverride
  if (!session) throw new Error('Sign in is required.')
  const res = await supabaseFetch(`/rest/v1/${encodeURIComponent(table)}?${query}`, { token: session.access_token })
  if (!res.ok) throw new Error(await readError(res))
  return (await res.json()) as T[]
}

// ---------------------------------------------------------------------------
// Memberships / entitlements
// ---------------------------------------------------------------------------
export type MembershipRow = {
  user_id: string
  tier: EntitlementTier
  source: string
  starts_at: string
  expires_at: string | null
  revoked_at: string | null
  updated_at: string
  device_limit?: number | null
}
export type ProfileRow = { id: string; email: string | null; display_name: string | null; primary_state: string; created_at?: string }

export function effectiveMembershipTier(membership: MembershipRow | null | undefined, nowMs = Date.now()): EntitlementTier {
  if (!membership || membership.revoked_at) return 'free'
  if (membership.tier === 'free') return 'free'
  if (membership.expires_at && Date.parse(membership.expires_at) <= nowMs) return 'free'
  return membership.tier
}

export async function getMyMembership(session: CloudSession): Promise<MembershipRow | null> {
  const rows = await selectRows<MembershipRow>('memberships', `user_id=eq.${encodeURIComponent(session.user.id)}&select=*&limit=1`, session)
  return rows[0] ?? null
}

/** Fetch and cache a signed, device-bound entitlement token from the Edge Function. */
export async function refreshEntitlementToken(session: CloudSession): Promise<EntitlementClaims | null> {
  const res = await supabaseFetch('/functions/v1/entitlement-token', {
    method: 'POST',
    token: session.access_token,
    body: JSON.stringify({ device_key: getDeviceKey(), device_label: getDeviceLabel() }),
  })
  if (!res.ok) {
    let body: { code?: string; message?: string; error?: string } = {}
    try { body = await res.json() } catch { /* ignore */ }
    const code = String(body.code || body.error || `http_${res.status}`)
    const message = String(body.message || body.error || 'Premium authorization could not be refreshed.')
    if (res.status === 403 || res.status === 400) {
      // Device limit reached, revoked device, missing device id or inactive Pro:
      // remove premium authorization from this installation and fall back to Free.
      storeRemove(ENTITLEMENT_TOKEN_KEY)
      storeRemove(ENTITLEMENT_CACHE_KEY)
      storeRemove(DEVICE_ID_KEY)
      storeSet(ENTITLEMENT_DENIAL_KEY, JSON.stringify({ code, message, at: Date.now() }))
    }
    const err = new Error(message) as Error & { code?: string; status?: number; activeDevices?: number | null; limit?: number | null }
    err.code = code; err.status = res.status
    if (typeof (body as { activeDevices?: unknown }).activeDevices === 'number') err.activeDevices = (body as { activeDevices: number }).activeDevices
    if (typeof (body as { limit?: unknown }).limit === 'number') err.limit = (body as { limit: number }).limit
    throw err
  }
  const data = await res.json() as { token?: string; entitlement?: EntitlementClaims }
  if (!data.token) return null
  const claims = data.entitlement ?? null
  if (claims && claims.tier !== 'free' && claims.did) storeSet(DEVICE_ID_KEY, claims.did)
  else if (claims && claims.tier === 'free') storeRemove(DEVICE_ID_KEY)
  storeSet(ENTITLEMENT_TOKEN_KEY, data.token)
  storeRemove(ENTITLEMENT_CACHE_KEY)
  storeRemove(ENTITLEMENT_DENIAL_KEY)
  return claims
}

/**
 * Verify the cached signed token offline. Only a token whose ES256 signature
 * matches the embedded public JWK, whose times are valid (using a monotonic
 * high-water clock to resist clock rollback), and whose device binding matches
 * this installation's registered device id can authorize premium features.
 */
export async function verifyCachedEntitlement(nowSeconds = Math.floor(Date.now() / 1000)): Promise<{ claims: EntitlementClaims | null; verified: boolean; expired: boolean; error?: string }> {
  const token = storeGet(ENTITLEMENT_TOKEN_KEY)
  if (!token) return { claims: null, verified: false, expired: false, error: 'no cached entitlement token' }
  const previous = Number(storeGet(ENTITLEMENT_MONOTONIC_KEY) || 0)
  const monotonicNow = Math.max(nowSeconds, Number.isFinite(previous) ? previous : 0)
  storeSet(ENTITLEMENT_MONOTONIC_KEY, String(monotonicNow))
  const res = await verifyEntitlementToken(token, parsePublicJwk(), monotonicNow, getRegisteredDeviceId())
  return { claims: res.claims ?? null, verified: res.valid, expired: !!res.expired, error: res.error }
}

export function parsePublicJwk(): JsonWebKey | null {
  if (!CLOUD_CONFIG.entitlementPublicJwkText) return null
  try {
    const parsed = JSON.parse(CLOUD_CONFIG.entitlementPublicJwkText)
    return parsed && typeof parsed === 'object' ? (parsed as JsonWebKey) : null
  } catch {
    return null
  }
}

function getStoredTokenForTest(): string | null {
  return storeGet(ENTITLEMENT_TOKEN_KEY)
}

/** Server-verified admin check. Returns false on any error or when cloud is unconfigured. */
export function getSessionAal(session: CloudSession | null | undefined): 'aal1' | 'aal2' {
  if (!session?.access_token) return 'aal1'
  try {
    const part = session.access_token.split('.')[1]
    if (!part) return 'aal1'
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
    const payload = JSON.parse(atob(b64)) as { aal?: string }
    return payload.aal === 'aal2' ? 'aal2' : 'aal1'
  } catch {
    return 'aal1'
  }
}

export type MfaFactor = {
  id: string
  friendly_name?: string | null
  factor_type?: string
  status?: string
  created_at?: string
  updated_at?: string
  last_challenged_at?: string | null
}

export class MfaError extends Error {
  code?: string
  status?: number
  constructor(message: string, code?: string, status?: number) {
    super(message)
    this.name = 'MfaError'
    this.code = code
    this.status = status
  }
}

async function readMfaError(res: Response): Promise<MfaError> {
  let body: Record<string, unknown> | null = null
  try { body = await res.json() as Record<string, unknown> } catch { /* ignore */ }
  const rawCode = String(body?.error_code || body?.code || '')
  const raw = String(body?.msg || body?.message || body?.error_description || body?.error || '')
  let code = rawCode
  let message = raw || `Authenticator request failed (${res.status}).`
  if (rawCode === 'mfa_factor_name_conflict' || /already exists/i.test(raw)) {
    code = 'mfa_factor_name_conflict'
    message = 'An unfinished or existing authenticator setup already uses this name. Restart MFA Setup to clear unfinished factors.'
  } else if (rawCode === 'mfa_factor_not_found' || /challenge.*not found/i.test(raw)) {
    if (/challenge/i.test(raw)) {
      code = 'mfa_challenge_not_found'
      message = 'The authenticator challenge expired or was replaced. A fresh challenge is needed; try entering the current code again.'
    } else {
      code = 'mfa_factor_missing'
      message = 'This authenticator setup is no longer available. Restart MFA Setup to generate a new QR code.'
    }
  } else if (rawCode === 'mfa_verification_failed' || /invalid totp code/i.test(raw)) {
    code = 'mfa_verification_failed'
    message = 'That 6-digit code was not accepted. Check the time on this device and enter the newest code from your authenticator app.'
  } else if (rawCode === 'mfa_challenge_expired' || /challenge.*expired/i.test(raw)) {
    code = 'mfa_challenge_not_found'
    message = 'The authenticator challenge expired. A fresh challenge is needed; try entering the current code again.'
  } else if (res.status === 429) {
    message = 'Too many authenticator attempts. Wait a moment and try again.'
  } else if (res.status === 401) {
    message = 'Your session expired. Reload CopHub and sign in again.'
  } else if (rawCode === 'too_many_enrolled_mfa_factors') {
    message = 'This account already has the maximum number of authenticator factors. Remove an unused factor before adding another.'
  }
  return new MfaError(message, code, res.status)
}

function parseMfaFactors(data: unknown): MfaFactor[] {
  const obj = data as { factors?: unknown; totp?: unknown; all?: unknown } | null
  const list = Array.isArray(obj?.factors) ? obj.factors
    : Array.isArray(obj?.all) ? obj.all
      : Array.isArray(obj?.totp) ? obj.totp
        : Array.isArray(data) ? data : []
  const factors: MfaFactor[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue
    const f = raw as Record<string, unknown>
    const id = typeof f.id === 'string' ? f.id : ''
    if (!id) continue
    const type = String(f.factor_type || f.type || 'totp')
    factors.push({
      id,
      friendly_name: typeof f.friendly_name === 'string' ? f.friendly_name : null,
      factor_type: type === 'totp' || type === 'phone' ? type : type,
      status: String(f.status || 'unverified'),
      created_at: typeof f.created_at === 'string' ? f.created_at : undefined,
      updated_at: typeof f.updated_at === 'string' ? f.updated_at : undefined,
      last_challenged_at: typeof f.last_challenged_at === 'string' ? f.last_challenged_at : null,
    })
  }
  return factors
}

/**
 * Supabase GoTrue exposes enrolled factors on GET /auth/v1/user (the bare
 * /auth/v1/factors endpoint only accepts POST enrollment and returns 405 for
 * GET), so read the authoritative factor list from the user record.
 */
export async function listMfaFactors(session: CloudSession): Promise<MfaFactor[]> {
  const res = await supabaseFetch('/auth/v1/user', { token: session.access_token })
  if (!res.ok) throw await readMfaError(res)
  const data = await res.json().catch(() => null)
  return parseMfaFactors(data)
}

/** Convert GoTrue's raw SVG qr_code string into a renderable data URL. */
export function normalizeMfaQrCode(qr: string): string {
  const value = (qr || '').trim()
  if (!value) return ''
  if (/^data:image\//i.test(value)) return value
  if (value.startsWith('<')) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value)}`
  return value
}

export async function enrollTotp(session: CloudSession, friendlyName = 'CopHub Admin'): Promise<{ factorId: string; qrCode: string; secret: string; uri?: string }> {
  const res = await supabaseFetch('/auth/v1/factors', {
    method: 'POST',
    token: session.access_token,
    body: JSON.stringify({ factor_type: 'totp', friendly_name: friendlyName }),
  })
  if (!res.ok) throw await readMfaError(res)
  const data = await res.json() as { id?: string; totp?: { qr_code?: string; secret?: string; uri?: string } }
  if (!data.id || !data.totp?.secret) throw new MfaError('Authenticator enrollment response was invalid. Restart MFA Setup and try again.', 'invalid_enrollment')
  return { factorId: data.id, qrCode: normalizeMfaQrCode(data.totp.qr_code || ''), secret: data.totp.secret, uri: data.totp.uri }
}

export async function challengeMfa(session: CloudSession, factorId: string): Promise<string> {
  if (!factorId) throw new MfaError('Authenticator factor is missing. Restart MFA Setup.', 'mfa_factor_missing')
  const res = await supabaseFetch(`/auth/v1/factors/${encodeURIComponent(factorId)}/challenge`, {
    method: 'POST',
    token: session.access_token,
    body: '{}',
  })
  if (!res.ok) throw await readMfaError(res)
  const data = await res.json() as { id?: string }
  if (!data.id) throw new MfaError('Authenticator challenge response was invalid. Try again.', 'invalid_challenge')
  return data.id
}

export async function verifyMfaCode(session: CloudSession, factorId: string, challengeId: string, code: string): Promise<CloudSession> {
  if (!factorId) throw new MfaError('Authenticator factor is missing. Restart MFA Setup.', 'mfa_factor_missing')
  if (!challengeId) throw new MfaError('Authenticator challenge is missing. Try again.', 'invalid_challenge')
  const res = await supabaseFetch(`/auth/v1/factors/${encodeURIComponent(factorId)}/verify`, {
    method: 'POST',
    token: session.access_token,
    body: JSON.stringify({ challenge_id: challengeId, code: code.replace(/\s+/g, '').trim() }),
  })
  if (!res.ok) throw await readMfaError(res)
  const data = await res.json().catch(() => null)
  const next = normalizeSession(data)
  if (!next) throw new MfaError('Authenticator verification did not return a valid session. Reload CopHub and try again.', 'invalid_session')
  saveSession(next)
  return next
}

/**
 * Always create a fresh challenge for the exact factor id and verify with it.
 * If the challenge was expired/replaced, request one fresh challenge and retry
 * the same code once. Invalid codes are not retried.
 */
export async function verifyMfaWithFreshChallenge(session: CloudSession, factorId: string, code: string): Promise<CloudSession> {
  const cleanCode = String(code || '').replace(/\s+/g, '')
  if (!/^\d{6}$/.test(cleanCode)) throw new MfaError('Enter the 6-digit code from your authenticator app.', 'invalid_code_input')
  let lastError: MfaError | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    let challengeId = ''
    try {
      challengeId = await challengeMfa(session, factorId)
    } catch (err) {
      lastError = err as MfaError
      if (attempt === 0 && lastError.code === 'mfa_challenge_not_found') continue
      throw err
    }
    try {
      return await verifyMfaCode(session, factorId, challengeId, cleanCode)
    } catch (err) {
      lastError = err as MfaError
      const challengeProblem = lastError.code === 'mfa_challenge_not_found' || lastError.status === 410
      if (attempt === 0 && challengeProblem) continue
      throw err
    }
  }
  throw lastError || new MfaError('Could not verify authenticator code. Try again.', 'mfa_verification_failed')
}

/** Delete a single unverified factor. Verified factors are never removed automatically. */
export async function removeUnverifiedMfaFactor(session: CloudSession, factorId: string): Promise<boolean> {
  const factors = await listMfaFactors(session)
  const target = factors.find((f) => f.id === factorId)
  if (!target) return false
  if (target.status === 'verified') {
    throw new MfaError('Verified authenticators cannot be removed automatically.', 'verified_factor_protected', 409)
  }
  const res = await supabaseFetch(`/auth/v1/factors/${encodeURIComponent(factorId)}`, {
    method: 'DELETE',
    token: session.access_token,
  })
  if (res.status === 404) return false
  if (!res.ok) throw await readMfaError(res)
  return true
}

/** Remove unfinished (unverified) factors owned by this account; never touches verified factors. */
export async function cleanupUnverifiedMfaFactors(session: CloudSession): Promise<{ removed: number; factors: MfaFactor[]; verifiedTotp: MfaFactor | null }> {
  const factors = await listMfaFactors(session)
  const verifiedTotp = factors.find((f) => f.status === 'verified' && (!f.factor_type || f.factor_type === 'totp')) ?? null
  const unverified = factors.filter((f) => f.status !== 'verified')
  let removed = 0
  for (const factor of unverified) {
    const res = await supabaseFetch(`/auth/v1/factors/${encodeURIComponent(factor.id)}`, { method: 'DELETE', token: session.access_token })
    if (res.status === 404) continue
    if (!res.ok) throw await readMfaError(res)
    removed++
  }
  const fresh = await listMfaFactors(session).catch(() => factors.filter((f) => !unverified.some((u) => u.id === f.id)))
  return { removed, factors: fresh, verifiedTotp: fresh.find((f) => f.status === 'verified' && (!f.factor_type || f.factor_type === 'totp')) ?? verifiedTotp }
}

/** Safely start a fresh TOTP enrollment: refuse if verified factor exists, clean unfinished factors, prevent duplicate names. */
export async function beginTotpEnrollment(session: CloudSession, friendlyName = 'CopHub Admin'): Promise<{ factorId: string; qrCode: string; secret: string; uri?: string }> {
  const initial = await cleanupUnverifiedMfaFactors(session)
  if (initial.verifiedTotp) {
    throw new MfaError('A verified authenticator is already enrolled for this account. Enter a code below to verify this session.', 'already_enrolled', 409)
  }
  try {
    return await enrollTotp(session, friendlyName)
  } catch (err) {
    const e = err as MfaError
    if (e.code !== 'mfa_factor_name_conflict') throw err
    // Another stale/unverified factor may have appeared or cleanup missed a race: refresh, remove unverified, retry once.
    const retryCleanup = await cleanupUnverifiedMfaFactors(session)
    if (retryCleanup.verifiedTotp) {
      throw new MfaError('A verified authenticator is already enrolled for this account. Enter a code below to verify this session.', 'already_enrolled', 409)
    }
    return await enrollTotp(session, friendlyName)
  }
}

export async function checkIsAdmin(sessionOverride?: CloudSession | null, force = false): Promise<boolean> {
  if (!isCloudConfigured()) return false
  const session = sessionOverride === undefined ? await getValidSession().catch(() => null) : sessionOverride
  if (!session) return false
  const now = Date.now()
  // Server-verified admin status is reused for a short window for the same
  // access token; ordinary navigation/visibility changes must not issue an
  // is_admin RPC every time. A different token or expiry triggers a new check.
  if (!force && adminCheckCache && adminCheckCache.token === session.access_token && now - adminCheckCache.at < ADMIN_CHECK_TTL_MS) return adminCheckCache.result
  try {
    const result = await callRpc<boolean>('is_admin', {}, session)
    const ok = result === true
    adminCheckCache = { token: session.access_token, result: ok, at: Date.now() }
    return ok
  } catch {
    return !force && adminCheckCache && adminCheckCache.token === session.access_token && now - adminCheckCache.at < ADMIN_CHECK_TTL_MS ? adminCheckCache.result : false
  }
}

export class InvitationRedeemError extends Error {
  code: string
  documentKey?: string
  constructor(message: string, code: string, documentKey?: string) {
    super(message)
    this.name = 'InvitationRedeemError'
    this.code = code
    this.documentKey = documentKey
  }
}

export async function redeemInvitation(token: string): Promise<{ tier: EntitlementTier; stateId: string; expiresAt: string | null; indefinite: boolean; invitationId?: string; departmentProfileIncluded?: boolean; departmentProfileName?: string | null }> {
  const result = await callRpc<{ tier: EntitlementTier; stateId: string; expiresAt: string | null; indefinite: boolean; invitationId?: string; departmentProfileIncluded?: boolean; departmentProfileName?: string | null; error?: string; message?: string; documentKey?: string }>('redeem_invitation', { p_token: token.trim() })
  if (result?.error) throw new InvitationRedeemError(result.message || 'Invitation could not be redeemed.', result.error, result.documentKey)
  const session = await getValidSession()
  if (session) await refreshEntitlementToken(session).catch(() => null)
  return result
}

// ---------------------------------------------------------------------------
// Legal acceptance RPCs (server validates active document version/hash/time)
// ---------------------------------------------------------------------------
export type LegalAcceptanceRpcRow = {
  document_key: string
  document_version: string
  content_hash: string
  acceptance_type: 'acceptance' | 'acknowledgment' | 'separate_checkout_consent_future'
  app_environment: 'beta' | 'production'
  interface_version: string
  accepted_at: string
  server_verified?: boolean
}

export async function fetchMyLegalAcceptances(sessionOverride?: CloudSession | null): Promise<LegalAcceptanceRpcRow[]> {
  const res = await callRpc<{ acceptances?: LegalAcceptanceRpcRow[] } | LegalAcceptanceRpcRow[]>('legal_my_acceptances', {}, sessionOverride)
  if (Array.isArray(res)) return res
  return Array.isArray(res?.acceptances) ? res.acceptances : []
}

export async function recordLegalAcceptances(
  entries: Array<{ document_key: string; document_version: string; content_hash: string }>,
  interfaceVersion = 'legal-ui-v1',
  sessionOverride?: CloudSession | null,
): Promise<LegalAcceptanceRpcRow[]> {
  const res = await callRpc<{ acceptances?: LegalAcceptanceRpcRow[] }>('record_legal_acceptances', {
    p_entries: entries,
    p_interface_version: interfaceVersion,
    p_environment: APP_ENV === 'beta' ? 'beta' : 'production',
  }, sessionOverride)
  return Array.isArray(res?.acceptances) ? res.acceptances : []
}

// ---------------------------------------------------------------------------
// Admin RPCs (authorization is enforced server-side in every function/RLS)
// ---------------------------------------------------------------------------
export type AdminLegalDocumentRow = {
  id: string
  document_key: string
  version: string
  title: string
  short_title: string
  slug: string
  content_md: string
  content_hash: string
  status: 'draft' | 'approved' | 'scheduled' | 'published' | 'superseded'
  approval_status: 'pending_owner_and_attorney_review' | 'approved_for_publication' | 'rejected' | 'superseded'
  effective_date: string | null
  requires_acceptance: boolean
  acceptance_type: 'acceptance' | 'acknowledgment' | 'separate_checkout_consent_future'
  required_contexts: string[]
  audience: string[]
  public_page: boolean
  footer_order: number | null
  change_summary: string | null
  created_at: string
  updated_at: string
  approved_at: string | null
  approved_by: string | null
  published_at: string | null
  published_by: string | null
  superseded_at: string | null
  effective_now: boolean
  is_current_version: boolean
}

export type AdminLegalCompliance = {
  documents: AdminLegalDocumentRow[]
  active_documents: Array<{
    document_key: string; version: string; short_title: string; effective_date: string; content_hash: string
    requires_acceptance: boolean; acceptance_type: string; required_contexts: string[]
  }>
  acceptance_counts: Array<{
    document_key: string; document_version: string; content_hash: string; acceptance_type: string
    accepted_users: number; last_accepted_at: string
  }>
  users_requiring_renewal: Array<{ user_id: string; email: string | null; missing_document_keys: string[] }>
  publication_events: Array<{
    id: number; document_key: string; document_version: string; content_hash: string; action: string
    effective_date: string | null; actor_id: string | null; note: string | null; created_at: string
  }>
  registered_users: number
  users_with_any_acceptance: number
  pending_owner_approvals: number
  current_date: string
  server_time: string
}

export async function adminLegalCompliance(session: CloudSession | null): Promise<AdminLegalCompliance> {
  return callRpc<AdminLegalCompliance>('admin_legal_compliance', {}, session)
}

export async function adminApproveLegalDocument(session: CloudSession | null, versionId: string, note?: string): Promise<{ id: string; document_key: string; version: string; status: string; approval_status: string }> {
  return callRpc('admin_approve_legal_document', { p_version_id: versionId, p_note: note || null }, session)
}

export async function adminPublishLegalDocument(session: CloudSession | null, versionId: string, effectiveDate: string, note?: string): Promise<{ id: string; document_key: string; version: string; status: string; effective_date: string }> {
  return callRpc('admin_publish_legal_document', { p_version_id: versionId, p_effective_date: effectiveDate, p_note: note || null }, session)
}

export type BetaRequestCounts = {
  pending: number; approved: number; declined: number; invitationSent: number; emailFailed: number; all: number
  retention?: { declined_days?: number; abandoned_pending_days?: number }
}
export type BetaInvitationRequestRow = {
  department_profile_included?: boolean
  department_profile_name?: string | null
  department_profile_status?: string | null
  department_profile_installed_at?: string | null
  id: string
  applicant_name: string
  email: string
  agency: string
  state: string
  position: string | null
  reason: string | null
  submitted_at: string
  status: 'pending' | 'approved' | 'declined' | 'invitation_sent' | 'redeemed'
  reviewed_at: string | null
  reviewed_by: string | null
  reviewed_by_email: string | null
  admin_notes: string | null
  invitation_id: string | null
  invitation_status: 'pending' | 'redeemed' | 'revoked' | 'expired' | null
  invitation_access_kind: 'beta' | 'complimentary' | null
  invitation_access_days: number | null
  invitation_redemption_expires_at: string | null
  invitation_redeemed_at: string | null
  invitation_revoked_at?: string | null
  invitation_recipient_email?: string | null
  email_delivery_status: 'not_sent' | 'sending' | 'provider_accepted' | 'failed'
  email_provider_id: string | null
  email_delivery_error: string | null
  email_attempted_at: string | null
  email_provider_accepted_at: string | null
  email_attempt_count: number
  email_delivery_confirmed: boolean
}
export type BetaRequestEvent = { id: number; action: string; actor_id: string | null; actor_email: string | null; metadata: Record<string, unknown>; created_at: string }
export type BetaRequestListResult = {
  requests: BetaInvitationRequestRow[]
  pendingCount: number; approvedCount: number; declinedCount: number; allCount: number
  retention?: { declined_days?: number; abandoned_pending_days?: number }
}
export type BetaRequestDetail = { request: BetaInvitationRequestRow; events: BetaRequestEvent[]; retention?: { declined_days?: number; abandoned_pending_days?: number } }

export async function adminBetaRequestCounts(session: CloudSession | null): Promise<BetaRequestCounts> {
  return callRpc<BetaRequestCounts>('admin_beta_request_counts', {}, session)
}
export async function adminListBetaRequests(session: CloudSession | null, status: 'pending' | 'approved' | 'declined' | 'all' = 'pending', search = ''): Promise<BetaRequestListResult> {
  return callRpc<BetaRequestListResult>('admin_list_beta_requests', { p_status: status === 'all' ? null : status, p_search: search.trim() || null }, session)
}
export async function adminGetBetaRequest(session: CloudSession | null, id: string): Promise<BetaRequestDetail> {
  return callRpc<BetaRequestDetail>('admin_get_beta_request', { p_id: id }, session)
}
export async function adminUpdateBetaRequestNotes(session: CloudSession | null, id: string, notes: string): Promise<{ id: string; admin_notes: string | null }> {
  return callRpc('admin_update_beta_request_notes', { p_id: id, p_notes: notes || null }, session)
}
export async function adminDeclineBetaRequest(session: CloudSession | null, id: string, notes?: string): Promise<{ id: string; status: string; alreadyDeclined?: boolean }> {
  return callRpc('admin_decline_beta_request', { p_id: id, p_notes: notes || null }, session)
}
export type BetaRequestAdminActionResult = {
  ok: boolean; alreadyApproved?: boolean; request_id: string; status?: string
  email_status?: 'not_sent' | 'sending' | 'provider_accepted' | 'failed' | string
  email_provider_id?: string | null; error?: string | null
}
export async function callBetaRequestAdminAction<T = BetaRequestAdminActionResult>(session: CloudSession | null, body: Record<string, unknown>): Promise<T> {
  if (!session) throw new Error('Administrator sign-in required.')
  if (!CLOUD_CONFIG.supabaseUrl) throw new Error('Backend is not configured on this build.')
  const res = await fetch(`${CLOUD_CONFIG.supabaseUrl}/functions/v1/beta-request`, {
    method: 'POST',
    headers: { apikey: CLOUD_CONFIG.supabaseAnonKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await res.text(); let data: Record<string, unknown> | null = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok) throw new Error(String(data?.message || data?.error || `Request failed (${res.status})`))
  if (!data?.ok) throw new Error(String(data?.message || data?.error || 'Beta request action failed.'))
  return data as T
}

export type InvitationEmailDeliveryStatus = 'not_sent' | 'sending' | 'provider_accepted' | 'delivered' | 'delivery_delayed' | 'bounced' | 'failed' | 'unknown'
export type InvitationEmailDeliveryInfo = {
  status: InvitationEmailDeliveryStatus | string
  accepted: boolean
  providerMessageId: string | null
  providerAcceptedAt: string | null
  error: string | null
  confirmed: boolean
  ambiguous: boolean
}
export type CreatedInvitationResult = {
  ok: boolean
  alreadyExists?: boolean
  id: string
  token?: string
  recipientName?: string | null
  recipientEmail?: string | null
  agencyName?: string | null
  accessKind: 'beta' | 'complimentary'
  accessDays: number | null
  redemptionExpiresAt?: string
  notes?: string | null
  departmentProfileIncluded?: boolean
  departmentProfileName?: string | null
  emailAttemptCount?: number
  emailDeliveryStatus?: string
  invitation?: {
    id: string; recipientName?: string | null; recipientEmail?: string | null; agencyName?: string | null
    accessKind: 'beta' | 'complimentary'; accessDays: number | null; redemptionExpiresAt?: string | null; notes?: string | null
    departmentProfileIncluded?: boolean; departmentProfileName?: string | null; emailAttemptCount?: number
  }
  emailDelivery?: InvitationEmailDeliveryInfo
  error?: string | null
}
export type InvitationRow = {
  department_profile_included?: boolean
  department_profile_name?: string | null
  department_profile_status?: string | null
  department_profile_installed_at?: string | null
  email_delivery_status?: InvitationEmailDeliveryStatus
  email_provider_id?: string | null
  email_last_attempt_at?: string | null
  email_provider_accepted_at?: string | null
  email_delivered_at?: string | null
  email_delivery_delayed_at?: string | null
  email_bounced_at?: string | null
  email_failed_at?: string | null
  email_last_event_at?: string | null
  email_last_event_type?: string | null
  email_delivery_error?: string | null
  email_attempt_count?: number
  email_delivery_confirmed?: boolean
  id: string
  recipient_name: string | null
  recipient_email: string | null
  agency_name: string | null
  state_id: string
  access_kind: 'beta' | 'complimentary'
  access_days: number | null
  redemption_expires_at: string
  status: 'pending' | 'redeemed' | 'revoked' | 'expired'
  created_by?: string | null
  created_at: string
  redeemed_at: string | null
  redeemed_by: string | null
  redeemed_by_email?: string | null
  redeemed_by_name?: string | null
  membership_expires_at: string | null
  revoked_at: string | null
  notes: string | null
}

export type AdminDeviceRow = {
  id: string
  user_id: string
  email: string | null
  label: string
  created_at: string
  last_seen_at: string
  revoked_at: string | null
  device_limit: number
}
export type SecurityEventRow = {
  id: number
  user_id: string | null
  email: string | null
  kind: string
  detail: Record<string, unknown>
  created_at: string
}
export type MyDevice = { id: string; label: string; created_at: string; last_seen_at: string }

export type AdminStats = {
  registeredUsers: number
  activeBetaTesters: number
  pendingInvitations: number
  expiredBeta: number
  temporaryComplimentary: number
  indefiniteComplimentary: number
  freeRegisteredUsers: number
  activePro: number
  activeFree?: number
  expiredMemberships?: number
  revokedMemberships?: number
  expiredInvitations?: number
  revokedInvitations?: number
  totalDevices?: number
  securityFlagCount?: number
  usersByState: Record<string, number>
  operationalStates: string[]
  totalInvitations: number
  redeemedInvitations: number
  serverTime: string
}

export async function adminStats(session: CloudSession | null): Promise<AdminStats> {
  return callRpc<AdminStats>('admin_stats', {}, session)
}
export async function adminListInvitations(session: CloudSession | null): Promise<InvitationRow[]> {
  return callRpc<InvitationRow[]>('admin_list_invitations', {}, session)
}
export async function adminListDevices(session: CloudSession | null): Promise<AdminDeviceRow[]> {
  return callRpc<AdminDeviceRow[]>('admin_list_devices', {}, session)
}
export async function adminRemoveDevice(session: CloudSession | null, deviceId: string): Promise<{ removed: boolean; deviceId: string }> {
  return callRpc('admin_remove_device', { p_device_id: deviceId }, session)
}
export async function adminSetDeviceLimit(session: CloudSession | null, userId: string, limit: number | null): Promise<{ userId: string; deviceLimit: number | null; effectiveLimit: number }> {
  return callRpc('admin_set_device_limit', { p_user: userId, p_limit: limit }, session)
}
export async function adminSecurityEvents(session: CloudSession | null, limit = 100): Promise<SecurityEventRow[]> {
  return callRpc<SecurityEventRow[]>('admin_security_events', { p_limit: limit }, session)
}
export async function listMyDevices(session: CloudSession): Promise<{ devices: MyDevice[]; limit: number; activeDevices: number }> {
  return callRpc('list_my_devices', {}, session)
}
export async function removeMyDevice(session: CloudSession, deviceId: string): Promise<{ removed: boolean; activeDevices: number; limit: number }> {
  return callRpc('remove_my_device', { p_device_id: deviceId }, session)
}
export async function renameMyDevice(session: CloudSession, deviceId: string, label: string): Promise<{ id: string; label: string }> {
  return callRpc('rename_my_device', { p_device_id: deviceId, p_label: label }, session)
}
export async function adminListMemberships(session: CloudSession | null): Promise<MembershipRow[]> {
  return selectRows<MembershipRow>('memberships', 'select=*&order=updated_at.desc&limit=500', session)
}
export async function adminListProfiles(session: CloudSession | null): Promise<ProfileRow[]> {
  return selectRows<ProfileRow>('profiles', 'select=*&order=created_at.desc&limit=500', session)
}
export async function adminAuditLog(session: CloudSession | null): Promise<Array<{ id: number; actor_id: string | null; action: string; target_type: string | null; target_id: string | null; metadata: Record<string, unknown>; created_at: string }>> {
  return selectRows('audit_log', 'select=*&order=created_at.desc&limit=100', session)
}
export async function adminListStates(session: CloudSession | null): Promise<Array<{ state_id: string; availability: string; enabled: boolean; legal_database_version: string | null; notes: string | null }>> {
  return selectRows('state_settings', 'select=*&order=state_id.asc', session)
}
export type CreateInvitationInput = {
  idempotencyKey?: string
  includeDepartmentProfile?: boolean
  profileSnapshot?: unknown
  recipientName?: string
  recipientEmail: string
  agencyName?: string
  stateId?: string
  accessKind: 'beta' | 'complimentary'
  accessDays?: number | null
  redemptionDays?: number
  notes?: string
}
export async function adminCreateInvitation(session: CloudSession | null, input: CreateInvitationInput): Promise<CreatedInvitationResult> {
  const idempotencyKey = input.idempotencyKey || (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16) }))
  return callBetaRequestAdminAction<CreatedInvitationResult>(session, {
    action: 'admin_create_invitation',
    idempotency_key: idempotencyKey,
    include_department_profile: input.includeDepartmentProfile === true,
    ...(input.includeDepartmentProfile ? { profile_snapshot: input.profileSnapshot } : {}),
    recipient_name: input.recipientName ?? null,
    recipient_email: input.recipientEmail,
    agency_name: input.agencyName ?? null,
    state_id: input.stateId ?? 'ks',
    access_kind: input.accessKind,
    access_days: input.accessKind === 'beta' ? (input.accessDays ?? 60) : null,
    redemption_days: input.redemptionDays ?? 14,
    notes: input.notes ?? null,
  })
}
export async function adminSendInvitation(session: CloudSession | null, invitationId: string, redemptionDays = 14): Promise<CreatedInvitationResult> {
  return callBetaRequestAdminAction<CreatedInvitationResult>(session, {
    action: 'admin_send_invitation', invitation_id: invitationId, redemption_days: redemptionDays,
  })
}
export async function adminRegenerateInvitation(session: CloudSession | null, id: string): Promise<{ id: string; token: string; redemptionExpiresAt: string }> {
  return callRpc('admin_regenerate_invitation', { p_id: id }, session)
}
export async function adminRevokeInvitation(session: CloudSession | null, id: string): Promise<void> {
  await callRpc('admin_revoke_invitation', { p_id: id }, session)
}
export async function adminDeleteInvitation(session: CloudSession | null, id: string): Promise<{ id: string; deleted: boolean; alreadyDeleted?: boolean }> {
  return callRpc('admin_delete_invitation', { p_id: id }, session)
}
export async function adminDeleteAllRevokedInvitations(session: CloudSession | null): Promise<{ deletedCount: number }> {
  return callRpc('admin_delete_revoked_invitations', {}, session)
}
export async function adminSetMembership(session: CloudSession | null, userId: string, tier: EntitlementTier, days: number | null): Promise<MembershipRow> {
  return callRpc('admin_set_membership', { p_user: userId, p_tier: tier, p_days: days }, session)
}
export async function adminExtendMembership(session: CloudSession | null, userId: string, days: number): Promise<MembershipRow> {
  return callRpc('admin_extend_membership', { p_user: userId, p_days: days }, session)
}
export async function adminRevokeMembership(session: CloudSession | null, userId: string): Promise<MembershipRow> {
  return callRpc('admin_revoke_membership', { p_user: userId }, session)
}
export async function adminSetState(session: CloudSession | null, stateId: string, enabled: boolean, availability?: string, version?: string, notes?: string): Promise<unknown> {
  return callRpc('admin_set_state', { p_state_id: stateId, p_enabled: enabled, p_availability: availability ?? null, p_legal_database_version: version ?? null, p_notes: notes ?? null }, session)
}

// ---------------------------------------------------------------------------
// Invitation department-profile provisioning (recipient-authenticated Edge actions)
// ---------------------------------------------------------------------------
export class DepartmentProvisioningError extends Error {
  code: string
  status: number
  constructor(message: string, code: string, status: number) {
    super(message); this.name = 'DepartmentProvisioningError'; this.code = code; this.status = status
  }
}
async function callBetaRequestProvisioning<T>(session: CloudSession | null, body: Record<string, unknown>): Promise<T> {
  if (!session) throw new DepartmentProvisioningError('Sign in to retrieve your department profile.', 'authentication_required', 401)
  if (!CLOUD_CONFIG.supabaseUrl) throw new DepartmentProvisioningError('Backend is not configured on this build.', 'unconfigured', 0)
  let res: Response
  try {
    res = await fetch(`${CLOUD_CONFIG.supabaseUrl}/functions/v1/beta-request`, {
      method: 'POST',
      headers: { apikey: CLOUD_CONFIG.supabaseAnonKey, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new DepartmentProvisioningError('Could not reach CopHub. Check your connection and retry — your membership and local data are unchanged.', 'network_error', 0)
  }
  const text = await res.text(); let data: Record<string, unknown> | null = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!res.ok || !data?.ok) {
    const code = String(data?.error || `http_${res.status}`)
    const message = String(data?.message || data?.error || `Department profile request failed (${res.status}).`)
    throw new DepartmentProvisioningError(message, code, res.status)
  }
  return data as T
}
export type DepartmentProvisioningFetchResult = {
  ok: true; invitation_id: string; department_name: string; snapshot: unknown | null; already_installed: boolean; status: string; payload_expires_at: string | null
}
export async function fetchDepartmentProvisioning(session: CloudSession | null, invitationId: string): Promise<DepartmentProvisioningFetchResult> {
  return callBetaRequestProvisioning<DepartmentProvisioningFetchResult>(session, { action: 'profile_get', invitation_id: invitationId })
}
export async function ackDepartmentProvisioning(session: CloudSession | null, invitationId: string, outcome: 'installed' | 'skipped_existing' | 'failed', errorMessage?: string): Promise<{ ok: true; status: string; already_installed?: boolean }> {
  return callBetaRequestProvisioning(session, { action: 'profile_ack', invitation_id: invitationId, outcome, ...(outcome === 'failed' ? { error: errorMessage || 'Installation failed on this device.' } : {}) })
}

// ---------------------------------------------------------------------------
// Online-only Pill Photograph policy (server-verified admin controls)
// ---------------------------------------------------------------------------
export type PillPhotoProviderFlags = { wikimedia_nlm: boolean }
export type PillPhotoExtraProviderFlags = { github_nlm_pillbox?: boolean }
export type PillPhotoAdminConfig = {
  schema: number
  enabled: boolean
  providers: PillPhotoProviderFlags
  providersExt?: PillPhotoExtraProviderFlags
  disabledPhotoIds: string[]
  updatedAt?: string | null
  updatedBy?: string | null
  reason?: string
  approvedProviders?: string[]
  excludedProviders?: string[]
}

/** Public sanitized flags for standard users (anon + authenticated). Fails closed in caller. */
export async function pillPhotoPublicConfig(signal?: AbortSignal): Promise<unknown> {
  if (!isCloudConfigured()) throw new Error('Online account service is not configured on this build.')
  const res = await supabaseFetch('/rest/v1/rpc/pill_photo_public_config', { method: 'POST', token: null, body: JSON.stringify({}), signal })
  if (!res.ok) throw new Error(await readError(res))
  const text = await res.text()
  return text ? JSON.parse(text) : null
}

export async function adminGetPillPhotoConfig(session: CloudSession | null): Promise<PillPhotoAdminConfig> {
  return callRpc<PillPhotoAdminConfig>('admin_get_pill_photo_config', {}, session)
}

export async function adminSetPillPhotoConfig(
  session: CloudSession | null,
  input: { enabled: boolean; providers: Record<string, boolean>; disabledPhotoIds: string[]; reason?: string },
): Promise<PillPhotoAdminConfig> {
  return callRpc<PillPhotoAdminConfig>('admin_set_pill_photo_config', {
    p_enabled: input.enabled,
    p_providers: input.providers,
    p_disabled_photo_ids: input.disabledPhotoIds,
    p_reason: input.reason || null,
  }, session)
}

export type PillPhotoGapReason = 'missing_photograph' | 'broken_link' | 'disabled_provider' | 'licensing_restriction' | 'failed_association' | 'other'
export type PillPhotoGapStatus = 'open' | 'investigating' | 'resolved' | 'dismissed'
export type PillPhotoGapReport = {
  id: string
  created_at: string
  created_by: string
  product_ndc: string
  appearance_key: string
  medication_name: string
  labeler_name: string
  imprint: string
  colors: string
  shapes: string
  size_mm: number | null
  score_value: number | null
  dosage_form: string
  reason_code: PillPhotoGapReason
  notes: string
  status: PillPhotoGapStatus
  resolution_note: string
  resolved_photo_id: string | null
  updated_at: string
  updated_by: string | null
}
export type PillPhotoGapInput = {
  productNdc: string; appearanceKey?: string; medicationName?: string; labelerName?: string
  imprint?: string; colors?: string; shapes?: string; sizeMm?: number | null; scoreValue?: number | null
  dosageForm?: string; reasonCode: PillPhotoGapReason; notes?: string
}
export async function adminReportPillPhotoGap(session: CloudSession | null, input: PillPhotoGapInput): Promise<PillPhotoGapReport> {
  return callRpc<PillPhotoGapReport>('admin_report_pill_photo_gap', { p_payload: input }, session)
}
export async function adminListPillPhotoGaps(session: CloudSession | null, status: string = 'open', search = '', limit = 500): Promise<PillPhotoGapReport[]> {
  const res = await callRpc<PillPhotoGapReport[] | null>('admin_list_pill_photo_gaps', {
    p_status: status === 'all' ? null : status.trim() || null,
    p_search: search.trim() || null,
    p_limit: limit,
  }, session)
  return Array.isArray(res) ? res : []
}
export async function adminUpdatePillPhotoGap(session: CloudSession | null, id: string, status: PillPhotoGapStatus, resolutionNote = '', resolvedPhotoId = ''): Promise<PillPhotoGapReport> {
  return callRpc<PillPhotoGapReport>('admin_update_pill_photo_gap', {
    p_id: id, p_status: status, p_resolution_note: resolutionNote || null, p_resolved_photo_id: resolvedPhotoId || null,
  }, session)
}

// Test-only accessor for cached token presence.
export const __cloudTest = { getStoredTokenForTest, normalizeSession }
