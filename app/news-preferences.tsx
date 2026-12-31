'use client'

import { NEWS_PREFERENCE_CATEGORIES, defaultNewsPreferences, type NewsCategoryKey, type NewsPreferences } from '../lib/news-preferences'

function Switch({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onChange} className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${checked ? 'bg-[#34c759]' : 'bg-slate-600'}`}>
      <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px]' : 'translate-x-[2px]'}`} />
    </button>
  )
}

export function NewsPreferencesSettings({ prefs, onChange, onBack }: { prefs: NewsPreferences; onChange: (prefs: NewsPreferences) => void; onBack: () => void }) {
  function update(patch: Partial<NewsPreferences>) {
    onChange({ ...prefs, ...patch, updatedAt: new Date().toISOString() })
  }
  function toggleCategory(key: NewsCategoryKey) {
    update({ categories: { ...prefs.categories, [key]: !prefs.categories[key] } })
  }
  return (
    <div className="mx-auto min-h-dvh max-w-2xl px-4 pt-[calc(env(safe-area-inset-top)+14px)] pb-[calc(env(safe-area-inset-bottom)+28px)]" data-news-preferences="open">
      <header className="mb-4 flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to Settings" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-700 bg-slate-900/70">
          <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-slate-300 stroke-2"><path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <div>
          <h1 className="text-[22px] font-bold leading-tight text-slate-50">News Preferences</h1>
          <p className="text-[13px] text-slate-400">Choose which legislative and regulatory updates you see</p>
        </div>
      </header>

      <section className="rounded-[26px] border border-slate-700/80 bg-slate-900/80 p-4 shadow-xl">
        <div className="divide-y divide-slate-800/80">
          <div className="flex items-start justify-between gap-3 py-3">
            <div>
              <p className="text-[15px] font-semibold text-slate-100">All News override</p>
              <p className="mt-0.5 text-[12px] leading-snug text-slate-400">Show all statewide legislative and regulatory updates, even categories you disable below. Statewide updates are never deleted.</p>
            </div>
            <Switch checked={prefs.allNews} onChange={() => update({ allNews: !prefs.allNews })} label="All News override" />
          </div>
          <div className="flex items-start justify-between gap-3 py-3">
            <div>
              <p className="text-[15px] font-semibold text-slate-100">All Legislative News</p>
              <p className="mt-0.5 text-[12px] leading-snug text-slate-400">Kansas Legislature bill introductions, committee action, passage, governor actions, vetoes and failed measures. Proposed bills are always labeled not law.</p>
            </div>
            <Switch checked={prefs.allLegislativeNews} onChange={() => update({ allLegislativeNews: !prefs.allLegislativeNews })} label="All Legislative News" />
          </div>
          <div className="flex items-start justify-between gap-3 py-3">
            <div>
              <p className="text-[15px] font-semibold text-slate-100">My Legal Categories</p>
              <p className="mt-0.5 text-[12px] leading-snug text-slate-400">Prioritize News affecting your enabled KSA chapters and KAR agencies by default. Independent from your Legal Database search preferences.</p>
            </div>
            <Switch checked={prefs.myLegalCategories} onChange={() => update({ myLegalCategories: !prefs.myLegalCategories })} label="My Legal Categories" />
          </div>
          {NEWS_PREFERENCE_CATEGORIES.map((c) => (
            <div key={c.key} className="flex items-start justify-between gap-3 py-3">
              <div>
                <p className="text-[15px] font-semibold text-slate-100">{c.label}</p>
                <p className="mt-0.5 text-[12px] leading-snug text-slate-400">{c.description}</p>
              </div>
              <Switch checked={prefs.categories[c.key]} onChange={() => toggleCategory(c.key)} label={c.label} />
            </div>
          ))}
        </div>
        <button type="button" onClick={() => onChange(defaultNewsPreferences())} className="mt-3 min-h-10 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-200">Reset News Preferences</button>
        <p className="mt-3 text-[11px] leading-snug text-slate-500">
          In-app News badges and unread indicators work while using the app; background push notifications are not implemented. Proposed legislation is labeled proposed and is never treated as enforceable law. Where an official legislative or regulatory source is unavailable, existing verified items are preserved and marked with their last verification date.
        </p>
      </section>
    </div>
  )
}
