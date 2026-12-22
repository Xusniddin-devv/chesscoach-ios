// Port of App/Features/Home/HomeView.swift + TodayPlanCard.swift: Home in the coach's voice. A
// compact header (streak, rating → goal), the coach saying what today is about from real data,
// today's plan as a three-token path ending in the bot to play, and "Continue": the analysis
// board and the recent games as a filmstrip of final positions. The ladder stays one tap away.
// Imported games that haven't been read are analysed in the background while the page is open.
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { currentCalendar } from '../../core/calendar'
import { LessonLibrary, ALL_LESSON_TRACKS } from '../../core/lessons/Lesson'
import { makeWeaknessReport, motifShortName, weaknessReportTop } from '../../core/onboarding/OnboardingAnalysis'
import { TrainingPlan, type PlanTask } from '../../core/onboarding/TrainingPlan'
import { isFreeplay, isImported, type GameSnapshot } from '../../core/persistence/GameSnapshot'
import { BotLadder } from '../../core/play/BotLadder'
import { Bot } from '../../core/play/Bots'
import { PlayerProfile } from '../../core/play/PlayerProfile'
import { BlunderPuzzles } from '../../core/puzzles/BlunderPuzzles'
import { PuzzleBank } from '../../core/puzzles/PuzzleBank'
import { motifHeadline, RatingTier } from '../../core/profile/ProfileStats'
import { Rules, START_FEN } from '../../core/rules/Rules'
import { backgroundAnalysis } from '../../data/backgroundAnalysis'
import { allPuzzleProgress, completedLessonIds, latestPlan, savePlan, type PuzzleProgressRow } from '../../data/db'
import { useIsPro } from '../../data/player'
import { InstallCard } from './InstallCard'
import { blunderPuzzleCount, finalFen, ProfileModel, useProfileData, userVerdicts, type ProfileGame } from '../../data/profileModel'
import { currentStreak, LessonAllowance, notifyDataChanged, PuzzleAllowance, useDataVersion, WeaknessAllowance } from '../../data/training'
import { getLanguage, t } from '../../i18n'
import type { CoachPose } from '../../ui/Coach'
import { CoachSays } from '../../ui/CoachSays'
import { botAvatar, Icon, MiniBoard, ScreenSectionTitle } from '../../ui/components'
import { DeskPage } from '../../ui/desk/Desk'
import { useIsDesktop, useLanguage } from '../../ui/observable'
import { useUpgrade } from '../../ui/ProGate'
import { ChunkyButton } from '../../ui/training/Chunky'
import { makeSessionSetup } from '../puzzles/PuzzleSessionModel'
import { useFixIt } from '../profile/fixIt'
import { WeaknessCard } from '../profile/ProfileScreen'
import { DailyGmCard, LiveStreams } from '../pro/ProParts'
import { ContinueGrid, DailyPuzzleCard, LadderCard, ProgressCard, TodayCard } from './HomeDesk'
import type { PlaySetup } from '../play/PlaySetup'
import { PlanPath, type StepState } from './PlanPath'
import p from '../../ui/page.module.css'
import s from './Home.module.css'

/** The bot closest in strength to the player (800 → Rookie Ron until ratings exist). */
function suggestedBot(): Bot {
  return [...Bot.all].sort((a, b) => Math.abs(a.elo - PlayerProfile.defaultRating) - Math.abs(b.elo - PlayerProfile.defaultRating))[0]
}

interface Extra {
  plan: TrainingPlan | undefined
  progress: PuzzleProgressRow[]
  lessons: Set<string>
  streak: number
  activeToday: boolean
}

