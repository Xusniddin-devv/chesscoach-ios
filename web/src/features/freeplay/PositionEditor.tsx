// Port of App/Features/Freeplay/PositionEditorView.swift: the visual position editor (no FEN on
// screen): the board, a tray of the 12 pieces and an eraser, side to move, castling, "Clear board"
// / "Start position", and one inline message when the position can't be analysed. Pick a piece
// and tap squares to place it (the same piece again removes it), drag pieces around the board,
// drag one off the board to remove it, or drag from the tray onto a square.
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { BoardGeometry } from '../../core/display/BoardGeometry'
import type { Color, Square } from '../../core/rules/Rules'
import {
  BoardSetup,
  availableCastling,
  cloneSetup,
  effectiveCastling,
  sameSetupPiece,
  setupFen,
  setupFromFen,
  setupPiece,
  TRAY_KINDS,
  type CastlingRight,
  type SetupPiece,
} from '../../core/setup/BoardSetup'
import { PositionValidator, problemMessage } from '../../core/setup/PositionValidator'
import { t } from '../../i18n'
import { useBoardLook } from '../../ui/board/BoardLook'
import { promotionName } from '../../ui/board/Board'
import { Icon, PrimaryButton, QuietButton, Segmented } from '../../ui/components'
import { vibrate } from '../../ui/haptics'
import { NavHeader, RoundButton } from '../../ui/NavHeader'
import { Board } from '../../ui/board/Board'
import { PieceTracker } from '../../core/display/PieceTracker'
import s from './Freeplay.module.css'

type Tool = { kind: 'piece'; piece: SetupPiece } | { kind: 'eraser' }

function sameTool(a: Tool | undefined, b: Tool | undefined): boolean {
  if (!a || !b) return false
  if (a.kind === 'eraser' || b.kind === 'eraser') return a.kind === b.kind
  return sameSetupPiece(a.piece, b.piece)
}

/** Places `piece`; a king moves rather than doubles (the other king of its colour leaves). */
function place(setup: BoardSetup, piece: SetupPiece, square: Square): BoardSetup {
  const next = cloneSetup(setup)
  if (piece.kind === 'k') {
    for (const [sq, p] of Object.entries(next.pieces)) if (sameSetupPiece(p, piece) && sq !== square) delete next.pieces[sq]
  }
  next.pieces[square] = piece
  return next
}

function remove(setup: BoardSetup, square: Square): BoardSetup {
  const next = cloneSetup(setup)
  delete next.pieces[square]
  return next
}

interface Drag {
  pointerId: number
  piece: SetupPiece
  /** Undefined: from the tray. */
  from?: Square
  startX: number
  startY: number
  moved: boolean
  /** Pressed on an empty square: a tap only. */
  empty: boolean
}

