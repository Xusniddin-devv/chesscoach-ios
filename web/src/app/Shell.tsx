// The app shell: a bottom tab bar on phones (< 900 px) with the four tabs Home, Puzzles, Learn
// and You; on desktop a sidebar instead (labelled from 1100 px, icons only below that and on
// board screens, where the board needs the width). Pushed board screens hide the tab bar on
// phones (iOS `.toolbar(.hidden, for: .tabBar)`).
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { t } from '../i18n'
import { Icon } from '../ui/components'
import { useIsDesktop, useIsWide, useLanguage } from '../ui/observable'
import { modalBackground } from './modal'
import { Sidebar } from './Sidebar'
import { TABS } from './tabs'
import s from './Shell.module.css'

/** Tab roots show the tab bar; everything else is a pushed screen. */
export function isTabRoot(pathname: string): boolean {
  return TABS.some((tab) => tab.path === pathname)
}

/** Screens built around a board: the desktop sidebar folds to icons there. */
export function isBoardRoute(pathname: string): boolean {
  return /^\/(play\/game|analysis|puzzles\/session|puzzles\/rush|challenge|learn\/lesson\/|review\/|you\/openings\/drill)/.test(pathname)
}

export function Shell({ children }: { children: ReactNode }) {
  useLanguage()
  const desktop = useIsDesktop()
  const wide = useIsWide()
  const location = useLocation()
  const { pathname } = location
  const background = desktop ? modalBackground(location.state) : undefined
  // Onboarding and the paywall stand alone: no tab bar, no sidebar (unless the paywall is a modal
  // over a screen).
  const bare = !background && (pathname === '/onboarding' || pathname === '/paywall')

  if (desktop && !bare) {
    const under = background?.pathname ?? pathname
    const compact = !wide || isBoardRoute(under)
    return (
      <div className={s.desk} style={{ ['--nav-width' as string]: compact ? '72px' : '248px' }}>
        <Sidebar compact={compact} />
        <main className={s.deskMain}>{children}</main>
      </div>
    )
  }

  const showTabs = !bare && !desktop && isTabRoot(pathname)
  return (
    <div className={s.phone}>
      <main className={s.content} style={{ paddingBottom: showTabs ? 'calc(64px + env(safe-area-inset-bottom))' : undefined }}>
        {children}
      </main>
      {showTabs && <TabList className={s.tabBar} />}
    </div>
  )
}

function TabList({ className }: { className: string }) {
  return (
    <nav className={className} aria-label={t('Tabs')}>
      {TABS.map((tab) => (
        <NavLink key={tab.path} to={tab.path} end={tab.path === '/'} className={({ isActive }) => `${s.tab} ${isActive ? s.active : ''}`} data-testid={`tab-${tab.icon}`}>
          <Icon name={tab.icon} size={26} />
          <span>{tab.title()}</span>
        </NavLink>
      ))}
    </nav>
  )
}
