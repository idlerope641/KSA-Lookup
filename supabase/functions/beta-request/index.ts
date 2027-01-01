// Supabase Edge Function: beta-request
// Public actions: challenge + submit (anonymous, Turnstile-equivalent proof-of-work
// signed challenge, single-use nonce, honeypot, server-enforced rate limits,
// duplicate-active-email prevention, strict validation, generic responses).
// Admin actions: admin_approve + admin_resend (verify admin AAL2 through DB RPC
// using the caller's JWT; send branded invitation email via Resend; plaintext
// invitation tokens exist only transiently in this server process and are never
// logged, stored, or returned to the browser).
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') || ''
const ANTI_BOT_SECRET = Deno.env.get('BETA_ANTI_BOT_SECRET') || ''
const ADMIN_NOTIFY_EMAIL = Deno.env.get('ADMIN_NOTIFY_EMAIL') || ''
const BETA_FROM_EMAIL = Deno.env.get('BETA_FROM_EMAIL') || 'CopHub Beta <no-reply@auth.cophub.app>'
const BETA_REPLY_TO = Deno.env.get('BETA_REPLY_TO') || 'support@cophub.app'
const PUBLIC_SUCCESS_MESSAGE = 'Your beta access request has been received. If approved, you will receive an invitation by email.'
const SERVICE_HEADERS = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }
const STATE_CODES = new Set(['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'])

function allowedOrigin(req: Request): string {
  const origin = req.headers.get('Origin') || ''
  const allowed = [
    'https://cophub.app', 'https://www.cophub.app', 'https://cophub-marketing.pages.dev',
    'https://beta.cophub.app', 'https://cophub-beta.pages.dev',
  ]
  if (allowed.includes(origin) || /^https:\/\/[a-z0-9-]+\.cophub-marketing\.pages\.dev$/.test(origin) || /^https:\/\/[a-z0-9-]+\.cophub-beta\.pages\.dev$/.test(origin)) return origin
  return 'https://cophub.app'
}
function corsHeaders(req: Request) {
  return {
    'Access-Control-Allow-Origin': allowedOrigin(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}
function json(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
}
const encoder = new TextEncoder()
function hex(buf: ArrayBuffer): string { return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('') }
function hexToBytes(h: string): Uint8Array | null { if (!/^[0-9a-f]+$/i.test(h) || h.length % 2) return null; const out = new Uint8Array(h.length / 2); for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16); return out }
async function sha256Hex(text: string): Promise<string> { return hex(await crypto.subtle.digest('SHA-256', encoder.encode(text))) }
function b64urlEncode(text: string): string { return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '') }
function b64urlDecode(text: string): string { const b = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4); return atob(b) }
async function hmacKey(secret: string): Promise<CryptoKey> { return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']) }
async function hmacSignHex(secret: string, text: string): Promise<string> { const key = await hmacKey(secret); return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(text))) }
async function hmacVerifyHex(secret: string, text: string, sigHex: string): Promise<boolean> {
  const sig = hexToBytes(sigHex); if (!sig) return false
  try { const key = await hmacKey(secret); return await crypto.subtle.verify('HMAC', key, sig, encoder.encode(text)) } catch { return false }
}
function cleanText(value: unknown, max: number): { ok: boolean; value: string } {
  if (value === undefined || value === null) return { ok: true, value: '' }
  if (typeof value !== 'string') return { ok: false, value: '' }
  const cleaned = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (cleaned.length > max) return { ok: false, value: '' }
  return { ok: true, value: cleaned }
}
function validEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && !/\.\./.test(email) && !email.startsWith('.') && !email.includes('@.') && !email.includes('.@')
}
function escapeHtml(s: string): string { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') }
function fmtUtc(iso: string): string {
  try { return new Date(iso).toLocaleString('en-US', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) } catch { return iso }
}
function clientIp(req: Request): string {
  const cf = (req.headers.get('cf-connecting-ip') || '').trim()
  if (cf) return cf.slice(0, 100)
  const real = (req.headers.get('x-real-ip') || '').trim()
  if (real) return real.slice(0, 100)
  const xff = (req.headers.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean)
  return (xff[xff.length - 1] || 'unknown').slice(0, 100)
}
async function keyHash(scope: string, raw: string): Promise<string> {
  return sha256Hex(`${ANTI_BOT_SECRET}:${scope}:${raw}`)
}
async function rateLimit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/beta_request_rate_limit`, {
    method: 'POST', headers: SERVICE_HEADERS, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ p_key_hash: key, p_limit: limit, p_window_seconds: windowSeconds }),
  })
  if (!res.ok) throw new Error('rate limit service unavailable')
  const data = await res.json() as { allowed?: boolean; retryAfterSeconds?: number }
  return { allowed: data?.allowed === true, retryAfterSeconds: Number(data?.retryAfterSeconds) || 60 }
}
async function consumeNonce(nonceHash: string, expiresAtIso: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/beta_request_consume_nonce`, {
    method: 'POST', headers: SERVICE_HEADERS, signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ p_nonce_hash: nonceHash, p_expires_at: expiresAtIso }),
  })
  if (!res.ok) throw new Error('nonce service unavailable')
  return { ok: (await res.json().catch(() => false)) === true }
}
async function verifyChallenge(token: string, solution: string): Promise<{ ok: boolean; expiresAt?: string }> {
  if (!ANTI_BOT_SECRET || !token || !solution || token.length > 1024 || solution.length > 16 || !/^\d+$/.test(solution)) return { ok: false }
  const parts = token.split('.'); if (parts.length !== 2) return { ok: false }
  let payload: { v?: number; p?: string; n?: string; e?: number; d?: number }
  try { payload = JSON.parse(b64urlDecode(parts[0])) } catch { return { ok: false } }
  if (payload.v !== 1 || payload.p !== 'beta_request' || !payload.n || !/^[0-9a-f]{32,64}$/.test(payload.n) || typeof payload.e !== 'number' || typeof payload.d !== 'number' || payload.d < 3 || payload.d > 5) return { ok: false }
  const nowSec = Math.floor(Date.now() / 1000)
  if (payload.e <= nowSec || payload.e > nowSec + 900) return { ok: false }
  if (!(await hmacVerifyHex(ANTI_BOT_SECRET, parts[0], parts[1]))) return { ok: false }
  const digest = await sha256Hex(`${token}:${solution}`)
  if (!digest.startsWith('0'.repeat(payload.d))) return { ok: false }
  const expiresAt = new Date(payload.e * 1000).toISOString()
  try {
    const consumed = await consumeNonce(await sha256Hex(payload.n), expiresAt)
    if (!consumed.ok) return { ok: false }
  } catch { return { ok: false } }
  return { ok: true, expiresAt }
}

