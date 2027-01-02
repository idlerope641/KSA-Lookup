'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { PillRecord } from '../lib/pill/types'
import {
  PHOTO_DISCLAIMER, PHOTO_PRIVACY_NOTE, PHOTO_UNAVAILABLE,
} from '../lib/pill/photos-registry.mjs'
import { loadApprovedPhotosForRecord, recheckOpenPhotoPolicy, type PhotoResolveResult } from '../lib/pill/photos'

type PhotoState = 'idle' | 'loading-policy' | 'image-loading' | 'ready' | 'unavailable' | 'image-error'
const POLICY_POLL_MS = 4000
const IMAGE_TIMEOUT_MS = 15000

export function PillPhotoViewerButton({ record }: { record: PillRecord }) {
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<PhotoState>('idle')
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<PhotoResolveResult | null>(null)
  const [photoIndex, setPhotoIndex] = useState(0)
  const [viewIndex, setViewIndex] = useState(0)
  const [enlarged, setEnlarged] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const requestSeq = useRef(0)
  const modalRef = useRef<HTMLElement | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)
  const loadedKeyRef = useRef('')

  const selectedPhoto = result?.ok && result.photos.length ? result.photos[Math.min(photoIndex, result.photos.length - 1)] : null
  const views = selectedPhoto?.views ?? []
  const selectedView = views.length ? views[Math.min(viewIndex, views.length - 1)] : null
  const imageKey = selectedView ? `${selectedView.id}|${selectedView.url}|${retryNonce}` : ''

  const closeDialog = useCallback(() => {
    requestSeq.current++
    loadedKeyRef.current = ''
    setOpen(false)
    setState('idle')
    setMessage('')
    setResult(null)
    setEnlarged(false)
    setPhotoIndex(0)
    setViewIndex(0)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeDialog() }
    document.addEventListener('keydown', onKey)
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 30)
    return () => { document.removeEventListener('keydown', onKey); window.clearTimeout(focusTimer) }
  }, [open, closeDialog])

  async function openDialog() {
    const seq = ++requestSeq.current
    loadedKeyRef.current = ''
    setOpen(true)
    setState('loading-policy')
    setMessage('Checking photograph availability…')
    setResult(null)
    setPhotoIndex(0)
    setViewIndex(0)
    setEnlarged(false)
    try {
      const res = await loadApprovedPhotosForRecord(record)
      if (seq !== requestSeq.current) return
      setResult(res)
      if (res.ok) {
        setState('image-loading')
        setMessage('Loading medication photograph…')
        setRetryNonce((n) => n + 1)
      } else {
        setState('unavailable')
        setMessage(res.message || PHOTO_UNAVAILABLE)
      }
    } catch {
      if (seq !== requestSeq.current) return
      setState('unavailable')
      setMessage(PHOTO_UNAVAILABLE)
    }
  }

  // Image load timeout: slow/interrupted cellular connections end in a concise
  // unavailable state instead of an indefinite spinner.
  useEffect(() => {
    if (!open || state !== 'image-loading' || !imageKey) return
    const key = imageKey
    const timer = window.setTimeout(() => {
      if (loadedKeyRef.current !== key) {
        setState('image-error')
        setMessage(PHOTO_UNAVAILABLE)
      }
    }, IMAGE_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [open, state, imageKey])

  // Global/provider/photo kill switch re-check while a photograph is open.
  // Enforced on next request immediately and reflected here within ~4 seconds.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    const check = async () => {
      if (cancelled || !result?.ok) return
      const policy = await recheckOpenPhotoPolicy(record, result.catalog)
      if (cancelled) return
      if (policy === 'disabled') {
        requestSeq.current++
        loadedKeyRef.current = ''
        setResult(null)
        setState('unavailable')
        setMessage(PHOTO_UNAVAILABLE)
      }
    }
    const timer = window.setInterval(() => { void check() }, POLICY_POLL_MS)
    const onVisible = () => { if (!document.hidden) void check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { cancelled = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [open, result, record])

  // Re-arm when switching photo/view.
  useEffect(() => {
    if (!open || !selectedView) return
    loadedKeyRef.current = ''
    setState('image-loading')
    setMessage('Loading medication photograph…')
  }, [open, selectedPhoto?.id, selectedView?.id, selectedView?.url])

  function chooseView(idx: number) {
    if (idx === viewIndex) return
    loadedKeyRef.current = ''
    setViewIndex(idx)
  }
  function retryImage() {
    loadedKeyRef.current = ''
    setState('image-loading')
    setMessage('Loading medication photograph…')
    setRetryNonce((n) => n + 1)
  }

  const title = record.brandName || record.genericName || 'Unnamed medication'
  const subtitle = [record.genericName && record.brandName && record.genericName.toLowerCase() !== record.brandName.toLowerCase() ? record.genericName : null, record.strength, `NDC ${record.productNdc}`].filter(Boolean).join(' · ')

  return (
    <>
      <button
        type="button"
        className="pill-btn primary pill-photo-trigger"
        onClick={() => void openDialog()}
        aria-haspopup="dialog"
        data-view-pill-photograph
      >
        View Pill Photograph
      </button>

      {open && (
        <div
          className="pill-photo-overlay"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget) closeDialog() }}
        >
          <section
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pillPhotoDialogTitle"
            className={`pill-photo-modal${enlarged ? ' enlarged' : ''}`}
            data-pill-photo-dialog
            data-photo-state={state}
          >
            <div className="pill-photo-head">
              <div className="min-w-0">
                <p className="pill-photo-kicker">Online-only photograph</p>
                <h2 id="pillPhotoDialogTitle" className="pill-photo-title">{title}</h2>
                <p className="pill-photo-sub">{subtitle}</p>
              </div>
              <button ref={closeBtnRef} type="button" className="pill-photo-close" onClick={closeDialog} aria-label="Close photograph dialog">Close</button>
            </div>

            <div className="pill-photo-stage">
              {(state === 'loading-policy' || state === 'image-loading') && (
                <div className="pill-photo-loading" role="status" aria-live="polite" data-photo-loading>
                  <span className="pill-photo-spinner" aria-hidden="true" />
                  <p>{state === 'loading-policy' ? 'Checking photograph availability…' : 'Loading medication photograph…'}</p>
                </div>
              )}

              {selectedPhoto && selectedView && (state === 'image-loading' || state === 'ready') && (
                <div className={`pill-photo-frame${enlarged ? ' enlarged' : ''}`} data-photo-frame>
                  <img
                    key={imageKey}
                    src={selectedView.url}
                    alt={`${title} ${selectedView.label} — external photograph from ${selectedPhoto.providerName}`}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    width={selectedView.width || undefined}
                    height={selectedView.height || undefined}
                    data-photo-image
                    data-photo-src={selectedView.url}
                    onLoad={(e) => {
                      loadedKeyRef.current = imageKey
                      if (e.currentTarget.naturalWidth > 0) { setState('ready'); setMessage('') }
                      else { setState('image-error'); setMessage(PHOTO_UNAVAILABLE) }
                    }}
                    onError={() => { loadedKeyRef.current = ''; setState('image-error'); setMessage(PHOTO_UNAVAILABLE) }}
                  />
                </div>
              )}

              {state === 'unavailable' && (
                <div className="pill-photo-unavailable" role="status" data-photo-unavailable>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="m5 16 4-4 3 3 2-2 5 5M8.5 9.5h.01" /></svg>
                  <h3>Photograph unavailable</h3>
                  <p>{message || PHOTO_UNAVAILABLE}</p>
                  {result?.reason === 'offline' && <p className="pill-photo-unavailable-note">Reconnect to the internet and select View Pill Photograph again.</p>}
                </div>
              )}

              {state === 'image-error' && (
                <div className="pill-photo-unavailable" role="status" data-photo-unavailable>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="m5 16 4-4 3 3 2-2 5 5M8.5 9.5h.01" /></svg>
                  <h3>Photograph unavailable</h3>
                  <p>{message || PHOTO_UNAVAILABLE}</p>
                  <button type="button" className="pill-btn small" onClick={retryImage} data-photo-retry>Try again</button>
                </div>
              )}
            </div>

            {selectedPhoto && selectedView && (state === 'image-loading' || state === 'ready') && (
              <>
                <div className="pill-photo-controls">
                  {views.length > 1 && (
                    <div className="pill-photo-views" role="tablist" aria-label="Photograph views" data-photo-views>
                      {views.map((v, i) => (
                        <button key={v.id} type="button" role="tab" aria-selected={i === viewIndex} className="pill-btn small" onClick={() => chooseView(i)} data-photo-view={i}>{v.label}</button>
                      ))}
                    </div>
                  )}
                  <button type="button" className="pill-btn small" onClick={() => setEnlarged((v) => !v)} aria-pressed={enlarged} data-photo-enlarge>{enlarged ? 'Fit to screen' : 'Enlarge'}</button>
                </div>
                <div className="pill-photo-meta" data-photo-attribution>
                  <p><b>Source:</b> {selectedPhoto.providerName}</p>
                  <p><b>Attribution:</b> {selectedView.attribution}</p>
                  <p><b>License:</b> Public domain (U.S. Government work / NLM Pillbox){selectedView.pageUrl ? <> · <a href={selectedView.pageUrl} target="_blank" rel="noopener noreferrer">View source record ↗</a></> : null}</p>
                  {selectedView.credit && <p><b>Provider credit:</b> {selectedView.credit}</p>}
                  {selectedPhoto.relationship?.type === 'pillbox_exact_sha256_identical_spl_submission' ? (
                    <p className="pill-photo-meta-note" data-photo-exact-duplicate-note>
                      Government photograph provenance: this record uses the NLM-created Pillbox archive photograph for NDC {selectedPhoto.sourceProductNdc} (NLM file {String(selectedPhoto.provenance?.nlmCreatedFile || selectedPhoto.relationship?.nlmCreatedFile || '')}). The labeler SPL-submission file {String(selectedPhoto.relationship?.splSubmittedFile || '')} is byte-for-byte identical by verified SHA-256 and byte size; no perceptual similarity was used. Product association was verified by strict NDC and physical/ingredient/dosage-form characteristics. Original NLM attribution is preserved.
                    </p>
                  ) : (selectedPhoto.sharedPhotograph || selectedPhoto.sourceProductNdc !== selectedPhoto.productNdc) && selectedPhoto.sourceProductNdc && (
                    <p className="pill-photo-meta-note" data-photo-shared-note>
                      Verified repackaged/relabeled product reference: this record uses the approved source product photograph for NDC {selectedPhoto.sourceProductNdc}. Product equivalence is documented in DailyMed SPL{selectedPhoto.relationship?.splSetId ? ` ${selectedPhoto.relationship.splSetId}` : ''}{selectedPhoto.relationship?.splVersion ? ` v${selectedPhoto.relationship.splVersion}` : ''} under 21 CFR 207.53 and verified against strict physical characteristics. Original source attribution is preserved.
                    </p>
                  )}
                  {!selectedPhoto.sharedPhotograph && selectedPhoto.provenance?.origin === 'nlm_pillbox_exact_sha256_duplicate_in_spl' && (
                    <p className="pill-photo-meta-note" data-photo-provenance-note>
                      Government provenance: NLM-created Pillbox archive photograph {selectedPhoto.provenance.nlmCreatedFile}; byte-for-byte identical (SHA-256 and byte size) labeler SPL-submission file {selectedPhoto.provenance.splSubmittedFile} verified against the official archive hash manifest. No perceptual matching used.
                    </p>
                  )}
                  {selectedPhoto.historicalReference && (
                    <p className="pill-photo-meta-note" data-photo-historical-note>
                      Historical reference photograph from the NLM Pillbox archive. Current product appearance may differ.
                      {selectedPhoto.sourceDate || selectedPhoto.archiveDate ? ` Source/archive date: ${selectedPhoto.sourceDate || selectedPhoto.archiveDate}.` : ''}
                      {' '}Association checked against the current published record ({selectedPhoto.continuityStatus === 'verified_historical_product' ? 'historical/discontinued product record' : 'current product NDC and archived characteristics'}).
                      Verify against official labeling and agency-approved testing.
                    </p>
                  )}
                </div>
              </>
            )}

            <div className="pill-photo-disclaimer" role="note" data-photo-disclaimer>{PHOTO_DISCLAIMER}</div>
            <p className="pill-photo-privacy" data-photo-privacy>{PHOTO_PRIVACY_NOTE}</p>
            <div className="pill-photo-actions">
              <button type="button" className="pill-btn" onClick={closeDialog}>Close</button>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
