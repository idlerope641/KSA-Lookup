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
