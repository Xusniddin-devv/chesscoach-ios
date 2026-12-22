// The parts Puzzle Rush, a friend's challenge and a finished puzzle set share: the run on the
// board, the start page, the result page and "Challenge a friend".
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { challengeUrl, type Challenge } from '../../core/puzzles/Challenge'
import { solverColor, solvingFen, type Puzzle } from '../../core/puzzles/Puzzle'
import { clockText, type RushResult } from '../../core/puzzles/PuzzleRush'
import { usePref, writePref } from '../../data/prefsStore'
import { t } from '../../i18n'
import { Board } from '../../ui/board/Board'
import { CoachAvatar, type CoachPose } from '../../ui/Coach'
import { Icon, MiniBoard } from '../../ui/components'
import { BackButton } from '../../ui/NavHeader'
import { useIsDesktop, useObserved } from '../../ui/observable'
import { ChunkyButton, CHUNKY_SURFACE } from '../../ui/training/Chunky'
import { shareLink, type ShareCardSpec } from '../share/shareCard'
import { ShareButton } from '../share/ShareButton'
import type { RushModel } from './RushModel'
import s from './Rush.module.css'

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

// MARK: The run

function Strikes({ used, max }: { used: number; max: number }) {
  return (
    <span className={s.strikes} role="img" aria-label={t('%lld of %lld strikes', used, max)} data-testid="rush-strikes">
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`${s.strike} ${i < used ? s.strikeOn : ''}`}>
          <Icon name="close" size={14} />
        </span>
      ))}
    </span>
  )
}

function Clock({ ms, big = false }: { ms: number; big?: boolean }) {
  return (
    <span className={`${big ? s.bigClock : s.clock} ${ms <= 10_000 ? s.clockLow : ''}`} role="timer" aria-label={t('Time left %@', clockText(ms))} data-testid="rush-clock">
      {!big && <Icon name="timer" size={20} />}
      {clockText(ms)}
    </span>
  )
}

export function ResultTiles({ results, total }: { results: readonly RushResult[]; total?: number }) {
  const n = Math.max(results.length, total ?? 0)
  return (
    <span className={s.tiles} aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className={`${s.tile} ${results[i]?.solved === true ? s.tileOn : results[i]?.solved === false ? s.tileMiss : ''}`} />
      ))}
    </span>
  )
}

function Turn({ color }: { color: 'w' | 'b' }) {
  return (
    <span className={s.turn}>
      <span className={`${s.swatch} ${color === 'w' ? s.swatchW : s.swatchB}`} aria-hidden />
      {color === 'w' ? t('White to move') : t('Black to move')}
    </span>
  )
}

/** The run on the board: the clock (Rush), the score, the strikes and the results so far. */
export function RushRunView({ model, title, onClose }: { model: RushModel; title: string; onClose: () => void }) {
  useObserved(model)
  const desktop = useIsDesktop()
  const [regionRef, region] = useSize<HTMLDivElement>()
  const remaining = model.remainingMs
  const flash = model.flash === 'right' ? s.flashRight : model.flash === 'wrong' ? s.flashWrong : ''
  const board = (side: number) => (
    <div className={`${s.boardSlot} ${flash}`} style={{ width: side, height: side }}>
      <Board
        key={model.puzzle.id}
        tracker={model.tracker}
        fen={model.solver.fen}
        orientation={model.orientation}
        interactive={model.interactive}
        size={side}
        lastMove={model.lastMove}
        squareTint={model.squareTint}
        onMove={model.move}
      />
    </div>
  )
  const close = (
    <button type="button" className={s.close} onClick={onClose} aria-label={t('End run')} data-testid="rush-close">
      <Icon name="close" size={20} />
    </button>
  )
  const setTotal = model.timeLimitMs === undefined ? model.queue.length : undefined

  if (desktop) {
    const side = Math.floor(Math.max(0, Math.min(region.width - 48, region.height - 48)))
    return (
      <div className={s.desk} data-testid="rush-run">
        <div ref={regionRef} className={s.boardColumn}>
          {side > 0 && board(side)}
        </div>
        <aside className={s.panel}>
          <div className={s.panelHead}>
            <span className={s.panelLabel}>{title}</span>
            {close}
          </div>
          {remaining !== undefined && <Clock ms={remaining} big />}
          <div className={s.stat}>
            <span className={s.panelLabel}>{t('Solved')}</span>
            <div className={s.statRow}>
              <span className={s.bigScore} data-testid="rush-score">
                {model.score}
              </span>
              {model.maxStrikes !== undefined ? <Strikes used={model.strikes} max={model.maxStrikes} /> : <span className={s.factLabel}>{t('%lld of %lld', model.results.length, model.queue.length)}</span>}
            </div>
            <ResultTiles results={model.results} total={setTotal} />
          </div>
          <Turn color={model.orientation} />
          <span className={s.spacer} />
        </aside>
      </div>
    )
  }

  const side = Math.floor(Math.max(0, Math.min(region.width - 16, region.height - 120)))
  return (
    <div className={s.phone} data-testid="rush-run">
      <div className={s.top}>
        {close}
        <span />
        {remaining !== undefined ? <Clock ms={remaining} /> : <span className={s.factLabel}>{t('%lld of %lld', model.results.length, model.queue.length)}</span>}
      </div>
      <div className={s.scoreRow}>
        <span>
          <span className={s.score} data-testid="rush-score">
            {model.score}
          </span>
          <span className={s.scoreLabel}>{t('solved')}</span>
        </span>
        {model.maxStrikes !== undefined && <Strikes used={model.strikes} max={model.maxStrikes} />}
      </div>
      <div ref={regionRef} className={s.region}>
        {side > 0 && board(side)}
        <div className={s.under}>
          <Turn color={model.orientation} />
          <ResultTiles results={model.results} total={setTotal} />
        </div>
      </div>
    </div>
  )
}

