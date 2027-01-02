// Local-calendar-year helpers for UI examples that must roll over automatically.
// No fixed year is ever persisted or written into user data.

/** Local calendar year of a Date (device time zone, not UTC). */
export function localCalendarYear(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  return d.getFullYear()
}

/** Example case number for the given local calendar year. */
export function caseNumberPlaceholderForYear(year) {
  const y = Number.isFinite(Number(year)) ? Math.trunc(Number(year)) : localCalendarYear()
  return `e.g. ${y}-0001`
}

/** Example placeholder for the current local calendar year. */
export function currentCaseNumberPlaceholder(now = new Date()) {
  return caseNumberPlaceholderForYear(localCalendarYear(now))
}

/**
 * Milliseconds until the next local January 1 00:00:00.000, plus a small
 * buffer so timers scheduled for midnight observe the new year. Uses local
 * Date constructors so DST and time zone offsets are handled by the browser.
 */
export function msUntilLocalYearChange(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now)
  const nextYear = new Date(d.getFullYear() + 1, 0, 1, 0, 0, 0, 0)
  return Math.max(1000, nextYear.getTime() - d.getTime() + 50)
}
