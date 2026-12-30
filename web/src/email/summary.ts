// The weekly summary for the weekly email: a handful of numbers about the last 7 days, built
// from this browser's data. It is all that leaves the device: no games, moves, usernames or
// opponents. The worker checks it again (worker/summary.js) and renders the email from it.
import { isNegativeClass } from '../core/analysis/MoveClass'
import type { Motif } from '../core/analysis/Motifs'
import { OpeningBook } from '../core/analysis/OpeningBook'
import { isProGame, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { aggregateWeaknesses } from '../core/profile/ProfileStats'
import { buildRepertoire, insightsOf, type OpeningLookup, type WeakSpot } from '../core/repertoire/Repertoire'
import { Streak } from '../core/training/Streak'
import { allPuzzleProgress, db, getPref, getProfile, getStreak, listGames, ratingSnapshots, type ChessDB, type PuzzleProgressRow } from '../data/db'
import { historyGames, platformRatingOf, ProfileModel, userVerdicts } from '../data/profileModel'
import { mergePoints, pointsFromGames, type RatingPoint } from '../data/ratingHistory'
import type { Language } from '../i18n'

export interface WeeklySummary {
  v: 1
  /** Finished games in the last 7 days, and how they ended. */
  games: number
  wins: number
  losses: number
  draws: number
  /** Average accuracy of those games, 0-100. */
  accuracy: number | null
  /** The mistake theme seen most this week (else overall). */
  theme: Motif | null
  /** Puzzles solved in the last 7 days. */
  puzzles: number
  rushBest: number | null
  rating: number | null
  /** Rating now minus the rating 7 days ago. */
  ratingChange: number | null
  streak: number
  /** The opening of the line that costs most (its name only). */
  line: string | null
  lang: Language
}

const WEEK_MS = 7 * 24 * 3600 * 1000
const MAX_LINE = 80

export interface SummaryInput {
  now: Date
  /** The saved games (any order; analysis-board and pro games are left out here). */
  games: readonly GameSnapshot[]
  platformRating?: number
  history: readonly RatingPoint[]
  puzzles: readonly PuzzleProgressRow[]
  rushBest?: number
  streak: number
  lang: Language
  book: OpeningLookup
}

/** The opening name of the line to fix: the spot that costs most often, else the first weak spot. */
function lineToFix(games: readonly GameSnapshot[], book: OpeningLookup): string | null {
  const reps = [buildRepertoire(games, 'w', book), buildRepertoire(games, 'b', book)]
  const costs = insightsOf(reps, 4).find((i) => i.kind === 'costsMost')
  const spots: WeakSpot[] = reps.flatMap((r) => r.weakSpots).sort((a, b) => b.games - a.games || b.losses - a.losses)
  const spot = costs?.kind === 'costsMost' ? costs.spot : spots.find((s) => s.opening)
  const name = spot?.opening?.name?.trim()
  return name ? name.slice(0, MAX_LINE) : null
}

export function buildWeeklySummary(input: SummaryInput): WeeklySummary {
  const since = input.now.getTime() - WEEK_MS
  const own = input.games.filter((g) => !isProGame(g))
  const model = new ProfileModel(own, input.platformRating)
  const week = model.games.filter((g) => g.outcome !== undefined && g.snapshot.date.getTime() >= since && g.snapshot.date.getTime() <= input.now.getTime())

  const count = (o: string) => week.filter((g) => g.outcome === o).length
  const accuracies = week.map((g) => g.accuracy).filter((a): a is number => a !== undefined)
  const accuracy = accuracies.length ? Math.round(accuracies.reduce((a, b) => a + b, 0) / accuracies.length) : null

  const weekThemes = aggregateWeaknesses(
    week.flatMap((g) => userVerdicts(g.snapshot).filter((v) => isNegativeClass(v.classification)).map((v) => ({ motifs: v.motifs, date: g.snapshot.date }))),
  )
  const theme = weekThemes[0]?.motif ?? model.weaknesses[0]?.motif ?? null

  const rating = model.rating !== undefined ? Math.round(model.rating) : null
  // The rating as the chart had it a week ago: the last point on or before that day.
  const before = [...input.history].filter((p) => p.date.getTime() <= since).sort((a, b) => b.date.getTime() - a.date.getTime())[0]
  const ratingChange = rating !== null && before ? Math.round(rating - before.rating) : null

  const puzzles = input.puzzles.filter((p) => p.lastSolved && p.lastSolved.getTime() >= since).length

  return {
    v: 1,
    games: week.length,
    wins: count('win'),
    losses: count('loss'),
    draws: count('draw'),
    accuracy,
    theme,
    puzzles,
    rushBest: input.rushBest !== undefined && input.rushBest > 0 ? Math.round(input.rushBest) : null,
    rating,
    ratingChange,
    streak: input.streak,
    line: lineToFix(own.filter((g) => g.source !== 'freeplay'), input.book),
    lang: input.lang,
  }
}

/** The summary from this browser's database. */
export async function loadWeeklySummary(lang: Language, now: Date = new Date(), database: ChessDB = db): Promise<WeeklySummary> {
  await OpeningBook.load().catch(() => undefined)
  const [games, profile, stored, puzzles, streak, rushBest] = await Promise.all([
    listGames({}, database),
    getProfile(database),
    ratingSnapshots(database),
    allPuzzleProgress(database),
    getStreak(database),
    getPref('rush.best', database),
  ])
  const platformRating = platformRatingOf(profile)
  const model = new ProfileModel(games, platformRating)
  const history = mergePoints(pointsFromGames(historyGames(model), platformRating !== undefined), stored)
  return buildWeeklySummary({
    now,
    games,
    platformRating,
    history,
    puzzles,
    rushBest,
    streak: Streak.current(Streak.make(streak.count, streak.lastDay), now),
    lang,
    book: OpeningBook,
  })
}
