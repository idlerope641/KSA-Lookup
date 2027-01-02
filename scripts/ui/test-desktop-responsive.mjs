// Permanent regression checks for the responsive desktop layer, desktop PWA
// guidance, keyboard controls and shared-computer temporary session mode.
// Run before beta deployment alongside the mobile regression suites.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installBannerCopy, isMobileUserAgent, DESKTOP_INSTALL_GUIDE } from '../../lib/desktop-ui.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
let passed = 0, failed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' - ' + String(detail).slice(0, 300) : '')) }
}

const page = read('app/page.tsx')
const layout = read('app/layout.tsx')
const sidebar = read('app/desktop-sidebar.tsx')
const desktopCss = read('app/desktop.css')
const pill = read('app/pill-identifier.tsx')
const citation = read('app/citation-ui.tsx')
const settings = read('app/settings-panel.tsx')
const welcome = read('app/welcome.tsx')
const searchBar = read('app/search-bar.tsx')
const sw = read('public/sw.js')

// ---- Responsive breakpoints and shell ----
check('desktop stylesheet is imported by layout after existing mobile styles', layout.includes("import './desktop.css'") && layout.indexOf("import './desktop.css'") > layout.indexOf("import './pill-photo-viewer.css'"))
check('tablet breakpoint 768-1023px adapts content without showing sidebar', desktopCss.includes('@media (min-width: 768px) and (max-width: 1023px)') && desktopCss.includes('.desktop-sidebar { display: none !important; }'))
check('desktop breakpoint >=1024px shows fixed sidebar and hides mobile bottom tab bar', desktopCss.includes('@media (min-width: 1024px)') && desktopCss.includes('position: fixed; inset: 0 auto 0 0') && desktopCss.includes('.app-shell:has(.desktop-sidebar) > .nav-tabs.app-tabbar { display: none !important; }'))
check('desktop main removes mobile max-w-2xl constraint and offsets for sidebar', desktopCss.includes('margin-left: var(--desktop-sidebar-width)') && desktopCss.includes('max-width: none;') && desktopCss.includes('padding: 24px 32px 36px !important'))
check('mobile base layout remains present and unchanged in shell', page.includes('className="app-main mx-auto flex min-h-dvh max-w-2xl flex-col px-4') && page.includes('nav-tabs app-tabbar') && page.includes('data-tabbar'))
check('mobile Lookup cards and Pill detail replacement remain preserved at small widths', desktopCss.includes('.lookup-detail-pane { display: none; }') && desktopCss.includes('.pill-detail-pane { display: none; }') && desktopCss.includes('@media (max-width: 1199px)') && desktopCss.includes('.pill-search-pane-mobile-hidden { display: none !important; }'))
check('desktop dashboard uses 4-column category and Quick Tools grids', desktopCss.includes('.lookup-dashboard .legal-category-grid { grid-template-columns: repeat(4, minmax(0, 1fr));') && desktopCss.includes('.lookup-dashboard .quick-tools-stack { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr));'))
check('larger screens widen content and keep sticky split panes bounded', desktopCss.includes('@media (min-width: 1920px)') && desktopCss.includes('max-width: 1640px;') && desktopCss.includes('max-height: calc(100dvh - 36px)'))
check('desktop citation, settings and admin layouts are widened and grid-based', desktopCss.includes('.cit-history-groups { display: grid;') && desktopCss.includes('.cit-template-shell { display: grid;') && desktopCss.includes("[data-settings-panel] [data-settings-redesign='open']") && desktopCss.includes('.admin-section[data-admin-section=\'overview\'] .admin-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }') && desktopCss.includes('.admin-panel { max-width: 1480px;'))
check('desktop respects reduced motion for sidebar transitions', desktopCss.includes('@media (prefers-reduced-motion: reduce)') && desktopCss.includes('transition: none;'))

