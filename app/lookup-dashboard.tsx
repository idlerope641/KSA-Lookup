'use client'

import { LOOKUP_CATEGORIES, QUICK_TOOLS, type LookupCategoryId, type QuickToolId } from '../lib/lookup-ui.mjs'

type DashboardProps = {
  activeCategory: LookupCategoryId | null
  onSelectCategory: (id: LookupCategoryId) => void
  onOpenPill: () => void
  onOpenSpeeding: () => void
  onOpenCitation: () => void
  onOpenDepartment: () => void
}

const SVG = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

function CategoryIcon({ id }: { id: LookupCategoryId }) {
  if (id === 'ksa-kar') {
    return (
      <svg {...SVG}>
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z" />
        <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5v-16Z" />
        <path d="M6.8 7.2H9M6.8 10.2H9M15 7.2h2.2M15 10.2h2.2" />
      </svg>
    )
  }
  if (id === 'kdwp') {
    return (
      <svg {...SVG}>
        <path d="M12 21v-7.2" />
        <path d="M12 14c-2.2 0-3.8-1.2-4.2-3.1M12 14c2.2 0 3.8-1.2 4.2-3.1" />
        <path d="M7.8 10.9V7.4L5.3 5M7.8 9.1V6.9L5.5 6.4M8.7 10.3l-1.5-2" />
        <path d="M16.2 10.9V7.4L18.7 5M16.2 9.1V6.9l2.3-.5M15.3 10.3l1.5-2" />
        <path d="M9.7 16.2 8.1 17M14.3 16.2 15.9 17" />
      </svg>
    )
  }
  if (id === 'case-law') {
    return (
      <svg {...SVG}>
        <path d="M3 21h18" />
        <path d="M5 21V10M9.5 21V10M14.5 21V10M19 21V10" />
        <path d="M3 9.5 12 4l9 5.5H3Z" />
        <path d="M6.5 21v-4.5M17.5 21v-4.5" />
      </svg>
    )
  }
  return (
    <svg {...SVG}>
      <path d="M12 21s7-5.4 7-11.2A7 7 0 1 0 5 9.8C5 15.6 12 21 12 21Z" />
      <circle cx="12" cy="9.8" r="2.5" />
    </svg>
  )
}

function QuickToolIcon({ id }: { id: QuickToolId }) {
  if (id === 'pill') {
    return (
      <svg {...SVG}>
        <path d="M8.5 15.5 15.5 8.5" />
        <path d="M6.2 17.8a4.2 4.2 0 0 1 0-6l5.6-5.6a4.2 4.2 0 0 1 6 6l-5.6 5.6a4.2 4.2 0 0 1-6 0Z" />
      </svg>
    )
  }
  if (id === 'speeding') {
    return (
      <svg {...SVG}>
        <rect x="5" y="3.5" width="14" height="17" rx="2.5" />
        <rect x="8" y="6.5" width="8" height="3" rx="0.8" />
        <path d="M8.5 13h1M12 13h1M15.5 13h.1M8.5 16.8h1M12 16.8h1M15.5 16.8h.1" />
      </svg>
    )
  }
  if (id === 'citation') {
    return (
      <svg {...SVG}>
        <path d="M7 3.5h7.2L18.5 7v13.5H7a1.8 1.8 0 0 1-1.8-1.8V5.3A1.8 1.8 0 0 1 7 3.5Z" />
        <path d="M14 3.5V7h4.5" />
        <path d="M8.5 11.5h6.5M8.5 15h6.5M8.5 18.2h4" />
      </svg>
    )
  }
  return (
    <svg {...SVG}>
      <path d="m12 3.5 8.5 4.3L12 12.1 3.5 7.8 12 3.5Z" />
      <path d="m4.2 11.8 7.8 4 7.8-4M4.2 15.8l7.8 4 7.8-4" />
    </svg>
  )
}

export function LookupDashboard({ activeCategory, onSelectCategory, onOpenPill, onOpenSpeeding, onOpenCitation, onOpenDepartment }: DashboardProps) {
  const quickAction = (id: QuickToolId) => {
    if (id === 'pill') onOpenPill()
    else if (id === 'speeding') onOpenSpeeding()
    else if (id === 'citation') onOpenCitation()
    else onOpenDepartment()
  }
  return (
    <div className="lookup-dashboard" data-lookup-dashboard>
      <section className="legal-category-section" aria-label="Legal categories">
        <div className="legal-category-grid" data-legal-categories>
          {LOOKUP_CATEGORIES.map((cat) => {
            const active = activeCategory === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                className={`legal-category-card${active ? ' active' : ''}`}
                aria-pressed={active}
                data-legal-category={cat.id}
                onClick={() => onSelectCategory(cat.id)}
              >
                <span className="legal-category-icon"><CategoryIcon id={cat.id} /></span>
                <span className="legal-category-title">{cat.title}</span>
                <span className="legal-category-subtitle">{cat.subtitle}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="quick-tools-section" aria-label="Quick Tools">
        <h3 className="lookup-section-heading quick-tools-label" data-quick-tools-label>Quick Tools</h3>
        <div className="quick-tools-stack" data-quick-tools>
          {QUICK_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className="quick-tool-card"
              data-quick-tool={tool.id}
              data-open-pill-identifier={tool.id === 'pill' ? '' : undefined}
              aria-label={tool.id === 'pill' ? 'Open Pill Identifier' : `${tool.title} — ${tool.subtitle}`}
              onClick={() => quickAction(tool.id)}
            >
              <span className="quick-tool-icon"><QuickToolIcon id={tool.id} /></span>
              <span className="quick-tool-text">
                <span className="quick-tool-title">{tool.title}</span>
                <span className="quick-tool-subtitle">{tool.subtitle}</span>
              </span>
              <svg className="quick-tool-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
