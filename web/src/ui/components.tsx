// The design system (App/DesignSystem/Components/*): buttons, card, labels, pill, chip, icon,
// move badge, class pill, avatar tiles, streak pill, done ring, square progress, mini board.
import type { CSSProperties, ReactNode } from 'react'
import { BoardGeometry } from '../core/display/BoardGeometry'
import { moveClassGlyph, moveClassLabel, type MoveClass } from '../core/analysis/MoveClass'
import { Position, isLightSquare, type Color, type Square } from '../core/rules/Rules'
import { RatingTier } from '../core/profile/ProfileStats'
import type { Bot } from '../core/play/Bots'
import { t } from '../i18n'
import { classicPieceAsset, useBoardLook } from './board/BoardLook'
import { integer } from './format'
import s from './components.module.css'

// MARK: Icon

/** An Icons8 template icon (`/assets/icons/<name>.svg`), tinted with `currentColor` through a mask. */
export function Icon({ name, size = 20, className, style }: { name: string; size?: number; className?: string; style?: CSSProperties }) {
  const url = `url(/assets/icons/${name}.svg)`
  return (
    <span
      aria-hidden
      className={`${s.icon} ${className ?? ''}`}
      style={{ width: size, height: size, WebkitMaskImage: url, maskImage: url, ...style }}
    />
  )
}

// MARK: Buttons

interface ButtonProps {
  title: ReactNode
  onClick?: () => void
  disabled?: boolean
  className?: string
  style?: CSSProperties
  testId?: string
}

/** Solid accent button with a 3 pt darker bottom edge it sinks into when pressed. No gradient. */
export function PrimaryButton({ title, onClick, disabled, className, style, testId }: ButtonProps) {
  return (
    <button type="button" className={`${s.primary} ${className ?? ''}`} onClick={onClick} disabled={disabled} style={style} data-testid={testId}>
      <span className={s.primaryFace}>{title}</span>
    </button>
  )
}

export function SecondaryButton({ title, onClick, disabled, className, style, testId }: ButtonProps) {
  return (
    <button type="button" className={`${s.secondary} ${className ?? ''}`} onClick={onClick} disabled={disabled} style={style} data-testid={testId}>
      {title}
    </button>
  )
}

/** Quiet `surface2` button (editor's Clear board / Start position). */
export function QuietButton({ title, onClick, disabled, className, testId }: ButtonProps) {
  return (
    <button type="button" className={`${s.quiet} ${className ?? ''}`} onClick={onClick} disabled={disabled} data-testid={testId}>
      {title}
    </button>
  )
}

/** Plain text button (Continue, Retry). `accent` for the inline actions. */
export function TextButton({ title, onClick, disabled, accent, className, testId }: ButtonProps & { accent?: boolean }) {
  return (
    <button
      type="button"
      className={`${s.textButton} ${accent ? s.accentText : ''} ${className ?? ''}`}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      {title}
    </button>
  )
}

// MARK: Card, labels, pills

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${s.card} ${className ?? ''}`}>{children}</div>
}

/** Small section label ("Recent games", "Mode"): sentence case, 13 semibold, secondary. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`${s.sectionLabel} ${className ?? ''}`}>{children}</div>
}

/** A section title on the tab screens: 20 pt semibold, sentence case. */
export function ScreenSectionTitle({ text, trailing }: { text: string; trailing?: string }) {
  return (
    <div className={s.screenSectionTitle}>
      <h2>{text}</h2>
      {trailing && <span>{trailing}</span>}
    </div>
  )
}

export function Pill({ text }: { text: string }) {
  return <span className={s.pill}>{text}</span>
}

/** Selectable capsule; selected = inverted (`text` fill, ink label). */
export function Chip({ title, selected, onClick }: { title: string; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`${s.chip} ${selected ? s.chipOn : ''}`} aria-pressed={selected} onClick={onClick}>
      {title}
    </button>
  )
}

/** "12 day streak": capsule on `surface2`, the numeral in mono accent. */
export function StreakPill({ count }: { count: number }) {
  const text = t('%lld day streak', count)
  const n = String(count)
  const at = text.indexOf(n)
  return (
    <span className={s.streak} aria-label={text}>
      {at < 0 ? (
        text
      ) : (
        <>
          {text.slice(0, at)}
          <b>{n}</b>
          {text.slice(at + n.length)}
        </>
      )}
    </span>
  )
}

/** Completion ring: a `surface2` stroke; a full accent ring with an ink centre once done. */
export function DoneRing({ done, size = 28 }: { done: boolean; size?: number }) {
  const line = Math.max(2, size / 9)
  return (
    <span
      className={s.doneRing}
      role="img"
      aria-label={done ? t('Done') : t('Not done')}
      style={{ width: size, height: size, borderWidth: done ? 0 : line, background: done ? 'var(--color-accent)' : 'transparent' }}
    >
      {done && <span style={{ width: size * 0.28, height: size * 0.28 }} />}
    </span>
  )
}

/** Progress as board squares: done cells alternate board light and dark, open ones `surface2`. */
export function SquareProgress({ done, total, cell = 12 }: { done: number; total: number; cell?: number }) {
  return (
    <span className={s.squareProgress} role="img" aria-label={`${done} / ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          style={{
            width: cell,
            height: cell,
            background: i < done ? (i % 2 === 0 ? 'var(--color-board-light)' : 'var(--color-board-dark)') : 'var(--color-surface2)',
          }}
        />
      ))}
    </span>
  )
}

// MARK: Move class

export const moveClassColor = (c: MoveClass): string => `var(--class-${c})`

