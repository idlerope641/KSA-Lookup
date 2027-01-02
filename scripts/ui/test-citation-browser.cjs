// Browser-emulation regression harness for the mobile citation workflow.
// Runs locally/in CI where playwright-core and browser binaries are available;
// physical iPhone/Android device verification remains a separate manual QA step.
//
// Usage (PowerShell):
//   $env:PLAYWRIGHT_CORE_PATH='C:/path/to/node_modules/playwright-core'
//   $env:PLAYWRIGHT_BROWSERS_PATH='C:/Users/.../ms-playwright'
//   node scripts/ui/test-citation-browser.cjs
//
// The harness serves the static export in ./out (build with
// NEXT_PUBLIC_TEST_PRO_ACCESS=1). It covers Chromium (Android/Pixel emulation)
// and WebKit (iPhone emulation), portrait/landscape, light/dark, large text,
// keyboard-height viewport changes, offline interaction, year rollover and PWA
// resume events. It does not claim to replace physical-device testing.

const http = require('http')
const fs = require('fs')
const path = require('path')
const zlib = require('zlib')

const ROOT = path.resolve(__dirname, '..', '..')
const SITE = process.env.CITATION_TEST_SITE || path.join(ROOT, 'out')
const PORT = Number(process.env.CITATION_TEST_PORT || 4599)
const SHOTS = process.env.CITATION_TEST_SHOTS || ''
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })

let playwright
try {
  playwright = require(process.env.PLAYWRIGHT_CORE_PATH || 'playwright-core')
} catch (err) {
  const message = 'SKIP citation browser tests: playwright-core is not installed (set PLAYWRIGHT_CORE_PATH and PLAYWRIGHT_BROWSERS_PATH to run).'
  if (process.env.REQUIRE_BROWSER_TESTS === '1') { console.error(message); process.exit(1) }
  console.log(message)
  process.exit(0)
}

if (!fs.existsSync(path.join(SITE, 'index.html'))) {
  console.error(`Citation browser tests need a built static export at ${SITE}. Run: NEXT_PUBLIC_TEST_PRO_ACCESS=1 next build`)
  process.exit(1)
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.txt': 'text/plain', '.woff2': 'font/woff2', '.jpg': 'image/jpeg',
}
const gz = new Map()
const server = http.createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (pathname === '/') pathname = '/index.html'
    let file = path.resolve(SITE, '.' + pathname)
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (fs.existsSync(path.join(file, 'index.html'))) file = path.join(file, 'index.html')
      else throw new Error('not found')
    }
    let data = fs.readFileSync(file)
    const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /\.(json|js|mjs|css|html|svg|txt)$/.test(file)) {
      if (!gz.has(file)) gz.set(file, zlib.gzipSync(data, { level: 6 }))
      data = gz.get(file)
      headers['Content-Encoding'] = 'gzip'
    }
    headers['Content-Length'] = data.length
    res.writeHead(200, headers)
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})

const BASE = `http://127.0.0.1:${PORT}/`
const ATCHISON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'departments', 'atchison.json'), 'utf8'))
const RELEASE_ID = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'whatsnew.json'), 'utf8')).id || 'seen' } catch { return 'seen' } })()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
let passed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 360).replace(/\n/g, ' | ') : '')) }
}

async function launch(engine) {
  if (engine === 'webkit') return playwright.webkit.launch({ headless: true })
  const executablePath = process.env.CHROME_PATH || undefined
  return playwright.chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] })
}

