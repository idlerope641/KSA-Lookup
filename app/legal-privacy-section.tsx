'use client'

import { useState } from 'react'
import { useLegal } from './legal-provider'
import { LegalDocumentModal, type LegalViewerDocument } from './legal-viewer'
import { acceptanceTypeLabel, acceptanceMatches, effectiveDateLabel, LEGAL_CORE_CONTEXT, LEGAL_DOCUMENT_KEYS } from '../lib/legal'

const FALLBACK_TITLES: Record<string, string> = {
  terms_of_service: 'Terms of Service',
  privacy_policy: 'Privacy Policy',
  legal_accuracy_disclaimer: 'Legal Accuracy Disclaimer',
  acceptable_use_policy: 'Acceptable Use Policy',
  subscription_refund_policy: 'Subscription & Refund Policy',
  private_beta_testing_agreement: 'Private Beta Testing Agreement',
}

export function LegalPrivacySection() {
  const { docs, docsSource, docsError, acceptances, pending, session, missingCore, hasAccepted, hasPendingFor, docsUpdatedAt } = useLegal()
  const [open, setOpen] = useState(false)
  const [viewDoc, setViewDoc] = useState<LegalViewerDocument | null>(null)
  const byKey = new Map(docs.map((d) => [d.document_key, d]))
  const activeCount = docs.length
  const coreRequired = docs.filter((d) => d.required_contexts.includes(LEGAL_CORE_CONTEXT) && d.requires_acceptance)
  const acceptedCount = coreRequired.filter((d) => !!hasAccepted(d)).length
  const pendingCount = pending.length

  return (
    <div data-legal-privacy-section>
      <button
        type="button"
        aria-label="Legal & Privacy"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left"
        data-legal-privacy-toggle
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 shrink-0 fill-none stroke-blue-400 stroke-[1.7]"><path d="M12 3 5 6v5c0 4.4 3 8.2 7 10 4-1.8 7-5.6 7-10V6l-7-3ZM9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span className="min-w-0 grow">
          <span className="block text-[16px] font-semibold text-slate-100">Legal &amp; Privacy</span>
          <span className="mt-0.5 block truncate text-[13px] text-slate-400">
            {activeCount > 0 ? `${activeCount} published document${activeCount === 1 ? '' : 's'} · ${acceptedCount}/${coreRequired.length} required accepted` : 'Terms, privacy, disclaimer, acceptable use, subscriptions and beta'}
          </span>
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`h-4 w-4 shrink-0 fill-none stroke-slate-500 stroke-2 transition-transform ${open ? 'rotate-90' : ''}`}><path d="m9 5 7 7-7 7" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div hidden={!open} className="settings-expanded-white settings-pad-sm legal-privacy-panel" data-legal-privacy-panel>
        <div className="legal-privacy-head">
          <p className="legal-privacy-title">CopHub LLC legal documents</p>
          <p className="legal-privacy-note">
            {activeCount === 0
              ? 'No legal agreement is currently published or effective. Owner-review and attorney-review drafts are not binding public agreements and are available only to authorized administrators.'
              : `Showing published, effective documents${docsUpdatedAt ? ` · checked ${effectiveDateLabel(docsUpdatedAt)}` : ''}.`}
          </p>
          {docsError && <p className="legal-privacy-warning" role="status">{docsError}</p>}
          {docsSource === 'cache' && <p className="legal-privacy-note">Published documents are available from the last verified on-device cache while offline.</p>}
        </div>

        {missingCore.length > 0 && activeCount > 0 && (
          <div className="legal-privacy-callout" role="status" data-legal-required-callout>
            <p><b>Required agreements need review.</b> {missingCore.length} required document{missingCore.length === 1 ? '' : 's'} must be accepted to continue ordinary use.</p>
            <button type="button" className="legal-gate-primary legal-privacy-btn" onClick={() => window.dispatchEvent(new Event('cophub-legal-resume-gate'))} data-legal-review-required>Review required agreements</button>
          </div>
        )}

        <ul className="legal-privacy-list" aria-label="Legal documents">
          {LEGAL_DOCUMENT_KEYS.map((key) => {
            const doc = byKey.get(key)
            const title = doc?.short_title || FALLBACK_TITLES[key]
            const isCore = !!doc && doc.required_contexts.includes(LEGAL_CORE_CONTEXT) && doc.requires_acceptance
            const accepted = doc ? hasAccepted(doc) : null
            const pendingEntry = doc ? hasPendingFor(doc) : null
            return (
              <li key={key} className="legal-privacy-doc" data-legal-doc-row={key}>
                <div className="min-w-0 grow">
                  <p className="legal-privacy-doc-title">{title}</p>
                  {doc ? (
                    <>
                      <p className="legal-privacy-doc-meta">Version {doc.version} · Effective {effectiveDateLabel(doc.effective_date)} · {acceptanceTypeLabel(doc.acceptance_type)}</p>
                      {isCore && (
                        <p className="legal-privacy-doc-status" data-legal-doc-status={accepted ? 'accepted' : pendingEntry ? 'pending' : 'required'}>
                          {accepted
                            ? `Accepted ${formatAccepted(accepted.accepted_at)} · ${accepted.origin === 'anonymous-local' ? 'saved locally on this device (not server-verified)' : accepted.origin === 'authenticated-cached' ? 'authenticated acceptance cached for offline viewing' : 'server-verified authenticated acceptance'}`
                            : pendingEntry
                              ? 'Saved offline — pending server verification when you reconnect'
                              : `Not yet accepted by this ${session ? 'account' : 'device'} (required)`}
                        </p>
                      )}
                      {!isCore && key === 'private_beta_testing_agreement' && <p className="legal-privacy-doc-meta">Available to invited private beta participants; separate acceptance is required before redeeming a beta invitation while this agreement is effective.</p>}
                      {key === 'subscription_refund_policy' && <p className="legal-privacy-doc-meta">Proposed policy for future paid subscriptions. No payment or recurring charge is active, and no checkout consent is collected here.</p>}
                    </>
                  ) : (
                    <p className="legal-privacy-doc-meta">Version 1.0 draft · Pending owner and attorney review · Not yet published or effective</p>
                  )}
                </div>
                {doc ? (
                  <button type="button" className="legal-doc-open-btn" onClick={() => setViewDoc(doc)} data-legal-doc-link={key}>Read</button>
                ) : (
                  <span className="legal-privacy-pill" data-legal-doc-pending={key}>Draft</span>
                )}
              </li>
            )
          })}
        </ul>

        <div className="legal-privacy-status" data-legal-acceptance-status data-legal-session={session ? 'authenticated' : 'anonymous'}>
          <p className="legal-privacy-title">Acceptance record status</p>
          {session ? (
            <p className="legal-privacy-note">Signed in as <b>{session.user.email || 'your account'}</b>. Authenticated acceptances are recorded server-side with server-generated timestamps; locally queued offline acceptances are clearly marked pending until synchronized.{pendingCount > 0 ? ` ${pendingCount} pending.` : ''}</p>
          ) : (
            <p className="legal-privacy-note">Anonymous Free use does not require an account. Anonymous acceptances are stored only on this device and are <b>not independently verified or tamperproof</b>. Creating an account later requires authenticated acceptance; anonymous local records are never uploaded or represented as server-verified.</p>
          )}
          {!!acceptances.length && (
            <p className="legal-privacy-note">Current records: {acceptances.map((a) => `${a.document_key} v${a.document_version}${a.server_verified ? '' : ' (local only)'}`).slice(0, 6).join(' · ')}</p>
          )}
        </div>

        <div className="legal-privacy-requests">
          <p className="legal-privacy-title">Privacy requests</p>
          <p className="legal-privacy-note">Request access to, correction of, or deletion of account information, or ask about membership/device records, by emailing <b>support@cophub.app</b>. CopHub may verify your identity before disclosing or deleting account data. Deleting server-side account information does not delete citations, calendar appointments, department profiles or exports stored only on your device.</p>
          <div className="legal-privacy-actions">
            <a className="legal-privacy-link-btn" href="mailto:support@cophub.app?subject=CopHub%20Privacy%20Request" data-privacy-request-link>Email Privacy Request</a>
            <a className="legal-privacy-link-btn" href="mailto:support@cophub.app?subject=CopHub%20Security%20Incident%20Report" data-security-report-link>Report Security Issue</a>
          </div>
          <p className="legal-privacy-note">Do not include confidential law enforcement information, citizen records, passwords, sign-in codes or restricted records in privacy or support emails.</p>
        </div>
      </div>
      <LegalDocumentModal doc={viewDoc} onClose={() => setViewDoc(null)} />
    </div>
  )
}

function formatAccepted(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
  } catch { return iso }
}
