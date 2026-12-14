import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, test } from 'vitest'
import { calendarFor } from '../core/calendar'
import { ChessDB } from './db'
import { mergePoints, nextSnapshot, pointsFromGames, pointsInRange, ratingDay, recordRatingSnapshot, type HistoryGame } from './ratingHistory'
import { yTicks } from '../features/profile/RatingChart'

const utc = calendarFor('UTC')
const at = (d: string, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00Z`)
let n = 0
const fresh = () => new ChessDB(`rating-${++n}`)

describe('rating history', () => {
  test('dayKeyIsLocalCalendarDay', () => {
    expect(ratingDay(at('2026-12-14', 23), utc)).toBe('2026-12-14')
    expect(ratingDay(at('2026-12-14', 23), calendarFor('Asia/Seoul'))).toBe('2026-12-15')
  })

  test('nextSnapshotSkipsTheSameValueAndRounds', () => {
    const now = at('2026-12-14')
    expect(nextSnapshot(undefined, 1234.4, now, utc)).toEqual({ day: '2026-12-14', rating: 1234, at: now })
    expect(nextSnapshot({ day: '2026-12-14', rating: 1234, at: now }, 1234, now, utc)).toBeUndefined()
    expect(nextSnapshot({ day: '2026-12-14', rating: 1234, at: now }, 1250, now, utc)?.rating).toBe(1250)
    expect(nextSnapshot(undefined, 0, now, utc)).toBeUndefined()
    expect(nextSnapshot(undefined, Number.NaN, now, utc)).toBeUndefined()
  })

  test('recordKeepsOneRowPerDayWithTheLastValue', async () => {
    const d = fresh()
    expect(await recordRatingSnapshot(1200, at('2026-12-13', 9), d, utc)).toBe(true)
    expect(await recordRatingSnapshot(1210, at('2026-12-14', 9), d, utc)).toBe(true)
    expect(await recordRatingSnapshot(1210, at('2026-12-14', 10), d, utc)).toBe(false)
    expect(await recordRatingSnapshot(1230, at('2026-12-14', 20), d, utc)).toBe(true)
    const rows = await d.ratingHistory.orderBy('day').toArray()
    expect(rows.map((r) => [r.day, r.rating])).toEqual([
      ['2026-12-13', 1200],
      ['2026-12-14', 1230],
    ])
  })

  test('upgradeFromVersionTwoKeepsDataAndAddsTheTable', async () => {
    const name = `rating-upgrade-${++n}`
    const old = new Dexie(name)
    old.version(1).stores({ games: 'id, date, botId, source', puzzleProgress: 'puzzleId, source, due', lessonProgress: 'lessonId, completed', streak: 'id', profile: 'id', plans: '++id, created', prefs: 'key' })
    old.version(2).stores({ proCache: 'key, fetched' })
    await old.open()
    await old.table('prefs').put({ key: 'hasOnboarded', value: true })
    old.close()
    const d = new ChessDB(name)
    expect((await d.prefs.get('hasOnboarded'))?.value).toBe(true)
    await recordRatingSnapshot(900, at('2026-12-14'), d, utc)
    expect(await d.ratingHistory.count()).toBe(1)
  })

  test('platformPlayersUseTheirGameRatingsTheDaysLastWins', () => {
    const games: HistoryGame[] = [
      { date: at('2026-12-01', 9), platformRating: 1500 },
      { date: at('2026-12-01', 18), platformRating: 1512 },
      { date: at('2026-12-03'), platformRating: 1490 },
      { date: at('2026-12-04') },
    ]
    expect(pointsFromGames(games, true, utc).map((p) => [p.day, p.rating])).toEqual([
      ['2026-12-01', 1512],
      ['2026-12-03', 1490],
    ])
  })

  test('newPlayersGetTheEstimateOnceThreeGamesAreIn', () => {
    const win = { botElo: 1000, outcome: 'win' as const }
    const loss = { botElo: 1000, outcome: 'loss' as const }
    const games: HistoryGame[] = [
      { date: at('2026-12-01', 9), rated: win },
      { date: at('2026-12-01', 10), rated: win },
      { date: at('2026-12-02'), rated: win },
      { date: at('2026-12-05'), rated: loss },
    ]
    const points = pointsFromGames(games, false, utc)
    expect(points.map((p) => p.day)).toEqual(['2026-12-02', '2026-12-05'])
    expect(points[0].rating).toBe(1180)
    expect(points[1].rating).toBeLessThan(points[0].rating)
  })

  test('storedSnapshotsWinOverDerivedDays', () => {
    const derived = pointsFromGames([{ date: at('2026-12-01'), platformRating: 1400 }, { date: at('2026-12-02'), platformRating: 1410 }], true, utc)
    const merged = mergePoints(derived, [{ day: '2026-12-02', rating: 1420, at: at('2026-12-02') }, { day: '2026-12-04', rating: 1430, at: at('2026-12-04') }], utc)
    expect(merged.map((p) => [p.day, p.rating])).toEqual([
      ['2026-12-01', 1400],
      ['2026-12-02', 1420],
      ['2026-12-04', 1430],
    ])
  })

  test('rangesCarryTheStartingRatingIn', () => {
    const points = mergePoints([], [
      { day: '2026-08-01', rating: 1000, at: at('2026-08-01') },
      { day: '2026-11-01', rating: 1100, at: at('2026-11-01') },
      { day: '2026-12-10', rating: 1150, at: at('2026-12-10') },
    ], utc)
    const now = at('2026-12-14')
    expect(pointsInRange(points, 'All', now, utc)).toHaveLength(3)
    const month = pointsInRange(points, '1M', now, utc)
    expect(month.map((p) => [p.day, p.rating])).toEqual([
      ['2026-11-14', 1100],
      ['2026-12-10', 1150],
    ])
    const three = pointsInRange(points, '3M', now, utc)
    expect(three[0]).toMatchObject({ day: '2026-09-14', rating: 1000 })
    expect(three).toHaveLength(3)
  })

  test('yTicksCoverTheData', () => {
    expect(yTicks(1180, 1220)).toEqual([1180, 1190, 1200, 1210, 1220])
    expect(yTicks(1200, 1200)).toEqual([1200, 1210, 1220])
    expect(yTicks(980, 1262)).toEqual([900, 1000, 1100, 1200, 1300])
    const wide = yTicks(800, 1450)
    expect(wide.length).toBeLessThanOrEqual(5)
    expect(wide[0]).toBeLessThanOrEqual(800)
    expect(wide.at(-1)).toBeGreaterThanOrEqual(1450)
  })
})
