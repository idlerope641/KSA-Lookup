'use client'

import { useEffect, useRef, useState } from 'react'

const EXACT_QUERY = /^(?:(?:k\.?\s*s\.?\s*a\.?\s*)?\d{1,3}[a-z]?\s*[-\u2010-\u2015]\s*\d[\d,]*(?:\s*[a-z]?)?(?:\s*\([a-z0-9]+\))*\s*\.?|(?:k\.?\s*a\.?\s*r\.?\s*)?\d{1,3}-\d{1,3}[a-z]?-\d{1,4}[a-z]?\s*\.?|(?:no\.?\s*)?\d{4,6}\s*\.?)$/i

export function isImmediateSearch(value: string): boolean {
  const t = value.trim()
  return !t || EXACT_QUERY.test(t)
}

/**
 * Search bar with fully local, immediate character entry. Debouncing and
 * search execution live outside this component so each keystroke only renders
 * the input itself; ordinary keyword searches commit after 180 ms. Exact
 * statute/regulation/docket citations commit immediately to preserve the fast
 * citation path.
 */
export function SearchBar({
  committedQuery,
  onCommit,
  onPendingChange,
  debounceMs = 180,
}: {
  committedQuery: string
  onCommit: (value: string) => void
  onPendingChange?: (pending: boolean) => void
  debounceMs?: number
}) {
  const [text, setText] = useState(committedQuery)
  const textRef = useRef(committedQuery)
  const committedRef = useRef(committedQuery)
  const pendingRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }
  const notifyPending = (pending: boolean) => {
    if (pendingRef.current !== pending) {
      pendingRef.current = pending
      onPendingChange?.(pending)
    }
  }
  const commit = (value: string) => {
    clearTimer()
    committedRef.current = value
    notifyPending(false)
    if (value !== committedQuery) onCommit(value)
    else if (committedQuery === value) {
      // Parent already has this value; nothing to commit.
    }
  }

  // Sync externally-driven query changes (for example tapping a News code
  // chip or a "Did you mean" suggestion). Local typing is never overwritten
  // by its own echoed commit.
  useEffect(() => {
    if (committedQuery === committedRef.current) return
    committedRef.current = committedQuery
    textRef.current = committedQuery
    setText(committedQuery)
    clearTimer()
    notifyPending(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [committedQuery])

  useEffect(() => () => clearTimer(), [])

  function change(next: string) {
    textRef.current = next
    setText(next)
    clearTimer()
    if (isImmediateSearch(next)) {
      committedRef.current = next
      notifyPending(false)
      onCommit(next)
      return
    }
    notifyPending(true)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      if (textRef.current !== next) return
      committedRef.current = next
      notifyPending(false)
      onCommit(next)
    }, debounceMs)
  }

  function clear() {
    change('')
    inputRef.current?.focus()
  }

  return (
    <div className="search-bar mb-3 flex items-center gap-2 px-3" data-search-bar>
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-none stroke-slate-400 stroke-2" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="7" />
        <path d="M16 16l5 5" strokeLinecap="round" />
      </svg>
      <input
        ref={inputRef}
        value={text}
        onChange={(e) => change(e.target.value)}
        placeholder="Search statutes, keywords or describe a situation."
        className="search-input h-12 grow bg-transparent text-[17px] outline-none"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label="Search statutes, keywords or describe a situation."
        onFocus={() => {
          // iOS zooms a field under 16px and can leave the page scrolled
          // sideways; put it back once the keyboard settles.
          window.setTimeout(() => window.scrollTo(0, window.scrollY), 250)
          window.setTimeout(() => window.scrollTo(0, window.scrollY), 500)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.preventDefault()
            if (textRef.current) {
              committedRef.current = ''
              change('')
            } else {
              e.currentTarget.blur()
            }
            return
          }
          if (e.key === 'Enter' || e.key === 'Go') e.currentTarget.blur()
        }}
      />
      {text && (
        <button
          type="button"
          onClick={() => inputRef.current?.blur()}
          aria-label="Hide keyboard"
          className="grid h-8 w-8 place-items-center rounded-full bg-blue-600 text-white"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current stroke-2" aria-hidden="true">
            <path d="M5 12h13M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      {text && (
        <button type="button" onClick={clear} aria-label="Clear" className="text-slate-400">
          <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M9 9l6 6M15 9l-6 6" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  )
}
