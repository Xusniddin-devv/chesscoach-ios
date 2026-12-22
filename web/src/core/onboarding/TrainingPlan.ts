// Port of ChessCore/Onboarding/TrainingPlan.swift: a week of training built from the user's
// weaknesses (or onboarding answers).
import { t } from '../../i18n'
import { isMotif, type Motif } from '../analysis/Motifs'
import { currentCalendar, type DayCalendar } from '../calendar'
import { LessonLibrary, lessonTrackTitle, type LessonTrack } from '../lessons/Lesson'
import { Bot } from '../play/Bots'
import { PuzzleBank } from '../puzzles/PuzzleBank'
import { motifShortName } from './OnboardingAnalysis'

export type PlanTaskKind =
  /** Bank puzzles on a weakness (`puzzleIds`). */
  | 'puzzles'
  /** Puzzles made from the user's own mistakes (built at launch; `count` of them). */
  | 'ownMistakes'
  /** A Learn lesson (`lessonId`). */
  | 'lesson'
  /** A game against a bot (`botId`), Training mode. */
  | 'play'

/** One thing to do on a plan day. */
export interface PlanTask {
  id: string
  kind: PlanTaskKind
  title: string
  detail: string
  puzzleIds: string[]
  count: number
  lessonId?: string
  botId?: string
  motif?: Motif
}

function planTask(p: Omit<PlanTask, 'puzzleIds' | 'count'> & Partial<Pick<PlanTask, 'puzzleIds' | 'count'>>): PlanTask {
  const task: PlanTask = { id: p.id, kind: p.kind, title: p.title, detail: p.detail, puzzleIds: p.puzzleIds ?? [], count: p.count ?? 0 }
  if (p.lessonId !== undefined) task.lessonId = p.lessonId
  if (p.botId !== undefined) task.botId = p.botId
  if (p.motif !== undefined) task.motif = p.motif
  return task
}

export interface PlanDay {
  /** 0…6. */
  index: number
  /** The day's theme: "Undefended pieces". */
  focus: string
  tasks: PlanTask[]
}

/** How often the player plays (the coach asks during the import). It sizes each day's tasks. */
export type PlayFrequency = 'daily' | 'fewTimesAWeek' | 'weekends'
export const ALL_PLAY_FREQUENCIES: readonly PlayFrequency[] = ['daily', 'fewTimesAWeek', 'weekends']

export function playFrequencyTitle(f: PlayFrequency): string {
  switch (f) {
    case 'daily': return t('Daily')
    case 'fewTimesAWeek': return t('Few times a week')
    case 'weekends': return t('Weekends')
  }
}

/** Puzzles per puzzle task (and own mistakes per review). */
export function puzzlesPerTask(f: PlayFrequency): number {
  switch (f) {
    case 'daily': return 8
    case 'fewTimesAWeek': return TrainingPlan.puzzlesPerTask
    case 'weekends': return 3
  }
}

export interface TrainingPlan {
  created: Date
  rating: number
  focus: Motif[]
  days: PlanDay[]
}

export interface MakePlanOptions {
  /** Most costly first (from `WeaknessReport` top or onboarding answers). */
  weaknesses: readonly Motif[]
  rating: number
  /** Puzzles available from the user's own games (enables day 1 and 7 reviews). */
  ownMistakes: number
  /** Lesson ids already done, skipped where possible. */
  completedLessons?: ReadonlySet<string>
  /** Track for lessons that aren't tied to a weakness (new players' goal). */
  preferredTrack?: LessonTrack
  frequency?: PlayFrequency
  now?: Date
}

function puzzlesTitle(motif: Motif, n: number): string {
  switch (motif) {
    case 'hanging-piece': return t('%lld puzzles: undefended pieces', n)
    case 'allowed-fork': return t('%lld puzzles: forks', n)
    case 'missed-capture': return t('%lld puzzles: free material', n)
    case 'allowed-mate': return t('%lld puzzles: mate threats', n)
    case 'missed-mate': return t('%lld puzzles: finding mate', n)
    case 'opening-principle': return t('%lld puzzles: opening basics', n)
  }
}

/** The note on a bot game that trains `motif`: "Watch for forks." */
function watchFor(motif: Motif): string {
  switch (motif) {
    case 'hanging-piece': return t('Watch for undefended pieces.')
    case 'allowed-fork': return t('Watch for forks.')
    case 'missed-capture': return t('Watch for free material.')
    case 'allowed-mate': return t('Watch for mate threats.')
    case 'missed-mate': return t('Watch for finding mate.')
    case 'opening-principle': return t('Watch for opening basics.')
  }
}