export function HomeScreen() {
  useLanguage()
  const navigate = useNavigate()
  const isPro = useIsPro()
  const data = useProfileData()
  const version = useDataVersion()
  const [extra, setExtra] = useState<Extra>()
  const upgradePuzzles = useUpgrade('unlimitedPuzzles')
  const upgradeLessons = useUpgrade('allLessons')
  const desktop = useIsDesktop()
  const fix = useFixIt(data)

  useEffect(() => {
    let live = true
    void (async () => {
      await PuzzleBank.load()
      const [row, progress, lessons, streak] = await Promise.all([latestPlan(), allPuzzleProgress(), completedLessonIds(), currentStreak()])
      if (live) setExtra({ plan: row ? TrainingPlan.localized(row.plan) : undefined, progress, lessons, streak: streak.count, activeToday: streak.activeToday })
    })()
    return () => {
      live = false
    }
  }, [version])

  // Imported games not read yet get a quick pass, quick results a full one (visible page only).
  useEffect(() => {
    void backgroundAnalysis.resumeStoredWork()
  }, [])

  if (!data || !extra) return <div className={`${p.page} ${p.loading}`} />

  const { model, profileRow, snapshots } = data
  const wins: Record<string, number> = {}
  for (const g of model.games) if (g.outcome === 'win' && g.bot) wins[g.bot.id] = (wins[g.bot.id] ?? 0) + 1
  const nextBot = new BotLadder(wins, model.rating).next ?? suggestedBot()
  const now = new Date()
  const cal = currentCalendar()
  const dayStart = cal.startOfDay(now)
  const plan = extra.plan

  // Today's plan
  const defaults: PlanTask[] = []
  const daily = PuzzleBank.daily(now)
  if (daily) defaults.push({ id: 'default-daily', kind: 'puzzles', title: t('Daily puzzle'), detail: t('One puzzle a day'), puzzleIds: [daily.id], count: 0 })
  const nextLesson = ALL_LESSON_TRACKS.map((tr) => LessonLibrary.lessons(tr).find((l) => !extra.lessons.has(l.id))).find((l) => l !== undefined)
  if (nextLesson) defaults.push({ id: 'default-lesson', kind: 'lesson', title: nextLesson.title, detail: t('Lesson'), puzzleIds: [], count: 0, lessonId: nextLesson.id })
  defaults.push({ id: 'default-play', kind: 'play', title: t('Play %@', nextBot.name), detail: t('Next on the ladder'), puzzleIds: [], count: 0, botId: nextBot.id })
  const steps = planSteps(plan, defaults, nextBot, now)
  const dayIndex = plan ? TrainingPlan.dayIndex(plan, now) : undefined

  const attemptedToday = (r: PuzzleProgressRow) => (r.lastAttempt?.getTime() ?? 0) >= dayStart.getTime()
  const recent = snapshots.slice(0, 40)
  const isDone = (task: PlanTask): boolean => {
    switch (task.kind) {
      case 'puzzles': {
        const ids = new Set(task.puzzleIds)
        return ids.size > 0 && extra.progress.filter((r) => ids.has(r.puzzleId) && attemptedToday(r)).length >= ids.size
      }
      case 'ownMistakes':
        return extra.progress.filter((r) => r.source === 'blunder' && attemptedToday(r)).length >= Math.max(1, task.count)
      case 'lesson':
        return task.lessonId !== undefined && extra.lessons.has(task.lessonId)
      case 'play':
        return recent.some((g) => g.date.getTime() >= dayStart.getTime() && g.botId === task.botId && !isImported(g))
    }
  }
  const current = steps.find((x) => !isDone(x))
  const stateOf = (task: PlanTask): StepState => (isDone(task) ? 'done' : task.id === current?.id ? 'current' : 'next')

  const play = (bot: Bot) => {
    const setup: PlaySetup = { botId: bot.id, mode: 'training', color: 'random' }
    navigate('/play/game', { state: setup })
  }

  const start = (task: PlanTask) => {
    const remaining = PuzzleAllowance.remaining(extra.progress, daily?.id, isPro, now)
    switch (task.kind) {
      case 'puzzles': {
        if (remaining === 0) return upgradePuzzles()
        const puzzles = task.puzzleIds.map((id) => PuzzleBank.puzzle(id)).filter((x) => x !== undefined).slice(0, remaining ?? Infinity)
        const theme = task.motif ? PuzzleBank.themes(task.motif)[0] : undefined
        navigate('/puzzles/session', { state: makeSessionSetup('practice', task.motif ? motifShortName(task.motif) : t('Puzzles'), puzzles, {}, theme) })
        return
      }
      case 'ownMistakes': {
        if (remaining === 0) return upgradePuzzles()
        const done = new Set(extra.progress.filter(attemptedToday).map((r) => r.puzzleId))
        const own = recent.filter((g) => !isFreeplay(g)).flatMap((g) => BlunderPuzzles.from(g)).filter((pz) => !done.has(pz.id))
        const queue = own.slice(0, Math.min(Math.max(1, task.count), remaining ?? Infinity))
        if (queue.length === 0) return
        navigate('/puzzles/session', { state: makeSessionSetup('review', t('Your mistakes'), queue, Object.fromEntries(queue.map((q) => [q.id, 'blunder' as const]))) })
        return
      }
      case 'lesson': {
        const lesson = task.lessonId ? LessonLibrary.lesson(task.lessonId) : undefined
        if (!lesson) return
        if (LessonAllowance.isLocked(lesson, isPro)) return upgradeLessons()
        navigate(`/learn/lesson/${lesson.id}`)
        return
      }
      case 'play': {
        const bot = Bot.all.find((b) => b.id === task.botId)
        if (bot) play(bot)
      }
    }
  }

  const rebuild = async (old: TrainingPlan) => {
    const real = snapshots.filter((g) => !isFreeplay(g))
    const report = makeWeaknessReport(real)
    const top = weaknessReportTop(report)
    const own = real.flatMap((g) => BlunderPuzzles.from(g)).length
    const next = TrainingPlan.make({ weaknesses: top.length === 0 ? old.focus : top, rating: profileRow?.currentRating ?? old.rating, ownMistakes: own, completedLessons: extra.lessons })
    await savePlan(next)
    notifyDataChanged()
  }

  const coach = coachLine(model, planHook(planSteps(plan, [], nextBot, now)), nextBot)
  const latestLine = snapshots.find(isFreeplay)

  const header = (
    <HomeHeader
      streak={extra.streak}
      rating={model.rating ?? profileRow?.currentRating}
      hasEstimate={model.rating !== undefined || profileRow !== undefined}
      goal={profileRow?.goalRating}
      goalDate={profileRow?.goalDate}
      played={model.finishedCount}
    />
  )
  const planAction = current ? (
    <ChunkyButton onClick={() => start(current)} testId="plan-start" className={s.start}>
      {t('Start · %@', current.title)}
    </ChunkyButton>
  ) : plan && dayIndex === undefined ? (
    <ChunkyButton onClick={() => void rebuild(plan)} testId="plan-rebuild" className={s.start}>
      {t('Build next week')}
    </ChunkyButton>
  ) : (
    <p className={`${p.secondary} ${s.done}`}>{t("Today's plan is done. Come back tomorrow, or play a game for fun.")}</p>
  )

  if (desktop) {
    const rating = model.rating ?? profileRow?.currentRating
    const habit = WeaknessAllowance.split(model.weaknesses, isPro).open[0]
    const dailyDone = daily ? extra.progress.some((r) => r.puzzleId === daily.id && r.lastSolved !== undefined && cal.isSameDay(r.lastSolved, now)) : false
    return (
      <DeskPage
        testId="home"
        rail={
          <>
            {daily && <DailyPuzzleCard puzzle={daily} done={dailyDone} onSolve={() => navigate('/puzzles/session', { state: makeSessionSetup('daily', t('Daily puzzle'), [daily]) })} />}
            <DailyGmCard variant="rail" />
            <ProgressCard rating={rating} goal={profileRow?.goalRating} goalDate={profileRow?.goalDate} streak={extra.streak} activeToday={extra.activeToday} />
            {habit && <WeaknessCard weakness={habit} gradedGames={model.gradedGames} onFix={() => void fix(habit.motif)} />}
            <LiveStreams variant="rail" limit={3} />
          </>
        }
      >
        {header}
        <TodayCard
          coach={coach}
          steps={steps}
          state={stateOf}
          onStep={start}
          dayLabel={plan && dayIndex !== undefined ? t('Day %lld of %lld', dayIndex + 1, plan.days.length) : undefined}
          action={planAction}
        />
        <ContinueGrid games={model.games} latestLine={latestLine} emptyLine={t('Your games show up here, ready to review.')} />
        <LadderCard ladder={new BotLadder(wins, model.rating)} next={nextBot} onPlay={() => play(nextBot)} />
      </DeskPage>
    )
  }

  return (
    <div className={p.page} data-testid="home">
      <HomeHeader
        streak={extra.streak}
        rating={model.rating ?? profileRow?.currentRating}
        hasEstimate={model.rating !== undefined || profileRow !== undefined}
        goal={profileRow?.goalRating}
        goalDate={profileRow?.goalDate}
        played={model.finishedCount}
      />
      <div className={s.coach}>
        <CoachSays pose={coach.pose} text={coach.text} size={118} inset={16} lift={26} />
      </div>

      <section className={s.plan}>
        <ScreenSectionTitle text={t("Today's plan")} trailing={plan && dayIndex !== undefined ? t('Day %lld of %lld', dayIndex + 1, plan.days.length) : undefined} />
        <div className={s.path}>
          <PlanPath steps={steps} state={stateOf} onStep={start} />
        </div>
        {current ? (
          <ChunkyButton onClick={() => start(current)} testId="plan-start" className={s.start}>
            {t('Start · %@', current.title)}
          </ChunkyButton>
        ) : plan && dayIndex === undefined ? (
          <ChunkyButton onClick={() => void rebuild(plan)} testId="plan-rebuild" className={s.start}>
            {t('Build next week')}
          </ChunkyButton>
        ) : (
          <p className={`${p.secondary} ${s.done}`}>{t("Today's plan is done. Come back tomorrow, or play a game for fun.")}</p>
        )}
      </section>

      <Link to="/play" className={s.ladder} data-testid="sparring-ladder">
        <img src={botAvatar(nextBot)} alt="" width={28} height={28} className={s.ladderAvatar} />
        <span className={s.ladderText}>{t('Sparring ladder · next up %@', nextBot.name)}</span>
        <Icon name="forward" size={13} style={{ color: 'var(--color-text-secondary)' }} />
      </Link>
      <Link to="/pro" className={s.ladder} data-testid="home-pro-games">
        <span className={s.proIcon}>
          <Icon name="piece-king" size={18} />
        </span>
        <span className={s.ladderText}>{t('Pro games · %@', t('Gukesh vs Sindarov'))}</span>
        <Icon name="forward" size={13} style={{ color: 'var(--color-text-secondary)' }} />
      </Link>

      <div className={s.continueTitle}>
        <ScreenSectionTitle text={t('Continue')} />
      </div>
      <div className={s.strip}>
        <Link to={latestLine ? `/analysis?id=${latestLine.id}` : '/analysis'} className={s.thumb} aria-label={t('Analysis board')} data-testid="continue-analysis">
          <AnalysisThumb line={latestLine} />
        </Link>
        {model.games.slice(0, 12).map((g) => (
          <Link key={g.snapshot.id} to={`/review/${g.snapshot.id}`} className={s.thumb} data-testid="continue-game">
            <GameThumb game={g} />
          </Link>
        ))}
      </div>
      {model.games.length === 0 && <p className={`${p.secondary} ${s.done}`} style={{ marginTop: 8 }}>{t('Your games show up here, ready to review.')}</p>}
      <DailyGmCard variant="feed" />
      <LiveStreams variant="feed" limit={3} />
      <InstallCard />
    </div>
  )
}