// MARK: Start

/** A start or result page: back, then the content. */
export function RushPage({ children, onBack, testId }: { children: ReactNode; onBack?: () => void; testId?: string }) {
  return (
    <div className={s.page} data-testid={testId}>
      <div>
        <BackButton onBack={onBack} />
      </div>
      <div className={s.body}>{children}</div>
    </div>
  )
}

/** The first puzzle's position beside the words. */
export function PreviewHero({ puzzle, pose = 'neutral', children }: { puzzle?: Puzzle; pose?: CoachPose; children: ReactNode }) {
  const desktop = useIsDesktop()
  return (
    <div className={s.hero} style={{ flexDirection: desktop ? 'row' : 'column', alignItems: desktop ? 'center' : 'stretch' }}>
      {puzzle ? (
        <div style={{ alignSelf: 'center' }}>
          <MiniBoard fen={solvingFen(puzzle) ?? puzzle.fen} size={desktop ? 360 : 260} orientation={solverColor(puzzle)} />
        </div>
      ) : (
        <CoachAvatar pose={pose} size={120} />
      )}
      <div className={s.heroText}>{children}</div>
    </div>
  )
}

export function Fact({ value, label }: { value: string; label: string }) {
  return (
    <span className={s.fact}>
      <span className={s.factValue}>{value}</span>
      <span className={s.factLabel}>{label}</span>
    </span>
  )
}

// MARK: Challenge a friend

/** "Challenge a friend": an optional name, then the link through the share sheet (or copied). */
export function ChallengeFriend({ challenge, initiallyOpen = false, testId = 'challenge-friend' }: { challenge: Omit<Challenge, 'name'>; initiallyOpen?: boolean; testId?: string }) {
  const stored = usePref('challenge.name')
  const [open, setOpen] = useState(initiallyOpen)
  const [name, setName] = useState(stored ?? '')
  const [note, setNote] = useState<string>()
  const url = challengeUrl(location.origin, { ...challenge, name: name.trim() || undefined })
  if (!open) {
    return (
      <ChunkyButton {...CHUNKY_SURFACE} onClick={() => setOpen(true)} testId={testId}>
        <Icon name="link" size={20} />
        <span>{t('Challenge a friend')}</span>
      </ChunkyButton>
    )
  }
  const send = () => {
    void writePref('challenge.name', name.trim() || undefined)
    const text = challenge.mode === 'rush' ? t('I solved %lld in Puzzle Rush. Beat it:', challenge.score) : t('I solved %lld of %lld. Beat it:', challenge.score, challenge.ids?.length ?? 0)
    void shareLink({ title: 'ChessC', text, url }).then((r) => setNote(r === 'copied' ? t('Link copied.') : r === 'failed' ? t("Couldn't copy the link.") : undefined))
  }
  return (
    <div className={s.challenge} data-testid="challenge-form">
      <span className={s.label}>{t('Challenge a friend')}</span>
      <input
        className={s.input}
        value={name}
        maxLength={20}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('Your name (optional)')}
        aria-label={t('Your name (optional)')}
        autoComplete="nickname"
        data-testid="challenge-name"
      />
      <ChunkyButton onClick={send} testId="challenge-send">
        <Icon name="link" size={20} />
        <span>{t('Send the link')}</span>
      </ChunkyButton>
      {note && (
        <span className={s.linkRow} role="status" data-testid="challenge-note">
          <Icon name="check" size={14} />
          <span>{note}</span>
        </span>
      )}
    </div>
  )
}

