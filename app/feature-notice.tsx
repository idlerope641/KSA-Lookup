'use client'

import { useEffect, useState } from 'react'
import { useLegal } from './legal-provider'
import { LegalDocumentModal, type LegalViewerDocument } from './legal-viewer'
import { copyText } from '../lib/share-app'

export const NOTICE_KEYS = {
  citations: 'ksa.notice.citations.v1',
  calendar: 'ksa.notice.calendar.v1',
  department: 'ksa.notice.department.v1',
}

export const CITATION_WARNING = 'CopHub is not an approved official records system or represented as CJIS compliant. Only enter information authorized by your agency. Protect your device and maintain appropriate backups.'
export const CALENDAR_WARNING = 'Court Calendar is an organizational tool, not an official court scheduling system. Independently verify court dates, subpoenas, locations, and reminders.'
export const DEPARTMENT_WARNING = 'Department-specific fines, court costs, ordinances, and scheduling information may be user-supplied. Verify accuracy with your agency or court before use.'
export const EXPORT_WARNING = 'Exported information leaves CopHub local storage and may become subject to the receiving application’s security and privacy practices. Verify exported records do not contain confidential or restricted information before sharing. CopHub does not silently transmit backup files to CopHub infrastructure.'

function useActivePolicy(policyKey: string) {
  const { docs } = useLegal()
  return docs.find((d) => d.document_key === policyKey) || null
}

export function PolicyLinkButton({ policyKey = 'acceptable_use_policy', label, className = '' }: { policyKey?: string; label?: string; className?: string }) {
  const doc = useActivePolicy(policyKey)
  const [view, setView] = useState<LegalViewerDocument | null>(null)
  if (!doc) return <span className={`legal-policy-pending ${className}`} data-policy-unpublished={policyKey}>Full policy will be linked here when approved and published.</span>
  const text = label || doc.short_title
  return (
    <>
      <button type="button" onClick={() => setView(doc)} className={`legal-policy-link ${className}`} data-policy-link={policyKey}>{text}</button>
      <LegalDocumentModal doc={view} onClose={() => setView(null)} />
    </>
  )
}

/** Compact notice shown once on first access; dismissal is local to this device/environment. */
export function FirstUseNotice({
  storageKey, title, message, policyKey = 'acceptable_use_policy', dataKind,
}: {
  storageKey: string
  title: string
  message: string
  policyKey?: string
  dataKind: string
}) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    try { setVisible(localStorage.getItem(storageKey) !== 'dismissed') } catch { setVisible(true) }
  }, [storageKey])
  if (!visible) return null
  function dismiss() {
    try { localStorage.setItem(storageKey, 'dismissed') } catch {}
    setVisible(false)
  }
  return (
    <aside role="note" className="legal-feature-notice" data-first-use-notice={dataKind}>
      <div className="min-w-0 grow">
        <p className="legal-feature-notice-title">{title}</p>
        <p className="legal-feature-notice-text">{message}</p>
        <div className="legal-feature-notice-links">
          <PolicyLinkButton policyKey={policyKey} />
          <span aria-hidden="true"> · </span>
          <a href="mailto:support@cophub.app?subject=CopHub%20Legal%20Question" className="legal-policy-link">Contact Support</a>
        </div>
      </div>
      <button type="button" onClick={dismiss} className="legal-feature-dismiss" aria-label={`Dismiss ${title} notice`} data-first-use-dismiss={dataKind}>Dismiss</button>
    </aside>
  )
}

/** Unobtrusive permanent feature disclaimer. */
export function FeatureNote({ children, dataKind }: { children: React.ReactNode; dataKind: string }) {
  return <p className="legal-feature-note" role="note" data-feature-note={dataKind}>{children}</p>
}

/** Confidentiality notice for exports, sharing and backup restoration. */
export function ExportNotice({ children, dataKind }: { children?: React.ReactNode; dataKind: string }) {
  return (
    <div className="legal-export-notice" role="note" data-export-notice={dataKind}>
      <p><b>Before exporting or sharing:</b> {EXPORT_WARNING}</p>
      {children && <p className="mt-1">{children}</p>}
      <PolicyLinkButton policyKey="acceptable_use_policy" className="mt-1" />
    </div>
  )
}

