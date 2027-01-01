// Fetch the official Kansas Administrative Regulations for Agency 115
// (Kansas Department of Wildlife and Parks) from the Kansas Secretary of
// State's public policy library (rules.ks.gov). Stores verified titles,
// citations, effective status, source URLs and accessible HTML text.
//
// Only writes data/kar.json after every policy fetch succeeds, so a partial or
// failed network run can never replace the committed dataset.
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { fetchWithTimeout } from './lib.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const P = (...parts) => path.join(ROOT, ...parts)
const API = 'https://rules.ks.gov/api/policy-library-public'
const COLLECTION = '0ae1e448-f5a1-4e09-9d6d-a488ac7c284a'
const AGENCY = 'a3eb93a7-9744-4211-9eb1-e5c35a33e724'
const SITE = 'https://rules.ks.gov'
const UA = { accept: 'application/json', 'user-agent': 'CopHub/2.1 (reference sync)' }

function htmlToText(html) {
  return String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&sect;/gi, '§')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

async function getJson(url) {
  const res = await fetchWithTimeout(url, { timeoutMs: 25000, retries: 2, headers: { accept: 'application/json' } })
  return JSON.parse(res)
}

async function main() {
  const agency = await getJson(`${API}/collections/${COLLECTION}/sections/${AGENCY}`)
  const articles = agency.childSections ?? []
  const policies = []
  for (const article of articles) {
    const section = await getJson(`${API}/collections/${COLLECTION}/sections/${article.uuid}`)
    for (const p of section.childPolicies ?? []) {
      policies.push({
        uuid: p.uuid,
        citation: p.sectionId || p.policyFields?.find((f) => f.key === 'citation_id')?.value || '',
        title: p.name,
        effectiveStatus: p.effectiveStatus ?? '',
        articleId: article.sectionId,
        articleName: article.name,
        articleUuid: article.uuid,
      })
    }
  }
  console.log(`Agency 115: ${articles.length} articles, ${policies.length} policies`)

  const out = new Array(policies.length)
  let cursor = 0
  const failures = []
  await Promise.all(Array.from({ length: Math.min(6, policies.length) }, async () => {
    while (true) {
      const i = cursor++
      if (i >= policies.length) break
      const meta = policies[i]
      try {
        const detailUrl = `${API}/collections/${COLLECTION}/policies/${meta.uuid}`
        const detail = await getJson(detailUrl)
        const policy = detail.policy ?? {}
        const version = (policy.policyVersions ?? []).find((v) => v.uuid === policy.currentVersionUuid) ?? (policy.policyVersions ?? []).find((v) => v.isActive) ?? (policy.policyVersions ?? [])[0] ?? {}
        const doc = version.accessibleHtmlDocument ?? policy.accessibleHtmlDocument ?? null
        if (!doc?.contentUrl) throw new Error('no accessible HTML document')
        const contentUrl = doc.contentUrl.startsWith('http') ? doc.contentUrl : `${SITE}${doc.contentUrl}`
        const html = await fetchWithTimeout(contentUrl, { timeoutMs: 25000, retries: 2, headers: { accept: 'text/html' } })
        const text = htmlToText(html)
        if (!text || text.length < 30) throw new Error('empty accessible HTML text')
        out[i] = {
          id: meta.uuid,
          citation: policy.citationId || meta.citation,
          title: policy.name || meta.title,
          agency: '115',
          agencyName: agency.name,
          article: meta.articleId,
          articleName: meta.articleName,
          effectiveStatus: policy.effectiveStatus || meta.effectiveStatus,
          sourceUrl: `${SITE}/browse/collections/${COLLECTION}/policies/${meta.uuid}`,
          apiUrl: detailUrl,
          contentUrl,
          contentHashSha256: doc.contentHashSha256 ?? '',
          text,
          fetchedAt: new Date().toISOString(),
        }
      } catch (err) {
        failures.push({ uuid: meta.uuid, citation: meta.citation, title: meta.title, error: err?.message ?? String(err) })
      }
      if ((i + 1) % 25 === 0) console.log(`  fetched ${i + 1}/${policies.length}`)
    }
  }))

  if (failures.length || out.some((x) => !x)) {
    console.error(`KAR fetch failed for ${failures.length} policies; existing data/kar.json left untouched`)
    for (const f of failures.slice(0, 10)) console.error(`  ${f.citation} ${f.title}: ${f.error}`)
    process.exit(1)
  }

  const sorted = [...out].sort((a, b) => String(a.citation).localeCompare(String(b.citation), undefined, { numeric: true }))
  const active = sorted.filter((p) => p.effectiveStatus === 'EFFECTIVE')
  const dataset = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    source: {
      name: 'Kansas Administrative Regulations — Agency 115 Kansas Department of Wildlife and Parks',
      publisher: 'Kansas Secretary of State, Office of the Revisor of Statutes',
      url: 'https://rules.ks.gov/',
      collection: COLLECTION,
      agency: AGENCY,
      note: 'Administrative regulations are legal references, not offenses. Verify current effective status before enforcement.',
    },
    counts: { policies: sorted.length, effective: active.length, ineffective: sorted.length - active.length, articles: articles.length },
    policies: sorted,
  }
  mkdirSync(P('data'), { recursive: true })
  writeFileSync(P('data/kar.json'), JSON.stringify(dataset) + '\n')
  writeFileSync(P('data/kar-status.json'), JSON.stringify({
    generatedAt: dataset.generatedAt,
    counts: dataset.counts,
    failures: 0,
    source: dataset.source,
  }, null, 1) + '\n')
  console.log(`KAR saved: ${sorted.length} policies (${active.length} effective)`)
}

main().catch((err) => { console.error('KAR sync crashed:', err?.message ?? err); process.exit(1) })
