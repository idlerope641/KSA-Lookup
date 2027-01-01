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
const PROVISIONING_KEY_B64 = Deno.env.get('DEPARTMENT_PROVISIONING_KEY') || ''
const MAX_PROVISIONING_JSON_BYTES = 2_000_000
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
  redemption_expires_at: string; token: string; recipient_email: string; applicant_name?: string | null; recipient_name?: string | null;
  department_profile_included?: boolean; department_profile_name?: string | null;
  source?: 'manual' | 'request';
}
function buildInvitationEmail(inv: InvitationEmail): { subject: string; text: string; html: string } {
  const source = inv.source === 'manual' ? 'manual' : 'request'
  const name = cleanText(inv.applicant_name ?? inv.recipient_name ?? '', 120).value || 'there'
  const deadline = fmtUtc(inv.redemption_expires_at)
  const link = `https://beta.cophub.app/?invite=${encodeURIComponent(inv.token)}`
  const duration = inv.access_kind === 'complimentary' || !inv.access_days
    ? 'indefinite complimentary Pro access (no expiration)'
    : `${inv.access_days}-day complimentary Pro beta access. Your beta membership period begins when you successfully redeem your invitation and lasts ${inv.access_days} days`
  const durationHtml = escapeHtml(duration).replace(`${inv.access_days || ''}-day`, `<b>${inv.access_days || ''}-day</b>`)
  const departmentName = inv.department_profile_included && inv.department_profile_name ? String(inv.department_profile_name).trim().slice(0, 120) : ''
  const departmentText = departmentName
    ? `Your invitation includes a preconfigured department profile for ${departmentName}. After redeeming your invitation, CopHub will automatically configure your department’s settings.`
    : ''
  const subject = source === 'manual' ? 'Your CopHub invitation' : 'Your CopHub private beta invitation'
  const introText = source === 'manual'
    ? 'You have been invited to CopHub, an independent legal reference and professional productivity application for law enforcement.'
    : 'Your CopHub private beta access request has been approved. You are invited to test CopHub, an independent legal reference and professional productivity application for law enforcement.'
  const introHtml = source === 'manual'
    ? 'You have been <b>invited</b> to CopHub, an independent legal reference and professional productivity application for law enforcement.'
    : 'Your CopHub private beta access request has been <b>approved</b>. You are invited to test CopHub, an independent legal reference and professional productivity application for law enforcement.'
  const footerText = source === 'manual'
    ? 'This transactional email was sent because a CopHub administrator invited you.'
    : 'This transactional email was sent because your beta access request was approved.'
  const text = [
    `Hello ${name},`, '',
    introText, '',
    `Complimentary access: ${duration}.`, `Invitation redemption deadline: ${deadline}.`,
    ...(departmentText ? [departmentText, ''] : []),
    'This invitation is single-use and restricted to the email address that received this message.', '',
    'Redeem your invitation:', link, '',
    'No payment information is required. Beta access does not automatically convert into a paid subscription, and you will not be charged without your separate authorization.', '',
    'Install CopHub on iPhone or iPad:', '1. Open the invitation link in Safari and sign in using the email address that received this invitation.', '2. Follow the on-screen setup.', '3. Tap the Share button, then choose "Add to Home Screen".', '',
    'Install CopHub on Android:', '1. Open the invitation link in Chrome and sign in using the email address that received this invitation.', '2. Follow the on-screen setup.', '3. Tap the browser menu (three dots), then choose "Install app" or "Add to Home screen".', '',
    'If the app presents legal agreements, review and accept the currently published documents to continue.', '',
    'Questions? Contact support@cophub.app. Do not send confidential law enforcement information, citizen records, passwords, or authentication codes by email.', '',
    'CopHub LLC · https://cophub.app',
  ].join('\n')
  const departmentHtml = departmentName ? `<p style="margin:0 0 12px;font-size:13px;line-height:1.55;background:#eef5ff;border:1px solid #c9dcf7;border-radius:10px;padding:10px 12px">Your invitation includes a preconfigured department profile for <b>${escapeHtml(departmentName)}</b>. After redeeming your invitation, CopHub will automatically configure your department’s settings.</p>` : ''
  const html = `<!doctype html><html><body style="margin:0;background:#f2f5fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;color:#14233b"><div style="max-width:600px;margin:0 auto;padding:24px 14px"><div style="background:#0b1f3a;color:#fff;border-radius:16px 16px 0 0;padding:20px 24px"><h1 style="margin:0;font-size:22px;line-height:1.2">CopHub™ Private Beta Invitation</h1><p style="margin:6px 0 0;color:#cfe0ff;font-size:13px">Your One-Stop Shop for Law Enforcement.</p></div><div style="background:#fff;border:1px solid #dbe3ee;border-top:0;border-radius:0 0 16px 16px;padding:22px 24px"><p style="margin:0 0 12px;font-size:15px">Hello ${escapeHtml(name)},</p><p style="margin:0 0 12px;font-size:15px;line-height:1.55">${introHtml}</p><p style="margin:0 0 12px;font-size:14px;line-height:1.55"><b>Complimentary access:</b> ${durationHtml}.</p><p style="margin:0 0 12px;font-size:14px;line-height:1.55"><b>Invitation redemption deadline:</b> ${escapeHtml(deadline)}.</p>${departmentHtml}<p style="margin:0 0 16px;font-size:14px;line-height:1.55">This invitation is single-use and restricted to the email address that received this message.</p><p style="margin:0 0 18px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1d5fbf;color:#fff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 20px;border-radius:10px">Redeem Your Invitation</a></p><p style="margin:0 0 12px;font-size:13px;line-height:1.5;color:#4d5d73">Or open this link: <a href="${escapeHtml(link)}" style="color:#1d5fbf;word-break:break-all">${escapeHtml(link)}</a></p><p style="margin:0 0 12px;font-size:13px;line-height:1.55;background:#f5f8fc;border:1px solid #dbe3ee;border-radius:10px;padding:10px 12px"><b>No payment information is required.</b> Beta access does not automatically convert into a paid subscription, and you will not be charged without your separate authorization.</p><h2 style="margin:18px 0 6px;font-size:16px">Install CopHub on iPhone or iPad</h2><ol style="margin:0 0 12px;padding-left:20px;font-size:13.5px;line-height:1.55"><li>Open the invitation link in Safari and sign in using the email address that received this invitation.</li><li>Follow the on-screen setup.</li><li>Tap the Share button, then choose <b>Add to Home Screen</b>.</li></ol><h2 style="margin:18px 0 6px;font-size:16px">Install CopHub on Android</h2><ol style="margin:0 0 12px;padding-left:20px;font-size:13.5px;line-height:1.55"><li>Open the invitation link in Chrome and sign in using the email address that received this invitation.</li><li>Follow the on-screen setup.</li><li>Tap the browser menu (three dots), then choose <b>Install app</b> or <b>Add to Home screen</b>.</li></ol><p style="margin:0 0 12px;font-size:13px;line-height:1.55">If the app presents legal agreements, review and accept the currently published documents to continue.</p><p style="margin:0;font-size:13px;line-height:1.55">Questions? Contact <a href="mailto:support@cophub.app" style="color:#1d5fbf">support@cophub.app</a>. Do not send confidential law enforcement information, citizen records, passwords, or authentication codes by email.</p></div><p style="margin:14px 4px 0;color:#68788f;font-size:11.5px;line-height:1.5">CopHub LLC · <a href="https://cophub.app" style="color:#68788f">cophub.app</a> · ${footerText}</p></div></body></html>`
  return { subject, text, html }
}
function sanitizeProviderError(value: unknown, max = 300): string {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}
async function sendResend(to: string, subject: string, text: string, html?: string): Promise<{ ok: boolean; id?: string; error?: string; ambiguous?: boolean }> {
  if (!RESEND_API_KEY) return { ok: false, error: 'Email service is not configured.', ambiguous: false }
  try {
    const body: Record<string, unknown> = { from: BETA_FROM_EMAIL, to: [to], subject, text, reply_to: BETA_REPLY_TO, click_tracking: false, open_tracking: false }
    if (html) body.html = html
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => null) as { id?: string; message?: string; error?: string } | null
    if (!res.ok) {
      const msg = sanitizeProviderError(data?.message || data?.error || '', 180)
      const ambiguous = res.status >= 500 || res.status === 408
      return { ok: false, ambiguous, error: `Email provider rejected the message (HTTP ${res.status})${msg ? ': ' + msg : ''}` }
    }
    if (!data?.id) return { ok: false, ambiguous: true, error: 'Email provider response did not include a message id; delivery status is unknown.' }
    return { ok: true, id: String(data.id) }
  } catch (err) {
    const name = String((err as Error)?.name || '')
    const error = /timeout|abort/i.test(name) ? 'Email provider request timed out; delivery status is unknown.' : 'Email provider request failed; delivery status is unknown.'
    return { ok: false, ambiguous: true, error }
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
type InvitationDeliveryResult = { status: string; accepted: boolean; providerMessageId: string | null; providerAcceptedAt: string | null; error: string | null; confirmed: boolean; ambiguous: boolean }
async function deliverInvitationEmail(actorId: string | null, inv: InvitationEmail, requestId?: string): Promise<InvitationDeliveryResult> {
  const message = buildInvitationEmail(inv)
  const result = await sendResend(inv.recipient_email, message.subject, message.text, message.html)
  const nowIso = new Date().toISOString()
  if (result.ok && result.id) {
    await servicePatch(`invitations?id=eq.${encodeURIComponent(inv.id)}`, {
      email_delivery_status: 'provider_accepted', email_provider_id: result.id, email_delivery_error: null,
      email_provider_accepted_at: nowIso, email_delivery_confirmed: false, email_failed_at: null,
    })
    if (requestId) {
      await patchRequest(requestId, { email_delivery_status: 'provider_accepted', email_provider_id: result.id, email_delivery_error: null, email_provider_accepted_at: nowIso, email_delivery_confirmed: false }, '&status=in.(approved,invitation_sent)')
      await patchRequest(requestId, { status: 'invitation_sent' }, '&status=in.(approved,invitation_sent)')
      await appendRequestEvent(requestId, 'beta_request.email_provider_accepted', { delivery_status: 'provider_accepted', confirmed: false })
    }
    await appendAudit(actorId, 'invitation.email_provider_accepted', 'invitation', inv.id, { provider_message_id: result.id, source: inv.source || 'request', confirmed: false })
    return { status: 'provider_accepted', accepted: true, providerMessageId: result.id, providerAcceptedAt: nowIso, error: null, confirmed: false, ambiguous: false }
  }
  const ambiguous = !!result.ambiguous
  const status = ambiguous ? 'unknown' : 'failed'
  const errMsg = sanitizeProviderError(result.error || 'Email delivery failed.', 500)
  await servicePatch(`invitations?id=eq.${encodeURIComponent(inv.id)}`, {
    email_delivery_status: status, email_delivery_error: errMsg, email_provider_id: null,
    email_provider_accepted_at: null, email_delivery_confirmed: false, ...(status === 'failed' ? { email_failed_at: nowIso } : {}),
  })
  if (requestId) {
    await patchRequest(requestId, { status: 'approved', email_delivery_status: 'failed', email_delivery_error: errMsg, email_provider_id: null, email_provider_accepted_at: null }, '&status=in.(approved,invitation_sent)')
    await appendRequestEvent(requestId, 'beta_request.email_failed', { delivery_status: status, ambiguous })
  }
  await appendAudit(actorId, ambiguous ? 'invitation.email_unknown' : 'invitation.email_failed', 'invitation', inv.id, { delivery_status: status, ambiguous, error: errMsg.slice(0, 200) })
  return { status, accepted: false, providerMessageId: null, providerAcceptedAt: null, error: errMsg, confirmed: false, ambiguous }
}
async function finalizeInvitationDelivery(requestId: string, inv: InvitationEmail): Promise<{ status: string; email_delivery_status: string; email_provider_id: string | null; email_delivery_error: string | null; emailDelivery: InvitationDeliveryResult }> {
  const delivery = await deliverInvitationEmail(null, { ...inv, source: 'request' }, requestId)
  return { status: delivery.accepted ? 'invitation_sent' : 'approved', email_delivery_status: delivery.accepted ? 'provider_accepted' : 'failed', email_provider_id: delivery.providerMessageId, email_delivery_error: delivery.error, emailDelivery: delivery }
}
async function readJsonBody(req: Request, maxBytes = 20000): Promise<{ ok: true; body: Record<string, unknown>; bytes: number } | { ok: false; status: number }> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > maxBytes) return { ok: false, status: 413 }
  let raw = ''
  try { raw = await req.text() } catch { return { ok: false, status: 400 } }
  if (raw.length > maxBytes) return { ok: false, status: 413 }
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400 }
    return { ok: true, body: parsed as Record<string, unknown>, bytes: raw.length }
  } catch { return { ok: false, status: 400 } }
}
async function callRpcService<T>(name: string, body: unknown): Promise<{ ok: boolean; data: T | null; message?: string }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { ...SERVICE_HEADERS, Prefer: 'return=representation' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    })
    const data = await res.json().catch(() => null)
    const message = data && typeof data === 'object' ? String((data as Record<string, unknown>).message || (data as Record<string, unknown>).hint || '') : ''
    return { ok: res.ok, data: res.ok ? data as T : null, message }
  } catch { return { ok: false, data: null, message: 'Service request failed.' } }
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

