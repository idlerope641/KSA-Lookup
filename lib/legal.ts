// Legal document runtime helpers (published documents, acceptance state, offline
// queue). Drafts never enter this module's public fetch path: the server only
// returns published/effective documents from legal_public_documents().
import { APP_ENV } from './app-env'

export const LEGAL_INTERFACE_VERSION = 'legal-ui-v1'
export const LEGAL_LOCAL_KEY = 'ksa.legal.state.v1'
export const LEGAL_DOCS_CACHE_KEY = 'ksa.legal.published.v1'
export const LEGAL_SERVER_ACCEPTANCE_CACHE_KEY = 'ksa.legal.serverAcceptances.v1'
export const LEGAL_CHANGED_EVENT = 'cophub-legal-changed'
export const LEGAL_CORE_CONTEXT = 'core'
export const LEGAL_BETA_CONTEXT = 'private_beta'

export type LegalAcceptanceType = 'acceptance' | 'acknowledgment' | 'separate_checkout_consent_future'
export type LegalDocument = {
  document_key: string
  version: string
  title: string
  short_title: string
  slug: string
  content_md: string
  content_hash: string
  effective_date: string
  requires_acceptance: boolean
  acceptance_type: LegalAcceptanceType
  required_contexts: string[]
  audience: string[]
  public_page: boolean
  footer_order: number | null
}

export type LegalAcceptance = {
  document_key: string
  document_version: string
  content_hash: string
  acceptance_type: LegalAcceptanceType
  app_environment: 'beta' | 'production'
  interface_version: string
  accepted_at: string
  server_verified: boolean
  origin: 'authenticated-server' | 'authenticated-cached' | 'anonymous-local' | 'pending-sync'
}

export type PendingAcceptance = {
  document_key: string
  document_version: string
  content_hash: string
  queued_at: string
}

export type LegalLocalState = {
  anonymous: LegalAcceptance[]
  pending: PendingAcceptance[]
}
type ServerCache = { userId: string | null; acceptances: LegalAcceptance[]; cachedAt: string | null }
type DocsCache = { fetchedAt: string; documents: LegalDocument[] }

const DOC_KEYS = ['terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer', 'acceptable_use_policy', 'subscription_refund_policy', 'private_beta_testing_agreement']
const ACCEPTANCE_TYPES: LegalAcceptanceType[] = ['acceptance', 'acknowledgment', 'separate_checkout_consent_future']
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/
const HASH_RE = /^[0-9a-f]{64}$/

function storage(): Storage | null {
  try { return typeof window !== 'undefined' ? window.localStorage : null } catch { return null }
}
function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
function validIso(v: unknown): v is string {
  return typeof v === 'string' && ISO_RE.test(v) && !Number.isNaN(Date.parse(v))
}

export function legalEnvironment(): 'beta' | 'production' {
  return APP_ENV === 'beta' ? 'beta' : 'production'
}

export function normalizeLegalDocument(raw: unknown): LegalDocument | null {
  if (!isObj(raw)) return null
  const o = raw as Record<string, unknown>
  const key = String(o.document_key || '')
  const version = String(o.version || '')
  const hash = String(o.content_hash || '')
  const content = String(o.content_md ?? o.contentMarkdown ?? '')
  const effective = String(o.effective_date || '').slice(0, 10)
  const acceptanceType = String(o.acceptance_type || '') as LegalAcceptanceType
  if (!DOC_KEYS.includes(key) || !/^\d+\.\d+(?:\.\d+){0,2}$/.test(version) || !HASH_RE.test(hash) || content.length < 20) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effective) || Number.isNaN(Date.parse(effective + 'T00:00:00Z'))) return null
  if (!ACCEPTANCE_TYPES.includes(acceptanceType)) return null
  if (!Array.isArray(o.required_contexts) || !Array.isArray(o.audience)) return null
  return {
    document_key: key,
    version,
    title: String(o.title || ''),
    short_title: String(o.short_title || o.title || ''),
    slug: String(o.slug || ''),
    content_md: content,
    content_hash: hash,
    effective_date: effective,
    requires_acceptance: o.requires_acceptance !== false,
    acceptance_type: acceptanceType,
    required_contexts: o.required_contexts.filter((x): x is string => typeof x === 'string'),
    audience: o.audience.filter((x): x is string => typeof x === 'string'),
    public_page: o.public_page !== false,
    footer_order: typeof o.footer_order === 'number' ? o.footer_order : null,
  }
}

