// Statutory dates are Kansas (Central) calendar dates, not UTC instants and not
// the device's own time zone. Compare on the America/Chicago calendar date so a
// boundary like "on and after January 1" flips at local midnight and survives
// daylight-saving changes wherever the phone happens to be.
//
// Defaults use Date.now() rather than new Date() so the clock can be mocked in
// tests; the two are the same instant in production.
const FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's date in Kansas as YYYY-MM-DD. */
export function chicagoToday(now: number | Date = Date.now()): string {
  return FMT.format(new Date(now))
}

/** The date has been reached (today is on or after it, Kansas time). */
export function isReached(iso: string | null | undefined, now: number | Date = Date.now()): boolean {
  if (!iso) return false
  return chicagoToday(now) >= iso
}

/** The date is still in the future (today is before it, Kansas time). */
export function isFuture(iso: string | null | undefined, now: number | Date = Date.now()): boolean {
  if (!iso) return false
  return chicagoToday(now) < iso
}

// ---------------------------------------------------------------------------
// Centralized user-facing date/time formatting.
//
// Date-only values (YYYY-MM-DD) are calendar dates, never instants: they are
// formatted from their literal year/month/day parts and are never passed
// through a timezone conversion. ISO timestamps are displayed in the user's
// local time zone with a 12-hour clock. Stored values and machine-readable
// exports remain ISO/UTC and are never rewritten by these helpers.
// ---------------------------------------------------------------------------

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const
export const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const

export type DateParts = { y: number; m: number; d: number }

/** Parse the literal YYYY-MM-DD prefix without any timezone conversion. */
export function parseDateParts(value: string | null | undefined): DateParts | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/)
  if (!match) return null
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3])
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const check = new Date(Date.UTC(y, m - 1, d))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null
  return { y, m, d }
}

/** Format a date-only value as Month Day, Year (e.g. August 11, 2026). Never shifts the day. */
export function formatMonthDayYear(value: string | null | undefined): string {
  if (!value) return ''
  const parts = parseDateParts(value)
  if (!parts) return String(value)
  return `${MONTH_NAMES[parts.m - 1]} ${parts.d}, ${parts.y}`
}

/** Format a YYYY-MM or YYYY-MM-DD value as Month Year (e.g. December 2026). */
export function formatMonthYear(value: string | null | undefined): string {
  if (!value) return ''
  const match = value.trim().match(/^(\d{4})-(\d{2})/)
  if (!match) return String(value)
  const y = Number(match[1]), m = Number(match[2])
  if (m < 1 || m > 12) return String(value)
  return `${MONTH_NAMES[m - 1]} ${y}`
}

/** Weekday index (0 = Sunday) for a date-only value, using UTC arithmetic. */
export function weekdayIndexForDate(value: string | null | undefined): number | null {
  const parts = parseDateParts(value)
  if (!parts) return null
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay()
}

export function weekdayNameForDate(value: string | null | undefined): string {
  const idx = weekdayIndexForDate(value)
  return idx === null ? '' : WEEKDAY_NAMES[idx]
}

export function weekdayShortForDate(value: string | null | undefined): string {
  const idx = weekdayIndexForDate(value)
  return idx === null ? '' : WEEKDAY_NAMES_SHORT[idx]
}

export const formatWeekday = weekdayNameForDate

/** Format a 24-hour HH:mm time as 12-hour AM/PM (e.g. 7:30 AM). */
export function formatTime12(hm: string | null | undefined): string {
  if (!hm || !/^\d{1,2}:\d{2}/.test(hm)) return hm || ''
  const [hRaw, mRaw] = hm.split(':')
  const h = Number(hRaw), m = Number(mRaw)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hm
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`
}

/**
 * Format a user-facing timestamp in the local time zone as
 * "December 31, 2026 at 5:31 PM". Date-only strings are formatted as a
 * calendar date (no timezone shift). Pass an explicit IANA timeZone when a
 * caller needs a specific zone.
 */
export function formatDateTime(
  value: string | number | Date | null | undefined,
  options: { timeZone?: string; fallback?: string } = {},
): string {
  if (value === null || value === undefined || value === '') return options.fallback ?? ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return formatMonthDayYear(value)
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return options.fallback ?? String(value)
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      ...(options.timeZone ? { timeZone: options.timeZone } : {}),
      year: 'numeric', month: 'long', day: 'numeric',
      hour: 'numeric', minute: '2-digit', hour12: true,
    }).formatToParts(date)
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
    const month = get('month'), day = get('day'), year = get('year')
    const hour = get('hour'), minute = get('minute')
    const period = (get('dayPeriod') || '').toUpperCase()
    return `${month} ${day}, ${year} at ${hour}:${minute} ${period}`.trim()
  } catch {
    return options.fallback ?? String(value)
  }
}

/** Local 12-hour clock time for a timestamp (e.g. 5:31 PM). */
export function formatLocalTime12(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date)
  } catch {
    return ''
  }
}

/** Weekday list in plain English for regular court schedule notes (e.g. "Wednesdays"). */
export function formatPreferredDays(days: number[] | null | undefined): string {
  const valid = Array.from(new Set((days ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
  const names = valid.map((d) => `${WEEKDAY_NAMES[d]}s`)
  if (names.length <= 1) return names[0] ?? ''
  if (names.length === 2) return `${names[0]} and ${names[1]}`
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Date-only helper for local calendar "today" (not statutory Central time). */
export function localDateInput(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