// ---------------------------------------------------------------------------
// Department profile provisioning helpers (allowlist, AES-256-GCM, auth).
// ---------------------------------------------------------------------------
const PROFILE_KEYS = new Set(['schema','id','name','shortName','city','state','courtCost','schoolZoneAdd','speedBands','ordinances','notes','courtPresets','revision'])
const PRESET_KEYS = new Set(['id','name','menuLabel','appointmentType','address','courtroom','courtDays','defaultStartTime','defaultEndTime','reminderMinutes','timezone'])
const FINE_KEYS = new Set(['id','statute','statuteTitle','ordinance','tier','offense','fine','surcharge','courtCost','mustAppear','noCourtCost','speedBand','notes','sourceName','sourceType','flaggedAtActivation','activatedAt'])
const SNAPSHOT_KEYS = new Set(['schema','generatedAt','profile','fineSchedule'])
const APPOINTMENT_TYPES = new Set(['municipal','district','traffic','criminal-hearing','trial','subpoena','preliminary-hearing','administrative','other','custom',''])
function isObj(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v) }
function extraKeys(obj: Record<string, unknown>, allowed: Set<string>): string[] { return Object.keys(obj).filter((k) => !allowed.has(k)) }
function cleanStr(value: unknown, max: number): string { return typeof value === 'string' ? value.trim().slice(0, max) : '' }
function validTimezone(value: string): boolean { if (!value || value.length > 80 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return false; try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date()); return true } catch { return false } }
function slugPart(value: string): string { return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'department' }

