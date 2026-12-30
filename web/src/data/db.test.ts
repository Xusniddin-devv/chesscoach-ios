import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { makeSnapshot, type GameSnapshot } from '../core/persistence/GameSnapshot'
import { Rules } from '../core/rules/Rules'
import {
  ChessDB, completedLessonIds, deleteGame, duePuzzles, getGame, getPref, getProfile, getStreak, latestPlan, listGames,
  markLessonCompleted, newPuzzleProgress, putPuzzleProgress, resetAll, saveGame, savePlan, saveProfile, setPref, setStreak,
} from './db'
import type { TrainingPlan } from '../core/onboarding/TrainingPlan'

let n = 0
const fresh = () => new ChessDB(`test-${++n}`)

function game(id: string, date: Date, source?: string): GameSnapshot {
  return makeSnapshot({
    id, date, botId: 'pip', userColor: 'w', mode: 'training', startFen: Rules.startFen,
    moves: ['e2e4'], sans: ['e4'], result: '*', verdicts: [], analysisVersion: 1, playerRatingUsed: 800, source,
  })
}

describe('db', () => {
  test('gamesRoundTripNewestFirstAndBumpRevision', async () => {
    const d = fresh()
    await saveGame(game('a', new Date(2026, 0, 1)), d)
    await saveGame(game('b', new Date(2026, 0, 3)), d)
    await saveGame(game('c', new Date(2026, 0, 2), 'freeplay'), d)
    expect((await listGames({}, d)).map((g) => g.id)).toEqual(['b', 'c', 'a'])
    expect((await listGames({ excludeFreeplay: true }, d)).map((g) => g.id)).toEqual(['b', 'a'])
    const a = (await getGame('a', d))!
    expect(a.date).toEqual(new Date(2026, 0, 1))
    expect(a.moves).toEqual(['e2e4'])
    await saveGame({ ...a, openingName: "King's Pawn Game" }, d)
    expect((await d.games.get('a'))!.revision).toBe(1)
    expect((await getGame('a', d))!.openingName).toBe("King's Pawn Game")
    await deleteGame('a', d)
    expect(await getGame('a', d)).toBeUndefined()
  })

  test('brokenStoredGameIsSkipped', async () => {
    const d = fresh()
    await saveGame(game('ok', new Date(2026, 0, 1)), d)
    await d.games.put({ id: 'bad', date: new Date(2026, 0, 2), botId: 'pip', source: '', revision: 0, snapshot: { id: 'bad' } })
    expect((await listGames({}, d)).map((g) => g.id)).toEqual(['ok'])
  })

  test('puzzleProgressDueOrder', async () => {
    const d = fresh()
    const now = new Date(2026, 5, 10)
    await putPuzzleProgress({ ...newPuzzleProgress('p1', 'bank'), due: new Date(2026, 5, 9) }, d)
    await putPuzzleProgress({ ...newPuzzleProgress('p2', 'blunder'), due: new Date(2026, 5, 1) }, d)
    await putPuzzleProgress({ ...newPuzzleProgress('p3', 'bank'), due: new Date(2026, 5, 20) }, d)
    expect((await duePuzzles(now, d)).map((p) => p.puzzleId)).toEqual(['p2', 'p1'])
    expect(newPuzzleProgress('x', 'bank').ease).toBe(2.5)
  })

  test('lessonsStreakProfilePlanPrefs', async () => {
    const d = fresh()
    await markLessonCompleted('l1', new Date(), d)
    expect([...(await completedLessonIds(d))]).toEqual(['l1'])
    expect(await getStreak(d)).toEqual({ count: 0, lastDay: undefined })
    await setStreak({ count: 3, lastDay: new Date(2026, 1, 2) }, d)
    expect((await getStreak(d)).count).toBe(3)
    expect(await getProfile(d)).toBeUndefined()
    await saveProfile({ platform: 'lichess', username: 'someone', currentRating: 1500, goalRating: 1700 }, d)
    expect((await getProfile(d))?.goalRating).toBe(1700)
    const plan = { created: new Date(2026, 1, 1), rating: 1500, focus: [], days: [] } as unknown as TrainingPlan
    await savePlan(plan, new Date(2026, 1, 1), d)
    await savePlan({ ...plan, rating: 1550 }, new Date(2026, 1, 2), d)
    expect((await latestPlan(d))?.plan.rating).toBe(1550)
    expect(await d.plans.count()).toBe(1)
    expect(await getPref('pref.sound', d)).toBe(true)
    expect(await getPref('pref.moveWording', d)).toBeUndefined()
    await setPref('pref.pieceSet', 'wood', d)
    expect(await getPref('pref.pieceSet', d)).toBe('wood')
    await resetAll(d)
    expect(await getPref('pref.pieceSet', d)).toBe('classic')
    expect((await getStreak(d)).count).toBe(0)
  })
})
