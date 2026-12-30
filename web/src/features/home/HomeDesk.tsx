// Home on desktop (≥ 900 px): the parts of the phone Home laid out like a web app. Main column:
// Today's plan as one wide card (the coach and his line on the left, the path and Start on the
// right), Continue as a grid of games, the sparring ladder as a row of bots. The rail: the daily
// puzzle on a real board, your progress with the week's streak, and the habit to fix.
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { currentCalendar } from '../../core/calendar'
import type { PlanTask } from '../../core/onboarding/TrainingPlan'
import type { GameSnapshot } from '../../core/persistence/GameSnapshot'
import { BotLadder } from '../../core/play/BotLadder'
import type { Bot } from '../../core/play/Bots'
import { RatingTier } from '../../core/profile/ProfileStats'
import { solverColor, solvingFen, type Puzzle } from '../../core/puzzles/Puzzle'
import type { ProfileGame } from '../../data/profileModel'
import { getLanguage, t } from '../../i18n'
import type { CoachPose } from '../../ui/Coach'
import { CoachSays } from '../../ui/CoachSays'
import { AvatarImage, botAvatar, Icon, MiniBoard } from '../../ui/components'
import { DeskCard, DeskSectionTitle, tileGrid, useWidth } from '../../ui/desk/Desk'
import { ChunkyButton } from '../../ui/training/Chunky'
import { AnalysisThumb, GameThumb } from './HomeScreen'
import { PlanPath, type StepState } from './PlanPath'
import s from './HomeDesk.module.css'

export function TodayCard({
  coach,
  steps,
  state,
  onStep,
  dayLabel,
  action,
}: {
  coach: { text: string; pose: CoachPose }
  steps: PlanTask[]
  state: (task: PlanTask) => StepState
  onStep: (task: PlanTask) => void
  dayLabel?: string
  action: ReactNode
}) {
  return (
    <section className={s.today} data-testid="today-card">
      <div className={s.todayCoach}>
        <CoachSays pose={coach.pose} text={coach.text} size={96} inset={0} lift={26} />
      </div>
      <div className={s.todayPlan}>
        <div className={s.todayHead}>
          <h2>{t("Today's plan")}</h2>
          {dayLabel && <span>{dayLabel}</span>}
        </div>
        <PlanPath steps={steps} state={state} onStep={onStep} />
        {action}
      </div>
    </section>
  )
}