async function newContext(browser, engine, opts = {}) {
  const deviceName = engine === 'webkit' ? 'iPhone 13' : 'Pixel 7'
  const { defaultBrowserType, ...device } = playwright.devices[deviceName]
  const context = await browser.newContext({
    ...device,
    colorScheme: opts.theme || 'light',
    timezoneId: opts.timezoneId || (engine === 'webkit' ? 'America/Chicago' : 'America/Los_Angeles'),
    locale: 'en-US',
    serviceWorkers: opts.serviceWorkers || 'block',
  })
  const fakeNowIso = opts.fakeNowIso || null
  const theme = opts.theme === 'dark' ? 'dark' : 'light'
  const size = opts.size || 'normal'
  const standalone = opts.standalone === true
  await context.addInitScript(([settings, profile, nowIso, isStandalone, releaseId, emulateStandaloneViaCss]) => {
    try {
      localStorage.setItem('ksa.settings', JSON.stringify(settings))
      localStorage.setItem('ksa.welcome.v1', '1')
      localStorage.setItem('ksa.department.migration.beta', 'new-no-profile')
      localStorage.setItem('ksa.department.prompt.beta', 'later')
      localStorage.setItem('ksa.department.beta', JSON.stringify(profile))
      sessionStorage.setItem('ksa.installDismissed', 'dismissed')
      try { localStorage.setItem('ksa.seenRelease', releaseId) } catch {}
      try { localStorage.removeItem('cophub.beta.nav-layout') } catch {}
    } catch {}
    if (isStandalone && !emulateStandaloneViaCss) {
      try { Object.defineProperty(window.navigator, 'standalone', { configurable: true, get: () => true }) } catch {}
      try {
        const realMatchMedia = window.matchMedia.bind(window)
        window.matchMedia = (query) => query && /display-mode:\s*standalone/.test(query)
          ? { matches: true, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }
          : realMatchMedia(query)
      } catch {}
    }
    if (nowIso) {
      try {
        const RealDate = Date
        const stored = sessionStorage.getItem('__citationTestNow')
        let current = RealDate.parse(stored || nowIso)
        class FakeDate extends RealDate {
          constructor(...args) { if (args.length === 0) super(current); else super(...args) }
          static now() { return current }
          static parse(value) { return RealDate.parse(value) }
          static UTC(...args) { return RealDate.UTC(...args) }
        }
        window.Date = FakeDate
        window.__setTestNow = (iso) => {
          current = RealDate.parse(iso)
          try { sessionStorage.setItem('__citationTestNow', iso) } catch {}
        }
      } catch {}
    }
  }, [{ theme, size, aliases: true, compact: false }, ATCHISON, fakeNowIso, standalone, RELEASE_ID, false])
  await context.route(/dummy\.supabase\.co/, (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }))
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const text = m.text()
    if (/favicon|Failed to load resource|dummy\.supabase\.co|Could not resolve hostname|Fetch API cannot load|Response served by service worker is an error/i.test(text)) return
    errors.push('console:' + text.slice(0, 160))
  })
  return { context, page, errors }
}

async function openApp(page) {
  await page.goto(BASE, { waitUntil: 'load', timeout: 60000 })
  await page.waitForFunction(() => document.querySelector('[data-lookup-panel]')?.getAttribute('data-smart-ready') === 'true', null, { timeout: 25000 }).catch(() => {})
  await sleep(450)
  const dialog = page.locator('dialog.whatsnew[open]')
  if (await dialog.count()) {
    const got = dialog.getByRole('button', { name: /Got it/i })
    if (await got.count()) await got.click().catch(() => {})
    else await page.keyboard.press('Escape').catch(() => {})
    await sleep(200)
  }
}

async function goTab(page, tab) {
  const button = page.locator(`nav[data-tabbar] [data-tab="${tab}"]`)
  if (await button.count() === 0) return false
  if (!(await button.isVisible())) {
    await page.evaluate(() => {
      const main = document.querySelector('.app-shell > .app-main')
      if (main) main.scrollTo(0, 0)
    })
    await sleep(250)
  }
  await button.click()
  await sleep(300)
  return true
}

async function searchInput(page) {
  return page.locator('input[placeholder="Search statutes, keywords or describe a situation."]').first()
}

async function addDistinctCharges(page, count) {
  const queries = ['DUI', 'dog', 'speeding', 'theft', 'seatbelt', 'battery', 'trespass', 'disorderly']
  let added = 0
  for (const query of queries) {
    if (added >= count) break
    await goTab(page, 'lookup')
    const input = await searchInput(page)
    await input.fill(query)
    await sleep(700)
    for (let i = 0; i < 12 && added < count; i++) {
      const plus = page.locator('[data-lookup-panel] [data-offense-card] button[aria-label="Add to total"]:not([disabled])').filter({ hasText: '+' }).first()
      if (await plus.count() === 0) break
      await plus.click()
      await sleep(180)
      added++
    }
  }
  return added
}

