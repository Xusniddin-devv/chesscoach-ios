// Port of App/Features/Puzzles/PuzzlesView.swift: the Puzzles tab in the coach's voice. The coach
// with the streak and today's hook, the daily puzzle as the hero, own mistakes as a filmstrip,
// and practice: the level on a scrubbable rating ruler and the themes as rows of chunky piece
// tokens with solved ticks.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router'
import { currentCalendar } from '../../core/calendar'
import { RatingDistribution } from '../../core/onboarding/GoalModel'
import { isFreeplay, type GameSnapshot } from '../../core/persistence/GameSnapshot'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import { BlunderPuzzles } from '../../core/puzzles/BlunderPuzzles'
import { firstSolverIndex, solverColor, solvingFen, type Puzzle } from '../../core/puzzles/Puzzle'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { Rules, type PieceKind } from '../../core/rules/Rules'
import { allPuzzleProgress, listGames, type PuzzleProgressRow } from '../../data/db'
import { useIsPro } from '../../data/player'
import { usePref, writePref } from '../../data/prefsStore'
import { currentStreak, PuzzleAllowance, useDataVersion } from '../../data/training'
import { t } from '../../i18n'
import { CoachSays } from '../../ui/CoachSays'
import { Icon, MiniBoard, ScreenSectionTitle } from '../../ui/components'
import { relativeDate } from '../../ui/format'
import { vibrate } from '../../ui/haptics'
import { DeskCard, DeskPage, DeskSectionTitle, tileGrid, useWidth } from '../../ui/desk/Desk'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { ChunkyButton } from '../../ui/training/Chunky'
import { UpgradeButton } from '../../ui/ProGate'
import { makeSessionSetup, type PuzzleSessionSetup } from './PuzzleSessionModel'
import p from '../../ui/page.module.css'
import s from './Puzzles.module.css'

const SESSION_LENGTH = 10

interface Loaded {
  progress: PuzzleProgressRow[]
  streak: number
  games: GameSnapshot[]
  blunders: Puzzle[]
}

