// Build the legal-reference search dataset from the verified KAR and KDWP
// source files. References are intentionally separate from offenses: they
// carry reference_type, citation, source URL and full reference text, never
// fines, elements or citation-basket eligibility.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const read = (rel, fallback) => { try { return JSON.parse(readFileSync(P(rel), 'utf8')) } catch { return fallback } }
const cleanLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

function splitLong(paragraph, maxLen) {
  const out = []
  let rest = paragraph
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf(' ', maxLen)
    if (cut < maxLen * 0.5) cut = maxLen
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

function chunkText(text, maxLen = 1800) {
  const paragraphs = String(text ?? '')
    .split(/\n+/)
    .map((p) => cleanLine(p))
    .filter(Boolean)
    .flatMap((p) => (p.length > maxLen ? splitLong(p, maxLen) : [p]))
  const chunks = []
  let cur = ''
  for (const p of paragraphs) {
    if (cur && cur.length + 1 + p.length > maxLen) {
      chunks.push(cur)
      cur = p
    } else {
      cur = cur ? `${cur}\n${p}` : p
    }
  }
  if (cur) chunks.push(cur)
  return chunks
}

function excerpt(text, max = 320) {
  const s = cleanLine(text)
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s
}

function headingFor(chunk, fallback) {
  const first = cleanLine(chunk.split('\n')[0] ?? '')
  if (first.length >= 4 && first.length <= 90) return first
  return cleanLine(chunk).slice(0, 70) || fallback
}

function main() {
  const kar = read('data/kar.json', null)
  const kdwp = read('data/kdwp.json', null)
  const caseLaw = read('data/case-law.json', null)
  const federal = read('data/federal.json', null)
  if (!kar?.policies?.length) throw new Error('data/kar.json is missing or empty; run sync:kar first')
  if (!kdwp?.documents?.length) throw new Error('data/kdwp.json is missing or empty; run sync:kdwp first')

  const references = []

  // KAR: only currently effective policies are searchable references. The
  // complete KAR file remains available for audit/history.
  for (const policy of kar.policies) {
    if (policy.effectiveStatus !== 'EFFECTIVE') continue
    if (!policy.citation || !policy.title || !policy.text) continue
    const citationLabel = `K.A.R. ${policy.citation}`
    references.push({
      reference_type: 'kar',
      reference_id: `kar:${policy.citation}`,
      reference_citation: citationLabel,
      reference_authority: `Agency 115 — ${policy.agencyName ?? 'Kansas Department of Wildlife and Parks'}`,
      reference_heading: policy.articleName ?? '',
      reference_status: policy.effectiveStatus,
      reference_url: policy.sourceUrl,
      reference_text: policy.text,
      reference_hash: policy.contentHashSha256 ?? '',
      reference_fetched_at: policy.fetchedAt ?? '',
      title: policy.title,
      aliases: [
        policy.citation,
        citationLabel,
        `KAR ${policy.citation}`,
        policy.articleName ?? '',
        'Kansas Administrative Regulations',
        'KDWP regulation',
        'wildlife regulation',
      ].filter(Boolean),
      category: 'Legal Reference',
      sub_category: `K.A.R. · ${policy.articleName ?? 'KDWP regulation'}`,
      fine: 'Reference only',
      court_cost: '',
      no_court_cost: true,
      state_law: false,
      offense_type: '?',
      elements: [],
      quick_notes: `Reference only — not an offense. ${citationLabel} · ${policy.articleName ?? 'KDWP regulation'} · Effective administrative regulation.`,
    })
  }

  // KDWP: chunk the official regulation summaries into searchable reference
  // cards. Chunks overlap only by paragraph boundaries; all text is retained.
  const labels = {
    hunting: 'KDWP Hunting & Furharvesting Regulations',
    fishing: 'KDWP Fishing Regulations',
    boating: 'KDWP Boating Regulations',
    'hunting-web': 'KDWP Hunting & Furharvesting Regulations (web)',
    'fishing-web': 'KDWP Fishing Regulations (web)',
    'boating-web': 'KDWP Boating Regulations (web)',
    'notices-web': 'KDWP Notices, Seasonal Reports & Closures (web)',
  }
  let kdwpChunks = 0
  for (const doc of kdwp.documents) {
    const label = labels[doc.kind] ?? `KDWP ${doc.kind} Regulations`
    const chunks = chunkText(doc.text, 1800)
    chunks.forEach((chunk, index) => {
      if (chunk.length < 40) return
      const heading = headingFor(chunk, `Part ${index + 1}`)
      references.push({
        reference_type: 'kdwp',
        reference_id: `kdwp:${doc.id}:${index + 1}`,
        reference_citation: `${label} · Part ${index + 1}`,
        reference_authority: 'Kansas Department of Wildlife and Parks',
        reference_heading: heading,
        reference_status: doc.title,
        reference_url: doc.documentUrl,
        reference_source_page: doc.sourceUrl,
        reference_text: chunk,
        reference_hash: doc.contentHashSha256 ?? '',
        reference_fetched_at: doc.fetchedAt ?? '',
        title: `${label}: ${heading}`,
        aliases: [
          label,
          doc.title,
          doc.kind,
          'KDWP',
          'Kansas Department of Wildlife and Parks',
          doc.kind === 'hunting' ? 'hunting regulations' : doc.kind === 'fishing' ? 'fishing regulations' : 'boating regulations',
          heading,
        ].filter(Boolean),
        category: 'Legal Reference',
        sub_category: `KDWP · ${doc.kind.startsWith('hunting') ? 'Hunting & Furharvesting' : doc.kind.startsWith('fishing') ? 'Fishing' : doc.kind.startsWith('boating') ? 'Boating' : 'Notices & Seasonal Reports'} summary`,
        fine: 'Reference only',
        court_cost: '',
        no_court_cost: true,
        state_law: false,
        offense_type: '?',
        elements: [],
        quick_notes: `Reference only — not an offense. KDWP seasonal/location warning: verify dates, area restrictions and closures on ksoutdoors.gov. ${excerpt(chunk, 260)}`,
      })
      kdwpChunks++
    })
  }

  // Case law metadata index (published Kansas appellate decisions). Summary
  // excerpts are official opinion text excerpts from the source feed, not
  // holdings generated by KSA Lookup; subsequent history must be verified.
  let caseCount = 0
  for (const c of caseLaw?.cases ?? []) {
    const caseKey = c.docket || c.id || ''
    if (!caseKey || !c.title) continue
    const neutral = c.docket ? `No. ${c.docket}` : 'CourtListener opinion'
    const sourceLabel = c.sourceKind === 'courtlistener-feed'
      ? 'CourtListener (Free Law Project mirror) Published opinion feed'
      : 'Kansas Judicial Branch official metadata snapshot'
    const excerpt = String(c.summaryExcerpt || '').replace(/\s+/g, ' ').trim().slice(0, 1500)
    const statutes = Array.isArray(c.statutes) ? c.statutes : []
    const historyNote = c.historyNote || 'Subsequent history is not automatically verified. Check official Kansas appellate records before relying on this decision.'
    references.push({
      reference_type: 'case_law',
      reference_id: `case:${caseKey}`,
      reference_citation: `${neutral} · ${c.court} · ${c.date}`,
      reference_authority: `Kansas ${c.court} · ${c.status || 'Published'}`,
      reference_heading: c.date,
      reference_status: c.status || 'Published',
      reference_url: c.pdfUrl || c.sourceUrl,
      reference_source_page: c.sourceUrl,
      reference_text: `${c.title}\n${neutral}\n${c.court} · ${c.status || 'Published'} · Released ${c.date}\nSource: ${sourceLabel}\n${statutes.length ? `Statutes mentioned in the official excerpt: ${statutes.join(', ')}\n` : ''}\n${excerpt ? `Official opinion excerpt (not a generated holding summary):\n${excerpt}\n\n` : ''}${historyNote}`,
      reference_hash: '',
      reference_fetched_at: caseLaw.generatedAt || '',
      title: c.title,
      aliases: [caseKey, neutral, c.court, 'Kansas case law', 'published decision', c.date, ...(c.docket ? [c.docket] : [])],
      category: 'Legal Reference',
      sub_category: `Case law · Kansas ${c.court}`,
      fine: 'Reference only',
      court_cost: '',
      no_court_cost: true,
      state_law: false,
      offense_type: '?',
      elements: [],
      quick_notes: `Reference only — not an offense. ${neutral} · Kansas ${c.court} · Published ${c.date} · Source: ${sourceLabel}. ${excerpt ? 'Official opinion excerpt only; no independent holding interpretation. ' : ''}Subsequent history/controlling status must be verified on official Kansas appellate records.`,
    })
    caseCount++
  }

  // Federal legal references (U.S. Code / C.F.R.) from govinfo and eCFR.
  let federalChunks = 0
  for (const item of federal?.items ?? []) {
    const chunks = chunkText(item.text, 2200)
    chunks.forEach((chunk, index) => {
      if (chunk.length < 60) return
      const label = item.citation
      references.push({
        reference_type: 'federal',
        reference_id: `federal:${item.id}:${index + 1}`,
        reference_citation: `${label}${chunks.length > 1 ? ` · Part ${index + 1}` : ''}`,
        reference_authority: item.publisher,
        reference_heading: item.title,
        reference_status: 'Federal legal reference',
        reference_url: item.sourceUrl,
        reference_text: `${item.title}\n${item.citation}\n\n${chunk}`,
        reference_hash: item.contentHashSha256 || '',
        reference_fetched_at: item.fetchedAt || '',
        title: `${item.title} — ${label}`,
        aliases: [item.citation, label, item.title, 'federal law', 'United States Code', 'Code of Federal Regulations'],
        category: 'Legal Reference',
        sub_category: `Federal · ${item.id.startsWith('cfr-') ? 'C.F.R.' : 'U.S. Code'}`,
        fine: 'Reference only', court_cost: '', no_court_cost: true, state_law: false, offense_type: '?', elements: [],
        quick_notes: `Reference only — not an offense. ${label} · ${item.title} · Federal legal reference.`,
      })
      federalChunks++
    })
  }

  const dataset = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    sources: {
      kar: { generatedAt: kar.generatedAt, counts: kar.counts, source: kar.source },
      kdwp: { generatedAt: kdwp.generatedAt, counts: kdwp.counts, source: kdwp.source },
      caseLaw: caseLaw ? { generatedAt: caseLaw.generatedAt, counts: caseLaw.counts, source: caseLaw.source } : null,
      federal: federal ? { generatedAt: federal.generatedAt, counts: federal.counts, source: federal.source } : null,
    },
    counts: {
      total: references.length,
      karEffective: references.filter((r) => r.reference_type === 'kar').length,
      kdwpChunks,
      kdwpDocuments: kdwp.documents.length,
      caseLaw: caseCount,
      federal: federalChunks,
      federalSections: federal?.items?.length ?? 0,
    },
    references,
  }
  mkdirSync(P('data'), { recursive: true })
  writeFileSync(P('data/references.json'), JSON.stringify(dataset) + '\n')
  writeFileSync(P('data/references-status.json'), JSON.stringify({
    generatedAt: dataset.generatedAt,
    counts: dataset.counts,
    sources: dataset.sources,
  }, null, 1) + '\n')
  console.log(`legal references: ${dataset.counts.total} (${dataset.counts.karEffective} KAR effective, ${kdwpChunks} KDWP chunks from ${kdwp.documents.length} documents, ${caseCount} case law, ${federalChunks} federal chunks)`)
}

try { main() } catch (err) { console.error('reference index build failed:', err?.message ?? err); process.exit(1) }
