// Supabase Edge Function: entitlement-token
// Returns a short-lived ECDSA P-256 signed entitlement for the authenticated
// user, used for offline premium authorization. The private signing JWK is a
// Supabase secret (ENTITLEMENT_SIGNING_JWK) and never reaches the browser.
// The matching public JWK is embedded at build time as
// NEXT_PUBLIC_ENTITLEMENT_PUBLIC_JWK.
import { createClient } from 'npm:@supabase/supabase-js@2'

const encoder = new TextEncoder()

function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}
function b64urlText(text: string): string {
  return b64url(encoder.encode(text))
}

// Allow both official beta origins and Cloudflare Pages preview deployments of
// cophub-beta (Home Screen apps may have been installed from pages.dev).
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

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'method not allowed' }), { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return new Response(JSON.stringify({ error: 'authentication required' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userError } = await supabase.auth.getUser()
  if (userError || !userData.user) {
    return new Response(JSON.stringify({ error: 'invalid session' }), { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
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
  // Indefinite/free entitlements use a bounded verification window: the client
  // must refresh online before the token expires (7 days). Temporary access
  // tokens expire exactly at the membership expiration, never later.
  const tokenExp = tier === 'free' ? now + 3600 : expiresAt !== null ? Math.min(expiresAt, now + 7 * 86400) : now + 7 * 86400

  const payload = {
    sub: user.id,
    email: user.email ?? null,
    tier,
    stateId: profile?.primary_state ?? 'ks',
    membershipExpiresAt: expiresAt,
    iat: now,
    exp: tokenExp,
    iss: 'cophub',
  }
  const signingJwk = JSON.parse(Deno.env.get('ENTITLEMENT_SIGNING_JWK') ?? 'null')
  if (!signingJwk) {
    return new Response(JSON.stringify({ error: 'entitlement signing key is not configured' }), { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
  const key = await crypto.subtle.importKey('jwk', signingJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const signingInput = `${b64urlText(JSON.stringify({ alg: 'ES256', typ: 'JWT' }))}.${b64urlText(JSON.stringify(payload))}`
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(signingInput))
  const token = `${signingInput}.${b64url(new Uint8Array(signature))}`

  return new Response(JSON.stringify({ token, entitlement: payload }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
})
