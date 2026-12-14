// A sheet (iOS `.sheet`): slides up from the bottom on a phone, a centred panel on a desktop.
// Opaque (content, not glass). `dim` adds a backdrop that closes it on a tap when `onClose` is set.
// On desktop every sheet is a centred modal over a dimmed backdrop (`desktopWidth` wide at most).
import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../i18n'
import { Icon } from './components'
import { useIsDesktop } from './observable'
import s from './Sheet.module.css'

export function Sheet({
  children,
  onClose,
  dim = true,
  background = 'var(--color-surface)',
  closeButton = false,
  maxHeight,
  className,
  label,
  testId,
  desktopWidth,
  closeOnBackdrop = true,
}: {
  children: ReactNode
  onClose?: () => void
  dim?: boolean
  background?: string
  /** The round close button top-right (game over). */
  closeButton?: boolean
  /** e.g. '60vh' for a medium detent. */
  maxHeight?: string
  className?: string
  label?: string
  testId?: string
  /** Desktop: the modal's width (default 460 px). */
  desktopWidth?: number
  /** Whether a tap on the dimmed backdrop closes it. */
  closeOnBackdrop?: boolean
}) {
  const desktop = useIsDesktop()
  const dimmed = dim || desktop
  useEffect(() => {
    if (!onClose) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  return createPortal(
    <div className={`${s.layer} ${dimmed ? s.dim : s.passThrough}`} onClick={dimmed && onClose && closeOnBackdrop ? onClose : undefined}>
      <div
        className={`${s.sheet} ${className ?? ''}`}
        style={{ background, maxHeight, maxWidth: desktop && desktopWidth ? desktopWidth : undefined }}
        role="dialog"
        aria-modal={dimmed}
        aria-label={label}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
      >
        {closeButton && onClose && (
          <button type="button" className={s.close} onClick={onClose} aria-label={t('Close')}>
            <Icon name="close" size={14} />
          </button>
        )}
        {children}
      </div>
    </div>,
    document.body,
  )
}
