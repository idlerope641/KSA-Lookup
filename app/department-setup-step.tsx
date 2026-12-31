'use client'

import { BRAND } from '../lib/branding'

type DepartmentSetupStepProps = {
  onSetUp: () => void
  onImport: () => void
  onSkip: () => void
}

const STEPS: Array<{ n: string; title: string; description: string }> = [
  { n: '1', title: 'Enter your department name', description: 'Identify your agency.' },
  { n: '2', title: 'Enter court costs', description: "Manually enter your department's court costs." },
  { n: '3', title: 'Add your fine schedule', description: 'Take a photo, select an existing photo or upload a document.' },
]

/** Shared Configure Your Department step used inside Welcome and the one-time prompt. */
export function DepartmentSetupStep({ onSetUp, onImport, onSkip }: DepartmentSetupStepProps) {
  return (
    <div data-department-setup-step>
      <p className="px-1 text-[16px] font-medium leading-snug text-slate-400">Welcome to {BRAND.productName}</p>

      <div className="mt-4 flex flex-col items-center text-center">
        <svg viewBox="0 0 48 48" aria-hidden="true" className="h-12 w-12 fill-none stroke-blue-500 stroke-[2.6]" data-department-setup-icon>
          <path d="M9 40V10.5A1.5 1.5 0 0 1 10.5 9h13A1.5 1.5 0 0 1 25 10.5V40" strokeLinejoin="round" />
          <path d="M25 21h12.5A1.5 1.5 0 0 1 39 22.5V40M6 40h36M15 17h4M15 24h4M15 31h4M31 28h2M31 34h2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <h2 id="departmentSetupTitle" className="mt-3 text-[26px] font-extrabold leading-tight tracking-tight text-slate-50 sm:text-[28px]">Configure Your Department</h2>
        <p className="mx-auto mt-3 max-w-[420px] text-[16px] leading-relaxed text-slate-400 sm:text-[17px]">
          Add your department&apos;s fine schedule and court costs to see accurate local fine amounts when looking up violations.
        </p>
      </div>

      <div className="mt-5 border-t border-slate-700/80 pt-4">
        <ol className="space-y-4">
          {STEPS.map((step) => (
            <li key={step.n} className="flex items-start gap-4">
              <span className="dept-step-number mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full text-[18px] font-bold" aria-hidden="true">{step.n}</span>
              <span className="min-w-0">
                <span className="block text-[18px] font-bold leading-snug text-slate-50 sm:text-[20px]">{step.title}</span>
                <span className="mt-0.5 block text-[15px] leading-snug text-slate-400 sm:text-[16px]">{step.description}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="mt-6 flex flex-col gap-3">
          <button
            type="button"
            onClick={onSetUp}
            className="min-h-[60px] w-full rounded-[18px] border border-blue-500 bg-blue-600 px-3 py-3 text-[18px] font-semibold text-white shadow-sm transition active:scale-[0.99] sm:text-[19px]"
          >
            Set Up My Department
          </button>
          <button
            type="button"
            onClick={onImport}
            className="dept-setup-secondary min-h-[60px] w-full rounded-[18px] border px-3 py-3 text-[17px] font-semibold leading-tight transition active:scale-[0.99] sm:text-[19px]"
          >
            Import Existing Department Profile
          </button>
          <button
            type="button"
            onClick={onSkip}
            className="min-h-12 w-full rounded-xl px-4 py-2.5 text-[17px] font-medium text-slate-400 sm:text-[18px]"
          >
            Skip for Now
          </button>
        </div>
        <p className="mt-2 text-center text-[13px] leading-snug text-slate-500 sm:text-[14px]">You can configure your department anytime in Settings.</p>
      </div>
    </div>
  )
}

/** Standalone modal version for existing users / one-time prompt outside Welcome. */
export function DepartmentSetupDialog({ onSetUp, onImport, onSkip }: DepartmentSetupStepProps) {
  return (
    <div className="fixed inset-0 z-[72] flex items-center justify-center bg-black/70 p-4 pt-[calc(env(safe-area-inset-top)+16px)] pb-[calc(env(safe-area-inset-bottom)+16px)]">
      <div role="dialog" aria-modal="true" aria-labelledby="departmentSetupTitle" className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-[30px] border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <DepartmentSetupStep onSetUp={onSetUp} onImport={onImport} onSkip={onSkip} />
      </div>
    </div>
  )
}
