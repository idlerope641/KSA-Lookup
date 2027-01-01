#!/usr/bin/env node
// Shared authoritative legal document build.
//
// - Validates the six owner-provided Markdown documents and registry metadata.
// - Computes SHA-256 integrity hashes over normalized LF Markdown content.
// - Maintains an immutable history index + content snapshots for every version/hash.
// - Emits ONLY published, effective public documents into the app's offline bundle.
// - Generates private review previews/printable HTML outside the marketing deploy root.
// - Generates dedicated marketing legal page shells (no draft text in public files).
// - Generates SQL seeding the Supabase legal_document_versions table as drafts.
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LEGAL_DIR = path.join(ROOT, 'legal')
const REVIEW_DIR = path.join(ROOT, 'legal-review')
const MARKETING_DIR = path.join(ROOT, 'marketing')
const registryPath = path.join(LEGAL_DIR, 'registry.json')
const registry = JSON.parse(fs.readFileSync(registryPath, 'utf8').replace(/^\uFEFF/, ''))

const ALLOWED_STATUS = new Set(['draft', 'approved', 'scheduled', 'published', 'superseded'])
const ALLOWED_APPROVAL = new Set(['pending_owner_and_attorney_review', 'approved_for_publication', 'rejected', 'superseded'])
const ALLOWED_ACCEPTANCE = new Set(['acceptance', 'acknowledgment', 'separate_checkout_consent_future'])
const REQUIRED_KEYS = [
  'terms_of_service', 'privacy_policy', 'legal_accuracy_disclaimer',
  'acceptable_use_policy', 'subscription_refund_policy', 'private_beta_testing_agreement',
]
const errors = []
const err = (m) => errors.push(m)

