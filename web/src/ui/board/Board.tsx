// Port of App/Board/BoardView.swift. Squares are one flat SVG (or the look's texture); highlights,
// tints, legal-move hints and coordinates are absolutely placed in square units; pieces are <img>s
// keyed by `TrackedPiece.id` and placed with `transform`, so a move (or stepping through history)
// slides the same element to its new square on the compositor. Tap-to-move and drag-and-drop go
// through `BoardInteraction` with pointer events (mouse, pen and touch alike); while dragging,
// the piece follows the finger through direct style writes, not React renders, so it stays
// smooth on a mid-range phone.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { BoardGeometry } from '../../core/display/BoardGeometry'
import type { PieceTracker, TrackedPiece } from '../../core/display/PieceTracker'
import type { MoveClass } from '../../core/analysis/MoveClass'
import { Position, isLightSquare, type Color, type PieceKind, type Square } from '../../core/rules/Rules'
import { t } from '../../i18n'
import { MoveBadge, moveClassColor } from '../components'
import { vibrate } from '../haptics'
import { ARROW_ROUNDING, arrowPoints } from './arrow'
import { BoardInteraction, type TapResult } from './BoardInteraction'
import { useBoardLook, type ThemeColors } from './BoardLook'
import { PromotionPicker } from './PromotionPicker'
import s from './Board.module.css'

export interface BoardArrow {
  from: Square
  to: Square
  /** Any CSS colour; drawn at 85 %. */
  color: string
}

export interface BoardProps {
  tracker: PieceTracker
  fen: string
  orientation: Color
  /** The side to move in `fen` may move (the caller decides whose turn it is). */
  interactive: boolean
  /** Side length in CSS px. */
  size: number
  lastMove?: { from: Square; to: Square }
  /** Destination tints by move class, or any CSS colour (drawn at 45 %). */
  squareTint?: Partial<Record<Square, MoveClass | `var(${string})` | `#${string}`>>
  badges?: Partial<Record<Square, MoveClass>>
  arrows?: BoardArrow[]
  /** UCI (with a promotion suffix once the picker is answered); true when accepted. */
  onMove: (uci: string) => boolean
}

const TINT_OPACITY = 0.45
const BADGE_OVERHANG = 6
const BADGE_DIAMETER = 26
const LIFT_DISTANCE = 4
const LIFT_SCALE = 1.2

const FILES = 'abcdefgh'

function squareTransform(square: Square, orientation: Color): string {
  const r = BoardGeometry.rect(square, orientation, 8)
  return `translate(${r.x * 100}%, ${r.y * 100}%)`
}

function boxStyle(square: Square, orientation: Color) {
  const r = BoardGeometry.rect(square, orientation, 8)
  return { left: `${r.x * 12.5}%`, top: `${r.y * 12.5}%` }
}

/** The flat squares as one SVG (both orientations put a light square top-left). */
const Squares = memo(function Squares({ colors }: { colors: ThemeColors }) {
  if (colors.texture) return <div className={s.texture} style={{ backgroundImage: `url(${colors.texture})` }} />
  const rects = []
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      if ((row + col) % 2 === 1) rects.push(<rect key={`${row}${col}`} x={col} y={row} width={1} height={1} />)
    }
  }
  return (
    <svg className={s.squares} viewBox="0 0 8 8" preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden>
      <rect width={8} height={8} fill={colors.light} />
      <g fill={colors.dark}>{rects}</g>
    </svg>
  )
})

const Coordinates = memo(function Coordinates({ orientation, colors }: { orientation: Color; colors: ThemeColors }) {
  const labels = []
  const leftFile = orientation === 'w' ? 'a' : 'h'
  const bottomRank = orientation === 'w' ? '1' : '8'
  for (let rank = 1; rank <= 8; rank++) {
    const sq = `${leftFile}${rank}`
    labels.push(
      <span key={`r${rank}`} className={s.rankLabel} style={{ ...boxStyle(sq, orientation), color: isLightSquare(sq) ? colors.dark : colors.light }}>
        {rank}
      </span>,
    )
  }
  for (const f of FILES) {
    const sq = `${f}${bottomRank}`
    labels.push(
      <span key={`f${f}`} className={s.fileLabel} style={{ ...boxStyle(sq, orientation), color: isLightSquare(sq) ? colors.dark : colors.light }}>
        {f}
      </span>,
    )
  }
  return <>{labels}</>
})

interface DragState {
  pointerId: number
  from: Square
  startX: number
  startY: number
  lifted: boolean
  wasSelected: boolean
  el: HTMLElement | undefined
}

