#!/usr/bin/env node
// Static/integrity verification of the shared legal document pipeline.
// Runs in CI without Supabase/Cloudflare credentials. Never publishes or modifies
// document status/effective dates.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LEGAL = path.join(ROOT, 'legal')
const REVIEW = path.join(ROOT, 'legal-review')
const MARKETING = path.join(ROOT, 'marketing')
let pass = 0, fail = 0
const check = (name, cond, detail = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' - ' + String(detail).slice(0, 240) : '')); cond ? pass++ : fail++ }
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex')
const normalize = (text) => String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trimEnd() + '\n'
const read = (p) => fs.readFileSync(p, 'utf8')

const registry = JSON.parse(read(path.join(LEGAL, 'registry.json')))
const generated = JSON.parse(read(path.join(LEGAL, 'registry.generated.json')))
const history = JSON.parse(read(path.join(LEGAL, 'history', 'index.json')))
const publicBundle = JSON.parse(read(path.join(ROOT, 'public', 'legal', 'published.json')))
const EXPECTED = ['terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer', 'acceptable_use_policy', 'subscription_refund_policy', 'private_beta_testing_agreement']

check('registry contains exactly six required legal documents', Array.isArray(registry.documents) && registry.documents.length === 6 && EXPECTED.every((k) => registry.documents.some((d) => d.key === k)))
check('all six owner-provided documents are drafts pending owner and attorney review', registry.documents.every((d) => d.status === 'draft' && d.approvalStatus === 'pending_owner_and_attorney_review' && d.effectiveDate === null))
check('documents carry affirmative acceptance requirements and contexts', registry.documents.every((d) => d.requiresAcceptance === true && ['acceptance', 'acknowledgment', 'separate_checkout_consent_future'].includes(d.acceptanceType) && Array.isArray(d.requiredContexts) && d.requiredContexts.length > 0))
let hashesMatch = true, titlesMatch = true
for (const d of registry.documents) {
  const contentPath = path.join(LEGAL, d.sourceFile)
  const docPath = path.join(LEGAL, 'documents', path.basename(d.sourceFile))
  const canonical = path.join(LEGAL, 'documents', { terms_of_service: 'terms-of-service.md', privacy_policy: 'privacy-policy.md', legal_accuracy_disclaimer: 'legal-accuracy-disclaimer.md', acceptable_use_policy: 'acceptable-use-policy.md', subscription_refund_policy: 'subscription-cancellation-refund-policy.md', private_beta_testing_agreement: 'private-beta-testing-agreement.md' }[d.key])
  if (!fs.existsSync(contentPath) || !fs.existsSync(docPath) || !fs.existsSync(canonical)) { hashesMatch = false; continue }
  const normalized = normalize(read(contentPath))
  const g = generated.documents.find((x) => x.key === d.key)
  if (!g || g.contentHash !== sha(normalized) || g.bytes !== Buffer.byteLength(normalized, 'utf8')) hashesMatch = false
  const reviewCopy = path.join(REVIEW, 'documents', `${d.slug}.md`)
  if (!fs.existsSync(reviewCopy) || read(reviewCopy) !== normalized) hashesMatch = false
  if (normalized.split('\n')[0].replace(/^#\s+/, '').trim() !== d.title) titlesMatch = false
  const previewPath = path.join(REVIEW, 'previews', `${d.slug}.html`)
  if (!fs.existsSync(previewPath) || !read(previewPath).includes('PRIVATE REVIEW COPY — NOT FOR PUBLICATION') || !read(previewPath).includes(g?.contentHash || 'NONE')) hashesMatch = false
}
check('registry hashes/bytes match normalized Markdown, review copies, snapshots and previews', hashesMatch)
check('each document begins with its registry title', titlesMatch)
check('immutable history has an initial snapshot for every document/hash', EXPECTED.every((k) => history.entries.some((h) => h.key === k && h.version === '1.0' && h.status === 'draft' && h.contentHash === generated.documents.find((d) => d.key === k)?.contentHash && fs.existsSync(path.join(LEGAL, 'history', 'snapshots', k, `1.0-${h.contentHash.slice(0, 12)}.md`)))))
check('no draft document appears in public offline bundle', Array.isArray(publicBundle.documents) && publicBundle.documents.every((d) => !registry.documents.some((r) => r.status === 'draft' && r.key === d.document_key && generated.documents.find((g) => g.key === r.key)?.contentHash === d.content_hash)))
check('marketing legal shells exist for five public docs plus noindex private beta agreement', ['terms', 'privacy', 'legal-accuracy', 'acceptable-use', 'subscription-refund', 'private-beta'].every((slug) => fs.existsSync(path.join(MARKETING, 'legal', slug, 'index.html'))) && /noindex,nofollow/.test(read(path.join(MARKETING, 'legal', 'private-beta', 'index.html'))))
const legalMarketingText = fs.readdirSync(path.join(MARKETING, 'legal'), { recursive: true }).filter((f) => /\.(html|js|css)$/.test(String(f))).map((f) => read(path.join(MARKETING, 'legal', String(f)))).join('\n')
check('marketing legal assets contain no private beta URL, service-role reference or draft body text', !/beta\.cophub\.app|service_role|SUPABASE_SERVICE/i.test(legalMarketingText) && registry.documents.every((d) => {
  const md = normalize(read(path.join(LEGAL, d.sourceFile)))
  return md.split('\n').every((line) => line.trim().length < 70 || line.startsWith('#') || /^Company:/.test(line) || !legalMarketingText.includes(line.trim()))
}))
check('marketing CSP allows only the public Supabase origin for legal page RPC', /connect-src[^;]*https:\/\/mdbwcekjixwappvlyxau\.supabase\.co/.test(read(path.join(MARKETING, '_headers'))) && !/service_role/.test(read(path.join(MARKETING, '_headers'))))
const migration = read(path.join(ROOT, 'supabase', 'migrations', '202612310008_legal_compliance.sql'))
check('migration enables RLS and revokes direct access to legal tables', /alter table public\.legal_document_versions enable row level security/.test(migration) && /alter table public\.legal_acceptances enable row level security/.test(migration) && /revoke all on table public\.legal_document_versions from public, anon, authenticated/.test(migration) && /revoke all on table public\.legal_acceptances from public, anon, authenticated/.test(migration))
check('migration has server-clock acceptance timestamp, unique constraint and own-row RLS policy', /accepted_at timestamptz not null default now\(\)/.test(migration) && /unique \(user_id, document_key, document_version\)/.test(migration) && /legal_acceptances_select_own/.test(migration) && /p_environment is null or p_environment not in \('beta', 'production'\)/.test(migration))
check('migration gates admin legal approval/publication with is_admin() and audit events', /admin_legal_compliance[\s\S]*if not public\.is_admin\(\) then raise exception/.test(migration) && /admin_approve_legal_document[\s\S]*if not public\.is_admin\(\)/.test(migration) && /admin_publish_legal_document[\s\S]*if not public\.is_admin\(\)/.test(migration) && /legal_publication_events/.test(migration))
check('public RPC is whitelist-only and active query requires approved/published/effective date', /legal_public_documents\(\)[\s\S]*unnest\(array\[[\s\S]*terms_of_service[\s\S]*private_beta_testing_agreement[\s\S]*cross join lateral public\.legal_active_version/.test(migration) && /approval_status = 'approved_for_publication'[\s\S]*status in \('published', 'scheduled'\)[\s\S]*effective_date <= current_date/.test(migration))
check('server validates acceptance version/hash and ignores client timestamp/user fields', /v_doc\.version <> v_version or v_doc\.content_hash <> v_hash/.test(migration) && /values \(v_uid, v_doc\.document_key, v_doc\.version, v_doc\.content_hash, v_doc\.acceptance_type, p_environment, btrim\(p_interface_version\)\)/.test(migration) && !/accepted_at = v_entry/.test(migration))
check('beta invitation redemption requires server-verified beta acceptance when effective', /private_beta_testing_agreement/.test(migration.slice(migration.indexOf('create or replace function public.redeem_invitation'))) && /legal_acceptance_required/.test(migration) && /return jsonb_build_object\([\s\S]*'documentKey', v_required\.document_key/.test(migration))
const seed = read(path.join(LEGAL, 'sql', 'seed-legal-documents.sql'))
check('seed SQL inserts drafts only with null effective date and no approval', (seed.match(/pending_owner_and_attorney_review/g) || []).length >= 6 && (seed.match(/, null, true,/g) || []).length >= 6 && !/approved_for_publication/.test(seed.replace(/pending_owner_and_attorney_review/g, '')))
check('internal review package excludes public beta/app deployment roots and includes checklists/procedures', !fs.existsSync(path.join(REVIEW, 'node_modules')) && ['OWNER-APPROVAL-CHECKLIST.md', 'ATTORNEY-REVIEW-CHECKLIST.md', 'INSURANCE-REVIEW-CHECKLIST.md', 'PRIVACY-DATA-FLOW-AUDIT.md', 'DATA-RETENTION-FINDINGS.md', 'THIRD-PARTY-ASSET-LICENSING-AUDIT.md', 'SECURITY-INCIDENT-RESPONSE.md', 'LEGAL-ACCURACY-CORRECTION-PROCEDURE.md', 'ACCOUNT-PRIVACY-REQUESTS-PROCEDURE.md', 'THIRD_PARTY_NOTICES.md', 'VERSION-HISTORY.md'].every((f) => fs.existsSync(path.join(REVIEW, f))))

console.log(`LEGAL STATIC VERIFICATION: PASS ${pass} FAIL ${fail}`)
process.exit(fail ? 1 : 0)