export function PuzzlesScreen() {
  useLanguage()
  const navigate = useNavigate()
  const isPro = useIsPro()
  const version = useDataVersion()
  const [data, setData] = useState<Loaded>()
  const desktop = useIsDesktop()
  const storedRating = usePref('puzzles.rating')
  const rating = storedRating ?? PlayerProfile.defaultRating
  const rushBest = usePref('rush.best')
  const openRush = () => navigate('/puzzles/rush')

  useEffect(() => {
    let live = true
    void (async () => {
      await PuzzleBank.load()
      const [progress, streak, games] = await Promise.all([allPuzzleProgress(), currentStreak(), listGames({ excludeFreeplay: true })])
      const real = games.filter((g) => !isFreeplay(g))
      const blunders = real.flatMap((g) => BlunderPuzzles.from(g))
      if (live) setData({ progress, streak: streak.count, games: real, blunders })
    })()
    return () => {
      live = false
    }
  }, [version])

  if (!data) return <div className={`${p.page} ${p.loading}`} />

  const now = new Date()
  const cal = currentCalendar()
  const byId = new Map<string, PuzzleProgressRow>()
  for (const r of data.progress) byId.set(r.puzzleId, r)
  const daily = PuzzleBank.daily(now)
  const dailyDone = daily ? (byId.get(daily.id)?.lastSolved ? cal.isSameDay(byId.get(daily.id)!.lastSolved!, now) : false) : false
  const remainingToday = PuzzleAllowance.remaining(data.progress, daily?.id, isPro, now)
  const limited = <T,>(items: T[]): T[] => items.slice(0, Math.min(SESSION_LENGTH, remainingToday ?? SESSION_LENGTH))
  const open = (setup: PuzzleSessionSetup) => navigate('/puzzles/session', { state: setup })

  // Own mistakes not yet seen or due, then bank puzzles once failed and due again.
  const due: [Puzzle, 'bank' | 'blunder'][] = [
    ...data.blunders.filter((pz) => (byId.get(pz.id)?.due.getTime() ?? 0) <= now.getTime()).map((pz) => [pz, 'blunder'] as [Puzzle, 'blunder']),
    ...data.progress
      .filter((r) => r.source === 'bank' && r.lapses > 0 && r.due.getTime() <= now.getTime())
      .map((r) => PuzzleBank.puzzle(r.puzzleId))
      .filter((pz): pz is Puzzle => pz !== undefined)
      .map((pz) => [pz, 'bank'] as [Puzzle, 'bank']),
  ]
  const blunderIds = new Set(data.blunders.map((b) => b.id))
  const nextReview = data.progress
    .filter((r) => blunderIds.has(r.puzzleId) || (r.source === 'bank' && r.lapses > 0))
    .map((r) => r.due)
    .filter((d) => d.getTime() > now.getTime())
    .sort((a, b) => a.getTime() - b.getTime())[0]

  // Coach
  const lead = data.streak > 0 ? t('**Day %lld** of your streak.', data.streak) : t('No streak yet. One puzzle starts it.')
  let coachLine = lead
  if (daily) coachLine = dailyDone ? `${lead} ${t("Today's puzzle is done. Practice keeps the board warm.")}` : `${lead} ${t("Today's puzzle is **%@**.", hook(daily))}`

  const startReview = (index: number) => {
    const queue = limited([...due.slice(index), ...due.slice(0, index)])
    open(makeSessionSetup('review', t('From your games'), queue.map((q) => q[0]), Object.fromEntries(queue.map((q) => [q[0].id, q[1]]))))
  }

  const emptyMistakesLine = nextReview
    ? t('All caught up. Next review %@.', relativeDate(nextReview, now))
    : data.blunders.length === 0 && data.games.length === 0
      ? t('Mistakes from your games turn into puzzles here.')
      : t('No mistakes to review. Nicely played.')

  // Practice
  const band = PuzzleBank.band(rating)
  const attempted = new Set(data.progress.map((r) => r.puzzleId))
  const available = PuzzleBank.puzzles(band, undefined, attempted).length
  const solvedBank = data.progress
    .filter((r) => r.source === 'bank' && r.lastSolved !== undefined)
    .map((r) => PuzzleBank.puzzle(r.puzzleId))
    .filter((pz): pz is Puzzle => pz !== undefined)
  const solvedCount = (theme?: string) => solvedBank.filter((pz) => theme === undefined || pz.themes.includes(theme)).length

  const startPractice = (chosen?: string) => {
    if (remainingToday === 0) return
    let pool = PuzzleBank.puzzles(band, chosen, attempted)
    if (pool.length === 0) pool = PuzzleBank.puzzles(band, chosen)
    if (pool.length === 0) return
    const title = chosen ? PuzzleBank.title(chosen) : t('Practice')
    open(makeSessionSetup('practice', title, limited(pool), {}, chosen))
  }

  const openDaily = () => daily && open(makeSessionSetup('daily', t('Daily puzzle'), [daily]))
  const themeRows = (
    <>
      <ThemeRow glyph="tab-puzzle" title={t('Mixed')} detail={t('Every theme at your level')} solved={solvedCount()} onClick={() => startPractice()} />
      {PuzzleBank.practiceThemes.map((key) => (
        <ThemeRow key={key} glyph={glyphForTheme(key)} title={PuzzleBank.title(key)} detail={blurbForTheme(key)} solved={solvedCount(key)} onClick={() => startPractice(key)} />
      ))}
    </>
  )

  if (desktop) {
    return (
      <DeskPage
        title={t('Puzzles')}
        testId="puzzles-tab"
        rail={
          <>
            <DeskCard title={t('Practice level')}>
              <div className={s.deskRating}>
                <span className={s.deskRatingValue}>{rating}</span>
                <span className={p.secondary}>{t('%lld solved', solvedCount())}</span>
              </div>
            </DeskCard>
            <DeskCard title={t('Puzzle Rush')} trailing={rushBest !== undefined ? <span className={s.mono}>{t('Best %lld', rushBest)}</span> : undefined} testId="rush-card">
              <span className={p.secondary}>{t('Three minutes. Three strikes.')}</span>
              <ChunkyButton onClick={openRush} height={44} className={s.rushStart} testId="rush-open">
                {t('Start')}
              </ChunkyButton>
            </DeskCard>
            <DeskCard>
              <div className={s.deskCoach}>
                <CoachSays pose={dailyDone ? 'pleased' : 'neutral'} text={coachLine} size={88} inset={4} lift={20} />
              </div>
            </DeskCard>
            {remainingToday !== undefined && (
              <DeskCard title={t('Today')} trailing={<span className={s.mono}>{`${remainingToday}/5`}</span>}>
                <div className={s.allowance} aria-hidden>
                  {Array.from({ length: 5 }, (_, i) => (
                    <span key={i} style={{ background: i < 5 - remainingToday ? 'var(--color-accent)' : undefined }} />
                  ))}
                </div>
                {remainingToday === 0 ? (
                  <FreeLimitNote />
                ) : (
                  <span className={p.secondary}>{remainingToday === 1 ? t('1 free puzzle left today') : t('%lld free puzzles left today', remainingToday)}</span>
                )}
              </DeskCard>
            )}
          </>
        }
      >
        {daily && (
          <section className={s.deskDaily}>
            <button type="button" className={`${p.plainButton} ${s.deskDailyBoard}`} onClick={openDaily} aria-label={dailyLabel(solverColor(daily) === 'w', dailyDone)} data-testid="daily-puzzle">
              <MiniBoard fen={solvingFen(daily) ?? daily.fen} size={360} orientation={solverColor(daily)} />
            </button>
            <div className={s.deskDailyText}>
              <span className={p.secondary}>{t('Daily puzzle')}</span>
              <span className={s.deskDailyTitle}>{solverColor(daily) === 'w' ? t('White to move') : t('Black to move')}</span>
              <span className={`${p.secondary} ${s.monoDigits}`}>{t('Rated %@', String(daily.rating))}</span>
              <span className={s.deskDailyGap} />
              {dailyDone ? (
                <span className={s.solvedToday}>
                  <Icon name="check" size={16} style={{ color: 'var(--color-accent)' }} />
                  {t('Solved today')}
                </span>
              ) : (
                <ChunkyButton onClick={openDaily} className={s.deskSolve} testId="daily-solve">
                  {t('Solve it')}
                </ChunkyButton>
              )}
            </div>
          </section>
        )}

        <DeskSectionTitle text={t('From your games')} trailing={due.length > 0 ? String(due.length) : undefined} />
        {due.length > 0 && remainingToday === 0 ? (
          <p className={`${p.secondary} ${s.para}`}>
            {due.length === 1 ? t('1 position waits for you tomorrow, or now with Pro.') : t('%lld positions wait for you tomorrow, or now with Pro.', due.length)}
          </p>
        ) : due.length > 0 ? (
          <MistakeGrid puzzles={due.map((d) => d[0])} onOpen={startReview} />
        ) : (
          <p className={`${p.secondary} ${s.para}`}>{emptyMistakesLine}</p>
        )}

        <DeskSectionTitle text={t('Practice')} />
        <section className={s.deskPractice}>
          <p className={`${p.secondary} ${s.para} ${s.monoDigits}`} data-testid="practice-level">
            {renderBold(t('Around **%lld** · %lld you haven\'t seen', rating, available))}
          </p>
          <RatingRuler value={rating} min={PuzzleBank.ratingRange.lowerBound} max={PuzzleBank.ratingRange.upperBound - 100} onChange={(v) => void writePref('puzzles.rating', v)} />
        </section>
        <div className={s.deskThemes}>{themeRows}</div>
      </DeskPage>
    )
  }

  return (
    <div className={p.page} data-testid="puzzles-tab">
      <h1 className={p.largeTitle}>{t('Puzzles')}</h1>
      <div className={s.coach}>
        <CoachSays pose={dailyDone ? 'pleased' : 'neutral'} text={coachLine} />
      </div>

      {daily && (
        <button
          type="button"
          className={`${p.plainButton} ${s.daily}`}
          onClick={() => open(makeSessionSetup('daily', t('Daily puzzle'), [daily]))}
          aria-label={dailyLabel(solverColor(daily) === 'w', dailyDone)}
          data-testid="daily-puzzle"
        >
          <MiniBoard fen={solvingFen(daily) ?? daily.fen} size={164} orientation={solverColor(daily)} />
          <span className={s.dailyText}>
            <span className={p.secondary}>{t('Daily puzzle')}</span>
            <span className={s.dailyTitle}>{solverColor(daily) === 'w' ? t('White to move') : t('Black to move')}</span>
            <span className={`${p.secondary} ${s.monoDigits}`}>{t('Rated %@', String(daily.rating))}</span>
            <span className={s.flex} />
            {dailyDone ? (
              <span className={s.solvedToday}>
                <Icon name="check" size={16} style={{ color: 'var(--color-accent)' }} />
                {t('Solved today')}
              </span>
            ) : (
              <span className={s.solveIt}>{t('Solve it')}</span>
            )}
          </span>
        </button>
      )}

      <button type="button" className={`${p.plainButton} ${s.themeRow} ${s.rushRow}`} onClick={openRush} data-testid="rush-open">
        <span className={`${s.token} ${s.rushToken}`}>
          <Icon name="timer" size={24} />
        </span>
        <span className={s.themeText}>
          <span className={s.themeTitle}>{t('Puzzle Rush')}</span>
          <span className={s.themeDetail}>{t('Three minutes. Three strikes.')}</span>
        </span>
        {rushBest !== undefined && <span className={`${s.mono} ${s.rushBest}`}>{t('Best %lld', rushBest)}</span>}
      </button>

      <div className={p.sectionTop}>
        <ScreenSectionTitle text={t('From your games')} trailing={due.length > 0 ? String(due.length) : undefined} />
      </div>
      {due.length > 0 && remainingToday === 0 ? (
        <p className={`${p.secondary} ${s.para}`}>
          {due.length === 1 ? t('1 position waits for you tomorrow, or now with Pro.') : t('%lld positions wait for you tomorrow, or now with Pro.', due.length)}
        </p>
      ) : due.length > 0 ? (
        <>
          <div className={s.filmstrip}>
            {due.slice(0, 12).map(([pz], i) => (
              <button key={pz.id} type="button" className={`${p.plainButton} ${s.film}`} onClick={() => startReview(i)} aria-label={t('Position %lld', i + 1)} data-testid="mistake-position">
                <MiniBoard fen={solvingFen(pz) ?? pz.fen} size={96} orientation={solverColor(pz)} />
              </button>
            ))}
          </div>
          <p className={`${p.secondary} ${s.para}`} style={{ marginTop: 12 }}>
            {t('Positions where a better move was there. Find it this time.')}
          </p>
        </>
      ) : (
        <p className={`${p.secondary} ${s.para}`}>{emptyMistakesLine}</p>
      )}

      <div className={p.sectionTop} style={{ marginBottom: 4 }}>
        <ScreenSectionTitle text={t('Practice')} />
      </div>
      <p className={`${p.secondary} ${s.para} ${s.monoDigits}`} data-testid="practice-level">
        {renderBold(t('Around **%lld** · %lld you haven\'t seen', rating, available))}
      </p>
      <RatingRuler value={rating} min={PuzzleBank.ratingRange.lowerBound} max={PuzzleBank.ratingRange.upperBound - 100} onChange={(v) => void writePref('puzzles.rating', v)} />
      {remainingToday === 0 ? (
        <FreeLimitNote />
      ) : remainingToday !== undefined ? (
        <p className={`${p.caption} ${s.para}`} style={{ marginTop: 8 }}>
          {remainingToday === 1 ? t('1 free puzzle left today') : t('%lld free puzzles left today', remainingToday)}
        </p>
      ) : null}
      <div className={s.themes}>
        <ThemeRow glyph="tab-puzzle" title={t('Mixed')} detail={t('Every theme at your level')} solved={solvedCount()} onClick={() => startPractice()} />
        {PuzzleBank.practiceThemes.map((key) => (
          <ThemeRow key={key} glyph={glyphForTheme(key)} title={PuzzleBank.title(key)} detail={blurbForTheme(key)} solved={solvedCount(key)} onClick={() => startPractice(key)} />
        ))}
      </div>
    </div>
  )
}

