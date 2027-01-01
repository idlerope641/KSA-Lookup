// Official Kansas Administrative Regulations monitoring from free government
// sources:
//   1. Kansas Secretary of State — Proposed Permanent K.A.R. open for comment
//      (https://sos.ks.gov/publications/pubs_kar_inprocess.aspx)
//   2. Kansas Register through the official rules.ks.gov policy library API
//      (Notices of Hearing, Permanent, Temporary/Emergency and Future Effective
//      Index documents for the current Register volume)
//
// Only official sources are used. Proposed/hearing notices are never marked
// enforceable. Each source preserves its previously verified documents when a
// refresh fails; manifest metadata records per-source last success/attempt.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'
import { extractPdfText } from './pdftotext.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = path.join(ROOT, 'data', 'kar-monitor.json')
const SOS_URL = 'https://sos.ks.gov/publications/pubs_kar_inprocess.aspx'
// Official alternate hostname for the same Kansas Secretary of State page.
const SOS_URL_ALT = 'https://www.sos.ks.gov/publications/pubs_kar_inprocess.aspx'
const REG_COLLECTION = '29b1a920-facc-44b1-89b2-a5ef675bf1bc'
const API = 'https://rules.ks.gov/api/policy-library-public'
const TODAY = new Date().toISOString().slice(0, 10)

const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 }

