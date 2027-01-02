// Desktop/responsive browser-emulation harness. Serves the static export in
// ./out (build with NEXT_PUBLIC_TEST_PRO_ACCESS=1) and verifies desktop layout,
// split views, keyboard controls, shared-computer temporary citations and
// desktop install guidance in Chromium and WebKit where installed.
// Physical-device testing remains a separate manual QA step.
//
// Usage (PowerShell):
//   $env:PLAYWRIGHT_CORE_PATH='C:/path/to/node_modules/playwright-core'
//   $env:PLAYWRIGHT_BROWSERS_PATH='C:/Users/.../ms-playwright'
//   node scripts/ui/test-desktop-browser.cjs
// Optional: DESKTOP_TEST_SHOTS=<dir> writes screenshots for visual inspection.

const http = require('http')
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..', '..')
const SITE = process.env.DESKTOP_TEST_SITE || path.join(ROOT, 'out')
const SHOTS = process.env.DESKTOP_TEST_SHOTS || ''
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })

let playwright
try {
  playwright = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
} catch {
  const message = 'SKIP desktop browser tests: playwright-core is not installed (set PLAYWRIGHT_CORE_PATH and PLAYWRIGHT_BROWSERS_PATH to run).'
  if (process.env.REQUIRE_BROWSER_TESTS === '1') { console.error(message); process.exit(1) }
  console.log(message)
  process.exit(0)
}

if (!fs.existsSync(path.join(SITE, 'index.html'))) {
  console.error(`Desktop browser tests need a built static export at ${SITE}. Run: NEXT_PUBLIC_TEST_PRO_ACCESS=1 next build`)
  process.exit(1)
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
}
const server = http.createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (pathname === '/') pathname = '/index.html'
    let file = path.resolve(SITE, '.' + pathname)
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (fs.existsSync(path.join(file, 'index.html'))) file = path.join(file, 'index.html')
      else throw new Error('not found')
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
    fs.createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let passed = 0, failed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' - ' + String(detail).slice(0, 360).replace(/\n/g, ' | ') : '')) }
}

let BASE = ''
async function launch(engine) {
  if (engine === 'webkit') return playwright.webkit.launch({ headless: true })
  return playwright.chromium.launch({ headless: true, args: ['--no-sandbox'] })
}

async function newContext(browser, opts = {}) {
  const mobile = opts.isMobile === true
  const context = await browser.newContext({
    viewport: { width: opts.w || 1440, height: opts.h || 900 },
    deviceScaleFactor: 1,
    colorScheme: opts.theme || 'dark',
    locale: 'en-US',
    isMobile: mobile,
    hasTouch: mobile,
    userAgent: opts.userAgent,
    serviceWorkers: 'block',
  })
  const dismissInstall = opts.dismissInstall !== false
  await context.addInitScript(([dismissInstall]) => {
    try {
      localStorage.setItem('ksa.settings', JSON.stringify({ theme: 'dark', size: 'normal', aliases: true, compact: false }))
      localStorage.setItem('ksa.welcome.v1', '1')
      localStorage.setItem('ksa.department.migration.beta', 'new-no-profile')
      localStorage.setItem('ksa.department.prompt.beta', 'later')
      localStorage.setItem('ksa.seen', '1')
      if (dismissInstall) sessionStorage.setItem('ksa.installDismissed', 'dismissed')
    } catch {}
  }, [dismissInstall])
  await context.route(/dummy\.supabase\.co/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort())
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    if (/favicon|Failed to load resource|dummy\.supabase\.co|ERR_ABORTED|Could not resolve hostname|Fetch API cannot load/i.test(text)) return
    errors.push('console:' + text.slice(0, 160))
  })
  return { context, page, errors }
}

async function openApp(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForFunction(() => document.querySelector('[data-lookup-panel]')?.getAttribute('data-smart-ready') === 'true', null, { timeout: 25000 }).catch(() => {})
  await sleep(600)
  const dialog = page.locator('dialog.whatsnew[open]')
  if (await dialog.count()) {
    const got = dialog.getByRole('button', { name: /Got it/i })
    if (await got.count()) await got.click().catch(() => {})
    else await page.keyboard.press('Escape').catch(() => {})
    await sleep(200)
  }
}

async function shot(page, name) {
  if (!SHOTS) return
  await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false })
}

async function goSidebar(page, tab) {
  const btn = page.locator(`[data-sidebar-tab="${tab}"]`)
  if (await btn.count()) {
    await btn.click()
    await sleep(350)
    return true
  }
  return false
}

