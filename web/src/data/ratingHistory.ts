// The rating over time for the chart on You. Only the current rating is kept elsewhere, so the
// rating shown is stored once a day (Dexie `ratingHistory`, the day's last value), and the days
// before the first snapshot are filled from the games already saved: an imported player's
// chess.com / Lichess rating as it was in each game, or for a new player the app's own estimate
// as it stood at the end of each day with a finished game.
import { currentCalendar, type DayCalendar } from '../core/calendar'
import { estimateRating, type RatedGame } from '../core/profile/ProfileStats'
import { db, putRatingSnapshot, ratingSnapshots, type ChessDB, type RatingSnapshotRow } from './db'

export interface RatingPoint {
  /** Local day, YYYY-MM-DD. */
  day: string
  /** The day's start (the chart's x). */
  date: Date
  rating: number
}

export type RatingRange = '1M' | '3M' | 'All'

/** Local day as YYYY-MM-DD. */
export function ratingDay(date: Date, cal: DayCalendar = currentCalendar()): string {
  const [y, m, d] = cal.ymd(date)
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function dayStart(day: string, cal: DayCalendar): Date {
  const [y, m, d] = day.split('-').map(Number)
  return cal.date(y, m, d)
}

/** A finished game as the history sees it. */
export interface HistoryGame {
  date: Date
  /** Imported from chess.com / Lichess: the player's rating in that game. */
  platformRating?: number
  /** For the app's own estimate (bot games and imported ones alike). */
  rated?: RatedGame
}

/**
 * One point per day with games. `platform`: the imported player's ratings in their games (the
 * day's last game). Otherwise the app's estimate after each day (needs 3 games, like the rating).
 */
export function pointsFromGames(games: readonly HistoryGame[], platform: boolean, cal: DayCalendar = currentCalendar()): RatingPoint[] {
  const byDay = new Map<string, number>()
  const sorted = [...games].sort((a, b) => a.date.getTime() - b.date.getTime())
  if (platform) {
    for (const g of sorted) if (g.platformRating !== undefined && g.platformRating > 0) byDay.set(ratingDay(g.date, cal), g.platformRating)
  } else {
    const newestFirst: RatedGame[] = []
    for (let i = 0; i < sorted.length; i++) {
      const g = sorted[i]
      if (g.rated) newestFirst.unshift(g.rated)
      const day = ratingDay(g.date, cal)
      const lastOfDay = i === sorted.length - 1 || ratingDay(sorted[i + 1].date, cal) !== day
      if (!lastOfDay) continue
      const estimate = estimateRating(newestFirst)
      if (estimate !== undefined) byDay.set(day, estimate)
    }
  }
  return [...byDay].map(([day, rating]) => ({ day, date: dayStart(day, cal), rating }))
}

/** Stored snapshots over the derived points (a stored day wins), oldest first. */
export function mergePoints(derived: readonly RatingPoint[], stored: readonly RatingSnapshotRow[], cal: DayCalendar = currentCalendar()): RatingPoint[] {
  const byDay = new Map<string, RatingPoint>()
  for (const p of derived) byDay.set(p.day, p)
  for (const r of stored) byDay.set(r.day, { day: r.day, date: dayStart(r.day, cal), rating: r.rating })
  return [...byDay.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
}

/** The row to store for `rating` now, or undefined when today's row already says so. */
export function nextSnapshot(today: RatingSnapshotRow | undefined, rating: number, now: Date, cal: DayCalendar = currentCalendar()): RatingSnapshotRow | undefined {
  if (!Number.isFinite(rating) || rating <= 0) return undefined
  const day = ratingDay(now, cal)
  const value = Math.round(rating)
  if (today && today.day === day && today.rating === value) return undefined
  return { day, rating: value, at: now }
}

/** Stores today's rating (once per change). */
export async function recordRatingSnapshot(rating: number, now: Date = new Date(), database: ChessDB = db, cal: DayCalendar = currentCalendar()): Promise<boolean> {
  const today = await database.ratingHistory.get(ratingDay(now, cal))
  const row = nextSnapshot(today, rating, now, cal)
  if (!row) return false
  await putRatingSnapshot(row, database)
  return true
}

export async function loadRatingHistory(derived: readonly RatingPoint[], database: ChessDB = db): Promise<RatingPoint[]> {
  const stored = await ratingSnapshots(database).catch(() => [])
  return mergePoints(derived, stored)
}

/**
 * The points within the last month / three months, or all of them. The rating the range starts
 * with (the last point before it) opens the line at the range's first day.
 */
export function pointsInRange(points: readonly RatingPoint[], range: RatingRange, now: Date = new Date(), cal: DayCalendar = currentCalendar()): RatingPoint[] {
  if (range === 'All') return [...points]
  const from = cal.addingDays(cal.startOfDay(now), range === '1M' ? -30 : -91)
  const inside = points.filter((p) => p.date.getTime() >= from.getTime())
  const before = points.filter((p) => p.date.getTime() < from.getTime()).at(-1)
  if (!before || inside[0]?.day === ratingDay(from, cal)) return inside
  return [{ day: ratingDay(from, cal), date: from, rating: before.rating }, ...inside]
}
