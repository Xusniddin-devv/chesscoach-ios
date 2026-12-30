// Shared onboarding pieces (OnboardingFlow.swift, OnboardingIntroSteps.swift, FindStep.swift,
// RevealStep.swift): the scaffold, the plain bar button, the board edge the coach stands on,
// chat bubbles and chunky reply chips, the player avatar, big piece art and move marks.
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import type { MoveClass } from '../../core/analysis/MoveClass'
import { BoardGeometry } from '../../core/display/BoardGeometry'
import { RatingTier } from '../../core/profile/ProfileStats'
import type { Color, PieceKind } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { classicPieceAsset } from '../../ui/board/BoardLook'
import { CoachBubble, CoachText } from '../../ui/Coach'
import { Icon, moveClassColor } from '../../ui/components'
import type { CoachLine } from '../../core/onboarding/CoachCommentary'
import type { OnboardingModel } from './OnboardingModel'
import s from './Onboarding.module.css'

/** Shared layout: back chevron, content, the coach's remark pinned above one primary action. */
export function OnboardingScaffold({
  model,
  leading,
  showsBack = true,
  coach,
  children,
  footer,
  testId,
}: {
  model: OnboardingModel
  leading?: { icon: string; label: string; action: () => void }
  showsBack?: boolean
  coach?: CoachLine
  children: ReactNode
  footer: ReactNode
  testId?: string
}) {
  return (
    <div className={s.screen} data-testid={testId}>
      <div className={s.topBar}>
        {leading ? (
          <BarButton icon={leading.icon} label={leading.label} onClick={leading.action} />
        ) : (
          showsBack && model.canGoBack && <BarButton icon="back" label={t('Back')} onClick={model.back} testId="onb-back" />
        )}
      </div>
      <div className={s.scroll}>
        <div className={s.content}>{children}</div>
      </div>
      {coach && (
        <div className={s.coachPinned}>
          <CoachBubble pose={coach.mood} text={coach.text} avatarSize={88} />
        </div>
      )}
      <div className={s.footer}>{footer}</div>
    </div>
  )
}

/** A plain icon button for the top row (no glass circle on content screens). */
export function BarButton({ icon, label, onClick, testId }: { icon: string; label: string; onClick: () => void; testId?: string }) {
  return (
    <button type="button" className={s.barButton} onClick={onClick} aria-label={label} data-testid={testId}>
      <Icon name={icon} size={20} />
    </button>
  )
}

/** The near edge of a board in perspective: the floor the coach stands on. Ranks fade by step, not by gradient. */
export function BoardEdge({ ranks = 3, height = 150 }: { ranks?: number; height?: number }) {
  const w = 400
  const h = height
  const topWidth = w * 1.1
  const bottomWidth = w * 1.6
  const rows = Array.from({ length: ranks }, (_, i) => 1.45 ** i)
  const total = rows.reduce((a, b) => a + b, 0)
  const width = (y: number) => topWidth + (bottomWidth - topWidth) * (y / h)
  const shapes: ReactNode[] = []
  let y = 0
  rows.forEach((r, rank) => {
    const rowH = (h * r) / total
    const w0 = width(y)
    const w1 = width(y + rowH)
    const opacity = [1, 0.5, 0.16][rank] ?? 0.1
    for (let file = 0; file < 8; file++) {
      const x0t = (w - w0) / 2 + (w0 * file) / 8
      const x1t = (w - w0) / 2 + (w0 * (file + 1)) / 8
      const x0b = (w - w1) / 2 + (w1 * file) / 8
      const x1b = (w - w1) / 2 + (w1 * (file + 1)) / 8
      const light = (file + rank) % 2 === 0
      shapes.push(
        <polygon
          key={`${rank}-${file}`}
          points={`${x0t},${y} ${x1t},${y} ${x1b},${y + rowH} ${x0b},${y + rowH}`}
          fill={light ? 'var(--color-board-light)' : 'var(--color-board-dark)'}
          opacity={opacity}
        />,
      )
    }
    y += rowH
  })
  return (
    <svg className={s.boardEdge} viewBox={`0 0 ${w} ${h}`} height={h} preserveAspectRatio="none" aria-hidden>
      {shapes}
    </svg>
  )
}

/** A coach bubble: flat `surface`, the corner nearest the coach tucked in. */
export function ChatBubble({ text, children }: { text?: string; children?: ReactNode }) {
  return <div className={s.chatBubble}>{text !== undefined ? <CoachText text={text} /> : children}</div>
}

