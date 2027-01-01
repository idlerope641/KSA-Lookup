// Permanent regression checks for the CopHub Lookup redesign, navigation and
// administrator visibility/security. Run by CI before beta deployment.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LOOKUP_CATEGORIES, QUICK_TOOLS, STANDARD_TABS, ADMIN_TABS, navTabs, tabLabel,
  categoryById, filterForCategory, isDashboardVisible, shouldRestoreDashboardOnQueryChange, categoryResultFilter,
} from '../../lib/lookup-ui.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
let passed = 0, failed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 300) : '')) }
}

// ---- Pure navigation / state model ----
check('legal categories are the four required cards in order', LOOKUP_CATEGORIES.map((c) => c.id).join(',') === 'ksa-kar,kdwp,case-law,city')
check('legal category titles and subtitles match requirements', JSON.stringify(LOOKUP_CATEGORIES.map((c) => [c.title, c.subtitle])) === JSON.stringify([
  ['KSA / KAR', 'Statutes & Regulations'], ['KDWP', 'Hunting, Fishing, Boating'], ['Case Law', 'Kansas & Federal'], ['City Ordinances', 'Local Codes'],
]))
check('quick tools are the four required stacked cards in order', JSON.stringify(QUICK_TOOLS.map((t) => [t.id, t.title, t.subtitle])) === JSON.stringify([
  ['pill', 'Pill Identifier', 'Search by imprint, color and shape'],
  ['speeding', 'Speeding Calculator', 'Calculate fines and court costs'],
  ['citation', 'Citation', 'Create, view and manage citations'],
  ['department', 'Department Resources', 'Fine schedule, court costs and more'],
]))
check('standard tabs are exactly five in order', STANDARD_TABS.join(',') === 'lookup,sheet,citation,news,settings')
check('authorized admin tabs are exactly six with Admin last', ADMIN_TABS.join(',') === 'lookup,sheet,citation,news,settings,admin')
check('navTabs returns 5 standard and 6 only when adminVerified is strictly true', navTabs(false).length === 5 && navTabs(undefined).length === 5 && navTabs('true').length === 5 && navTabs(true).length === 6 && navTabs(true)[5] === 'admin')
check('tab labels match required navigation wording', ['lookup', 'sheet', 'citation', 'news', 'settings', 'admin'].map(tabLabel).join(',') === 'Lookup,Cheat Sheet,Citations,News,Settings,Admin')
check('category mapping preserves filters', filterForCategory('ksa-kar') === 'All' && filterForCategory('kdwp') === 'KDWP' && filterForCategory('case-law') === 'Case Law' && filterForCategory('city') === 'City Ordinances' && categoryById('kdwp')?.title === 'KDWP')
check('dashboard visibility model covers empty dashboard, search, category and non-dashboard filters', isDashboardVisible({ query: '', filter: 'All', browseCategory: null }) && !isDashboardVisible({ query: 'inter', filter: 'All', browseCategory: null }) && !isDashboardVisible({ query: '', filter: 'KDWP', browseCategory: null }) && !isDashboardVisible({ query: '', filter: 'All', browseCategory: 'ksa-kar' }) && !isDashboardVisible({ query: '', filter: 'Speeding', browseCategory: null }))
check('clearing a non-empty search restores the dashboard, clearing empty/whitespace input does not reset category selection', shouldRestoreDashboardOnQueryChange('inter', '') === true && shouldRestoreDashboardOnQueryChange(' ', '') === false && shouldRestoreDashboardOnQueryChange('', '') === false && shouldRestoreDashboardOnQueryChange('', 'k') === false)
check('KSA/KAR category result filter keeps statutes and KAR, excludes case law and city ordinances', categoryResultFilter('ksa-kar', { reference_type: 'kar' }) && categoryResultFilter('ksa-kar', { ksa_code: '8-1703', sub_category: 'Traffic Signals' }) && !categoryResultFilter('ksa-kar', { reference_type: 'case_law' }) && !categoryResultFilter('ksa-kar', { reference_type: 'kdwp' }) && !categoryResultFilter('ksa-kar', { sub_category: 'Atchison City Ordinances' }) && categoryResultFilter('kdwp', { reference_type: 'kdwp' }))

