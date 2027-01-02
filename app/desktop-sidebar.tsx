'use client'

import { useEffect, useRef, useState } from 'react'
import type { Tab } from '../lib/types'
import { navTabs, tabLabel } from '../lib/lookup-ui.mjs'
import { BRAND } from '../lib/branding'

const COLLAPSE_KEY = 'cophub.desktop.sidebarCollapsed'

function SidebarIcon({ tab }: { tab: Tab | 'admin' }) {
  const common = { viewBox: '0 0 24 24', className: 'desktop-sidebar-icon', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
  if (tab === 'lookup') return <svg {...common}><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg>
  if (tab === 'sheet') return <svg {...common}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H12v16H6.5A2.5 2.5 0 0 0 4 21.5v-16ZM20 5.5A2.5 2.5 0 0 0 17.5 3H12v16h5.5a2.5 2.5 0 0 1 2.5 2.5v-16Z" /></svg>
  if (tab === 'citation') return <svg {...common}><rect x="5" y="3.5" width="14" height="17" rx="2.2" /><path d="M9 8h6M9 12h6M9 16h3.5" /></svg>
  if (tab === 'news') return <svg {...common}><path d="M5 19.5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v10.5a2 2 0 0 0 2 2H5Z" /><path d="M7.5 8.5h8M7.5 12h8M7.5 15.5h4.5" /></svg>
  if (tab === 'settings') return <svg {...common}><circle cx="12" cy="12" r="3.1" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" strokeLinejoin="round" /></svg>
  return <svg {...common}><path d="M12 3 5 6v5c0 4.4 2.9 8.2 7 9.5 4.1-1.3 7-5.1 7-9.5V6l-7-3Z" /><path d="m9.3 12 1.9 1.9 3.6-3.8" /></svg>
}

export function DesktopSidebar({
  tab,
  adminVerified,
  unread,
  onSelectTab,
  sharedComputerMode,
}: {
  tab: Tab
  adminVerified: boolean
  unread: number
  onSelectTab: (tab: Tab) => void
  sharedComputerMode?: boolean
}) {
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    try { setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1') } catch {}
  }, [])
  function toggle() {
    setCollapsed((v) => {
      const next = !v
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0') } catch {}
      return next
    })
  }
  const tabs = navTabs(adminVerified) as Tab[]
  const navRef = useRef<HTMLElement>(null)
  function onNavKeyDown(e: React.KeyboardEvent<HTMLElement>) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const items = Array.from(navRef.current?.querySelectorAll<HTMLButtonElement>('.desktop-sidebar-item') ?? [])
    if (!items.length) return
    const current = items.indexOf(document.activeElement as HTMLButtonElement)
    let next = current
    if (e.key === 'ArrowDown') next = current < 0 ? 0 : (current + 1) % items.length
    else if (e.key === 'ArrowUp') next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = items.length - 1
    e.preventDefault()
    items[next]?.focus()
  }
  return (
    <aside className="desktop-sidebar" data-desktop-sidebar data-collapsed={collapsed ? 'true' : 'false'} aria-label="Desktop navigation">
      <div className="desktop-sidebar-brand">
        <img src="./icons/cophub-emblem.svg" alt="" width={38} height={42} className="desktop-sidebar-mark" />
        {!collapsed && (
          <div className="desktop-sidebar-brandtext">
            <span className="desktop-sidebar-wordmark"><span className="brand-cop">Cop</span><span className="brand-hub">Hub</span><sup>™</sup></span>
            <span className="desktop-sidebar-tagline">Law Enforcement Toolkit</span>
          </div>
        )}
        <button
          type="button"
          className="desktop-sidebar-collapse"
          onClick={toggle}
          aria-label={collapsed ? 'Expand navigation sidebar' : 'Collapse navigation sidebar'}
          aria-pressed={collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          data-sidebar-collapse
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={collapsed ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      <nav ref={navRef} className="desktop-sidebar-nav" aria-label="Main navigation" onKeyDown={onNavKeyDown}>
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            className="desktop-sidebar-item"
            aria-current={tab === t ? 'page' : undefined}
            aria-label={tabLabel(t)}
            title={collapsed ? tabLabel(t) : undefined}
            data-sidebar-tab={t}
            data-admin-sidebar={t === 'admin' ? '' : undefined}
            onClick={() => onSelectTab(t)}
          >
            <SidebarIcon tab={t} />
            {!collapsed && <span className="desktop-sidebar-label">{tabLabel(t)}</span>}
            {t === 'news' && unread > 0 && <span className="desktop-sidebar-badge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>}
          </button>
        ))}
      </nav>
      <div className="desktop-sidebar-footer">
        {sharedComputerMode && <div className="desktop-sidebar-shared" data-sidebar-shared-mode title="Temporary session: new citations/drafts are not saved after ending the session.">{!collapsed ? 'Temporary shared-computer session active' : 'Temp'}</div>}
        {!collapsed && <span className="desktop-sidebar-version">{BRAND.productName} · {BRAND.slogan}</span>}
      </div>
    </aside>
  )
}