export function PositionEditor({ fen, onAnalyse, onCancel }: { fen: string; onAnalyse: (fen: string) => void; onCancel: () => void }) {
  const look = useBoardLook()
  const [setup, setSetupState] = useState<BoardSetup>(() => setupFromFen(fen) ?? BoardSetup.start)
  const [orientation, setOrientation] = useState<Color>('w')
  const [tool, setTool] = useState<Tool>()
  const [ghost, setGhost] = useState<{ piece: SetupPiece; from?: Square; x: number; y: number }>()
  const drag = useRef<Drag | undefined>(undefined)
  const boardRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const [side, setSide] = useState(0)

  useLayoutEffect(() => {
    const el = areaRef.current
    if (!el) return
    const update = () => {
      const r = el.getBoundingClientRect()
      setSide(Math.floor(Math.min(r.width - 16, r.height)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const setSetup = (next: BoardSetup) => {
    setSetupState(next)
    vibrate('tick')
  }

  const problems = PositionValidator.problems(setup)
  // The piece being dragged leaves its square while it follows the finger.
  const shownFen = setupFen(ghost?.from ? remove(setup, ghost.from) : setup)
  const tracker = PieceTracker.fromFen(shownFen)

  const squareAt = (x: number, y: number): Square | undefined => {
    const r = boardRef.current?.getBoundingClientRect()
    if (!r) return undefined
    return BoardGeometry.square({ x: x - r.left, y: y - r.top }, orientation, r.width)
  }

  const select = (next: Tool) => setTool(sameTool(tool, next) ? undefined : next)

  // Board: tap applies the tool; a drag moves a piece (off the board removes it).
  const onBoardDown = (e: ReactPointerEvent) => {
    const square = squareAt(e.clientX, e.clientY)
    if (!square) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const piece = setup.pieces[square]
    drag.current = {
      pointerId: e.pointerId,
      piece: piece ?? setupPiece('w', 'p'),
      from: piece ? square : undefined,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      empty: !piece,
    }
  }

  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    if (d.empty) return
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6) d.moved = true
    if (d.moved) setGhost({ piece: d.piece, from: d.from, x: e.clientX, y: e.clientY })
  }

  const onBoardUp = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = undefined
    setGhost(undefined)
    const target = squareAt(e.clientX, e.clientY)
    if (d.moved && d.from) {
      if (target === d.from) return
      let next = remove(setup, d.from)
      if (target) next = place(next, d.piece, target)
      setSetup(next)
      return
    }
    const square = target
    if (!square) return
    if (tool?.kind === 'piece') {
      setSetup(sameSetupPiece(setup.pieces[square], tool.piece) ? remove(setup, square) : place(setup, tool.piece, square))
    } else if (tool?.kind === 'eraser') {
      if (setup.pieces[square]) setSetup(remove(setup, square))
    }
  }

  // Tray: a tap picks the piece as the tool; a drag carries it onto a square.
  const onTrayDown = (e: ReactPointerEvent, piece: SetupPiece) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointerId: e.pointerId, piece, startX: e.clientX, startY: e.clientY, moved: false, empty: false }
  }
  const onTrayUp = (e: ReactPointerEvent, piece: SetupPiece) => {
    const d = drag.current
    if (!d || d.pointerId !== e.pointerId) return
    drag.current = undefined
    setGhost(undefined)
    if (!d.moved) {
      select({ kind: 'piece', piece })
      return
    }
    const target = squareAt(e.clientX, e.clientY)
    if (target) setSetup(place(setup, piece, target))
  }

  const toggleCastling = (right: CastlingRight) => {
    const next = cloneSetup(setup)
    if (next.castling.has(right)) next.castling.delete(right)
    else next.castling.add(right)
    setSetupState(next)
  }
  const available = availableCastling(setup)
  const effective = effectiveCastling(setup)
  const castleChip = (right: CastlingRight, title: string, spoken: string) => (
    <button
      type="button"
      className={`${s.castleChip} ${effective.has(right) ? s.castleOn : ''}`}
      disabled={!available.has(right)}
      aria-pressed={effective.has(right)}
      aria-label={spoken}
      onClick={() => toggleCastling(right)}
    >
      {title}
    </button>
  )

  const ghostSize = (side / 8) * 1.2

  return (
    <div className={s.editor} role="dialog" aria-label={t('Edit position')} data-testid="position-editor">
      <NavHeader
        title={t('Edit position')}
        onBack={onCancel}
        closeIcon
        trailing={<RoundButton icon="flip" label={t('Flip board')} onClick={() => setOrientation(orientation === 'w' ? 'b' : 'w')} />}
      />
      <div className={s.editorBody}>
        <div ref={areaRef} className={s.editorBoardArea}>
          {side > 0 && (
            <div
              ref={boardRef}
              className={s.editorBoard}
              style={{ width: side, height: side }}
              onPointerDown={onBoardDown}
              onPointerMove={onMove}
              onPointerUp={onBoardUp}
              onPointerCancel={() => {
                drag.current = undefined
                setGhost(undefined)
              }}
              aria-label={t('Board, %lld pieces', Object.keys(setup.pieces).length)}
              data-testid="editor-board"
            >
              <Board tracker={tracker} fen={shownFen} orientation={orientation} interactive={false} size={side} onMove={() => false} />
            </div>
          )}
        </div>
        <div className={s.editorControls}>
          <div className={s.tray}>
            <div className={s.trayRows}>
              {(['w', 'b'] as Color[]).map((color) => (
                <div key={color} className={s.trayRow}>
                  {TRAY_KINDS.map((kind) => {
                    const piece = setupPiece(color, kind)
                    const on = sameTool(tool, { kind: 'piece', piece })
                    return (
                      <button
                        key={kind}
                        type="button"
                        className={`${s.trayCell} ${on ? s.toolOn : ''}`}
                        aria-label={promotionName(kind, color)}
                        aria-pressed={on}
                        data-testid={`tray-${color}${kind}`}
                        onPointerDown={(e) => onTrayDown(e, piece)}
                        onPointerMove={onMove}
                        onPointerUp={(e) => onTrayUp(e, piece)}
                      >
                        <img src={look.piece(`${color}${kind}`)} alt="" draggable={false} />
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
            <button
              type="button"
              className={`${s.eraser} ${tool?.kind === 'eraser' ? s.toolOn : ''}`}
              aria-label={t('Eraser')}
              aria-pressed={tool?.kind === 'eraser'}
              onClick={() => select({ kind: 'eraser' })}
            >
              <Icon name="eraser" size={22} />
            </button>
          </div>
          <Segmented
            label={t('Side to move')}
            value={setup.sideToMove}
            onChange={(c) => setSetupState({ ...cloneSetup(setup), sideToMove: c })}
            options={[
              { value: 'w', title: t('White to move') },
              { value: 'b', title: t('Black to move') },
            ]}
          />
          <div className={s.castleRow}>
            <span className={s.castleLabel}>{t('White can castle')}</span>
            {castleChip('K', t('Kingside'), t('White castles kingside'))}
            {castleChip('Q', t('Queenside'), t('White castles queenside'))}
          </div>
          <div className={s.castleRow}>
            <span className={s.castleLabel}>{t('Black can castle')}</span>
            {castleChip('k', t('Kingside'), t('Black castles kingside'))}
            {castleChip('q', t('Queenside'), t('Black castles queenside'))}
          </div>
          <div className={s.quietRow}>
            <QuietButton title={t('Clear board')} onClick={() => setSetup(BoardSetup.empty)} testId="editor-clear" />
            <QuietButton title={t('Start position')} onClick={() => setSetup(BoardSetup.start)} testId="editor-start" />
          </div>
          <div className={s.message} role="status" data-testid="editor-message">
            {problems.length > 0 ? (
              <>
                <span className={s.problemDot} />
                <span className={s.problem}>{problemMessage(problems[0])}</span>
              </>
            ) : (
              <span>{tool ? t('Ready to analyse.') : t('Pick a piece below, then tap a square.')}</span>
            )}
          </div>
          <PrimaryButton title={t('Analyse this position')} disabled={problems.length > 0} onClick={() => onAnalyse(setupFen(setup))} testId="editor-analyse" />
        </div>
      </div>
      {ghost && (
        <img
          className={s.ghost}
          src={look.piece(`${ghost.piece.color}${ghost.piece.kind}`)}
          alt=""
          style={{ left: ghost.x - ghostSize / 2, top: ghost.y - ghostSize / 2, width: ghostSize, height: ghostSize }}
        />
      )}
    </div>
  )
}
