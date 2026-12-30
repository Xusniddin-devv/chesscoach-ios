// Ports of App/Features/Shared: MoveStrip, PlayerBar, the status line and GameActionBar.
import { useEffect, useRef, type ReactNode } from 'react'
import { moveClassGlyph, moveClassLabel, type MoveClass } from '../../core/analysis/MoveClass'
import { t } from '../../i18n'
import { AvatarImage, Icon, moveClassColor, tierAvatar } from '../../ui/components'
import { useBoardLook } from '../../ui/board/BoardLook'
import { integer, percent } from '../../ui/format'
import s from './GameParts.module.css'

// MARK: Move strip

export interface MoveStripItem {
  ply: number
  san: string
  moveClass?: MoveClass
  /** Review: a move of a line tried on the board (not the game), drawn on a quiet tile. */
  isBranch?: boolean
}

interface MoveGroup {
  number: number
  white?: MoveStripItem
  black?: MoveStripItem
}

/** One numbered move: White's ply and Black's reply; a Black-first game opens with "5…". */
export function moveGroups(items: readonly MoveStripItem[], startFen: string): MoveGroup[] {
  const fields = startFen.split(' ')
  const blackFirst = fields[1] === 'b'
  let number = Number(fields[5]) || 1
  const out: MoveGroup[] = []
  let index = 0
  if (blackFirst && items.length > 0) {
    out.push({ number, black: items[0] })
    number += 1
    index = 1
  }
  while (index < items.length) {
    out.push({ number, white: items[index], black: items[index + 1] })
    number += 1
    index += 2
  }
  return out
}

/**
 * The game's moves in one horizontal, scrollable line ("1. e4 e5 2. Nf3 …"); `wrap` lays them out
 * in rows instead (desktop panel). The current ply carries an accent underline and stays in view.
 */
export function MoveStrip({
  items,
  startFen,
  currentPly,
  onSelect,
  wrap = false,
}: {
  items: readonly MoveStripItem[]
  startFen: string
  currentPly: number | undefined
  onSelect: (ply: number) => void
  wrap?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    const el = currentPly !== undefined ? root.querySelector<HTMLElement>(`[data-ply="${currentPly}"]`) : null
    if (el) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
    else if (currentPly === undefined && !wrap) root.scrollTo({ left: 0 })
  }, [currentPly, items.length, wrap])

  return (
    <div ref={ref} className={wrap ? s.stripWrap : s.strip} role="list" aria-label={t('Moves')} data-testid="move-strip">
      {items.length === 0 && <span className={s.noMoves}>{t('No moves yet')}</span>}
      {moveGroups(items, startFen).map((g) => (
        <span key={g.number} className={s.group} role="listitem">
          <span className={s.number}>{g.white ? `${g.number}.` : `${g.number}…`}</span>
          {g.white && <Ply item={g.white} current={g.white.ply === currentPly} onSelect={onSelect} />}
          {g.black && <Ply item={g.black} current={g.black.ply === currentPly} onSelect={onSelect} />}
        </span>
      ))}
    </div>
  )
}

function Ply({ item, current, onSelect }: { item: MoveStripItem; current: boolean; onSelect: (ply: number) => void }) {
  const label = (item.moveClass ? `${item.san}, ${moveClassLabel(item.moveClass)}` : item.san) + (item.isBranch ? t(', your line') : '')
  return (
    <button
      type="button"
      data-ply={item.ply}
      className={`${s.ply} ${current ? s.current : ''} ${item.isBranch ? s.branch : ''}`}
      aria-label={label}
      aria-current={current || undefined}
      onClick={() => onSelect(item.ply)}
    >
      {item.san}
      {item.moveClass && (
        <span className={s.glyph} style={{ color: moveClassColor(item.moveClass) }}>
          {moveClassGlyph(item.moveClass)}
        </span>
      )}
    </button>
  )
}

// MARK: Player bar