function normalizeContent(text) {
  return String(text).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trimEnd() + '\n'
}
function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}
function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
// Deterministic, safe Markdown rendering for the controlled six-document corpus.
function renderInline(text) {
  // Escape first; then allow **bold** only (controlled content).
  return escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
}
function mdToHtml(markdown) {
  const lines = markdown.split('\n')
  const out = []
  let para = []
  let inList = false
  const flushPara = () => {
    if (para.length) { out.push(`<p>${para.map(renderInline).join('<br>')}</p>`); para = [] }
  }
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false } }
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) { flushPara(); closeList(); continue }
    const heading = line.match(/^(#{1,3})\s+(.*)$/)
    if (heading) {
      flushPara(); closeList()
      const level = heading[1].length
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`)
      continue
    }
    const bullet = line.match(/^[*-]\s+(.*)$/)
    if (bullet) {
      flushPara()
      if (!inList) { out.push('<ul>'); inList = true }
      out.push(`<li>${renderInline(bullet[1])}</li>`)
      continue
    }
    closeList()
    para.push(line)
  }
  flushPara(); closeList()
  return out.join('\n')
}

if (!registry || registry.schema !== 1 || !Array.isArray(registry.documents)) err('registry schema invalid')
if (registry.documents?.length !== 6) err(`expected exactly 6 legal documents, found ${registry.documents?.length}`)

const seenKeys = new Set()
const docs = []
for (const d of registry.documents || []) {
  for (const field of ['key', 'slug', 'title', 'shortTitle', 'version', 'status', 'approvalStatus', 'acceptanceType', 'sourceFile', 'effectiveDateLabel']) {
    if (!d[field] || typeof d[field] !== 'string') err(`${d.key || '?'}: missing ${field}`)
  }
  if (seenKeys.has(d.key)) err(`duplicate legal document key: ${d.key}`)
  seenKeys.add(d.key)
  if (!ALLOWED_STATUS.has(d.status)) err(`${d.key}: invalid status ${d.status}`)
  if (!ALLOWED_APPROVAL.has(d.approvalStatus)) err(`${d.key}: invalid approval status ${d.approvalStatus}`)
  if (!ALLOWED_ACCEPTANCE.has(d.acceptanceType)) err(`${d.key}: invalid acceptance type ${d.acceptanceType}`)
  if (d.effectiveDate !== null && d.effectiveDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d.effectiveDate)) err(`${d.key}: invalid effectiveDate`)
  if ((d.status === 'published' || d.status === 'scheduled' || d.status === 'approved') && !d.effectiveDate && d.status !== 'approved') err(`${d.key}: ${d.status} requires an explicit effectiveDate`)
  if (d.status === 'draft' && d.effectiveDate) err(`${d.key}: draft must not have an assigned effectiveDate`)
  if (d.status === 'draft' && d.approvalStatus === 'approved_for_publication') err(`${d.key}: draft cannot be approved_for_publication`)
  if (!Array.isArray(d.requiredContexts) || !d.requiredContexts.length) err(`${d.key}: requiredContexts missing`)
  if (!Array.isArray(d.audience) || !d.audience.length) err(`${d.key}: audience missing`)
  const src = path.resolve(LEGAL_DIR, d.sourceFile)
  if (!src.startsWith(LEGAL_DIR + path.sep) || !fs.existsSync(src)) { err(`${d.key}: source file missing or outside legal/: ${d.sourceFile}`); continue }
  const content = normalizeContent(fs.readFileSync(src, 'utf8'))
  const contentHash = sha256(content)
  const firstLine = content.split('\n')[0].replace(/^#\s+/, '').trim()
  if (firstLine !== d.title) err(`${d.key}: first Markdown heading does not match registry title`)
  docs.push({ ...d, content, contentHash, bytes: Buffer.byteLength(content, 'utf8') })
}
for (const key of REQUIRED_KEYS) if (!seenKeys.has(key)) err(`required legal document key missing: ${key}`)
if (errors.length) {
  console.error('Legal build FAILED:')
  for (const e of errors) console.error(' - ' + e)
  process.exit(1)
}

// ---------------------------------------------------------------------------
// Immutable history index + snapshots (content-addressed; never rewritten)
// ---------------------------------------------------------------------------
const historyDir = path.join(LEGAL_DIR, 'history')
const snapshotsDir = path.join(historyDir, 'snapshots')
fs.mkdirSync(snapshotsDir, { recursive: true })
const historyPath = path.join(historyDir, 'index.json')
let history = { schema: 1, entries: [] }
if (fs.existsSync(historyPath)) {
  try { history = JSON.parse(fs.readFileSync(historyPath, 'utf8')) } catch { err('legal/history/index.json is malformed') }
}
if (!Array.isArray(history.entries)) history.entries = []
const nowIso = new Date().toISOString()
for (const d of docs) {
  const exists = history.entries.find((h) => h.key === d.key && h.version === d.version && h.contentHash === d.contentHash)
  if (!exists) {
    history.entries.push({
      key: d.key, version: d.version, contentHash: d.contentHash, title: d.title,
      status: d.status, approvalStatus: d.approvalStatus, effectiveDate: d.effectiveDate,
      recordedAt: nowIso, note: d.changeSummary || '',
    })
  }
  const snapDir = path.join(snapshotsDir, d.key)
  fs.mkdirSync(snapDir, { recursive: true })
  const snapPath = path.join(snapDir, `${d.version}-${d.contentHash.slice(0, 12)}.md`)
  if (!fs.existsSync(snapPath)) fs.writeFileSync(snapPath, d.content, 'utf8')
}
fs.writeFileSync(historyPath, JSON.stringify(history, null, 2) + '\n', 'utf8')

// ---------------------------------------------------------------------------
// Generated internal registry (no public exposure)
// ---------------------------------------------------------------------------
const generated = {
  schema: 1,
  generatedAt: nowIso,
  company: registry.company,
  notice: registry.notice,
  documents: docs.map(({ content, ...meta }) => ({ ...meta, historyCount: history.entries.filter((h) => h.key === meta.key).length })),
}
fs.writeFileSync(path.join(LEGAL_DIR, 'registry.generated.json'), JSON.stringify(generated, null, 2) + '\n', 'utf8')

// ---------------------------------------------------------------------------
// Public offline bundle: ONLY published/scheduled effective docs with publicPage
// ---------------------------------------------------------------------------
const today = new Date().toISOString().slice(0, 10)
const activePublic = docs.filter((d) =>
  (d.status === 'published' || d.status === 'scheduled') &&
  d.approvalStatus === 'approved_for_publication' &&
  d.effectiveDate && d.effectiveDate <= today && d.publicPage)
const publicBundle = {
  schema: 1,
  generatedAt: nowIso,
  documents: activePublic.map((d) => ({
    key: d.key, slug: d.slug, title: d.title, shortTitle: d.shortTitle, version: d.version,
    effectiveDate: d.effectiveDate, approvalStatus: d.approvalStatus, status: 'published',
    contentHash: d.contentHash, acceptanceType: d.acceptanceType, requiresAcceptance: d.requiresAcceptance,
    requiredContexts: d.requiredContexts, audience: d.audience, publicPage: d.publicPage,
    contentMarkdown: d.content,
  })),
}
fs.mkdirSync(path.join(ROOT, 'public', 'legal'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'public', 'legal', 'published.json'), JSON.stringify(publicBundle, null, 2) + '\n', 'utf8')

// ---------------------------------------------------------------------------
// Marketing legal page shells (never contain draft text)
// ---------------------------------------------------------------------------
const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mdbwcekjixwappvlyxau.supabase.co').replace(/\/+$/, '')
let supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || ''
if (!supabaseKey) {
  const p = path.join(os.homedir(), '.cophub', 'supabase-publishable.txt')
  if (fs.existsSync(p)) supabaseKey = fs.readFileSync(p, 'utf8').trim()
}
if (!supabaseKey) err('Supabase publishable key unavailable for marketing legal pages')
const marketingLegalDir = path.join(MARKETING_DIR, 'legal')
fs.mkdirSync(marketingLegalDir, { recursive: true })
const shellConfig = {
  schema: 1, supabaseUrl, supabaseKey, rpc: 'legal_public_documents',
  company: {
    legalName: registry.company.legalName,
    state: registry.company.state,
    product: registry.company.product,
    supportEmail: registry.company.supportEmail,
    website: registry.company.website,
  },
  generatedAt: nowIso,
}
fs.writeFileSync(path.join(marketingLegalDir, 'legal-config.js'), 'window.COPHUB_LEGAL_CONFIG = ' + JSON.stringify(shellConfig) + ';\n', 'utf8')

const pageCss = `
:root{color-scheme:light dark;--bg:#f5f7fb;--card:#fff;--text:#10213b;--muted:#5b6b82;--line:#dbe3ee;--accent:#1d5fbf;--navy:#0b1f3a;--warn-bg:#fff4d6;--warn-line:#d9a441;--warn-text:#5a3b00}
@media (prefers-color-scheme:dark){:root{--bg:#071426;--card:#0d2039;--text:#eef4ff;--muted:#a9b9cf;--line:#243b58;--accent:#7db5ff;--navy:#061426;--warn-bg:#2a220e;--warn-line:#8d6a20;--warn-text:#ffe6a3}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:var(--accent)}header.site{background:var(--navy);color:#fff;padding:14px 18px}header.site .inner{max-width:860px;margin:0 auto;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}header.site a{color:#fff;text-decoration:none;font-weight:700}header.site .back{font-size:14px;font-weight:600;color:#a9c9ff}
main{max-width:860px;margin:0 auto;padding:24px 18px 48px}.legal-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:clamp(18px,4vw,34px);box-shadow:0 8px 30px rgba(0,0,0,.06)}
.brandline{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:baseline;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:12px;margin-bottom:18px}.brandline strong{font-size:15px}.brandline span{font-size:13px;color:var(--muted)}
.status-pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700;border:1px solid var(--warn-line);background:var(--warn-bg);color:var(--warn-text)}
.pending{border:1px solid var(--warn-line);background:var(--warn-bg);color:var(--warn-text);border-radius:12px;padding:12px 14px;font-size:14px;margin:14px 0}
.doc h1{font-size:clamp(24px,4vw,34px);line-height:1.2;margin:4px 0 6px}.doc h2{font-size:clamp(18px,2.6vw,22px);line-height:1.3;margin:28px 0 8px}.doc p{margin:10px 0;overflow-wrap:anywhere}.doc ul{margin:8px 0 12px;padding-left:22px}.doc li{margin:5px 0}.doc strong{font-weight:700}
.meta{color:var(--muted);font-size:13.5px;white-space:pre-line;margin:0 0 18px}.loading{color:var(--muted);padding:16px 0}.legal-nav{display:flex;flex-wrap:wrap;gap:8px 14px;margin-top:20px;font-size:13px}.legal-nav a{font-weight:600}
footer.site{border-top:1px solid var(--line);margin-top:28px;padding-top:16px;color:var(--muted);font-size:13px}footer.site p{margin:5px 0}footer.site a{font-weight:600}
@media(max-width:520px){main{padding:16px 12px 36px}.legal-card{padding:16px 14px;border-radius:16px}.legal-card .doc h1{font-size:25px}}`
fs.writeFileSync(path.join(marketingLegalDir, 'legal-page.css'), pageCss.trim() + '\n', 'utf8')

const legalPageJs = `// CopHub published legal document viewer. Renders only documents returned by
// the public Supabase RPC (published + effective). Drafts never exist in this asset.
(function () {
  var CFG = window.COPHUB_LEGAL_CONFIG || {};
  var root = document.getElementById('legal-document');
  var meta = document.getElementById('legal-meta');
  var nav = document.getElementById('legal-nav');
  if (!root) return;
  var KEY = root.getAttribute('data-document-key');
  function el(tag, text) { var n = document.createElement(tag); if (text !== undefined) n.textContent = text; return n; }
  function addInline(parent, text) {
    // Controlled corpus supports **bold** only; everything else is textContent.
    String(text || '').split(/(\\*\\*[^*]+\\*\\*)/g).forEach(function (part) {
      if (!part) return;
      if (part.slice(0, 2) === '**' && part.slice(-2) === '**') parent.appendChild(el('strong', part.slice(2, -2)));
      else parent.appendChild(document.createTextNode(part));
    });
  }
  function renderMarkdown(md) {
    var frag = document.createDocumentFragment();
    var lines = String(md || '').replace(/\\r\\n?/g, '\\n').split('\\n');
    var para = [], list = null;
    function flushPara() { if (para.length) { var p = el('p'); para.forEach(function (line, i) { if (i) p.appendChild(el('br')); addInline(p, line); }); frag.appendChild(p); para = []; } }
    function closeList() { if (list) { frag.appendChild(list); list = null; } }
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) { flushPara(); closeList(); return; }
      var h = line.match(/^(#{1,3})\\s+(.*)$/);
      if (h) { flushPara(); closeList(); var hd = el('h' + h[1].length); addInline(hd, h[2]); frag.appendChild(hd); return; }
      var b = line.match(/^[*-]\\s+(.*)$/);
      if (b) { flushPara(); if (!list) list = el('ul'); var li = el('li'); addInline(li, b[1]); list.appendChild(li); return; }
      closeList(); para.push(line);
    });
    flushPara(); closeList(); return frag;
  }
  function fmtDate(iso) {
    if (!iso) return 'To be assigned upon approval.';
    var parts = String(iso).slice(0, 10).split('-');
    if (parts.length !== 3) return String(iso);
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  }
  function pending(title, detail) {
    root.textContent = '';
    var wrap = el('div', null); wrap.className = 'pending';
    var strong = el('strong', title); wrap.appendChild(strong);
    wrap.appendChild(el('p', detail));
    wrap.style.marginBottom = '0'; root.appendChild(wrap);
    if (meta) meta.textContent = 'Version 1.0 · Not yet published';
    document.documentElement.setAttribute('data-legal-state', 'pending');
  }
  function renderDoc(doc) {
    root.textContent = '';
    var header = el('div'); header.className = 'doc';
    var h = el('h1', doc.title); header.appendChild(h);
    var info = el('p'); info.className = 'meta';
    info.textContent = 'Company: ' + (CFG.company && CFG.company.legalName || 'CopHub LLC') + '\\nVersion: ' + doc.version + '\\nEffective Date: ' + fmtDate(doc.effective_date);
    header.appendChild(info);
    var body = renderMarkdown(doc.content_md);
    header.appendChild(body);
    root.appendChild(header);
    if (meta) meta.textContent = 'Version ' + doc.version + ' · Effective ' + fmtDate(doc.effective_date);
    document.documentElement.setAttribute('data-legal-state', 'published');
  }
  function renderNav(docs) {
    if (!nav) return;
    var staticLinks = Array.prototype.slice.call(document.querySelectorAll('[data-public-doc]'));
    nav.textContent = '';
    staticLinks.forEach(function (a) {
      var key = a.getAttribute('data-public-doc');
      if (key === KEY) return;
      var hit = docs.find(function (d) { return d.key === key; });
      var link = el('a', hit ? hit.short_title || hit.title : (a.getAttribute('data-fallback-label') || key));
      link.href = a.getAttribute('href');
      nav.appendChild(link);
    });
    var support = el('a', 'Contact Support'); support.href = 'mailto:support@cophub.app?subject=CopHub%20Legal%20Question'; nav.appendChild(support);
  }
  if (!CFG.supabaseUrl || !CFG.supabaseKey) { pending('Legal documents unavailable', 'The document service is not configured. Please contact support@cophub.app.'); return; }
  fetch(CFG.supabaseUrl + '/rest/v1/rpc/legal_public_documents', {
    method: 'POST', cache: 'no-store',
    headers: { apikey: CFG.supabaseKey, Authorization: 'Bearer ' + CFG.supabaseKey, 'Content-Type': 'application/json' },
    body: '{}'
  }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (data) {
    var docs = (data && data.documents) || [];
    renderNav(docs);
    var doc = docs.find(function (d) { return d.document_key === KEY; });
    if (!doc) { pending('Not yet published', 'This legal document is still a draft pending owner and attorney review. It is not an effective agreement. Questions may be sent to support@cophub.app.'); return; }
    renderDoc(doc);
  }).catch(function () {
    pending('Unable to load published document', 'Check your connection and try again. If this continues, contact support@cophub.app. Draft documents are never shown here.');
  });
})();`
fs.writeFileSync(path.join(marketingLegalDir, 'legal-page.js'), legalPageJs, 'utf8')

function renderLegalShell(doc) {
  const isBetaPrivate = doc.key === 'private_beta_testing_agreement'
  const navLinks = registry.documents.filter((d) => d.publicPage && d.footerOrder).sort((a, b) => a.footerOrder - b.footerOrder)
    .map((d) => `<a href="../${d.slug}/" data-public-doc="${escapeHtml(d.key)}" data-fallback-label="${escapeHtml(d.shortTitle)}">${escapeHtml(d.shortTitle)}</a>`).join('')
  const canonical = `https://cophub.app/legal/${doc.slug}/`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(doc.shortTitle)} — CopHub LLC</title>
<meta name="description" content="${escapeHtml(doc.shortTitle)} for CopHub, an independent legal reference and professional productivity application operated by CopHub LLC.">
${isBetaPrivate ? '<meta name="robots" content="noindex,nofollow">' : `<link rel="canonical" href="${canonical}">`}
<link rel="icon" href="../../assets/cophub-favicon-32.png" type="image/png">
<link rel="stylesheet" href="../legal-page.css">
</head>
<body>
<header class="site"><div class="inner"><a href="../../">CopHub™ · CopHub LLC</a><a class="back" href="../../">← Back to cophub.app</a></div></header>
<main>
  <article class="legal-card">
    <div class="brandline"><strong>${escapeHtml(doc.title)}</strong><span id="legal-meta"><span class="status-pill">Pending owner approval — not yet published</span> · Version ${escapeHtml(doc.version)}</span></div>
    <div id="legal-document" data-document-key="${escapeHtml(doc.key)}" aria-live="polite"><p class="loading">Loading published document status…</p></div>
    <noscript><div class="pending"><strong>JavaScript required for published-document verification.</strong><p>This page never contains draft legal text. Enable JavaScript or contact support@cophub.app for a copy of the currently published document.</p></div></noscript>
    <nav class="legal-nav" id="legal-nav" aria-label="Legal documents">${navLinks}</nav>
    <footer class="site">
      <p><strong>CopHub LLC</strong> · Kansas limited liability company · <a href="mailto:support@cophub.app?subject=CopHub%20Support%20Request">support@cophub.app</a></p>
      <p>CopHub is an independent legal reference and officer productivity tool operated by CopHub LLC. It is not a government agency, court, law firm, or CJIS-approved records system. Always verify current law and agency policy before official action.</p>
      <p><a href="../../#support">Support</a> · <a href="../../#legal">Legal</a> · <a href="../../">cophub.app</a></p>
    </footer>
  </article>
</main>
<script src="../legal-config.js"></script>
<script src="../legal-page.js"></script>
</body>
</html>
`
}
for (const d of docs) {
  const dir = path.join(marketingLegalDir, d.slug)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'index.html'), renderLegalShell(d), 'utf8')
}

// ---------------------------------------------------------------------------
// Private owner/attorney review previews (NOT under marketing/ or public/)
// ---------------------------------------------------------------------------
const previewDir = path.join(REVIEW_DIR, 'previews')
fs.mkdirSync(previewDir, { recursive: true })
// Exact generated copies of all six documents in the internal review package.
const reviewDocsDir = path.join(REVIEW_DIR, 'documents')
fs.mkdirSync(reviewDocsDir, { recursive: true })
for (const d of docs) fs.writeFileSync(path.join(reviewDocsDir, `${d.slug}.md`), d.content, 'utf8')
const printCss = `body{margin:0;background:#fff;color:#111;font:11.5pt/1.5 Georgia,"Times New Roman",serif}.print-bar{background:#10213b;color:#fff;padding:10px 18px;font:13px/1.4 Arial,sans-serif}.print-bar b{letter-spacing:.04em}.page{max-width:820px;margin:0 auto;padding:26px 28px 40px}.notice{border:2px solid #8d6a20;background:#fff4d6;color:#4d3500;padding:10px 12px;margin:0 0 18px;font:13px/1.45 Arial,sans-serif}.doc h1{font-size:22pt;line-height:1.2;margin:0 0 6px}.doc h2{font-size:14pt;margin:20px 0 6px;page-break-after:avoid}.doc p{margin:8px 0}.doc ul{margin:6px 0 10px;padding-left:22px}.doc li{margin:4px 0}.meta{white-space:pre-line;color:#333;margin:0 0 16px}.footer{margin-top:26px;border-top:1px solid #bbb;padding-top:8px;color:#555;font:10pt/1.4 Arial,sans-serif}@media print{.print-bar{display:none}.page{padding:0;max-width:none}}`
function renderPreviewPage(doc, printable) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(doc.title)} — PRIVATE OWNER/ATTORNEY REVIEW DRAFT v${escapeHtml(doc.version)}</title><style>${printCss}</style></head><body>
<div class="print-bar"><b>PRIVATE REVIEW COPY — NOT FOR PUBLICATION</b> · ${escapeHtml(registry.company.legalName)} · ${escapeHtml(doc.title)} · Version ${escapeHtml(doc.version)} · ${escapeHtml(doc.status)} · ${escapeHtml(doc.approvalStatus)}</div>
<div class="page"><div class="notice"><b>Owner-review and attorney-review draft.</b> This document is not attorney-approved and is not published as a binding agreement. Content hash (SHA-256): <code>${doc.contentHash}</code>. Status: ${escapeHtml(doc.status)} / ${escapeHtml(doc.approvalStatus)}. Effective date: ${escapeHtml(doc.effectiveDate || 'not assigned')}.</div>
<div class="doc">${mdToHtml(doc.content)}</div>
<div class="footer">CopHub LLC · support@cophub.app · https://cophub.app · Generated ${escapeHtml(nowIso)} for private review.${printable ? ' Print this page or use the generated PDF.' : ''}</div></div></body></html>`
}
const indexCards = docs.map((d) => `<li><a href="${d.slug}.html">${escapeHtml(d.shortTitle)}</a> <span>v${escapeHtml(d.version)} · ${escapeHtml(d.status)} · ${d.contentHash.slice(0, 12)}…</span></li>`).join('')
fs.writeFileSync(path.join(previewDir, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CopHub Legal — Private Draft Review</title><style>${printCss}</style></head><body><div class="print-bar"><b>PRIVATE REVIEW COPY — NOT FOR PUBLICATION</b></div><div class="page"><h1>CopHub LLC — Legal Draft Review Package</h1><div class="notice">All six documents are owner-review and attorney-review drafts. Status: draft / pending owner and attorney review. Effective dates: not assigned. They are not attorney-approved and no mandatory acceptance is active.</div><ul>${indexCards}</ul><p>Printable combined review package: <a href="../printable/cophub-legal-review-package.html">cophub-legal-review-package.html</a></p></div></body></html>`, 'utf8')
for (const d of docs) {
  fs.writeFileSync(path.join(previewDir, `${d.slug}.html`), renderPreviewPage(d, false), 'utf8')
}
const printableDir = path.join(REVIEW_DIR, 'printable')
fs.mkdirSync(printableDir, { recursive: true })
for (const d of docs) fs.writeFileSync(path.join(printableDir, `${d.slug}.html`), renderPreviewPage(d, true), 'utf8')
fs.writeFileSync(path.join(printableDir, 'cophub-legal-review-package.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CopHub LLC — Legal Review Package (Drafts)</title><style>${printCss}.toc{font:12pt/1.6 Arial,sans-serif}.toc li{margin:5px 0}.doc{page-break-before:always}.doc:first-of-type{page-break-before:auto}</style></head><body><div class="print-bar"><b>PRIVATE REVIEW COPY — NOT FOR PUBLICATION</b></div><div class="page"><div class="notice"><b>Owner-review and attorney-review drafts — not attorney-approved, not effective, not published.</b> All six documents below are version 1.0 with effective dates unassigned. Use this printable combined package for counsel review. This package is not legal advice.</div><h1>CopHub LLC — Comprehensive Legal Documents v1.0 (Drafts)</h1><p>Generated ${escapeHtml(nowIso)}. Company: ${escapeHtml(registry.company.legalName)}, Kansas. Product: CopHub™. Official support: support@cophub.app.</p><ol class="toc">${docs.map((d) => `<li><a href="#${d.key}">${escapeHtml(d.title)}</a> — v${escapeHtml(d.version)} · ${escapeHtml(d.status)} · ${d.contentHash.slice(0, 16)}…</li>`).join('')}</ol></div>${docs.map((d) => `<div class="page" id="${d.key}"><div class="notice"><b>PRIVATE DRAFT — NOT FOR PUBLICATION.</b> ${escapeHtml(d.title)} · Version ${escapeHtml(d.version)} · Status ${escapeHtml(d.status)} / ${escapeHtml(d.approvalStatus)} · Effective date not assigned. SHA-256: <code>${d.contentHash}</code>.</div><div class="doc">${mdToHtml(d.content)}</div></div>`).join('')}</body></html>`, 'utf8')

// ---------------------------------------------------------------------------
// SQL seed for Supabase (drafts only; never publishes or assigns effective dates)
// ---------------------------------------------------------------------------
const sqlDir = path.join(LEGAL_DIR, 'sql')
fs.mkdirSync(sqlDir, { recursive: true })
const sqlQuote = (v) => v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`
const arrayLiteral = (arr) => `array[${arr.map((v) => sqlQuote(v)).join(', ')}]::text[]`
const seedStatements = docs.map((d) => {
  const contentTag = `$legal_${d.key}$`
  if (d.content.includes(contentTag)) throw new Error(`content tag collision for ${d.key}`)
  return `-- ${d.title} v${d.version}
insert into public.legal_document_versions
  (document_key, version, title, short_title, slug, content_md, content_hash, status, approval_status, effective_date, requires_acceptance, acceptance_type, required_contexts, audience, public_page, footer_order, change_summary, source_file)
values
  (${sqlQuote(d.key)}, ${sqlQuote(d.version)}, ${sqlQuote(d.title)}, ${sqlQuote(d.shortTitle)}, ${sqlQuote(d.slug)}, ${contentTag}${d.content}${contentTag}, ${sqlQuote(d.contentHash)}, ${sqlQuote(d.status)}, ${sqlQuote(d.approvalStatus)}, null, ${d.requiresAcceptance ? 'true' : 'false'}, ${sqlQuote(d.acceptanceType)}, ${arrayLiteral(d.requiredContexts)}, ${arrayLiteral(d.audience)}, ${d.publicPage ? 'true' : 'false'}, ${d.footerOrder}, ${sqlQuote(d.changeSummary)}, ${sqlQuote(d.sourceFile)})
on conflict (document_key, version) do update
  set title = excluded.title,
      short_title = excluded.short_title,
      slug = excluded.slug,
      content_md = excluded.content_md,
      content_hash = excluded.content_hash,
      requires_acceptance = excluded.requires_acceptance,
      acceptance_type = excluded.acceptance_type,
      required_contexts = excluded.required_contexts,
      audience = excluded.audience,
      public_page = excluded.public_page,
      footer_order = excluded.footer_order,
      change_summary = excluded.change_summary,
      source_file = excluded.source_file,
      updated_at = now()
  where public.legal_document_versions.status = 'draft'
    and public.legal_document_versions.approval_status = 'pending_owner_and_attorney_review';`
}).join('\n\n')
fs.writeFileSync(path.join(sqlDir, 'seed-legal-documents.sql'), `-- Generated by scripts/legal/build-legal.mjs. Seeds owner-provided legal drafts into Supabase.\n-- Drafts only: effective_date is null, status = draft, approval_status = pending_owner_and_attorney_review.\n-- Re-running updates drafts without overwriting any approved/published/superseded row.\nbegin;\n\n${seedStatements}\n\ncommit;\n`, 'utf8')

// Internal machine-readable report for validation scripts.
const summary = {
  schema: 1, generatedAt: nowIso, company: registry.company,
  counts: { total: docs.length, draft: docs.filter((d) => d.status === 'draft').length, publicActive: activePublic.length },
  documents: docs.map(({ content, ...meta }) => meta),
}
fs.mkdirSync(path.join(LEGAL_DIR, 'generated'), { recursive: true })
fs.writeFileSync(path.join(LEGAL_DIR, 'generated', 'summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8')

console.log(`Legal build OK: ${docs.length} documents (${summary.counts.draft} draft, ${activePublic.length} public/active). Public offline bundle has ${publicBundle.documents.length} document(s).`)