export function parsePublishedPayload(payload: unknown): LegalDocument[] {
  const container = isObj(payload) && 'documents' in payload ? payload.documents : payload
  if (!Array.isArray(container)) throw new Error('Published legal documents payload is malformed.')
  const docs: LegalDocument[] = []
  const seen = new Set<string>()
  for (const raw of container) {
    const doc = normalizeLegalDocument(raw)
    if (!doc) throw new Error('Published legal document entry is malformed.')
    if (seen.has(doc.document_key)) throw new Error('Duplicate published legal document key.')
    seen.add(doc.document_key)
    docs.push(doc)
  }
  return docs.sort((a, b) => (a.footer_order ?? 999) - (b.footer_order ?? 999) || a.document_key.localeCompare(b.document_key))
}

export function normalizeAcceptance(raw: unknown, origin: LegalAcceptance['origin']): LegalAcceptance | null {
  if (!isObj(raw)) return null
  const o = raw as Record<string, unknown>
  const key = String(o.document_key || '')
  const version = String(o.document_version || '')
  const hash = String(o.content_hash || o.document_hash || '')
  const type = String(o.acceptance_type || '') as LegalAcceptanceType
  const env = String(o.app_environment || '')
  const acceptedAt = String(o.accepted_at || '')
  if (!DOC_KEYS.includes(key) || !/^\d+\.\d+(?:\.\d+){0,2}$/.test(version) || !HASH_RE.test(hash) || !ACCEPTANCE_TYPES.includes(type)) return null
  if (env !== 'beta' && env !== 'production') return null
  if (!validIso(acceptedAt)) return null
  return {
    document_key: key,
    document_version: version,
    content_hash: hash,
    acceptance_type: type,
    app_environment: env,
    interface_version: String(o.interface_version || LEGAL_INTERFACE_VERSION),
    accepted_at: acceptedAt,
    server_verified: origin === 'authenticated-server' || origin === 'authenticated-cached',
    origin,
  }
}

function defaultLocalState(): LegalLocalState { return { anonymous: [], pending: [] } }

export function loadLocalLegalState(): LegalLocalState {
  const s = storage()
  if (!s) return defaultLocalState()
  try {
    const parsed = JSON.parse(s.getItem(LEGAL_LOCAL_KEY) || 'null') as { anonymous?: unknown[]; pending?: unknown[] } | null
    if (!parsed) return defaultLocalState()
    const anonymous = Array.isArray(parsed.anonymous) ? parsed.anonymous.map((a) => normalizeAcceptance(a, 'anonymous-local')).filter((a): a is LegalAcceptance => !!a) : []
    const pending = Array.isArray(parsed.pending) ? parsed.pending.map((p) => {
      if (!isObj(p)) return null
      const key = String(p.document_key || ''), version = String(p.document_version || ''), hash = String(p.content_hash || '')
      if (!DOC_KEYS.includes(key) || !/^\d+\.\d+(?:\.\d+){0,2}$/.test(version) || !HASH_RE.test(hash)) return null
      return { document_key: key, document_version: version, content_hash: hash, queued_at: validIso(p.queued_at) ? p.queued_at : new Date().toISOString() }
    }).filter((p): p is PendingAcceptance => !!p) : []
    return { anonymous, pending }
  } catch { return defaultLocalState() }
}

function saveLocalLegalState(state: LegalLocalState) {
  try { storage()?.setItem(LEGAL_LOCAL_KEY, JSON.stringify({ schema: 1, ...state })) } catch {}
  notifyLegalChanged()
}

