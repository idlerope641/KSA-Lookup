// Central state registry for the future nationwide application. Kansas is the
// only active/operational state; all other states are placeholders with no
// fabricated statutes, sources, coverage or databases.
export type StateAvailability = 'active' | 'internal-development' | 'private-beta' | 'coming-soon' | 'unavailable'

export type StateConfig = {
  id: string
  name: string
  abbreviation: string
  availability: StateAvailability
  officialSources: Array<{ label: string; url: string; type: 'statutes' | 'regulations' | 'legislature' | 'courts' | 'wildlife' | 'register' | 'other' }>
  citationFormats: { statute: string; regulation: string; case: string; court: string }
  legislature?: { api?: string; billSearch?: string }
  legalDatabaseVersion: string
  searchIndex: { id: string; packagePath: string; packages: string[] }
  lastSuccessfulSync?: string
  coverage: { operational: boolean; statutes: boolean; regulations: boolean; caseLaw: boolean; wildlife: boolean; federal: boolean; legislativeNews: boolean; notes: string }
  terminology: {
    stateName: string
    statutePrefix: string
    regulationPrefix: string
    courtSystem: string
    municipalCourt: string
    districtCourt: string
    appellateCourt: string
    wildlifeAgency: string
    legislature: string
  }
  supportedLegalCategories: string[]
  officerTools: string[]
  courtTerminology: string[]
  offlineDownloads: { available: boolean; packagePath: string; selective: boolean }
  disclaimers: string[]
  branding: { appName: string; shortName: string }
  modules: { legalData: string; sync: string; search: string; court?: string }
}

const KS: StateConfig = {
  id: 'ks',
  name: 'Kansas',
  abbreviation: 'KS',
  availability: 'active',
  officialSources: [
    { label: 'Kansas Office of the Revisor of Statutes — K.S.A.', url: 'https://www.ksrevisor.gov/statutes/', type: 'statutes' },
    { label: 'Kansas Secretary of State — rules.ks.gov K.A.R. and Kansas Register', url: 'https://rules.ks.gov/', type: 'regulations' },
    { label: 'Kansas Legislature official API', url: 'https://kslegislature.gov/api/v1/', type: 'legislature' },
    { label: 'Kansas Judicial Branch — Published Decisions', url: 'https://kscourts.gov/Cases-Decisions/Decisions', type: 'courts' },
    { label: 'Kansas Department of Wildlife and Parks — Regulations & Statutes', url: 'https://ksoutdoors.gov/programs-services/law-enforcement/regulations-statutes', type: 'wildlife' },
    { label: 'Kansas Register (official policy library collection)', url: 'https://rules.ks.gov/browse/collections/29b1a920-facc-44b1-89b2-a5ef675bf1bc', type: 'register' },
  ],
  citationFormats: {
    statute: 'K.S.A. {chapter}-{section} (e.g., K.S.A. 8-1567)',
    regulation: 'K.A.R. {agency}-{article}-{section} (e.g., K.A.R. 115-25-9)',
    case: 'No. {docket} (Kan. {year}) or neutral CourtListener citation when docket unavailable',
    court: 'Kansas {Supreme Court | Court of Appeals}',
  },
  legislature: { api: 'https://kslegislature.gov/api/v1/', billSearch: 'https://kslegislature.gov/' },
  legalDatabaseVersion: '2.0.0',
  searchIndex: { id: 'ks-smart-v1', packagePath: 'states/ks/search-indexes/', packages: ['states/ks/search-indexes/smart-index.json.gz'] },
  coverage: {
    operational: true,
    statutes: true,
    regulations: true,
    caseLaw: true,
    wildlife: true,
    federal: true,
    legislativeNews: true,
    notes: '89 K.S.A. chapters (45,013 unique official records), 117 K.A.R. agencies (18,934 policies), KDWP official snapshots, published appellate case-law metadata/mirror excerpts, selected federal references and official legislative/regulatory News. Verify current official law before enforcement.',
  },
  terminology: {
    stateName: 'Kansas',
    statutePrefix: 'K.S.A.',
    regulationPrefix: 'K.A.R.',
    courtSystem: 'Kansas Judicial Branch',
    municipalCourt: 'Municipal Court',
    districtCourt: 'District Court',
    appellateCourt: 'Kansas Court of Appeals / Kansas Supreme Court',
    wildlifeAgency: 'Kansas Department of Wildlife and Parks (KDWP)',
    legislature: 'Kansas Legislature',
  },
  supportedLegalCategories: ['K.S.A.', 'K.A.R.', 'KDWP', 'Case Law', 'Federal', 'Legislative News', 'Municipal Ordinances'],
  officerTools: ['Lookup', 'Cheat Sheet', 'Citations', 'Court Calendar', 'News', 'Department Profile', 'Fine Schedule', 'Offline Legal Database'],
  courtTerminology: ['Municipal Court', 'District Court', 'Traffic Court', 'Criminal Hearing', 'Trial', 'Subpoena', 'Preliminary Hearing', 'Administrative Hearing'],
  offlineDownloads: { available: true, packagePath: 'states/ks/', selective: true },
  disclaimers: [
    'KSA Lookup is a legal reference and officer productivity tool, not legal advice. Verify current official statutes, regulations, court decisions and local policy before enforcement or citation.',
    'Court appointment dates are officer-entered; do not treat them as official court scheduling records. Verify all court dates with the court.',
  ],
  branding: { appName: 'KSA Lookup', shortName: 'KSA Lookup' },
  modules: { legalData: 'states/ks/legal', sync: 'scripts/sync (Kansas module)', search: 'lib/search + lib/smart', court: 'lib/calendar' },
}