async function layoutSnapshot(page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector('[data-desktop-sidebar]')
    const tabbar = document.querySelector('nav[data-tabbar]')
    const main = document.querySelector('.app-shell > .app-main')
    const quick = document.querySelector('[data-quick-tools]')
    const cats = document.querySelector('[data-legal-categories]')
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      sidebarDisplay: sidebar ? getComputedStyle(sidebar).display : 'missing',
      sidebarFixed: sidebar ? getComputedStyle(sidebar).position : 'missing',
      tabbarDisplay: tabbar ? getComputedStyle(tabbar).display : 'missing',
      mainMarginLeft: main ? getComputedStyle(main).marginLeft : 'missing',
      mainMaxWidth: main ? getComputedStyle(main).maxWidth : 'missing',
      quickCols: quick ? getComputedStyle(quick).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
      catCols: cats ? getComputedStyle(cats).gridTemplateColumns.split(' ').filter(Boolean).length : 0,
      innerWidth: window.innerWidth,
    }
  })
}

async function layoutMatrix(browser, engine) {
  const viewports = [[390, 844], [430, 932], [768, 1024], [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440]]
  for (const [w, h] of viewports) {
    const mobile = w < 768
    const { context, page, errors } = await newContext(browser, { w, h, isMobile: mobile })
    await openApp(page)
    const m = await layoutSnapshot(page)
    const isDesktop = w >= 1024
    check(`${engine} ${w}x${h}: no horizontal overflow`, m.overflow === false, JSON.stringify(m))
    check(`${engine} ${w}x${h}: ${isDesktop ? 'desktop sidebar visible and tab bar hidden' : 'mobile/tablet bottom tab bar preserved and sidebar hidden'}`, isDesktop ? (m.sidebarDisplay === 'flex' && m.tabbarDisplay === 'none') : (m.sidebarDisplay === 'none' && m.tabbarDisplay !== 'none'), JSON.stringify(m))
    if (isDesktop) check(`${engine} ${w}x${h}: desktop main offset and responsive category/quick-tool grids`, m.sidebarFixed === 'fixed' && m.mainMarginLeft === '248px' && m.catCols === 4 && m.quickCols === (w >= 1280 ? 4 : 2) && m.mainMaxWidth === 'none', JSON.stringify(m))
    if (w === 768) check(`${engine} 768x1024: tablet grid adapts to four categories/two quick tools`, m.catCols === 4 && m.quickCols === 2, JSON.stringify(m))
    check(`${engine} ${w}x${h}: no runtime page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
    await shot(page, `layout-${w}x${h}`)
    await context.close()
  }
}

async function desktopInteractions(browser, engine) {
  const { context, page, errors } = await newContext(browser, { w: 1440, h: 900 })
  await openApp(page)
  await shot(page, 'desktop-lookup-dashboard-dark')

  const navState = await page.evaluate(() => ({
    sidebarTabs: Array.from(document.querySelectorAll('[data-sidebar-tab]')).map((el) => el.getAttribute('data-sidebar-tab')),
    admin: !!document.querySelector('[data-sidebar-tab="admin"]'),
  }))
  check(`${engine} desktop sidebar shows 5 standard tabs and hides Admin when not verified`, navState.sidebarTabs.join(',') === 'lookup,sheet,citation,news,settings' && !navState.admin, JSON.stringify(navState))

  await goSidebar(page, 'news')
  const newsCurrent = await page.locator('[data-sidebar-tab="news"]').getAttribute('aria-current')
  check(`${engine} sidebar marks active tab with aria-current`, newsCurrent === 'page')
  await page.keyboard.press('Control+k')
  await sleep(400)
  const focusInfo = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    cls: document.activeElement?.className || '',
    tabCurrent: document.querySelector('[data-sidebar-tab][aria-current="page"]')?.getAttribute('data-sidebar-tab'),
  }))
  check(`${engine} Ctrl+K returns to Lookup and focuses the primary search`, /search-input/.test(focusInfo.cls) && focusInfo.tabCurrent === 'lookup', JSON.stringify(focusInfo))

  await page.locator('input.search-input').first().fill('headlight')
  await sleep(900)
  const resultsCount = await page.locator('[data-lookup-results-list] > [data-offense-card]').count()
  check(`${engine} Lookup search returns results in the desktop list`, resultsCount > 0, String(resultsCount))
  const detailInfo1 = await page.evaluate(() => ({
    paneDisplay: document.querySelector('[data-lookup-detail-pane]') ? getComputedStyle(document.querySelector('[data-lookup-detail-pane]')).display : 'missing',
    selected: document.querySelector('[data-lookup-results-list] [data-desktop-selected="true"]')?.getAttribute('data-offense-card') || null,
    detailTitle: document.querySelector('[data-lookup-detail-pane] [data-desktop-mode="detail"] h2')?.textContent || '',
  }))
  check(`${engine} 1440 split view shows results list and selected detail pane`, detailInfo1.paneDisplay === 'block' && !!detailInfo1.selected && detailInfo1.detailTitle.length > 0, JSON.stringify(detailInfo1))

  const viewDetails = page.locator('[data-lookup-results-list] .desktop-detail-select').first()
  const hasViewDetails = await viewDetails.count()
  if (hasViewDetails) {
    await viewDetails.click()
    await sleep(300)
  }
  const detailInfo2 = await page.evaluate(() => ({
    selected: document.querySelector('[data-lookup-results-list] [data-desktop-selected="true"]')?.getAttribute('data-offense-card') || null,
    detailTitle: document.querySelector('[data-lookup-detail-pane] [data-desktop-mode="detail"] h2')?.textContent || '',
    detailCards: document.querySelectorAll('[data-lookup-detail-pane] [data-desktop-mode="detail"]').length,
  }))
  check(`${engine} desktop View details action selects the result in the detail pane`, hasViewDetails > 0 && detailInfo2.detailCards === 1 && detailInfo2.detailTitle.length > 0, JSON.stringify(detailInfo2))

  // Arrow navigation between result cards.
  if (hasViewDetails && resultsCount > 1) {
    await viewDetails.focus()
    await page.keyboard.press('ArrowDown')
    await sleep(200)
    const arrow = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('[data-lookup-results-list] > [data-offense-card]'))
      const active = document.activeElement?.closest('[data-offense-card]')
      return { index: active ? cards.indexOf(active) : -1 }
    })
    check(`${engine} ArrowDown moves focus to the next result card`, arrow.index === 1, JSON.stringify(arrow))
  }
  await page.locator('input.search-input').first().focus()
  await page.keyboard.press('Escape')
  await sleep(400)
  const escInfo = await page.evaluate(() => ({
    value: document.querySelector('input.search-input')?.value,
    dashboard: !!document.querySelector('[data-lookup-dashboard]'),
    detail: !!document.querySelector('[data-lookup-detail-pane]'),
  }))
  check(`${engine} Escape clears search and restores the dashboard`, escInfo.value === '' && escInfo.dashboard && !escInfo.detail, JSON.stringify(escInfo))

  // Sidebar collapse persistence.
  await page.locator('[data-sidebar-collapse]').click()
  await sleep(300)
  const collapsed = await page.evaluate(() => ({
    attr: document.querySelector('[data-desktop-sidebar]')?.getAttribute('data-collapsed'),
    margin: getComputedStyle(document.querySelector('.app-shell > .app-main')).marginLeft,
    labels: document.querySelectorAll('.desktop-sidebar-label').length,
    title: document.querySelector('[data-sidebar-tab="lookup"]')?.getAttribute('title'),
    stored: localStorage.getItem('cophub.desktop.sidebarCollapsed'),
  }))
  check(`${engine} sidebar collapses to icon-only with tooltips and persisted preference`, collapsed.attr === 'true' && collapsed.margin === '74px' && collapsed.labels === 0 && collapsed.title === 'Lookup' && collapsed.stored === '1', JSON.stringify(collapsed))
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
  await sleep(1200)
  const afterReload = await page.evaluate(() => ({
    attr: document.querySelector('[data-desktop-sidebar]')?.getAttribute('data-collapsed'),
    margin: getComputedStyle(document.querySelector('.app-shell > .app-main')).marginLeft,
  }))
  check(`${engine} collapsed sidebar preference survives reload`, afterReload.attr === 'true' && afterReload.margin === '74px', JSON.stringify(afterReload))
  await page.locator('[data-sidebar-collapse]').click()
  await sleep(300)
  const expanded = await page.evaluate(() => ({
    attr: document.querySelector('[data-desktop-sidebar]')?.getAttribute('data-collapsed'),
    margin: getComputedStyle(document.querySelector('.app-shell > .app-main')).marginLeft,
    labels: document.querySelectorAll('.desktop-sidebar-label').length,
  }))
  check(`${engine} sidebar expands back with labels and desktop offset`, expanded.attr === 'false' && expanded.margin === '248px' && expanded.labels === 5, JSON.stringify(expanded))

  // Split-view lookup screenshot and add-to-basket from detail pane.
  await page.locator('input.search-input').first().fill('headlight')
  await sleep(900)
  await shot(page, 'desktop-lookup-split-search')
  const detailAdd = page.locator('[data-lookup-detail-pane] [data-offense-card] button[aria-label="Add to total"]').first()
  if (await detailAdd.count() && await detailAdd.isEnabled()) {
    await detailAdd.click()
    await sleep(350)
    const dock = await page.locator('[data-citation-dock]').count()
    check(`${engine} Add to citation from the desktop detail pane is wired`, dock > 0, `dock=${dock}`)
    // Remove it again so the mobile citation dock does not interfere with later screens.
    await detailAdd.click().catch(() => {})
    await sleep(250)
  }

  // Pill Identifier split view.
  await goSidebar(page, 'lookup')
  await page.locator('[data-quick-tool="pill"]').click()
  await sleep(1100)
  const pillInput = page.locator('.pill-search-card input').first()
  await pillInput.fill('M367')
  await sleep(900)
  const pillBtn = page.locator('[data-pill-result] button', { hasText: 'View details' }).first()
  if (await pillBtn.count()) await pillBtn.click()
  await sleep(500)
  const pillSplit = await page.evaluate(() => {
    const searchPane = document.querySelector('[data-pill-search-pane]')
    const detailPane = document.querySelector('[data-pill-detail-pane]')
    return {
      workspace: !!document.querySelector('[data-pill-workspace]'),
      searchDisplay: searchPane ? getComputedStyle(searchPane).display : 'missing',
      detailDisplay: detailPane ? getComputedStyle(detailPane).display : 'missing',
      hasDetail: !!document.querySelector('[data-pill-workspace]')?.className.includes('has-detail'),
      sidebar: document.querySelector('[data-desktop-sidebar]') ? getComputedStyle(document.querySelector('[data-desktop-sidebar]')).display : 'missing',
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      disclaimer: !!document.querySelector('[data-pill-disclaimer]'),
    }
  })
  check(`${engine} Pill Identifier keeps filters/results visible beside selected detail on desktop`, pillSplit.workspace && pillSplit.hasDetail && pillSplit.searchDisplay !== 'none' && pillSplit.detailDisplay !== 'none' && pillSplit.sidebar === 'flex' && pillSplit.disclaimer && !pillSplit.overflow, JSON.stringify(pillSplit))
  await shot(page, 'desktop-pill-identifier')

  // Citation / settings / admin-absent screenshots.
  await goSidebar(page, 'citation')
  await shot(page, 'desktop-citation')
  await goSidebar(page, 'settings')
  await sleep(300)
  const settingsInfo = await page.evaluate(() => ({
    shared: !!document.querySelector('[data-shared-computer-settings]'),
    guide: !!document.querySelector('[data-desktop-install-guide]'),
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  }))
  check(`${engine} Settings exposes shared-computer toggle and static desktop install guide`, settingsInfo.shared && settingsInfo.guide && !settingsInfo.overflow, JSON.stringify(settingsInfo))
  await shot(page, 'desktop-settings')
  check(`${engine} desktop interactions produce no page errors`, errors.length === 0, errors.slice(0, 4).join(' ; '))
  await context.close()
}

async function sharedComputerWorkflow(browser, engine) {
  const { context, page, errors } = await newContext(browser, { w: 1440, h: 900 })
  await openApp(page)
  await goSidebar(page, 'citation')
  await page.waitForSelector('#citation-case-number', { timeout: 8000 })
  await page.locator('#citation-case-number').fill('STORED-001')
  await page.locator('#citation-person-name').fill('Stored Person')
  await page.locator('#citation-officer-notes').fill('Persisted before temporary mode.')
  await page.getByRole('button', { name: 'Save Citation', exact: true }).click()
  await page.waitForSelector('.cit-alert-info', { timeout: 5000 })
  await page.locator('#cit-tab-history').click()
  await sleep(300)
  const storedVisible = await page.getByText('Stored Person', { exact: false }).count()
  check(`${engine} normal citation saves to history before temporary mode`, storedVisible > 0, `count=${storedVisible}`)

  await goSidebar(page, 'settings')
  const sharedSwitch = page.getByRole('switch', { name: 'Temporary shared-computer session' })
  check(`${engine} shared-computer switch exists in Settings`, (await sharedSwitch.count()) === 1)
  await sharedSwitch.click()
  await sleep(400)
  const banner = await page.locator('[data-shared-computer-banner]').innerText().catch(() => '')
  check(`${engine} enabling shared mode shows persistent privacy explanation and end action`, /Shared-computer temporary session active/i.test(banner) && /not persisted to IndexedDB/i.test(banner) && /Closing a browser is not guaranteed to securely delete information/i.test(banner) && (await page.locator('[data-shared-end-session]').count()) === 1 && (await page.locator('[data-sidebar-shared-mode]').count()) === 1, banner)

  await goSidebar(page, 'citation')
  await page.locator('#cit-tab-new').click()
  await sleep(250)
  const draftLabel = await page.locator('[data-cit-temporary-notice]').count()
  const formText = await page.locator('#cit-panel-new').innerText()
  check(`${engine} temporary citation form explains drafts are not saved`, /draft not saved/i.test(formText), formText.slice(0, 200))
  await page.locator('#citation-case-number').fill('TEMP-ONLY-001')
  await page.locator('#citation-person-name').fill('Temporary Person')
  await page.locator('#citation-officer-notes').fill('Should not persist beyond this tab session.')
  await sleep(700)
  await page.getByRole('button', { name: 'Save Citation', exact: true }).click()
  await sleep(500)
  await page.locator('#cit-tab-history').click()
  await sleep(400)
  const tempHistory = await page.locator('#cit-panel-history').innerText()
  check(`${engine} temporary citation appears in session history only`, /Temporary Person/.test(tempHistory) && /1 saved/.test(tempHistory) && !/Stored Person/.test(tempHistory) && /not saved to this device/i.test(tempHistory), tempHistory.slice(0, 300))
  check(`${engine} temporary history keeps prior stored citations hidden`, draftLabel !== undefined && !/Stored Person/.test(tempHistory))

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
  await sleep(1200)
  const bannerAfterReload = await page.locator('[data-shared-computer-banner]').count()
  await goSidebar(page, 'citation')
  await page.locator('#cit-tab-history').click()
  await sleep(350)
  const reloadHistory = await page.locator('#cit-panel-history').innerText()
  check(`${engine} shared-computer mode survives reload but temporary citations do not persist`, bannerAfterReload === 1 && !/Temporary Person/.test(reloadHistory) && !/Stored Person/.test(reloadHistory) && /0 saved/.test(reloadHistory), reloadHistory.slice(0, 300))

  await page.locator('[data-shared-end-session]').click()
  await sleep(500)
  const afterEndBanner = await page.locator('[data-shared-computer-banner]').count()
  await goSidebar(page, 'citation')
  await page.locator('#cit-tab-history').click()
  await sleep(350)
  const restored = await page.locator('#cit-panel-history').innerText()
  check(`${engine} End temporary session clears temp data and restores previously stored citations`, afterEndBanner === 0 && /Stored Person/.test(restored) && !/Temporary Person/.test(restored) && /1 saved/.test(restored), restored.slice(0, 300))
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
  await sleep(1200)
  await goSidebar(page, 'citation')
  await page.locator('#cit-tab-history').click()
  await sleep(350)
  const afterEndReload = await page.locator('#cit-panel-history').innerText()
  check(`${engine} stored citation remains persisted after ending temporary session and reload`, /Stored Person/.test(afterEndReload) && !/Temporary Person/.test(afterEndReload), afterEndReload.slice(0, 200))
  check(`${engine} shared-computer workflow produces no page errors`, errors.length === 0, errors.slice(0, 4).join(' ; '))
  await context.close()
}

async function installGuidance(browser, engine) {
  // Windows Chrome desktop: no dismissed flag, banner should use desktop copy.
  const chrome = await newContext(browser, { w: 1440, h: 900, dismissInstall: false, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36' })
  await openApp(chrome.page)
  const chromeText = await chrome.page.locator('[data-install-banner]').innerText().catch(() => '')
  check(`${engine} desktop Chrome install banner gives address-bar/browser install guidance`, /Install CopHub on this computer/i.test(chromeText) && /install icon in the address bar/i.test(chromeText) && /searches offline/i.test(chromeText), chromeText)
  await chrome.context.close()

  const safari = await newContext(browser, { w: 1440, h: 900, dismissInstall: false, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15' })
  await openApp(safari.page)
  const safariText = await safari.page.locator('[data-install-banner]').innerText().catch(() => '')
  check(`${engine} macOS Safari install banner gives File > Add to Dock guidance`, /Add CopHub to your Dock/i.test(safariText) && /Add to Dock/i.test(safariText) && /macOS Sonoma/i.test(safariText), safariText)
  await safari.context.close()

  const iphone = await newContext(browser, { w: 390, h: 844, isMobile: true, dismissInstall: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
  await openApp(iphone.page)
  const iphoneText = await iphone.page.locator('[data-install-banner]').innerText().catch(() => '')
  check(`${engine} mobile install banner keeps Home Screen instructions`, /Add CopHub to your Home Screen/i.test(iphoneText) && /Add to Home Screen/i.test(iphoneText), iphoneText)
  await iphone.context.close()
}

async function mobilePillCheck(browser, engine) {
  const { context, page, errors } = await newContext(browser, { w: 390, h: 844, isMobile: true })
  await openApp(page)
  await page.locator('[data-quick-tool="pill"]').click()
  await sleep(1000)
  const input = page.locator('.pill-search-card input').first()
  await input.fill('M367')
  await sleep(800)
  const btn = page.locator('[data-pill-result] button', { hasText: 'View details' }).first()
  if (await btn.count()) await btn.click()
  await sleep(400)
  const mobilePill = await page.evaluate(() => {
    const searchPane = document.querySelector('[data-pill-search-pane]')
    const detailPane = document.querySelector('[data-pill-detail-pane]')
    return {
      searchDisplay: searchPane ? getComputedStyle(searchPane).display : 'missing',
      detailDisplay: detailPane ? getComputedStyle(detailPane).display : 'missing',
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      sidebar: document.querySelector('[data-desktop-sidebar]') ? getComputedStyle(document.querySelector('[data-desktop-sidebar]')).display : 'missing',
    }
  })
  check(`${engine} mobile Pill Identifier keeps full-screen detail replacement behavior`, mobilePill.searchDisplay === 'none' && mobilePill.detailDisplay !== 'none' && mobilePill.sidebar === 'none' && !mobilePill.overflow, JSON.stringify(mobilePill))
  await shot(page, 'mobile-pill-detail-390')
  check(`${engine} mobile pill screen has no page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
  await context.close()
}

async function runEngine(engine) {
  let browser
  try {
    browser = await launch(engine)
  } catch (err) {
    console.log(`SKIP ${engine}: browser binary unavailable (${String(err.message || err).slice(0, 120)})`)
    return
  }
  try {
    await layoutMatrix(browser, engine)
    if (engine === 'chromium') {
      await desktopInteractions(browser, engine)
      await sharedComputerWorkflow(browser, engine)
      await installGuidance(browser, engine)
      await mobilePillCheck(browser, engine)
    } else {
      const { context, page, errors } = await newContext(browser, { w: 1440, h: 900 })
      await openApp(page)
      await page.locator('input.search-input').first().fill('headlight')
      await sleep(900)
      const split = await page.evaluate(() => {
        const pane = document.querySelector('[data-lookup-detail-pane]')
        const cards = document.querySelectorAll('[data-lookup-results-list] > [data-offense-card]').length
        return { pane: pane ? getComputedStyle(pane).display : 'missing', cards }
      })
      check(`${engine} 1440 Lookup split view renders results beside detail`, split.pane === 'block' && split.cards > 0, JSON.stringify(split))
      await shot(page, 'webkit-lookup-split-1440')
      await page.keyboard.press('Control+k').catch(() => {})
      await page.locator('input.search-input').first().focus()
      await page.keyboard.press('Escape')
      await sleep(300)
      const cleared = await page.evaluate(() => document.querySelector('input.search-input')?.value)
      check(`${engine} Escape clears desktop Lookup search`, cleared === '')
      check(`${engine} desktop smoke has no page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
      await context.close()
      await mobilePillCheck(browser, engine)
    }
  } finally {
    await browser.close().catch(() => {})
  }
}

(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  BASE = `http://127.0.0.1:${server.address().port}/`
  const engines = process.env.DESKTOP_TEST_ENGINE ? [process.env.DESKTOP_TEST_ENGINE] : ['chromium', 'webkit']
  for (const engine of engines) await runEngine(engine)
  server.close()
  console.log(`\nDESKTOP BROWSER TESTS: ${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
})().catch((err) => {
  console.error(err)
  server.close()
  process.exit(1)
})