/** Three steps: up to two practice tasks of the day, then a game as the boss. */
export function planSteps(plan: TrainingPlan | undefined, defaults: PlanTask[], boss: Bot, now: Date): PlanTask[] {
  const i = plan ? TrainingPlan.dayIndex(plan, now) : undefined
  if (!plan || i === undefined) return defaults
  const tasks = plan.days[i].tasks
  const weekGame = plan.days.flatMap((d) => d.tasks).find((x) => x.kind === 'play')
  const play: PlanTask =
    tasks.find((x) => x.kind === 'play') ??
    (weekGame
      ? { id: `boss-${i}`, kind: 'play', title: weekGame.title, detail: weekGame.detail, puzzleIds: [], count: 0, botId: weekGame.botId }
      : { id: `boss-${boss.id}`, kind: 'play', title: t('Play %@', boss.name), detail: t('Next on the ladder'), puzzleIds: [], count: 0, botId: boss.id })
  const practice = tasks.filter((x) => x.kind !== 'play').slice(0, 2)
  return practice.length === 0 ? defaults : [...practice, play]
}

/** What the coach says the day is: "five puzzles from your games, then Cadet". */
function planHook(steps: PlanTask[]): string | undefined {
  const first = steps[0]
  if (!first) return undefined
  const start = first.title.slice(0, 1).toLocaleLowerCase(getLanguage()) + first.title.slice(1)
  const boss = steps.at(-1)
  const bot = boss?.kind === 'play' ? Bot.all.find((b) => b.id === boss.botId) : undefined
  if (bot && steps.length > 1) return t('%@, then **%@**', start, bot.name)
  return start
}

