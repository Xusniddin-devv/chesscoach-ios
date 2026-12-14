// Port of App/Features/Shared/GameBoardScaffold.swift: the board screen shared by Play, Review,
// Guess and the analysis board.
//
// Phone (< 900 px): top to bottom move strip, opponent bar, board, user bar, status line, centred
// between the header (if any) and the flat action bar; the board is as wide as the screen allows
// (minus 8 px each side, where the eval bar lives). A bottom card either replaces the action bar
// (Play's coach card) or sits just above it (Review's explanation); the board never goes under
// it: `BoardStackGeometry` shrinks the board / moves the stack up.
//
// Desktop (≥ 900 px): the board on the left sized to the viewport height with the player bars
// above and below it; a panel on the right with the moves, the status line, the card and the
// action bar. From 1280 px three columns like Lichess: the header, both players and the card
// (coach card, explanation) on the left, the board in the middle, moves, status and the action
// bar on the right.
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AvatarImage, tierAvatar } from '../../ui/components'
import { integer } from '../../ui/format'
import { useIsBoardWide, useIsDesktop } from '../../ui/observable'
import { boardStackGeometry } from './BoardStackGeometry'
import { GameActionBar, MoveStrip, PlayerBar, StatusLine, type MoveStripItem, type PlayerBarModel, type StatusAccessory } from './GameParts'
import s from './GameBoardScaffold.module.css'

export type CardPlacement = 'replacesBar' | 'aboveBar'

export interface GameBoardScaffoldProps {
  moves: readonly MoveStripItem[]
  startFen: string
  currentPly: number | undefined
  onSelectPly: (ply: number | undefined) => void
  top: PlayerBarModel
  bottom: PlayerBarModel
  status?: string
  statusAccessory?: StatusAccessory
  /** The board at a side length in px. */
  board: (side: number) => ReactNode
  /** GameAction cells. */
  actions: ReactNode
  card?: ReactNode
  cardPlacement?: CardPlacement
  /** A navigation header (back button, title) above the stack. */
  header?: ReactNode
  /** Desktop's left column: what to show under the header (default: both players). */
  info?: ReactNode
}

const MARGIN = 8
const STRIP = 36 + 8
const BAR = 44
const STATUS = 30 + 8
/** Room always kept for a card above the bar, so the board stays put while stepping. */
const ABOVE_BAR_RESERVE = 146

