'use client'

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { search, keyOf, offenses } from '../lib/search'
import { COURT_COST, FILTERS, SCHOOL_ZONE_ADD, SPEEDING, type Filter, type Offense, type Tab } from '../lib/types'

const FAV_KEY = 'kslaw.favourites'
const TYPE_LABEL: Record<string, { text: string; cls: string }> = {
  I: { text: 'Infraction', cls: 'border-amber-500/40 bg-amber-500/10 text-amber-300' },
  M: { text: 'Misdemeanour', cls: 'border-red-500/40 bg-red-500/10 text-red-300' },
  'M/F': { text: 'Misdemeanour / Felony', cls: 'border-red-500/50 bg-red-500/15 text-red-200' },
  F: { text: 'Felony', cls: 'border-red-500/60 bg-red-500/20 text-red-200' },
}

export default function Page() {
  const [tab, setTab] = useState<Tab>('lookup')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const [favs, setFavs] = useState<string[]>([])
  const [aiOpen, setAiOpen] = useState(false)
  const [aiQ, setAiQ] = useState('')
  const [aiAnswer, setAiAnswer] = useState('')
  const [aiBusy, setAiBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      setFavs(JSON.parse(localStorage.getItem(FAV_KEY) ?? '[]'))
    } catch {}
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})

    // A new build must arrive by itself: compare the stamp on every resume and
    // reload once when it moved.
    const checkFresh = async () => {
      try {
        const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        if (!res.ok) return
        const { v } = await res.json()
        const seen = localStorage.getItem('ksa.seen')
        localStorage.setItem('ksa.seen', v)
        if (!seen || seen === v) return
        const reg = await navigator.serviceWorker.getRegistration()
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' })
          navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
          return
        }
        location.reload()
      } catch {
        /* offline */
      }
    }
    void checkFresh()
    const onVisible = () => {
      if (!document.hidden) void checkFresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const toggleFav = (k: string) => {
    const next = favs.includes(k) ? favs.filter((x) => x !== k) : [...favs, k]
    setFavs(next)
    localStorage.setItem(FAV_KEY, JSON.stringify(next))
  }

  const results = useMemo(
    () => (filter === 'Speeding' ? [] : search(q, filter, favs)),
    [q, filter, favs],
  )

  async function ask() {
    if (!aiQ.trim() || aiBusy) return
    setAiBusy(true)
    setAiAnswer('')
    const context = results.slice(0, 5)
    const lines = context
      .map((o) => `- ${o.ksa_code ? `K.S.A. ${o.ksa_code}` : ''}${o.city_section ? ` / Ord. ${o.city_ordinance?.replace('Ord. ', '')} §${o.city_section}` : ''} — ${o.title} (${o.fine}, ${o.offense_type})`)
      .join('\n')
    try {
      const res = await fetch('https://api.venice.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.NEXT_PUBLIC_VENICE_API_KEY ?? ''}`,
        },
        body: JSON.stringify({
          model: 'deepseek-v4-1-flash-uncensored',
          messages: [
            {
              role: 'system',
              content:
                'You are an Atchison PD field reference. Answer only from the supplied entries and say so when they do not cover it. Be brief and operational.',
            },
            { role: 'user', content: `Entries:\n${lines || '(none)'}\n\nQuestion: ${aiQ}` },
          ],
          max_tokens: 400,
        }),
      })
      const json = await res.json()
      setAiAnswer(json?.choices?.[0]?.message?.content ?? 'No answer.')
    } catch {
      setAiAnswer('Could not reach Venice. Check signal or your key.')
    } finally {
      setAiBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-28">
      <header className="mb-3 flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
          KSA Lookup
        </p>
        <span className="text-[11px] text-slate-500">{offenses.length} entries</span>
      </header>

      <div className="mb-3 flex rounded-xl bg-slate-800/60 p-1">
        {(['lookup', 'sheet'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 rounded-lg py-2 text-sm font-semibold ${tab === t ? 'bg-slate-700 text-white' : 'text-slate-400'}`}
          >
            {t === 'lookup' ? 'Lookup' : 'Cheat sheet'}
          </button>
        ))}
      </div>

      <div hidden={tab !== 'lookup'}>
        <>
          <div className="mb-3 flex items-center gap-2 rounded-2xl border border-slate-700 bg-slate-900/80 px-3">
            <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 fill-none stroke-slate-400 stroke-2">
              <circle cx="10.5" cy="10.5" r="7" />
              <path d="M16 16l5 5" strokeLinecap="round" />
            </svg>
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Statute, ordinance, street term…"
              className="h-12 grow bg-transparent text-[15px] outline-none placeholder:text-slate-500"
            />
            {q && (
              <button onClick={() => setQ('')} aria-label="Clear" className="text-slate-400">
                <svg viewBox="0 0 24 24" className="h-5 w-5 fill-none stroke-current stroke-2">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M9 9l6 6M15 9l-6 6" strokeLinecap="round" />
                </svg>
              </button>
            )}
          </div>

          <div className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
            {FILTERS.map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                  filter === f
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : 'border-slate-700 bg-slate-900 text-slate-300'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {filter === 'Speeding' ? (
            <Speeding />
          ) : (
            <ul className="space-y-3">
              {results.map((o) => (
                <Card key={keyOf(o)} o={o} fav={favs.includes(keyOf(o))} onFav={() => toggleFav(keyOf(o))} />
              ))}
              {!results.length && (
                <li className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">
                  Nothing matched “{q}”. Try a street term, a statute number, or a section.
                </li>
              )}
            </ul>
          )}
        </>
      </div>

      <div hidden={tab !== 'sheet'}>
        <CheatSheet />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl px-4 pb-[calc(env(safe-area-inset-bottom)+10px)]">
        <div className="rounded-2xl border border-slate-700 bg-slate-900/95 backdrop-blur">
          {aiOpen && (
            <div className="border-b border-slate-800 p-3">
              <textarea
                value={aiQ}
                onChange={(e) => setAiQ(e.target.value)}
                rows={2}
                placeholder="Scenario question…"
                className="w-full resize-none rounded-lg bg-slate-800 p-2 text-sm outline-none"
              />
              <div className="mt-2 flex items-center gap-2">
                <button
                  onClick={ask}
                  disabled={aiBusy}
                  className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold disabled:opacity-50"
                >
                  {aiBusy ? 'Asking…' : 'Ask'}
                </button>
                <span className="text-[11px] text-slate-500">Grounded in the matches above</span>
              </div>
              {aiAnswer && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{aiAnswer}</p>}
            </div>
          )}
          <button
            onClick={() => setAiOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-slate-300"
          >
            Ask AI (Venice) — scenario check
            <span className="text-blue-400">✦</span>
          </button>
        </div>
      </div>
    </div>
  )
}

const Card = memo(function Card({ o, fav, onFav }: { o: Offense; fav: boolean; onFav: () => void }) {
  const type = TYPE_LABEL[o.offense_type]
  return (
    <li className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
      <div className="mb-2 flex items-start gap-2">
        <div className="flex grow flex-wrap gap-1.5">
          {o.ksa_code && (
            <span className="rounded-full border border-blue-500/50 bg-blue-600/20 px-2 py-0.5 font-mono text-[11px] text-blue-200">
              K.S.A. {o.ksa_code}
            </span>
          )}
          {o.city_section && (
            <span className="rounded-full border border-amber-500/50 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-200">
              {o.city_ordinance} §{o.city_section}
            </span>
          )}
        </div>
        <button onClick={onFav} aria-label="Favourite" className="text-lg leading-none">
          <span className={fav ? 'text-amber-400' : 'text-slate-600'}>{fav ? '★' : '☆'}</span>
        </button>
      </div>

      <h2 className="text-[17px] font-bold leading-snug">{o.title}</h2>

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className={`rounded-full border px-2 py-0.5 font-semibold ${type.cls}`}>{type.text}</span>
        <span className="rounded-full border border-slate-600 bg-slate-800 px-2 py-0.5 font-mono text-white">
          Fine {o.fine}
        </span>
        <span className="text-slate-500">+ court {o.court_cost}</span>
      </div>

      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Required elements</p>
      <ul className="mt-1 list-disc pl-4 text-sm text-slate-300">
        {o.elements.map((el) => (
          <li key={el}>{el}</li>
        ))}
      </ul>

      {o.quick_notes && (
        <div className="mt-2 rounded-xl bg-slate-800/70 p-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Quick notes</p>
          <p className="text-sm text-slate-300">{o.quick_notes}</p>
        </div>
      )}

      {!!o.aliases.length && (
        <p className="mt-2 text-[11px] text-slate-500">Also: {o.aliases.join(' · ')}</p>
      )}
    </li>
  )
})

function Speeding() {
  const [zone, setZone] = useState(false)
  const [over, setOver] = useState('')

  const mph = Number(over)
  const band =
    !mph || mph < 6
      ? null
      : SPEEDING.find((s, i) => {
          const lo = [6, 11, 16, 21, 26, 31, 36, 41][i]
          const hi = [10, 15, 20, 25, 30, 35, 40, 999][i]
          return mph >= lo && mph <= hi
        }) ?? null
  const base = band && band.fine !== 'M/A' ? Number(band.fine.replace(/[$,]/g, '')) : null
  const total = base === null ? null : base + (zone ? SCHOOL_ZONE_ADD : 0) + COURT_COST

  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <p className="text-sm text-slate-300">
          Speeding fines by band. Court cost is a flat ${COURT_COST.toFixed(2)} and is added to the total.
        </p>
        <label className="mt-3 flex items-center justify-between rounded-xl bg-slate-800 px-3 py-2 text-sm font-semibold">
          School zone (+${SCHOOL_ZONE_ADD}.00)
          <input type="checkbox" checked={zone} onChange={(e) => setZone(e.target.checked)} className="h-5 w-5" />
        </label>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          How many mph over
        </label>
        <input
          value={over}
          onChange={(e) => setOver(e.target.value.replace(/\D/g, '').slice(0, 3))}
          inputMode="numeric"
          placeholder="e.g. 17"
          className="mt-1 w-full rounded-xl bg-slate-800 px-3 py-2 font-mono text-lg outline-none"
        />
        <p className="mt-2 text-sm">
          {band ? (
            <>
              <span className="text-slate-400">{band.band}: </span>
              <span className="font-mono">{band.fine}</span>
              <span className="text-slate-400"> → total </span>
              <span className="font-mono text-white">{total === null ? 'M/A' : `$${total.toFixed(2)}`}</span>
            </>
          ) : (
            <span className="text-slate-500">Enter a number over the limit.</span>
          )}
        </p>
      </div>

      <table className="w-full overflow-hidden rounded-2xl border border-slate-800 text-sm">
        <tbody>
          {SPEEDING.map((s) => {
            const numeric = s.fine === 'M/A' ? null : Number(s.fine.replace(/[$,]/g, ''))
            const total = numeric === null ? null : numeric + (zone ? SCHOOL_ZONE_ADD : 0) + COURT_COST
            return (
              <tr key={s.band} className="border-b border-slate-800 last:border-0">
                <td className="p-3 text-slate-300">{s.band}</td>
                <td className="p-3 text-right font-mono text-slate-200">{s.fine}</td>
                <td className="p-3 text-right font-mono text-slate-400">
                  {total === null ? 'M/A' : `$${total.toFixed(2)}`}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="text-[11px] text-slate-500">
        Middle column is the fine, right is fine, school-zone add and court cost together.
      </p>
    </div>
  )
}

function CheatSheet() {
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Atchison PD</p>
        <p className="mt-1 text-2xl font-bold">${COURT_COST.toFixed(2)}</p>
        <p className="text-sm text-slate-400">Court cost applied to every fine on this sheet.</p>
      </div>
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-sm text-slate-300">
        <p className="font-semibold">Ordinances in force</p>
        <p className="mt-1 text-slate-400">Ord. 6667 — traffic. Ord. 6666 — criminal.</p>
        <p className="mt-2 text-slate-400">
          Mandatory appearance offences (M/A) cannot be fined on the spot; the speeding table and the
          calculator under the Speeding pill cover the bands.
        </p>
      </div>
    </div>
  )
}