function puzzleDetail(motif: Motif): string {
  switch (motif) {
    case 'hanging-piece': return t('Spot the piece nobody guards.')
    case 'allowed-fork': return t('One move, two targets.')
    case 'missed-capture': return t("Take what's free, check what's guarded.")
    case 'allowed-mate': return t('See the mate coming before it lands.')
    case 'missed-mate': return t("Finish the game when it's there.")
    case 'opening-principle': return t('Develop first, queen later.')
  }
}

const lessonDetail = (track: LessonTrack) => t('Lesson · %@', lessonTrackTitle(track))
const playTitle = (bot: Bot) => t('Play %@', bot.name)
const ownTitle = (n: number) => t('%lld of your own mistakes', n)
const ownDetail = () => t('Find the move you missed')
const day1Note = () => t('Training mode. The coach stops you on a blunder.')
const day7Note = () => t('One level up. See what stuck.')
const mixed = () => t('Mixed')
const testDay = () => t('Test day')

export interface TrainingPlanApi {
  readonly length: number
  readonly puzzlesPerTask: number
  /** Weaknesses used when the games show fewer than three (or there are no games). */
  readonly defaultFocus: readonly Motif[]
  /** Builds the week. Needs `PuzzleBank.load()` first for puzzle tasks to have puzzles. */
  make(o: MakePlanOptions): TrainingPlan
  /** Day index for `date` (0 on the creation day), or undefined after the week. */
  dayIndex(plan: TrainingPlan, date: Date, calendar?: DayCalendar): number | undefined
  /**
   * The same plan with every title, detail and day theme rebuilt in the current language. Plans
   * are saved with their text, so one made before a language change would otherwise keep the
   * old language for the rest of its week. Ids, puzzles, lessons and bots are kept.
   */
  localized(plan: TrainingPlan): TrainingPlan
  /** The sparring partner: the strongest bot at or below the rating (at least Pip). */
  recommendedBot(rating: number): Bot
  /** Which Learn track trains a weakness best. */
  lessonTrack(motif: Motif): LessonTrack
  puzzlesTitle(motif: Motif, count: number): string
  watchFor(motif: Motif): string
  puzzleDetail(motif: Motif): string
  /** JSON-safe copy (created as epoch ms). */
  encode(plan: TrainingPlan): Record<string, unknown>
  /** Inverse of `encode`; also accepts a Date or an ISO string for `created`. Throws on bad data. */
  decode(json: unknown): TrainingPlan
}

