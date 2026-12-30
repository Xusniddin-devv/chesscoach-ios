// The desktop sidebar (chess.com / Duolingo web): the app mark, the four tabs as labelled rows,
// Play (the bot ladder), the analysis board and Pro games, then Settings, Install and, for free users, a
// compact Coach Pro card with the live price. `compact` = icons only (narrow windows, boards).
import { useEffect } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { promptInstall, useInstallOffer } from './install'
import { useIsPro } from '../data/player'
import { t } from '../i18n'
import { usePurchases } from '../purchases/store'
import { CoachAvatar } from '../ui/Coach'
import { Icon } from '../ui/components'
import { useUpgrade } from '../ui/ProGate'
import { TABS } from './tabs'
import s from './Sidebar.module.css'

export function Sidebar({ compact }: { compact: boolean }) {
  const isPro = useIsPro()
  const install = useInstallOffer()
  // Your openings (and its drills) belong to You.
  const youSection = useLocation().pathname.startsWith('/you/openings')
  return (
    <nav className={`${s.side} ${compact ? s.compact : ''}`} aria-label={t('Tabs')} data-testid="sidebar">
      <Link to="/" className={s.brand} aria-label="ChessC">
        <img src="/assets/app/icon-192.png" alt="" width={32} height={32} />
        <span>ChessC</span>
      </Link>
      <div className={s.items}>
        {TABS.map((tab) => (
          <Item key={tab.path} to={tab.path} icon={tab.icon} title={tab.title()} end={tab.path === '/' || tab.path === '/you'} active={tab.path === '/you' && youSection} compact={compact} testId={`tab-${tab.icon}`} />
        ))}
      </div>
      <div className={s.items}>
        <NavLink to="/play" end className={s.play} title={compact ? t('Play') : undefined} data-testid="side-play">
          <Icon name="play" size={20} />
          <span className={s.label}>{t('Play')}</span>
        </NavLink>
        <Item to="/analysis" icon="edit" title={t('Analysis board')} compact={compact} testId="side-analysis" />
        <Item to="/pro" icon="piece-king" title={t('Pro games')} compact={compact} testId="side-pro-games" />
      </div>
      <div className={s.flex} />
      {!isPro && !compact && <ProCard />}
      <div className={s.items}>
        <Item to="/you/settings" icon="settings" title={t('Settings')} compact={compact} testId="side-settings" />
        {install === 'prompt' && (
          <button type="button" className={s.item} onClick={() => void promptInstall()} title={compact ? t('Install app') : undefined} data-testid="side-install">
            <Icon name="plus" size={20} />
            <span className={s.label}>{t('Install app')}</span>
          </button>
        )}
      </div>
    </nav>
  )
}

function Item({ to, icon, title, end, active, compact, testId }: { to: string; icon: string; title: string; end?: boolean; active?: boolean; compact: boolean; testId?: string }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `${s.item} ${isActive || active ? s.active : ''}`} title={compact ? title : undefined} data-testid={testId}>
      <Icon name={icon} size={22} />
      <span className={s.label}>{title}</span>
    </NavLink>
  )
}

/** Coach Pro for free users: the coach, the name, the live lifetime price and one button. */
function ProCard() {
  const store = usePurchases()
  const upgrade = useUpgrade()
  useEffect(() => {
    if (store.configured && store.offer === 'idle') void store.loadOffer()
  }, [store])
  const price = store.price?.formatted
  return (
    <div className={s.pro} data-testid="side-pro">
      <CoachAvatar pose="pleased" size={64} className={s.proCoach} />
      <div className={s.proText}>
        <span className={s.proName}>{t('Coach Pro')}</span>
        {price && <span className={s.proPrice}>{`${price} ${t('once')}`}</span>}
      </div>
      <button type="button" className={s.proButton} onClick={upgrade} data-testid="side-get-pro">
        {t('Upgrade')}
      </button>
    </div>
  )
}