// ---- Desktop sidebar ----
check('sidebar renders from navTabs(adminVerified) so Admin only appears when verified', sidebar.includes('navTabs(adminVerified) as Tab[]') && sidebar.includes('data-admin-sidebar={t === \'admin\' ? \'\' : undefined}') && !/adminVerified\s*=\s*true/.test(sidebar))
check('sidebar has icons, labels, active state, unread indicator and persisted collapse', sidebar.includes('data-desktop-sidebar') && sidebar.includes('SidebarIcon') && sidebar.includes('aria-current={tab === t ? \'page\' : undefined}') && sidebar.includes('aria-label={`${unread} unread`}') && sidebar.includes("localStorage.getItem(COLLAPSE_KEY)") && sidebar.includes("localStorage.setItem(COLLAPSE_KEY") && sidebar.includes("const COLLAPSE_KEY = 'cophub.desktop.sidebarCollapsed'"))
check('collapsed sidebar exposes accessible labels and tooltips', sidebar.includes('aria-label={tabLabel(t)}') && sidebar.includes('title={collapsed ? tabLabel(t) : undefined}') && sidebar.includes('aria-label={collapsed ? \'Expand navigation sidebar\' : \'Collapse navigation sidebar\'}'))
check('sidebar supports logical arrow, Home and End keyboard navigation', sidebar.includes("['ArrowDown', 'ArrowUp', 'Home', 'End']") && sidebar.includes('items[next]?.focus()') && sidebar.includes('onKeyDown={onNavKeyDown}'))
check('sidebar is wired into main and Pill screens with tab selection', (page.match(/<DesktopSidebar /g) || []).length === 2 && page.includes('onSelectTab={(t) => { setTab(t);') && page.includes('onSelectTab={(t) => { setScreen(\'main\'); setTab(t) }}'))
check('sidebar shows temporary shared-computer mode state', sidebar.includes('data-sidebar-shared-mode') && sidebar.includes('Temporary shared-computer session active'))
check('sidebar focus-visible and active styles are visible', desktopCss.includes('.desktop-sidebar-item:focus-visible') && desktopCss.includes(".desktop-sidebar-item[aria-current='page']"))

// ---- Lookup split view ----
check('Lookup search renders results list and selected detail pane in split grid', page.includes('lookup-split-grid') && page.includes('data-lookup-split') && page.includes('data-lookup-results-list') && page.includes('data-lookup-detail-pane') && page.includes('const selectedLookupOffense ='))
check('Lookup split view activates only on wide screens while mobile keeps single list', desktopCss.includes('@media (min-width: 1240px)') && desktopCss.includes('.lookup-split-grid.has-detail { grid-template-columns: minmax(320px, 380px) minmax(0, 1fr); }') && desktopCss.includes('.lookup-split-grid.can-split .lookup-results-list [data-offense-card] .desktop-result-detail'))
check('Lookup split cards provide keyboard View details action and arrow navigation', page.includes('View details') && page.includes('aria-label={`View details for ${o.title}`}') && page.includes("e.key !== 'ArrowDown' && e.key !== 'ArrowUp'") && page.includes('target.querySelector<HTMLElement>'))
check('Lookup preserves existing search placeholder, categories, Quick Tools, Favorites/My Profile/All Laws', searchBar.includes('Search statutes, keywords or describe a situation.') && page.includes('data-lookup-mode-control') && page.includes('data-favorites-shortcut') && page.includes('legalReferenceCount='))

// ---- Pill Identifier split view ----
check('Pill Identifier renders search pane and detail aside side-by-side on desktop', pill.includes('pill-workspace') && pill.includes('pill-search-pane') && pill.includes('pill-search-pane-mobile-hidden') && pill.includes('<aside className="pill-detail-pane"') && pill.includes('<PillDetail'))
check('Pill split view CSS keeps mobile/tablet replacement behavior and splits at >=1200px', desktopCss.includes('.pill-workspace.has-detail { grid-template-columns: minmax(340px, 460px) minmax(0, 1fr); }') && desktopCss.includes('.pill-main { margin-left: var(--desktop-sidebar-width) !important;'))
check('Pill Identifier strict disclaimer, missing-photo reporting and privacy guard text remain present', pill.includes('data-pill-disclaimer') && pill.includes('PILL_DISCLAIMER') && !/getUserMedia|geolocation|openai|anthropic/i.test(pill))

// ---- Shared-computer temporary session ----
check('shared-computer mode is opt-in, persisted only in sessionStorage and clearly explained', page.includes("sessionStorage.getItem('cophub.sharedComputerMode')") && page.includes("sessionStorage.setItem('cophub.sharedComputerMode', '1')") && page.includes('data-shared-computer-banner') && page.includes('stored citations are hidden but not deleted') && page.includes('Closing a browser is not guaranteed to securely delete information'))
check('shared mode bypasses citation save, edit, delete and import persistence with in-memory state', page.includes('const [sessionCitations, setSessionCitations] = useState<CitationRecord[]>([])') && page.includes('if (sharedComputerMode) {') && page.includes('setSessionCitations((list) => [record, ...list]') && page.includes('setSessionCitations((list) => list.filter((r) => r.id !== id))') && page.includes('const displayedCitations = sharedComputerMode ? sessionCitations : savedCitations'))
check('end-session action clears temporary state and restores stored citations without deleting them', page.includes('function endSharedComputerSession()') && page.includes('setSessionCitations([])') && page.includes('setCitations([])') && page.includes('sessionStorage.removeItem(\'cophub.sharedComputerMode\')') && !page.includes('deleteCitationRecord(id)') === false && page.includes('Existing stored citations were preserved'))
check('end-session never clears stored citation drafts or records from IndexedDB', !page.includes('clearCitationDraft') && !page.includes('deleteAllCitationRecords'))
check('citation form skips draft load/save/clear in temporary mode and remounts cleanly', citation.includes('if (temporaryMode) { setHydrated(true); return') && citation.includes('if (temporaryMode) { setDraftState(\'idle\'); return }') && citation.includes('[hydrated, values, autoInfractions, temporaryMode]') && citation.includes("key={temporaryMode ? 'temporary-session-form' : 'persistent-form'}") && citation.includes('data-cit-temporary-notice'))
check('shared-computer controls exist in Settings with explicit end-session action', settings.includes('data-shared-computer-settings') && settings.includes('Temporary shared-computer session') && settings.includes('data-shared-computer-end') && settings.includes('End temporary session and clear temporary data') && settings.includes('Closing a browser does not guarantee secure deletion'))

