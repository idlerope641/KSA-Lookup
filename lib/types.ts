export type FineTier = {
  label: string
  fine: string
  surcharge?: string
  mustAppear?: boolean
  noCourtCost?: boolean
  courtCost?: string
}

export type Offense = {
  ksa_code: string | null
  city_ordinance: string | null
  city_section: string | null
  title: string
  aliases: string[]
  category: 'Traffic' | 'Criminal' | 'City Ordinance' | 'Drug / Common KSA' | 'Legal Reference' | 'Imported'
  sub_category: string
  fine: string
  court_cost: string
  /** Parking rows carry no court cost on the sheet. */
  no_court_cost?: boolean
  /** Mandatory appearance: no fine is written on the citation. */
  must_appear?: boolean
  /** Statewide law with no Atchison fine on the sheet (there is no Ord. 6667 section to charge). */
  state_law?: boolean
  offense_type: 'I' | 'M' | 'M/F' | 'F' | '?'
  elements: string[]
  quick_notes: string
  fine_tiers?: FineTier[]
  surcharge?: string
  court_cost_override?: string
  imported_fine?: string
  reference_type?: 'kar' | 'kdwp' | 'case_law' | 'federal'
  reference_id?: string
  reference_citation?: string
  reference_authority?: string
  reference_heading?: string
  reference_status?: string
  reference_url?: string
  reference_source_page?: string
  reference_text?: string
  reference_hash?: string
  reference_fetched_at?: string
}

export type Tab = 'lookup' | 'sheet' | 'citation' | 'news' | 'settings' | 'admin'

export const FILTERS = ['All', 'Full KSA', 'Traffic', 'Criminal', 'City Ordinances', 'K.A.R.', 'KDWP', 'Case Law', 'Federal', 'Favorites', 'Speeding'] as const
export type Filter = (typeof FILTERS)[number]

export const SPEEDING: { band: string; fine: string }[] = [
  { band: '6–10 mph', fine: '$40.00' },
  { band: '11–15 mph', fine: '$55.00' },
  { band: '16–20 mph', fine: '$75.00' },
  { band: '21–25 mph', fine: '$100.00' },
  { band: '26–30 mph', fine: '$125.00' },
  { band: '31–35 mph', fine: '$350.00' },
  { band: '36–40 mph', fine: '$400.00' },
  { band: '41 and over', fine: 'M/A' },
]

export const SCHOOL_ZONE_ADD = 10
export const COURT_COST = 80.5
