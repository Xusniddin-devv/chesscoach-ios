// Port of ChunkyButtonStyle / ChunkyIconButton (App/Features/Shared/TrainingFrame.swift): a solid
// face over a darker 4 pt edge the face sinks into when pressed. No shadow, no gradient.
import type { CSSProperties, ReactNode } from 'react'
import { Icon } from '../components'
import s from './Chunky.module.css'

export interface ChunkyColors {
  face?: string
  edge?: string
  label?: string
}

export const CHUNKY_SURFACE: ChunkyColors = { face: 'var(--color-surface2)', edge: '#1a1d1f', label: 'var(--color-text)' }

export function ChunkyButton({
  children,
  onClick,
  disabled,
  face = 'var(--color-accent)',
  edge = 'var(--color-accent-pressed)',
  label = 'var(--color-on-accent)',
  height = 52,
  radius = 16,
  depth = 4,
  className,
  style,
  testId,
  ariaLabel,
}: ChunkyColors & {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  height?: number
  radius?: number
  depth?: number
  className?: string
  style?: CSSProperties
  testId?: string
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      className={`${s.button} ${className ?? ''}`}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      aria-label={ariaLabel}
      style={
        {
          ...style,
          '--face': face,
          '--edge': edge,
          '--label': label,
          '--h': `${height}px`,
          '--r': `${radius}px`,
          '--d': `${depth}px`,
        } as CSSProperties
      }
    >
      <span className={s.face}>{children}</span>
    </button>
  )
}

/** The square hint button left of the main one. */
export function ChunkyIconButton({ icon, label, onClick, disabled, testId }: { icon: string; label: string; onClick: () => void; disabled?: boolean; testId?: string }) {
  return (
    <ChunkyButton {...CHUNKY_SURFACE} onClick={onClick} disabled={disabled} ariaLabel={label} className={s.icon} testId={testId}>
      <Icon name={icon} size={22} />
    </ChunkyButton>
  )
}
