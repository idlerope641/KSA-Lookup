// Permanent regression tests for citation case-number placeholder rollover,
// citation basket visibility/transfers, keyboard/viewport decisions and static
// UI integration. Browser/PWA emulation tests live in the companion browser
// harness; physical-device verification remains a manual QA step.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import {
  caseNumberPlaceholderForYear,
  currentCaseNumberPlaceholder,
  localCalendarYear,
  msUntilLocalYearChange,
} from '../../lib/calendar-year.mjs'
import {
  chooseChargeGroupIndex,
  findChargeLocation,
  needsScrollIntoView,
  scrollDeltaForVisibility,
  shouldShowCitationBasket,
  shouldShowInstallBanner,
} from '../../lib/citation-workflow.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
let passed = 0
let failed = 0
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log('PASS ' + name) }
  else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + String(detail).slice(0, 360) : '')) }
}

// ---- Local calendar year / placeholder rollover ----
const dec31Late = new Date(2026, 11, 31, 23, 59, 59, 0)
const jan1Early = new Date(2027, 0, 1, 0, 0, 0, 0)
check('local year uses local calendar year, not UTC year', localCalendarYear(dec31Late) === 2026 && localCalendarYear(jan1Early) === 2027)
check('case number placeholder rolls across multiple future years', caseNumberPlaceholderForYear(2027) === 'e.g. 2027-0001' && caseNumberPlaceholderForYear(2028) === 'e.g. 2028-0001' && caseNumberPlaceholderForYear(2029) === 'e.g. 2029-0001' && caseNumberPlaceholderForYear(2030) === 'e.g. 2030-0001' && currentCaseNumberPlaceholder(jan1Early) === 'e.g. 2027-0001')
check('local New Year delay is positive near Dec 31 and on Jan 1 waits for next year', msUntilLocalYearChange(dec31Late) > 0 && msUntilLocalYearChange(dec31Late) <= 2000 && msUntilLocalYearChange(jan1Early) > 364 * 86400000 && msUntilLocalYearChange(jan1Early) < 367 * 86400000)
{
  // Spawn isolated processes with real IANA TZ env values so local time-zone
  // boundary behavior is verified rather than assumed from the test runner TZ.
  const moduleUrl = pathToFileURL(path.join(ROOT, 'lib/calendar-year.mjs')).href
  const code = `import { localCalendarYear, currentCaseNumberPlaceholder } from ${JSON.stringify(moduleUrl)}; const d=new Date('2027-01-01T05:30:00Z'); console.log(JSON.stringify({year:localCalendarYear(d),ph:currentCaseNumberPlaceholder(d)}));`
  const runTz = (tz) => {
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: tz }, encoding: 'utf8' })
    try { return JSON.parse(res.stdout.trim()) } catch { return { error: res.stderr || res.stdout } }
  }
  const utc = runTz('UTC')
  const chicago = runTz('America/Chicago')
  const tokyo = runTz('Asia/Tokyo')
  const la = runTz('America/Los_Angeles')
  check('time-zone boundaries: same instant is 2027 in UTC/Tokyo and 2026 in Chicago/Los Angeles', utc.year === 2027 && tokyo.year === 2027 && chicago.year === 2026 && la.year === 2026 && utc.ph === 'e.g. 2027-0001' && chicago.ph === 'e.g. 2026-0001', JSON.stringify({ utc, chicago, tokyo, la }))
}
const hookSrc = read('lib/use-local-calendar-year.ts')
check('PWA resume hook refreshes on visibilitychange/focus/pageshow/online and schedules rollover without network or storage', hookSrc.includes('visibilitychange') && hookSrc.includes("addEventListener('focus'") && hookSrc.includes('pageshow') && hookSrc.includes("addEventListener('online'") && hookSrc.includes('setTimeout') && hookSrc.includes('setInterval') && hookSrc.includes('msUntilLocalYearChange') && !/\bfetch\s*\(|localStorage|sessionStorage|indexedDB/.test(hookSrc))
const citationUi = read('app/citation-ui.tsx')
check('New Citation case-number placeholder is dynamically generated from the local year and not hardcoded to 2026', citationUi.includes('useLocalCalendarYear') && citationUi.includes('caseNumberPlaceholderForYear') && citationUi.includes('placeholder={caseNumberPlaceholder}') && citationUi.includes('data-case-number-placeholder="local-calendar-year"') && !citationUi.includes('e.g. 2026-0001') && !citationUi.includes('placeholder="e.g. 20'))
check('case-number input keeps manual value and draft/history functions remain intact', /value=\{values\.caseNumber\}/.test(citationUi) && /onChange=\{\(e\) => set\('caseNumber', e\.target\.value\)\}/.test(citationUi) && citationUi.includes('loadCitationDraft') && citationUi.includes('saveCitationDraft') && citationUi.includes('clearCitationDraft') && citationUi.includes('listCitationRecords') && citationUi.includes('importCitationRecords') && citationUi.includes('encryptCitationsBackup') && citationUi.includes('decryptCitationsBackup') && !/setValues\([^)]*caseNumberPlaceholder/.test(citationUi))
{
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])
  const uiFiles = [...walk(path.join(ROOT, 'app')), ...walk(path.join(ROOT, 'lib'))].filter((f) => /\.(?:tsx|ts)$/.test(f))
  const hardcodedPlaceholders = uiFiles.filter((f) => /placeholder\s*=\s*["'`](?:e\.g\.\s*)?20\d{2}[-/]/.test(fs.readFileSync(f, 'utf8')))
  check('audit finds no remaining hardcoded year-dependent placeholder/example in app or lib UI source', hardcodedPlaceholders.length === 0, hardcodedPlaceholders.join(', '))
}

// ---- Citation basket visibility and workflow decisions ----
const tabs = ['lookup', 'citation', 'sheet', 'news', 'settings', 'admin']
for (const tab of tabs) {
  const expected = tab === 'lookup'
  check(`floating citation basket ${expected ? 'appears' : 'is hidden/unmounted'} on ${tab} tab`, shouldShowCitationBasket({ tab, screen: 'main', hasCharges: true, keyboardOpen: false }) === expected)
}
check('floating citation basket cannot appear over New Citation form under any tested navigation/keyboard condition', tabs.every((tab) => shouldShowCitationBasket({ tab, screen: 'main', hasCharges: true, keyboardOpen: false }) === false || tab === 'lookup') && tabs.filter((t) => t !== 'lookup').every((tab) => shouldShowCitationBasket({ tab, screen: 'main', hasCharges: true, keyboardOpen: true }) === false))
check('basket is hidden while keyboard is open, with no charges, or outside main app screens', shouldShowCitationBasket({ tab: 'lookup', hasCharges: true, keyboardOpen: true }) === false && shouldShowCitationBasket({ tab: 'lookup', hasCharges: false }) === false && shouldShowCitationBasket({ tab: 'lookup', screen: 'pill', hasCharges: true }) === false && shouldShowCitationBasket({ tab: 'lookup', screen: 'database', hasCharges: true }) === false)
check('install banner is hidden when keyboard/basket is active and preserves standalone/dismissed behavior', shouldShowInstallBanner({ standalone: false, dismissed: false }) === true && shouldShowInstallBanner({ standalone: true, dismissed: false }) === false && shouldShowInstallBanner({ standalone: false, dismissed: true }) === false && shouldShowInstallBanner({ standalone: false, dismissed: false, keyboardOpen: true }) === false && shouldShowInstallBanner({ standalone: false, dismissed: false, showCitationBasket: true }) === false)
check('charge group selection preserves multiple groups and the 4-charge limit', chooseChargeGroupIndex([], null) === 0 && chooseChargeGroupIndex([0], null) === 0 && chooseChargeGroupIndex([3], null) === 0 && chooseChargeGroupIndex([4], null) === 1 && chooseChargeGroupIndex([4, 0], null) === 1 && chooseChargeGroupIndex([4, 1], null) === 1 && chooseChargeGroupIndex([2, 3], 0) === 0 && chooseChargeGroupIndex([4, 0], 0) === 1 && chooseChargeGroupIndex([4, 4], 0) === 2 && chooseChargeGroupIndex([1, 0], 1) === 1)
check('duplicate charge lookup finds existing charge across all groups and returns null when new', (() => {
  const a = { id: 'a' }, b = { id: 'b' }, c = { id: 'c' }
  const groups = [[a, b], [c]]
  const k = (x) => x.id
  const hitB = findChargeLocation(groups, 'b', k)
  const hitC = findChargeLocation(groups, 'c', k)
  return hitB?.groupIndex === 0 && hitB?.chargeIndex === 1 && hitC?.groupIndex === 1 && hitC?.chargeIndex === 0 && findChargeLocation(groups, 'new', k) === null
})())
check('keyboard viewport geometry detects hidden fields/notes/Save, accepts visible ones and computes exact scroll deltas', needsScrollIntoView({ elementTop: 700, elementBottom: 780, viewportHeight: 420 }) === true && needsScrollIntoView({ elementTop: -40, elementBottom: 20, viewportHeight: 420 }) === true && needsScrollIntoView({ elementTop: 120, elementBottom: 200, viewportHeight: 420 }) === false && needsScrollIntoView({ elementTop: 20, elementBottom: 60, viewportOffsetTop: 50, viewportHeight: 420 }) === true && needsScrollIntoView({ elementTop: 120, elementBottom: 200, viewportOffsetTop: 50, viewportHeight: 420 }) === false && scrollDeltaForVisibility({ elementTop: 700, elementBottom: 780, viewportHeight: 420 }) === 384 && scrollDeltaForVisibility({ elementTop: 20, elementBottom: 60, viewportOffsetTop: 50, viewportHeight: 420 }) === -42 && scrollDeltaForVisibility({ elementTop: 120, elementBottom: 200, viewportHeight: 420 }) === 0)

// ---- Page/UI/CSS integration checks ----
const page = read('app/page.tsx')
check('page uses pure workflow helpers for basket visibility, group targeting, duplicates and focus scrolling', page.includes("from '../lib/citation-workflow.mjs'") && page.includes('shouldShowCitationBasket(') && page.includes('shouldShowInstallBanner(') && page.includes('chooseChargeGroupIndex(') && page.includes('findChargeLocation(') && page.includes('scrollDeltaForVisibility(') && page.includes('showCitationDock &&') && page.includes('data-citation-dock-active={showCitationDock') && !/\{charged\s*&&/.test(page))
check('Lookup-only basket state: Use in Citation, Edit charges, retention across tab changes and no state clearing on tab switch', page.includes('function useCitationGroupInTemplate') && page.includes("setSaveGroup(groupIndex)") && page.includes("setCitationView('citations')") && page.includes("setTab('citation')") && page.includes('function returnToLookupForCharges') && page.includes("setTab('lookup')") && page.includes('onBasket={returnToLookupForCharges}') && page.includes('data-use-in-citation={gi}') && !/setTab\('(?:citation|sheet|news|settings|admin)'\)[^\n]*setCitations\(\[\]\)/.test(page) && !/onClick=.*setCitationView\('calendar'\)[^\n]*setCitations\(\[\]\)/.test(page))
check('basket padding is dock-height-driven and removed outside Lookup; no fixed 330px padding remains', page.includes('--citation-dock-height') && page.includes('citationDockRef') && page.includes('ResizeObserver') && page.includes('data-citation-dock-active={showCitationDock') && page.includes('app-main mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+14px)]') && !page.includes('env(safe-area-inset-bottom)+330px'))
check('keyboard viewport handling: hides nav, tracks keyboardOpen, blurs on tab change and scrolls focused controls into view', page.includes('keyboardOpen') && page.includes("data-keyboard-open={keyboardOpen ? 'true' : 'false'}") && page.includes("data-hidden={(navHidden || keyboardOpen) ? 'true' : 'false'}") && page.includes("addEventListener('focusin'") && page.includes('scrollDeltaForVisibility(') && page.includes('container.scrollTop + delta') && page.includes('active.blur()'))
check('inline New Citation summary replaces any floating summary over the form', citationUi.includes('data-citation-inline-summary') && citationUi.includes('afterCharges') && citationUi.includes('totalsForCharges(charges, courtCost)') && citationUi.includes('Edit charges in Lookup') && citationUi.includes('Linked charges ·') && citationUi.includes('Inline summary only — no floating basket appears over this form.'))
const brandCss = read('app/brand.css')
const globalsCss = read('app/globals.css')
check('targeted CSS removes floating basket padding on non-Lookup screens and collapses nav while keyboard is open', brandCss.includes(".app-shell[data-citation-dock-active='true'] > .app-main") && brandCss.includes('--citation-dock-height') && !brandCss.includes(':has(.citation-dock)') && brandCss.includes(".app-shell[data-keyboard-open='true'] > .nav-tabs.app-tabbar") && brandCss.includes('display: none !important') && brandCss.includes('scroll-padding-bottom: 140px') && globalsCss.includes('.cit-inline-summary') && globalsCss.includes('scroll-margin-bottom: 8rem') && globalsCss.includes('scroll-margin-bottom: 9rem'))
check('other floating overlays audited: install banner is conditionally unmounted, calendar modal remains visualViewport-aware', page.includes('{showInstallBanner && (') && !page.includes("style={{ bottom: charged ? 'calc(env(safe-area-inset-bottom) + 300px)' : undefined }}") && brandCss.includes('top: var(--app-offset-top, 0px)') && brandCss.includes('height: var(--app-height, 100dvh)'))
check('existing citation draft/history/edit/delete/export/import and workflow features remain present', page.includes('saveCitationRecord') && page.includes('updateSavedCitation') && page.includes('removeSavedCitation') && page.includes('handleImported') && page.includes('onCitationsExported') && citationUi.includes('CitationEditForm') && citationUi.includes('CitationDetail') && citationUi.includes('Citation History') && page.includes('CourtCalendarPanel'))

console.log(`\nCITATION WORKFLOW TESTS: ${passed} passed, ${failed} failed`)
process.exitCode = failed ? 1 : 0