/** The coach's line from real data: the last game, the habit that keeps costing points, and what today is. */
function coachLine(profile: ProfileModel, hook: string | undefined, nextBot: Bot): { text: string; pose: CoachPose } {
  const last = profile.games[0]
  if (!last) return { text: t("I'm your coach. Today: the daily puzzle, a first lesson, then a game with **%@**. I'll learn how you play.", nextBot.name), pose: 'neutral' }
  const parts: string[] = []
  let pose: CoachPose = 'neutral'
  const cal = currentCalendar()
  const now = new Date()
  const when = cal.isSameDay(last.snapshot.date, now) ? 'today' : cal.isSameDay(last.snapshot.date, cal.addingDays(now, -1)) ? 'yesterday' : 'earlier'
  const bot = last.botName
  switch (last.outcome) {
    case 'win':
      parts.push(when === 'today' ? t('You beat **%@** earlier today.', bot) : when === 'yesterday' ? t('You beat **%@** yesterday.', bot) : t('You beat **%@** last time.', bot))
      pose = 'pleased'
      break
    case 'loss':
      parts.push(when === 'today' ? t('**%@** got you earlier today.', bot) : when === 'yesterday' ? t('**%@** got you yesterday.', bot) : t('**%@** got you last time.', bot))
      break
    case 'draw':
      parts.push(when === 'today' ? t('A draw with **%@** earlier today.', bot) : when === 'yesterday' ? t('A draw with **%@** yesterday.', bot) : t('A draw with **%@** last time.', bot))
      break
    default:
      parts.push(t('Your game with **%@** is still open.', bot))
  }
  if (isImported(last.snapshot) && last.snapshot.analysis) {
    const count = blunderPuzzleCount(last.snapshot)
    if (count === 1) parts.push(t('One mistake in it is now a puzzle.'))
    else if (count > 1) parts.push(t('%lld mistakes in it are now puzzles.', count))
  }
  const habit = profile.weaknesses[0]
  if (habit) {
    const recentGames = profile.games.slice(0, 5).filter((g) => userVerdicts(g.snapshot).some((v) => v.motifs.includes(habit.motif))).length
    if (recentGames > 1) {
      parts.push(t('%@ - in %lld of your last %lld games.', motifHeadline(habit.motif), recentGames, Math.min(5, profile.games.length)))
      pose = 'concerned'
    }
  }
  if (hook) parts.push(t('Now: %@.', hook))
  return { text: parts.join(' '), pose }
}