export function notifyLegalChanged() {
  try { window.dispatchEvent(new CustomEvent(LEGAL_CHANGED_EVENT)) } catch {}
}

export function loadCachedPublished(): { documents: LegalDocument[]; fetchedAt: string | null } {
  const s = storage()
  if (!s) return { documents: [], fetchedAt: null }
  try {
    const parsed = JSON.parse(s.getItem(LEGAL_DOCS_CACHE_KEY) || 'null') as Partial<DocsCache> | null
    if (!parsed || !validIso(parsed.fetchedAt) || !Array.isArray(parsed.documents)) return { documents: [], fetchedAt: null }
    return { documents: parsePublishedPayload(parsed.documents), fetchedAt: parsed.fetchedAt }
  } catch { return { documents: [], fetchedAt: null } }
}

export function saveCachedPublished(documents: LegalDocument[], fetchedAt: string) {
  try { storage()?.setItem(LEGAL_DOCS_CACHE_KEY, JSON.stringify({ fetchedAt, documents })) } catch {}
}

export function loadServerAcceptanceCache(userId: string): { acceptances: LegalAcceptance[]; cachedAt: string | null } {
  const s = storage()
  if (!s) return { acceptances: [], cachedAt: null }
  try {
    const parsed = JSON.parse(s.getItem(LEGAL_SERVER_ACCEPTANCE_CACHE_KEY) || 'null') as Partial<ServerCache> | null
    if (!parsed || parsed.userId !== userId || !Array.isArray(parsed.acceptances)) return { acceptances: [], cachedAt: null }
    const acceptances = parsed.acceptances.map((a) => normalizeAcceptance(a, 'authenticated-cached')).filter((a): a is LegalAcceptance => !!a)
    return { acceptances, cachedAt: validIso(parsed.cachedAt) ? parsed.cachedAt : null }
  } catch { return { acceptances: [], cachedAt: null } }
}

export function saveServerAcceptanceCache(userId: string, acceptances: LegalAcceptance[]) {
  try {
    storage()?.setItem(LEGAL_SERVER_ACCEPTANCE_CACHE_KEY, JSON.stringify({ userId, acceptances, cachedAt: new Date().toISOString() }))
  } catch {}
}

export function clearServerAcceptanceCache() {
  try { storage()?.removeItem(LEGAL_SERVER_ACCEPTANCE_CACHE_KEY) } catch {}
}

