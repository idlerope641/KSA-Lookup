// Pure Lookup redesign definitions and UI state helpers. Shared by the React
// interface and permanent Node regression tests.

export const LOOKUP_CATEGORIES = [
  { id: 'ksa-kar', title: 'KSA / KAR', subtitle: 'Statutes & Regulations', filter: 'All', heading: 'Kansas Statutes & Administrative Regulations' },
  { id: 'kdwp', title: 'KDWP', subtitle: 'Hunting, Fishing, Boating', filter: 'KDWP', heading: 'Kansas Department of Wildlife and Parks' },
  { id: 'case-law', title: 'Case Law', subtitle: 'Kansas & Federal', filter: 'Case Law', heading: 'Kansas and Federal Case Law' },
  { id: 'city', title: 'City Ordinances', subtitle: 'Local Codes', filter: 'City Ordinances', heading: 'City Ordinances' },
]

export const QUICK_TOOLS = [
  { id: 'pill', title: 'Pill Identifier', subtitle: 'Search by imprint, color and shape' },
  { id: 'speeding', title: 'Speeding Calculator', subtitle: 'Calculate fines and court costs' },
  { id: 'citation', title: 'Citation', subtitle: 'Create, view and manage citations' },
  { id: 'department', title: 'Department Resources', subtitle: 'Fine schedule, court costs and more' },
]

export const STANDARD_TABS = ['lookup', 'sheet', 'citation', 'news', 'settings']
export const ADMIN_TABS = [...STANDARD_TABS, 'admin']

export function navTabs(adminVerified) {
  return adminVerified === true ? ADMIN_TABS : STANDARD_TABS
}

export function tabLabel(tab) {
  if (tab === 'lookup') return 'Lookup'
  if (tab === 'sheet') return 'Cheat Sheet'
  if (tab === 'citation') return 'Citations'
  if (tab === 'news') return 'News'
  if (tab === 'settings') return 'Settings'
  if (tab === 'admin') return 'Admin'
  return String(tab)
}

export function categoryById(id) {
  return LOOKUP_CATEGORIES.find((c) => c.id === id) || null
}

export function filterForCategory(id) {
  return categoryById(id)?.filter || 'All'
}

/** The redesigned dashboard replaces the empty lookups and categories. */
export function isDashboardVisible({ query, filter, browseCategory }) {
  return !String(query ?? '').trim() && filter === 'All' && !browseCategory
}

/** Clearing a non-empty search restores the dashboard and clears category filters. */
export function shouldRestoreDashboardOnQueryChange(prevQuery, nextQuery) {
  return !!String(prevQuery ?? '').trim() && !String(nextQuery ?? '').trim()
}

export function categoryResultFilter(category, item) {
  if (category !== 'ksa-kar') return true
  if (item?.reference_type === 'kar') return true
  if (item?.reference_type) return false
  return item?.sub_category !== 'Atchison City Ordinances'
}
