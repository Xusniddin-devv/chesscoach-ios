// Port of App/Features/Shared/TrainingFrame.swift: the frame the puzzle solver and the lesson
// player share. X and a thick segmented progress bar, the coach speaking above the board, the
// board edge to edge, the hint and one chunky button at the bottom; the verdict as a full-width
// band sliding up in place of the bottom row (accent when right, red when wrong).
//
// Desktop (>= 900 px): the board on the left sized to the viewport height, the frame's other
// parts in a 400 px panel on the right (the two-column layout Play uses). From 1280 px three
// columns: the close button and the coach (big, his line under him) on the left, the board in
// the middle, the progress, answers and the bottom row or verdict band on the right.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { t } from '../../i18n'
import { CoachAvatar, CoachText, plain, type CoachPose } from '../Coach'
import { Icon } from '../components'
import { vibrate } from '../haptics'
import { useIsBoardWide, useIsDesktop } from '../observable'
import { ChunkyButton, ChunkyIconButton, CHUNKY_SURFACE } from './Chunky'
import s from './TrainingFrame.module.css'

export type ProgressSegment = 'open' | 'current' | 'done' | 'missed'

export interface TrainingBand {
  id: string
  kind: 'success' | 'failure'
  title: string
  detail?: string
  primary: string
  onPrimary: () => void
  secondary?: string
  onSecondary?: () => void
}

export interface TrainingFrameProps {
  segments: ProgressSegment[]
  figure?: string
  figureLabel?: string
  pose: CoachPose
  /** The coach's narration, oldest first; the last line is the current one. */
  lines: string[]
  band?: TrainingBand
  onClose: () => void
  hintEnabled: boolean
  onHint: () => void
  bottomTitle: string
  bottomEnabled: boolean
  onBottom: () => void
  board: (side: number) => ReactNode
  answers?: ReactNode
  /** Wide desktop's left column, above the coach: what this is (puzzle theme, lesson). */
  info?: ReactNode
}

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

export function TrainingFrame(p: TrainingFrameProps) {
  // Haptic on a new verdict.
  const bandId = p.band?.id
  const bandKind = p.band?.kind
  useEffect(() => {
    if (bandId) vibrate(bandKind === 'success' ? 'success' : 'error')
  }, [bandId, bandKind])
  const desktop = useIsDesktop()
  const wide = useIsBoardWide()
  return desktop ? wide ? <WideFrame {...p} /> : <DesktopFrame {...p} /> : <PhoneFrame {...p} />
}

function WideFrame(p: TrainingFrameProps) {
  const [colRef, col] = useSize<HTMLDivElement>()
  const side = Math.floor(Math.max(0, Math.min(col.width - 48, col.height - 48)))
  return (
    <div className={s.wide} data-testid="training-frame">
      <aside className={s.wideInfo}>
        <button type="button" className={s.close} onClick={p.onClose} aria-label={t('Close')} data-testid="frame-close">
          <Icon name="close" size={20} />
        </button>
        {p.info}
        <Narration pose={p.pose} lines={p.lines} tall />
      </aside>
      <div ref={colRef} className={s.boardColumn}>
        {side > 0 && (
          <div className={s.boardSlot} style={{ width: side, height: side }}>
            {p.board(side)}
          </div>
        )}
      </div>
      <aside className={s.wideSide}>
        <div className={s.wideProgress}>
          <SegmentedProgressBar segments={p.segments} />
          {p.figure && (
            <span className={s.figure} aria-label={p.figureLabel ?? p.figure}>
              {p.figure}
            </span>
          )}
        </div>
        {!p.band && p.answers != null && <div className={s.answers}>{p.answers}</div>}
        <div className={s.spacer} />
        <BottomArea {...p} />
      </aside>
    </div>
  )
}

function PhoneFrame(p: TrainingFrameProps) {
  const [regionRef, region] = useSize<HTMLDivElement>()
  const [answersRef, answers] = useSize<HTMLDivElement>()
  const showAnswers = !p.band && p.answers != null
  const answerRoom = showAnswers ? answers.height + 12 : 0
  const side = Math.floor(Math.max(0, Math.min(region.width, region.height - answerRoom - 16)))
  return (
    <div className={s.phone} data-testid="training-frame">
      <TopRow {...p} />
      <div className={s.narrationPad}>
        <Narration pose={p.pose} lines={p.lines} />
      </div>
      <div ref={regionRef} className={s.region}>
        {side > 0 && (
          <div className={s.boardSlot} style={{ width: side, height: side }}>
            {p.board(side)}
          </div>
        )}
        <div ref={answersRef} className={s.answers} style={{ display: showAnswers ? undefined : 'none' }}>
          {p.answers}
        </div>
      </div>
      <BottomArea {...p} />
    </div>
  )
}

function DesktopFrame(p: TrainingFrameProps) {
  const [colRef, col] = useSize<HTMLDivElement>()
  const side = Math.floor(Math.max(0, Math.min(col.width - 48, col.height - 48)))
  return (
    <div className={s.desktop} data-testid="training-frame">
      <div ref={colRef} className={s.boardColumn}>
        {side > 0 && (
          <div className={s.boardSlot} style={{ width: side, height: side }}>
            {p.board(side)}
          </div>
        )}
      </div>
      <aside className={s.panel}>
        <TopRow {...p} />
        <Narration pose={p.pose} lines={p.lines} />
        {!p.band && p.answers != null && <div className={s.answers}>{p.answers}</div>}
        <div className={s.spacer} />
        <BottomArea {...p} />
      </aside>
    </div>
  )
}

