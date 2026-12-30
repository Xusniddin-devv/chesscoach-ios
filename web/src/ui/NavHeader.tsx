// The navigation bar of a pushed screen (iOS 26 style): a round back button on the left, an
// optional centred title with a subtitle, optional trailing content; or a large title below.
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { t } from '../i18n'
import { Icon } from './components'
import s from './NavHeader.module.css'

export function BackButton({ onBack, icon = 'back', label }: { onBack?: () => void; icon?: string; label?: string }) {
  const navigate = useNavigate()
  return (
    <button
      type="button"
      className={s.back}
      aria-label={label ?? t('Back')}
      data-testid="nav-back"
      onClick={() => (onBack ? onBack() : window.history.length > 1 ? navigate(-1) : navigate('/'))}
    >
      <Icon name={icon} size={20} />
    </button>
  )
}

/** A round toolbar button (the editor's flip). */
export function RoundButton({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className={s.back} aria-label={label} onClick={onClick}>
      <Icon name={icon} size={20} />
    </button>
  )
}

export function NavHeader({
  title,
  subtitle,
  largeTitle,
  trailing,
  onBack,
  noBack,
  closeIcon,
}: {
  title?: string
  subtitle?: string
  largeTitle?: string
  trailing?: ReactNode
  onBack?: () => void
  noBack?: boolean
  /** A close (X) button instead of back: a full-screen cover (the editor). */
  closeIcon?: boolean
}) {
  return (
    <header className={s.header}>
      <div className={s.row}>
        {noBack ? <span className={s.placeholder} /> : <BackButton onBack={onBack} icon={closeIcon ? 'close' : 'back'} label={closeIcon ? t('Cancel') : undefined} />}
        {title && (
          <div className={s.titles}>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        )}
        <div className={s.trailing}>{trailing ?? <span className={s.placeholder} />}</div>
      </div>
      {largeTitle && <h1 className={s.large}>{largeTitle}</h1>}
    </header>
  )
}