/** Continue: the analysis board first, then the latest games, two rows of 4–5. */
export function ContinueGrid({ games, latestLine, emptyLine }: { games: ProfileGame[]; latestLine: GameSnapshot | undefined; emptyLine: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const { columns, size } = tileGrid(width, 16, 150)
  return (
    <>
      <DeskSectionTitle text={t('Continue')} trailing={games.length > columns * 2 - 1 ? <Link to="/you" className={s.link}>{t('You')}</Link> : undefined} />
      <div ref={ref} className={s.grid} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {width > 0 && (
          <>
            <Link to={latestLine ? `/analysis?id=${latestLine.id}` : '/analysis'} className={s.tile} aria-label={t('Analysis board')} data-testid="continue-analysis">
              <AnalysisThumb line={latestLine} size={size} />
            </Link>
            {games.slice(0, columns * 2 - 1).map((g) => (
              <Link key={g.snapshot.id} to={`/review/${g.snapshot.id}`} className={s.tile} data-testid="continue-game">
                <GameThumb game={g} size={size} />
              </Link>
            ))}
          </>
        )}
      </div>
      {games.length === 0 && <p className={s.muted}>{emptyLine}</p>}
    </>
  )
}

/** The sparring ladder: every bot in a row, beaten ones lit, the next one ringed. */
export function LadderCard({ ladder, next, onPlay }: { ladder: BotLadder; next: Bot; onPlay: () => void }) {
  return (
    <DeskCard title={t('Sparring')} trailing={<Link to="/play" className={s.link} data-testid="sparring-ladder">{t('Sparring ladder · next up %@', next.name)}</Link>}>
      <div className={s.ladder}>
        <div className={s.bots} role="list">
          {ladder.bots.map((b, i) => {
            const rung = ladder.rungs[i]
            const isNext = b.id === next.id
            return (
              <Link key={b.id} to="/play" role="listitem" className={`${s.bot} ${isNext ? s.botNext : ''}`} aria-label={`${b.name} ${b.elo}`} title={`${b.name} · ${b.elo}`}>
                <AvatarImage src={botAvatar(b)} size={56} style={{ opacity: rung.kind === 'locked' ? 0.35 : 1 }} />
                {rung.kind === 'beaten' && (
                  <span className={s.beaten}>
                    <Icon name="check" size={10} />
                  </span>
                )}
                <span className={s.botElo}>{b.elo}</span>
              </Link>
            )
          })}
        </div>
        <ChunkyButton onClick={onPlay} height={48} className={s.playNext} testId="ladder-play">
          {t('Play %@', next.name)}
        </ChunkyButton>
      </div>
    </DeskCard>
  )
}

/** The daily puzzle on a real board in the rail. */
export function DailyPuzzleCard({ puzzle, done, onSolve }: { puzzle: Puzzle; done: boolean; onSolve: () => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const white = solverColor(puzzle) === 'w'
  return (
    <DeskCard title={t('Daily puzzle')} trailing={<span className={s.mono}>{t('Rated %@', String(puzzle.rating))}</span>} testId="daily-card">
      <div ref={ref}>
        {width > 0 && (
          <button type="button" className={s.boardButton} onClick={onSolve} aria-label={t('Solve it')}>
            <MiniBoard fen={solvingFen(puzzle) ?? puzzle.fen} size={width} orientation={solverColor(puzzle)} />
          </button>
        )}
      </div>
      <div className={s.dailyFoot}>
        <span className={s.dailyTitle}>{white ? t('White to move') : t('Black to move')}</span>
        {done ? (
          <span className={s.solved}>
            <Icon name="check" size={16} style={{ color: 'var(--color-accent)' }} />
            {t('Solved today')}
          </span>
        ) : (
          <ChunkyButton onClick={onSolve} height={44} className={s.solve} testId="daily-solve">
            {t('Solve it')}
          </ChunkyButton>
        )}
      </div>
    </DeskCard>
  )
}

/** Rating, the goal and the last seven days of the streak. */
export function ProgressCard({ rating, goal, goalDate, streak, activeToday }: { rating?: number; goal?: number; goalDate?: Date; streak: number; activeToday: boolean }) {
  const cal = currentCalendar()
  const today = cal.startOfDay(new Date())
  // The streak's days end today when today counts already, else yesterday.
  const end = activeToday ? 0 : 1
  const days = Array.from({ length: 7 }, (_, i) => {
    const back = 6 - i
    const date = cal.addingDays(today, -back)
    return { date, on: streak > 0 && back >= end && back < end + streak, today: back === 0 }
  })
  const weekday = new Intl.DateTimeFormat(getLanguage(), { weekday: 'narrow' })
  const tier = rating !== undefined ? RatingTier.of(rating) : undefined
  const month = goalDate ? new Intl.DateTimeFormat(getLanguage(), { month: 'long' }).format(goalDate) : undefined
  return (
    <DeskCard title={t('Your rating')} testId="progress-card">
      {rating !== undefined && (
        <div className={s.ratingRow}>
          <span className={s.rating}>{rating}</span>
          {tier && <span className={s.tier}>{RatingTier.name(tier)}</span>}
        </div>
      )}
      {rating !== undefined && goal !== undefined && (
        <div className={s.goal}>
          <span className={s.muted}>
            {goal - rating > 0
              ? month
                ? t('Goal %@ by %@ · %lld to go', String(goal), month, goal - rating)
                : t('Goal %@ · %lld to go', String(goal), goal - rating)
              : month
                ? t('Goal %@ by %@ · reached', String(goal), month)
                : t('Goal %@ · reached', String(goal))}
          </span>
        </div>
      )}
      <div className={s.week} aria-label={streak > 0 ? t('%@ day streak', String(streak)) : t('No streak yet')}>
        {days.map((d) => (
          <span key={d.date.toISOString()} className={s.day}>
            <span className={`${s.dot} ${d.on ? s.dotOn : ''} ${d.today ? s.dotToday : ''}`}>{d.on && <Icon name="check" size={12} />}</span>
            <span className={s.dayName}>{weekday.format(d.date)}</span>
          </span>
        ))}
      </div>
      <span className={s.streakLine}>
        {streak > 0 ? (
          <>
            {t('%@ day streak', '\u0001').split('\u0001')[0]}
            <b>{streak}</b>
            {t('%@ day streak', '\u0001').split('\u0001')[1]}
          </>
        ) : (
          t('No streak yet')
        )}
      </span>
    </DeskCard>
  )
}
