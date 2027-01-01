export type PillIngredient = { name: string; strength?: string | null }

export type PillConflict = {
  field: string
  openFda?: string | null
  dailyMed?: string | null
  previous?: unknown
  current?: unknown
  note?: string
}

export type PillVariance = {
  field: string
  openFda?: string | null
  dailyMed?: string | null
  resolution?: string
  note?: string
}

export type PillRecord = {
  id: string
  productNdc: string
  packageNdcs: string[]
  brandName: string | null
  genericName: string | null
  labelerName: string | null
  activeIngredients: PillIngredient[]
  strength: string | null
  dosageForm: string | null
  route: string[]
  productType: string | null
  prescriptionStatus: string | null
  marketingCategory: string | null
  marketingStatus: string | null
  status: 'current' | 'historical'
  historical: boolean
  historicalReason?: string | null
  marketingStartDate: string | null
  marketingEndDate: string | null
  listingExpirationDate: string | null
  imprint: string | null
  imprintParts: string[]
  imprintCompact: string
  imprintTokens: string[]
  colors: string[]
  shapes: string[]
  sizeMm: number | null
  scoreValue: number | null
  scoring: string | null
  rxcui: string | null
  unii: string[]
  deaSchedule: string | null
  federalSchedule: string | null
  federalScheduleStatus: string
  federalScheduleBasis: string | null
  federalLabelerAgreement: string | null
  kansasSchedule: string | null
  kansasScheduleStatus: string
  kansasScheduleBasis: string | null
  kansasScheduleNote?: string | null
  mediaRefs: string[]
  hasLabelMedia: boolean
  photoStatus?: string
  photoNote?: string
  conflicts: PillConflict[]
  sourceVariances: PillVariance[]
  flags: string[]
  source: {
    openFdaNdcUrl?: string | null
    openFdaApi?: string | null
    dailyMedSetId?: string | null
    dailyMedLabelUrl?: string | null
    dailyMedMediaApiUrl?: string | null
    rxNormUrl?: string | null
    deaScheduleUrl?: string | null
    federalScheduleUrl?: string | null
    kansasScheduleUrl?: string | null
    openFdaExportUrl?: string | null
    sourcePublishedDate?: string | null
    sourceRetrievedAt?: string | null
    bucket?: string | null
  }
  sourcePublishedDate: string | null
  firstSeenAt: string | null
  lastVerifiedAt: string | null
  lastSeenAt: string | null
}

export type PillSearchParams = {
  imprint1?: string
  imprint2?: string
  name?: string
  ingredient?: string
  strength?: string
  productNdc?: string
  packageNdc?: string
  rxcui?: string
  color?: string
  shape?: string
  sizeMin?: string | number
  sizeMax?: string | number
  scoring?: string
  manufacturer?: string
  schedule?: string
  kansasSchedule?: string
  status?: string
  page?: number
  pageSize?: number
}

export type PillResultItem = {
  record: PillRecord
  matchType: 'exact' | 'approximate' | 'name' | 'filter'
  approxReason: string | null
  score: number
  status: 'current' | 'historical'
  appearanceKey?: string
}

export type PillSearchOutput = {
  total: number
  page: number
  pageSize: number
  results: PillResultItem[]
  exactCount: number
  approximateCount: number
  nameFilterCount: number
  exactAppearanceGroups: number
  hasMore: boolean
  criteria: { hasImprint: boolean; hasName: boolean; hasFilters: boolean; hasImprintOnly: boolean }
}

export type PillEngine = {
  search: (params: PillSearchParams) => PillSearchOutput
  stats: { records: number; colors: Record<string, number>; shapes: Record<string, number> }
}