function clean(s, max = 4000) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
}
function decodeEntities(s) {
  return String(s ?? '').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
}
function htmlToText(html) {
  return decodeEntities(String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|table)>/gi, '\n')
    .replace(/<li[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
function isoDate(text) {
  const m = clean(text, 120).match(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2}),?\s+(\d{4})\b/i)
  if (!m) return null
  const mo = MONTHS[m[1].toLowerCase().replace('.', '')]
  if (!mo) return null
  const d = new Date(Date.UTC(Number(m[3]), mo - 1, Number(m[2])))
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10)
}
function normMonthDate(usDate) {
  const m = clean(usDate, 20).match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/)
  if (!m) return null
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`
}
function extractEffectiveDates(text) {
  const out = []
  const re = /\b(effective|amended|new|revoked|repealed)(?:,\s*T-[0-9-]+,\s*|\s+)([A-Z][a-z]{2,8}\.?\s+\d{1,2},\s+\d{4})/gi
  let m
  while ((m = re.exec(text))) {
    const date = isoDate(m[2])
    if (date) out.push({ action: m[1].toLowerCase(), date })
  }
  // Parenthetical K.A.R. history uses semicolons: "effective Jan. 1, 1990; amended Jan. 1, 2027."
  const hist = text.match(/\((?:Authorized|Implementing|Authorized by)[\s\S]{0,6000}?\)(?:[^.]|\.(?!\s*Doc\.)){0,120}$/i) ?? text.slice(-6000)
  const re2 = /\b(effective|amended)(?:,\s*T-[0-9-]+,\s*|\s+)([A-Z][a-z]{2,8}\.?\s+\d{1,2},\s+\d{4})/gi
  let m2
  while ((m2 = re2.exec(hist))) {
    const date = isoDate(m2[2])
    if (date) out.push({ action: m2[1].toLowerCase(), date })
  }
  const byKey = new Map()
  for (const d of out) byKey.set(`${d.action}|${d.date}`, d)
  return [...byKey.values()].sort((a, b) => (a.date < b.date ? 1 : -1))
}
function parseCitations(text) {
  const set = new Set()
  const valid = (code) => {
    const agency = Number(String(code).split('-')[0])
    return Number.isFinite(agency) && agency >= 1 && agency <= 200
  }
  const add = (code) => { if (code && valid(code)) set.add(code) }
  const re = /(?:^|[\s(])(\d{1,3}-[0-9A-Za-z]+(?:-\d+[a-z]?)?)\.\s/g
  let m
  while ((m = re.exec(text))) add(m[1])
  const reKar = /K\.A\.R\.\s*(\d{1,3}-[0-9A-Za-z]+(?:-\d+[a-z]?)?)/gi
  while ((m = reKar.exec(text))) add(m[1])
  return [...set].slice(0, 40)
}

function classifyDoc(doc, today = TODAY) {
  if (doc.type === 'proposed' || doc.type === 'hearing') {
    return { proposed: true, enforceable: false, statusCode: 'administrative', statusLabel: doc.type === 'proposed' ? 'Proposed K.A.R.—Not in Effect' : 'Public Hearing on Proposed K.A.R.—Not Law', group: 'proposed' }
  }
  if (doc.type === 'index') {
    return { proposed: true, enforceable: false, statusCode: 'administrative', statusLabel: 'K.A.R. Future Effective Dates Index', group: 'upcoming', note: 'Index of adopted regulations with future effective dates; not itself an enforceable regulation.' }
  }
  const date = doc.effectiveDate
  if (doc.type === 'temporary') {
    if (date && date > today) return { proposed: false, enforceable: false, statusCode: 'administrative', statusLabel: 'Temporary/Emergency K.A.R.—Not Yet Effective', group: 'upcoming' }
    return { proposed: false, enforceable: !!date, statusCode: 'administrative', statusLabel: date ? 'Temporary/Emergency K.A.R.—Filed Effective' : 'Temporary/Emergency K.A.R.—Verify Effective Status', group: 'enacted' }
  }
  if (doc.type === 'permanent') {
    if (date && date > today) return { proposed: false, enforceable: false, statusCode: 'administrative', statusLabel: 'Adopted K.A.R.—Not Yet Effective', group: 'upcoming' }
    return { proposed: false, enforceable: !!date, statusCode: 'administrative', statusLabel: date ? 'Adopted K.A.R.—Effective' : 'Adopted K.A.R.—Effective Date Pending Verification', group: 'enacted' }
  }
  return { proposed: true, enforceable: false, statusCode: 'administrative', statusLabel: 'Administrative Regulation Notice', group: 'other' }
}

async function fetchSosProposed() {
  let html = ''
  let usedSosUrl = SOS_URL
  try {
    html = await fetchWithTimeout(SOS_URL, { timeoutMs: 30000, retries: 2, headers: { accept: 'text/html' } })
  } catch (primaryErr) {
    // Legitimate official alternate hostname (same content); never bypasses restrictions.
    html = await fetchWithTimeout(SOS_URL_ALT, { timeoutMs: 30000, retries: 2, headers: { accept: 'text/html' } })
    usedSosUrl = SOS_URL_ALT
  }
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1])
  const bundles = []
  let cur = null
  const strip = (s) => clean(decodeEntities(String(s ?? '').replace(/<[^>]+>/g, ' ')))
  for (const row of rows) {
    const agency = row.match(/id="rptInProcess_lblAgency_\d+">([\s\S]*?)<\/span>/i)
    if (agency) {
      if (cur) bundles.push(cur)
      const hearing = row.match(/lblHearingDate_\d+">([\s\S]*?)<\/span>/i)
      const file = row.match(/hfFileNameOption1_\d+" value="([^"]+)"/i)
      cur = { agency: strip(agency[1]), hearingDate: normMonthDate(strip(hearing?.[1] ?? '')), file: strip(file?.[1] ?? ''), entries: [] }
      continue
    }
    if (!cur) continue
    const td = row.match(/colspan="3"[^>]*>([\s\S]*?)<\/td>/i)
    if (td) {
      const t = strip(td[1])
      if (t && !/^View PDF$/i.test(t)) cur.entries.push(t)
    }
  }
  if (cur) bundles.push(cur)
  if (!bundles.length) throw new Error('No proposed K.A.R. bundles parsed from SOS page')
  const fetchedAt = new Date().toISOString()
  return bundles.map((b) => {
    const fileName = b.file
    const citations = [...new Set(b.entries.map((e) => (e.match(/^(\d{1,3}-[0-9A-Za-z]+(?:-\d+[a-z]?)?)\b/) ?? [])[1]).filter(Boolean))]
    const id = `kar-proposed-${b.hearingDate || 'nodate'}-${fileName || `${b.agency}-${citations.join('-')}`}`.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 120)
    const doc = {
      id,
      sourceKind: 'sos-proposed',
      type: 'proposed',
      agency: b.agency,
      title: `Proposed K.A.R. hearing notice — ${b.agency}`,
      publishDate: null,
      hearingDate: b.hearingDate,
      effectiveDate: null,
      effectiveDates: [],
      citations,
      entries: b.entries.slice(0, 80),
      fileName,
      issue: '',
      issueNumber: null,
      issueDate: null,
      volume: null,
      registerCitation: '',
      url: usedSosUrl,
      citationId: '',
      textExcerpt: b.entries.join(' | ').slice(0, 3000),
      contentHashSha256: createHash('sha256').update(JSON.stringify({ agency: b.agency, hearingDate: b.hearingDate, file: b.file, entries: b.entries })).digest('hex'),
      fetchedAt,
      proposed: true,
      enforceable: false,
      statusCode: 'administrative',
      statusLabel: 'Proposed K.A.R.—Not in Effect',
    }
    return doc
  })
}

async function getJson(url, timeoutMs = 30000) {
  try { return JSON.parse(await fetchWithTimeout(url, { timeoutMs, retries: 2 })) }
  catch (err) { throw new Error(`${err?.message ?? err} [${url}]`) }
}

async function fetchPolicyDoc(issue, policy, publishDate, volume, issueDate) {
  const detailUrl = `${API}/collections/${REG_COLLECTION}/policies/${policy.uuid}`
  const detail = await getJson(detailUrl)
  const pol = detail.policy ?? {}
  const versions = pol.policyVersions ?? []
  const ver = versions.find((v) => v.uuid === pol.currentVersionUuid) ?? versions.find((v) => v.isActive) ?? versions[0] ?? {}
  const doc = ver.accessibleHtmlDocument ?? pol.accessibleHtmlDocument ?? ver.previewDocument ?? pol.previewDocument ?? ver.originalDocument ?? pol.originalDocument ?? {}
  if (!doc.contentUrl) throw new Error(`No accessible document for Register policy ${policy.sectionId}`)
  const contentUrl = doc.contentUrl.startsWith('http') ? doc.contentUrl : `https://rules.ks.gov${doc.contentUrl}`
  let body
  let hashSource
  if (String(doc.contentType || '').includes('html')) {
    const html = await fetchWithTimeout(contentUrl, { timeoutMs: 30000, retries: 2 })
    body = htmlToText(html)
    hashSource = html
  } else if (String(doc.contentType || '').includes('pdf') || /\.pdf(?:\?|$)/i.test(contentUrl)) {
    const bytes = await fetchWithTimeout(contentUrl, { timeoutMs: 45000, retries: 2, type: 'bytes' })
    body = (await extractPdfText(bytes)).replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim()
    hashSource = bytes
  } else {
    throw new Error(`Unsupported Register document format for ${policy.sectionId}: ${doc.contentType || 'unknown'}`)
  }
  if (body.length < 120) throw new Error(`Empty Register document text for ${policy.sectionId}`)
  const name = clean(policy.name || pol.name, 180)
  const lower = name.toLowerCase()
  let type = 'other'
  if (/notice of hearing on proposed/.test(lower)) type = 'hearing'
  else if (/^permanent administrative regulation/.test(lower)) type = 'permanent'
  else if (/^temporary administrative regulation/.test(lower)) type = 'temporary'
  else if (/^index to administrative regulations/.test(lower)) type = 'index'
  if (type === 'other') return null

  const indexEntries = []
  if (type === 'index') {
    const re = /(\d{1,3}-[0-9A-Za-z]+(?:-\d+[a-z]?)?)\s+(New|Amended|Revoked|Repealed|Temporary)\s+V\.\s*(\d+),\s*Issue\s*(\d+)/gi
    let m
    while ((m = re.exec(body))) indexEntries.push({ citation: m[1], action: m[2], volume: Number(m[3]), issue: Number(m[4]) })
    if (!indexEntries.length) return null
  }
  const effectiveDates = type === 'permanent' || type === 'temporary' ? extractEffectiveDates(body) : []
  const effectiveDate = effectiveDates[0]?.date ?? null
  const citations = type === 'index' ? [...new Set(indexEntries.map((e) => e.citation))].slice(0, 200) : parseCitations(body)
  const hearingDate = type === 'hearing' ? isoDate((body.match(/public hearing will be conducted[\s\S]{0,400}?(\b[A-Z][a-z]+\.?\s+\d{1,2},\s+\d{4})/i) ?? [])[1] ?? '') : null
  const issueNumber = Number((issue.name.match(/Issue\s+(\d+)/i) ?? [])[1] ?? 0) || null
  const fetchedAt = new Date().toISOString()
  const base = {
    id: `kar-register-${policy.sectionId || policy.uuid}`,
    sourceKind: 'ks-register',
    type,
    agency: clean(policy.policyFields?.find((f) => f.key === 'department')?.value ?? '', 180),
    title: name,
    publishDate: publishDate || issueDate,
    hearingDate,
    effectiveDate,
    effectiveDates,
    citations,
    entries: indexEntries.slice(0, 250),
    fileName: '',
    issue: issue.name,
    issueNumber,
    issueDate,
    volume,
    registerCitation: `Kansas Register Vol. ${volume ?? '?'}, Issue ${issueNumber ?? '?'} (Doc. No. ${policy.sectionId || ''})`,
    url: `https://rules.ks.gov/browse/collections/${REG_COLLECTION}/policies/${policy.uuid}`,
    citationId: clean(policy.sectionId || '', 30),
    textExcerpt: body.slice(0, 4500),
    contentHashSha256: createHash('sha256').update(hashSource).digest('hex'),
    fetchedAt,
  }
  return base
}