export const TrainingPlan: TrainingPlanApi = {
  length: 7,
  puzzlesPerTask: 5,
  defaultFocus: ['hanging-piece', 'allowed-fork', 'missed-mate'],

  make({ weaknesses, rating, ownMistakes, completedLessons = new Set(), preferredTrack, frequency = 'fewTimesAWeek', now = new Date() }) {
    const perTask = puzzlesPerTask(frequency)
    const focus: Motif[] = []
    for (const m of [...weaknesses, ...TrainingPlan.defaultFocus]) if (!focus.includes(m)) focus.push(m)
    focus.splice(3)

    const usedPuzzles = new Set<string>()
    const usedLessons = new Set(completedLessons)
    const bot = TrainingPlan.recommendedBot(rating)
    const stretch = Bot.all.find((b) => b.elo > bot.elo) ?? bot

    const puzzles = (motif: Motif, day: number): PlanTask => {
      const ids = PuzzleBank.forWeakness(motif, rating, usedPuzzles)
        .slice(0, perTask)
        .map((p) => p.id)
      ids.forEach((id) => usedPuzzles.add(id))
      return planTask({
        id: `d${day}-puzzles-${motif}`, kind: 'puzzles', title: puzzlesTitle(motif, ids.length),
        detail: puzzleDetail(motif), puzzleIds: ids, count: ids.length, motif,
      })
    }
    const lesson = (motif: Motif | undefined, day: number, firstOnly = false): PlanTask | undefined => {
      const track = motif !== undefined ? TrainingPlan.lessonTrack(motif) : (preferredTrack ?? 'checkmates')
      const pool = LessonLibrary.lessons(track)
      // Day 1 stays free: the first lesson of a track is always unlocked.
      const candidates = firstOnly ? pool.slice(0, 1) : pool
      const l = candidates.find((c) => !usedLessons.has(c.id)) ?? (firstOnly ? undefined : pool[0])
      if (!l) return undefined
      usedLessons.add(l.id)
      return planTask({ id: `d${day}-lesson-${l.id}`, kind: 'lesson', title: l.title, detail: lessonDetail(track), lessonId: l.id, motif })
    }
    const play = (b: Bot, day: number, note: string): PlanTask =>
      planTask({ id: `d${day}-play-${b.id}`, kind: 'play', title: playTitle(b), detail: note, botId: b.id })
    const review = (day: number): PlanTask => {
      const n = Math.min(perTask, ownMistakes)
      return planTask({ id: `d${day}-own`, kind: 'ownMistakes', title: ownTitle(n), detail: ownDetail(), count: n })
    }
    const compact = (tasks: (PlanTask | undefined)[]) => tasks.filter((x): x is PlanTask => x !== undefined)

    const [a, b, c] = focus
    const days: PlanDay[] = []
    // Day 1: the most costly habit, own mistakes if we have them, and a free lesson.
    days.push({
      index: 0, focus: motifShortName(a),
      tasks: compact([ownMistakes >= 3 ? review(0) : puzzles(a, 0), lesson(preferredTrack === undefined ? a : undefined, 0, true)]),
    })
    days.push({ index: 1, focus: motifShortName(a), tasks: [puzzles(a, 1), play(bot, 1, day1Note())] })
    days.push({ index: 2, focus: motifShortName(b), tasks: compact([puzzles(b, 2), lesson(b, 2)]) })
    days.push({ index: 3, focus: motifShortName(b), tasks: [puzzles(b, 3), play(bot, 3, watchFor(b))] })
    days.push({ index: 4, focus: motifShortName(c), tasks: compact([puzzles(c, 4), lesson(c, 4)]) })
    days.push({ index: 5, focus: mixed(), tasks: [puzzles(a, 5), puzzles(c, 5)] })
    days.push({
      index: 6, focus: testDay(),
      tasks: [ownMistakes >= 3 ? review(6) : puzzles(b, 6), play(stretch, 6, day7Note())],
    })
    return { created: now, rating, focus, days }
  },

  dayIndex(plan, date, calendar = currentCalendar()) {
    if (plan.days.length === 0) return undefined
    const day = calendar.days(plan.created, date)
    if (day >= 0 && day < plan.days.length) return day
    return day < 0 ? 0 : undefined
  },

  localized(plan) {
    const focus = plan.focus
    const relocalize = (task: PlanTask, day: number): PlanTask => {
      const tt = { ...task }
      switch (task.kind) {
        case 'puzzles':
          if (task.motif !== undefined) {
            tt.title = puzzlesTitle(task.motif, task.count)
            tt.detail = puzzleDetail(task.motif)
          }
          break
        case 'ownMistakes':
          tt.title = ownTitle(task.count)
          tt.detail = ownDetail()
          break
        case 'lesson': {
          const lesson = task.lessonId !== undefined ? LessonLibrary.lesson(task.lessonId) : undefined
          if (lesson) {
            tt.title = lesson.title
            tt.detail = lessonDetail(lesson.track)
          }
          break
        }
        case 'play': {
          const bot = task.botId !== undefined ? Bot.all.find((b) => b.id === task.botId) : undefined
          if (bot) tt.title = playTitle(bot)
          if (day === 1) tt.detail = day1Note()
          else if (day === 3 && focus[1] !== undefined) tt.detail = watchFor(focus[1])
          else if (day === 6) tt.detail = day7Note()
          break
        }
      }
      return tt
    }
    return {
      ...plan,
      days: plan.days.map((day) => {
        const d = { ...day }
        switch (day.index) {
          case 0:
          case 1:
            if (focus[0] !== undefined) d.focus = motifShortName(focus[0])
            break
          case 2:
          case 3:
            if (focus[1] !== undefined) d.focus = motifShortName(focus[1])
            break
          case 4:
            if (focus[2] !== undefined) d.focus = motifShortName(focus[2])
            break
          case 5:
            d.focus = mixed()
            break
          case 6:
            d.focus = testDay()
            break
        }
        d.tasks = day.tasks.map((task) => relocalize(task, day.index))
        return d
      }),
    }
  },

  recommendedBot(rating) {
    let found: Bot | undefined
    for (const b of Bot.all) if (b.elo <= rating) found = b
    return found ?? Bot.all[0]
  },

  lessonTrack(motif) {
    switch (motif) {
      case 'allowed-mate':
      case 'missed-mate':
        return 'checkmates'
      case 'opening-principle':
        return 'openings'
      // Tactics habits: endgames teach piece coordination and counting.
      case 'hanging-piece':
      case 'allowed-fork':
      case 'missed-capture':
        return 'endgames'
    }
  },

  puzzlesTitle,
  watchFor,
  puzzleDetail,

  encode(plan) {
    return JSON.parse(JSON.stringify({ ...plan, created: plan.created.getTime() })) as Record<string, unknown>
  },

  decode(json) {
    const fail = (why: string): never => {
      throw new Error(`TrainingPlan.decode: ${why}`)
    }
    if (typeof json !== 'object' || json === null) return fail('not an object')
    const o = json as Record<string, unknown>
    const c = o.created
    const created =
      c instanceof Date ? c : typeof c === 'number' ? new Date(c) : typeof c === 'string' && !Number.isNaN(Date.parse(c)) ? new Date(c) : fail('created')
    if (typeof o.rating !== 'number') fail('rating')
    if (!Array.isArray(o.focus) || !o.focus.every(isMotif)) fail('focus')
    if (!Array.isArray(o.days)) fail('days')
    const kinds: readonly string[] = ['puzzles', 'ownMistakes', 'lesson', 'play']
    const days = (o.days as unknown[]).map((d): PlanDay => {
      if (typeof d !== 'object' || d === null) return fail('day')
      const day = d as Record<string, unknown>
      if (typeof day.index !== 'number' || typeof day.focus !== 'string' || !Array.isArray(day.tasks)) fail('day fields')
      return {
        index: day.index as number,
        focus: day.focus as string,
        tasks: (day.tasks as unknown[]).map((x): PlanTask => {
          if (typeof x !== 'object' || x === null) return fail('task')
          const k = x as Record<string, unknown>
          if (typeof k.id !== 'string' || typeof k.kind !== 'string' || !kinds.includes(k.kind)) fail('task id/kind')
          if (typeof k.title !== 'string' || typeof k.detail !== 'string') fail('task text')
          return planTask({
            id: k.id as string,
            kind: k.kind as PlanTaskKind,
            title: k.title as string,
            detail: k.detail as string,
            puzzleIds: Array.isArray(k.puzzleIds) ? k.puzzleIds.filter((p): p is string => typeof p === 'string') : [],
            count: typeof k.count === 'number' ? k.count : 0,
            lessonId: typeof k.lessonId === 'string' ? k.lessonId : undefined,
            botId: typeof k.botId === 'string' ? k.botId : undefined,
            motif: isMotif(k.motif) ? k.motif : undefined,
          })
        }),
      }
    })
    return { created, rating: o.rating as number, focus: o.focus as Motif[], days }
  },
}

