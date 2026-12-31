// Per-source legal database status for the About section. The bundled file is
// replaced on every validated Beta sync/deploy; Settings also refreshes from
// public/source-status.json at runtime. Failed attempts are never displayed as
// successful sync dates.
import raw from '../data/source-status.json'

export type SourceEntry = {
  name?: string
  ok?: boolean
  lastAttemptAt?: string | null
  lastSuccessAt?: string | null
  detail?: string
  error?: string
  staleDocuments?: Array<{ id?: string; title?: string; fetchedAt?: string }>
}
export type SourceStatusFile = {
  schema?: number
  generatedAt?: string
  overall?: {
    ok?: boolean
    sourcesTotal?: number
    sourcesOk?: number
    failedSources?: string[]
    latestAnySourceSuccessAt?: string | null
    oldestSourceSuccessAt?: string | null
  }
  sources?: Record<string, SourceEntry>
}

export const BUNDLED_SOURCE_STATUS = raw as unknown as SourceStatusFile

export type StatusRow = {
  id: string
  label: string
  kind: 'Actively synchronized' | 'Verified snapshot'
  ok: boolean
  lastSuccessAt: string
  detail: string
  note: string
}

const OLDEST = (values: Array<string | null | undefined>): string => {
  const valid = values.filter((v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))).sort()
  return valid[0] ?? ''
}
const NEWEST = (values: Array<string | null | undefined>): string => {
  const valid = values.filter((v): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v))).sort()
  return valid[valid.length - 1] ?? ''
}
const time = (iso?: string | null) => {
  if (!iso) return 'never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
}

export function buildStatusRows(file: SourceStatusFile | null | undefined): StatusRow[] {
  const s = file?.sources ?? {}
  const row = (id: string, label: string, kind: StatusRow['kind'], ok: boolean, lastSuccessAt: string, detail: string, note = ''): StatusRow => ({
    id, label, kind, ok, lastSuccessAt, detail, note: note || `Last successful sync: ${time(lastSuccessAt)}`,
  })
  const ksaT = s.ksaTracked, ksaF = s.ksaFull
  const statutesOk = !!(ksaT?.ok && ksaF?.ok)
  const statutesLast = OLDEST([ksaT?.lastSuccessAt, ksaF?.lastSuccessAt])
  const statutes = row('statutes', 'Kansas Statutes (K.S.A.)', 'Actively synchronized', statutesOk, statutesLast, `${ksaF?.detail || '89 chapters'} · ${ksaT?.detail || 'tracked sections synced'}${!statutesOk ? ' · refresh failed; prior verified data preserved' : ''}`, statutesOk ? `Last successful sync: ${time(NEWEST([ksaT?.lastSuccessAt, ksaF?.lastSuccessAt]))}` : `Last successful sync: ${time(statutesLast)}`)

  const karFull = s.karFull, kar115 = s.karAgency115, karProp = s.karMonitorSosProposed, karReg = s.karMonitorRegister
  const karParts = [karFull, kar115, karProp, karReg]
  const karOk = karParts.every((x) => x?.ok !== false) && !!karFull?.ok
  const karLast = OLDEST(karParts.map((x) => x?.lastSuccessAt))
  const karDetail = `${karFull?.detail || '117 agencies'} · ${karReg?.detail || 'Kansas Register not checked'} · ${karProp?.detail || 'proposed regulations not checked'}${!karOk ? ' · one or more sources failed; prior verified data preserved' : ''}`
  const regulations = row('regulations', 'Administrative Regulations (K.A.R.)', 'Actively synchronized', karOk, karLast, karDetail, karOk ? `Last successful sync: ${time(NEWEST(karParts.map((x) => x?.lastSuccessAt)))}` : `Last successful sync: ${time(karLast)}`)

  const kdwp = s.kdwp
  const kdwpOk = !!kdwp?.ok
  const kdwpRow = row('kdwp', 'KDWP Wildlife Regulations & Notices', 'Verified snapshot', kdwpOk, kdwp?.lastSuccessAt || '', `${kdwp?.detail || 'Official KDWP regulation summaries and seasonal pages'}${kdwp?.error ? ` · ${kdwp.error}` : ' · Seasonal/area notices are snapshots; verify ksoutdoors.gov'}`, kdwp?.lastSuccessAt ? `Verified snapshot fetched ${time(kdwp.lastSuccessAt)}` : 'never')

  const caseLaw = s.caseLaw
  const caseOk = !!caseLaw?.ok
  const caseRow = row('caseLaw', 'Kansas Appellate Case Law', 'Verified snapshot', caseOk, caseLaw?.lastSuccessAt || '', `${caseLaw?.detail || 'Published appellate metadata'} · Official decisions page may block automation; updates use the CourtListener mirror when available${caseLaw?.error ? ` · ${caseLaw.error}` : ''}`, caseLaw?.lastSuccessAt ? `Last successful metadata update: ${time(caseLaw.lastSuccessAt)}` : 'never')

  const fed = s.federal
  const fedRow = row('federal', 'Federal Legal References', 'Verified snapshot', !!fed?.ok, fed?.lastSuccessAt || '', `${fed?.detail || 'Selected U.S. Code and C.F.R. references'} · Selected references, not exhaustive federal law`, fed?.lastSuccessAt ? `Verified snapshot fetched ${time(fed.lastSuccessAt)}` : 'never')

  const leg = s.legislativeNews
  const legRow = row('legislativeNews', 'Legislative News (Kansas Legislature)', 'Actively synchronized', !!leg?.ok, leg?.lastSuccessAt || '', `${leg?.detail || 'Bills and governor actions from the official API'}${leg?.error ? ` · ${leg.error}` : ''}`, leg?.lastSuccessAt ? `Last successful sync: ${time(leg.lastSuccessAt)}` : 'never')

  return [statutes, regulations, kdwpRow, caseRow, fedRow, legRow]
}