// MARK: Result

export interface Opponent {
  name: string | undefined
  score: number
}

/** The score big, the facts beside it, the challenger's score when there is one, then the actions. */
export function RushResultView({
  label,
  score,
  scoreLine,
  facts,
  results,
  opponent,
  share,
  challenge,
  primary,
  secondary,
  onBack,
}: {
  label: string
  score: number
  scoreLine: string
  facts?: ReactNode
  results: readonly RushResult[]
  opponent?: Opponent
  share: () => ShareCardSpec
  challenge: Omit<Challenge, 'name'>
  primary: ReactNode
  secondary?: ReactNode
  onBack: () => void
}) {
  let verdict: string | undefined
  if (opponent) {
    const who = opponent.name ?? t('your friend')
    verdict = score > opponent.score ? t('You beat %@.', who) : score < opponent.score ? t('%@ stays ahead.', who) : t('A tie with %@.', who)
  }
  const desktop = useIsDesktop()
  const card = desktop ? share() : undefined
  const body = (
    <>
      <div className={s.heroText}>
        <span className={s.label}>{label}</span>
        <div className={s.result}>
          <span className={s.resultScore} data-testid="result-score">
            {score}
          </span>
          <span className={s.lead} style={{ paddingBottom: 8 }}>
            {scoreLine}
          </span>
        </div>
      </div>
      {opponent && (
        <div>
          <p className={s.title} style={{ fontSize: 24, marginBottom: 12 }} data-testid="challenge-verdict">
            {verdict}
          </p>
          <div className={s.versus}>
            <span className={s.side}>
              <span className={s.sideName}>{t('You')}</span>
              <span className={`${s.sideScore} ${score > opponent.score ? s.sideWin : ''}`}>{score}</span>
            </span>
            <span className={s.side}>
              <span className={s.sideName}>{opponent.name ?? t('Your friend')}</span>
              <span className={`${s.sideScore} ${opponent.score > score ? s.sideWin : ''}`}>{opponent.score}</span>
            </span>
          </div>
        </div>
      )}
      {facts && <div className={s.facts}>{facts}</div>}
      <ResultTiles results={results} />
      <div className={s.actions}>
        {primary}
        <div className={s.actionsRow}>
          <ShareButton spec={share} filename="chessc-rush.png" testId="result-share" />
          <ChallengeOpen challenge={challenge} back={opponent !== undefined} />
        </div>
        {secondary}
      </div>
    </>
  )
  return (
    <RushPage onBack={onBack} testId="rush-result">
      {card?.fen ? (
        // Desktop: the result beside the last board of the run.
        <div className={s.resultDesk}>
          <div className={s.resultColumn}>{body}</div>
          <MiniBoard fen={card.fen} size={360} orientation={card.orientation ?? 'w'} />
        </div>
      ) : (
        body
      )}
    </RushPage>
  )
}

/** The challenge button in the result's two-up row; the form opens under the row. */
function ChallengeOpen({ challenge, back = false }: { challenge: Omit<Challenge, 'name'>; back?: boolean }) {
  const [open, setOpen] = useState(false)
  if (open) {
    return (
      <div style={{ gridColumn: '1 / -1', order: 2 }}>
        <ChallengeFriend challenge={challenge} initiallyOpen />
      </div>
    )
  }
  return (
    <ChunkyButton {...CHUNKY_SURFACE} onClick={() => setOpen(true)} testId="challenge-friend">
      <Icon name="link" size={20} />
      <span>{back ? t('Challenge back') : t('Challenge')}</span>
    </ChunkyButton>
  )
}
