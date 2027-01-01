export type LookupCategoryId = 'ksa-kar' | 'kdwp' | 'case-law' | 'city'
export type QuickToolId = 'pill' | 'speeding' | 'citation' | 'department'
export type LookupCategory = { id: LookupCategoryId; title: string; subtitle: string; filter: string; heading: string }
export type LookupQuickTool = { id: QuickToolId; title: string; subtitle: string }
export const LOOKUP_CATEGORIES: readonly LookupCategory[]
export const QUICK_TOOLS: readonly LookupQuickTool[]
export const STANDARD_TABS: readonly ['lookup', 'sheet', 'citation', 'news', 'settings']
export const ADMIN_TABS: readonly ['lookup', 'sheet', 'citation', 'news', 'settings', 'admin']
export function navTabs(adminVerified: boolean): readonly string[]
export function tabLabel(tab: string): string
export function categoryById(id: string | null | undefined): LookupCategory | null
export function filterForCategory(id: LookupCategoryId): string
export function isDashboardVisible(state: { query: string; filter: string; browseCategory: LookupCategoryId | null }): boolean
export function shouldRestoreDashboardOnQueryChange(prevQuery: string, nextQuery: string): boolean
export function categoryResultFilter(category: LookupCategoryId | null, item: { reference_type?: string; sub_category?: string | null }): boolean