// ---- Source structure: header, dashboard, Quick Tools, settings ----
const page = read('app/page.tsx')
const layout = read('app/layout.tsx')
const dashboard = read('app/lookup-dashboard.tsx')
const css = read('app/lookup-redesign.css')
const searchBar = read('app/search-bar.tsx')
const cloud = read('lib/cloud.ts')
const audit = read('scripts/audit-security.mjs')

check('header preserves shield logo, black/blue CopHub wordmark and Law Enforcement Toolkit subtitle', page.includes('cophub-emblem.svg') && page.includes('Law Enforcement Toolkit') && page.includes('brand-cop') && page.includes('brand-hub') && page.includes('data-open-settings') && css.includes('.brand-header .brand-hub'))
check('unified search placeholder is exact and accessible', searchBar.includes('placeholder="Search statutes, keywords or describe a situation."') && searchBar.includes('aria-label="Search statutes, keywords or describe a situation."'))
check('Lookup heading sits above the unified search and dashboard', page.indexOf('lookup-screen-title') < page.indexOf('<SearchBar') && page.indexOf('<SearchBar') < page.indexOf('<LookupDashboard'))
check('dashboard is rendered only from the pure visibility model and keeps SearchBar mounted', page.includes('const showDashboard = isDashboardVisible(') && page.includes("searchMode === 'all' && !!q.trim()") && dashboard.includes('data-lookup-dashboard') && page.includes('{showDashboard ? ('))
check('dashboard renders legal category cards via the shared component', dashboard.includes('data-legal-categories') && dashboard.includes('data-legal-category={cat.id}') && LOOKUP_CATEGORIES.every((c) => dashboard.includes('CategoryIcon')) && dashboard.includes('Legal categories'))
check('dashboard renders four stacked Quick Tools cards with icon, title, subtitle and chevron', dashboard.includes('data-quick-tools') && dashboard.includes('data-quick-tool={tool.id}') && dashboard.includes('QuickToolIcon') && dashboard.includes('quick-tool-chevron') && dashboard.includes('quick-tool-subtitle') && dashboard.includes("tool.id === 'pill' ? '' : undefined"))
check('Quick Tools handlers wire to real existing features', page.includes('onOpenPill={openPillTool}') && page.includes('onOpenSpeeding={openSpeedingTool}') && page.includes('onOpenCitation={() => { setTab(\'citation\'); scrollMainTop() }}') && page.includes('onOpenDepartment={openDepartmentResources}') && page.includes('function openPillTool') && page.includes("setScreen('pill')") && page.includes("setFilter('Speeding')") && page.includes("setTab('citation')") && page.includes("setDepartmentInitialExpand('name')"))
check('legal category cards wire to real filters/content and back navigation', page.includes('activeCategory={browseCategory}') && page.includes('onSelectCategory={openCategory}') && page.includes('function openCategory') && page.includes('filterForCategory(next)') && page.includes("browseCategory === 'ksa-kar'") && page.includes('data-back-to-dashboard') && page.includes('function resetLookup') && page.includes('shouldRestoreDashboardOnQueryChange(prev, q)'))
check('City Ordinances uses configured department data with explicit empty state and configure action', page.includes('data-city-ordinances-empty') && page.includes('No department configured') && page.includes('does not invent local code information') && page.includes('data-configure-department') && page.includes('openDepartmentResources') && page.includes("enriched = enriched.filter((o) => o.sub_category !== 'Atchison City Ordinances')"))
check('city no-department and configured empty states have real configuration action', page.includes('No local ordinances configured') && page.includes('Configure Department') && page.includes('data-department-ordinances-info'))
check('My Profile / All Laws and Favorites remain accessible in browse/search toolbar', page.includes('data-lookup-mode-control') && page.includes('aria-checked={searchMode === \'profile\'}') && page.includes('aria-checked={searchMode === \'all\'}') && page.includes('data-favorites-shortcut') && page.includes('toggleFavoritesView'))
check('Settings tab and gear share one SettingsPanel implementation', page.includes("if (screen === 'database')") && page.includes('data-settings-panel') && page.includes('<SettingsPanel') && page.includes('onClick={openSettingsTab}') && page.includes('function openSettingsTab') && page.includes("setTab('settings')") && !page.includes("screen === 'settings'"))
check('scrollMainTop and settings back path preserve the main app shell/tab bar', page.includes('={() => { setTab(\'lookup\'); setScreen(\'main\') }}') && page.includes('data-tab-count={navTabs(adminVerified).length}'))
check('existing main features remain rendered in page', ['<CheatSheet', '<CitationsPanel', '<CourtCalendarPanel', '<AdminPanel', 'data-news-panel', '<PillIdentifier', 'LegalAcceptanceGate', 'FullKsaResults', 'FullKarResults'].every((x) => page.includes(x)))

