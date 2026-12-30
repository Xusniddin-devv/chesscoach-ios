// Port of App/Board/EvalBar.swift: 6 pt vertical bar; the light segment is always White and sits
// on White's side of the board. Flat colours, no gradient.
import type { CSSProperties } from 'react'
import { EvalBarLayout } from '../../core/display/EvalBarLayout'
import type { Color } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { oneDecimal } from '../format'

export const EVAL_BAR_WIDTH = 6

export function EvalBar({ whiteCp, orientation, height, style }: { whiteCp: number; orientation: Color; height: number; style?: CSSProperties }) {
  const fraction = EvalBarLayout.whiteFraction(whiteCp)
  const bottom = EvalBarLayout.whiteAnchoredAtBottom(orientation)
  return (
    <div
      role="meter"
      aria-label={t('Evaluation')}
      aria-valuetext={spoken(whiteCp)}
      data-testid="evalbar"
      style={{
        position: 'absolute',
        width: EVAL_BAR_WIDTH,
        height,
        borderRadius: EVAL_BAR_WIDTH / 2,
        overflow: 'hidden',
        background: 'var(--color-surface2)',
        ...style,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          height: '100%',
          top: 0,
          background: 'var(--color-text)',
          transformOrigin: bottom ? 'bottom' : 'top',
          transform: `scaleY(${fraction})`,
          transition: 'transform 400ms ease-out',
        }}
      />
    </div>
  )
}

function spoken(cp: number): string {
  const pawns = oneDecimal(Math.abs(cp) / 100)
  if (Math.abs(cp) < 5) return t('Equal')
  return cp > 0 ? t('White better by %@', pawns) : t('Black better by %@', pawns)
}