/** Small coloured disc with the class glyph and a 2 pt ink ring (separates it from both squares). */
export function MoveBadge({ moveClass, scale = 1, className, style }: { moveClass: MoveClass; scale?: number; className?: string; style?: CSSProperties }) {
  return (
    <span
      className={`${s.badge} ${className ?? ''}`}
      role="img"
      aria-label={moveClassLabel(moveClass)}
      style={{ background: moveClassColor(moveClass), transform: scale !== 1 ? `scale(${scale})` : undefined, ...style }}
    >
      {moveClassGlyph(moveClass)}
    </span>
  )
}

/** The verdict header in the coach's cards: the badge disc and the class name in its colour. */
export function ClassPill({ moveClass }: { moveClass: MoveClass }) {
  return (
    <span className={s.classPill}>
      <MoveBadge moveClass={moveClass} />
      <span style={{ color: moveClassColor(moveClass) }}>{moveClassLabel(moveClass)}</span>
    </span>
  )
}

// MARK: Avatars

export const botAvatar = (bot: Bot): string => `/assets/bots/${bot.id}.webp`
/** The tier's cream piece (classic art), e.g. the Knight. */
export const tierAvatar = (tier: RatingTier): string => classicPieceAsset(`w${RatingTier.pieceKind(tier)}`)

const PIECE_HEIGHT: Record<string, number> = { p: 0.61, n: 0.75, b: 0.77, r: 0.66, q: 0.83, k: 0.92 }

/**
 * An avatar on the board-dark tile. Bot figures fill 80 % of their canvas already; piece art is
 * scaled so every piece reads as tall as a bot (figure ≈ 74 % of the tile).
 */
export function AvatarImage({ src, size = 32, className, style }: { src: string; size?: number; className?: string; style?: CSSProperties }) {
  const piece = /\/(pieces|characters)\//.test(src)
  const kind = src.match(/([pnbrqk])\.webp$/)?.[1]
  const scale = piece && kind ? 0.74 / PIECE_HEIGHT[kind] : 1
  return (
    <span
      aria-hidden
      className={`${s.avatar} ${className ?? ''}`}
      style={{ width: size, height: size, borderRadius: size >= 56 ? 'var(--radius-medium)' : 'var(--radius-small)', ...style }}
    >
      <img src={src} alt="" draggable={false} style={{ transform: scale !== 1 ? `scale(${scale})` : undefined }} />
    </span>
  )
}

// MARK: Mini board

/**
 * A small static board with the real art: the position of `fen`, an optional highlighted square
 * (class tint at 55 %) with a badge on its corner. No coordinates, no interaction.
 */
export function MiniBoard({
  fen,
  size,
  orientation = 'w',
  highlight,
  badge,
  tint,
}: {
  fen: string
  size: number
  orientation?: Color
  highlight?: Square
  badge?: MoveClass
  /** The highlight's colour when it isn't a move class (a last move). */
  tint?: string
}) {
  const look = useBoardLook()
  const pieces = Position.parse(fen)?.pieces ?? []
  const cell = size / 8
  const squares: ReactNode[] = []
  if (!look.colors.texture) {
    for (let i = 0; i < 64; i++) {
      const file = i % 8
      const row = Math.floor(i / 8)
      const square = orientation === 'w' ? `${'abcdefgh'[file]}${8 - row}` : `${'abcdefgh'[7 - file]}${row + 1}`
      squares.push(<rect key={i} x={file} y={row} width={1} height={1} fill={isLightSquare(square) ? look.colors.light : look.colors.dark} />)
    }
  }
  const hl = highlight ? BoardGeometry.rect(highlight, orientation, size) : undefined
  return (
    <div className={s.mini} style={{ width: size, height: size }} aria-hidden>
      <div className={s.miniBoard} style={{ backgroundImage: look.colors.texture ? `url(${look.colors.texture})` : undefined }}>
        {!look.colors.texture && (
          <svg viewBox="0 0 8 8" width={size} height={size} shapeRendering="crispEdges">
            {squares}
          </svg>
        )}
        {hl && (
          <span
            className={s.miniTint}
            style={{ left: hl.x, top: hl.y, width: hl.width, height: hl.height, background: tint ?? moveClassColor(badge ?? 'blunder') }}
          />
        )}
        {pieces.map((p) => {
          const r = BoardGeometry.rect(p.square, orientation, size)
          return (
            <img key={p.square} src={look.piece(`${p.color}${p.kind}`)} alt="" draggable={false} style={{ left: r.x, top: r.y, width: cell, height: cell }} />
          )
        })}
      </div>
      {hl && badge && <MoveBadge moveClass={badge} scale={0.82} className={s.miniBadge} style={{ left: hl.x + hl.width - 1 - 13, top: hl.y + 1 - 13 }} />}
    </div>
  )
}

// MARK: Misc

/** An inline failure with one action (engine retry, close without saving); no alerts. */
export function InlineErrorRow({ message, actionTitle, onAction }: { message: string; actionTitle: string; onAction: () => void }) {
  return (
    <div className={s.inlineError}>
      <span>{message}</span>
      <TextButton title={actionTitle} onClick={onAction} accent />
    </div>
  )
}

/** Elo as plain mono digits. */
export function Elo({ value, className }: { value: number; className?: string }) {
  return <span className={`${s.elo} ${className ?? ''}`}>{integer(value)}</span>
}

/** Segmented control (system style): equal segments, the selected one raised. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: readonly { value: T; title: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className={s.segmented} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? s.segmentOn : undefined}
          onClick={() => onChange(o.value)}
        >
          {o.title}
        </button>
      ))}
    </div>
  )
}