function validateProvisioningSnapshot(raw: unknown): { ok: true; snapshot: Record<string, unknown>; bytes: number } | { ok: false; error: string } {
  if (!isObj(raw)) return { ok: false, error: 'Department profile payload must be an object.' }
  if (extraKeys(raw, SNAPSHOT_KEYS).length) return { ok: false, error: 'Department profile payload contains unsupported fields.' }
  if (raw.schema !== 1) return { ok: false, error: 'Unsupported department provisioning schema.' }
  if (typeof raw.generatedAt !== 'string' || !raw.generatedAt || raw.generatedAt.length > 40) return { ok: false, error: 'Department profile timestamp is invalid.' }
  if (!isObj(raw.profile)) return { ok: false, error: 'Department profile section is missing.' }
  const p = raw.profile
  if (extraKeys(p, PROFILE_KEYS).length) return { ok: false, error: 'Department profile contains unsupported fields.' }
  if (!isObj(p.ordinances) || extraKeys(p.ordinances, new Set(['traffic','criminal'])).length) return { ok: false, error: 'Ordinances section is invalid.' }
  const name = cleanStr(p.name, 120)
  if (!name) return { ok: false, error: 'Profile is missing a department name.' }
  if (typeof p.courtCost !== 'number' || !Number.isFinite(p.courtCost) || p.courtCost < 0 || p.courtCost > 2000) return { ok: false, error: 'Court cost must be a number between 0 and 2000.' }
  if (typeof p.schoolZoneAdd !== 'number' || !Number.isFinite(p.schoolZoneAdd) || p.schoolZoneAdd < 0 || p.schoolZoneAdd > 2000) return { ok: false, error: 'School-zone add must be a number between 0 and 2000.' }
  if (!Array.isArray(p.speedBands) || p.speedBands.length > 30) return { ok: false, error: 'Profile may include up to 30 speeding bands.' }
  const speedBands = []
  for (const item of p.speedBands) {
    if (!isObj(item) || Object.keys(item).some((k) => k !== 'band' && k !== 'fine')) return { ok: false, error: 'Speeding band contains unsupported fields.' }
    const band = cleanStr(item.band, 40), fine = cleanStr(item.fine, 23)
    if (!band) return { ok: false, error: 'Each speeding band needs a label.' }
    if (fine !== 'M/A' && !/^\$\d+(?:\.\d{1,2})?$/.test(fine)) return { ok: false, error: 'Speeding fine must be a dollar amount or M/A.' }
    speedBands.push({ band, fine })
  }
  if (!Array.isArray(p.courtPresets) || p.courtPresets.length > 50) return { ok: false, error: 'Profile may include up to 50 courthouse presets.' }
  const courtPresets = []
  for (let i = 0; i < p.courtPresets.length; i++) {
    const preset = p.courtPresets[i]
    if (!isObj(preset) || extraKeys(preset, PRESET_KEYS).length) return { ok: false, error: 'Courthouse preset contains unsupported fields.' }
    const pname = cleanStr(preset.name, 120); if (!pname) return { ok: false, error: 'Courthouse preset needs a name.' }
    const rawType = cleanStr(preset.appointmentType, 40)
    if (!APPOINTMENT_TYPES.has(rawType)) return { ok: false, error: 'Courthouse preset has an invalid appointment type.' }
    const courtDays: number[] = []
    if (Array.isArray(preset.courtDays)) { for (const d of preset.courtDays) { const n = Number(d); if (!Number.isInteger(n) || n < 0 || n > 6 || courtDays.includes(n)) return { ok: false, error: 'Courthouse preset has invalid court days.' }; courtDays.push(n) } }
    courtDays.sort((a, b) => a - b)
    const start = cleanStr(preset.defaultStartTime, 5), end = cleanStr(preset.defaultEndTime, 5)
    if (start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return { ok: false, error: 'Courthouse preset has an invalid start time.' }
    if (end && !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) return { ok: false, error: 'Courthouse preset has an invalid end time.' }
    let reminderMinutes: number | null = null
    if (preset.reminderMinutes !== null && preset.reminderMinutes !== undefined && preset.reminderMinutes !== '') {
      const r = Number(preset.reminderMinutes); if (!Number.isFinite(r) || r < 0 || r > 40320) return { ok: false, error: 'Courthouse preset has an invalid reminder.' }; reminderMinutes = Math.round(r)
    }
    const timezone = cleanStr(preset.timezone, 80) || 'America/Chicago'; if (!validTimezone(timezone)) return { ok: false, error: 'Courthouse preset has an invalid time zone.' }
    const rawId = cleanStr(preset.id, 80); const id = rawId && /^[A-Za-z0-9._:-]+$/.test(rawId) ? rawId : `${slugPart(pname)}-${i + 1}`
    courtPresets.push({ id, name: pname, menuLabel: cleanStr(preset.menuLabel, 60), appointmentType: rawType, address: cleanStr(preset.address, 220), courtroom: cleanStr(preset.courtroom, 80), courtDays, defaultStartTime: start, defaultEndTime: end, reminderMinutes, timezone })
  }
  const seenPreset = new Set<string>()
  for (const preset of courtPresets) { let id = preset.id, n = 2; while (seenPreset.has(id)) id = `${preset.id}-${n++}`; seenPreset.add(id); preset.id = id }
  if (!Array.isArray(raw.fineSchedule) || raw.fineSchedule.length > 5000) return { ok: false, error: 'Fine schedule must be a list of up to 5000 entries.' }
  const moneyRe = /^\$\d[\d,]*(?:\.\d{1,2})?$/
  const fineSchedule = []
  const seenFine = new Set<string>()
  for (let i = 0; i < raw.fineSchedule.length; i++) {
    const row = raw.fineSchedule[i]
    if (!isObj(row) || extraKeys(row, FINE_KEYS).length) return { ok: false, error: `Fine schedule row ${i + 1} contains unsupported fields.` }
    const statute = cleanStr(row.statute, 120), ordinance = cleanStr(row.ordinance, 120), offense = cleanStr(row.offense, 300)
    if (!statute && !ordinance && !offense) return { ok: false, error: `Fine schedule row ${i + 1} has no statute, ordinance or offense description.` }
    const mustAppear = row.mustAppear === true, noCourtCost = row.noCourtCost === true
    let fine = cleanStr(row.fine, 40); if (mustAppear) fine = 'M/A'
    if (fine && fine !== 'M/A' && !moneyRe.test(fine)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid fine amount.` }
    if (!fine) return { ok: false, error: `Fine schedule row ${i + 1} is missing a fine amount or M/A.` }
    let surcharge = cleanStr(row.surcharge, 40)
    if (surcharge && !moneyRe.test(surcharge) && !/^\d+(?:\.\d+)?%$/.test(surcharge)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid surcharge.` }
    if (surcharge && (/^0(?:\.0+)?%$/.test(surcharge) || /^\$0(?:\.0+)?$/.test(surcharge))) surcharge = ''
    let courtCost = noCourtCost ? '' : cleanStr(row.courtCost, 40)
    if (courtCost && !moneyRe.test(courtCost)) return { ok: false, error: `Fine schedule row ${i + 1} has an invalid court cost.` }
    let id = cleanStr(row.id, 120) || `shared-fine-${i + 1}`; if (seenFine.has(id)) id = `${id}-${i + 1}`; seenFine.add(id)
    const sourceType = ['csv','excel','pdf','image','manual'].includes(String(row.sourceType)) ? String(row.sourceType) : 'manual'
    fineSchedule.push({
      id, statute, statuteTitle: cleanStr(row.statuteTitle, 300), ordinance, tier: cleanStr(row.tier, 80), offense, fine, surcharge, courtCost,
      mustAppear, noCourtCost, speedBand: cleanStr(row.speedBand, 60), notes: cleanStr(row.notes, 500), sourceName: cleanStr(row.sourceName, 200), sourceType,
      flaggedAtActivation: Array.isArray(row.flaggedAtActivation) ? row.flaggedAtActivation.slice(0, 20).map((x) => String(x).slice(0, 120)) : [],
      activatedAt: cleanStr(row.activatedAt, 40) || raw.generatedAt,
    })
  }
  const profile = {
    schema: 1, id: cleanStr(p.id, 80) || slugPart(name), name, shortName: cleanStr(p.shortName, 60) || name,
    city: cleanStr(p.city, 80), state: cleanStr(p.state, 20), courtCost: p.courtCost, schoolZoneAdd: p.schoolZoneAdd,
    speedBands, ordinances: { traffic: cleanStr(p.ordinances.traffic, 60), criminal: cleanStr(p.ordinances.criminal, 60) },
    notes: cleanStr(p.notes, 300), courtPresets, ...(cleanStr(p.revision, 40) ? { revision: cleanStr(p.revision, 40) } : {}),
  }
  const snapshot = { schema: 1, generatedAt: raw.generatedAt, profile, fineSchedule }
  const bytes = encoder.encode(JSON.stringify(snapshot)).byteLength
  if (bytes > MAX_PROVISIONING_JSON_BYTES) return { ok: false, error: 'Department profile payload is too large (maximum 2 MB).' }
  return { ok: true, snapshot, bytes }
}
function b64ToBytes(text: string): Uint8Array {
  const bin = atob(text); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out
}
function bytesToB64(bytes: Uint8Array): string { let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return btoa(bin) }
async function provisioningKey(): Promise<CryptoKey> {
  if (!PROVISIONING_KEY_B64) throw new Error('Department provisioning key is not configured.')
  const raw = b64ToBytes(PROVISIONING_KEY_B64)
  if (raw.length !== 32) throw new Error('Department provisioning key is invalid.')
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}
async function encryptProvisioningSnapshot(snapshot: Record<string, unknown>, bindingId: string): Promise<{ ciphertext: string; iv: string; hash: string; size: number }> {
  const json = JSON.stringify(snapshot)
  const bytes = encoder.encode(json)
  const hash = await sha256Hex(json)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await provisioningKey()
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(bindingId) }, key, bytes)
  return { ciphertext: bytesToB64(new Uint8Array(cipher)), iv: bytesToB64(iv), hash, size: bytes.byteLength }
}
async function decryptProvisioningSnapshot(ciphertextB64: string, ivB64: string, bindingId: string, expectedHash: string): Promise<Record<string, unknown>> {
  const key = await provisioningKey()
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(ivB64), additionalData: encoder.encode(bindingId) }, key, b64ToBytes(ciphertextB64))
  const text = new TextDecoder().decode(clear)
  const hash = await sha256Hex(text)
  if (hash !== expectedHash) throw new Error('Department profile integrity check failed.')
  let raw: unknown; try { raw = JSON.parse(text) } catch { throw new Error('Department profile payload is malformed.') }
  const validated = validateProvisioningSnapshot(raw)
  if (!validated.ok) throw new Error(validated.error)
  return validated.snapshot
}
async function getAuthUser(authHeader: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: authHeader }, signal: AbortSignal.timeout(10000) })
    if (!res.ok) return null
    const data = await res.json().catch(() => null)
    return data && typeof data === 'object' ? data as Record<string, unknown> : null
  } catch { return null }
}
async function serviceSelect(path: string): Promise<unknown[]> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: SERVICE_HEADERS, signal: AbortSignal.timeout(10000) })
  if (!res.ok) throw new Error(`service select failed (${res.status})`)
  const data = await res.json().catch(() => null)
  return Array.isArray(data) ? data : []
}
async function servicePatch(path: string, patch: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { method: 'PATCH', headers: { ...SERVICE_HEADERS, Prefer: 'return=minimal' }, body: JSON.stringify(patch), signal: AbortSignal.timeout(10000) })
    return res.ok
  } catch { return false }
}
async function appendAudit(actorId: string | null, action: string, targetType: string, targetId: string, metadata: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/audit_log`, { method: 'POST', headers: { ...SERVICE_HEADERS, Prefer: 'return=minimal' }, body: JSON.stringify({ actor_id: actorId, action, target_type: targetType, target_id: targetId, metadata }), signal: AbortSignal.timeout(8000) })
  } catch { /* best-effort */ }
}
async function getRetentionConfig(): Promise<{ installationDays: number; recoveryDays: number }> {
  try {
    const rows = await serviceSelect('app_config?key=eq.department_provisioning_retention&select=value') as Array<{ value?: { installation_days?: number; recovery_days?: number } }>
    const v = rows[0]?.value || {}
    return { installationDays: Math.max(1, Math.min(3650, Number(v.installation_days) || 30)), recoveryDays: Math.max(1, Math.min(365, Number(v.recovery_days) || 7)) }
  } catch { return { installationDays: 30, recoveryDays: 7 } }
}
type ProvisioningAuthorization = { error: { status: number; body: Record<string, unknown> } } | { user: Record<string, unknown>; invitation: Record<string, unknown>; payload: Record<string, unknown> }
async function authorizeProvisioning(req: Request, invitationId: string): Promise<ProvisioningAuthorization> {
  const auth = req.headers.get('Authorization') || ''
  if (!auth.startsWith('Bearer ')) return { error: { status: 401, body: { error: 'authentication_required', message: 'Sign in to retrieve your department profile.' } } }
  const user = await getAuthUser(auth)
  if (!user || typeof user.id !== 'string') return { error: { status: 401, body: { error: 'authentication_required', message: 'Sign in to retrieve your department profile.' } } }
  if (!(user.email_confirmed_at || user.confirmed_at)) return { error: { status: 403, body: { error: 'not_authorized', message: 'Verify your email address before installing the department profile.' } } }
  const email = String(user.email || '').trim().toLowerCase()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invitationId)) return { error: { status: 400, body: { error: 'invalid_invitation', message: 'Invalid invitation identifier.' } } }
  const invitations = await serviceSelect(`invitations?id=eq.${encodeURIComponent(invitationId)}&select=id,status,recipient_email,recipient_name,access_kind,access_days,redemption_expires_at,membership_expires_at,redeemed_by,redeemed_at`) as Array<Record<string, unknown>>
  const invitation = invitations[0]
  if (!invitation || invitation.status !== 'redeemed' || invitation.redeemed_by !== user.id || String(invitation.recipient_email || '').trim().toLowerCase() !== email) {
    return { error: { status: 403, body: { error: 'not_authorized', message: 'This department profile is not available for this account.' } } }
  }
  const payloads = await serviceSelect(`department_provisioning_payloads?invitation_id=eq.${encodeURIComponent(invitationId)}&select=*`) as Array<Record<string, unknown>>
  const payload = payloads[0]
  if (!payload) return { error: { status: 404, body: { error: 'profile_unavailable', message: 'No department profile is associated with this invitation.' } } }
  return { user, invitation, payload }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  if (req.method !== 'POST') return json(req, 405, { error: 'method_not_allowed' })
  const parsed = await readJsonBody(req, 3_000_000)
  if (!parsed.ok) return json(req, parsed.status, { error: 'invalid_request' })
  const body = parsed.body
  const action = String(body.action || '')
  const profilePayloadAction = action === 'admin_create_invitation' || action === 'admin_approve'
  if (!profilePayloadAction && parsed.bytes > 20000) return json(req, 413, { error: 'payload_too_large' })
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

    if (action === 'admin_create_invitation') {
      const auth = req.headers.get('Authorization') || ''
      if (!auth.startsWith('Bearer ')) return json(req, 401, { error: 'authentication_required', message: 'Administrator sign-in required.' })
      const idempotencyKey = String(body.idempotency_key || '')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idempotencyKey)) return json(req, 400, { error: 'invalid_idempotency_key', message: 'A valid idempotency key is required.' })
      const includeProfile = body.include_department_profile === true
      let profileFields: { name: string; ciphertext: string; iv: string; hash: string; size: number; bindingId: string } | null = null
      if (includeProfile) {
        const validated = validateProvisioningSnapshot(body.profile_snapshot)
        if (!validated.ok) return json(req, 400, { error: 'invalid_department_profile', message: validated.error })
        try {
          const bindingId = crypto.randomUUID()
          const encrypted = await encryptProvisioningSnapshot(validated.snapshot, bindingId)
          profileFields = { name: String((validated.snapshot.profile as Record<string, unknown>).name || '').slice(0, 120), ...encrypted, bindingId }
        } catch (err) {
          console.error('department_profile_encryption_failed', String((err as Error)?.message || 'error').slice(0, 140))
          return json(req, 503, { error: 'provisioning_unavailable', message: 'Department profile provisioning is temporarily unavailable.' })
        }
      }
      const accessKind = String(body.access_kind || 'beta')
      const accessDays = accessKind === 'complimentary' ? null : (body.access_days === null || body.access_days === undefined ? 60 : Number(body.access_days))
      const redemptionDays = body.redemption_days === null || body.redemption_days === undefined ? 14 : Number(body.redemption_days)
      if (accessKind !== 'beta' && accessKind !== 'complimentary') return json(req, 400, { error: 'invalid_access_kind', message: 'Invalid access kind.' })
      if (accessKind === 'beta' && (!Number.isInteger(accessDays) || accessDays < 1 || accessDays > 3650)) return json(req, 400, { error: 'invalid_duration', message: 'Choose a valid beta duration.' })
      if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
      const actor = await getAuthUser(auth)
      const actorId = actor && typeof actor.id === 'string' ? actor.id : null
      const rpc = await callRpcAsUser<Record<string, unknown>>('admin_create_invitation_v2', auth, {
        p_recipient_name: typeof body.recipient_name === 'string' ? body.recipient_name : null,
        p_recipient_email: typeof body.recipient_email === 'string' ? body.recipient_email : '',
        p_agency_name: typeof body.agency_name === 'string' ? body.agency_name : null,
        p_state_id: 'ks', p_access_kind: accessKind, p_access_days: accessDays, p_redemption_days: redemptionDays,
        p_notes: typeof body.notes === 'string' ? body.notes : null, p_idempotency_key: idempotencyKey,
        p_include_department_profile: includeProfile, p_department_name: profileFields?.name ?? null,
        p_profile_ciphertext: profileFields?.ciphertext ?? null, p_profile_iv: profileFields?.iv ?? null,
        p_profile_hash: profileFields?.hash ?? null, p_profile_size: profileFields?.size ?? null, p_binding_id: profileFields?.bindingId ?? null,
      })
      if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
      if (!rpc.ok || !rpc.data) return json(req, rpc.status === 400 ? 400 : 500, { error: 'invitation_create_failed', message: sanitizeProviderError(rpc.message || 'Invitation could not be created.', 300) })
      const invData = rpc.data
      if (invData.alreadyExists === true || !invData.token) return json(req, 200, { ok: true, alreadyExists: true, ...invData })
      const invEmail: InvitationEmail = {
        id: String(invData.id), access_kind: accessKind, access_days: accessDays, redemption_expires_at: String(invData.redemptionExpiresAt),
        token: String(invData.token), recipient_email: String(invData.recipientEmail), recipient_name: typeof invData.recipientName === 'string' ? invData.recipientName : null,
        department_profile_included: invData.departmentProfileIncluded === true,
        department_profile_name: typeof invData.departmentProfileName === 'string' ? invData.departmentProfileName : null,
        source: 'manual',
      }
      const delivery = await deliverInvitationEmail(actorId, invEmail)
      const invitation = {
        id: invEmail.id, recipientName: invData.recipientName ?? null, recipientEmail: invData.recipientEmail ?? null, agencyName: invData.agencyName ?? null,
        accessKind, accessDays, redemptionExpiresAt: invData.redemptionExpiresAt ?? null, notes: invData.notes ?? null,
        departmentProfileIncluded: invEmail.department_profile_included, departmentProfileName: invEmail.department_profile_name ?? null,
        emailAttemptCount: typeof invData.emailAttemptCount === 'number' ? invData.emailAttemptCount : 1,
      }
      return json(req, 200, {
        ok: true, alreadyExists: false, id: invEmail.id, token: invEmail.token, recipientName: invitation.recipientName, recipientEmail: invitation.recipientEmail,
        agencyName: invitation.agencyName, accessKind, accessDays, redemptionExpiresAt: invitation.redemptionExpiresAt, notes: invitation.notes,
        departmentProfileIncluded: invitation.departmentProfileIncluded, departmentProfileName: invitation.departmentProfileName,
        emailAttemptCount: invitation.emailAttemptCount, invitation, emailDelivery: delivery,
      })
    }

    if (action === 'admin_send_invitation') {
      const auth = req.headers.get('Authorization') || ''
      if (!auth.startsWith('Bearer ')) return json(req, 401, { error: 'authentication_required', message: 'Administrator sign-in required.' })
      const invitationId = String(body.invitation_id || '')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(invitationId)) return json(req, 400, { error: 'invalid_invitation_id', message: 'Invalid invitation ID.' })
      const redemptionDays = body.redemption_days === null || body.redemption_days === undefined ? 14 : Number(body.redemption_days)
      if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
      const actor = await getAuthUser(auth)
      const actorId = actor && typeof actor.id === 'string' ? actor.id : null
      const rpc = await callRpcAsUser<Record<string, unknown>>('admin_prepare_invitation_email_send', auth, { p_id: invitationId, p_redemption_days: redemptionDays })
      if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
      if (!rpc.ok || !rpc.data?.token) return json(req, rpc.status === 400 ? 400 : 500, { error: 'send_failed', message: sanitizeProviderError(rpc.message || 'Invitation could not be prepared for sending.', 300) })
      let requestId: string | undefined
      try {
        const reqs = await serviceSelect(`beta_invitation_requests?invitation_id=eq.${encodeURIComponent(invitationId)}&select=id,status`) as Array<Record<string, unknown>>
        const linked = reqs.find((row) => row.status === 'approved' || row.status === 'invitation_sent')
        if (linked?.id) requestId = String(linked.id)
      } catch { /* linked request update is best effort */ }
      const data = rpc.data
      const invEmail: InvitationEmail = {
        id: invitationId, access_kind: (data.accessKind === 'complimentary' ? 'complimentary' : 'beta'), access_days: typeof data.accessDays === 'number' ? data.accessDays : null,
        redemption_expires_at: String(data.redemptionExpiresAt), token: String(data.token), recipient_email: String(data.recipientEmail),
        recipient_name: typeof data.recipientName === 'string' ? data.recipientName : null,
        department_profile_included: data.departmentProfileIncluded === true,
        department_profile_name: typeof data.departmentProfileName === 'string' ? data.departmentProfileName : null,
        source: requestId ? 'request' : 'manual',
      }
      const delivery = await deliverInvitationEmail(actorId, invEmail, requestId)
      const invitation = {
        id: invitationId, recipientName: data.recipientName ?? null, recipientEmail: data.recipientEmail ?? null, agencyName: data.agencyName ?? null,
        accessKind: invEmail.access_kind, accessDays: invEmail.access_days, redemptionExpiresAt: data.redemptionExpiresAt ?? null, notes: data.notes ?? null,
        departmentProfileIncluded: invEmail.department_profile_included, departmentProfileName: invEmail.department_profile_name ?? null,
        emailAttemptCount: typeof data.emailAttemptCount === 'number' ? data.emailAttemptCount : 1,
      }
      return json(req, 200, {
        ok: true, alreadyExists: false, id: invitationId, token: invEmail.token, recipientName: invitation.recipientName, recipientEmail: invitation.recipientEmail,
        agencyName: invitation.agencyName, accessKind: invitation.accessKind, accessDays: invitation.accessDays, redemptionExpiresAt: invitation.redemptionExpiresAt,
        notes: invitation.notes, departmentProfileIncluded: invitation.departmentProfileIncluded, departmentProfileName: invitation.departmentProfileName,
        emailAttemptCount: invitation.emailAttemptCount, invitation, emailDelivery: delivery,
      })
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
        if (accessKind !== 'beta' && accessKind !== 'complimentary') return json(req, 400, { error: 'invalid_access_kind', message: 'Invalid access kind.' })
        if (accessKind === 'beta' && (!Number.isInteger(accessDays) || accessDays < 1 || accessDays > 3650)) return json(req, 400, { error: 'invalid_duration', message: 'Choose a valid beta duration.' })
        if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
        const includeProfile = body.include_department_profile === true
        let profileFields: { name: string; ciphertext: string; iv: string; hash: string; size: number; bindingId: string } | null = null
        if (includeProfile) {
          const validated = validateProvisioningSnapshot(body.profile_snapshot)
          if (!validated.ok) return json(req, 400, { error: 'invalid_department_profile', message: validated.error })
          try {
            const bindingId = crypto.randomUUID()
            const encrypted = await encryptProvisioningSnapshot(validated.snapshot, bindingId)
            profileFields = { name: String((validated.snapshot.profile as Record<string, unknown>).name || '').slice(0, 120), ...encrypted, bindingId }
          } catch (err) {
            console.error('department_profile_encryption_failed', String((err as Error)?.message || 'error').slice(0, 140))
            return json(req, 503, { error: 'provisioning_unavailable', message: 'Department profile provisioning is temporarily unavailable.' })
          }
        }
        const rpc = await callRpcAsUser<{ alreadyApproved?: boolean; request_id?: string; status?: string; invitation_id?: string; email_delivery_status?: string; invitation?: InvitationEmail }>('admin_approve_beta_request', auth, {
          p_request_id: requestId, p_access_kind: accessKind, p_access_days: accessDays, p_redemption_days: redemptionDays, p_notes: typeof body.notes === 'string' ? body.notes : null,
          p_include_department_profile: includeProfile, p_department_name: profileFields?.name ?? null, p_profile_ciphertext: profileFields?.ciphertext ?? null,
          p_profile_iv: profileFields?.iv ?? null, p_profile_hash: profileFields?.hash ?? null, p_profile_size: profileFields?.size ?? null, p_binding_id: profileFields?.bindingId ?? null,
        })
        if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
        if (!rpc.ok || !rpc.data) return json(req, rpc.status === 400 ? 400 : 500, { error: 'approval_failed', message: (rpc.message || 'Request could not be approved.').slice(0, 300) })
        if (rpc.data.alreadyApproved) return json(req, 200, { ok: true, alreadyApproved: true, request_id: requestId, status: rpc.data.status || 'approved', email_status: rpc.data.email_delivery_status || 'unknown' })
        const inv = rpc.data.invitation
        if (!inv?.id || !inv?.token || !inv?.recipient_email) return json(req, 500, { error: 'approval_failed', message: 'Invitation could not be prepared.' })
        const delivery = await finalizeInvitationDelivery(requestId, inv)
        return json(req, 200, { ok: true, alreadyApproved: false, request_id: requestId, status: delivery.status, email_status: delivery.email_delivery_status, email_provider_id: delivery.email_provider_id, error: delivery.email_delivery_error, emailDelivery: delivery.emailDelivery, department_profile_included: !!inv.department_profile_included, department_profile_name: inv.department_profile_name || null })
      }
      const redemptionDays = body.redemption_days === null || body.redemption_days === undefined ? 14 : Number(body.redemption_days)
      if (!Number.isInteger(redemptionDays) || redemptionDays < 1 || redemptionDays > 365) return json(req, 400, { error: 'invalid_redemption_days', message: 'Redemption window must be between 1 and 365 days.' })
      const rpc = await callRpcAsUser<{ request_id?: string; status?: string; invitation?: InvitationEmail }>('admin_reissue_beta_request_invitation', auth, { p_request_id: requestId, p_redemption_days: redemptionDays })
      if (rpc.status === 401 || rpc.status === 403) return json(req, 403, { error: 'admin_required', message: 'Administrator access with verified MFA is required.' })
      if (!rpc.ok || !rpc.data?.invitation?.token) return json(req, rpc.status === 400 ? 400 : 500, { error: 'resend_failed', message: (rpc.message || 'Invitation could not be reissued.').slice(0, 300) })
      const delivery = await finalizeInvitationDelivery(requestId, rpc.data.invitation)
      return json(req, 200, { ok: true, request_id: requestId, status: delivery.status, email_status: delivery.email_delivery_status, email_provider_id: delivery.email_provider_id, error: delivery.email_delivery_error, emailDelivery: delivery.emailDelivery, department_profile_included: !!rpc.data.invitation.department_profile_included, department_profile_name: rpc.data.invitation.department_profile_name || null })
    }

    if (action === 'profile_get') {
      const invitationId = String(body.invitation_id || '')
      const authz = await authorizeProvisioning(req, invitationId)
      if ('error' in authz) return json(req, authz.error.status, authz.error.body)
      const { user, invitation, payload } = authz
      const checked = await callRpcService<{ found?: boolean; status?: string; available?: boolean; already_installed?: boolean }>('department_provisioning_expire_if_needed', { p_invitation_id: invitationId })
      if (!checked.ok || !checked.data?.found) return json(req, 500, { error: 'temporarily_unavailable', message: 'Department profile availability could not be checked. Please retry.' })
      const effectiveStatus = checked.data.status || String(payload.status)
      if (effectiveStatus === 'revoked' || effectiveStatus === 'expired' || effectiveStatus === 'skipped_existing' || !checked.data.available) {
        if (effectiveStatus === 'installed') return json(req, 200, { ok: true, invitation_id: invitationId, department_name: payload.department_name, snapshot: null, already_installed: true, status: 'installed', payload_expires_at: payload.payload_expires_at || null })
        const msg = effectiveStatus === 'revoked'
          ? 'This department profile was revoked and is no longer available. Your membership and existing data are unchanged.'
          : effectiveStatus === 'expired'
            ? 'This department profile offer has expired and is no longer available. Your membership and existing data are unchanged.'
            : 'This department profile is no longer available. It may have been retained or installed already. Your membership and existing data are unchanged.'
        return json(req, 410, { error: 'profile_unavailable', status: effectiveStatus, message: msg })
      }
      if (!payload.profile_ciphertext || !payload.profile_iv) return json(req, 410, { error: 'profile_unavailable', message: 'This department profile is no longer available.' })
      try {
        const snapshot = await decryptProvisioningSnapshot(String(payload.profile_ciphertext), String(payload.profile_iv), String(payload.binding_id), String(payload.profile_hash))
        const wasAwaiting = effectiveStatus === 'awaiting_redemption'
        if (wasAwaiting) {
          const patch: Record<string, unknown> = { status: 'awaiting_installation', redeemed_at: payload.redeemed_at || new Date().toISOString() }
          if (!payload.payload_expires_at) { const ret = await getRetentionConfig(); patch.payload_expires_at = new Date(Date.now() + ret.installationDays * 86400000).toISOString() }
          await servicePatch(`department_provisioning_payloads?id=eq.${encodeURIComponent(String(payload.id))}&status=eq.awaiting_redemption`, patch)
          await appendAudit(String(user.id), 'department_profile.retrieval_authorized', 'invitation', String(invitation.id), { department_name: payload.department_name })
        }
        return json(req, 200, { ok: true, invitation_id: invitationId, department_name: payload.department_name, snapshot, already_installed: effectiveStatus === 'installed', status: effectiveStatus, payload_expires_at: payload.payload_expires_at || null })
      } catch (err) {
        console.error('department_profile_decrypt_failed', String((err as Error)?.message || 'error').slice(0, 140))
        return json(req, 500, { error: 'profile_unavailable', message: 'The department profile could not be verified. Your membership and existing data are unchanged. Please retry or contact support@cophub.app.' })
      }
    }

    if (action === 'profile_ack') {
      const invitationId = String(body.invitation_id || '')
      const outcome = String(body.outcome || '')
      if (!['installed', 'skipped_existing', 'failed'].includes(outcome)) return json(req, 400, { error: 'invalid_outcome', message: 'Invalid provisioning outcome.' })
      const authz = await authorizeProvisioning(req, invitationId)
      if ('error' in authz) return json(req, authz.error.status, authz.error.body)
      const { user, invitation, payload } = authz
      const rpc = await callRpcService<{ status?: string; already_installed?: boolean; department_name?: string }>('department_provisioning_ack', {
        p_invitation_id: invitationId, p_user_id: user.id, p_outcome: outcome,
        p_error: outcome === 'failed' ? String(body.error || 'Installation failed on this device.').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) : null,
      })
      if (!rpc.ok || !rpc.data) {
        const m = (rpc.message || '').slice(0, 220)
        if (/not available|no longer available|expired|revoked|declined/i.test(m)) return json(req, 410, { error: 'profile_unavailable', message: m || 'This department profile is no longer available.' })
        return json(req, 500, { error: 'confirmation_failed', message: 'Your choice could not be confirmed by the server. Please retry.' })
      }
      const actionName = outcome === 'installed' ? 'department_profile.installed' : outcome === 'skipped_existing' ? 'department_profile.skipped_existing' : 'department_profile.install_failed'
      await appendAudit(String(user.id), actionName, 'invitation', String(invitation.id), { department_name: rpc.data.department_name || payload.department_name, ...(rpc.data.already_installed ? { idempotent: true } : {}) })
      return json(req, 200, { ok: true, status: rpc.data.status || outcome, already_installed: !!rpc.data.already_installed })
    }

    return json(req, 400, { error: 'unknown_action' })
  } catch (err) {
    console.error('beta_request_unhandled', String((err as Error)?.message || 'error').slice(0, 160))
    return json(req, 503, { error: 'temporarily_unavailable', message: 'Service temporarily unavailable. Please try again later.' })
  }
})