function TopRow(p: TrainingFrameProps) {
  return (
    <div className={s.topRow}>
      <button type="button" className={s.close} onClick={p.onClose} aria-label={t('Close')} data-testid="frame-close">
        <Icon name="close" size={20} />
      </button>
      <SegmentedProgressBar segments={p.segments} />
      {p.figure && (
        <span className={s.figure} aria-label={p.figureLabel ?? p.figure}>
          {p.figure}
        </span>
      )}
    </div>
  )
}

function BottomArea(p: TrainingFrameProps) {
  return (
    <div className={s.bottomArea}>
      {!p.band && (
        <div className={s.bottomRow}>
          <ChunkyIconButton icon="hint" label={t('Hint')} onClick={p.onHint} disabled={!p.hintEnabled} testId="frame-hint" />
          <ChunkyButton onClick={p.onBottom} disabled={!p.bottomEnabled} testId="frame-bottom">
            {p.bottomTitle}
          </ChunkyButton>
        </div>
      )}
      {p.band && <BandView key={p.band.id} band={p.band} />}
    </div>
  )
}

// MARK: Narration

/**
 * The coach on the left, the current line in a speech bubble pointing at it; the line before
 * stays above it, smaller and dimmed, while the current one is short enough for both.
 */
function Narration({ pose, lines, tall = false }: { pose: CoachPose; lines: string[]; tall?: boolean }) {
  const current = lines.at(-1)
  const previous = lines.length > 1 ? lines.at(-2) : undefined
  const showPrevious = previous !== undefined && (current?.length ?? 0) < 44
  return (
    <div className={`${s.narration} ${tall ? s.narrationTall : ''}`} role="status" aria-label={`${t('Coach')}: ${current ? plain(current) : ''}`}>
      <CoachAvatar pose={pose} size={tall ? 150 : 84} className={s.coach} />
      <div className={s.lines}>
        {showPrevious && (
          <div key={`prev-${previous}`} className={s.previous}>
            <CoachText text={previous} />
          </div>
        )}
        {current && (
          <div key={current} className={s.current} data-testid="coach-line">
            <CoachText text={current} />
          </div>
        )}
      </div>
    </div>
  )
}

// MARK: Band

function BandView({ band }: { band: TrainingBand }) {
  const success = band.kind === 'success'
  const face = success ? 'var(--color-accent)' : 'var(--color-danger)'
  const edge = success ? 'var(--color-accent-pressed)' : '#c4212c'
  return (
    <div className={s.band} style={{ background: face }} role="alertdialog" aria-label={band.title} data-testid={`band-${band.kind}`}>
      <div className={s.bandTitle}>
        <span className={s.bandIcon} style={{ color: face }}>
          <Icon name={success ? 'check' : 'close'} size={16} />
        </span>
        <span>{band.title}</span>
      </div>
      {band.detail && (
        <div className={s.bandDetail}>
          <CoachText text={band.detail} />
        </div>
      )}
      <div className={s.bandButtons}>
        {band.secondary && band.onSecondary && (
          <ChunkyButton face={edge} edge="rgb(0 0 0 / 0.18)" label="#fff" onClick={band.onSecondary} testId="band-secondary">
            {band.secondary}
          </ChunkyButton>
        )}
        <ChunkyButton face="#fff" edge="#c9cdcf" label={face} onClick={band.onPrimary} testId="band-primary">
          {band.primary}
        </ChunkyButton>
      </div>
    </div>
  )
}

// MARK: Progress

const SEG_CLASS: Record<ProgressSegment, string | undefined> = { open: undefined, current: s.segCurrent, done: s.segDone, missed: s.segMissed }

export function SegmentedProgressBar({ segments }: { segments: ProgressSegment[] }) {
  const done = segments.filter((x) => x === 'done' || x === 'missed').length
  return (
    <div className={s.segments} role="progressbar" aria-label={t('Progress')} aria-valuenow={done} aria-valuemax={segments.length}>
      {segments.map((seg, i) => (
        <span key={i} className={`${s.segment} ${SEG_CLASS[seg] ?? ""}`} />
      ))}
    </div>
  )
}

// MARK: Answers

export interface Answer {
  uci: string
  san: string
  /** Icon glyph name: king, queen, rook, bishop, knight, pawn. */
  piece: string
}

/** "Which move?" answers: chunky pills with the piece glyph and the move in SAN. */
export function AnswerPills({ answers, enabled, onPick }: { answers: Answer[]; enabled: boolean; onPick: (uci: string) => void }) {
  return (
    <div className={s.pills} style={{ opacity: enabled ? 1 : 0.4 }}>
      {answers.map((a) => (
        <ChunkyButton key={a.uci} {...CHUNKY_SURFACE} height={48} disabled={!enabled} onClick={() => onPick(a.uci)} ariaLabel={t('Play %@', a.san)} testId="answer-pill">
          <Icon name={`piece-${a.piece}`} size={26} />
          <span className={s.pillSan}>{a.san}</span>
        </ChunkyButton>
      ))}
    </div>
  )
}
