'use client'

import { useEffect, useState } from 'react'
import { useLegal } from './legal-provider'
import { LegalDocumentModal, type LegalViewerDocument } from './legal-viewer'
import { effectiveDateLabel } from '../lib/legal'

const CORE_NOTICE = 'CopHub is an independent legal reference and professional productivity tool. It is not an official government publication, legal advice service, or CJIS-approved records system. Always verify applicable laws and agency requirements before taking official action.'
const ACCEPT_WORDING = 'I agree to the Terms of Service and Acceptable Use Policy, acknowledge the Legal Accuracy Disclaimer, and confirm that I have been provided access to the Privacy Policy.'

export function LegalAcceptanceGate({
  recordsMode, onOpenRecords, onExitRecordsMode,
}: {
  recordsMode: boolean
  onOpenRecords: () => void
  onExitRecordsMode: () => void
}) {
  const { readyForGate, docs, missingCore, missingCoreIncludingPending, acceptDocuments, pending, syncError } = useLegal()
  const [checked, setChecked] = useState(false)
  const [declined, setDeclined] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [viewDoc, setViewDoc] = useState<LegalViewerDocument | null>(null)

  useEffect(() => {
    const onResume = () => { setDeclined(false); onExitRecordsMode() }
    window.addEventListener('cophub-legal-resume-gate', onResume)
    return () => window.removeEventListener('cophub-legal-resume-gate', onResume)
  }, [onExitRecordsMode])

  // If updated documents arrive, require a fresh unchecked affirmation.
  useEffect(() => { setChecked(false); setError('') }, [missingCoreIncludingPending.map((d) => `${d.document_key}@${d.version}:${d.content_hash}`).join('|')])

  if (!readyForGate || !docs.length || missingCoreIncludingPending.length === 0 || recordsMode) return null

  async function continueWithAcceptance() {
    if (!checked || busy) return
    setBusy(true); setError('')
    const result = await acceptDocuments(missingCoreIncludingPending.length ? missingCore : [])
    setBusy(false)
    if (!result.ok) {
      setError(result.error || 'Could not record acceptance. Review the documents and try again.')
      setChecked(false)
      return
    }
    setChecked(false); setDeclined(false)
  }

  if (declined) {
    return (
      <div className="legal-gate-backdrop" role="dialog" aria-modal="true" aria-labelledby="legalDeclinedTitle" data-legal-declined>
        <div className="legal-gate-card">
          <p className="legal-gate-kicker">CopHub LLC · Legal</p>
          <h2 id="legalDeclinedTitle" className="legal-gate-title">Agreement acceptance required</h2>
          <p className="legal-gate-text">You declined the required agreements. Ordinary CopHub use is paused until you accept the currently effective Terms of Service and Acceptable Use Policy and acknowledge the Legal Accuracy Disclaimer and Privacy Policy notice.</p>
          <p className="legal-gate-note">Your existing settings, citations, Court Calendar appointments, department profiles and other records were <b>not deleted</b>. You may still access and export your existing local records.</p>
          <div className="legal-gate-actions">
            <button type="button" className="legal-gate-primary" onClick={() => setDeclined(false)} data-legal-gate-review>Review and accept</button>
            <button type="button" className="legal-gate-secondary" onClick={onOpenRecords} data-legal-gate-records>View or export existing records</button>
          </div>
        </div>
      </div>
    )
  }

  const coreDocs = docs.filter((d) => d.required_contexts.includes('core') && d.requires_acceptance)
  const anyPending = pending.length > 0

  return (
    <div className="legal-gate-backdrop" role="dialog" aria-modal="true" aria-labelledby="legalGateTitle" data-legal-acceptance-gate>
      <div className="legal-gate-card">
        <p className="legal-gate-kicker">CopHub LLC · Legal &amp; Privacy</p>
        <h2 id="legalGateTitle" className="legal-gate-title">Before you continue</h2>
        <p className="legal-gate-text" data-legal-gate-notice>{CORE_NOTICE}</p>

        <div className="legal-gate-docs" aria-label="Complete legal documents">
          {coreDocs.map((d) => {
            const isPrivacy = d.document_key === 'privacy_policy'
            return (
              <button key={d.document_key} type="button" className="legal-gate-doc" onClick={() => setViewDoc(d)} data-legal-gate-link={d.document_key}>
                <span className="min-w-0 grow">
                  <span className="legal-gate-doc-title">{d.short_title}</span>
                  <span className="legal-gate-doc-meta">Version {d.version} · Effective {effectiveDateLabel(d.effective_date)}</span>
                </span>
                {isPrivacy && <span className="legal-gate-privacy-tag">Privacy Policy</span>}
                <span className="legal-gate-open">Read</span>
              </button>
            )
          })}
        </div>
        <p className="legal-gate-note">Every applicable complete document is available above before you accept. Opening a document does not submit acceptance.</p>

        <label className="legal-gate-check" htmlFor="legal-gate-acceptance">
          <input
            id="legal-gate-acceptance"
            type="checkbox"
            checked={checked}
            onChange={(e) => { setChecked(e.target.checked); setError('') }}
            data-legal-gate-checkbox
          />
          <span>{ACCEPT_WORDING}</span>
        </label>
        <p className="legal-gate-note">Acknowledging that you were provided access to the Privacy Policy is not blanket consent to unrelated personal data processing. No account is required to accept or use anonymous Free lookup.</p>
        {syncError && <p className="legal-gate-error" role="status">{syncError}</p>}
        {error && <p className="legal-gate-error" role="alert" data-legal-gate-error>{error}</p>}
        {!error && anyPending && missingCore.length === 0 && <p className="legal-gate-error" role="status">Offline acceptance is saved on this device and pending server verification.</p>}
        <div className="legal-gate-actions">
          <button type="button" disabled={!checked || busy || missingCore.length === 0} onClick={() => void continueWithAcceptance()} className="legal-gate-primary" data-legal-gate-accept>
            {busy ? 'Saving…' : missingCore.length === 0 ? 'Acceptance pending sync' : 'Continue'}
          </button>
          <button type="button" disabled={busy} onClick={() => { setDeclined(true); setChecked(false); setError('') }} className="legal-gate-secondary" data-legal-gate-decline>Decline</button>
        </div>
        <p className="legal-gate-foot">Continuing does not create an account, does not grant Pro access, and does not change invitations or membership entitlements.</p>
      </div>
      <LegalDocumentModal doc={viewDoc} onClose={() => setViewDoc(null)} />
    </div>
  )
}

/** Compact global status shown only when an authenticated offline acceptance is queued or sync failed. */
export function LegalSyncBanner() {
  const { pending, syncError, syncingPending, session, syncPending } = useLegal()
  if (!session || (!pending.length && !syncError)) return null
  return (
    <div role="status" className="legal-sync-banner" data-legal-sync-banner>
      <span className="min-w-0 grow">
        {syncError || (pending.length ? `${pending.length} legal acceptance${pending.length === 1 ? '' : 's'} saved offline and pending server verification.` : '')}
      </span>
      {pending.length > 0 && <button type="button" disabled={syncingPending} onClick={() => void syncPending()} className="legal-sync-btn">{syncingPending ? 'Syncing…' : 'Sync now'}</button>}
    </div>
  )
}