type InvitationEmail = {
  id: string; access_kind: 'beta' | 'complimentary'; access_days: number | null;
  redemption_expires_at: string; token: string; recipient_email: string; applicant_name: string;
}
function buildInvitationEmail(inv: InvitationEmail): { subject: string; text: string; html: string } {
  const name = cleanText(inv.applicant_name, 120).value || 'there'
  const deadline = fmtUtc(inv.redemption_expires_at)
  const link = `https://beta.cophub.app/?invite=${encodeURIComponent(inv.token)}`
  const duration = inv.access_kind === 'complimentary' || !inv.access_days
    ? 'indefinite complimentary Pro access (no expiration)'
    : `${inv.access_days}-day complimentary Pro beta access. Your beta membership period begins when you successfully redeem your invitation and lasts ${inv.access_days} days`
  const durationHtml = escapeHtml(duration).replace(`${inv.access_days || ''}-day`, `<b>${inv.access_days || ''}-day</b>`)
  const subject = 'Your CopHub private beta invitation'
  const text = [
    `Hello ${name},`, '',
    'Your CopHub private beta access request has been approved. You are invited to test CopHub, an independent legal reference and professional productivity application for law enforcement.', '',
    `Complimentary access: ${duration}.`, `Invitation redemption deadline: ${deadline}.`,
    'This invitation is single-use and restricted to the email address that received this message.', '',
    'Redeem your invitation:', link, '',
    'No payment information is required. Beta access does not automatically convert into a paid subscription, and you will not be charged without your separate authorization.', '',
    'Install CopHub on iPhone or iPad:', '1. Open the invitation link in Safari and sign in using the email address that received this invitation.', '2. Follow the on-screen setup.', '3. Tap the Share button, then choose "Add to Home Screen".', '',
    'Install CopHub on Android:', '1. Open the invitation link in Chrome and sign in using the email address that received this invitation.', '2. Follow the on-screen setup.', '3. Tap the browser menu (three dots), then choose "Install app" or "Add to Home screen".', '',
    'If the app presents legal agreements, review and accept the currently published documents to continue.', '',
    'Questions? Contact support@cophub.app. Do not send confidential law enforcement information, citizen records, passwords, or authentication codes by email.', '',
    'CopHub LLC · https://cophub.app',
  ].join('\n')
  const html = `<!doctype html><html><body style="margin:0;background:#f2f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#14233b"><div style="max-width:600px;margin:0 auto;padding:24px 14px"><div style="background:#0b1f3a;color:#fff;border-radius:16px 16px 0 0;padding:20px 24px"><h1 style="margin:0;font-size:22px;line-height:1.2">CopHub™ Private Beta Invitation</h1><p style="margin:6px 0 0;color:#cfe0ff;font-size:13px">Your One-Stop Shop for Law Enforcement.</p></div><div style="background:#fff;border:1px solid #dbe3ee;border-top:0;border-radius:0 0 16px 16px;padding:22px 24px"><p style="margin:0 0 12px;font-size:15px">Hello ${escapeHtml(name)},</p><p style="margin:0 0 12px;font-size:15px;line-height:1.55">Your CopHub private beta access request has been <b>approved</b>. You are invited to test CopHub, an independent legal reference and professional productivity application.</p><p style="margin:0 0 12px;font-size:14px;line-height:1.55"><b>Complimentary access:</b> ${durationHtml}.</p><p style="margin:0 0 12px;font-size:14px;line-height:1.55"><b>Invitation redemption deadline:</b> ${escapeHtml(deadline)}.</p><p style="margin:0 0 16px;font-size:14px;line-height:1.55">This invitation is single-use and restricted to the email address that received this message.</p><p style="margin:0 0 18px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d5fbf;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:10px">Redeem Your Invitation</a></p><p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#4d5d73">Or open this link: <a href="${escapeHtml(link)}" style="color:#1d5fbf;word-break:break-all">${escapeHtml(link)}</a></p><p style="margin:0 0 12px;font-size:13px;line-height:1.55;background:#f5f8fc;border:1px solid #dbe3ee;border-radius:10px;padding:10px 12px"><b>No payment information is required.</b> Beta access does not automatically convert into a paid subscription, and you will not be charged without your separate authorization.</p><h2 style="margin:18px 0 6px;font-size:16px">Install CopHub on iPhone or iPad</h2><ol style="margin:0 0 12px;padding-left:20px;font-size:13.5px;line-height:1.55"><li>Open the invitation link in Safari and sign in using the email address that received this invitation.</li><li>Follow the on-screen setup.</li><li>Tap the Share button, then choose <b>Add to Home Screen</b>.</li></ol><h2 style="margin:18px 0 6px;font-size:16px">Install CopHub on Android</h2><ol style="margin:0 0 12px;padding-left:20px;font-size:13.5px;line-height:1.55"><li>Open the invitation link in Chrome and sign in using the email address that received this invitation.</li><li>Follow the on-screen setup.</li><li>Tap the browser menu (three dots), then choose <b>Install app</b> or <b>Add to Home screen</b>.</li></ol><p style="margin:0 0 12px;font-size:13px;line-height:1.55">If the app presents legal agreements, review and accept the currently published documents to continue.</p><p style="margin:0;font-size:13px;line-height:1.55">Questions? Contact <a href="mailto:support@cophub.app" style="color:#1d5fbf">support@cophub.app</a>. Do not send confidential law enforcement information, citizen records, passwords, or authentication codes by email.</p></div><p style="margin:14px 4px 0;color:#68788f;font-size:11.5px;line-height:1.5">CopHub LLC · <a href="https://cophub.app" style="color:#68788f">cophub.app</a> · This transactional email was sent because your beta access request was approved.</p></div></body></html>`
  return { subject, text, html }
}
async function sendResend(to: string, subject: string, text: string, html?: string): Promise<{ ok: boolean; id?: string; error?: string }> {
  if (!RESEND_API_KEY) return { ok: false, error: 'Email service is not configured.' }
  try {
    const body: Record<string, unknown> = { from: BETA_FROM_EMAIL, to: [to], subject, text, reply_to: BETA_REPLY_TO }
    if (html) body.html = html
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => null) as { id?: string; message?: string; error?: string } | null
    if (!res.ok) {
      const msg = String(data?.message || data?.error || '').slice(0, 180)
      return { ok: false, error: `Email provider rejected the message (HTTP ${res.status})${msg ? ': ' + msg : ''}` }
    }
    if (!data?.id) return { ok: false, error: 'Email provider did not return a message id.' }
    return { ok: true, id: String(data.id) }
  } catch (err) {
    return { ok: false, error: `Email provider request failed (${String((err as Error)?.name || 'network error').slice(0, 80)}).` }
  }
}
async function patchRequest(id: string, patch: Record<string, unknown>, queryExtra = ''): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/beta_invitation_requests?id=eq.${encodeURIComponent(id)}${queryExtra}`, {
      method: 'PATCH', headers: { ...SERVICE_HEADERS, Prefer: 'return=minimal' }, body: JSON.stringify(patch), signal: AbortSignal.timeout(8000),
    })
    return res.ok
  } catch { return false }
}
async function appendRequestEvent(requestId: string, action: string, metadata: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/audit_log`, {
      method: 'POST', headers: { ...SERVICE_HEADERS, Prefer: 'return=minimal' },
      body: JSON.stringify({ actor_id: null, action, target_type: 'beta_request', target_id: requestId, metadata }), signal: AbortSignal.timeout(8000),
    })
  } catch { /* best-effort history; request/delivery fields remain authoritative */ }
}
async function finalizeInvitationDelivery(requestId: string, inv: InvitationEmail): Promise<{ status: string; email_delivery_status: string; email_provider_id: string | null; email_delivery_error: string | null }> {
  const message = buildInvitationEmail(inv)
  const result = await sendResend(inv.recipient_email, message.subject, message.text, message.html)
  if (result.ok && result.id) {
    const nowIso = new Date().toISOString()
    await patchRequest(requestId, { email_delivery_status: 'provider_accepted', email_provider_id: result.id, email_delivery_error: null, email_provider_accepted_at: nowIso, email_delivery_confirmed: false }, '&status=in.(approved,invitation_sent)')
    await patchRequest(requestId, { status: 'invitation_sent' }, '&status=in.(approved,invitation_sent)')
    await appendRequestEvent(requestId, 'beta_request.email_provider_accepted', { delivery_status: 'provider_accepted', confirmed: false })
    return { status: 'invitation_sent', email_delivery_status: 'provider_accepted', email_provider_id: result.id, email_delivery_error: null }
  }
  const errMsg = (result.error || 'Email delivery failed.').slice(0, 500)
  await patchRequest(requestId, { status: 'approved', email_delivery_status: 'failed', email_delivery_error: errMsg, email_provider_id: null, email_provider_accepted_at: null }, '&status=in.(approved,invitation_sent)')
  await appendRequestEvent(requestId, 'beta_request.email_failed', { delivery_status: 'failed' })
  return { status: 'approved', email_delivery_status: 'failed', email_provider_id: null, email_delivery_error: errMsg }
}
async function readJsonBody(req: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; status: number }> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > 20000) return { ok: false, status: 413 }
  let raw = ''
  try { raw = await req.text() } catch { return { ok: false, status: 400 } }
  if (raw.length > 20000) return { ok: false, status: 413 }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400 }
    return { ok: true, body: parsed as Record<string, unknown> }
  } catch { return { ok: false, status: 400 } }
}
async function callRpcAsUser<T>(name: string, authHeader: string, body: unknown): Promise<{ status: number; ok: boolean; data: T | null; message?: string }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: ANON_KEY, Authorization: authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => null)
    const message = data && typeof data === 'object' ? String((data as Record<string, unknown>).message || (data as Record<string, unknown>).hint || '') : ''
    return { status: res.status, ok: res.ok, data: data as T | null, message }
  } catch { return { status: 503, ok: false, data: null, message: 'Service temporarily unavailable.' } }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' })
  const parsed = await readJsonBody(req)
  if (!parsed.ok) return json(req, parsed.status, { error: 'invalid_request' })
  const body = parsed.body
  const action = String(body.action || '')
  const ipHash = await keyHash('ip', clientIp(req))

  try {
    if (action === 'challenge') {
      if (!ANTI_BOT_SECRET) return json(req, 503, { error: 'verification_unavailable', message: 'Request verification is temporarily unavailable.' })
      const rl = await rateLimit(await keyHash('challenge', ipHash), 30, 600)
      if (!rl.allowed) return json(req, 429, { error: 'rate_limited', message: 'Too many verification requests. Please wait and try again.' })
      const nonceRes = crypto.getRandomValues(new Uint8Array(18))
      const nonce = [...nonceRes].map((b) => b.toString(16).padStart(2, '0')).join('')
      const exp = Math.floor(Date.now() / 1000) + 600
      const difficulty = 3
      const payload = b64urlEncode(JSON.stringify({ v: 1, p: 'beta_request', n: nonce, e: exp, d: difficulty }))
      const sig = await hmacSignHex(ANTI_BOT_SECRET, payload)
      return json(req, 200, { ok: true, challenge: `${payload}.${sig}`, difficulty, expiresAt: new Date(exp * 1000).toISOString() })
    }

    if (action === 'submit') {
      if (!ANTI_BOT_SECRET) return json(req, 503, { error: 'verification_unavailable', message: 'Request verification is temporarily unavailable.' })
      const ipLimit = await rateLimit(await keyHash('submit', ipHash), 5, 900)
      if (!ipLimit.allowed) return json(req, 429, { error: 'rate_limited', message: 'Too many requests. Please wait and try again later.' })
      const challengeToken = String(body.challenge_token || '')
      const solution = String(body.solution || '')
      const verified = await verifyChallenge(challengeToken, solution)
      if (!verified.ok) return json(req, 403, { error: 'verification_failed', message: 'Verification failed. Please refresh the form and try again.' })
      // Honeypot trap: consume the verification but return the same generic success without storing anything.
      const honeypot = String(body.website || body.honeypot || '').trim()
      if (honeypot) return json(req, 200, { ok: true, message: PUBLIC_SUCCESS_MESSAGE })

      const name = cleanText(body.full_name, 120), emailIn = cleanText(body.email, 254), agency = cleanText(body.agency, 160), stateIn = cleanText(body.state, 2), position = cleanText(body.position, 120), reason = cleanText(body.reason, 1000)
      const email = emailIn.value.toLowerCase()
      const state = stateIn.value.toUpperCase()
      if (!name.ok || name.value.length < 2 || !emailIn.ok || !validEmail(email) || !agency.ok || agency.value.length < 2 || !stateIn.ok || !STATE_CODES.has(state) || !position.ok || !reason.ok) {
        return json(req, 400, { error: 'invalid_input', message: 'Please check the required fields and try again.' })
      }
      const emailLimit = await rateLimit(await keyHash('submit_email', email), 3, 86400)
      if (!emailLimit.allowed) return json(req, 429, { error: 'rate_limited', message: 'Too many requests. Please try again later.' })

      let insertedId: string | null = null
      try {
        const ins = await fetch(`${SUPABASE_URL}/rest/v1/beta_invitation_requests?select=id`, {
          method: 'POST', headers: { ...SERVICE_HEADERS, Prefer: 'return=representation' }, signal: AbortSignal.timeout(10000),
          body: JSON.stringify({ applicant_name: name.value, email, agency: agency.value, state, position: position.value || null, reason: reason.value || null }),
        })
        if (ins.status === 409) {
          // Duplicate active request for the same email: generic success prevents enumeration.
          return json(req, 200, { ok: true, message: PUBLIC_SUCCESS_MESSAGE })
        }
        if (!ins.ok) {
          console.error('beta_request_insert_failed', ins.status)
          return json(req, 503, { error: 'temporarily_unavailable', message: 'Unable to submit your request right now. Please try again later.' })
        }
        const rows = await ins.json().catch(() => null) as Array<{ id?: string }> | null
        insertedId = rows?.[0]?.id || null
      } catch {
        return json(req, 503, { error: 'temporarily_unavailable', message: 'Unable to submit your request right now. Please try again later.' })
      }
      if (insertedId) {
        await fetch(`${SUPABASE_URL}/rest/v1/audit_log`, {
          method: 'POST', headers: { ...SERVICE_HEADERS, Prefer: 'return=minimal' }, signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ actor_id: null, action: 'request.submitted', target_type: 'beta_request', target_id: insertedId, metadata: { source: 'public_form', state } }),
        }).catch(() => null)
        if (ADMIN_NOTIFY_EMAIL) {
          const note = `New CopHub private beta invitation request received.\n\nApplicant: ${name.value}\nAgency: ${agency.value}\nState: ${state}\nRequest ID: ${insertedId}\n\nReview and approve or decline in CopHub Admin under Invitation Requests.`
          await sendResend(ADMIN_NOTIFY_EMAIL, 'New CopHub beta access request', note).catch(() => null)
        }
      }
      return json(req, 200, { ok: true, message: PUBLIC_SUCCESS_MESSAGE })
    }

    if (action === 'admin_approve' || action === 'admin_resend') {
      const auth = req.headers.get('Authorization') || ''
      if (!auth.startsWith('Bearer ')) return json(req, 401, { error: 'authentication_required', message: 'Administrator sign-in required.' })
      const requestId = String(body.request_id || '')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) return json(req, 400, { error: 'invalid_request_id', message: 'Invalid request ID.' })
      if (action === 'admin_approve') {
        const accessKind = String(body.access_kind || 'beta')
        const accessDays = accessKind === 'complimentary' ? null : (body.access_days === null || body.access_days === undefined ? 60 : Number(body.access_days))
        const redemptionDays = body.redemption_days === null || body.redemption_days === undefined ? 14 : Number(body.redemption_days)
        if (accessKind === 'beta' && (!Number.isInteger(accessDays) || accessDays < 1 || accessDays > 3650)) return json(req, 400, { error: 'invalid_duration', message: 'Choose a valid beta duration.' })
        if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
        const rpc = await callRpcAsUser<{ alreadyApproved?: boolean; request_id?: string; status?: string; invitation_id?: string; email_delivery_status?: string; invitation?: InvitationEmail }>('admin_approve_beta_request', auth, { p_request_id: requestId, p_access_kind: accessKind, p_access_days: accessDays, p_redemption_days: redemptionDays, p_notes: typeof body.notes === 'string' ? body.notes : null })
        if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
        if (!rpc.ok || !rpc.data) return json(req, rpc.status === 400 ? 400 : 500, { error: 'approval_failed', message: (rpc.message || 'Request could not be approved.').slice(0, 300) })
        if (rpc.data.alreadyApproved) return json(req, 200, { ok: true, alreadyApproved: true, request_id: requestId, status: rpc.data.status || 'approved', email_status: rpc.data.email_delivery_status || 'unknown' })
        const inv = rpc.data.invitation
        if (!inv?.id || !inv?.token || !inv?.recipient_email) return json(req, 500, { error: 'approval_failed', message: 'Invitation could not be prepared.' })
        const delivery = await finalizeInvitationDelivery(requestId, inv)
        return json(req, 200, { ok: true, alreadyApproved: false, request_id: requestId, status: delivery.status, email_status: delivery.email_delivery_status, email_provider_id: delivery.email_provider_id, error: delivery.email_delivery_error })
      }
      const redemptionDays = body.redemption_days === null || body.redemption_days === undefined ? 14 : Number(body.redemption_days)
      if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
      const rpc = await callRpcAsUser<{ request_id?: string; status?: string; invitation?: InvitationEmail }>('admin_reissue_beta_request_invitation', auth, { p_request_id: requestId, p_redemption_days: redemptionDays })
      if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
      if (!rpc.ok || !rpc.data?.invitation?.token) return json(req, rpc.status === 400 ? 400 : 500, { error: 'resend_failed', message: (rpc.message || 'Invitation could not be reissued.').slice(0, 300) })
      const delivery = await finalizeInvitationDelivery(requestId, rpc.data.invitation)
      return json(req, 200, { ok: true, request_id: requestId, status: delivery.status, email_status: delivery.email_delivery_status, email_provider_id: delivery.email_provider_id, error: delivery.email_delivery_error })
    }

    return json(req, 400, { error: 'unknown_action' })
  } catch (err) {
    console.error('beta_request_unhandled', String((err as Error)?.message || 'error').slice(0, 160))
    return json(req, 503, { error: 'temporarily_unavailable', message: 'Service temporarily unavailable. Please try again later.' })
  }
})