export interface PlayerBarModel {
  name: string
  elo?: number
  /** Image URL; undefined = the Pawn tier tile. */
  avatar?: string
  captured: string[]
  materialLead: number
}

/** One player above or below the board: avatar, name and Elo; captured pieces and lead. 44 px. */
export function PlayerBar({ model, hidden }: { model: PlayerBarModel; hidden?: boolean }) {
  return (
    <div className={s.playerBar} style={{ opacity: hidden ? 0 : 1 }} aria-hidden={hidden}>
      <AvatarImage src={model.avatar ?? tierAvatar('pawn')} size={32} />
      <span className={s.playerName}>{model.name}</span>
      {model.elo !== undefined && <span className={s.playerElo}>{integer(model.elo)}</span>}
      <span className={s.spacer} />
      <CapturedTray codes={model.captured} lead={model.materialLead} />
    </div>
  )
}

function CapturedTray({ codes, lead }: { codes: string[]; lead: number }) {
  const look = useBoardLook()
  const groups: { code: string; count: number }[] = []
  for (const code of codes) {
    const g = groups[groups.length - 1]
    if (g && g.code === code) g.count += 1
    else groups.push({ code, count: 1 })
  }
  return (
    <span className={s.tray} aria-hidden>
      {groups.map((g, i) => (
        <span key={i} className={s.trayGroup}>
          {Array.from({ length: g.count }, (_, j) => (
            <img key={j} src={look.piece(g.code)} alt="" draggable={false} />
          ))}
        </span>
      ))}
      {lead > 0 && <span className={s.lead}>+{lead}</span>}
    </span>
  )
}

// MARK: Status line

export type StatusAccessory =
  | { kind: 'backToLive'; hasNewMoves: boolean }
  | { kind: 'action'; title: string; run: () => void }
  | { kind: 'progress'; fraction: number }

/** One quiet line under the user bar with an optional trailing chip or action. */
export function StatusLine({
  text,
  accessory,
  onBackToLive,
  hidden,
}: {
  text?: string
  accessory?: StatusAccessory
  onBackToLive: () => void
  hidden?: boolean
}) {
  return (
    <div className={s.status} style={{ opacity: hidden ? 0 : 1 }} data-testid="status-line">
      <span className={s.statusText}>{text ?? ''}</span>
      {accessory?.kind === 'backToLive' && (
        <button type="button" className={s.backToLive} onClick={onBackToLive} aria-description={accessory.hasNewMoves ? t('New moves were played') : undefined}>
          {accessory.hasNewMoves && <span className={s.dot} />}
          {t('Back to live')}
        </button>
      )}
      {accessory?.kind === 'action' && (
        <button type="button" className={s.statusAction} onClick={accessory.run}>
          {accessory.title}
        </button>
      )}
      {accessory?.kind === 'progress' && (
        <span
          className={s.progress}
          role="progressbar"
          aria-label={t('Analysis progress')}
          aria-valuetext={percent(Math.min(Math.max(accessory.fraction, 0), 1))}
        >
          <span style={{ transform: `scaleX(${Math.min(Math.max(accessory.fraction, 0), 1)})` }} />
        </span>
      )}
    </div>
  )
}

// MARK: Action bar

/** The game screens' bottom bar: flat on `surface`, equal cells of icon over a small label. */
export function GameActionBar({ children, embedded }: { children: ReactNode; embedded?: boolean }) {
  return <div className={`${s.actionBar} ${embedded ? s.actionBarEmbedded : ''}`}>{children}</div>
}

export function GameAction({
  title,
  icon,
  onClick,
  disabled,
  isOn,
  prominent,
  testId,
}: {
  title: string
  icon: string
  onClick: () => void
  disabled?: boolean
  isOn?: boolean
  prominent?: boolean
  testId?: string
}) {
  return (
    <button
      type="button"
      className={`${s.action} ${isOn ? s.actionOn : ''} ${prominent ? s.actionProminent : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={isOn}
      data-testid={testId}
    >
      <Icon name={icon} size={24} />
      <span>{title}</span>
    </button>
  )
}
