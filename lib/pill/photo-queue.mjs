// Pure search/filter helpers for the administrator missing-photograph queue.
function norm(v) { return String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim() }
function compact(v) { return String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '') }

export const GAP_REASON_LABELS = {
  missing_photograph: 'Missing photograph — no approved source',
  broken_link: 'Broken/removed remote photograph link',
  disabled_provider: 'Provider/photo disabled by policy',
  licensing_restriction: 'Licensing restriction — photo/media exists but reuse permission unresolved',
  failed_association: 'Failed/unverified product association',
  other: 'Other',
}

export function gapReasonLabel(code) { return GAP_REASON_LABELS[code] || code || 'Unknown' }

export function filterMissingQueue(entries, { query = '', reason = 'all', priority = 'all', schedule = 'all' } = {}) {
  const q = norm(query)
  const tokens = q.split(' ').filter(Boolean)
  return (Array.isArray(entries) ? entries : []).filter((e) => {
    if (!e) return false
    if (reason && reason !== 'all' && e.reasonCode !== reason) return false
    if (priority && priority !== 'all' && e.priority !== priority) return false
    if (schedule && schedule !== 'all') {
      const fed = Array.isArray(e.federalSchedules) ? e.federalSchedules : []
      const ks = Array.isArray(e.kansasSchedules) ? e.kansasSchedules : []
      if (schedule.startsWith('federal:')) { if (!fed.includes(schedule.slice(8))) return false }
      else if (schedule.startsWith('kansas:')) { if (!ks.includes(schedule.slice(7))) return false }
      else if (schedule === 'controlled') { if (!fed.length && !ks.length) return false }
      else if (schedule === 'none') { if (fed.length || ks.length) return false }
      else return false
    }
    if (!tokens.length) return true
    const hay = norm([
      e.imprint, e.dosageForm, ...(e.colors || []), ...(e.shapes || []), ...(e.names || []),
      ...(e.ndcs || []), ...(e.labelers || []), e.reasonCode, gapReasonLabel(e.reasonCode),
      e.sizeMm, e.scoreValue, ...(e.federalSchedules || []), ...(e.kansasSchedules || []),
    ].filter((x) => x !== null && x !== undefined).join(' '))
    const hayCompact = compact(hay)
    return tokens.every((t) => hay.includes(t) || hayCompact.includes(compact(t)))
  })
}

export function missingQueueSummary(entries) {
  const list = Array.isArray(entries) ? entries : []
  const reasons = {}, priorities = {}
  let records = 0, controlled = 0, dailyMed = 0, adminReported = 0
  for (const e of list) {
    if (!e) continue
    reasons[e.reasonCode || 'unknown'] = (reasons[e.reasonCode || 'unknown'] || 0) + 1
    priorities[e.priority || 'normal'] = (priorities[e.priority || 'normal'] || 0) + 1
    records += Number(e.recordCount || 0)
    if ((e.federalSchedules?.length || 0) || (e.kansasSchedules?.length || 0)) controlled++
    if (Number(e.dailyMedMediaCount || 0) > 0) dailyMed++
    if (Number(e.adminReported || 0) > 0) adminReported++
  }
  return { appearances: list.length, records, controlledAppearances: controlled, dailyMedMediaAppearances: dailyMed, adminReportedAppearances: adminReported, reasons, priorities }
}

export function priorityBoostMap(queue) {
  const map = new Map()
  for (const e of Array.isArray(queue?.entries) ? queue.entries : []) {
    const score = Number(e?.priorityScore || 0)
    for (const ndc of Array.isArray(e?.ndcs) ? e.ndcs : []) map.set(String(ndc), Math.max(map.get(String(ndc)) || 0, score))
  }
  return map
}

export function prioritizeRecords(records, queue, priorityNdcs = null) {
  const boost = priorityBoostMap(queue)
  const reported = priorityNdcs instanceof Map ? priorityNdcs : new Map()
  return [...(Array.isArray(records) ? records : [])]
    .map((record, index) => ({ record, index, score: Math.max(boost.get(String(record?.productNdc || '')) || 0, reported.has(String(record?.productNdc || '')) ? 100 + (reported.get(String(record?.productNdc || '')) || 0) : 0) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.record)
}
