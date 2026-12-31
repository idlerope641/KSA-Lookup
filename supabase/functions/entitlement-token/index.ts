// Supabase Edge Function: entitlement-token
// Returns a short-lived ECDSA P-256 signed entitlement for the authenticated
// user. Premium tokens are bound to a registered device (max 3 by default,
// configurable per user by admins); the device registration RPC is atomic and
// server-side. Private signing JWK stays in Supabase secrets.
import { createClient } from 'npm:@supabase/supabase-js@2'

const encoder = new TextEncoder()
function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
function b64urlText(text: string): string { return b64url(encoder.encode(text)) }

function allowedOrigin(req: Request): string {
  const fallback = Deno.env.get('ALLOWED_ORIGIN') ?? 'https://beta.cophub.app'
  const origin = req.headers.get('Origin') || ''
  if (origin === 'https://beta.cophub.app' || origin === 'https://cophub-beta.pages.dev' || /^https:\/\/[a-z0-9-]+\.cophub-beta\.pages\.dev$/.test(origin)) return origin
  return fallback
}
function corsHeadersFor(req: Request) {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

const jsonResponse = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeadersFor(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeadersFor(req) })
  if (req.method !== 'POST') return jsonResponse(req, 405, { error: 'method not allowed' })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return jsonResponse(req, 401, { error: 'authentication required' })
  let requestBody: Record<string, unknown> = {}
  try { requestBody = await req.json() } catch { /* empty body is fine for legacy callers */ }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) return jsonResponse(req, 401, { error: 'invalid session' })
  const user = userData.user
  const { data: profile } = await supabase.from('profiles').select('primary_state').eq('id', user.id).maybeSingle()
  const { data: membership } = await supabase.from('memberships').select('tier, expires_at, revoked_at').eq('user_id', user.id).maybeSingle()

  const now = Math.floor(Date.now() / 1000)
  let tier: 'free' | 'beta' | 'pro' | 'complimentary' = 'free'
  let expiresAt: number | null = null
  if (membership && !membership.revoked_at && membership.tier !== 'free') {
    const memberExp = membership.expires_at ? Math.floor(Date.parse(membership.expires_at) / 1000) : null
    if (memberExp === null || memberExp > now) {
      tier = membership.tier
      expiresAt = memberExp
    }
  }

  let deviceId: string | null = null
  if (tier !== 'free') {
    const deviceKey = typeof requestBody.device_key === 'string' ? requestBody.device_key.trim() : ''
    if (deviceKey.length < 16 || deviceKey.length > 512) {
      return jsonResponse(req, 400, { error: 'device_required', code: 'device_required', message: 'This device could not be identified for premium authorization.' })
    }
    const label = typeof requestBody.device_label === 'string' ? requestBody.device_label.trim().slice(0, 60) || 'Device' : 'Device'
    const { data: reg, error: regError } = await supabase.rpc('register_device', { p_device_key: deviceKey, p_label: label })
    if (regError) {
      console.error('register_device failed', regError.message)
      return jsonResponse(req, 500, { error: 'device_registration_failed', code: 'device_registration_failed', message: 'Device authorization could not be verified. Try again when online.' })
    }
    const result = reg as { allowed?: boolean; reason?: string; deviceId?: string; limit?: number; activeDevices?: number } | null
    if (!result?.allowed) {
      const reason = result?.reason || 'device_denied'
      const message = reason === 'device_limit_reached'
        ? `Device limit reached (${result?.activeDevices ?? '?'} of ${result?.limit ?? '?'}). Remove an old device in Settings → Account and Access → My Devices.`
        : reason === 'device_revoked'
          ? 'This device was removed from your account. Use a registered device or ask an administrator.'
          : reason === 'not_pro'
            ? 'CopHub Pro is not active for this account.'
            : 'Premium device authorization is not available for this device.'
      return jsonResponse(req, 403, { error: reason, code: reason, message, limit: result?.limit ?? null, activeDevices: result?.activeDevices ?? null })
    }
    deviceId = typeof result.deviceId === 'string' ? result.deviceId : null
  }

  // Offline tokens are capped at 7 days or the remaining membership, whichever is shorter.
  const tokenExp = tier === 'free' ? now + 3600 : expiresAt !== null ? Math.min(expiresAt, now + 7 * 86400) : now + 7 * 86400
  const payload = {
    sub: user.id,
    email: user.email ?? null,
    tier,
    stateId: profile?.primary_state ?? 'ks',
    membershipExpiresAt: expiresAt,
    did: deviceId,
    iat: now,
    exp: tokenExp,
    iss: 'cophub',
  }
  const signingJwk = JSON.parse(Deno.env.get('ENTITLEMENT_SIGNING_JWK') ?? 'null')
  if (!signingJwk) return jsonResponse(req, 503, { error: 'entitlement signing key is not configured' })
  const key = await crypto.subtle.importKey('jwk', signingJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const signingInput = `${b64urlText(JSON.stringify({ alg: 'ES256', typ: 'JWT' }))}.${b64urlText(JSON.stringify(payload))}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(signingInput))
  const token = `${signingInput}.${b64url(new Uint8Array(signature))}`
  return jsonResponse(req, 200, { token, entitlement: payload })
})