export async function fetchPublishedLegalDocuments(supabaseUrl: string, supabaseAnonKey: string, fetchImpl: typeof fetch = fetch): Promise<LegalDocument[]> {
  if (!supabaseUrl || !supabaseAnonKey) return []
  const res = await fetchImpl(`${supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/legal_public_documents`, {
    method: 'POST',
    cache: 'no-store',
    headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${supabaseAnonKey}`, 'Content-Type': 'application/json' },
    body: '{}',
  })
  if (!res.ok) throw new Error(`Published legal documents request failed (HTTP ${res.status}).`)
  return parsePublishedPayload(await res.json())
}

export async function fetchBundledPublishedDocuments(fetchImpl: typeof fetch = fetch): Promise<LegalDocument[]> {
  try {
    const res = await fetchImpl(new URL('./legal/published.json', document.baseURI).href, { cache: 'no-cache' })
    if (!res.ok) return []
    return parsePublishedPayload(await res.json())
  } catch { return [] }
}

/** Documents required for a context (core onboarding or private beta invitation). */
export function requiredDocuments(docs: LegalDocument[], context: string): LegalDocument[] {
  return docs.filter((d) => d.requires_acceptance && d.required_contexts.includes(context) && d.acceptance_type !== 'separate_checkout_consent_future')
}

export function acceptanceMatches(a: Pick<LegalAcceptance, 'document_key' | 'document_version' | 'content_hash'>, d: Pick<LegalDocument, 'document_key' | 'version' | 'content_hash'>): boolean {
  return a.document_key === d.document_key && a.document_version === d.version && a.content_hash === d.content_hash
}

/** Determine missing documents for a context. `provisional` includes locally queued authenticated acceptances (pending server sync). */
export function missingRequiredDocuments(
  docs: LegalDocument[], context: string, acceptances: LegalAcceptance[], pending: PendingAcceptance[] = [], provisional = false,
): LegalDocument[] {
  return requiredDocuments(docs, context).filter((doc) => {
    if (acceptances.some((a) => acceptanceMatches(a, doc))) return false
    if (provisional && pending.some((p) => p.document_key === doc.document_key && p.document_version === doc.version && p.content_hash === doc.content_hash)) return false
    return true
  })
}

export function pendingAcceptancesForMissing(docs: LegalDocument[], context: string, acceptances: LegalAcceptance[], pending: PendingAcceptance[]): PendingAcceptance[] {
  const missing = missingRequiredDocuments(docs, context, acceptances, pending, false)
  return pending.filter((p) => missing.some((d) => d.document_key === p.document_key && d.version === p.document_version && d.content_hash === p.content_hash))
}

export function entriesForAcceptance(docs: LegalDocument[]): Array<{ document_key: string; document_version: string; content_hash: string }> {
  return docs.map((d) => ({ document_key: d.document_key, document_version: d.version, content_hash: d.content_hash }))
}

export function recordAnonymousAcceptances(docs: LegalDocument[], now = new Date()): LegalAcceptance[] {
  const state = loadLocalLegalState()
  const iso = now.toISOString()
  const next = [...state.anonymous]
  for (const doc of docs) {
    const idx = next.findIndex((a) => a.document_key === doc.document_key && a.document_version === doc.version)
    const record: LegalAcceptance = {
      document_key: doc.document_key,
      document_version: doc.version,
      content_hash: doc.content_hash,
      acceptance_type: doc.acceptance_type,
      app_environment: legalEnvironment(),
      interface_version: LEGAL_INTERFACE_VERSION,
      accepted_at: iso,
      server_verified: false,
      origin: 'anonymous-local',
    }
    if (idx >= 0) next[idx] = record
    else next.push(record)
  }
  saveLocalLegalState({ ...state, anonymous: next })
  return next
}

export function queuePendingAcceptances(docs: LegalDocument[], now = new Date()): PendingAcceptance[] {
  const state = loadLocalLegalState()
  const iso = now.toISOString()
  const next = [...state.pending]
  for (const doc of docs) {
    const entry: PendingAcceptance = { document_key: doc.document_key, document_version: doc.version, content_hash: doc.content_hash, queued_at: iso }
    const idx = next.findIndex((p) => p.document_key === doc.document_key)
    if (idx >= 0) next[idx] = entry
    else next.push(entry)
  }
  saveLocalLegalState({ ...state, pending: next })
  return next
}

export function removePendingAcceptances(keys: Array<{ document_key: string; document_version: string; content_hash: string }>): PendingAcceptance[] {
  const state = loadLocalLegalState()
  const next = state.pending.filter((p) => !keys.some((k) => k.document_key === p.document_key && k.document_version === p.document_version && k.content_hash === p.content_hash))
  saveLocalLegalState({ ...state, pending: next })
  return next
}

export function clearPendingAcceptances(): PendingAcceptance[] {
  const state = loadLocalLegalState()
  saveLocalLegalState({ ...state, pending: [] })
  return []
}

export function effectiveDateLabel(value?: string | null): string {
  if (!value) return 'Not yet assigned'
  const parts = value.slice(0, 10).split('-')
  if (parts.length !== 3) return value
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
}

export function acceptanceTypeLabel(type: LegalAcceptanceType): string {
  if (type === 'acknowledgment') return 'Acknowledgment'
  if (type === 'separate_checkout_consent_future') return 'Separate checkout consent (future)'
  return 'Affirmative acceptance'
}

export const LEGAL_DOCUMENT_KEYS = [...DOC_KEYS]