/** Streak on the left; rating → goal with a thin progress line on the right. */
function HomeHeader({ streak, rating, hasEstimate, goal, goalDate, played }: { streak: number; rating?: number; hasEstimate: boolean; goal?: number; goalDate?: Date; played: number }) {
  let right
  if (rating !== undefined && goal !== undefined) {
    const progress = `${rating} → ${goal}`
    if (goalDate) {
      const month = new Intl.DateTimeFormat(getLanguage(), { month: 'long' }).format(goalDate)
      const [before, after] = t('%@ by %@', '\u0001', month).split('\u0001')
      right = (
        <span className={s.secondary}>
          {before}
          <span className={s.strong}>{progress}</span>
          {after}
        </span>
      )
    } else right = <span className={s.strong}>{progress}</span>
  } else if (rating !== undefined && hasEstimate) {
    right = <span className={s.strong}>{`${rating} · ${RatingTier.name(RatingTier.of(rating))}`}</span>
  } else {
    right = <span className={s.secondary}>{t('%lld of 3 games to your rating', played)}</span>
  }
  let left
  if (streak > 0) {
    const [before, after] = t('%@ day streak', '\u0001').split('\u0001')
    left = (
      <span>
        {before}
        <span className={s.streakNumber}>{streak}</span>
        {after}
      </span>
    )
  } else left = <span className={s.secondary}>{t('No streak yet')}</span>
  return (
    <header className={s.header} data-testid="home-header">
      <div className={s.headerRow}>
        <span className={s.streak}>{left}</span>
        <span className={s.rating}>{right}</span>
      </div>
      {rating !== undefined && goal !== undefined && (
        <div className={s.goalBar}>
          <span style={{ width: `${Math.max(1, Math.min(Math.max((rating - Math.max(0, goal - 700)) / Math.max(1, goal - Math.max(0, goal - 700)), 0), 1) * 100)}%` }} />
        </div>
      )}
    </header>
  )
}

