'use client'

export function WelcomeDialog({
  onDismiss,
  onOpenSettings,
}: {
  onDismiss: () => void
  onOpenSettings: () => void
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcomeTitle"
        className="max-h-[86dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-300">Welcome</p>
        <h2 id="welcomeTitle" className="mt-1 text-2xl font-extrabold tracking-tight">
          KSA Lookup
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
          Kansas law reference for the field. Works offline from your Home Screen, with your saved citations and local sheet
          stored on this device.
        </p>

        <ul className="mt-4 space-y-2.5 text-sm text-slate-300">
          <li className="rounded-xl border border-slate-800 bg-slate-800/60 p-3">
            <span className="font-semibold text-slate-100">Search official law</span>
            <br />
            Look up K.S.A. statutes, the local offense sheet, K.A.R. agency regulations and KDWP regulation summaries by
            keyword, description or citation.
          </li>
          <li className="rounded-xl border border-slate-800 bg-slate-800/60 p-3">
            <span className="font-semibold text-slate-100">Know what you are reading</span>
            <br />
            Administrative regulations and KDWP summaries are labeled as legal references — not offenses. Verify the current
            official text and local department policy before enforcement.
          </li>
          <li className="rounded-xl border border-slate-800 bg-slate-800/60 p-3">
            <span className="font-semibold text-slate-100">Department profile</span>
            <br />
            Court cost, school-zone add, speeding bands and ordinances come from the active department profile. Atchison PD is
            included by default; import or export a profile in Settings.
          </li>
          <li className="rounded-xl border border-slate-800 bg-slate-800/60 p-3">
            <span className="font-semibold text-slate-100">Private and offline</span>
            <br />
            Citations, drafts and settings stay on this device. No account, cloud sync or AI service is used.
          </li>
        </ul>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onDismiss}
            className="flex-1 rounded-xl border border-blue-500 bg-blue-600 py-3 text-sm font-semibold text-white"
          >
            Get Started
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-800 py-3 text-sm font-semibold text-slate-100"
          >
            Department Settings
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] text-slate-500">You can reopen this welcome message from Settings.</p>
      </div>
    </div>
  )
}
