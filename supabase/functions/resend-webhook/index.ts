// Supabase Edge Function: resend-webhook
// Receives Resend/Svix delivery events for invitation emails. Verifies the
// Svix HMAC-SHA256 signature against RESEND_WEBHOOK_SECRET before processing.
// Events are deduplicated and ordered atomically by the database RPC.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const WEBHOOK_SECRETS = (Deno.env.get('RESEND_WEBHOOK_SECRET') || '').split(',').map((s) => s.trim()).filter(Boolean)
const encoder = new TextEncoder()
const SERVICE_HEADERS = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
}
function b64ToBytes(text: string): Uint8Array | null {
  try {
    const bin = atob(text)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch { return null }
}
function bytesToB64(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin)
}
function timingSafeEqualText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
async function verifySvixSignature(secretRaw: string, id: string, timestamp: string, rawBody: string, signatureHeader: string): Promise<boolean> {
  const secret = secretRaw.startsWith('whsec_') ? secretRaw.slice('whsec_'.length) : secretRaw
  const secretBytes = b64ToBytes(secret)
  if (!secretBytes || secretBytes.length < 16) return false
  const ts = Number(timestamp)
  if (!Number.isFinite(ts)) return false
  const nowSec = Math.floor(Date.now() / 1000)
  if (Math.abs(nowSec - ts) > 300) return false
  const key = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signed = `${id}.${timestamp}.${rawBody}`
  const expected = bytesToB64(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(signed))))
  for (const part of signatureHeader.split(' ')) {
    const idx = part.indexOf(',')
    if (idx <= 0) continue
    const version = part.slice(0, idx), signature = part.slice(idx + 1)
    if (version === 'v1' && timingSafeEqualText(expected, signature)) return true
  }
  return false
}
function sanitize(value: unknown, max = 420): string {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
}
function eventErrorText(type: string, data: Record<string, unknown>): string | null {
  if (type === 'email.bounced') {
    const bounce = data.bounce && typeof data.bounce === 'object' ? data.bounce as Record<string, unknown> : {}
    return sanitize(bounce.message || bounce.description || bounce.reason || data.reason || 'Message bounced by recipient mail server.')
  }
  if (type === 'email.failed') {
    const failed = data.failed && typeof data.failed === 'object' ? data.failed as Record<string, unknown> : {}
    return sanitize(failed.message || failed.reason || data.error || data.reason || 'Email delivery failed.')
  }
  if (type === 'email.delivery_delayed') {
    const delayed = data.delivery_delay && typeof data.delivery_delay === 'object' ? data.delivery_delay as Record<string, unknown> : {}
    return sanitize(delayed.message || delayed.reason || 'Delivery delayed by recipient mail server.')
  }
  if (type === 'email.complained') return 'Recipient marked the message as spam.'
  return null
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })
  if (WEBHOOK_SECRETS.length === 0) return json(503, { error: 'webhook_not_configured', message: 'Resend webhook signing secret is not configured.' })
  const id = (req.headers.get('svix-id') || '').trim()
  const timestamp = (req.headers.get('svix-timestamp') || '').trim()
  const signature = (req.headers.get('svix-signature') || '').trim()
  if (!id || !timestamp || !signature) return json(401, { error: 'invalid_signature' })
  let raw = ''
  try { raw = await req.text() } catch { return json(400, { error: 'invalid_payload' }) }
  if (raw.length === 0 || raw.length > 262144) return json(413, { error: 'payload_too_large' })
  let verified = false
  for (const secret of WEBHOOK_SECRETS) {
    try { if (await verifySvixSignature(secret, id, timestamp, raw, signature)) { verified = true; break } } catch { /* try next secret */ }
  }
  if (!verified) return json(401, { error: 'invalid_signature' })
  let body: Record<string, unknown>
  try { body = JSON.parse(raw) as Record<string, unknown>; if (!body || typeof body !== 'object') throw new Error('bad') } catch { return json(400, { error: 'invalid_payload' }) }
  const type = typeof body.type === 'string' ? body.type.slice(0, 100) : ''
  if (!type) return json(400, { error: 'invalid_payload' })
  const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data as Record<string, unknown> : {}
  const providerMessageId = typeof data.email_id === 'string' ? data.email_id : (typeof data.id === 'string' ? data.id : '')
  const eventAtRaw = typeof body.created_at === 'string' ? body.created_at : (typeof data.created_at === 'string' ? data.created_at : '')
  const eventAtDate = eventAtRaw ? new Date(eventAtRaw) : new Date()
  const eventAt = Number.isFinite(eventAtDate.getTime()) ? eventAtDate.toISOString() : new Date().toISOString()
  const errorText = eventErrorText(type, data)
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/process_invitation_email_webhook`, {
      method: 'POST', headers: SERVICE_HEADERS, signal: AbortSignal.timeout(12000),
      body: JSON.stringify({ p_event_id: id, p_event_type: type, p_provider_message_id: providerMessageId || null, p_event_at: eventAt, p_error: errorText }),
    })
    const result = await res.json().catch(() => null)
    if (!res.ok) {
      console.error('resend_webhook_process_failed', res.status, sanitize(result?.message || result?.error || 'rpc error', 160))
      return json(500, { error: 'processing_failed' })
    }
    return json(200, { ok: true, result })
  } catch (err) {
    console.error('resend_webhook_unavailable', String((err as Error)?.name || 'error').slice(0, 80))
    return json(503, { error: 'temporarily_unavailable' })
  }
})