function useSize<T extends HTMLElement>(): [RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const r = el.getBoundingClientRect()
      setSize((old) => (old.width === r.width && old.height === r.height ? old : { width: r.width, height: r.height }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size]
}

export function GameBoardScaffold(props: GameBoardScaffoldProps) {
  const desktop = useIsDesktop()
  const wide = useIsBoardWide()
  return desktop ? wide ? <WideScaffold {...props} /> : <DesktopScaffold {...props} /> : <PhoneScaffold {...props} />
}

function PhoneScaffold(p: GameBoardScaffoldProps) {
  const placement = p.cardPlacement ?? 'replacesBar'
  const [regionRef, region] = useSize<HTMLDivElement>()
  const [barRef, bar] = useSize<HTMLDivElement>()
  const [cardRef, card] = useSize<HTMLDivElement>()
  const cardShown = p.card != null && card.height > 0
  const hidesBar = cardShown && placement === 'replacesBar'

  let covered = 0
  if (placement === 'aboveBar') covered = cardShown ? Math.max(card.height + 2 * MARGIN, ABOVE_BAR_RESERVE) : ABOVE_BAR_RESERVE
  else if (cardShown) covered = card.height + MARGIN - bar.height + MARGIN

  const g = boardStackGeometry({
    width: region.width,
    height: region.height,
    margin: MARGIN,
    above: STRIP + BAR,
    below: BAR + STATUS,
    covered,
    kept: placement === 'aboveBar' ? BAR : 0,
    movesFirst: placement === 'aboveBar',
  })
  const ready = region.width > 0 && region.height > 0

  return (
    <div className={s.phone}>
      {p.header}
      <div ref={regionRef} className={s.region}>
        {ready && (
          <div className={s.stack} style={{ transform: `translateY(${g.top}px)` }}>
            <div className={s.stripRow}>
              <MoveStrip items={p.moves} startFen={p.startFen} currentPly={p.currentPly} onSelect={(ply) => p.onSelectPly(ply)} />
            </div>
            <PlayerBar model={p.top} />
            <div className={s.boardSlot} style={{ height: g.side }}>
              {p.board(Math.floor(g.side))}
            </div>
            <PlayerBar model={p.bottom} hidden={hidesBar} />
            <StatusLine text={p.status} accessory={p.statusAccessory} onBackToLive={() => p.onSelectPly(undefined)} hidden={cardShown} />
          </div>
        )}
      </div>
      <div ref={barRef} className={s.bar} style={{ opacity: hidesBar ? 0 : 1, pointerEvents: hidesBar ? 'none' : undefined }} aria-hidden={hidesBar}>
        <GameActionBar>{p.actions}</GameActionBar>
      </div>
      <div
        className={s.cardLayer}
        style={{ bottom: placement === 'aboveBar' ? bar.height + MARGIN : `calc(${MARGIN}px + env(safe-area-inset-bottom))` }}
      >
        <div ref={cardRef}>{p.card}</div>
      </div>
    </div>
  )
}

function DesktopScaffold(p: GameBoardScaffoldProps) {
  const placement = p.cardPlacement ?? 'replacesBar'
  const [colRef, col] = useSize<HTMLDivElement>()
  const side = Math.max(0, Math.floor(Math.min(col.width - 2 * 24, col.height - 2 * BAR - 2 * 24)))
  const hidesBar = p.card != null && placement === 'replacesBar'
  return (
    <div className={s.desktop}>
      <div ref={colRef} className={s.boardColumn}>
        {side > 0 && (
          <div className={s.boardStack} style={{ width: side }}>
            <PlayerBar model={p.top} />
            <div className={s.boardSlot} style={{ height: side }}>
              {p.board(side)}
            </div>
            <PlayerBar model={p.bottom} />
          </div>
        )}
      </div>
      <aside className={s.panel}>
        {p.header}
        <div className={s.panelMoves}>
          <MoveStrip items={p.moves} startFen={p.startFen} currentPly={p.currentPly} onSelect={(ply) => p.onSelectPly(ply)} wrap />
        </div>
        <StatusLine text={p.status} accessory={p.statusAccessory} onBackToLive={() => p.onSelectPly(undefined)} />
        {p.card != null && <div className={s.panelCard}>{p.card}</div>}
        {!hidesBar && (
          <div className={s.panelBar}>
            <GameActionBar embedded>{p.actions}</GameActionBar>
          </div>
        )}
      </aside>
    </div>
  )
}

function WideScaffold(p: GameBoardScaffoldProps) {
  const placement = p.cardPlacement ?? 'replacesBar'
  const [colRef, col] = useSize<HTMLDivElement>()
  const side = Math.max(0, Math.floor(Math.min(col.width - 2 * 24, col.height - 2 * BAR - 2 * 24)))
  const hidesBar = p.card != null && placement === 'replacesBar'
  return (
    <div className={s.wide}>
      <aside className={s.info}>
        {p.header}
        {p.info ?? <Players top={p.top} bottom={p.bottom} />}
        {p.card != null && <div className={s.infoCard}>{p.card}</div>}
      </aside>
      <div ref={colRef} className={s.boardColumn}>
        {side > 0 && (
          <div className={s.boardStack} style={{ width: side }}>
            <PlayerBar model={p.top} />
            <div className={s.boardSlot} style={{ height: side }}>
              {p.board(side)}
            </div>
            <PlayerBar model={p.bottom} />
          </div>
        )}
      </div>
      <aside className={s.side}>
        <div className={s.panelMoves}>
          <MoveStrip items={p.moves} startFen={p.startFen} currentPly={p.currentPly} onSelect={(ply) => p.onSelectPly(ply)} wrap />
        </div>
        <StatusLine text={p.status} accessory={p.statusAccessory} onBackToLive={() => p.onSelectPly(undefined)} />
        {!hidesBar && (
          <div className={s.panelBar}>
            <GameActionBar embedded>{p.actions}</GameActionBar>
          </div>
        )}
      </aside>
    </div>
  )
}

/** The left column's game card: both players, the opponent first. */
function Players({ top, bottom }: { top: PlayerBarModel; bottom: PlayerBarModel }) {
  return (
    <div className={s.players} data-testid="players-card">
      {[top, bottom].map((m, i) => (
        <div key={i} className={s.player}>
          <AvatarImage src={m.avatar ?? tierAvatar('pawn')} size={i === 0 ? 64 : 44} />
          <span className={s.playerText}>
            <span className={i === 0 ? s.playerNameBig : s.playerName}>{m.name}</span>
            {m.elo !== undefined && <span className={s.playerElo}>{integer(m.elo)}</span>}
          </span>
        </div>
      ))}
    </div>
  )
}
