// Curated coverage policy for Kansas statewide enforcement statutes that are
// not on the Atchison fine sheet. The annual legislative sync only sees newly
// enacted/amended sections, so long-standing offenses must be maintained here
// explicitly. This module is shared by the one-time/backfill importer and the
// coverage audit so the two can never drift apart.
//
// Scope: substantive traffic offenses in chapter 8 (rules of the road and
// equipment, plus specific licensing/registration/accident offenses), crimes
// in chapter 21 (articles 53-65, excluding definitions, sentencing, civil
// remedies and other non-charge provisions), and specific criminal offenses in
// chapters 22 and 41. Administrative, procedural and penalty-only sections are
// deliberately not turned into lookup cards.

export const COVERAGE_CHAPTERS = ['8', '21', '22', '41']

// Chapter 21: definitions, scope, evidence, sentencing, civil remedies and
// other provisions that are not themselves a charge.
export const SKIP_21 =
  /^(?:Repealed|Definitions?\b|Citation of act|Severability|Application\b|Effective date|Scope\b|Evidence\b|Factors\b|Costs\b|Treatment\b|Uniformity|Penalties|Civil remedies|Same;|Provisions of certain|When )/i

// Chapter 8: administrative rule-making, definitions, speed-limit schedules
// and procedural provisions that do not state a driver offense.
export const SKIP_8 =
  /^(?:Repealed|Application\b|Scope and effect|Approval or disapproval|Definitions?\b|Alteration of maximum|Wabaunsee|Maximum and minimum speed limits fixed|Certain violations|Rural school zone speed limits|Special speed limitation on motor-driven|Special speed limitations applicable|Violations of speed limits; requirements|Authority of police officer|Additional parking regulations|School crossing guards|Removal of vehicles|Same;|Spot inspections|Inspection by highway patrol|Lamps, brakes and other equipment on bicycles|Application of K\.S\.A\.)/i

export const EXCLUDE_21 = new Set([
  '21-5804', // prima facie evidence only
  '21-6109', '21-6110', '21-6111', '21-6113', '21-6114', // indoor clean air act (civil/local)
  '21-5932', '21-5934', // defenses/remedies
  '21-6330', '21-6331', // civil forfeiture / attorneys
])

// Specific substantive sections outside the chapter 21/8 article ranges above.
export const EXTRA_COVERAGE_CODES = [
  // Chapter 21 inchoate crimes and older standalone offenses.
  '21-1213', '21-1801', '21-2801', '21-2802', '21-5229', '21-5301', '21-5302', '21-5303',
  // Chapter 8 licensing, identification, accident and size/weight offenses.
  '8-1,117', '8-113', '8-116', '8-199', '8-199a', '8-1,130', '8-1,130a', '8-245', '8-258',
  '8-263', '8-265', '8-287', '8-2,132', '8-2,136', '8-2,144', '8-1017', '8-1022', '8-1327',
  '8-1345', '8-1348', '8-1589', '8-1595', '8-1596', '8-1604', '8-1608', '8-1609', '8-1701',
  '8-1901', '8-1902', '8-1903', '8-1904', '8-1906', '8-1907', '8-1909', '8-2010b', '8-2102',
  '8-2110', '8-2434',
  // Chapter 22 criminal-procedure offenses that carry their own charge.
  '22-2517', '22-2711', '22-2809a', '22-4405', '22-4903',
  // Chapter 41 alcohol offenses not captured by the article ranges.
  '41-104', '41-407', '41-508', '41-701', '41-702', '41-703', '41-704', '41-708', '41-711',
  '41-712', '41-713', '41-715', '41-717', '41-718', '41-720', '41-722', '41-724', '41-726',
  '41-728', '41-729', '41-730', '41-803', '41-901', '41-903', '41-905', '41-2604', '41-2610',
  '41-2615', '41-2620', '41-2632', '41-2633', '41-2636', '41-2639', '41-2640', '41-2704',
  '41-2705', '41-2706', '41-2722', '41-2725', '41-2726', '41-2905', '41-2906',
]

export function coverageKey(code) {
  return code
}

// Returns official index entries that the coverage policy requires but that
// are not yet in sections.json. `tracked` is a Set of K.S.A. codes.
export function selectCoverageGaps(index, tracked) {
  const byCode = new Map(index.map((x) => [x.code, x]))
  const wanted = new Map()
  for (const x of index) {
    if (tracked.has(x.code)) continue
    if (x.chapter === '21') {
      const m = x.code.match(/^21-(\d+)/)
      const n = m ? Number(m[1]) : 0
      if (n >= 5401 && n <= 6509 && !SKIP_21.test(x.caption) && !EXCLUDE_21.has(x.code)) wanted.set(x.code, x)
    } else if (x.chapter === '8') {
      if (/^8-(?:15\d\d|15,|17\d\d|18\d\d)/.test(x.code) && !SKIP_8.test(x.caption)) wanted.set(x.code, x)
    }
  }
  for (const code of EXTRA_COVERAGE_CODES) {
    const x = byCode.get(code)
    if (x && !tracked.has(code)) wanted.set(code, x)
  }
  return [...wanted.values()]
}