// ---- Navigation & administrator security ----
check('bottom navigation is generated from navTabs(adminVerified) with no unconditional Admin tab', page.includes('{(navTabs(adminVerified) as Tab[]).map((t) => (') && page.includes('data-tab-count={navTabs(adminVerified).length}') && !page.includes('data-admin-tab={adminVerified'))
check('Admin tab button only exists inside the conditional navTabs map', (page.match(/data-admin-tab/g) || []).length === 1 && page.includes("data-admin-tab={t === 'admin' ? '' : undefined}"))
check('AdminPanel renders only behind server-verified adminVerified state', page.includes('{adminVerified && <AdminPanel session={cloudSession} />}') && page.includes("if (tab === 'admin' && !adminVerified) setTab('lookup')"))
check('administrator authorization uses existing Supabase is_admin RPC, not client flags/localStorage', cloud.includes("callRpc<boolean>('is_admin'") && page.includes('await checkIsAdmin(s, forceRefresh)') && !/adminVerified\s*[:=]\s*(?:true|localStorage|sessionStorage)/.test(page))
check('stale nav-layout local storage flag is removed and never used for authorization/display', layout.includes("localStorage.removeItem('cophub.beta.nav-layout')") && !layout.includes("getItem('cophub.beta.nav-layout')") && !page.includes("setItem('cophub.beta.nav-layout'") && !page.includes("getItem('cophub.beta.nav-layout'") && css.includes("[data-admin-layout][data-verified='false'] { display: none !important; }"))
check('admin check can be forced to refresh on auth/visibility changes', cloud.includes('checkIsAdmin(sessionOverride?: CloudSession | null, force = false)') && cloud.includes('if (!force && adminCheckCache') && cloud.includes('return !force && adminCheckCache'))
check('server-side admin gates remain intact in SQL migrations', (() => {
  const dir = path.join(ROOT, 'supabase', 'migrations')
  const sql = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n')
  const adminFns = [...sql.matchAll(/create or replace function public\.(admin_[a-z0-9_]+)\(/g)].map((m) => m[1])
  return adminFns.length >= 8 && sql.includes('create or replace function public.is_admin()') && sql.includes('from public.app_admins') && sql.includes("if not public.is_admin() then raise exception 'administrator access required'") && sql.includes('using (public.is_admin()) with check (public.is_admin())') && sql.includes('app_admins_admin_all')
})())
check('no administrator secrets or service-role keys in public app code', !/service_role|SUPABASE_SERVICE_ROLE|is_admin\s*=\s*true/i.test(page + layout + dashboard + searchBar + cloud) && !/NEXT_PUBLIC_[A-Z_]*SERVICE/i.test(read('next.config.ts')))
check('lookup redesign CSS defines light/dark tokens, four-column grid, stacked Quick Tools, 5/6 tab layouts, large text, narrow phones and safe areas', css.includes('--lookup-card-bg') && css.includes('repeat(4, minmax(0, 1fr))') && css.includes('.quick-tool-card') && css.includes("[data-tab-count='6']") && css.includes("html[data-size='large']") && css.includes('@media (max-width: 359px)') && css.includes('env(safe-area-inset-bottom') && css.includes('@media (prefers-reduced-motion: reduce)'))
check('audit-security includes redesigned navigation/admin visibility hardening checks', audit.includes('cophub.beta.nav-layout') && audit.includes('navTabs(adminVerified)'))
check('existing Smart Lookup engine and Pill Identifier remain present/isolated', fs.existsSync(path.join(ROOT, 'lib/smart/engine.mjs')) && fs.existsSync(path.join(ROOT, 'app/pill-identifier.tsx')) && fs.existsSync(path.join(ROOT, 'lib/pill/search.mjs')) && fs.existsSync(path.join(ROOT, 'scripts/pill/test.mjs')))

console.log(`\nLOOKUP REDESIGN TESTS: ${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