/** Desktop: own mistakes as a grid of positions (two rows at most). */
function MistakeGrid({ puzzles, onOpen }: { puzzles: Puzzle[]; onOpen: (index: number) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { columns, size } = tileGrid(width, 12, 120)
  return (
    <div ref={ref} className={s.deskMistakes} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {width > 0 &&
        puzzles.slice(0, columns * 2).map((pz, i) => (
          <button key={pz.id} type="button" className={`${p.plainButton} ${s.film}`} onClick={() => onOpen(i)} aria-label={t('Position %lld', i + 1)} data-testid="mistake-position">
            <MiniBoard fen={solvingFen(pz) ?? pz.fen} size={size} orientation={solverColor(pz)} />
          </button>
        ))}
    </div>
  )
}

/** "**1200** · 40" → the bold part in a <b>. */
function renderBold(text: string) {
  return text.split('**').map((part, i) => (i % 2 === 1 ? <b key={i} style={{ color: 'var(--color-text)' }}>{part}</b> : <span key={i}>{part}</span>))
}

function dailyLabel(white: boolean, done: boolean): string {
  if (white) return done ? t('Daily puzzle, White to move, solved today') : t('Daily puzzle, White to move, not solved yet')
  return done ? t('Daily puzzle, Black to move, solved today') : t('Daily puzzle, Black to move, not solved yet')
}

/** "a knight fork", "mate in two": the solution's piece and theme, completing "Today's puzzle is …". */
export function hook(puzzle: Puzzle): string {
  const theme = PuzzleBank.practiceThemes.find((th) => puzzle.themes.includes(th))
  let piece: PieceKind | undefined
  const fen = solvingFen(puzzle)
  const key = puzzle.moves[firstSolverIndex(puzzle)]
  if (fen && key) piece = Rules.piece(key.slice(0, 2), fen)?.kind
  const by = (k: Record<PieceKind | 'none', string>) => k[piece ?? 'none']
  switch (theme) {
    case 'mateIn1': return t('mate in one')
    case 'mateIn2': return t('mate in two')
    case 'mateIn3': return t('mate in three')
    case 'backRankMate': return t('a back-rank mate')
    case 'fork':
      return by({ k: t('a king fork'), q: t('a queen fork'), r: t('a rook fork'), b: t('a bishop fork'), n: t('a knight fork'), p: t('a pawn fork'), none: t('a move fork') })
    case 'pin':
      return by({ k: t('a king pin'), q: t('a queen pin'), r: t('a rook pin'), b: t('a bishop pin'), n: t('a knight pin'), p: t('a pawn pin'), none: t('a move pin') })
    case 'skewer':
      return by({ k: t('a king skewer'), q: t('a queen skewer'), r: t('a rook skewer'), b: t('a bishop skewer'), n: t('a knight skewer'), p: t('a pawn skewer'), none: t('a move skewer') })
    case 'hangingPiece': return t('a free piece to take')
    case 'discoveredAttack': return t('a discovered attack')
    case 'endgame': return t('an endgame win')
    default:
      return by({
        k: t('a king move to find'),
        q: t('a queen move to find'),
        r: t('a rook move to find'),
        b: t('a bishop move to find'),
        n: t('a knight move to find'),
        p: t('a pawn move to find'),
        none: t('a move move to find'),
      })
  }
}

export function glyphForTheme(theme: string): string {
  switch (theme) {
    case 'mateIn1':
    case 'mateIn2':
    case 'mateIn3':
    case 'endgame':
      return 'piece-king'
    case 'fork': return 'piece-knight'
    case 'pin': return 'piece-bishop'
    case 'skewer':
    case 'backRankMate':
      return 'piece-rook'
    case 'discoveredAttack': return 'piece-queen'
    case 'hangingPiece':
    case 'opening':
      return 'piece-pawn'
    default: return 'tab-puzzle'
  }
}

function blurbForTheme(theme: string): string {
  switch (theme) {
    case 'mateIn1': return t('Finish the game in one move')
    case 'mateIn2': return t('A check, then mate')
    case 'mateIn3': return t('Three moves to the king')
    case 'fork': return t('One piece, two targets')
    case 'pin': return t('Pinned to a bigger piece')
    case 'skewer': return t('The piece behind falls')
    case 'hangingPiece': return t('Take what nobody guards')
    case 'discoveredAttack': return t('One moves, another attacks')
    case 'backRankMate': return t('King trapped by its own pawns')
    case 'endgame': return t('Few pieces, exact moves')
    case 'opening': return t('Punish early mistakes')
    default: return ''
  }
}

/** One practice theme: a chunky round token with the theme's piece glyph, name and one line, and solved ticks. */
function ThemeRow({ glyph, title, detail, solved, onClick }: { glyph: string; title: string; detail: string; solved: number; onClick: () => void }) {
  return (
    <button type="button" className={`${p.plainButton} ${s.themeRow}`} onClick={onClick} aria-label={`${title}, ${t('%lld solved', solved)}`} data-testid="theme-row">
      <span className={s.token}>
        <Icon name={glyph} size={24} />
      </span>
      <span className={s.themeText}>
        <span className={s.themeTitle}>{title}</span>
        <span className={s.themeDetail}>{detail}</span>
      </span>
      <span className={s.ticks} aria-hidden>
        <span className={s.tickRow}>
          {Array.from({ length: 10 }, (_, i) => (
            <span key={i} className={s.tick} style={{ background: i < solved % 10 || (solved >= 10 && solved % 10 === 0) ? 'var(--color-accent)' : undefined }} />
          ))}
        </span>
        <span className={s.tickCount}>{solved}</span>
      </span>
    </button>
  )
}

/**
 * The practice level on a ruler: one bar per 50 points, height from the share of players at
 * that rating, accent up to the chosen level; drag to scrub, the value on the handle.
 */
export function RatingRuler({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width))
    ro.observe(el)
    setWidth(el.getBoundingClientRect().width)
    return () => ro.disconnect()
  }, [])
  const bars = useMemo(() => {
    const out: number[] = []
    for (let r = min; r <= max; r += 50) out.push(r)
    return out
  }, [min, max])
  const shares = useMemo(() => new Map(RatingDistribution.lichess.buckets.map((b) => [b.rating, b.share])), [])
  const peak = Math.max(...bars.map((b) => shares.get(b) ?? 0), 1)
  const height = 104
  const h = height - 26
  const pitch = width / bars.length
  const x = ((value - min) / (max - min)) * (width - pitch) + pitch / 2

  const set = (clientX: number) => {
    const el = ref.current
    if (!el || width === 0) return
    const left = el.getBoundingClientRect().left
    const raw = min + Math.trunc(((clientX - left - pitch / 2) / (width - pitch)) * (max - min))
    const next = Math.min(Math.max(Math.floor((raw + 25) / 50) * 50, min), max)
    if (next !== value) {
      vibrate('tick')
      onChange(next)
    }
  }
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    set(e.clientX)
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) set(e.clientX)
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(Math.min(value + 50, max))
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(Math.max(value - 50, min))
    else return
    e.preventDefault()
  }

  return (
    <div
      ref={ref}
      className={s.ruler}
      style={{ height }}
      onPointerDown={down}
      onPointerMove={move}
      onKeyDown={key}
      role="slider"
      tabIndex={0}
      aria-label={t('Practice level')}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      data-testid="rating-ruler"
    >
      <div className={s.bars} style={{ top: 26, height: h }}>
        {bars.map((r) => {
          const share = shares.get(r) ?? peak * 0.1
          return (
            <span key={r} className={s.barCell} style={{ width: pitch }}>
              <span className={s.bar} style={{ width: Math.max(2, pitch * 0.5), height: Math.max(6, h * (share / peak) * 0.9 + 6), background: r <= value ? 'var(--color-accent)' : undefined }} />
            </span>
          )
        })}
      </div>
      {width > 0 && (
        <div className={s.handle} style={{ left: Math.min(Math.max(x, 28), width - 28) }}>
          <span className={s.handleValue}>{value}</span>
          <span className={s.handleLine} style={{ height: h }} />
        </div>
      )}
    </div>
  )
}

/** Replaces the free practice once today's puzzles are used (flat, no card). */
function FreeLimitNote() {
  return (
    <div className={s.limit}>
      <span className={s.themeTitle}>{t("That's today's five")}</span>
      <span className={p.secondary}>{t('Five new ones tomorrow, and the daily puzzle is always free. Pro keeps the board open.')}</span>
      <UpgradeButton feature="unlimitedPuzzles" title={t('Keep solving with Pro')} />
    </div>
  )
}