async function fetchRegister(previous) {
  const root = await getJson(`${API}/collections/${REG_COLLECTION}`)
  const volumes = (root.childSections ?? []).filter((s) => /^Volume\s+\d+/i.test(s.name))
  if (!volumes.length) throw new Error('No Kansas Register volumes found')
  const currentYear = new Date().getUTCFullYear()
  const volFolder = volumes.find((v) => new RegExp(String(currentYear)).test(v.name)) ?? volumes[0]
  const volume = Number((volFolder.name.match(/Volume\s+(\d+)/i) ?? [])[1] ?? 0) || null
  const vol = await getJson(`${API}/collections/${REG_COLLECTION}/sections/${volFolder.uuid}`)
  const issues = (vol.childSections ?? []).filter((s) => /^Issue\s+\d+/i.test(s.name)).slice(0, 60)
  if (!issues.length) throw new Error('No Kansas Register issues found in current volume')
  const prevIssues = previous?.scannedIssues ?? {}
  const prevItems = previous?.documents ?? []
  const items = []
  const scannedIssues = {}
  const errors = []
  const concurrency = 4
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, issues.length) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= issues.length) break
      const issue = issues[i]
      const prevScan = prevIssues[issue.uuid]
      const reusable = prevScan && Array.isArray(prevScan.itemIds) && prevScan.itemIds.every((id) => prevItems.some((d) => d.id === id))
      // Recent issues (newest 8) and any newly seen issue are always rescanned.
      // Older already-scanned issues are immutable Register back-issues and reuse prior verified documents.
      if (reusable && i >= 8) {
        scannedIssues[issue.uuid] = prevScan
        continue
      }
      try {
        const issueDate = isoDate(issue.name.replace(/^Issue\s+\d+\s*-\s*/i, '')) ?? null
        const issueSection = await getJson(`${API}/collections/${REG_COLLECTION}/sections/${issue.uuid}`)
        const regFolder = (issueSection.childSections ?? []).find((s) => /^Regulations$/i.test(s.name))
        const itemIds = []
        if (regFolder) {
          const regs = await getJson(`${API}/collections/${REG_COLLECTION}/sections/${regFolder.uuid}`)
          for (const policy of regs.childPolicies ?? []) {
            if (!/Notice of Hearing on Proposed|Permanent Administrative Regulation|Temporary Administrative Regulation|Index to Administrative Regulations/i.test(policy.name || '')) continue
            const publishDate = policy.policyFields?.find((f) => f.key === 'publish_date')?.value ?? issueDate
            const doc = await fetchPolicyDoc(issue, policy, isoDate(publishDate) ?? issueDate, volume, issueDate)
            if (!doc) continue
            items.push(doc)
            itemIds.push(doc.id)
          }
        }
        scannedIssues[issue.uuid] = { name: issue.name, issueDate, scannedAt: new Date().toISOString(), itemIds }
      } catch (err) {
        errors.push({ issue: issue.name, uuid: issue.uuid, message: clean(err?.message ?? err, 300) })
      }
    }
  }))
  if (errors.length) {
    // If any issue failed, reuse the previous verified Register documents and
    // report the source as failed so a partial refresh never replaces valid data.
    if (prevItems.some((d) => d.sourceKind === 'ks-register')) {
      return { ok: false, error: `${errors.length} issue(s) failed: ${errors.map((e) => e.issue + ' ' + e.message).slice(0, 3).join('; ')}`, items: prevItems.filter((d) => d.sourceKind === 'ks-register'), scannedIssues: previous?.scannedIssues ?? {}, issuesScanned: issues.length, volume, volumeName: volFolder.name, partial: true }
    }
    throw new Error(`Register issue failures: ${errors.map((e) => e.issue + ' ' + e.message).slice(0, 4).join('; ')}`)
  }
  // Include older skipped issues only if they were never scanned (defensive).
  return { ok: true, error: '', items: items.sort((a, b) => (a.issueNumber ?? 0) - (b.issueNumber ?? 0)), scannedIssues, issuesScanned: issues.length, volume, volumeName: volFolder.name }
}

