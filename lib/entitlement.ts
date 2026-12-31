// Signed entitlement tokens for offline premium authorization.
// Tokens are ES256 (ECDSA P-256 + SHA-256) JWTs issued by the Supabase Edge
// Function `entitlement-token`. Only the public JWK is embedded in the app;
// the signing key stays server-side. Offline verification cannot be perfectly
// tamper-proof on a fully client-controlled device, and remote revocation
// cannot take effect until the device reconnects and refreshes.
import { BRAND } from './branding'

export type EntitlementTier = 'free' | 'beta' | 'pro' | 'complimentary'

export type EntitlementClaims = {
  sub: string
  email: string | null
  tier: EntitlementTier
  stateId: string
  membershipExpiresAt: number | null
  did: string | null
  iat: number
  exp: number
  iss: typeof BRAND.issuer
}

export type EntitlementVerification = {
  valid: boolean
  claims?: EntitlementClaims
  expired?: boolean
  error?: string
}

const TIERS: EntitlementTier[] = ['free', 'beta', 'pro', 'complimentary']

function decodeBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4)
  let bytes: Uint8Array<ArrayBuffer>
  if (typeof atob === 'function') {
    const bin = atob(b64)
    bytes = new Uint8Array(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  } else {
    const buf = (globalThis as unknown as { Buffer: { from: (s: string, e: string) => Uint8Array } }).Buffer.from(b64, 'base64')
    bytes = new Uint8Array(new ArrayBuffer(buf.length))
    bytes.set(buf)
  }
  return bytes
}

function decodeJsonPart(part: string): Record<string, unknown> | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(decodeBase64Url(part))
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function parseEntitlementToken(token: string): { header: Record<string, unknown>; claims: EntitlementClaims } | null {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 3 || parts.some((p) => !p)) return null
  const header = decodeJsonPart(parts[0])
  const raw = decodeJsonPart(parts[1])
  if (!header || !raw) return null
  if (typeof raw.sub !== 'string' || !raw.sub) return null
  if (typeof raw.tier !== 'string' || !TIERS.includes(raw.tier as EntitlementTier)) return null
  if (typeof raw.exp !== 'number' || typeof raw.iat !== 'number') return null
  if (raw.iss !== BRAND.issuer) return null
  const membershipExpiresAt = raw.membershipExpiresAt === null || raw.membershipExpiresAt === undefined ? null : Number(raw.membershipExpiresAt)
  if (membershipExpiresAt !== null && !Number.isFinite(membershipExpiresAt)) return null
  return {
    header,
    claims: {
      sub: raw.sub,
      email: typeof raw.email === 'string' ? raw.email : null,
      tier: raw.tier as EntitlementTier,
      stateId: typeof raw.stateId === 'string' ? raw.stateId : 'ks',
      membershipExpiresAt,
      did: typeof raw.did === 'string' && raw.did ? raw.did : null,
      iat: raw.iat,
      exp: raw.exp,
      iss: BRAND.issuer,
    },
  }
}

/** Verify an entitlement token against the embedded public JWK and current time. */
export async function verifyEntitlementToken(
  token: string,
  publicJwk: JsonWebKey | null | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
  expectedDeviceId?: string | null,
): Promise<EntitlementVerification> {
  const parsed = parseEntitlementToken(token)
  if (!parsed) return { valid: false, error: 'malformed token' }
  if (parsed.header.alg !== 'ES256') return { valid: false, error: 'unsupported algorithm' }
  if (!publicJwk) return { valid: false, error: 'entitlement public key not configured' }
  const parts = token.split('.')
  try {
    const subtle = globalThis.crypto?.subtle
    if (!subtle) return { valid: false, error: 'Web Crypto unavailable' }
    const key = await subtle.importKey('jwk', publicJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const signature = decodeBase64Url(parts[2])
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
    if (!ok) return { valid: false, error: 'signature mismatch' }
  } catch {
    return { valid: false, error: 'signature verification failed' }
  }
  const claims = parsed.claims
  if (claims.exp <= nowSeconds) return { valid: false, expired: true, claims, error: 'entitlement expired' }
  if (claims.tier !== 'free' && claims.membershipExpiresAt !== null && claims.membershipExpiresAt <= nowSeconds) {
    return { valid: false, expired: true, claims, error: 'membership expired' }
  }
  if (claims.iat > nowSeconds + 300) return { valid: false, claims, error: 'token issued in the future' }
  if (claims.tier !== 'free') {
    if (!claims.did) return { valid: false, claims, error: 'device binding missing' }
    if (expectedDeviceId !== undefined && claims.did !== expectedDeviceId) return { valid: false, claims, error: 'device mismatch' }
  }
  return { valid: true, claims }
}

/** Effective entitlement: tier only counts while the token and membership are unexpired. */
export function effectiveTierFromClaims(claims: EntitlementClaims | null | undefined, nowSeconds = Math.floor(Date.now() / 1000)): EntitlementTier {
  if (!claims) return 'free'
  if (claims.exp <= nowSeconds) return 'free'
  if (claims.tier !== 'free' && claims.membershipExpiresAt !== null && claims.membershipExpiresAt <= nowSeconds) return 'free'
  return claims.tier
}

export function isPremiumTier(tier: EntitlementTier): boolean {
  return tier === 'beta' || tier === 'pro' || tier === 'complimentary'
}

export function entitlementLabel(tier: EntitlementTier): string {
  switch (tier) {
    case 'beta': return 'Beta Tester'
    case 'pro': return BRAND.membership.pro
    case 'complimentary': return 'Complimentary Pro'
    default: return BRAND.membership.free
  }
}