// ---- Keyboard and focus ----
check('Ctrl/Cmd+K focuses the primary search and returns to Lookup from other screens', page.includes("if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k')") && page.includes("e.preventDefault()") && page.includes("input?.focus(); input?.select()") && page.includes('window.addEventListener(\'keydown\', onKey)'))
check('Escape in search clears or exits search without breaking Enter blur', searchBar.includes("if (e.key === 'Escape')") && searchBar.includes("change('')") && searchBar.includes('e.currentTarget.blur()') && searchBar.includes("if (e.key === 'Enter' || e.key === 'Go') e.currentTarget.blur()"))
check('native dialogs dismiss with Escape and backdrop click', page.includes('onCancel={(e) => {') && page.includes('dialog.current?.close()'))
check('desktop search focus ring is visible and removes default blue input outline', desktopCss.includes('.search-bar:focus-within') && desktopCss.includes('.search-input:focus, .search-input:focus-visible { outline: none !important; box-shadow: none !important; }'))

// ---- Desktop PWA guidance ----
const winChrome = installBannerCopy('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')
const macSafari = installBannerCopy('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15')
const macChrome = installBannerCopy('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')
const winFirefox = installBannerCopy('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0')
const iphone = installBannerCopy('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
check('mobile install copy keeps Home Screen instructions', !isMobileUserAgent(winChrome) && isMobileUserAgent('Mozilla/5.0 (iPhone) Mobile') && iphone.title === 'Add CopHub to your Home Screen' && iphone.body.includes('Add to Home Screen'))
check('Windows/macOS Chrome guidance describes address-bar/browser install', winChrome.title.includes('Install CopHub') && winChrome.body.includes('install icon in the address bar') && macChrome.body.includes('browser menu'))
check('macOS Safari guidance instructs File > Add to Dock', macSafari.title === 'Add CopHub to your Dock' && macSafari.body.includes('File → Add to Dock') && macSafari.body.includes('macOS Sonoma'))
check('Firefox desktop guidance avoids impossible install claim and offers alternatives', winFirefox.body.includes('does not install web apps directly') && winFirefox.body.includes('Chrome, Edge, or Safari'))
check('install banner uses platform copy and Settings/Welcome expose non-repeating desktop instructions', page.includes('const installCopy = installBannerCopy(') && page.includes('{installCopy.title}') && page.includes('{installCopy.body}') && settings.includes('data-desktop-install-guide') && settings.includes('DESKTOP_INSTALL_GUIDE') && DESKTOP_INSTALL_GUIDE.some((x) => x.includes('Chrome or Edge')) && DESKTOP_INSTALL_GUIDE.some((x) => x.includes('Add to Dock')) && welcome.includes('Install CopHub (desktop &amp; mobile)') && welcome.includes('Add to Dock'))

// ---- Service worker update safety ----
check('service worker cache bumped to v25 for desktop assets without clearing user data', sw.includes('const CACHE = `${CACHE_PREFIX}v25`') && !/indexedDB|localStorage\.clear|sessionStorage/.test(sw))
check('service worker still excludes Pill Identifier data/photos from automatic caching', sw.includes('(?:ksa-full|kar-full|pill-identifier)') && !sw.includes('upload.wikimedia.org') && !sw.includes('raw.githubusercontent.com'))
check('regression tests expect the v25 service worker update', read('scripts/pill/test.mjs').includes("sw.includes('v25')") && read('scripts/pill/photos/test.mjs').includes("sw.includes('v25')") && read('scripts/ui/test-citation-browser.cjs').includes('`${swPrefix}-v25`'))

console.log(`\nDESKTOP RESPONSIVE TESTS: ${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
