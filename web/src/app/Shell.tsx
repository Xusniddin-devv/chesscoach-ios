// The app shell: a bottom tab bar on phones (< 900 px), a left rail on desktop, with the four
// tabs Home, Puzzles, Learn and You. Pushed board screens hide the tab bar on phones (iOS
// `.toolbar(.hidden, for: .tabBar)`); the rail stays on desktop.
import type { ReactNode } from 'react'
import { NavLink, useLocation } from 'react-router'
import { t } from '../i18n'
import { Icon } from '../ui/components'
import { useIsDesktop, useLanguage } from '../ui/observable'
import s from './Shell.module.css'

const TABS = [
  { path: '/', icon: 'tab-home', title: () => t('Home') },
  { path: '/puzzles', icon: 'tab-puzzle', title: () => t('Puzzles') },
  { path: '/learn', icon: 'tab-learn', title: () => t('Learn') },
  { path: '/you', icon: 'tab-profile', title: () => t('You') },
] as const

/** Tab roots show the tab bar; everything else is a pushed screen. */
export function isTabRoot(pathname: string): boolean {
  return TABS.some((tab) => tab.path === pathname)
}

export function Shell({ children }: { children: ReactNode }) {
  useLanguage()
  const desktop = useIsDesktop()
  const { pathname } = useLocation()
  // Onboarding and the paywall stand alone: no tab bar, no rail.
  const bare = pathname === '/onboarding' || pathname === '/paywall'
  const showTabs = !bare && (desktop || isTabRoot(pathname))
  return (
    <div className={desktop && !bare ? s.desktop : s.phone}>
      {desktop && !bare && <TabList className={s.rail} />}
      <main className={s.content} style={{ paddingBottom: !desktop && showTabs ? 'calc(64px + env(safe-area-inset-bottom))' : undefined }}>
        {children}
      </main>
      {!desktop && showTabs && <TabList className={s.tabBar} />}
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