async function dockInfo(page) {
  return page.evaluate(() => {
    const dock = document.querySelector('[data-citation-dock]')
    const shell = document.querySelector('.app-shell')
    return {
      count: document.querySelectorAll('[data-citation-dock]').length,
      visible: !!dock && !!(dock.offsetWidth || dock.offsetHeight || dock.getClientRects().length),
      text: dock ? dock.innerText : '',
      useButtons: document.querySelectorAll('[data-use-in-citation]').length,
      shellDock: shell?.getAttribute('data-citation-dock-active'),
      keyboardOpen: shell?.getAttribute('data-keyboard-open'),
      appMainPaddingBottom: shell?.querySelector(':scope > .app-main') ? getComputedStyle(shell.querySelector(':scope > .app-main')).paddingBottom : '',
      navDisplay: shell?.querySelector(':scope > .nav-tabs') ? getComputedStyle(shell.querySelector(':scope > .nav-tabs')).display : '',
    }
  })
}

async function screenshot(page, name) {
  if (!SHOTS) return
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false })
}

async function mainWorkflow(browser, engine) {
  const label = engine === 'webkit' ? 'iPhone WebKit emulation' : 'Android Chromium emulation'
  const { context, page, errors } = await newContext(browser, engine, { theme: 'light' })
  await openApp(page)
  const added = await addDistinctCharges(page, 5)
  check(`${label}: added five distinct Lookup violations`, added === 5, String(added))
  await sleep(300)
  let dock = await dockInfo(page)
  check(`${label}: floating basket appears only on Lookup with both citation groups`, dock.count === 1 && dock.visible && dock.useButtons === 2 && /citation 1/i.test(dock.text) && /citation 2/i.test(dock.text) && /4 \/ 4/.test(dock.text) && /1 \/ 4/.test(dock.text), JSON.stringify(dock).slice(0, 300))
  const baselineTotal = dock.text
  await screenshot(page, `${engine}-01-lookup-basket.png`)

  // Duplicate prevention: clicking an already-selected charge must not add it again or create a new group.
  const inBasketBtn = page.locator('[data-lookup-panel] [data-offense-card] button[aria-label="Add to total"]').filter({ hasText: '✓' }).first()
  if (await inBasketBtn.count()) await inBasketBtn.click()
  await sleep(250)
  dock = await dockInfo(page)
  check(`${label}: re-selecting an existing charge does not duplicate it or exceed limits`, dock.useButtons === 2 && /4 \/ 4/.test(dock.text) && /1 \/ 4/.test(dock.text) && dock.text === baselineTotal, dock.text.slice(0, 200))

  // Navigate every available primary tab with an active basket.
  const tabs = await page.locator('nav[data-tabbar] [data-tab]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tab')))
  for (const tab of tabs.filter((t) => t !== 'lookup')) {
    await goTab(page, tab)
    await sleep(200)
    dock = await dockInfo(page)
    check(`${label}: floating basket is absent on ${tab} tab`, dock.count === 0 && dock.shellDock === 'false' && !dock.visible, JSON.stringify({ tab, dock }).slice(0, 220))
    if (tab === 'citation') {
      const formVisible = await page.locator('#citation-case-number').isVisible()
      check(`${label}: New Citation form is unobstructed and no floating dock exists over it`, formVisible && dock.count === 0 && /^\d+(\.\d+)?px$/.test(dock.appMainPaddingBottom) && parseFloat(dock.appMainPaddingBottom) < 120, JSON.stringify(dock))
      await screenshot(page, `${engine}-02-citation-no-floating-dock.png`)
    }
  }
  await goTab(page, 'lookup')
  await sleep(300)
  dock = await dockInfo(page)
  check(`${label}: returning to Lookup restores preserved basket and totals`, dock.count === 1 && dock.useButtons === 2 && /4 \/ 4/.test(dock.text) && /1 \/ 4/.test(dock.text) && dock.text === baselineTotal, dock.text.slice(0, 200))

  // Use in Citation transfers group 1, unmounts basket, and Edit charges returns to the same Lookup workflow.
  await page.locator('[data-use-in-citation="0"]').click()
  await sleep(450)
  dock = await dockInfo(page)
  const inline = page.locator('[data-citation-inline-summary]')
  check(`${label}: Use in Citation removes floating basket from view and shows inline non-floating summary`, dock.count === 0 && dock.shellDock === 'false' && await inline.count() === 1 && /4\/4/.test(await inline.innerText()) && /Inline summary only/.test(await inline.innerText()), (await inline.count()) ? await inline.innerText() : 'no inline summary')
  const chargesText1 = await page.locator('#citation-infractions').inputValue()
  check(`${label}: transferred violations populate the citation form`, /DUI|Driving|Dog|Speeding|Theft|Seat|Battery|Trespass|Disorder/i.test(chargesText1) || chargesText1.trim().length > 0, chargesText1.slice(0, 120))
  await screenshot(page, `${engine}-03-citation-inline-summary.png`)
  await page.locator('[data-edit-charges-link]').click()
  await sleep(400)
  dock = await dockInfo(page)
  check(`${label}: Edit charges in Lookup returns to Lookup with basket restored and selections unchanged`, dock.count === 1 && dock.useButtons === 2 && dock.text === baselineTotal, dock.text.slice(0, 200))

  // Active-group editing: transfer group 2, return via Edit charges and add another charge to group 2 (not group 1).
  await page.locator('[data-use-in-citation="1"]').click()
  await sleep(400)
  await page.locator('[data-edit-charges-link]').click()
  await sleep(300)
  const added6 = await addDistinctCharges(page, 1)
  await sleep(350)
  dock = await dockInfo(page)
  check(`${label}: editing a later citation group targets the correct group and keeps limits/multiple groups`, added6 === 1 && dock.useButtons === 2 && /4 \/ 4/.test(dock.text) && /2 \/ 4/.test(dock.text), dock.text.slice(0, 220))
  await page.locator('[data-use-in-citation="1"]').click()
  await sleep(400)
  check(`${label}: second group transfers with two charges and no duplication`, await inline.count() === 1 && /2\/4/.test(await inline.innerText()) && !(await page.locator('[data-use-in-citation]').count()), await inline.innerText())

  // Fill and save a citation; verify fields, notes, Save reachability and history persistence.
  await page.locator('#citation-case-number').fill('MANUAL-CASE-77')
  await page.locator('#citation-person-name').fill('Test Person')
  await page.locator('#citation-officer-notes').fill('Officer notes entered during mobile keyboard testing.')
  await sleep(300)
  const save = page.getByRole('button', { name: 'Save Citation', exact: true })
  await save.scrollIntoViewIfNeeded()
  check(`${label}: Save Citation is reachable and above the bottom navigation in portrait`, await save.isVisible() && await save.isEnabled())
  await save.click()
  await page.waitForSelector('.cit-alert-info', { timeout: 5000 })
  check(`${label}: citation saves with manually entered case number and notes`, /Citation saved to history/.test(await page.locator('.cit-alert-info').innerText()))
  await page.locator('#cit-tab-history').click()
  await sleep(350)
  const historyText = await page.locator('#cit-panel-history').innerText()
  check(`${label}: saved citation appears in history with unchanged manual case number`, historyText.includes('MANUAL-CASE-77') && historyText.includes('Test Person'), historyText.slice(0, 220))
  await page.locator('.cit-history-card').first().click()
  await sleep(300)
  const detailText = await page.locator('.cit-detail').innerText()
  check(`${label}: saved citation detail keeps case number, notes and linked charges`, detailText.includes('MANUAL-CASE-77') && detailText.includes('Officer notes entered') && /charges/i.test(detailText), detailText.slice(0, 300))

  // Keyboard-height viewport behavior on the citation form.
  await page.locator('.cit-back-btn').click()
  await sleep(200)
  await page.locator('#cit-tab-new').click()
  await sleep(250)
  await page.locator('#citation-case-number').fill('KEYBOARD-CASE-99')
  await page.locator('#citation-officer-notes').fill('Officer notes entered during mobile keyboard testing.')
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: originalViewport.width, height: 430 })
  await sleep(350)
  await page.locator('#citation-officer-notes').focus()
  await sleep(700)
  const kb = await page.evaluate(() => {
    const shell = document.querySelector('.app-shell')
    const notes = document.querySelector('#citation-officer-notes')
    const vv = window.visualViewport
    return {
      keyboardOpen: shell?.getAttribute('data-keyboard-open'),
      navDisplay: shell?.querySelector(':scope > .nav-tabs') ? getComputedStyle(shell.querySelector(':scope > .nav-tabs')).display : '',
      dockCount: document.querySelectorAll('[data-citation-dock]').length,
      notesRect: notes ? notes.getBoundingClientRect().toJSON() : null,
      viewportHeight: vv ? vv.height : window.innerHeight,
      active: document.activeElement?.id,
    }
  })
  check(`${label}: keyboard-height viewport hides nav/basket and scrolls Officer Notes into view`, kb.keyboardOpen === 'true' && kb.navDisplay === 'none' && kb.dockCount === 0 && kb.active === 'citation-officer-notes' && kb.notesRect && kb.notesRect.top >= 0 && kb.notesRect.bottom <= kb.viewportHeight + 2, JSON.stringify(kb))
  const saveKb = page.getByRole('button', { name: 'Save Citation', exact: true })
  await saveKb.scrollIntoViewIfNeeded()
  await sleep(200)
  const saveRect = await saveKb.boundingBox()
  const vvHeight = await page.evaluate(() => (window.visualViewport ? window.visualViewport.height : window.innerHeight))
  check(`${label}: Save Citation can be scrolled to and stays reachable with keyboard open`, saveRect && saveRect.y >= 0 && saveRect.y + saveRect.height <= vvHeight + 2, JSON.stringify({ saveRect, vvHeight }))
  await screenshot(page, `${engine}-04-keyboard-citation-form.png`)
  await page.locator('#citation-officer-notes').blur()
  await page.setViewportSize(originalViewport)
  await sleep(500)
  const kbClosed = await page.evaluate(() => {
    const shell = document.querySelector('.app-shell')
    return {
      keyboardOpen: shell?.getAttribute('data-keyboard-open'),
      navDisplay: shell?.querySelector(':scope > .nav-tabs') ? getComputedStyle(shell.querySelector(':scope > .nav-tabs')).display : '',
      notesValue: document.querySelector('#citation-officer-notes')?.value,
    }
  })
  check(`${label}: dismissing keyboard restores navigation/layout and preserves form values`, kbClosed.keyboardOpen === 'false' && kbClosed.navDisplay !== 'none' && kbClosed.notesValue === 'Officer notes entered during mobile keyboard testing.', JSON.stringify(kbClosed))

  // Offline citation creation remains functional after app load.
  await context.setOffline(true)
  await page.locator('#citation-case-number').fill('OFFLINE-CASE-88')
  await page.locator('#citation-officer-notes').fill('Saved offline without network.')
  await save.click()
  await page.waitForSelector('.cit-alert-info', { timeout: 5000 })
  check(`${label}: citation form saves while offline`, /Citation saved to history/.test(await page.locator('.cit-alert-info').innerText()))
  await context.setOffline(false)
  check(`${label}: no page errors during main workflow`, errors.length === 0, errors.slice(0, 3).join(' ; '))
  await context.close()
}