const THUMB = 112

/** Desktop grids size the tiles; phones keep the 112 px filmstrip. */
const sized = (size: number | undefined) => (size === undefined ? undefined : { width: size, height: size })

export function AnalysisThumb({ line, size }: { line: GameSnapshot | undefined; size?: number }) {
  const fen = line ? (Rules.fen(line.startFen, line.moves) ?? line.startFen) : START_FEN
  return (
    <>
      <span className={s.thumbBoard} style={sized(size)}>
        <MiniBoard fen={fen} size={size ?? THUMB} />
        <span className={s.tag}>{line && line.moves.length > 0 ? t('Board') : t('New')}</span>
      </span>
      <span className={s.thumbCaption} style={size === undefined ? undefined : { width: size }}>
        <Icon name="edit" size={14} style={{ color: 'var(--color-text-secondary)' }} />
        <span className={s.thumbName}>{t('Analysis board')}</span>
      </span>
    </>
  )
}

export function GameThumb({ game, size }: { game: ProfileGame; size?: number }) {
  const result =
    game.outcome === 'win' ? { text: t('Won'), accent: true } : game.outcome === 'loss' ? { text: t('Lost'), accent: false } : game.outcome === 'draw' ? { text: t('Drawn'), accent: false } : { text: t('Unfinished'), accent: false }
  const acc = game.accuracy !== undefined ? Math.round(game.accuracy) : undefined
  const bot = game.botName
  const label =
    acc !== undefined
      ? game.outcome === 'win'
        ? t('Won against %@, accuracy %lld percent', bot, acc)
        : game.outcome === 'loss'
          ? t('Lost against %@, accuracy %lld percent', bot, acc)
          : game.outcome === 'draw'
            ? t('Drawn against %@, accuracy %lld percent', bot, acc)
            : t('Unfinished against %@, accuracy %lld percent', bot, acc)
      : game.outcome === 'win'
        ? t('Won against %@', bot)
        : game.outcome === 'loss'
          ? t('Lost against %@', bot)
          : game.outcome === 'draw'
            ? t('Drawn against %@', bot)
            : t('Unfinished against %@', bot)
  return (
    <span aria-label={label} className={s.thumbInner}>
      <span className={s.thumbBoard} style={sized(size)}>
        <MiniBoard fen={finalFen(game.snapshot)} size={size ?? THUMB} orientation={game.snapshot.userColor} />
        <span className={s.tag} style={{ color: result.accent ? 'var(--color-accent)' : 'var(--color-text-secondary)' }}>
          {result.text}
        </span>
      </span>
      <span className={s.thumbCaption} style={size === undefined ? undefined : { width: size }}>
        {game.bot && <img src={botAvatar(game.bot)} alt="" width={20} height={20} className={s.thumbAvatar} />}
        <span className={s.thumbName}>{game.botName}</span>
        {acc !== undefined && <span className={s.thumbAcc}>{acc}%</span>}
      </span>
    </span>
  )
}