function previousData() {
  try { return existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null } catch { return null }
}

async function main() {
  const now = new Date().toISOString()
  const prev = previousData()
  const prevSources = prev?.sources ?? {}
  const prevDocs = Array.isArray(prev?.documents) ? prev.documents : []
  const errors = []
  let sosItems = prevDocs.filter((d) => d.sourceKind === 'sos-proposed')
  let sosStatus = { ...(prevSources.sosProposed ?? {}) }
  try {
    sosItems = await fetchSosProposed()
    sosStatus = { name: 'Kansas Secretary of State — Proposed Permanent K.A.R. open for comment', url: SOS_URL, ok: true, lastAttemptAt: now, lastSuccessAt: now, error: '', count: sosItems.length }
    console.log(`SOS proposed K.A.R. bundles: ${sosItems.length}`)
  } catch (err) {
    const message = clean(err?.message ?? err, 400)
    errors.push({ source: 'sosProposed', message, at: now })
    sosStatus = { ...(prevSources.sosProposed ?? { name: 'Kansas Secretary of State — Proposed Permanent K.A.R. open for comment', url: SOS_URL, count: sosItems.length }), ok: false, lastAttemptAt: now, error: message }
    console.warn(`SOS proposed K.A.R. refresh failed; preserving ${sosItems.length} previously verified bundle(s): ${message}`)
  }

  let regResult
  let regStatus = { ...(prevSources.ksRegister ?? {}) }
  try {
    regResult = await fetchRegister(prev)
    const base = { name: 'Kansas Register — official rules.ks.gov policy library API', url: 'https://rules.ks.gov/browse/collections/' + REG_COLLECTION, lastAttemptAt: now, issuesScanned: regResult.issuesScanned, volume: regResult.volumeName, count: regResult.items.length }
    if (regResult.ok) {
      regStatus = { ...base, ok: true, lastSuccessAt: now, error: '', scannedIssues: regResult.issuesScanned }
      console.log(`Kansas Register volume ${regResult.volumeName}: ${regResult.issuesScanned} issues scanned, ${regResult.items.length} regulation documents`)
    } else {
      regStatus = { ...base, ...(prevSources.ksRegister ?? {}), ok: false, lastAttemptAt: now, error: regResult.error, count: regResult.items.length, issuesScanned: regResult.issuesScanned }
      errors.push({ source: 'ksRegister', message: regResult.error, at: now })
      console.warn(`Kansas Register refresh incomplete; preserving previously verified documents: ${regResult.error}`)
    }
  } catch (err) {
    const message = clean(err?.message ?? err, 400)
    errors.push({ source: 'ksRegister', message, at: now })
    const preserved = prevDocs.filter((d) => d.sourceKind === 'ks-register')
    regResult = { ok: false, items: preserved, scannedIssues: prev?.scannedIssues ?? {}, issuesScanned: 0, volume: prevSources.ksRegister?.volume ?? null, volumeName: '' }
    regStatus = { ...(prevSources.ksRegister ?? { name: 'Kansas Register — official rules.ks.gov policy library API', url: 'https://rules.ks.gov/browse/collections/' + REG_COLLECTION }), ok: false, lastAttemptAt: now, error: message, count: preserved.length }
    console.warn(`Kansas Register refresh failed; preserving ${preserved.length} previously verified document(s): ${message}`)
  }

  const documents = [...sosItems, ...(regResult.items ?? [])].map((d) => {
    const cls = classifyDoc(d)
    return { ...d, proposed: cls.proposed, enforceable: cls.enforceable, statusCode: cls.statusCode, statusLabel: cls.statusLabel }
  })
  const byType = {}
  for (const d of documents) byType[d.type] = (byType[d.type] ?? 0) + 1
  const activeDate = TODAY
  const doc = {
    schema: 1,
    generatedAt: now,
    lastAttemptAt: now,
    today: activeDate,
    source: {
      name: 'Kansas Secretary of State / Kansas Register (official rules.ks.gov policy library)',
      publisher: 'Kansas Secretary of State, Office of the Revisor of Statutes',
      url: 'https://sos.ks.gov/publications/kansas-administrative-regulations.html',
      proposedUrl: SOS_URL,
      registerUrl: `https://rules.ks.gov/browse/collections/${REG_COLLECTION}`,
      note: 'Official proposed-regulation and Kansas Register documents. Hearing notices and proposed regulations are not law. Adopted/temporary regulations are classified by explicit effective/amended dates in official text; verify current effective status and subsequent amendments on rules.ks.gov before enforcement.',
    },
    sources: {
      sosProposed: { ...sosStatus, ok: !!sosStatus.ok, lastSuccessAt: sosStatus.lastSuccessAt ?? null },
      ksRegister: { ...regStatus, ok: !!regStatus.ok, lastSuccessAt: regStatus.lastSuccessAt ?? null },
    },
    scannedIssues: regResult.scannedIssues ?? {},
    complete: !!(sosStatus.ok && regStatus.ok),
    counts: { documents: documents.length, proposedBundles: sosItems.length, registerDocuments: (regResult.items ?? []).length, byType, citations: new Set(documents.flatMap((d) => d.citations ?? [])).size, upcomingEffective: documents.filter((d) => d.effectiveDate && d.effectiveDate > TODAY).length },
    errors,
    documents,
  }
  mkdirSync(path.dirname(OUT), { recursive: true })
  writeFileSync(OUT, JSON.stringify(doc, null, 1) + '\n')
  console.log(`KAR monitor saved: ${documents.length} documents (${JSON.stringify(byType)}), complete=${doc.complete}, errors=${errors.length}`)
  // Never silently report a failed refresh as successful. Exit non-zero only when
  // there is no previously verified data at all; otherwise workflow warnings and
  // the manifest's per-source ok/lastSuccessAt fields carry the failure state.
  if (!documents.length) process.exitCode = 1
}

if (process.argv[1] && process.argv[1].endsWith('fetch-kar-monitor.mjs')) {
  await main()
}