async function yearTransitionWorkflow(browser, engine) {
  const label = engine === 'webkit' ? 'iPhone WebKit emulation' : 'Android Chromium emulation'
  const tz = engine === 'webkit' ? 'America/Chicago' : 'America/Los_Angeles'
  const offsetHours = engine === 'webkit' ? 6 : 8
  const localIso = (y, m, d, h, min, sec = 0) => new Date(Date.UTC(y, m - 1, d, h + offsetHours, min, sec)).toISOString()
  const initial = localIso(2026, 12, 31, 12, 0, 0)
  const { context, page, errors } = await newContext(browser, engine, { theme: 'light', timezoneId: tz, fakeNowIso: initial })
  await openApp(page)
  await goTab(page, 'citation')
  await page.waitForSelector('#citation-case-number')
  const ph0 = await page.locator('#citation-case-number').getAttribute('placeholder')
  check(`${label} year rollover: local Dec 31 2026 placeholder is 2026`, ph0 === 'e.g. 2026-0001', String(ph0))

  // Save a historical citation in 2026 before the rollover.
  await page.locator('#citation-case-number').fill('OLD-2026-0001')
  await page.locator('#citation-person-name').fill('Historical Person')
  await page.locator('#citation-officer-notes').fill('Historical note must remain unchanged.')
  await page.getByRole('button', { name: 'Save Citation', exact: true }).click()
  await page.waitForSelector('.cit-alert-info', { timeout: 5000 })

  // New manual case number for draft; transition clock to 2027-01-01 00:00:02 local and fire PWA resume events.
  await page.locator('#citation-case-number').fill('CUSTOM-FORMAT-2026-KEEP')
  await page.locator('#citation-person-name').fill('Draft Person')
  await page.locator('#citation-officer-notes').fill('Draft notes before rollover.')
  await sleep(900)
  await page.evaluate((iso) => {
    window.__setTestNow(iso)
    window.dispatchEvent(new Event('focus'))
    window.dispatchEvent(new Event('pageshow'))
    document.dispatchEvent(new Event('visibilitychange'))
  }, localIso(2027, 1, 1, 0, 0, 2))
  await sleep(400)
  const ph2027 = await page.locator('#citation-case-number').getAttribute('placeholder')
  const preserved2027 = await page.evaluate(() => ({
    caseNumber: document.querySelector('#citation-case-number')?.value,
    notes: document.querySelector('#citation-officer-notes')?.value,
  }))
  check(`${label} year rollover: Jan 1 2027 PWA resume updates placeholder without restart and preserves manual case/draft`, ph2027 === 'e.g. 2027-0001' && preserved2027.caseNumber === 'CUSTOM-FORMAT-2026-KEEP' && preserved2027.notes === 'Draft notes before rollover.', JSON.stringify({ ph2027, preserved2027 }))

  // Multiple future years (2028, 2029) on the same mounted form.
  await page.evaluate((iso) => { window.__setTestNow(iso); window.dispatchEvent(new Event('focus')) }, localIso(2028, 1, 1, 0, 0, 2))
  await sleep(250)
  const ph2028 = await page.locator('#citation-case-number').getAttribute('placeholder')
  await page.evaluate((iso) => { window.__setTestNow(iso); window.dispatchEvent(new Event('focus')) }, localIso(2029, 1, 1, 0, 0, 2))
  await sleep(250)
  const ph2029 = await page.locator('#citation-case-number').getAttribute('placeholder')
  check(`${label} year rollover: future years update automatically (2028, 2029)`, ph2028 === 'e.g. 2028-0001' && ph2029 === 'e.g. 2029-0001', JSON.stringify({ ph2028, ph2029 }))

  // Historical record remains unchanged after rollover; draft restores after reload in 2028.
  await page.locator('#cit-tab-history').click()
  await sleep(300)
  const hist = await page.locator('#cit-panel-history').innerText()
  check(`${label} year rollover: historical citation record remains unchanged`, hist.includes('OLD-2026-0001') && hist.includes('Historical Person'), hist.slice(0, 200))
  await page.locator('#cit-tab-new').click()
  await sleep(200)
  await page.evaluate((iso) => { window.__setTestNow(iso) }, localIso(2028, 6, 1, 9, 0, 0))
  await page.reload({ waitUntil: 'load', timeout: 60000 })
  await page.waitForFunction(() => document.querySelector('[data-lookup-panel]')?.getAttribute('data-smart-ready') === 'true', null, { timeout: 25000 }).catch(() => {})
  await sleep(500)
  await goTab(page, 'citation')
  await page.waitForSelector('#citation-case-number')
  await sleep(700)
  const restored = await page.evaluate(() => ({
    ph: document.querySelector('#citation-case-number')?.getAttribute('placeholder'),
    caseNumber: document.querySelector('#citation-case-number')?.value,
    notes: document.querySelector('#citation-officer-notes')?.value,
  }))
  check(`${label} year rollover: reload/PWA-resume in 2028 shows 2028 placeholder and restores saved draft unchanged`, restored.ph === 'e.g. 2028-0001' && restored.caseNumber === 'CUSTOM-FORMAT-2026-KEEP' && restored.notes === 'Draft notes before rollover.', JSON.stringify(restored))
  check(`${label} year rollover: no page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
  await context.close()
}

async function themeOrientationWorkflow(browser, engine) {
  const label = engine === 'webkit' ? 'iPhone WebKit emulation' : 'Android Chromium emulation'
  const { context, page, errors } = await newContext(browser, engine, { theme: 'dark', size: 'large', standalone: true })
  await openApp(page)
  await addDistinctCharges(page, 2)
  await sleep(250)
  await page.locator('[data-use-in-citation="0"]').click()
  await sleep(400)
  const info = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    size: document.documentElement.dataset.size,
    dockCount: document.querySelectorAll('[data-citation-dock]').length,
    inline: !!document.querySelector('[data-citation-inline-summary]'),
    placeholder: document.querySelector('#citation-case-number')?.getAttribute('placeholder'),
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    standaloneMedia: window.matchMedia('(display-mode: standalone)').matches,
    station: window.navigator.standalone === true,
  }))
  check(`${label} installed-PWA/light-dark/large-text emulation: dark + large text + standalone form has no floating dock or horizontal overflow`, info.theme === 'dark' && info.size === 'large' && info.dockCount === 0 && info.inline && /^e\.g\. \d{4}-0001$/.test(info.placeholder || '') && info.scrollWidth <= info.innerWidth + 2 && info.standaloneMedia === true, JSON.stringify(info))
  const beforeLandscape = page.viewportSize()
  await page.setViewportSize({ width: Math.max(beforeLandscape.width, beforeLandscape.height), height: Math.min(beforeLandscape.width, beforeLandscape.height) })
  await sleep(400)
  const land = await page.evaluate(() => ({
    dockCount: document.querySelectorAll('[data-citation-dock]').length,
    inline: !!document.querySelector('[data-citation-inline-summary]'),
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    saveVisible: !!document.querySelector('.cit-primary-btn[type="submit"]'),
    notesVisible: !!document.querySelector('#citation-officer-notes'),
  }))
  check(`${label} landscape emulation: citation form remains usable without floating dock/overflow`, land.dockCount === 0 && land.inline && land.saveVisible && land.notesVisible && land.scrollWidth <= land.innerWidth + 2, JSON.stringify(land))
  await screenshot(page, `${engine}-05-dark-large-landscape.png`)
  check(`${label} theme/orientation workflow: no page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
  await context.close()
}

async function offlineReloadWorkflow(browser, engine) {
  const label = engine === 'webkit' ? 'iPhone WebKit emulation' : 'Android Chromium emulation'
  const { context, page, errors } = await newContext(browser, engine, { theme: 'light', serviceWorkers: 'allow' })
  const swPrefix = new URL(BASE).hostname === 'beta.cophub.app' || new URL(BASE).hostname.endsWith('.pages.dev') ? 'cophub-beta' : 'cophub-prod'
  const oldCacheName = `${swPrefix}-v23`
  const newCacheName = `${swPrefix}-v24`
  // Simulate an existing installed PWA that still has the previous v23 cache
  // and local data; the v24 worker must activate, replace the old cache and
  // leave localStorage/IndexedDB data intact.
  await context.addInitScript(([oldName]) => {
    try {
      localStorage.setItem('__swUpdateProbe', 'keep-me')
      if (typeof caches !== 'undefined' && !sessionStorage.getItem('__seededOldV22')) {
        sessionStorage.setItem('__seededOldV22', '1')
        caches.open(oldName).then((c) => c.put(new Request(location.origin + '/__old_v22_sentinel__'), new Response('old-v23'))).catch(() => {})
      }
    } catch {}
  }, [oldCacheName])
  await openApp(page)
  await goTab(page, 'citation')
  await page.waitForSelector('#citation-case-number')
  await page.locator('#citation-case-number').fill('SW-UPDATE-KEEP')
  await page.locator('#citation-person-name').fill('Persisted Person')
  await page.locator('#citation-officer-notes').fill('Saved before service-worker update and offline reload.')
  await page.getByRole('button', { name: 'Save Citation', exact: true }).click()
  await page.waitForSelector('.cit-alert-info', { timeout: 5000 })
  await page.evaluate(() => navigator.serviceWorker.ready.catch(() => null))
  await page.reload({ waitUntil: 'load', timeout: 60000 })
  await page.waitForFunction(() => document.querySelector('[data-lookup-panel]')?.getAttribute('data-smart-ready') === 'true', null, { timeout: 25000 }).catch(() => {})
  await sleep(700)
  const cacheInfo = await page.evaluate(async ([oldName, newName]) => {
    const keys = await caches.keys()
    const localStorageKeep = localStorage.getItem('__swUpdateProbe')
    return { keys, localStorageKeep, hasNew: keys.includes(newName), hasOld: keys.includes(oldName) }
  }, [oldCacheName, newCacheName])
  check(`${label} service-worker update: v24 installs/activates, old v23 cache removed, localStorage preserved`, cacheInfo.hasNew && !cacheInfo.hasOld && cacheInfo.localStorageKeep === 'keep-me', JSON.stringify(cacheInfo))
  await context.setOffline(true)
  await page.reload({ waitUntil: 'load', timeout: 60000 }).catch(() => {})
  await sleep(600)
  const offline = await page.evaluate(() => ({
    lookup: !!document.querySelector('[data-lookup-panel]'),
    tabs: document.querySelectorAll('nav[data-tabbar] [data-tab]').length,
  }))
  await goTab(page, 'citation').catch(() => {})
  await sleep(300)
  await page.locator('#cit-tab-history').click().catch(() => {})
  await sleep(350)
  const offlineHistory = await page.locator('#cit-panel-history').innerText().catch(() => '')
  check(`${label} service-worker/offline update: IndexedDB citation saved before update remains in history offline`, offlineHistory.includes('SW-UPDATE-KEEP') && offlineHistory.includes('Persisted Person'), offlineHistory.slice(0, 220))
  await page.locator('#cit-tab-new').click().catch(() => {})
  await sleep(200)
  const hasForm = await page.locator('#citation-case-number').count()
  if (hasForm) {
    await page.locator('#citation-case-number').fill('OFFLINE-RELOAD-1')
    await page.locator('#citation-officer-notes').fill('Offline reload note')
    await page.getByRole('button', { name: 'Save Citation', exact: true }).click()
    await page.waitForSelector('.cit-alert-info', { timeout: 5000 }).catch(() => {})
  }
  check(`${label} offline installed-PWA emulation: cached app reopens offline and citation form remains usable`, offline.lookup && offline.tabs >= 5 && hasForm === 1 && /Citation saved to history/.test(await page.locator('.cit-alert-info').innerText().catch(() => '')), JSON.stringify({ offline, hasForm }))
  await context.setOffline(false)
  check(`${label} offline reload: no page errors`, errors.length === 0, errors.slice(0, 3).join(' ; '))
  await context.close()
}

;(async () => {
  await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve))
  const engines = (process.env.CITATION_TEST_ENGINES || 'chromium,webkit').split(',').map((s) => s.trim()).filter(Boolean)
  for (const engine of engines) {
    let browser
    try {
      browser = await launch(engine)
    } catch (err) {
      check(`${engine}: browser launch available`, false, err?.message || String(err))
      continue
    }
    if (process.env.CITATION_TEST_MAIN !== '0') await mainWorkflow(browser, engine)
    if (process.env.CITATION_TEST_YEAR !== '0') await yearTransitionWorkflow(browser, engine)
    if (process.env.CITATION_TEST_THEME !== '0') await themeOrientationWorkflow(browser, engine)
    if (process.env.CITATION_TEST_OFFLINE !== '0') await offlineReloadWorkflow(browser, engine)
    await browser.close()
  }
  server.close()
  console.log(`\nCITATION BROWSER TESTS: ${passed} passed, ${failed} failed`)
  process.exitCode = failed ? 1 : 0
})().catch((err) => { console.error(err); server.close(); process.exit(1) })