/** New players: three tapped answers instead of imported games. */
export type NewPlayerRules = 'learning' | 'knowRules' | 'knowTactics'
export type NewPlayerPlayed = 'never' | 'few' | 'lots'
export type NewPlayerGoal = 'winMore' | 'openings' | 'checkmates'
export const ALL_NEW_PLAYER_RULES: readonly NewPlayerRules[] = ['learning', 'knowRules', 'knowTactics']
export const ALL_NEW_PLAYER_PLAYED: readonly NewPlayerPlayed[] = ['never', 'few', 'lots']
export const ALL_NEW_PLAYER_GOALS: readonly NewPlayerGoal[] = ['winMore', 'openings', 'checkmates']

export interface NewPlayerAnswers {
  rules: NewPlayerRules
  played: NewPlayerPlayed
  goal: NewPlayerGoal
}

export const NewPlayerAnswers = {
  /** A starting estimate: 400 for someone learning the moves, up to 1000. */
  estimatedRating(a: NewPlayerAnswers): number {
    return 400 + ALL_NEW_PLAYER_RULES.indexOf(a.rules) * 200 + ALL_NEW_PLAYER_PLAYED.indexOf(a.played) * 100
  },

  weaknesses(a: NewPlayerAnswers): Motif[] {
    switch (a.goal) {
      case 'winMore': return ['hanging-piece', 'allowed-fork', 'missed-capture']
      case 'openings': return ['opening-principle', 'hanging-piece', 'allowed-fork']
      case 'checkmates': return ['missed-mate', 'allowed-mate', 'hanging-piece']
    }
  },

  track(a: NewPlayerAnswers): LessonTrack {
    switch (a.goal) {
      case 'winMore': return a.rules === 'learning' ? 'checkmates' : 'endgames'
      case 'openings': return 'openings'
      case 'checkmates': return 'checkmates'
    }
  },
}
