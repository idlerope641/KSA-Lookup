// Supabase Edge Function: device-link
// Links another browser / iPhone Home Screen app to the same CopHub account
// without sending an email. A signed-in device creates a short-lived one-time
// code; the other app redeems it and receives a single-use Supabase Auth
// magic-link token hash, which it verifies locally via /auth/v1/verify.
// Codes are random (8 chars from a 32-char alphabet), stored only as SHA-256
// hashes, expire after 10 minutes, and are consumed atomically on first use.

// Allow both official beta origins and Cloudflare Pages preview deployments of
// cophub-beta. The previous single-origin CORS header broke requests from a
// Home Screen app installed from cophub-beta.pages.dev.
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

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const serviceHeaders = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_TTL_MS = 10 * 60 * 1000

function makeCode(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  let out = ''
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length]
  return out
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req)
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'method not allowed' })

  let body: Record<string, unknown> = {}
  try { body = await req.json() } catch { return json(400, { error: 'invalid request body' }) }
  const action = String(body.action || '')

  if (action === 'create') {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json(401, { error: 'authentication required' })
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: authHeader } })
    if (!userRes.ok) return json(401, { error: 'invalid session' })
    const user = await userRes.json().catch(() => null) as { id?: string } | null
    if (!user?.id) return json(401, { error: 'invalid session' })

    // One active code per user; also prune expired codes opportunistically.
    const nowIso = new Date().toISOString()
    await fetch(`${SUPABASE_URL}/rest/v1/device_link_codes?user_id=eq.${encodeURIComponent(user.id)}`, { method: 'DELETE', headers: serviceHeaders }).catch(() => null)
    await fetch(`${SUPABASE_URL}/rest/v1/device_link_codes?expires_at=lt.${encodeURIComponent(nowIso)}`, { method: 'DELETE', headers: serviceHeaders }).catch(() => null)

    const code = makeCode()
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString()
    const insert = await fetch(`${SUPABASE_URL}/rest/v1/device_link_codes`, {
      method: 'POST',
      headers: { ...serviceHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify({ code_hash: await sha256Hex(code), user_id: user.id, expires_at: expiresAt }),
    })
    if (!insert.ok) return json(500, { error: 'could not create linking code' })
    return json(200, { code: `${code.slice(0, 4)}-${code.slice(4)}`, expiresAt, expiresInSec: CODE_TTL_MS / 1000 })
  }

  if (action === 'redeem') {
    const clean = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (clean.length !== 8) return json(400, { error: 'Enter the 8-character linking code from your signed-in device.' })
    const hash = await sha256Hex(clean)
    const nowIso = new Date().toISOString()
    const consume = await fetch(
      `${SUPABASE_URL}/rest/v1/device_link_codes?code_hash=eq.${hash}&used_at=is.null&expires_at=gt.${encodeURIComponent(nowIso)}`,
      { method: 'PATCH', headers: { ...serviceHeaders, Prefer: 'return=representation' }, body: JSON.stringify({ used_at: nowIso }) },
    )
    if (!consume.ok) return json(500, { error: 'could not verify linking code' })
    const rows = await consume.json().catch(() => null) as Array<{ user_id?: string }> | null
    if (!Array.isArray(rows) || !rows.length || !rows[0]?.user_id) {
      return json(400, { error: 'This linking code is invalid or has expired. Get a new code from Settings on your signed-in device.' })
    }
    const userId = rows[0].user_id
    const userRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, { headers: serviceHeaders })
    if (!userRes.ok) return json(500, { error: 'could not load account' })
    const account = await userRes.json().catch(() => null) as { email?: string } | null
    if (!account?.email) return json(500, { error: 'account has no email address' })
    const linkRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: serviceHeaders,
      body: JSON.stringify({ type: 'magiclink', email: account.email, redirect_to: 'https://beta.cophub.app' }),
    })
    if (!linkRes.ok) return json(500, { error: 'could not create sign-in token' })
    const link = await linkRes.json().catch(() => null) as { hashed_token?: string } | null
    if (!link?.hashed_token) return json(500, { error: 'could not create sign-in token' })
    return json(200, { token_hash: link.hashed_token, type: 'magiclink', email: account.email })
  }

  return json(400, { error: 'unknown action' })
})