/** Solid face over a darker 3 pt edge; pressing pushes the face down onto it. */
export function Chunky({
  children,
  onClick,
  disabled,
  face,
  edge,
  radius = 14,
  className,
  style,
  ariaLabel,
  ariaPressed,
  testId,
}: {
  children: ReactNode
  onClick?: () => void
  disabled?: boolean
  face?: string
  edge?: string
  radius?: number
  className?: string
  style?: CSSProperties
  ariaLabel?: string
  ariaPressed?: boolean
  testId?: string
}) {
  return (
    <button
      type="button"
      className={`${s.chunky} ${className ?? ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      data-testid={testId}
      style={{ ...style, ['--face' as string]: face, ['--edge' as string]: edge, ['--r' as string]: `${radius}px` } as CSSProperties}
    >
      <span className={s.chunkyFace}>{children}</span>
    </button>
  )
}

/** A chunky reply chip with a pressed bottom edge. */
export function QuickReply({ title, selected = false, disabled, onClick, testId }: { title: string; selected?: boolean; disabled?: boolean; onClick: () => void; testId?: string }) {
  return (
    <Chunky
      className={s.quick}
      onClick={onClick}
      disabled={disabled}
      radius={20}
      face={selected ? 'var(--color-accent)' : 'var(--color-surface2)'}
      edge={selected ? 'var(--color-accent-pressed)' : '#1f2225'}
      style={{ color: selected ? 'var(--color-on-accent)' : 'var(--color-text)' }}
      ariaPressed={selected}
      testId={testId}
    >
      {title}
    </Chunky>
  )
}

/** A big 3D piece from the classic set (rating tiers are always the classic pieces). */
export function PieceArt({ kind, size, className, style }: { kind: PieceKind; size: number; className?: string; style?: CSSProperties }) {
  return <img src={classicPieceAsset(`w${kind}`)} alt="" width={size} height={size} draggable={false} className={className} style={{ display: 'block', objectFit: 'contain', ...style }} />
}

/** The platform avatar if there is one, else the player's tier piece on a board-dark tile. */
export function PlayerAvatar({ url, rating, size = 40 }: { url?: string; rating: number; size?: number }) {
  const [broken, setBroken] = useState(false)
  const radius = size >= 56 ? 'var(--radius-medium)' : 'var(--radius-small)'
  return (
    <span className={s.playerAvatar} style={{ width: size, height: size, borderRadius: radius }} aria-hidden>
      {url && !broken ? (
        <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <img className={s.piece} src={classicPieceAsset(`w${RatingTier.pieceKind(RatingTier.of(rating))}`)} alt="" />
      )}
    </span>
  )
}

/** The element's content width, kept current (boards size to their column). */
export function useElementWidth(ref: RefObject<HTMLElement | null>, fallback = 340): number {
  const [width, setWidth] = useState(fallback)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => setWidth(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return width
}

/** A ref + its width in one call. */
export function useMeasured<T extends HTMLElement>(fallback = 340): [RefObject<T | null>, number] {
  const ref = useRef<T>(null)
  return [ref, useElementWidth(ref, fallback)]
}

/** An arrow from the move's origin to its destination, drawn over a board of `size`. */
export function MoveArrow({ uci, orientation, color, size }: { uci: string; orientation: Color; color: string; size: number }) {
  if (uci.length < 4) return null
  const from = BoardGeometry.rect(uci.slice(0, 2), orientation, size)
  const to = BoardGeometry.rect(uci.slice(2, 4), orientation, size)
  const cell = from.width
  const ax = from.x + from.width / 2
  const ay = from.y + from.height / 2
  const bx = to.x + to.width / 2
  const by = to.y + to.height / 2
  const angle = Math.atan2(by - ay, bx - ax)
  const head = cell * 0.42
  const ex = bx - Math.cos(angle) * head * 0.8
  const ey = by - Math.sin(angle) * head * 0.8
  const p1 = `${bx - Math.cos(angle - Math.PI / 6) * head},${by - Math.sin(angle - Math.PI / 6) * head}`
  const p2 = `${bx - Math.cos(angle + Math.PI / 6) * head},${by - Math.sin(angle + Math.PI / 6) * head}`
  return (
    <svg className={`${s.overlay} ${s.fade}`} width={size} height={size} aria-hidden>
      <line x1={ax} y1={ay} x2={ex} y2={ey} stroke={color} strokeOpacity={0.9} strokeWidth={cell * 0.2} strokeLinecap="round" />
      <polygon points={`${bx},${by} ${p1} ${p2}`} fill={color} fillOpacity={0.9} />
    </svg>
  )
}

/** Over a MiniBoard that already tints and badges the destination: the origin tinted, the better move ringed in accent. */
export function MoveMarkExtras({ uci, bestUci, orientation, size, moveClass = 'blunder' }: { uci: string; bestUci?: string; orientation: Color; size: number; moveClass?: MoveClass }) {
  if (uci.length < 4) return null
  const f = BoardGeometry.rect(uci.slice(0, 2), orientation, size)
  const best = bestUci && bestUci.length >= 4 && bestUci !== uci ? BoardGeometry.rect(bestUci.slice(2, 4), orientation, size) : undefined
  const line = best ? Math.max(2, best.width * 0.12) : 0
  return (
    <svg className={`${s.overlay} ${s.fade}`} width={size} height={size} aria-hidden>
      <rect x={f.x} y={f.y} width={f.width} height={f.height} fill={moveClassColor(moveClass)} fillOpacity={0.25} />
      {best && <rect x={best.x + line / 2} y={best.y + line / 2} width={best.width - line} height={best.height - line} fill="none" stroke="var(--color-accent)" strokeWidth={line} />}
    </svg>
  )
}

/** Tally marks: one red dash per time it happened (up to 6, 5 compact), then the count. */
export function Tally({ count, games, compact = false }: { count: number; games: number; compact?: boolean }) {
  return (
    <span className={s.tally} aria-label={t('%lld times in %lld games', count, games)}>
      <span className={s.dashes}>
        {Array.from({ length: Math.min(count, compact ? 5 : 6) }, (_, i) => (
          <span key={i} />
        ))}
      </span>
      {!compact && <span className={s.caption} style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{t('%lld× in %lld games', count, games)}</span>}
    </span>
  )
}
