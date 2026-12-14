// Port of App/Features/Settings/SettingsRows.swift: a labelled group of rows in one surface
// container with hairlines, plus the row kinds (value, switch, link) and the pushed-page header.
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { t } from '../../i18n'
import { Icon } from '../../ui/components'
import s from './Settings.module.css'

/** A pushed page's bar: back on the left, the title inline in the middle. */
export function NavHeader({ title, back }: { title: string; back?: string }) {
  const navigate = useNavigate()
  return (
    <header className={s.nav}>
      <button
        type="button"
        className={s.back}
        aria-label={t('Back')}
        data-testid="nav-back"
        onClick={() => {
          if (window.history.length > 1) navigate(-1)
          else if (back) navigate(back, { replace: true })
        }}
      >
        <Icon name="back" size={22} />
      </button>
      <h1 className={s.navTitle}>{title}</h1>
      <span className={s.back} aria-hidden />
    </header>
  )
}

export function SettingsGroup({ title, footer, children, testId }: { title?: string; footer?: string; children: ReactNode; testId?: string }) {
  return (
    <section className={s.group} data-testid={testId}>
      {title && <h2 className={s.groupTitle}>{title}</h2>}
      <div className={s.rows}>{children}</div>
      {footer && <p className={s.footer}>{footer}</p>}
    </section>
  )
}

/** Title on the left, any control or value on the right. */
export function SettingsRow({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className={s.row}>
      <span className={s.rowText}>
        <span>{title}</span>
        {detail && <span className={s.detail}>{detail}</span>}
      </span>
      {children}
    </div>
  )
}

/** A switch row; the switch uses the accent. */
export function SettingsToggle({ title, on, onChange, testId, disabled }: { title: string; on: boolean; onChange: (on: boolean) => void; testId?: string; disabled?: boolean }) {
  return (
    <label className={s.row}>
      <span className={s.rowText}>{title}</span>
      <input type="checkbox" role="switch" className={s.switch} checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
    </label>
  )
}

/** A tappable row with a trailing chevron (push) or arrow (leaves the app). */
export function SettingsLink({
  title,
  value,
  kind = 'push',
  color,
  onClick,
  href,
  testId,
  disabled,
}: {
  title: string
  value?: string
  kind?: 'push' | 'external' | 'action'
  color?: string
  onClick?: () => void
  href?: string
  testId?: string
  disabled?: boolean
}) {
  const inner = (
    <>
      <span className={s.rowText} style={{ color }}>
        {title}
      </span>
      {value && <span className={s.value}>{value}</span>}
      {kind === 'push' && <Icon name="forward" size={14} className={s.chevron} />}
      {kind === 'external' && <span className={s.chevron}>↗</span>}
    </>
  )
  if (href)
    return (
      <a className={`${s.row} ${s.link}`} href={href} target="_blank" rel="noreferrer" data-testid={testId}>
        {inner}
      </a>
    )
  return (
    <button type="button" className={`${s.row} ${s.link}`} onClick={onClick} data-testid={testId} disabled={disabled}>
      {inner}
    </button>
  )
}