/** Manual, user-reviewed support email for legal reference inaccuracies. Never attaches app/citation data. */
export function ReportInaccuracyButton({ reference = '', className = '' }: { reference?: string; className?: string }) {
  const [open, setOpen] = useState(false)
  const [publicReference, setPublicReference] = useState(reference)
  const [issue, setIssue] = useState('')
  const [source, setSource] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (open) { setPublicReference(reference); setIssue(''); setSource(''); setCopied(false) } }, [open, reference])
  const subject = 'CopHub Legal Accuracy Report'
  const body = [
    'CopHub Legal Accuracy Report',
    '',
    `Legal reference (public citation only): ${publicReference.trim() || '(enter public citation)'}`,
    `Issue: ${issue.trim() || '(describe the suspected inaccuracy in public legal reference information)'}`,
    `Official source consulted (optional): ${source.trim()}`,
    '',
    'I confirm this message contains only nonsensitive legal reference information and no case details, citation records, citizen information, passwords, authentication codes, or confidential law enforcement information.',
  ].join('\n')
  const href = `mailto:support@cophub.app?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`legal-report-link ${className}`} data-report-inaccuracy>{reference ? 'Report an Inaccuracy' : 'Report an Inaccuracy'}</button>
      {open && (
        <div className="legal-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false) }}>
          <section role="dialog" aria-modal="true" aria-labelledby="reportInaccuracyTitle" className="legal-report-card" data-report-inaccuracy-dialog>
            <div className="legal-modal-head">
              <div className="min-w-0">
                <p className="legal-modal-kicker">CopHub LLC · Legal accuracy</p>
                <h2 id="reportInaccuracyTitle" className="legal-modal-title">Report a legal reference inaccuracy</h2>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="legal-modal-close" aria-label="Close report inaccuracy form">Close</button>
            </div>
            <p className="legal-privacy-note">Nothing is sent automatically. This form only prepares an email for you to review in your email app. Do not include case details, citation records, citizen or personal information, confidential law enforcement information, passwords or authentication codes.</p>
            <label className="account-label" htmlFor="report-inaccuracy-reference">Public legal citation (optional)</label>
            <input id="report-inaccuracy-reference" value={publicReference} onChange={(e) => setPublicReference(e.target.value)} maxLength={160} className="account-input" placeholder="e.g., K.S.A. 21-5801 or K.A.R. 115-25-9" data-report-reference-input />
            <label className="account-label" htmlFor="report-inaccuracy-issue">What appears inaccurate? (public legal reference only)</label>
            <textarea id="report-inaccuracy-issue" value={issue} onChange={(e) => setIssue(e.target.value)} maxLength={1200} rows={3} className="account-input" placeholder="Describe the suspected error, effective date, citation, or classification." data-report-issue-input />
            <label className="account-label" htmlFor="report-inaccuracy-source">Official source consulted (optional URL, public)</label>
            <input id="report-inaccuracy-source" value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} className="account-input" placeholder="https://..." data-report-source-input />
            <div className="legal-privacy-actions">
              <a href={href} className="legal-gate-primary legal-privacy-btn" target="_blank" rel="noopener noreferrer" data-report-open-email>Open Email App for Review</a>
              <button type="button" className="legal-gate-secondary legal-privacy-btn" onClick={() => void copyText(body).then((ok) => setCopied(ok))} data-report-copy>Copy Email Details</button>
              <button type="button" className="legal-gate-secondary legal-privacy-btn" onClick={() => setOpen(false)}>Cancel</button>
            </div>
            {copied && <p role="status" className="legal-privacy-note">Email details copied. Paste into a new message to support@cophub.app after reviewing.</p>}
            <p className="legal-privacy-note">This action never automatically attaches citations, case details, citizen information, department profiles, calendar records, diagnostics or device data.</p>
          </section>
        </div>
      )}
    </>
  )
}

/** Concise lookup legal accuracy notice with complete-disclaimer link and manual inaccuracy report action. */
export function LookupAccuracyNotice({ reference = '', compact = false }: { reference?: string; compact?: boolean }) {
  return (
    <p className={`lookup-legal-notice ${compact ? 'compact' : ''}`} role="note" data-lookup-legal-notice>
      <span>Reference only. Verify current law and agency policy before enforcement. </span>
      <PolicyLinkButton policyKey="legal_accuracy_disclaimer" label="Legal Accuracy Disclaimer" />
      <span aria-hidden="true"> · </span>
      <ReportInaccuracyButton reference={reference} />
    </p>
  )
}