const STATE_NAMES: Array<[string, string]> = [
  ['al', 'Alabama'], ['ak', 'Alaska'], ['az', 'Arizona'], ['ar', 'Arkansas'], ['ca', 'California'], ['co', 'Colorado'], ['ct', 'Connecticut'], ['de', 'Delaware'], ['fl', 'Florida'], ['ga', 'Georgia'], ['hi', 'Hawaii'], ['id', 'Idaho'], ['il', 'Illinois'], ['in', 'Indiana'], ['ia', 'Iowa'], ['ks', 'Kansas'], ['ky', 'Kentucky'], ['la', 'Louisiana'], ['me', 'Maine'], ['md', 'Maryland'], ['ma', 'Massachusetts'], ['mi', 'Michigan'], ['mn', 'Minnesota'], ['ms', 'Mississippi'], ['mo', 'Missouri'], ['mt', 'Montana'], ['ne', 'Nebraska'], ['nv', 'Nevada'], ['nh', 'New Hampshire'], ['nj', 'New Jersey'], ['nm', 'New Mexico'], ['ny', 'New York'], ['nc', 'North Carolina'], ['nd', 'North Dakota'], ['oh', 'Ohio'], ['ok', 'Oklahoma'], ['or', 'Oregon'], ['pa', 'Pennsylvania'], ['ri', 'Rhode Island'], ['sc', 'South Carolina'], ['sd', 'South Dakota'], ['tn', 'Tennessee'], ['tx', 'Texas'], ['ut', 'Utah'], ['vt', 'Vermont'], ['va', 'Virginia'], ['wa', 'Washington'], ['wv', 'West Virginia'], ['wi', 'Wisconsin'], ['wy', 'Wyoming'],
]

function placeholder(id: string, name: string): StateConfig {
  const abbreviation = id.toUpperCase()
  return {
    id,
    name,
    abbreviation,
    availability: 'coming-soon',
    officialSources: [],
    citationFormats: { statute: '{state statute citation format not yet configured}', regulation: '{state regulation citation format not yet configured}', case: '{state case citation format not yet configured}', court: '{state court system not yet configured}' },
    legalDatabaseVersion: '0.0.0-unavailable',
    searchIndex: { id: `${id}-unconfigured`, packagePath: `states/${id}/search-indexes/`, packages: [] },
    coverage: { operational: false, statutes: false, regulations: false, caseLaw: false, wildlife: false, federal: false, legislativeNews: false, notes: 'No legal database or ingestion module has been implemented or verified for this state.' },
    terminology: { stateName: name, statutePrefix: 'Statutes', regulationPrefix: 'Regulations', courtSystem: `${name} court system`, municipalCourt: 'Municipal Court', districtCourt: 'District Court', appellateCourt: 'Appellate Court', wildlifeAgency: 'Wildlife agency', legislature: `${name} Legislature` },
    supportedLegalCategories: [],
    officerTools: [],
    courtTerminology: [],
    offlineDownloads: { available: false, packagePath: `states/${id}/`, selective: false },
    disclaimers: ['This state is not operational. No legal data or coverage is available or represented as verified.'],
    branding: { appName: 'KSA Lookup', shortName: 'KSA Lookup' },
    modules: { legalData: `states/${id}/unconfigured`, sync: `states/${id}/unconfigured`, search: `states/${id}/unconfigured` },
  }
}

export const STATE_CONFIGS: StateConfig[] = STATE_NAMES.map(([id, name]) => (id === 'ks' ? KS : placeholder(id, name)))
export const ACTIVE_STATE_ID = 'ks'
export const OPERATIONAL_STATES = STATE_CONFIGS.filter((s) => s.availability === 'active')
export const DEFAULT_STATE_ID = ACTIVE_STATE_ID

export function getStateConfig(id: string | null | undefined): StateConfig | undefined {
  return STATE_CONFIGS.find((s) => s.id === String(id ?? '').toLowerCase())
}
export function activeStateConfig(): StateConfig {
  return getStateConfig(ACTIVE_STATE_ID) ?? KS
}
export function stateNameFor(id: string): string {
  return getStateConfig(id)?.name ?? id.toUpperCase()
}
export function canActivateState(id: string): boolean {
  const cfg = getStateConfig(id)
  // Activation requires an implemented, verified legal database module. Only
  // Kansas currently satisfies that requirement.
  return !!cfg && cfg.availability === 'active' && cfg.coverage.operational && cfg.coverage.statutes && cfg.coverage.regulations && cfg.legalDatabaseVersion !== '0.0.0-unavailable'
}
export function stateDisclaimers(id: string): string[] {
  return getStateConfig(id)?.disclaimers ?? []
}
/** Resolve a user's primary state; existing users default to Kansas. */
export function resolveUserState(stored?: string | null): string {
  const cfg = getStateConfig(stored)
  return cfg && canActivateState(cfg.id) ? cfg.id : DEFAULT_STATE_ID
}
