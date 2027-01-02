'use client'

import { useEffect, useState } from 'react'
import { localCalendarYear, msUntilLocalYearChange } from './calendar-year.mjs'

/**
 * Returns the current local calendar year and updates automatically when the
 * local year changes: at midnight on December 31, when an installed PWA
 * resumes (visibilitychange/focus/pageshow), after connectivity changes, and
 * by a bounded timeout/interval that catches clock/time-zone changes. No
 * network access and no persistent storage are used.
 */
export function useLocalCalendarYear(): number | null {
  const [year, setYear] = useState<number | null>(() =>
    typeof window === 'undefined' ? null : localCalendarYear(),
  )

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | null = null

    const schedule = (now = new Date()) => {
      if (!alive) return
      if (timer) clearTimeout(timer)
      // JS timers overflow above ~24.8 days; cap and re-check so a year-long
      // wait is never clamped to an immediate busy loop and DST is respected.
      const delay = Math.min(msUntilLocalYearChange(now), 6 * 60 * 60 * 1000)
      timer = setTimeout(update, Math.max(1000, delay))
    }

    const update = () => {
      if (!alive) return
      const now = new Date()
      const next = localCalendarYear(now)
      setYear((prev) => (prev === next ? prev : next))
      schedule(now)
    }

    const onVisible = () => { if (!document.hidden) update() }
    const onFocus = () => update()
    const onPageShow = () => update()
    const onOnline = () => update()

    update()
    // Also catch manual clock changes, time-zone changes while open, and
    // environments that throttle background timers.
    const interval = setInterval(() => { if (!document.hidden) update() }, 60_000)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onFocus)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('online', onOnline)

    return () => {
      alive = false
      if (timer) clearTimeout(timer)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('online', onOnline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return year
}