export function Board(props: BoardProps) {
  const { tracker, fen, orientation, interactive, size, lastMove, squareTint, badges, arrows, onMove } = props
  const look = useBoardLook()
  const rootRef = useRef<HTMLDivElement>(null)
  const pieceEls = useRef(new Map<number, HTMLImageElement>())
  const interaction = useRef(new BoardInteraction())
  const drag = useRef<DragState | undefined>(undefined)
  /** Square pressed on an empty square / enemy piece: a tap on release. */
  const pressed = useRef<{ pointerId: number; square: Square } | undefined>(undefined)
  const [, setSelectionVersion] = useState(0)
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; color: Color }>()
  const cell = size / 8

  const position = useMemo(() => Position.parse(fen), [fen])
  const sideToMove = position?.sideToMove ?? 'w'

  // A new position or a locked board drops any selection, drag or open promotion.
  useEffect(() => {
    interaction.current.clear()
    const d = drag.current
    if (d?.el) {
      d.el.style.transition = ''
      d.el.style.zIndex = ''
    }
    drag.current = undefined
    pressed.current = undefined
    setPromotion(undefined)
    setSelectionVersion((v) => v + 1)
  }, [fen, interactive])

  const rerender = useCallback(() => setSelectionVersion((v) => v + 1), [])

  const commit = useCallback(
    (uci: string): boolean => {
      const accepted = onMove(uci)
      if (accepted) vibrate('light')
      return accepted
    },
    [onMove],
  )

  /** Returns false when a move was refused by the screen. */
  const handle = useCallback(
    (result: TapResult): boolean => {
      let accepted = true
      switch (result.kind) {
        case 'move':
          accepted = commit(result.uci)
          break
        case 'needsPromotion':
          setPromotion({ from: result.from, to: result.to, color: sideToMove })
          break
        default:
          break
      }
      rerender()
      return accepted
    },
    [commit, rerender, sideToMove],
  )

  const squareAt = (clientX: number, clientY: number): Square | undefined => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return undefined
    return BoardGeometry.square({ x: clientX - rect.left, y: clientY - rect.top }, orientation, rect.width)
  }

  const elementAt = (square: Square): HTMLImageElement | undefined => {
    const tracked = tracker.pieces.find((p) => p.square === square)
    return tracked ? pieceEls.current.get(tracked.id) : undefined
  }

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive || promotion || (e.pointerType === 'mouse' && e.button !== 0)) return
    const square = squareAt(e.clientX, e.clientY)
    if (!square || !position) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const piece = position.piece(square)
    if (piece && piece.color === sideToMove) {
      const wasSelected = interaction.current.selected === square
      if (!wasSelected) {
        // A press on a target captures instead of selecting the piece there (own pieces never are targets).
        interaction.current.tap(square, fen, sideToMove)
        rerender()
      }
      drag.current = { pointerId: e.pointerId, from: square, startX: e.clientX, startY: e.clientY, lifted: false, wasSelected, el: elementAt(square) }
    } else {
      pressed.current = { pointerId: e.pointerId, square }
    }
  }

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    if (!d.lifted && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > LIFT_DISTANCE) {
      d.lifted = true
      if (d.el) {
        d.el.style.transition = 'none'
        d.el.style.zIndex = '5'
      }
    }
    if (d.lifted && d.el) {
      const rect = rootRef.current!.getBoundingClientRect()
      const x = e.clientX - rect.left - cell / 2
      const y = e.clientY - rect.top - cell / 2
      d.el.style.transform = `translate(${x}px, ${y}px) scale(${LIFT_SCALE})`
    }
  }

  const settle = (el: HTMLElement | undefined, square: Square) => {
    if (!el) return
    el.style.transition = ''
    el.style.zIndex = ''
    el.style.transform = squareTransform(square, orientation)
  }

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d && d.pointerId === e.pointerId) {
      drag.current = undefined
      if (!d.lifted) {
        // A press without travel is a tap: pressing a piece selected it already; pressing the
        // piece that was selected before deselects it.
        if (d.wasSelected) {
          interaction.current.clear()
          rerender()
        }
        return
      }
      const target = squareAt(e.clientX, e.clientY)
      const result = target ? interaction.current.drop(d.from, target, fen, sideToMove) : interaction.current.clear()
      settle(d.el, result.kind === 'move' ? target! : d.from)
      if (!handle(result)) settle(d.el, d.from)
      return
    }
    const p = pressed.current
    if (p && p.pointerId === e.pointerId) {
      pressed.current = undefined
      const square = squareAt(e.clientX, e.clientY)
      if (square) handle(interaction.current.tap(square, fen, sideToMove))
    }
  }

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d && d.pointerId === e.pointerId) {
      settle(d.el, d.from)
      drag.current = undefined
    }
    pressed.current = undefined
  }

  // Highlights: last move and the selected piece (accent 30 %), or the class tint (45 %).
  const highlighted = new Set<Square>()
  if (lastMove) {
    highlighted.add(lastMove.from)
    highlighted.add(lastMove.to)
  }
  const selected = interaction.current.selected
  if (selected) highlighted.add(selected)
  const occupied = new Set(tracker.pieces.map((p) => p.square))

  const marks = []
  for (const sq of highlighted) {
    if (squareTint?.[sq]) continue
    marks.push(<span key={`h${sq}`} className={s.highlight} style={boxStyle(sq, orientation)} />)
  }
  for (const [sq, cls] of Object.entries(squareTint ?? {})) {
    if (!cls) continue
    marks.push(<span key={`t${sq}`} className={s.tint} style={{ ...boxStyle(sq, orientation), background: cls.startsWith('var(') || cls.startsWith('#') ? cls : moveClassColor(cls as MoveClass), opacity: TINT_OPACITY }} />)
  }
  const hints = interaction.current.targets.map((sq) => (
    <span key={`d${sq}`} className={occupied.has(sq) ? s.captureHint : s.moveHint} style={boxStyle(sq, orientation)} />
  ))

  const badgeEls = Object.entries(badges ?? {}).map(([sq, cls]) => {
    if (!cls) return null
    const r = BoardGeometry.rect(sq, orientation, size)
    const radius = BADGE_DIAMETER / 2
    const x = Math.min(r.x + r.width + BADGE_OVERHANG - radius, size - radius)
    const y = Math.max(r.y - BADGE_OVERHANG + radius, radius)
    return <MoveBadge key={`b${sq}`} moveClass={cls} className={s.badge} style={{ left: x - radius, top: y - radius }} />
  })

  return (
    <div
      ref={rootRef}
      className={`${s.board} ${interactive ? s.interactive : ''}`}
      style={{ width: size, height: size }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      data-testid="board"
      data-orientation={orientation}
      data-fen={fen}
    >
      <div className={s.clip}>
        <Squares colors={look.colors} />
        {marks}
        {look.coordinates && <Coordinates orientation={orientation} colors={look.colors} />}
        {hints}
      </div>
      <Pieces tracker={tracker} orientation={orientation} pieceUrl={look.piece} register={pieceEls.current} />
      {arrows && arrows.length > 0 && (
        <svg className={s.arrows} viewBox="0 0 8 8" aria-hidden>
          {arrows.map((a) => {
            const pts = arrowPoints(a.from, a.to, orientation)
            if (pts.length === 0) return null
            const d = pts.map((p) => p.join(',')).join(' ')
            return (
              <g key={`${a.from}${a.to}`} opacity={0.85}>
                <polygon points={d} fill={a.color} stroke={a.color} strokeWidth={ARROW_ROUNDING} strokeLinejoin="round" />
              </g>
            )
          })}
        </svg>
      )}
      {badgeEls}
      {promotion && (
        <PromotionPicker
          color={promotion.color}
          onPick={(kind: PieceKind) => {
            const p = promotion
            setPromotion(undefined)
            commit(p.from + p.to + kind)
          }}
          onCancel={() => setPromotion(undefined)}
        />
      )}
    </div>
  )
}

