'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { acceptanceTypeLabel, effectiveDateLabel, type LegalAcceptanceType } from '../lib/legal'

export type LegalViewerDocument = {
  document_key: string
  version: string
  title: string
  short_title: string
  content_md: string
  content_hash: string
  effective_date: string | null
  status?: string
  approval_status?: string
  requires_acceptance?: boolean
  acceptance_type?: LegalAcceptanceType
  audience?: string[]
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong>
    return part
  })
}

/** Safe deterministic renderer for the controlled six-document Markdown corpus. */
export function LegalMarkdown({ markdown }: { markdown: string }) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let para: string[] = []
  let list: string[] | null = null
  const flushPara = () => {
    if (!para.length) return
    blocks.push(<p key={`p-${blocks.length}`}>{para.map((line, i) => <span key={i}>{i > 0 && <br />}{renderInline(line, `i-${blocks.length}-${i}`)}</span>)}</p>)
    para = []
  }
  const closeList = () => {
    if (!list) return
    blocks.push(<ul key={`ul-${blocks.length}`}>{list.map((item, i) => <li key={i}>{renderInline(item, `li-${blocks.length}-${i}`)}</li>)}</ul>)
    list = null
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) { flushPara(); closeList(); continue }
    const heading = line.match(/^(#{1,3})\s+(.*)$/)
    if (heading) {
      flushPara(); closeList()
      const level = heading[1].length
      if (level === 1) blocks.push(<h1 key={`h-${blocks.length}`}>{renderInline(heading[2], `h1-${blocks.length}`)}</h1>)
      else if (level === 2) blocks.push(<h2 key={`h-${blocks.length}`}>{renderInline(heading[2], `h2-${blocks.length}`)}</h2>)
      else blocks.push(<h3 key={`h-${blocks.length}`}>{renderInline(heading[2], `h3-${blocks.length}`)}</h3>)
      continue
    }
    const bullet = line.match(/^[*-]\s+(.*)$/)
    if (bullet) {
      flushPara()
      if (!list) list = []
      list.push(bullet[1])
      continue
    }
    closeList()
    para.push(line)
  }
  flushPara(); closeList()
  return <div className="legal-markdown">{blocks}</div>
}

export function LegalDocumentModal({
  doc, onClose, statusLabel, reviewMode = false,
}: {
  doc: LegalViewerDocument | null
  onClose: () => void
  statusLabel?: string
  reviewMode?: boolean
}) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!doc) return
    closeRef.current?.focus()
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      window.removeEventListener('keydown', onKey)
    }
  }, [doc, onClose])
  if (!doc) return null
  const status = statusLabel || (doc.status === 'draft' || doc.status === 'approved' || doc.status === 'scheduled' ? `${doc.status} · ${String(doc.approval_status || '').replace(/_/g, ' ')}` : 'Published')
  return (
    <div className="legal-modal-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }} data-legal-document-modal data-legal-document-key={doc.document_key}>
      <section role="dialog" aria-modal="true" aria-labelledby="legal-doc-modal-title" className="legal-modal-card">
        <header className="legal-modal-head">
          <div className="min-w-0">
            <p className="legal-modal-kicker">{reviewMode ? 'Private draft review · not published' : 'CopHub LLC legal document'}</p>
            <h2 id="legal-doc-modal-title" className="legal-modal-title">{doc.short_title || doc.title}</h2>
            <p className="legal-modal-meta" data-legal-viewer-meta>
              Version {doc.version} · Effective: {doc.effective_date ? effectiveDateLabel(doc.effective_date) : 'Not yet assigned'}
              {doc.acceptance_type ? ` · ${acceptanceTypeLabel(doc.acceptance_type)}` : ''}
            </p>
            <p className="legal-modal-status" data-legal-viewer-status>{status}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="legal-modal-close" aria-label="Close legal document" data-legal-close>Done</button>
        </header>
        <div className="legal-doc-scroll" tabIndex={0} data-legal-doc-scroll>
          <LegalMarkdown markdown={doc.content_md} />
          <p className="legal-doc-hash">Content SHA-256: <code>{doc.content_hash}</code></p>
          <p className="legal-doc-copy">CopHub LLC · support@cophub.app · https://cophub.app</p>
        </div>
      </section>
    </div>
  )
}