const Pieces = memo(function Pieces({
  tracker,
  orientation,
  pieceUrl,
  register,
}: {
  tracker: PieceTracker
  orientation: Color
  pieceUrl: (code: string) => string
  register: Map<number, HTMLImageElement>
}) {
  return (
    <div className={s.pieces}>
      {tracker.pieces.map((p: TrackedPiece) => (
        <img
          key={p.id}
          ref={(el) => {
            if (el) register.set(p.id, el)
            else register.delete(p.id)
          }}
          className={s.piece}
          src={pieceUrl(`${p.piece.color}${p.piece.kind}`)}
          alt={pieceName(p.piece.color, p.piece.kind, p.square)}
          draggable={false}
          data-square={p.square}
          style={{ transform: squareTransform(p.square, orientation) }}
        />
      ))}
    </div>
  )
})

function pieceName(color: Color, kind: PieceKind, square: Square): string {
  return `${promotionName(kind, color)}, ${square}`
}

/** "White queen": colour and piece as one phrase so each language can word it. */
export function promotionName(kind: PieceKind, color: Color): string {
  const w = color === 'w'
  switch (kind) {
    case 'k': return w ? t('White king') : t('Black king')
    case 'q': return w ? t('White queen') : t('Black queen')
    case 'r': return w ? t('White rook') : t('Black rook')
    case 'b': return w ? t('White bishop') : t('Black bishop')
    case 'n': return w ? t('White knight') : t('Black knight')
    case 'p': return w ? t('White pawn') : t('Black pawn')
  }
}
